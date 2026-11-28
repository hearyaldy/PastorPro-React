import { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { readMissionLicense, type MissionLicense } from '../../lib/missionLicenses';
export function MissionLicenseStatus({ missionId, showEmpty = false, compact = false }: { missionId: string; showEmpty?: boolean; compact?: boolean }) {
  const [state, setState] = useState<{ missionId: string; license: MissionLicense | null; error: string } | null>(null);
  useEffect(() => onSnapshot(doc(db, 'mission_licenses', missionId), snapshot => setState({ missionId, license: snapshot.exists() ? readMissionLicense(missionId, snapshot.data()) : null, error: '' }), () => setState({ missionId, license: null, error: 'Mission license status is unavailable. Check connection and license-read permissions.' })), [missionId]);
  const textClass = compact ? 'text-xs text-[var(--text-muted)]' : 'text-sm';
  if (state?.missionId !== missionId) return showEmpty ? <p role="status" className={textClass}>Loading mission license…</p> : null;
  if (state.error) return <p role="status" className={textClass}>{compact ? 'License unavailable' : state.error}</p>;
  if (!state.license) return showEmpty ? <p className={compact ? textClass : 'admin-record-card text-sm'}>{compact ? 'License not set' : 'No license information has been recorded for this mission.'}</p> : null;
  const record = state.license;
  if (compact) return <span className={textClass}>
    <span className="capitalize">{record.plan} license · {record.status}</span>
    {record.expiresAt && <span> · Expires {record.expiresAt}</span>}
  </span>;
  return <aside className="admin-record-card space-y-3">
    <h3 className="font-semibold">Mission license · {record.plan}</h3>
    <p className="text-sm">Recorded status: <span className="capitalize">{record.status}</span></p>
    <dl className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
      <div><dt className="text-[var(--text-secondary)]">Billing cycle</dt><dd className="capitalize">{record.billingCycle}</dd></div>
      <div><dt className="text-[var(--text-secondary)]">Starts on</dt><dd>{record.startDate || 'Not set'}</dd></div>
      <div><dt className="text-[var(--text-secondary)]">Expiry</dt><dd>{record.expiresAt || 'Not set'}</dd></div>
    </dl>
    <p className="text-sm text-[var(--text-secondary)]">This status is informational and does not restrict app features.</p>
  </aside>;
}
