import { createHash } from 'node:crypto';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';

export const roles = user => String(user?.userRole || '').replace(/_/g, '').toLowerCase();
const active = user => user && user.isActive !== false && user.isApproved !== false && (user.approvalStatus || 'approved') === 'approved' && user.deletionPending !== true;
const fail = (code, message) => { throw new HttpsError(code, message); };
const cents = value => { if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > 1e11) fail('invalid-argument', 'Enter valid non-negative amounts in cents.'); return value; };
const id = value => { if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(value)) fail('invalid-argument', 'A valid record reference is required.'); return value; };
const text = (value, max = 500) => { if (typeof value !== 'string' || value.length > max) fail('invalid-argument', 'Text is missing or too long.'); return value.trim(); };
const date = value => { if (typeof value !== 'string' || !/^20\d\d-\d\d-\d\d$/.test(value) || !Number.isFinite(Date.parse(`${value}T00:00:00Z`)) || new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) !== value) fail('invalid-argument', 'Choose a valid transaction date.'); return value; };
const funds = ['tithe', 'offerings', 'other'];
export function journal(input) {
  const kind = input.kind, asset = input.asset || 'cash', fund = input.fund || 'offerings';
  if (!['cash', 'bank'].includes(asset) || !funds.includes(fund)) fail('invalid-argument', 'Choose a valid account and fund.');
  const lines = [], add = (account, debit, credit) => { if (debit || credit) lines.push({ account, debit, credit }); };
  let receipt = { tithe: 0, offerings: 0, other: 0 }, amount = 0;
  if (kind === 'receipt') {
    receipt = Object.fromEntries(funds.map(key => [key, cents(input[key] ?? 0)]));
    amount = Object.values(receipt).reduce((sum, value) => sum + value, 0);
    add(asset, amount, 0); for (const key of funds) add(`fund:${key}`, 0, receipt[key]);
  } else {
    amount = cents(input.amount);
    if (kind === 'expense' || kind === 'remittance') {
      if (kind === 'expense' && fund === 'tithe') fail('failed-precondition', 'Tithe is protected. Use offerings/other funds for ordinary expenses.');
      add(`fund:${fund}`, amount, 0); add(asset, 0, amount);
    } else if (kind === 'transfer') { add(asset === 'cash' ? 'bank' : 'cash', amount, 0); add(asset, 0, amount); }
    else if (kind === 'opening') { add(asset, amount, 0); add(`fund:${fund}`, 0, amount); }
    else fail('invalid-argument', 'Choose receipt, expense, transfer, opening or remittance.');
  }
  if (!amount || !Number.isSafeInteger(amount) || amount > 1e11 || lines.reduce((n, line) => n + line.debit - line.credit, 0) !== 0) fail('invalid-argument', 'The journal must contain a positive, balanced amount.');
  return { kind, asset, fund, amount, receipt, lines };
}
export function ledgerSummary(entries, start, end) {
  const opening = {}, closing = {}, movements = { tithe: 0, offerings: 0, other: 0, expenses: 0, remittances: 0, transfers: 0, opening: 0 };
  for (const entry of entries) {
    if (entry.date > end) continue;
    for (const line of entry.lines) {
      closing[line.account] = (closing[line.account] || 0) + line.debit - line.credit;
      if (entry.date < start) opening[line.account] = (opening[line.account] || 0) + line.debit - line.credit;
    }
    if (entry.date < start) continue;
    const sign = entry.kind === 'reversal' ? -1 : 1, kind = entry.reversesKind || entry.kind;
    if (kind === 'receipt') for (const fund of funds) movements[fund] += sign * (entry.receipt?.[fund] || 0);
    if (kind === 'expense') movements.expenses += sign * entry.amount;
    if (kind === 'remittance') movements.remittances += sign * entry.amount;
    if (kind === 'transfer') movements.transfers += sign * entry.amount;
    if (kind === 'opening') movements.opening += sign * entry.amount;
  }
  return { opening, closing, movements, receipts: movements.tithe + movements.offerings + movements.other };
}
function validateBalances(entries) {
  const balance = {};
  for (const entry of [...entries].sort((a, b) => a.date.localeCompare(b.date) || (a.sequence || 0) - (b.sequence || 0))) {
    for (const line of entry.lines) balance[line.account] = (balance[line.account] || 0) + line.debit - line.credit;
    if (['cash', 'bank'].some(key => (balance[key] || 0) < 0) || funds.some(key => (balance[`fund:${key}`] || 0) > 0)) fail('failed-precondition', 'This entry would overdraw a cash/bank account or fund. Check the date, opening balances and fund.');
  }
}
async function actor(request, db) {
  if (!request.auth || request.auth.token.email_verified !== true) fail('unauthenticated', 'Sign in with a verified account.');
  const user = (await db.doc(`users/${request.auth.uid}`).get()).data();
  if (!active(user)) fail('permission-denied', 'An active approved account is required.');
  const release = (await db.doc('church_ledger_release/config').get()).data();
  if (!release?.enabled || release.schemaVersion !== 1) fail('failed-precondition', 'The church ledger release is not active yet.');
  return { user, uid: request.auth.uid, role: roles(user) };
}
const same = (a, b) => typeof a === 'string' && a.length > 0 && a === b;
export function ledgerAccess(user, uid, church, district) {
  const role = roles(user), mission = user.missionId ?? user.mission;
  return {
    treasurer: active(user) && role === 'churchtreasurer' && same(mission, church.missionId) && (same(church.treasurerId, uid) || !church.treasurerId && same(user.churchId, church.id)),
    pastor: active(user) && role === 'districtpastor' && same(mission, church.missionId) && (same(district?.pastorId, uid) || same(district?.districtPastorId, uid) || !district?.pastorId && !district?.districtPastorId && same(user.districtId ?? user.district, church.districtId)),
    support: active(user) && ['superadmin', 'admin'].includes(role),
  };
}
export async function churchLedgerHandler(request) {
  const db = getFirestore(process.env.ACCOUNT_DATABASE_ID || '(default)'), who = await actor(request, db), input = request.data || {}, churchId = id(input.churchId);
  const churchRef = db.doc(`churches/${churchId}`), churchSnap = await churchRef.get();
  if (!churchSnap.exists) fail('not-found', 'Church not found.');
  const church = { ...churchSnap.data(), id: churchId };
  const district = church.districtId ? (await db.doc(`districts/${church.districtId}`).get()).data() : null;
  const access = ledgerAccess(who.user, who.uid, church, district);
  if (!access.treasurer && !access.pastor && !access.support) fail('permission-denied', 'This church ledger is outside your assignment.');
  const book = churchRef.collection('ledger_entries'), periods = churchRef.collection('ledger_periods'), metaRef = churchRef.collection('ledger_meta').doc('control');
  if (input.action === 'read') {
    const [entries, statements, drafts] = await Promise.all([book.orderBy('date').limit(5001).get(), periods.get(), access.treasurer ? churchRef.collection('ledger_drafts').limit(101).get() : Promise.resolve(null)]);
    if (entries.size > 5000) fail('resource-exhausted', 'This ledger needs an archive before additional full-history reports can be generated.');
    return { drafts: drafts ? drafts.docs.map(doc => ({ id: doc.id, payload: doc.data().payload, revision: doc.data().revision })) : [], entries: entries.docs.map(doc => ({ ...doc.data(), id: doc.id, createdAt: doc.data().createdAt?.toDate().toISOString() || '' })), periods: statements.docs.map(doc => ({ ...doc.data(), id: doc.id })), access };
  }
  const requestId = id(input.requestId), eventRef = churchRef.collection('ledger_events').doc(requestId), signature = createHash('sha256').update(JSON.stringify({ ...input, uid: who.uid })).digest('hex');
  return db.runTransaction(async tx => {
    // Recheck account and hierarchy inside the transaction so revocations cannot race posting.
    const [currentActor, currentChurch, currentDistrict, prior, meta] = await Promise.all([tx.get(db.doc(`users/${who.uid}`)), tx.get(churchRef), church.districtId ? tx.get(db.doc(`districts/${church.districtId}`)) : Promise.resolve(null), tx.get(eventRef), tx.get(metaRef)]);
    const rights = ledgerAccess(currentActor.data() || {}, who.uid, { ...currentChurch.data(), id: churchId }, currentDistrict?.data());
    if (currentChurch.data()?.districtId !== church.districtId || currentChurch.data()?.missionId !== church.missionId) fail('aborted', 'Church assignment changed. Reload before continuing.');
    if (prior.exists) { if (prior.data().signature !== signature) fail('already-exists', 'This request reference was already used.'); return { saved: true }; }
    const state = meta.data() || { revision: 0, openingClosed: false }, now = FieldValue.serverTimestamp();
    if (input.action === 'saveDraft' || input.action === 'deleteDraft') {
      if (!rights.treasurer) fail('permission-denied', 'Only the assigned treasurer can manage drafts.');
      const draftRef = churchRef.collection('ledger_drafts').doc(id(input.draftId)), currentDraft = await tx.get(draftRef);
      if ((currentDraft.data()?.revision || 0) !== (input.draftRevision || 0)) fail('aborted', 'The draft changed. Reload before editing.');
      if (input.action === 'deleteDraft') tx.delete(draftRef);
      else {
        const allDrafts = await tx.get(churchRef.collection('ledger_drafts').limit(101));
        if (!currentDraft.exists && allDrafts.size >= 100) fail('resource-exhausted', 'Finish or remove existing drafts before saving more.');
        const keys = ['kind','date','asset','fund','tithe','offerings','other','amount','description','reference','receiptUrl','category'];
        const payload = Object.fromEntries(keys.map(key => [key, text(input.payload?.[key] || '', key === 'receiptUrl' ? 2048 : 1000)]));
        tx.set(draftRef, { payload, revision: (currentDraft.data()?.revision || 0) + 1, updatedBy: who.uid, updatedAt: now });
      }
    } else if (input.action === 'post' || input.action === 'reverse') {
      if (!rights.treasurer) fail('permission-denied', 'Only the assigned church treasurer can post entries.');
      const transactionDate = date(input.date), month = transactionDate.slice(0, 7), periodRef = periods.doc(month), period = await tx.get(periodRef);
      if (period.exists && !['open', 'returned'].includes(period.data().status)) fail('failed-precondition', 'This month is submitted or closed. The district pastor must return it before corrections.');
      const description = text(input.description || '', 1000), reference = text(input.reference || '', 120), receiptUrl = text(input.receiptUrl || '', 2048);
      if (receiptUrl && !/^https?:\/\/[^\s]+$/.test(receiptUrl)) fail('invalid-argument', 'Receipt documents must be hosted online with an HTTP(S) link.');
      let content;
      if (input.action === 'reverse') {
        const original = await tx.get(book.doc(id(input.entryId)));
        if (!original.exists || original.data().kind === 'reversal' || original.data().reversedBy || original.data().date.slice(0, 7) !== month) fail('failed-precondition', 'Choose an unreversed entry in this open month.');
        if (!description) fail('invalid-argument', 'Enter a reason for the reversal.');
        const raw = original.data(); content = { ...raw, kind: 'reversal', reversesKind: raw.kind, reverses: original.id, lines: raw.lines.map(line => ({ ...line, debit: line.credit, credit: line.debit })) };
      } else content = journal(input);
      const savedDraft = input.draftId ? await tx.get(churchRef.collection('ledger_drafts').doc(id(input.draftId))) : null;
      if (savedDraft && (!savedDraft.exists || savedDraft.data().revision !== input.draftRevision)) fail('aborted', 'The draft changed. Reload before posting.');
      const entries = await tx.get(book.orderBy('date').limit(5001));
      const locked = await tx.get(periods.where('status', 'in', ['submitted', 'reviewed']));
      if (locked.docs.some(doc => doc.id > month)) fail('failed-precondition', 'Return/reopen later submitted periods before changing earlier balances.');
      if (entries.size >= 5000) fail('resource-exhausted', 'Ledger capacity reached. Contact support before posting.');
      if (content.kind === 'opening' && (state.openingDate && state.openingDate !== transactionDate || state.openingClosed && (period.data()?.status !== 'returned' || !description))) fail('failed-precondition', 'Use the original opening date. After normal posting, the pastor must return the opening month and a correction reason is required.');
      if (state.openingDate && transactionDate < state.openingDate) fail('failed-precondition', 'Transactions cannot precede the opening date.');
      const entry = { ...content, id: requestId, date: transactionDate, description, reference, receiptUrl, category: content.category || text(input.category || content.kind, 80), churchId, districtId: church.districtId, missionId: church.missionId, currency: 'MYR', sequence: state.revision + 1, createdBy: who.uid, createdAt: now };
      validateBalances([...entries.docs.map(doc => doc.data()), entry]);
      tx.create(book.doc(requestId), entry);
      if (savedDraft) tx.delete(savedDraft.ref);
      if (content.reverses) tx.update(book.doc(content.reverses), { reversedBy: requestId });
      tx.set(periodRef, { status: period.data()?.status || 'open', revision: (period.data()?.revision || 0) + 1 }, { merge: true });
      tx.set(metaRef, { revision: state.revision + 1, openingClosed: state.openingClosed || content.kind !== 'opening' && content.reversesKind !== 'opening', openingDate: state.openingDate || transactionDate });
    } else if (['submit', 'review', 'return'].includes(input.action)) {
      const month = text(input.month, 7); date(`${month}-01`);
      const ref = periods.doc(month), current = await tx.get(ref), raw = current.data() || { status: 'open', revision: 0 }, note = text(input.note || '', 1000);
      if (input.revision !== raw.revision) fail('aborted', 'The period changed. Reload before continuing.');
      if (input.action === 'submit') {
        if (!rights.treasurer || !['open', 'returned'].includes(raw.status)) fail('permission-denied', 'Only an open/returned period can be submitted by its treasurer.');
        const entries = await tx.get(book.orderBy('date').limit(5001));
        if (entries.size > 5000) fail('resource-exhausted', 'Ledger needs an archive.');
        const all = entries.docs.map(doc => doc.data());
        if (!all.some(entry => entry.date.startsWith(month))) fail('failed-precondition', 'Record this month’s transactions before submitting it.');
        const snapshot = ledgerSummary(all, `${month}-01`, `${month}-31`);
        tx.set(ref, { status: 'submitted', revision: raw.revision + 1, snapshot, submittedBy: who.uid, submittedAt: now, note }, { merge: true });
      } else {
        if (!rights.pastor || !['submitted', 'reviewed'].includes(raw.status) || input.action === 'review' && raw.status !== 'submitted') fail('permission-denied', 'Only the assigned district pastor can review or return this period.');
        if (input.action === 'return' && !note) fail('invalid-argument', 'A reason is required when returning/reopening a period.');
        tx.update(ref, { status: input.action === 'review' ? 'reviewed' : 'returned', revision: raw.revision + 1, reviewedBy: who.uid, reviewedAt: now, note });
      }
      tx.set(metaRef, { ...state, revision: state.revision + 1 });
    } else fail('invalid-argument', 'Unknown ledger action.');
    tx.create(eventRef, { signature, action: input.action, actorId: who.uid, at: now, note: input.note || input.description || '' });
    return { saved: true };
  });
}

