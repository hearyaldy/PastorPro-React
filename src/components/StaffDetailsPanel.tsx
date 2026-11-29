import { useEffect, useRef } from 'react';
import { Mail, Phone, Users, X } from 'lucide-react';
import { useHierarchyLabels } from '../hooks/useHierarchyLabels';
import type { StaffMember } from '../types';

export function StaffDetailsPanel({ member, onClose }: { member: StaffMember; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const labels = useHierarchyLabels();
  useEffect(() => {
    const panel = dialog.current;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panel?.showModal();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      panel?.close();
      document.body.style.overflow = overflow;
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);
  const status = !member.isActive ? 'Inactive' : member.status === 'transferred' ? 'Transferred' : member.status === 'inactive' ? 'Inactive' : 'Active';
  return <dialog ref={dialog} aria-labelledby="staff-details-title" onCancel={event => { event.preventDefault(); onClose(); }} onClick={event => {
    if (event.target !== event.currentTarget) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) onClose();
  }} className="fixed inset-y-0 left-auto right-0 m-0 h-dvh max-h-none w-full max-w-md overflow-y-auto overscroll-contain border-l border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] p-0 shadow-2xl backdrop:bg-black/40">
    <header className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-5 py-4">
      <h3 id="staff-details-title" className="font-semibold">Staff Details</h3>
      <button type="button" autoFocus onClick={onClose} aria-label="Close staff details" className="flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-[var(--border-hairline)] hover:bg-[var(--bg-subtle)]"><X className="h-5 w-5" /></button>
    </header>
    <div className="space-y-6 p-5">
      <div className="flex items-start gap-3">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[var(--bg-subtle)] text-[var(--accent-primary)]"><Users className="h-6 w-6" /></div>
        <div className="min-w-0"><h4 className="break-words text-lg font-semibold">{member.fullName || 'Staff Member'}</h4><p className="break-words text-sm text-[var(--text-secondary)]">{member.position || 'Position not recorded'}</p><span className={`mt-2 inline-block rounded-full px-2.5 py-1 text-xs ${status === 'Active' ? 'bg-emerald-50 text-emerald-800' : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'}`}>{status}</span></div>
      </div>
      <section aria-label="Staff contact information" className="space-y-3">
        <h4 className="text-sm font-semibold">Contact</h4>
        {member.email ? <a href={`mailto:${encodeURIComponent(member.email)}`} className="flex min-h-11 items-center gap-3 rounded-lg border border-[var(--border-hairline)] px-3 py-2 text-sm hover:bg-[var(--bg-subtle)]"><Mail className="h-4 w-4 shrink-0" /><span className="break-all">{member.email}</span></a> : <p className="text-sm text-[var(--text-muted)]">Email not recorded</p>}
        {member.phone ? <a href={`tel:${member.phone.replace(/[^+\d]/g, '')}`} className="flex min-h-11 items-center gap-3 rounded-lg border border-[var(--border-hairline)] px-3 py-2 text-sm hover:bg-[var(--bg-subtle)]"><Phone className="h-4 w-4 shrink-0" /><span className="break-all">{member.phone}</span></a> : <p className="text-sm text-[var(--text-muted)]">Phone not recorded</p>}
      </section>
      <section aria-label="Staff assignment" className="space-y-3">
        <h4 className="text-sm font-semibold">Assignment</h4>
        <dl className="space-y-4 text-sm">{[
          ['Mission', labels.mission(member.missionId)],
          ['Region', labels.region(member.regionId)],
          ['District', labels.district(member.districtId)],
          ['Department', member.department || 'Not recorded'],
        ].map(([label, value]) => <div key={label}><dt className="text-xs text-[var(--text-muted)]">{label}</dt><dd className="mt-1 break-words">{value}</dd></div>)}</dl>
      </section>
      {member.notes && <section className="space-y-2"><h4 className="text-sm font-semibold">Notes</h4><p className="whitespace-pre-wrap break-words text-sm text-[var(--text-secondary)]">{member.notes}</p></section>}
    </div>
  </dialog>;
}
