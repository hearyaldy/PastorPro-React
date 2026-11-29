import { reportUserError } from '../lib/userErrors';
import { ExternalLink, FileText, FolderOpen, Link2, Play, Plus, Printer } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { collection, deleteDoc, doc, serverTimestamp } from 'firebase/firestore';
import { useAuth } from '../contexts/AuthContext';
import { useMission } from '../contexts/MissionContext';
import { useHierarchyLabels } from '../hooks/useHierarchyLabels';
import { auth, db } from '../lib/firebase';
import firebaseConfig from '../../firebase-applet-config.json';
import { safeResourceUrl } from '../lib/adminData';
import { saveResourceLink } from '../lib/resourceStorage';
import { hasAlias } from '../lib/missionReporting';
import { isoTimestamp } from '../lib/borangB';
import { CLOUD_HOSTING_NOTE, RESOURCE_CATEGORIES, RESOURCE_LABELS, resourceAction, resourceCategory, resourceLinkFields, resourceProvider } from '../lib/resourceLinks';
import { ReportPreview } from '../components/ReportPreview';
import { StatisticsCards } from '../components/StatisticsCards';
import type { PrintableReport } from '../lib/pdfReport';
import type { MissionResource } from '../types';

const blank = () => ({ title: '', url: '', missionId: '', category: 'document', description: '', tags: '' });
function ResourceIcon({ category }: { category: string }) {
  const Icon = category === 'folder' ? FolderOpen : category === 'video' ? Play : ['document', 'presentation', 'spreadsheet'].includes(category) ? FileText : Link2;
  return <Icon className="h-5 w-5 shrink-0 text-[var(--accent-primary)]" />;
}