export function contributionFingerprint(raw) {
  const month = raw.month?.toDate ? raw.month.toDate().toISOString() : raw.month;
  return createHash('sha256').update(JSON.stringify([raw.missionId, raw.districtId, raw.year || null, month, raw.status, raw.tithe || 0, raw.offerings || 0])).digest('hex');
}

export async function missionContributionsHandler(request) {
  const db = getFirestore(process.env.ACCOUNT_DATABASE_ID || '(default)'), who = await actor(request, db), input = request.data || {}, missionId = id(input.missionId);
  const mission = (await db.doc(`missions/${missionId}`).get()).data();
  if (!mission) fail('not-found', 'Mission not found.');
  const global = ['superadmin', 'admin'].includes(who.role), leadership = ['missionadmin', 'missionpresident', 'ministerialsecretary', 'officer', 'director'].includes(who.role), pastor = who.role === 'districtpastor';
  if (!global && !(leadership || pastor) && !(who.role === 'unionmaum' && same(who.user.unionId, mission.unionId))) fail('permission-denied', 'Mission reporting access required.');
  const aliases = [...new Set([missionId, mission.name, mission.code].filter(Boolean))];
  if (!global && who.role !== 'unionmaum' && !aliases.includes(who.user.missionId ?? who.user.mission)) fail('permission-denied', 'Mission is outside your assignment.');
  const requestedDistrict = pastor ? who.user.districtId ?? who.user.district : input.districtId;
  if (pastor && input.districtId && input.districtId !== requestedDistrict) fail('permission-denied', 'District is outside your assignment.');
  if (pastor && !requestedDistrict) fail('failed-precondition', 'A district assignment is required.');
  const year = input.year, month = input.month;
  if (!Number.isInteger(year) || year < 2000 || year > 2100 || month !== undefined && (!Number.isInteger(month) || month < 1 || month > 12)) fail('invalid-argument', 'Choose a valid year/month.');
  const snapshot = await db.collection('borang_b_reports').where('missionId', 'in', aliases).limit(5001).get();
  if (snapshot.size > 5000) fail('resource-exhausted', 'Reporting archive required before totals can be calculated.');
  const users = new Map(), groups = new Map(), issues = [], verifications = new Map();
  const reportDate = raw => { if (typeof raw.month === 'number') return { year: raw.year, month: raw.month }; const value = typeof raw.month === 'string' ? raw.month : raw.month?.toDate?.().toLocaleDateString('en-CA', { timeZone: 'Asia/Kuala_Lumpur' }); const match = /^(\d{4})-(\d{2})/.exec(value || ''); return match ? { year: Number(match[1]), month: Number(match[2]) } : {}; };
  const candidates = snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id })).filter(raw => { const period = reportDate(raw); return raw.status === 'submitted' && period.year === year && (month === undefined || period.month === month) && (!requestedDistrict || raw.districtId === requestedDistrict); });
  const uids = [...new Set(candidates.map(raw => raw.userId).filter(value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value)))];
  for (let i = 0; i < uids.length; i += 100) for (const doc of await db.getAll(...uids.slice(i, i + 100).map(uid => db.doc(`users/${uid}`)))) users.set(doc.id, doc.data());
  const districtIds = [...new Set(candidates.map(raw => raw.districtId).filter(value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value)))], assignments = new Map();
  for (let i = 0; i < districtIds.length; i += 100) for (const doc of await db.getAll(...districtIds.slice(i, i + 100).map(key => db.doc(`districts/${key}`)))) assignments.set(doc.id, doc.data());
  for (let i = 0; i < candidates.length; i += 100) for (const doc of await db.getAll(...candidates.slice(i, i + 100).map(raw => db.doc(`borang_contribution_verifications/${raw.id}`)))) verifications.set(doc.id, doc.data());
  for (const raw of candidates) {
    const author = users.get(raw.userId), p = reportDate(raw), authorMission = author?.missionId ?? author?.mission;
    const assigned = assignments.get(raw.districtId), verification = verifications.get(raw.id), fingerprint = contributionFingerprint(raw);
    const previouslyVerified = verification?.schemaVersion === 1 && verification.userId === raw.userId && verification.fingerprint === fingerprint && verification.verifiedRole === 'districtPastor';
    if (!previouslyVerified && (!assigned || (assigned.pastorId || assigned.districtPastorId) && !(same(assigned.pastorId, raw.userId) || same(assigned.districtPastorId, raw.userId)) || author?.isApproved === false || author?.approvalStatus === 'pending' || author?.approvalStatus === 'rejected' || !aliases.includes(assigned?.missionId) || roles(author) !== 'districtpastor' || !aliases.includes(authorMission) || !same(author?.districtId ?? author?.district, raw.districtId))) { issues.push({ id: raw.id, reason: 'District pastor author/assignment could not be verified.' }); continue; }
    if (![raw.tithe ?? 0, raw.offerings ?? 0].every(value => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1e9)) { issues.push({ id: raw.id, reason: 'Invalid contribution amounts.' }); continue; }
    if (!previouslyVerified) await db.doc(`borang_contribution_verifications/${raw.id}`).set({ schemaVersion: 1, userId: raw.userId, fingerprint, verifiedRole: 'districtPastor', verifiedAt: FieldValue.serverTimestamp(), missionId, districtId: raw.districtId });
    const key = `${raw.userId}:${p.year}:${p.month}`, existing = groups.get(key);
    if (existing) { issues.push({ id: raw.id, reason: 'Multiple submitted forms for one pastor/month; excluded pending review.' }); groups.set(key, null); }
    else if (!groups.has(key)) groups.set(key, { id: raw.id, userId: raw.userId, pastor: raw.userName || raw.pastorName || 'Pastor', districtId: raw.districtId, month: p.month, year: p.year, tithe: Math.round((raw.tithe || 0) * 100), offerings: Math.round((raw.offerings || 0) * 100) });
  }
  const reports = [...groups.values()].filter(Boolean);
  return { source: 'Submitted district pastor Borang B only', reports, issues, tithe: reports.reduce((sum, row) => sum + row.tithe, 0), offerings: reports.reduce((sum, row) => sum + row.offerings, 0) };
}
