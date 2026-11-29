import { useEffect, useState } from 'react';
import { limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import { ArrowRight, CalendarDays, Church as ChurchIcon, CreditCard, FileText, Globe2, Settings2, UserCheck, Users, Wrench } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { db } from '../../lib/firebase';
import { missionQuery } from '../../lib/queryScope';
import { readAudit } from '../../lib/adminData';
import type { AdminActivityLog } from '../../types';
import type { NavRouteId } from '../WorkspaceShell';
export function AdminHub({ onTab, onNavigate }: { onTab: (tab: 'unions' | 'missions' | 'regions' | 'districts' | 'churches' | 'approvals' | 'licenses' | 'utilities') => void; onNavigate?: (route: NavRouteId) => void }) {
  const { profile, capabilities } = useAuth(); const [activity, setActivity] = useState<AdminActivityLog[]>([]), [error, setError] = useState('');
  useEffect(() => { if (!profile || !capabilities.canManageUsers) return; return onSnapshot(query(missionQuery(db, 'admin_activity', profile), orderBy('createdAt', 'desc'), limit(10)), snap => { setActivity(snap.docs.map(d => readAudit(d.id, d.data()))); setError(''); }, () => { setActivity([]); setError('Recent activity is unavailable. Check your connection and audit permissions.'); }); }, [profile?.uid, profile?.userRole, profile?.missionId, capabilities.canManageUsers]);
  if (!profile) return null;
  const cards = [
    ...(capabilities.canManageUsers ? [{ title: 'Accounts & approvals', text: 'Review access, roles and assignments.', icon: UserCheck, action: () => onTab('approvals') }] : []),
    ...(capabilities.canManageMissions ? [{ title: 'Unions & missions', text: 'Manage the organizational directory.', icon: Globe2, action: () => onTab('missions') }] : []),
    ...(capabilities.canManageHierarchy ? [{ title: 'Church management', text: 'Membership, classifications and elder contacts.', icon: ChurchIcon, action: () => onTab('churches') }, { title: 'Diagnostics & exports', text: 'Review duplicates and unavailable assignments.', icon: Wrench, action: () => onTab('utilities') }] : []),
    ...(profile.userRole === 'super_admin' ? [{ title: 'Mission licenses & invoices', text: 'Plans, billing cycles, setup fees and printable invoices.', icon: CreditCard, action: () => onTab('licenses') }] : []),
    ...(onNavigate ? [{ title: 'Staff, requests & audit', text: 'Staff profiles, imports and location approvals.', icon: Users, action: () => onNavigate('admin-users') }, ...(['super_admin', 'admin'].includes(profile.userRole) ? [{ title: 'Department report forms', text: 'Build questions and review quarterly responses.', icon: FileText, action: () => onNavigate('admin-department-forms') }] : []), { title: 'Events & resources', text: 'Manage mission events and the shared resource directory.', icon: CalendarDays, action: () => onNavigate('calendar') }, ...(['super_admin', 'admin'].includes(profile.userRole) ? [{ title: 'Registration settings', text: 'Manage the shared allowed-email-domain list.', icon: Settings2, action: () => onNavigate('settings') }] : [])] : []),
  ];
  return <section className="admin-panel space-y-5"><div><h2>Administration workspace</h2><p>Choose a management area. Your assigned role determines which records you can change.</p></div><div className="admin-record-grid">{cards.map(card => <article className="admin-record-card" key={card.title}>
    <div className="admin-record-head">
      <div className="admin-record-avatar"><card.icon className="w-5 h-5" /></div>
      <div className="admin-record-heading"><div className="admin-record-title">{card.title}</div></div>
    </div>
    <div className="admin-record-fields"><p className="text-xs text-[var(--text-secondary)]">{card.text}</p></div>
    <div className="admin-record-footer"><span /><button type="button" className="admin-icon-btn" aria-label={`Open ${card.title}`} title={`Open ${card.title}`} onClick={card.action}><ArrowRight className="w-4 h-4" /></button></div>
  </article>)}</div><section className="admin-record-card"><h3>Recent administrative activity</h3>{error && <p role="alert">{error}</p>}{!error && !activity.length && <p>No recent activity is available.</p>}<ol>{activity.map(item => <li className="py-3 border-b border-[var(--border-hairline)]" key={item.id}><strong>{item.action.replaceAll('_', ' ')}</strong><p>{item.summary} · {item.actorName}</p></li>)}</ol></section></section>;
}
