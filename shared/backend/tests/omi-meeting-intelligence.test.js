import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';

const databaseFile = path.join(os.tmpdir(), `paradigm-omi-${process.pid}-${Date.now()}.json`);
process.env.PARADIGM_DATABASE_FILE = databaseFile;
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = '';
process.env.OMI_ENABLED = 'true';
process.env.OMI_PROVIDER = 'mock';
process.env.OMI_DEV_API_KEY = 'omi_dev_test_only_never_logged';
process.env.VITE_OMI_ENABLED = 'true';

const { listRows, insertRows } = await import('../services/localDatabase.service.js');
const { omiConversationFixtures } = await import('../fixtures/omiConversations.js');
const { createOmiDeveloperApiProvider, normalizeOmiConversation } = await import('../services/omiApi.service.js');
const { extractMeetingIntelligence, validateMeetingExtraction } = await import('../services/meetingExtraction.service.js');
const { createOAuthState, decryptOmiSecret, encryptOmiSecret, oauthStateMatches } = await import('../services/omiCrypto.service.js');
const {
  acceptCalendarProposal, approveMeetingReview, connectOmiDevelopment, createApprovedMeetingTasks, getMeeting,
  getOmiStatus, listMeetings, saveMeetingDraft, syncOmiConversations
} = await import('../services/omiMeeting.service.js');
const app = (await import('../../../app/backend/app.js')).default;

const actor = listRows('users', { filters: [{ column: 'id', value: 6 }], single: true }).data;
const unauthorized = insertRows('users', {
  username: 'omi.other', email: 'omi.other@paradigm.accounts', name: 'Other Omi Manager', password: 'unused',
  role: 'account_manager', department: 'account_management', disabled: false, assignedClientIds: [], assignedEventIds: []
}).data[0];

test('Omi token encryption uses authenticated AES-GCM envelopes', () => {
  const key = Buffer.alloc(32, 7).toString('base64');
  const encrypted = encryptOmiSecret('omi_dev_secret-value', key);
  assert.notEqual(encrypted, 'omi_dev_secret-value');
  assert.match(encrypted, /^v1\./);
  assert.equal(decryptOmiSecret(encrypted, key), 'omi_dev_secret-value');
  assert.throws(() => decryptOmiSecret(encrypted, Buffer.alloc(32, 8).toString('base64')));
});

test('OAuth state comparison is constant-length and rejects mismatches', () => {
  const state = createOAuthState();
  assert.equal(oauthStateMatches(state, state), true);
  assert.equal(oauthStateMatches(state, `${state}x`), false);
  assert.equal(oauthStateMatches(state, ''), false);
});

test('official Omi conversation payloads normalize transcript speakers and timestamps', () => {
  const normalized = normalizeOmiConversation(omiConversationFixtures[0]);
  assert.equal(normalized.providerConversationId, 'omi-fixture-en-001');
  assert.equal(normalized.segments[0].speaker, 'Client');
  assert.equal(normalized.segments[0].sequenceNumber, 1);
  assert.throws(() => normalizeOmiConversation({ id: '', transcript_segments: [] }), /without an ID/);
  assert.throws(() => normalizeOmiConversation({ id: 'bad', transcript_segments: 'invalid' }), /malformed/);
});

test('Omi API client uses the documented endpoint, bearer authentication, transcript flag, and pagination', async () => {
  let captured;
  const provider = createOmiDeveloperApiProvider({ fetchImpl: async (url, options) => {
    captured = { url: String(url), options };
    return new Response(JSON.stringify([omiConversationFixtures[0]]), { status: 200, headers: { 'content-type': 'application/json' } });
  } });
  const result = await provider.listConversations({ limit: 17, offset: 34 });
  assert.equal(result.length, 1);
  const url = new URL(captured.url);
  assert.equal(url.pathname, '/v1/dev/user/conversations');
  assert.equal(url.searchParams.get('limit'), '17');
  assert.equal(url.searchParams.get('offset'), '34');
  assert.equal(url.searchParams.get('include_transcript'), 'true');
  assert.equal(captured.options.headers.Authorization, 'Bearer omi_dev_test_only_never_logged');
});

