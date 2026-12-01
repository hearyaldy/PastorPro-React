import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { spawn, type ChildProcess } from 'node:child_process';
import { chromium, type Page } from 'playwright-core';

const project = 'demo-pastorpro-sync';
const origin = 'http://127.0.0.1:3002';
const headers = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
let server: ChildProcess;
const accounts: Record<string, string> = {};
const value = (v: unknown): unknown => typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'number' ? { integerValue: String(v) } : { stringValue: String(v) };
async function seed(path: string, data: Record<string, unknown>) {
  const result = await fetch(`http://127.0.0.1:8088/v1/projects/${project}/databases/(default)/documents/${path}`, { method: 'PATCH', headers, body: JSON.stringify({ fields: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, value(v)])) }) });
  assert.ok(result.ok, await result.text());
}
before(async () => {
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8088');
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:9099');
  for (const [name, userRole] of Object.entries({ manager: 'missionAdmin', pending: 'user', assigned: 'user', missing: 'user', fresh: 'user' })) {
    const created = await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-mobile-fixture-key', { method: 'POST', headers, body: JSON.stringify({ email: `${name}@approval.example.com`, password: 'Demo-mobile-only-123', returnSecureToken: true }) });
    const account = await created.json();
    assert.ok(account.localId, JSON.stringify(account));
    accounts[name] = account.localId;
    const verified = await fetch(`http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/projects/${project}/accounts:update`, { method: 'POST', headers, body: JSON.stringify({ localId: account.localId, emailVerified: true }) });
    assert.ok(verified.ok);
    if (name !== 'fresh') await seed(`users/${account.localId}`, {
      uid: account.localId, email: `${name}@approval.example.com`, displayName: `${name} Approval Tester`, userRole,
      role: 'user', isActive: name !== 'pending', isApproved: name !== 'pending',
      approvalStatus: name === 'pending' ? 'pending' : 'approved',
      mission: ['manager', 'assigned'].includes(name) ? 'm' : '', onboardingCompleted: false,
    });
  }
  await seed('unions/u', { name: 'Approval Union', code: 'AU', isActive: true });
  await seed('missions/m', { name: 'Approval Mission', code: 'AM', unionId: 'u', isActive: true });
  await seed('regions/r', { name: 'Approval Region', missionId: 'm', isActive: true });
  await seed('districts/d', { name: 'Approval District', missionId: 'm', regionId: 'r', isActive: true });
  server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '3002', '--strictPort', '--bypass-lock'], { stdio: 'inherit' });
  for (let i = 0; i < 80; i++) { try { if ((await fetch(origin)).ok) return; } catch {} await new Promise(resolve => setTimeout(resolve, 100)); }
  throw new Error('Approval preview failed to start');
}, { timeout: 30000 });
after(() => server?.kill());
async function login(page: Page, name: string) {
  await page.goto(`${origin}/tests/fixtures/workspace-mobile.html?role=guest`);
  await page.getByLabel('Email address', { exact: true }).fill(`${name}@approval.example.com`);
  await page.getByLabel('Password', { exact: true }).fill('Demo-mobile-only-123');
  await page.getByRole('button', { name: 'Sign in with Email', exact: true }).click();
}

test('Flutter pending profile waits until mission admin assigns and approves it; live session and next login skip onboarding', { timeout: 90000 }, async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
  try {
    const waiting = await browser.newPage();
    await login(waiting, 'pending');
    await waiting.getByRole('heading', { name: 'Your account is awaiting approval' }).waitFor();
    const admin = await browser.newPage();
    await login(admin, 'manager');
    await admin.getByRole('button', { name: 'Admin Console', exact: true }).first().click();
    await admin.getByRole('button', { name: /^User Login Approvals/ }).click();
    await admin.getByLabel('Assign mission for pending Approval Tester').waitFor();
    await admin.getByLabel('Assign district for pending Approval Tester').selectOption('d');
    await admin.getByRole('button', { name: 'Approve Login', exact: true }).click();
    await waiting.getByRole('button', { name: 'Overview', exact: true }).first().waitFor({ timeout: 15000 });
    const saved = await fetch(`http://127.0.0.1:8088/v1/projects/${project}/databases/(default)/documents/users/${accounts.pending}`, { headers }).then(r => r.json());
    assert.equal(saved.fields.mission.stringValue, 'm');
    assert.equal(saved.fields.district.stringValue, 'd');
    assert.equal(saved.fields.isApproved.booleanValue, true);
    assert.equal(saved.fields.onboardingCompleted.booleanValue, true);
    assert.ok(saved.fields.approvedAt.timestampValue);
    await waiting.reload();
    await waiting.getByRole('button', { name: 'Overview', exact: true }).first().waitFor();
    await waiting.screenshot({ path: '/tmp/pastorpro-approved-workspace.png' });
    const assigned = await browser.newPage();
    await login(assigned, 'assigned');
    await assigned.getByRole('button', { name: 'Overview', exact: true }).first().waitFor();
    const missing = await browser.newPage();
    await login(missing, 'missing');
    await missing.getByRole('heading', { name: 'Configure Your Mission Assignment' }).waitFor();
    const fresh = await browser.newPage();
    await login(fresh, 'fresh');
    await fresh.getByText(/No PastorPro account was found/).waitFor();
    const absent = await fetch(`http://127.0.0.1:8088/v1/projects/${project}/databases/(default)/documents/users/${accounts.fresh}`, { headers });
    assert.equal(absent.status, 404, 'React must not register new accounts');
  } finally { await browser.close(); }
});
