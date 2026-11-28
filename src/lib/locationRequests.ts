import { doc, runTransaction, serverTimestamp, type Firestore } from 'firebase/firestore';
import { churchFields } from './adminData';
import type { LocationRequest } from '../types';

/** Stable target identity and a single transaction make retries create at most one directory entry. */
export async function resolveLocationRequest(db: Firestore, request: LocationRequest, actor: string, decision: 'approved' | 'rejected', selection: { regionId?: string; districtId?: string; missionId?: string } = {}) {
  return runTransaction(db, async tx => {
    const ref = doc(db, 'locationRequests', request.id), snapshot = await tx.get(ref);
    if (!snapshot.exists()) throw new Error('The request no longer exists.');
    const raw = snapshot.data();
    if (raw.status !== 'pending') {
      if (raw.status === decision) return String(raw.targetId || '');
      throw new Error('This request has already been resolved. Reload the list.');
    }
    const resolution = { status: decision, resolvedBy: actor, reviewedBy: actor, resolvedAt: serverTimestamp(), updatedAt: serverTimestamp() };
    if (decision === 'rejected') { tx.update(ref, resolution); return ''; }
    const missionId = String(selection.missionId || raw.missionId || ''), type = raw.type === 'region' || raw.type === 'district' ? raw.type : 'church';
    if (!missionId) throw new Error('The request has no mission ID. An administrator must reconcile its assignment before approval.');
    const parentMission = await tx.get(doc(db, 'missions', missionId));
    if (!parentMission.exists()) throw new Error('The assigned mission is unavailable.');
    const name = String(raw.name ?? raw.churchName ?? '');
    if (!name.trim()) throw new Error('The requested location has no name.');
    const collection = type === 'region' ? 'regions' : type === 'district' ? 'districts' : 'churches';
    const target = doc(db, collection, request.id), targetSnapshot = await tx.get(target);
    if (targetSnapshot.exists()) throw new Error('The proposed directory ID is already in use. Review the request instead of replacing an existing record.');
    let data: Record<string, unknown> = { missionId, name, code: name.trim().slice(0, 3).toUpperCase(), isActive: true, createdBy: actor, originRequestId: request.id, createdAt: serverTimestamp(), updatedAt: serverTimestamp() };
    if (type === 'district') {
      const regionId = selection.regionId || String(raw.regionId || '');
      if (!regionId) throw new Error('Choose the parent region.');
      const region = await tx.get(doc(db, 'regions', regionId));
      if (!region.exists() || region.data().missionId !== missionId) throw new Error('The region must belong to the request mission.');
      data.regionId = regionId;
    } else if (type === 'church') {
      if (!selection.districtId) throw new Error('Choose an existing parent district for this church.');
      const district = await tx.get(doc(db, 'districts', selection.districtId));
      if (!district.exists() || district.data().missionId !== missionId) throw new Error('The district must belong to the request mission.');
      data = churchFields(request.id, actor, { name, missionId, districtId: selection.districtId, regionId: district.data().regionId, memberCount: 0, status: 'organizedChurch', isActive: true, originRequestId: request.id, updatedAt: serverTimestamp() }, null);
    }
    tx.set(target, data); tx.update(ref, { ...resolution, targetId: request.id, ...(raw.missionId ? {} : { missionId }) });
    return request.id;
  });
}