test('validated extraction supports English, Arabic, and mixed transcripts without inventing dates', () => {
  for (const fixture of omiConversationFixtures) {
    const extraction = extractMeetingIntelligence(normalizeOmiConversation(fixture));
    assert.equal(validateMeetingExtraction(extraction), extraction);
    assert.ok(extraction.summary.length > 0);
    assert.ok(extraction.requirements.every((item) => item.value && item.confidence >= 0 && item.confidence <= 1));
    assert.ok(extraction.actionItems.every((item) => item.confidence >= 0 && item.confidence <= 1));
  }
  const arabic = extractMeetingIntelligence(normalizeOmiConversation(omiConversationFixtures[1]));
  assert.ok(arabic.requirements.some((item) => item.category === 'stage'));
  assert.equal(arabic.actionItems[0].requiresConfirmation, true);
  assert.equal(arabic.actionItems[0].suggestedDate, null);
});

test('development connection exposes no provider secret', async () => {
  const disconnected = await getOmiStatus(actor);
  assert.equal(disconnected.connected, false);
  await connectOmiDevelopment(actor);
  const connected = await getOmiStatus(actor);
  assert.equal(connected.connected, true);
  assert.equal(JSON.stringify(connected).includes('OMI_DEV_API_KEY'), false);
  assert.equal(JSON.stringify(connected).includes('omi_dev_'), false);
});

let importedMeeting;
test('conversation sync imports all mock language fixtures and prevents duplicates', async () => {
  const first = await syncOmiConversations(actor, { pageSize: 2, maxPages: 3 });
  assert.equal(first.importedCount, 3);
  assert.equal(first.duplicateCount, 0);
  const second = await syncOmiConversations(actor, { pageSize: 2, maxPages: 3 });
  assert.equal(second.importedCount, 0);
  assert.equal(second.duplicateCount, 3);
  const meetings = await listMeetings(actor);
  assert.equal(meetings.length, 3);
  importedMeeting = meetings.find((item) => item.providerConversationId === 'omi-fixture-en-001');
  assert.ok(importedMeeting);
  assert.equal(importedMeeting.clientId, 'client-001');
  assert.equal(importedMeeting.eventId, 'event-001');
});

test('malformed upstream payload fails safely and records a failed sync run', async () => {
  const provider = { async listConversations() { return [{ id: '', transcript_segments: 'not-an-array' }]; } };
  await assert.rejects(() => syncOmiConversations(actor, { pageSize: 1 }, { provider }), (error) => error.code === 'OMI_CONVERSATION_INVALID');
  assert.ok(listRows('omi_sync_runs').data.some((run) => run.status === 'failed'));
});

test('meeting access is owner-scoped and transcript views are audited', async () => {
  const bundle = await getMeeting(actor, importedMeeting.id);
  assert.ok(bundle.segments.length > 0);
  assert.equal(bundle.recording, null);
  await assert.rejects(() => getMeeting(unauthorized, importedMeeting.id), (error) => error.status === 404 && error.code === 'MEETING_NOT_FOUND');
  assert.ok(listRows('integration_audit_logs').data.some((entry) => entry.action === 'meeting_viewed' && entry.meetingId === importedMeeting.id));
});

