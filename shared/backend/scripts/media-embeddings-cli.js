#!/usr/bin/env node
import { pathToFileURL } from 'url';
import { embedImageFromBuffer, embedImageFromUrl } from '../services/clipEmbedding.service.js';
import { getItemContentBuffer, getTemporaryDownloadReference } from '../services/graphDrive.service.js';
import {
  findMediaNeedingEmbedding,
  markMediaEmbeddingStatus,
  upsertMediaEmbedding,
} from '../db/repositories/mediaEmbeddings.repository.js';

function parseArgs(argv) {
  const options = {
    limit: 50,
    failedOnly: false,
    maxRetries: 3,
    eventId: null,
    clientId: null,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--failed-only') {
      options.failedOnly = true;
    } else if (arg === '--limit') {
      options.limit = Number(argv[++index]);
    } else if (arg === '--max-retries') {
      options.maxRetries = Number(argv[++index]);
    } else if (arg === '--event-id') {
      options.eventId = argv[++index];
    } else if (arg === '--client-id') {
      options.clientId = argv[++index];
    }
  }

  return options;
}

function mediaLabel(media) {
  return `${media.file_name || media.id} (${media.id})`;
}

export async function embedMedia(media) {
  if (!media.onedrive_drive_id || !media.onedrive_item_id) {
    throw new Error('Media row is missing OneDrive drive/item identifiers.');
  }

  await markMediaEmbeddingStatus(media.id, 'processing');
  const downloadUrl = await getTemporaryDownloadReference(media.onedrive_drive_id, media.onedrive_item_id);
  const embedded = downloadUrl
    ? await embedImageFromUrl(downloadUrl)
    : await embedImageFromBuffer(
      await getItemContentBuffer(media.onedrive_drive_id, media.onedrive_item_id),
      media.mime_type || 'application/octet-stream',
    );
  await upsertMediaEmbedding({
    mediaId: media.id,
    embedding: embedded.embedding,
    embeddingSpace: embedded.embeddingSpace,
    embeddingModel: embedded.modelVersion,
    modelName: embedded.modelName,
    modelVersion: embedded.modelVersion,
    source: 'image',
    contentSha256: media.metadata?.sha256 || media.metadata?.contentSha256 || null,
  });
}

export async function runEmbeddingBackfill(options = {}) {
  const mediaRows = await findMediaNeedingEmbedding(options);

  let completed = 0;
  let failed = 0;

  for (const media of mediaRows) {
    try {
      await embedMedia(media);
      completed += 1;
      if (!options.quiet) console.log(`embedded ${mediaLabel(media)}`);
    } catch (error) {
      failed += 1;
      await markMediaEmbeddingStatus(media.id, 'failed', { lastError: error.message }).catch(() => {});
      if (!options.quiet) console.error(`failed ${mediaLabel(media)}: ${error.message}`);
    }
  }

  const result = {
    scanned: mediaRows.length,
    completed,
    failed,
  };
  if (!options.quiet) console.log(JSON.stringify(result));
  return result;
}

async function run() {
  await runEmbeddingBackfill(parseArgs(process.argv.slice(2)));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
