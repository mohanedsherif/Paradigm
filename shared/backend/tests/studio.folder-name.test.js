import test from 'node:test';
import assert from 'node:assert/strict';
import { generateSubmissionDestination, generateSubmissionFolderName } from '../services/studioFolderName.service.js';

test('generates the required Studio submission folder name', () => {
  assert.equal(generateSubmissionFolderName({
    eventName: 'Valeo Annual Event',
    submissionDate: '2026-07-13',
    location: 'New Cairo - Ballroom 1',
    categoryFolderName: 'ChairsSideTables'
  }), 'ValeoAnnualEvent_2026-07-13_NewCairo-Ballroom1_ChairsSideTables');
});

test('removes unsafe OneDrive characters and creates a version path', () => {
  assert.equal(generateSubmissionDestination({
    eventName: 'Valeo: Launch?',
    submissionDate: '2026-07-13',
    location: 'New/Cairo',
    categoryFolderName: 'Stage*Setups',
    versionNumber: 2
  }), 'Paradigm-Studio/Events/Valeo-Launch/2026/Valeo-Launch_2026-07-13_New-Cairo/V02/Stage-Setups');
});

test('rejects a client-controlled invalid submission date', () => {
  assert.throws(() => generateSubmissionFolderName({ eventName: 'Valeo', submissionDate: '13-07-2026', location: 'Cairo', categoryFolderName: 'Podium' }), /YYYY-MM-DD/);
});
