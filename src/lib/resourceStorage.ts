import type { Firestore } from 'firebase/firestore';
import { saveAdminRecord } from './adminData';
import { createReportOnce, ReportConflictError } from './borangBStorage';

export async function saveResourceLink(db: Firestore, id: string, fields: Record<string, unknown>, source: Record<string, unknown> | null, options: { projectId: string; databaseId: string; getIdToken: () => Promise<string>; commitUrl?: string }) {
  if (source) return saveAdminRecord(db, `resources/${id}`, fields, source);
  // Mission-scoped readers cannot read a missing document to start a transaction.
  // Conditional creation avoids widening reads and never overwrites an existing link.
  const resource = `projects/${options.projectId}/databases/${options.databaseId}/documents`;
  const serverTimestampFields = ['createdAt', 'uploadedAt', 'updatedAt'];
  const payload = Object.fromEntries(Object.entries(fields).filter(([key]) => !serverTimestampFields.includes(key)));
  try {
    await createReportOnce({ commitUrl: options.commitUrl || `https://firestore.googleapis.com/v1/${resource}:commit`, documentName: `${resource}/resources/${id}`, idToken: await options.getIdToken(), payload, serverTimestampFields });
  } catch (error) {
    if (error instanceof ReportConflictError) throw new ReportConflictError('This resource link was already saved. Close this form and open the saved link before editing.');
    throw error;
  }
}
