import { Timestamp, doc, runTransaction, serverTimestamp, type Firestore } from 'firebase/firestore';
import { reportRevision } from './borangB';
import { ReportConflictError } from './borangBStorage';
import type { AdminActivityLog, Department, GlobalEvent, LocationRequest, MissionResource } from '../types';

export const DEFAULT_EMAIL_DOMAINS = ['sabahadventist.org', 'gmail.com'];
export function emailDomains(raw: Record<string, unknown>): string[] {
  const list = Array.isArray(raw.domains) ? raw.domains : Array.isArray(raw.allowedDomains) ? raw.allowedDomains : DEFAULT_EMAIL_DOMAINS;
  return [...new Set(list.filter((v): v is string => typeof v === 'string').map(v => v.trim().toLowerCase()).filter(Boolean))];
}
export function validateDomains(input: string | string[]): string[] {
  const list = [...new Set((Array.isArray(input) ? input : input.split(/[,\n]/)).map(v => v.trim().toLowerCase()).filter(Boolean))];
  if (list.length > 50 || list.some(v => !/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(v))) throw new Error('Enter valid email domains, such as example.org (maximum 50).');
  return list;
}
export const localDateTime = (value: unknown): string => {
  const date = value && typeof value === 'object' && 'toDate' in value ? (value as Timestamp).toDate() : new Date(String(value || ''));
  if (!Number.isFinite(date.getTime())) return '';
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}T${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
};
export function readGlobalEvent(id: string, raw: Record<string, unknown>): GlobalEvent {
  const time = localDateTime(raw.dateTime) || String(raw.startDate || '');
  return { ...raw, id, missionId: String(raw.missionId || ''), title: String(raw.title || ''), category: String(raw.department ?? raw.category ?? ''),
    startDate: time.slice(0, 10), endDate: String(raw.endDate || time.slice(0, 10)), description: String(raw.notes ?? raw.description ?? ''),
    isActive: raw.isActive !== false, createdBy: String(raw.createdBy || ''), dateTimeLocal: time, sourceData: raw };
}
export function readResource(id: string, raw: Record<string, unknown>): MissionResource {
  return { ...raw, id, missionId: String(raw.missionId || ''), title: String(raw.name ?? raw.title ?? ''), url: String(raw.fileUrl ?? raw.url ?? ''),
    linkType: raw.linkType === 'folder' || raw.linkType === 'document' || raw.linkType === 'video' || raw.linkType === 'link' ? raw.linkType : undefined,
    category: String(raw.category || 'other'), description: String(raw.description || ''), uploadedBy: String(raw.uploadedBy || ''),
    uploaderName: String(raw.uploaderName || ''), fileName: String(raw.fileName || ''), fileSize: Number(raw.fileSize) || 0,
    tags: Array.isArray(raw.tags) ? raw.tags.filter((v): v is string => typeof v === 'string') : [], createdAt: raw.uploadedAt ?? raw.createdAt, isActive: raw.isActive !== false, sourceData: raw };
}
export function readRequest(id: string, raw: Record<string, unknown>): LocationRequest {
  return { ...raw, id, type: raw.type === 'region' || raw.type === 'district' ? raw.type : 'church', name: String(raw.name ?? raw.churchName ?? ''),
    userId: String(raw.requestedBy ?? raw.userId ?? ''), userName: String(raw.requestedByName ?? raw.userName ?? ''), userEmail: String(raw.userEmail || ''),
    churchName: String(raw.churchName ?? raw.name ?? ''), notes: String(raw.note ?? raw.notes ?? ''), status: String(raw.status || 'pending') as LocationRequest['status'], sourceData: raw };
}
export function readAudit(id: string, raw: Record<string, unknown>): AdminActivityLog {
  return { ...raw, id, actorId: String(raw.actorId || ''), actorName: String(raw.actorName || 'Administrator'), action: String(raw.action ?? raw.title ?? 'Activity'),
    summary: String(raw.summary ?? raw.subtitle ?? ''), targetType: String(raw.targetType ?? raw.type ?? ''), createdAt: raw.createdAt };
}
export function safeResourceUrl(value: string): string {
  let url: URL;
  try { url = new URL(value.trim()); } catch { throw new Error('Enter a valid online sharing URL, starting with https://.'); }
  if (!['https:', 'http:'].includes(url.protocol)) throw new Error('Use an http or https resource URL.');
  if (url.username || url.password) throw new Error('Use a sharing link without a username or password in the URL.');
  if (url.href.length > 2048) throw new Error('Use a sharing link no longer than 2,048 characters.');
  return url.href;
}
/** Compare the actual stored snapshot, then merge only fields owned by this editor. */
export async function saveAdminRecord(db: Firestore, path: string, data: Record<string, unknown>, source: Record<string, unknown> | null) {
  const ref = doc(db, path);
  await runTransaction(db, async tx => {
    const current = await tx.get(ref);
    if (source ? !current.exists() || reportRevision(current.data()) !== reportRevision(source) : current.exists()) throw new ReportConflictError('This record changed. Reload it before saving; your entries are still visible.');
    tx.set(ref, { ...data, updatedAt: serverTimestamp() }, { merge: true });
  });
}
export function churchFields(id: string, actor: string, draft: Record<string, unknown>, source: Record<string, unknown> | null) {
  const name = String(draft.name || '').trim();
  return { ...draft, id, name, churchName: name, userId: String(source?.userId || actor), elderName: String(draft.elderName || ''), elderEmail: String(draft.elderEmail || ''), elderPhone: String(draft.elderPhone || ''),
    status: String(draft.status || source?.status || 'organizedChurch'), ...(!source?.createdAt ? { createdAt: serverTimestamp() } : {}) };
}
export function staffFields(id: string, actor: string, draft: Record<string, unknown>, source: Record<string, unknown> | null) {
  return { ...draft, id, name: String(draft.fullName || '').trim(), role: String(draft.position || '').trim(), mission: String(draft.missionId || ''),
    district: String(draft.districtId || ''), region: String(draft.regionId || ''), createdBy: String(source?.createdBy || actor), ...(!source?.createdAt ? { createdAt: serverTimestamp() } : {}) };
}

export function readDepartment(id: string, raw: Record<string, unknown>, path: string, missionId?: string): Department {
  return { ...raw, id, name: String(raw.name || ''), missionId: missionId || String(raw.missionId ?? raw.mission ?? ''),
    resourceUrl: String(raw.formUrl ?? raw.resourceUrl ?? ''), icon: String(raw.icon || 'dashboard'),
    color: typeof raw.color === 'number' ? raw.color : undefined, isActive: raw.isActive !== false, sourcePath: path, sourceData: raw };
}
