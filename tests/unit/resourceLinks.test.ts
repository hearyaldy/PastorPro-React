import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readResource, safeResourceUrl } from '../../src/lib/adminData';
import { resourceAction, resourceCategory, resourceLinkFields, resourceProvider } from '../../src/lib/resourceLinks';

test('cloud folders retain Flutter category compatibility and original sharing URLs', () => {
  const url = 'https://tenant.sharepoint.com/:f:/s/Mission/Example?e=SharingToken';
  const resource = readResource('folder', { name: 'Mission Folder', fileUrl: url, ...resourceLinkFields('folder'), extension: 'preserve' });
  assert.equal(resource.category, 'other'); assert.equal(resourceCategory(resource), 'folder');
  assert.equal(resourceAction(resource), 'Open folder'); assert.equal(resource.url, url);
  assert.equal(resource.sourceData?.extension, 'preserve');
  for (const category of ['document', 'presentation', 'spreadsheet', 'image', 'video', 'audio', 'other']) assert.equal(resourceLinkFields(category).category, category);
  assert.equal(resourceCategory(readResource('legacy', { name: 'Old Guide', category: 'document' })), 'document');
  assert.equal(resourceAction(readResource('video', { category: 'video' })), 'Watch video');
});

test('provider detection uses complete host names and preserves cloud tokens without fetching content', () => {
  for (const [url, provider] of [['https://drive.google.com/drive/folders/abc?usp=sharing', 'Google Drive'], ['https://docs.google.com/document/d/abc/edit', 'Google Drive'], ['https://1drv.ms/f/example', 'OneDrive'], ['https://onedrive.live.com/?id=abc', 'OneDrive'], ['https://tenant.sharepoint.com/folder', 'OneDrive / SharePoint'], ['https://youtu.be/example', 'YouTube'], ['https://vimeo.com/123', 'Vimeo']]) assert.equal(resourceProvider(url), provider);
  assert.equal(resourceProvider('https://drive.google.com.example.org/folder'), 'drive.google.com.example.org');
  const long = `https://1drv.ms/f/example?token=${'a'.repeat(1000)}`;
  assert.equal(safeResourceUrl(long), long);
  for (const unsafe of ['file:///local/guide.pdf', 'javascript:alert(1)', 'data:text/plain,test', 'blob:https://example.org/id', 'not a URL', 'https://user:secret@example.org/document', `https://example.org/${'a'.repeat(2048)}`]) assert.throws(() => safeResourceUrl(unsafe));
});
