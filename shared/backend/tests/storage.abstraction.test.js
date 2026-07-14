import assert from 'node:assert/strict';
import test from 'node:test';
import { MockStorageService } from '../services/storage/MockStorageService.js';
import {
  buildEventWorkspaceFolderPath,
  buildSubmissionFolderPath,
  ensureEventWorkspaceFolderStructure,
  ensureSubmissionFolderStructure,
  previewSubmissionDestinations
} from '../services/folderStructure.service.js';

const podium = { id: 'podium', name: 'Podium', folderName: 'Podium' };
const backdrop = { id: 'backdrop', name: 'Backdrop', folderName: 'Backdrop' };

test('builds event then version then category destination', () => {
  assert.equal(buildSubmissionFolderPath({ eventName: 'Valeo', submissionDate: '2026-07-13', location: 'New Cairo', versionNumber: 1, category: podium }), 'Paradigm-Studio/Events/Valeo/2026/Valeo_2026-07-13_NewCairo/V01/Podium');
});

test('folder creation is idempotent and only creates used categories', async () => {
  const storage = new MockStorageService();
  const input = { driveId: 'mock-drive', rootItemId: 'root', eventName: 'Valeo', submissionDate: '2026-07-13', location: 'New Cairo', versionNumber: 1, categories: [podium] };
  const first = await ensureSubmissionFolderStructure(storage, input);
  const countAfterFirst = storage.items.size;
  const second = await ensureSubmissionFolderStructure(storage, input);
  assert.equal(storage.items.size, countAfterFirst);
  assert.equal(first.categoryFolders.podium.id, second.categoryFolders.podium.id);
  assert.equal(await storage.findChildFolder('mock-drive', first.versionFolder.id, 'Backdrop'), null);
});

test('event intake creates one event workspace with every category folder', async () => {
  const storage = new MockStorageService();
  const input = { driveId: 'mock-drive', rootItemId: 'root', eventName: 'Valeo Launch', eventDate: '2026-07-13', categories: [podium, backdrop] };
  const first = await ensureEventWorkspaceFolderStructure(storage, input);
  const countAfterFirst = storage.items.size;
  const second = await ensureEventWorkspaceFolderStructure(storage, input);

  assert.equal(buildEventWorkspaceFolderPath(input).join('/'), 'Paradigm-Studio/Events/ValeoLaunch_2026-07-13');
  assert.equal(first.path, 'Paradigm-Studio/Events/ValeoLaunch_2026-07-13');
  assert.ok(await storage.findChildFolder('mock-drive', first.eventFolder.id, 'Podium'));
  assert.ok(await storage.findChildFolder('mock-drive', first.eventFolder.id, 'Backdrop'));
  assert.equal(second.eventFolder.id, first.eventFolder.id);
  assert.equal(storage.items.size, countAfterFirst);
});

test('destination preview returns one read-only path per used category', () => {
  const preview = previewSubmissionDestinations({ eventName: 'Valeo', submissionDate: '2026-07-13', location: 'New Cairo', versionNumber: 2, categories: [podium, backdrop] });
  assert.equal(preview.length, 2);
  assert.match(preview[1].path, /V02\/Backdrop$/);
});
