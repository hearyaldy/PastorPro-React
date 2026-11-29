import type { MissionResource } from '../types';

export const RESOURCE_CATEGORIES = ['folder', 'document', 'presentation', 'spreadsheet', 'image', 'video', 'audio', 'other'] as const;
export const RESOURCE_LABELS: Record<string, string> = { folder: 'Cloud Folder', document: 'Document', presentation: 'Presentation', spreadsheet: 'Spreadsheet', image: 'Image', video: 'Video', audio: 'Audio', other: 'Other Link' };
export const CLOUD_HOSTING_NOTE = 'All files must be hosted online in cloud storage or another online service. PastorPro saves links only; file uploads are not available. Set the sharing permissions on the source so your intended users can open it.';

export function resourceCategory(resource: MissionResource): string {
  return resource.linkType === 'folder' ? 'folder' : resource.category;
}

/** Keep Flutter's category enum intact; folders use additive metadata. */
export function resourceLinkFields(category: string) {
  return { category: category === 'folder' ? 'other' : category, linkType: category === 'folder' ? 'folder' : category === 'video' ? 'video' : ['document', 'presentation', 'spreadsheet'].includes(category) ? 'document' : 'link' } as const;
}

export function resourceProvider(link: string): string {
  try {
    const host = new URL(link).hostname.toLowerCase();
    if (host === 'drive.google.com' || host === 'docs.google.com') return 'Google Drive';
    if (host === '1drv.ms' || host === 'onedrive.live.com') return 'OneDrive';
    if (host === 'sharepoint.com' || host.endsWith('.sharepoint.com')) return 'OneDrive / SharePoint';
    if (host === 'youtu.be' || host === 'youtube.com' || host.endsWith('.youtube.com')) return 'YouTube';
    if (host === 'vimeo.com' || host.endsWith('.vimeo.com')) return 'Vimeo';
    return host || 'Online Link';
  } catch { return 'Online Link'; }
}

export function resourceAction(resource: MissionResource): string {
  return resourceCategory(resource) === 'folder' ? 'Open folder' : resource.category === 'video' ? 'Watch video' : ['document', 'presentation', 'spreadsheet'].includes(resource.category) ? 'Open document' : 'Open resource';
}