export function ResourcesSettingsPage() {
  const { profile, capabilities } = useAuth();
  const { resources, missions } = useMission();
  const labels = useHierarchyLabels();
  const [search, setSearch] = useState(''), [category, setCategory] = useState(''), [mission, setMission] = useState(''), [sort, setSort] = useState('date');
  const [draft, setDraft] = useState<ReturnType<typeof blank> | null>(null);
  const [existing, setExisting] = useState<MissionResource | null>(null);
  const [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<PrintableReport | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const creationId = useRef('');
  const editorOpen = !!draft;
  useEffect(() => {
    if (!editorOpen) return;
    const panel = dialog.current;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panel?.showModal();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { panel?.close(); document.body.style.overflow = overflow; if (opener?.isConnected) opener.focus({ preventScroll: true }); };
  }, [editorOpen]);
  const visibleResources = useMemo(() => resources.filter(resource => resource.isActive || capabilities.canManageResources), [resources, capabilities.canManageResources]);
  const filtered = useMemo(() => visibleResources.filter(resource => `${resource.title} ${resource.description || ''} ${resource.tags?.join(' ') || ''}`.toLowerCase().includes(search.toLowerCase()) && (!category || resourceCategory(resource) === category) && (!mission || resource.missionId === mission)).sort((a, b) => sort === 'name' ? a.title.localeCompare(b.title) : sort === 'size' ? (b.fileSize || 0) - (a.fileSize || 0) : (isoTimestamp(b.createdAt) || '').localeCompare(isoTimestamp(a.createdAt) || '')), [visibleResources, search, category, mission, sort]);
  if (!profile) return null;
  const allowed = missions.filter(item => ['super_admin', 'admin'].includes(profile.userRole) || hasAlias(profile.missionId, item));
  const open = (resource: MissionResource | null) => {
    setExisting(resource); setError('');
    creationId.current = resource?.id || doc(collection(db, 'resources')).id;
    setDraft(resource ? { title: resource.title, url: resource.url, missionId: resource.missionId, category: resourceCategory(resource), description: resource.description || '', tags: resource.tags?.join(', ') || '' } : { ...blank(), missionId: allowed[0]?.id || '' });
  };
  const url = (resource: MissionResource) => { try { return safeResourceUrl(resource.url); } catch { return ''; } };
  const save = async () => {
    if (!draft || busy || !capabilities.canManageResources) return;
    setBusy(true); setError('');
    try {
      if (!allowed.some(item => item.id === draft.missionId)) throw new Error('Select a permitted mission.');
      if (!draft.title.trim()) throw new Error('Enter a resource title.');
      const link = safeResourceUrl(draft.url), id = existing?.id || creationId.current;
      const tags = [...new Set(draft.tags.split(',').map(tag => tag.trim()).filter(Boolean))];
      if (tags.length > 30 || tags.some(tag => tag.length > 80)) throw new Error('Use at most 30 tags, each no longer than 80 characters.');
      const uploadedBy = existing?.uploadedBy || profile.uid;
      await saveResourceLink(db, id, {
        id, missionId: draft.missionId, name: draft.title.trim(), title: draft.title.trim(), fileUrl: link, url: link,
        ...resourceLinkFields(draft.category), description: draft.description.trim(), tags,
        fileName: existing?.fileName || '', fileSize: existing?.fileSize || 0,
        uploaderName: existing?.uploaderName || profile.displayName, uploadedBy, userId: uploadedBy,
        uploadedAt: existing?.sourceData?.uploadedAt || existing?.sourceData?.createdAt || serverTimestamp(),
        createdAt: existing?.sourceData?.createdAt || existing?.sourceData?.uploadedAt || serverTimestamp(), isActive: existing?.isActive ?? true,
      }, existing?.sourceData || null, { projectId: firebaseConfig.projectId, databaseId: firebaseConfig.firestoreDatabaseId, getIdToken: async () => {
        if (!auth.currentUser) throw new Error('Sign in again before saving.');
        return auth.currentUser.getIdToken();
      } });
      setDraft(null);
    } catch (err) { setError(reportUserError(err)); }
    finally { setBusy(false); }
  };
  return <section className="admin-panel space-y-5">
    <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-4 space-y-2">
      <h3 className="font-semibold flex items-center gap-2"><Link2 className="h-5 w-5" />Online Resource Library</h3>
      <p className="text-sm text-[var(--text-secondary)]">{CLOUD_HOSTING_NOTE}</p>
      <p className="text-sm text-[var(--text-secondary)]">Add Google Drive or OneDrive folder links, shared documents, and video links such as YouTube or Vimeo. Folders open on their cloud provider; their contents are not imported into PastorPro.</p>
    </div>
    <StatisticsCards items={[{ label: 'Resource links', value: visibleResources.length, color: 'blue' }, { label: 'Cloud folders', value: visibleResources.filter(resource => resourceCategory(resource) === 'folder').length, color: 'purple' }, { label: 'Matching items', value: filtered.length, color: 'green' }]} />
    <div className="admin-controls">
      <label>Search resource library<input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search titles, descriptions or tags" /></label>
      <label>Resource mission<select aria-label="Resource mission" value={mission} onChange={event => setMission(event.target.value)}><option value="">All visible missions</option>{missions.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <label>Resource type<select aria-label="Resource type" value={category} onChange={event => setCategory(event.target.value)}><option value="">All types</option>{[...new Set([...RESOURCE_CATEGORIES, ...visibleResources.map(resourceCategory)])].map(type => <option key={type} value={type}>{RESOURCE_LABELS[type] || type}</option>)}</select></label>
      <label>Sort resources<select aria-label="Sort resources" value={sort} onChange={event => setSort(event.target.value)}><option value="date">Newest first</option><option value="name">Name</option><option value="size">Recorded file size</option></select></label>
      {capabilities.canManageResources && <button className="admin-primary" onClick={() => open(null)}><Plus className="h-4 w-4" />Add resource link</button>}
      <button type="button" className="admin-icon-btn" aria-label="Preview / print resource list" title="Preview / print resource list" onClick={() => setPreview({ title: 'Mission Resource Library', filename: 'Mission_Resources', sections: [{ title: 'Resource directory', columns: ['Name', 'Mission', 'Type', 'Provider', 'URL'], rows: filtered.map(resource => [resource.title, labels.mission(resource.missionId), RESOURCE_LABELS[resourceCategory(resource)] || resource.category, resourceProvider(resource.url), resource.url]) }] })}><Printer className="w-4 h-4" /></button>
    </div>
    {error && !draft && <p role="alert" className="admin-error">{error}</p>}
    <div className="admin-record-grid">{filtered.map(resource => {
      const link = url(resource), type = resourceCategory(resource);
      return <article key={resource.id} className="admin-record-card min-w-0">
        <div className="flex items-start gap-3"><ResourceIcon category={type} /><div className="min-w-0"><h3 className="break-words">{resource.title || 'Untitled resource'}</h3><p className="text-xs mt-1">{RESOURCE_LABELS[type] || type} · {resourceProvider(resource.url)}{!resource.isActive && ' · Inactive'}</p></div></div>
        {resource.description && <p className="whitespace-pre-wrap break-words">{resource.description}</p>}
        {type !== 'folder' && resource.fileName && <p className="break-words">{resource.fileName}{resource.fileSize ? ` · ${(resource.fileSize / 1024).toFixed(1)} KB` : ''}</p>}
        <p>{labels.mission(resource.missionId)}<br />Added by {resource.uploaderName || 'Mission administrator'} · {isoTimestamp(resource.createdAt)?.slice(0, 10) || 'Date not supplied'}</p>
        {!!resource.tags?.length && <p className="break-words">Tags: {resource.tags.join(', ')}</p>}
        <div className="admin-actions">
          {link ? <a href={link} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-2 border border-[var(--border-hairline)] rounded-lg px-4 py-3">{resourceAction(resource)}<ExternalLink className="h-4 w-4" /></a> : <p>Link is unavailable or invalid.</p>}
          {capabilities.canManageResources && allowed.some(item => hasAlias(resource.missionId, item)) && <>
            <button onClick={() => open(resource)}>Edit resource</button>
            {['super_admin', 'admin'].includes(profile.userRole) && <button disabled={busy} onClick={async () => {
              if (!confirm(`Delete the directory link “${resource.title}”? The cloud-hosted content is not deleted.`)) return;
              setBusy(true); setError('');
              try { await deleteDoc(doc(db, 'resources', resource.id)); } catch (err) { setError(reportUserError(err)); } finally { setBusy(false); }
            }}>Delete link</button>}
          </>}
        </div>
      </article>;
    })}</div>
    {!filtered.length && <p>No resources match these filters.{capabilities.canManageResources && ' Add a cloud folder, document or video link to get started.'}</p>}
    {draft && <dialog ref={dialog} aria-label="Resource link editor" onCancel={event => { event.preventDefault(); if (!busy) setDraft(null); }} className="m-auto w-[calc(100%-2rem)] max-w-3xl max-h-[90dvh] overflow-y-auto rounded-xl p-0 bg-[var(--bg-surface)] text-[var(--text-primary)] backdrop:bg-black/40">
      <form className="admin-modal !w-full !border-0" onSubmit={event => { event.preventDefault(); void save(); }}>
        <header><h3>{existing ? 'Edit resource link' : 'Add resource link'}</h3><button type="button" disabled={busy} onClick={() => setDraft(null)}>Close</button></header>
        <p className="text-sm text-[var(--text-secondary)]">{CLOUD_HOSTING_NOTE}</p>
        <fieldset disabled={busy} className="space-y-4 min-w-0">
          <div className="admin-form-grid">
            <label>Resource title<input autoFocus required maxLength={160} value={draft.title} onChange={event => setDraft({ ...draft, title: event.target.value })} placeholder="e.g. Mission training materials" /></label>
            <label>Resource link type<select aria-label="Resource link type" value={draft.category} onChange={event => setDraft({ ...draft, category: event.target.value })}>{[...new Set([draft.category, ...RESOURCE_CATEGORIES])].map(type => <option key={type} value={type}>{RESOURCE_LABELS[type] || type}</option>)}</select></label>
          </div>
          <label>Resource URL<input required type="url" maxLength={2048} value={draft.url} onChange={event => setDraft({ ...draft, url: event.target.value })} placeholder="https://drive.google.com/… or https://1drv.ms/…" /></label>
          {draft.url && <p className="text-xs text-[var(--text-muted)]">Host: {resourceProvider(draft.url)}</p>}
          {draft.category === 'folder' && <p className="text-sm text-[var(--text-secondary)]">Paste the folder’s sharing link. Members open the folder on Google Drive, OneDrive or your cloud provider to view its documents.</p>}
          <label>Resource assigned mission<select aria-label="Resource assigned mission" required disabled={!!existing} value={draft.missionId} onChange={event => setDraft({ ...draft, missionId: event.target.value })}><option value="">Choose mission</option>{allowed.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <label>Resource description<textarea aria-label="Resource description" rows={3} maxLength={1000} value={draft.description} onChange={event => setDraft({ ...draft, description: event.target.value })} placeholder="Explain what members can find here" /></label>
          <label>Resource tags (comma-separated)<input value={draft.tags} onChange={event => setDraft({ ...draft, tags: event.target.value })} placeholder="training, ministry, forms" /></label>
        </fieldset>
        {error && <p role="alert" className="admin-error">{error}</p>}
        <footer><button type="button" disabled={busy} onClick={() => setDraft(null)}>Cancel</button><button className="admin-primary" disabled={busy || !capabilities.canManageResources}>{busy ? 'Saving…' : 'Save resource link'}</button></footer>
      </form>
    </dialog>}
    {preview && <ReportPreview report={preview} onClose={() => setPreview(null)} />}
  </section>;
}
