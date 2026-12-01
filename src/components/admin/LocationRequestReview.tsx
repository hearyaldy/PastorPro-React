import { reportUserError } from '../../lib/userErrors';
import { useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { useMission } from '../../contexts/MissionContext';
import { db } from '../../lib/firebase';
import { resolveLocationRequest } from '../../lib/locationRequests';
import type { LocationRequest } from '../../types';
export function LocationRequestReview({ request, onClose }: { request: LocationRequest; onClose: () => void }) {
  const { profile, capabilities } = useAuth(); const { missions: allMissions, regions, districts } = useMission();
  // A mission admin claims an unclaimed request into their own mission only;
  // the mission picker itself must not list other missions.
  const missions = capabilities.canManageMissions ? allMissions : allMissions.filter(m => m.id === profile?.missionId);
  const [missionId, setMission] = useState(request.missionId || ''), [regionId, setRegion] = useState(request.regionId || ''), [districtId, setDistrict] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const resolve = async (decision: 'approved' | 'rejected') => {
    if (!profile || busy) return; setBusy(true); setError('');
    try { await resolveLocationRequest(db, request, profile.uid, decision, { missionId, regionId, districtId }); onClose(); } catch (err) { setError(reportUserError(err)); } finally { setBusy(false); }
  };
  return <div className="admin-modal-backdrop" role="dialog" aria-modal="true" aria-label="Review location request"><div className="admin-modal app-modal-panel"><header><h3>Review {request.type || 'church'} request</h3><button disabled={busy} onClick={onClose}>Close</button></header><p><strong>{request.name || request.churchName}</strong><br />Requested by {request.userName || request.userId}</p><p>{request.notes || 'No additional notes.'}</p><p>Approval creates one {request.type || 'church'} directory record and resolves this request together. Repeated approval will not create a second record.</p>
    {!request.missionId && <label>Assign mission<select value={missionId} onChange={e => { setMission(e.target.value); setRegion(''); setDistrict(''); }}><option value="">Choose mission</option>{missions.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>}
    {request.type === 'district' && <label>Parent region<select value={regionId} onChange={e => setRegion(e.target.value)}><option value="">Choose region</option>{regions.filter(r => r.missionId === missionId).map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>}
    {(!request.type || request.type === 'church') && <label>Parent district<select value={districtId} onChange={e => setDistrict(e.target.value)}><option value="">Choose district</option>{districts.filter(d => d.missionId === missionId).map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>}
    {!missionId && <p role="alert">This request needs a mission assignment before it can be approved.</p>}{error && <p role="alert" className="admin-error">{error}</p>}<footer><button disabled={busy} onClick={() => void resolve('rejected')}>Reject request</button><button className="admin-primary" disabled={busy || !missionId || request.type === 'district' && !regionId || (!request.type || request.type === 'church') && !districtId} onClick={() => void resolve('approved')}>{busy ? 'Saving…' : 'Approve & create location'}</button></footer></div></div>;
}
