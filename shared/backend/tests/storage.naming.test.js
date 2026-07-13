import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildClientFolderName,
  buildEventFolderName,
  buildFileStorageName,
  buildSubmissionFolderName,
  normalizeRelativeUploadPath,
  sanitizeOneDriveName
} from '../utils/storageNaming.js';
import { resolveCategoryFromFolderName, storageTaxonomy } from '../config/storageTaxonomy.js';

test('sanitizeOneDriveName removes unsupported OneDrive characters and trims unsafe suffixes', () => {
  assert.equal(sanitizeOneDriveName(' ~Vodafone: Annual / Conference. '), 'Vodafone_ Annual _ Conference');
  assert.equal(sanitizeOneDriveName('...'), 'item-ab5df625bc');
});

test('folder builders create deterministic code-prefixed names', () => {
  assert.equal(buildClientFolderName({ clientCode: 'voda', clientName: 'Vodafone' }), 'VODA__Vodafone');
  assert.equal(
    buildEventFolderName({ eventDate: '2026-07-12', eventCode: 'EVT-00421', eventName: 'Vodafone Annual Conference' }),
    '2026-07-12__EVT-00421__Vodafone_Annual_Conference'
  );
  assert.equal(buildSubmissionFolderName({ submissionCode: 'SUB-00421-02', photographerName: 'Ahmed Hassan' }), 'SUB-00421-02__Ahmed_Hassan');
});

test('file storage names preserve original extension and add a discriminator', () => {
  const name = buildFileStorageName({ originalFilename: 'DSC 0012.JPG', sha256: 'abcdef1234567890' });
  assert.match(name, /^DSC_0012__abcdef1234\.jpg$/);
});

test('relative upload path rejects traversal', () => {
  assert.throws(() => normalizeRelativeUploadPath('../secret.jpg'), /traversal/);
});

test('taxonomy validates photographer categories and synonyms', () => {
  assert.equal(storageTaxonomy.categories.podiums.folderName, '02_Podiums');
  assert.equal(resolveCategoryFromFolderName('Lecterns').key, 'podiums');
  assert.equal(resolveCategoryFromFolderName('Sponsor Wall').key, 'backdrops');
  assert.equal(resolveCategoryFromFolderName('Unknown Folder'), null);
});
