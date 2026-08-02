import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const enabled = process.env.RUN_MICROSOFT_GRAPH_MUTATION_TESTS === 'true';

function fixtureBytes(size) {
  const seed = Buffer.from('Paradigm Microsoft Graph resumable upload fixture\n');
  const result = Buffer.alloc(size);
  for (let offset = 0; offset < result.length; offset += seed.length) {
    seed.copy(result, offset, 0, Math.min(seed.length, result.length - offset));
  }
  return result;
}

async function waitForThumbnail(storage, driveId, itemId) {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const sets = await storage.getThumbnail(driveId, itemId);
    const thumbnailUrl = sets[0]?.medium?.url || sets[0]?.small?.url || sets[0]?.large?.url;
    if (thumbnailUrl) {
      const response = await fetch(thumbnailUrl);
      assert.equal(response.ok, true, `Thumbnail download returned ${response.status}.`);
      assert.ok((await response.arrayBuffer()).byteLength > 0, 'Thumbnail response was empty.');
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
  assert.fail('Microsoft Graph did not generate a thumbnail within 20 seconds.');
}

test('isolated Microsoft Graph upload/resume/move/delete/thumbnail/download lifecycle', { skip: !enabled, timeout: 180_000 }, async () => {
  const configuredTestDrive = process.env.MICROSOFT_TEST_DRIVE_ID;
  if (configuredTestDrive) process.env.MICROSOFT_DRIVE_ID = configuredTestDrive;

  const [{ OneDriveStorageService }, graphDrive] = await Promise.all([
    import('../services/storage/OneDriveStorageService.js'),
    import('../services/graphDrive.service.js')
  ]);
  const storage = new OneDriveStorageService();
  const thumbnailPng = await readFile(new URL('../../../frontend/public/paradigm-logo-3.png', import.meta.url));
  const { drive } = await storage.getDrive();
  if (configuredTestDrive) {
    assert.equal(drive.id, configuredTestDrive, 'Resolved drive is not MICROSOFT_TEST_DRIVE_ID.');
  } else {
    assert.equal(
      process.env.MICROSOFT_GRAPH_ISOLATED_FOLDER_ACKNOWLEDGED,
      'true',
      'Set MICROSOFT_TEST_DRIVE_ID or explicitly acknowledge isolated-folder testing.'
    );
  }

  const driveRoot = await graphDrive.getDriveRoot(drive.id);
  const runName = `Paradigm-Graph-Lifecycle-${new Date().toISOString().replace(/[:.]/g, '-')}-${crypto.randomUUID()}`;
  let isolatedRoot = null;

  try {
    isolatedRoot = await storage.createFolder(drive.id, driveRoot.id, runName);
    assert.equal(isolatedRoot.name, runName);
    assert.equal(isolatedRoot.parentReference?.id, driveRoot.id);

    const source = await storage.createFolder(drive.id, isolatedRoot.id, 'source');
    const destination = await storage.createFolder(drive.id, isolatedRoot.id, 'destination');

    const image = await storage.uploadSmallFile(
      drive.id,
      source.id,
      'thumbnail-fixture.png',
      thumbnailPng,
      { contentType: 'image/png' }
    );
    assert.ok(image.id);
    assert.deepEqual(await graphDrive.getItemContentBuffer(drive.id, image.id), thumbnailPng);
    await waitForThumbnail(storage, drive.id, image.id);

    const chunkSize = 320 * 1024;
    const resumableBytes = fixtureBytes(chunkSize * 2 + 101);
    const session = await storage.createUploadSession(drive.id, source.id, 'resumable-fixture.bin');
    const firstChunk = await storage.uploadChunk(session.uploadUrl, resumableBytes.subarray(0, chunkSize), {
      start: 0,
      end: chunkSize - 1,
      total: resumableBytes.length
    });
    assert.equal(firstChunk.completed, false);

    const resumed = await storage.resumeUpload(session.uploadUrl);
    assert.ok(Array.isArray(resumed.nextExpectedRanges));
    const nextOffset = Number(String(resumed.nextExpectedRanges[0]).split('-')[0]);
    assert.equal(nextOffset, chunkSize);

    const resumedItem = await storage.uploadLargeFile(drive.id, source.id, 'resumable-fixture.bin', resumableBytes, {
      uploadUrl: session.uploadUrl,
      startOffset: nextOffset,
      chunkSizeBytes: chunkSize
    });
    assert.ok(resumedItem.id);
    assert.deepEqual(await graphDrive.getItemContentBuffer(drive.id, resumedItem.id), resumableBytes);

    const moved = await storage.moveItem(drive.id, image.id, destination.id, 'moved-thumbnail-fixture.png');
    assert.equal(moved.id, image.id);
    assert.equal(moved.name, 'moved-thumbnail-fixture.png');
    assert.equal(moved.parentReference?.id, destination.id);
    assert.deepEqual(await graphDrive.getItemContentBuffer(drive.id, moved.id), thumbnailPng);

    await storage.deleteItem(drive.id, moved.id);
    assert.equal((await storage.verifyItemExists(drive.id, moved.id)).exists, false);
    await storage.deleteItem(drive.id, resumedItem.id);
    assert.equal((await storage.verifyItemExists(drive.id, resumedItem.id)).exists, false);
  } finally {
    if (isolatedRoot?.id && isolatedRoot.name === runName && isolatedRoot.parentReference?.id === driveRoot.id) {
      await storage.deleteItem(drive.id, isolatedRoot.id);
      assert.equal((await storage.verifyItemExists(drive.id, isolatedRoot.id)).exists, false);
    }
  }
});
