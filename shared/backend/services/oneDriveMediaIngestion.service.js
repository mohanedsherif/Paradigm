import { searchOneDriveMedia } from './oneDriveMediaSearch.service.js';
import { upsertOneDriveMediaMetadata } from '../db/repositories/media.repository.js';

function clean(value = '') {
  return String(value || '').trim();
}

function isImage(item = {}) {
  return item.type === 'image' && String(item.mimeType || '').toLowerCase().startsWith('image/');
}

function toMediaInput(item = {}, driveId) {
  return {
    oneDriveDriveId: driveId,
    oneDriveItemId: item.id,
    folderId: item.folderId || null,
    folderPath: item.folderPath || null,
    fileName: item.name,
    mimeType: item.mimeType || null,
    fileSize: item.size || null,
    uploadedAt: item.createdAt || null,
    metadata: {
      source: 'onedrive-search',
      webUrl: item.webUrl || '',
      thumbnailUrl: item.thumbnailUrl || '',
      event: item.event || '',
      category: item.category || '',
      location: item.location || '',
      date: item.date || '',
      modifiedAt: item.modifiedAt || '',
    },
  };
}

export async function syncOneDriveMediaToPostgres({
  q = '',
  folderId = '',
  category = '',
  date = '',
  limit = 100,
  maxPages = 1,
  recursive = false,
  maxFolders = 100,
  dryRun = true,
} = {}) {
  const pageLimit = Math.min(100, Math.max(1, Number(limit) || 100));
  const pageCount = Math.min(25, Math.max(1, Number(maxPages) || 1));
  const folderLimit = Math.min(1000, Math.max(1, Number(maxFolders) || 100));
  const imported = [];
  const skipped = [];
  const folders = [clean(folderId)];
  const visitedFolders = new Set();

  while (folders.length && visitedFolders.size < folderLimit) {
    const currentFolderId = folders.shift() || '';
    if (visitedFolders.has(currentFolderId)) continue;
    visitedFolders.add(currentFolderId);
    let cursor = '';

    for (let page = 0; page < pageCount; page += 1) {
      const result = await searchOneDriveMedia({
        q: clean(q),
        folderId: currentFolderId,
        category: clean(category),
        date: clean(date),
        limit: pageLimit,
        cursor,
      });

      for (const item of result.items || []) {
        if (item.type === 'folder') {
          if (recursive && item.id) folders.push(item.id);
          skipped.push({ id: item.id, name: item.name, reason: 'folder' });
          continue;
        }
        if (!isImage(item)) {
          skipped.push({ id: item.id, name: item.name, reason: 'not_image' });
          continue;
        }
        const driveId = item.driveId || item.parentReference?.driveId || result.driveId;
        if (!driveId) {
          skipped.push({ id: item.id, name: item.name, reason: 'missing_drive_id' });
          continue;
        }

        const input = toMediaInput(item, driveId);
        imported.push(dryRun ? { ...input, dryRun: true } : await upsertOneDriveMediaMetadata(input));
      }

      cursor = result.nextCursor || '';
      if (!cursor) break;
    }
  }

  return {
    dryRun,
    visitedFolderCount: visitedFolders.size,
    importedCount: imported.length,
    skippedCount: skipped.length,
    imported,
    skipped,
  };
}