test('human review is required and only approved action items become official tasks', async () => {
  const initial = await getMeeting(actor, importedMeeting.id, { auditView: false });
  await assert.rejects(() => createApprovedMeetingTasks(actor, importedMeeting.id, { confirm: true }), (error) => error.code === 'MEETING_REVIEW_REQUIRED');
  await saveMeetingDraft(actor, importedMeeting.id, {
    clientId: initial.meeting.clientId, eventId: initial.meeting.eventId,
    requirements: initial.requirements.map((item, index) => ({ id: item.id, value: item.value, status: index === 0 ? 'rejected' : 'approved' })),
    actions: initial.actions.map((item, index) => ({ ...item, approvalStatus: index === 0 ? 'approved' : 'rejected' }))
  });
  await approveMeetingReview(actor, importedMeeting.id);
  await assert.rejects(() => createApprovedMeetingTasks(actor, importedMeeting.id, {}), (error) => error.code === 'TASK_CREATION_CONFIRMATION_REQUIRED');
  const created = await createApprovedMeetingTasks(actor, importedMeeting.id, { confirm: true });
  assert.equal(created.createdCount, 1);
  assert.equal(created.tasks[0].sourceMeetingId, importedMeeting.id);
  assert.equal(created.tasks[0].relatedEventId, 'event-001');
  const repeated = await createApprovedMeetingTasks(actor, importedMeeting.id, { confirm: true });
  assert.equal(repeated.createdCount, 0);
});

test('every imported meeting produces pending calendar proposals, never confirmed events', async () => {
  const bundle = await getMeeting(actor, importedMeeting.id, { auditView: false });
  assert.ok(bundle.calendarProposals.length > 0);
  assert.ok(bundle.calendarProposals.every((item) => ['pending_approval', 'needs_information'].includes(item.approvalStatus)));
  assert.equal(listRows('tasks').data.filter((task) => task.sourceMeetingId === importedMeeting.id).length, 1);
});

test('uncertain transcript dates cannot create calendar entries without an explicit reviewed date', async () => {
  const arabicMeeting = (await listMeetings(actor)).find((item) => item.providerConversationId === 'omi-fixture-ar-001');
  const bundle = await getMeeting(actor, arabicMeeting.id, { auditView: false });
  const uncertain = bundle.calendarProposals.find((item) => item.requiresConfirmation && !item.proposedStartAt);
  assert.ok(uncertain);
  await assert.rejects(
    () => acceptCalendarProposal(actor, uncertain.id, { confirm: true, confirmDate: true, mode: 'both' }),
    (error) => error.code === 'CALENDAR_DATE_CONFIRMATION_REQUIRED'
  );
  const stored = listRows('proposed_calendar_items').data.find((item) => item.id === uncertain.id);
  assert.ok(['pending_approval', 'needs_information'].includes(stored.approvalStatus));
});

test('meeting API requires authentication and exposes connection status without secrets', async () => {
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  try {
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const denied = await fetch(`${baseUrl}/api/meetings`);
    assert.equal(denied.status, 401);
    const login = await fetch(`${baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'account.manager', password: 'account123' }) });
    assert.equal(login.status, 201);
    const cookie = login.headers.get('set-cookie').split(';')[0];
    const response = await fetch(`${baseUrl}/api/integrations/omi/status`, { headers: { cookie } });
    assert.equal(response.status, 200);
    const payload = await response.json();
    assert.equal(payload.data.connected, true);
    assert.doesNotMatch(JSON.stringify(payload), /omi_dev_|accessToken|refreshToken|clientSecret/i);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('frontend contract includes connection, list, transcript, review, task approval, calendar approval, and error states', () => {
  const source = fs.readFileSync(path.resolve('departments/account-management/frontend/pages/AiAssistantPages.jsx'), 'utf8');
  const english = fs.readFileSync(path.resolve('app/frontend/i18n/locales/accountManager.en.js'), 'utf8');
  const localizedSource = `${source}\n${english}`;
  for (const contract of ['Omi Connection', 'Sync conversations', 'Full transcript', 'Meeting Review Queue', 'Create approved tasks', 'Proposed Calendar Items', 'Accept as task + calendar', 'Low confidence — review required', 'Unable to load this resource']) {
    assert.match(localizedSource, new RegExp(contract.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  }
  assert.match(localizedSource, /Create client draft/);
  assert.match(localizedSource, /Create event draft/);
  assert.match(localizedSource, /Accept all valid items/);
  assert.match(source, /window\.confirm/);
  assert.doesNotMatch(source, /accessToken|refreshToken|OMI_DEV_API_KEY/);
});

after(() => fs.rmSync(databaseFile, { force: true }));
