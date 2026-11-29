import { useEffect, useRef, useState } from 'react';
import { db } from '../lib/firebase';
import { saveAdminRecord } from '../lib/adminData';
import { reportUserError } from '../lib/userErrors';
import type { Church } from '../types';

export function ChurchDetailsDialog({ church, canEdit, onClose }: { church: Church; canEdit: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({ name: church.name, address: church.address || '', elderName: church.elderName || '', elderEmail: church.elderEmail || '', elderPhone: church.elderPhone || '', memberCount: church.memberCount ?? 0, status: church.status || 'organizedChurch' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [dirty, setDirty] = useState(false);
  const close = () => { if (!saving && (!dirty || window.confirm('Discard unsaved church details?'))) onClose(); };
  useEffect(() => { dialog.current?.showModal(); }, []);
  useEffect(() => {
    const guard = (event: Event) => { if (saving || (dirty && !window.confirm('Discard unsaved church details?'))) event.preventDefault(); };
    const unload = (event: BeforeUnloadEvent) => { if (dirty || saving) { event.preventDefault(); event.returnValue = ''; } };
    window.addEventListener('pastorpro:before-navigate', guard); window.addEventListener('beforeunload', unload);
    return () => { window.removeEventListener('pastorpro:before-navigate', guard); window.removeEventListener('beforeunload', unload); };
  }, [dirty, saving]);
  const control = 'min-h-11 border border-[var(--border-hairline)] rounded-lg px-3 py-2 bg-[var(--bg-surface)]';
  const save = async () => {
    if (!canEdit || saving || !church.sourceData) return;
    if (!draft.name.trim()) { setError('Enter a church name.'); return; }
    setSaving(true); setError('');
    try {
      const name = draft.name.trim();
      await saveAdminRecord(db, `churches/${church.id}`, { ...draft, name, churchName: name }, church.sourceData);
      onClose();
    } catch (err) { setError(reportUserError(err, 'Unable to save church details. Your entries have been kept.')); }
    finally { setSaving(false); }
  };
  return <dialog ref={dialog} aria-labelledby="church-details-title" onCancel={event => { event.preventDefault(); close(); }} className="m-auto w-[calc(100%-2rem)] max-w-xl max-h-[90vh] overflow-y-auto rounded-xl p-5 bg-[var(--bg-surface)] text-[var(--text-primary)] backdrop:bg-black/40">
    <div className="flex justify-between items-start gap-3"><h3 id="church-details-title" className="font-semibold">{church.name} · Church Details</h3><button className={control} disabled={saving} onClick={close}>Close</button></div>
    <p className="text-sm text-[var(--text-muted)] my-3">Code: {church.churchCode || '—'}</p>
    {editing ? <form className="space-y-3" onSubmit={event => { event.preventDefault(); void save(); }}>
      <fieldset disabled={saving || !canEdit} className="space-y-3">
        {(['name', 'address', 'elderName', 'elderEmail', 'elderPhone'] as const).map(key => <label className="block text-sm" key={key}>{({ name: 'Church Name', address: 'Address', elderName: 'Elder Name', elderEmail: 'Elder Email', elderPhone: 'Elder Phone' })[key]}<input className={`${control} block w-full mt-1`} required={key === 'name'} type={key === 'elderEmail' ? 'email' : key === 'elderPhone' ? 'tel' : 'text'} maxLength={key === 'address' ? 1000 : key === 'elderEmail' ? 200 : key === 'elderPhone' ? 40 : 160} value={draft[key]} onChange={event => { setDraft({ ...draft, [key]: event.target.value }); setDirty(true); }} /></label>)}
        <label className="block text-sm">Membership<input className={`${control} block w-full mt-1`} type="number" required min="0" max="100000" step="1" value={draft.memberCount} onChange={event => { setDraft({ ...draft, memberCount: Number(event.target.value) }); setDirty(true); }} /></label>
        <label className="block text-sm">Status<select aria-label="Church Status" className={`${control} block w-full mt-1`} value={draft.status} onChange={event => { setDraft({ ...draft, status: event.target.value }); setDirty(true); }}><option value="organizedChurch">Organized Church</option><option value="company">Company</option><option value="group">Group</option></select></label>
        <button className={control} disabled={!draft.name.trim()} type="submit">{saving ? 'Saving…' : 'Save Church Details'}</button>
      </fieldset>
    </form> : <>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-3 text-sm my-4">
        <dt>Status</dt><dd>{({ organizedChurch: 'Organized Church', company: 'Company', group: 'Group' } as Record<string, string>)[draft.status] || draft.status}</dd>
        <dt>Address</dt><dd className="break-words">{church.address || '—'}</dd>
        <dt>Membership</dt><dd>{(church.memberCount ?? 0).toLocaleString()}</dd>
        <dt>Elder</dt><dd>{church.elderName || '—'}</dd>
        <dt>Phone</dt><dd>{church.elderPhone ? <a className="underline" href={`tel:${church.elderPhone.replace(/[^+\d]/g, '')}`}>{church.elderPhone}</a> : '—'}</dd>
        <dt>Email</dt><dd className="break-all">{church.elderEmail ? <a className="underline" href={`mailto:${encodeURIComponent(church.elderEmail)}`}>{church.elderEmail}</a> : '—'}</dd>
      </dl>
      {canEdit && !!church.sourceData && <button className={control} onClick={() => setEditing(true)}>Edit Church Details</button>}
    </>}
    {error && <p role="alert" className="text-red-700 mt-3">{error}</p>}
  </dialog>;
}
