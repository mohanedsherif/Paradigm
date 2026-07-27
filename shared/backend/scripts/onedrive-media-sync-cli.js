#!/usr/bin/env node
import '../config/env.js';
import { syncOneDriveMediaToPostgres } from '../services/oneDriveMediaIngestion.service.js';

function parseArgs(argv) {
  const options = {
    q: '',
    folderId: '',
    category: '',
    date: '',
    limit: 100,
    maxPages: 1,
    recursive: false,
    maxFolders: 100,
    dryRun: true,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--write') {
      options.dryRun = false;
    } else if (arg === '--recursive') {
      options.recursive = true;
    } else if (arg === '--q') {
      options.q = argv[++index] || '';
    } else if (arg === '--folder-id') {
      options.folderId = argv[++index] || '';
    } else if (arg === '--category') {
      options.category = argv[++index] || '';
    } else if (arg === '--date') {
      options.date = argv[++index] || '';
    } else if (arg === '--limit') {
      options.limit = Number(argv[++index]);
    } else if (arg === '--max-pages') {
      options.maxPages = Number(argv[++index]);
    } else if (arg === '--max-folders') {
      options.maxFolders = Number(argv[++index]);
    }
  }

  return options;
}

const result = await syncOneDriveMediaToPostgres(parseArgs(process.argv.slice(2)));
console.log(JSON.stringify({
  dryRun: result.dryRun,
  visitedFolderCount: result.visitedFolderCount,
  importedCount: result.importedCount,
  skippedCount: result.skippedCount,
  sampleImported: result.imported.slice(0, 5).map((item) => ({
    id: item.id,
    oneDriveItemId: item.oneDriveItemId || item.onedrive_item_id,
    fileName: item.fileName || item.file_name,
    mimeType: item.mimeType || item.mime_type,
    folderPath: item.folderPath || item.folder_path,
  })),
  sampleSkipped: result.skipped.slice(0, 5),
}, null, 2));
