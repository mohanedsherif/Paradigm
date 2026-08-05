import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';

const databaseFile = path.join(os.tmpdir(), `paradigm-account-manager-${process.pid}-${Date.now()}.json`);
process.env.PARADIGM_DATABASE_FILE = databaseFile;
process.env.DATABASE_URL = '';
process.env.NODE_ENV = 'test';

const { insertRows, listRows, updateRows } = await import('../services/localDatabase.service.js');
const { hashPassword } = await import('../services/password.service.js');
const {
  createAccountManagerEvent,
  getAccountManagerEvent,
  listAccountManagerClients,
  listAccountManagerTasks,
  updateAccountManagerEvent
} = await import('../services/accountManagerCore.service.js');
const {
  listAccountManagerStudioRequestMessages
} = await import('../services/accountManagerRequests.service.js');
const {
  addAccountManagerProposalMedia,
  createAccountManagerProposal,
  listAccountManagerTeam
} = await import('../services/accountManagerCommercial.service.js');
const {
  approveAccountManagerPackageItem,
  getAccountManagerPackage,
  rejectAccountManagerPackageItem
} = await import('../services/accountManagerPackage.service.js');
const app = (await import('../../../app/backend/app.js')).default;

const actor = listRows('users', { filters: [{ column: 'id', value: 6 }], single: true }).data;
const otherManager = insertRows('users', {
  username: 'account.other',
  email: 'account.other@paradigm.accounts',
  name: 'Other Account Manager',
  password: hashPassword('other-account-password'),
  role: 'account_manager',
  department: 'account_management',
  disabled: false,
  assignedClientIds: [],
  assignedEventIds: []
}).data[0];
const otherClient = insertRows('clients', { id: 'client-other', name: 'Private Other Client', accountManagerUserId: otherManager.id, status: 'active' }).data[0];
const otherEvent = insertRows('events', { id: 'event-other', clientId: otherClient.id, name: 'Private Other Event', date: '2026-09-10', accountManagerUserId: otherManager.id, status: 'draft' }).data[0];
updateRows('users', [{ column: 'id', value: otherManager.id }], { assignedClientIds: [otherClient.id], assignedEventIds: [otherEvent.id] });

const roleAssignedOtherTask = insertRows('tasks', {
  title: 'Other manager private task',
  department: 'account_management',
  assigneeRole: 'account_manager',
  assigneeUserId: otherManager.id,
  status: 'not_started'
}).data[0];

const request = insertRows('studio_requests', {
  requestNumber: 'SR-TEST-1',
  clientId: 'client-001',
  eventId: 'event-001',
  createdBy: actor.id,
  participantUserIds: [actor.id],
  title: 'Scoped request',
  requestType: 'image_editing',
  status: 'submitted',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString()
}).data[0];
insertRows('shared_request_messages', [
  { requestId: request.id, senderId: 3, content: 'Shared response', visibility: 'shared_with_account_manager', readBy: [], createdAt: '2026-07-14T10:00:00.000Z' },
  { requestId: request.id, senderId: 3, content: 'PRIVATE STUDIO NOTE', visibility: 'studio_internal', readBy: [], createdAt: '2026-07-14T10:01:00.000Z' }
]);

const mediaAsset = insertRows('studio_media_assets', { eventId: 'event-001', clientId: 'client-001', originalFileName: 'approved.jpg', mediaType: 'image', approvalStatus: 'approved' }).data[0];
const authorizedMediaVersion = insertRows('studio_media_versions', { mediaAssetId: mediaAsset.id, versionNumber: 1, fileName: 'approved.jpg', approvalStatus: 'approved', isFinal: true }).data[0];
const authorizedPackage = insertRows('studio_pr_packages', {
  eventId: 'event-001', clientId: 'client-001', name: 'Approved Package', accountManagerId: actor.id,
  status: 'viewed_by_account_manager', individualReviewEnabled: true, currentVersionId: null, publishedAt: '2026-07-14T09:00:00.000Z'
}).data[0];
const authorizedPackageVersion = insertRows('studio_pr_package_versions', { packageId: authorizedPackage.id, versionNumber: 1, immutable: true, status: 'approved_by_account_manager', publishedAt: '2026-07-14T09:00:00.000Z' }).data[0];
updateRows('studio_pr_packages', [{ column: 'id', value: authorizedPackage.id }], { currentVersionId: authorizedPackageVersion.id });
const authorizedPackageItem = insertRows('studio_pr_package_items', { packageVersionId: authorizedPackageVersion.id, mediaVersionId: authorizedMediaVersion.id, position: 1, approvalStatus: 'pending' }).data[0];

const privateMediaAsset = insertRows('studio_media_assets', { eventId: 'event-001', clientId: 'client-001', originalFileName: 'private.jpg', mediaType: 'image', approvalStatus: 'approved' }).data[0];
const privateMediaVersion = insertRows('studio_media_versions', { mediaAssetId: privateMediaAsset.id, versionNumber: 1, fileName: 'private.jpg', approvalStatus: 'approved', isFinal: true }).data[0];
const privatePackage = insertRows('studio_pr_packages', {
  eventId: 'event-001', clientId: 'client-001', name: 'Other Recipient Package', accountManagerId: otherManager.id,
  status: 'approved_by_account_manager', currentVersionId: null, publishedAt: '2026-07-14T09:00:00.000Z'
}).data[0];
const privatePackageVersion = insertRows('studio_pr_package_versions', { packageId: privatePackage.id, versionNumber: 1, immutable: true, status: 'approved_by_account_manager', publishedAt: '2026-07-14T09:00:00.000Z' }).data[0];
updateRows('studio_pr_packages', [{ column: 'id', value: privatePackage.id }], { currentVersionId: privatePackageVersion.id });
insertRows('studio_pr_package_items', { packageVersionId: privatePackageVersion.id, mediaVersionId: privateMediaVersion.id, position: 1, approvalStatus: 'approved' });

let server;
let baseUrl;
let cookie;
let csrfToken;

test('HTTP setup authenticates against the isolated database', async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  const response = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'account.manager', password: 'account123' })
  });
  assert.equal(response.status, 201);
  const setCookies = response.headers.getSetCookie?.() || [response.headers.get('set-cookie')];
  cookie = setCookies.filter(Boolean).map((value) => value.split(';')[0]).join('; ');
  csrfToken = response.headers.get('x-csrf-token');
  assert.match(cookie, /paradigm_session=/);
  assert.match(cookie, /paradigm_csrf=/);
  assert.ok(csrfToken);
});

test('dashboard route requires authentication and returns the authenticated Account Manager portfolio', async () => {
  const unauthenticated = await fetch(`${baseUrl}/api/account-manager/dashboard`);
  assert.equal(unauthenticated.status, 401);

  const response = await fetch(`${baseUrl}/api/account-manager/dashboard`, { headers: { cookie } });
  assert.equal(response.status, 200);
  const payload = await response.json();
  const dashboard = payload.data;
  assert.equal(dashboard.profile.id, actor.id);
  assert.equal(dashboard.profile.name, actor.name);
  assert.equal(dashboard.profile.email, actor.email);
  assert.ok(Array.isArray(dashboard.operationalTrends));
  assert.ok(Array.isArray(dashboard.operationalActivity));
  assert.ok(Array.isArray(dashboard.activeWork));
  assert.ok(Array.isArray(dashboard.workflowDistribution));
  assert.ok(Array.isArray(dashboard.responsiblePeople));
  assert.ok(dashboard.activeWork.every((item) => item.eventId !== otherEvent.id && item.clientId !== otherClient.id));
  const serialized = JSON.stringify(dashboard);
  assert.doesNotMatch(serialized, /PRIVATE STUDIO NOTE|internalNotes|driveId|itemId/);
  assert.doesNotMatch(serialized, /Apples|Oranges|Bananas|browser market/i);
});

test('normal Account Manager only lists assigned clients', () => {
  const result = listAccountManagerClients(actor, { pageSize: 100 });
  assert.ok(result.items.some((client) => client.id === 'client-001'));
  assert.ok(!result.items.some((client) => client.id === otherClient.id));
});

test('unrelated Account Manager event returns a non-enumerating 404', () => {
  assert.throws(() => getAccountManagerEvent(actor, otherEvent.id), (error) => error.status === 404 && error.code === 'EVENT_NOT_FOUND');
});

test('Account Manager creates events only for an assigned client', () => {
  const created = createAccountManagerEvent(actor, {
    clientId: 'client-001',
    eventName: 'Assigned Client Launch',
    eventDate: '2026-10-01',
    location: 'New Cairo',
    venue: 'Paradigm Hall',
    deliveryDeadline: '2026-10-05'
  });
  assert.equal(created.clientId, 'client-001');
  assert.equal(String(created.accountManagerUserId), String(actor.id));
  assert.equal(created.oneDriveFolderProvisionStatus, 'pending');
  assert.throws(
    () => createAccountManagerEvent(actor, { clientId: otherClient.id, eventName: 'Forbidden Event', eventDate: '2026-10-02' }),
    (error) => error.status === 404 && error.code === 'CLIENT_NOT_FOUND'
  );
});

test('role-assigned task owned by another Account Manager is excluded', () => {
  const result = listAccountManagerTasks(actor, { pageSize: 100 });
  assert.ok(!result.items.some((task) => String(task.id) === String(roleAssignedOtherTask.id)));
});

test('Studio internal messages are completely excluded from Account Manager DTOs', () => {
  const result = listAccountManagerStudioRequestMessages(actor, request.id, { pageSize: 100 });
  assert.deepEqual(result.items.map((message) => message.content), ['Shared response']);
  assert.ok(!JSON.stringify(result).includes('PRIVATE STUDIO NOTE'));
  const shared = listRows('shared_request_messages').data.find((message) => message.content === 'Shared response');
  const internal = listRows('shared_request_messages').data.find((message) => message.content === 'PRIVATE STUDIO NOTE');
  assert.ok(shared.readBy.map(String).includes(String(actor.id)));
  assert.ok(!internal.readBy.map(String).includes(String(actor.id)));
});

test('event business fields lock after Studio processing starts', () => {
  updateRows('events', [{ column: 'id', value: 'event-001' }], { status: 'studio_requested' });
  assert.throws(() => updateAccountManagerEvent(actor, 'event-001', { venue: 'Unauthorized late venue change' }), (error) => error.status === 409 && error.code === 'EVENT_FIELDS_LOCKED');
});

test('package recipient check rejects an event-assigned but unrelated recipient', () => {
  assert.throws(() => getAccountManagerPackage(actor, privatePackage.id), (error) => error.status === 404);
});

test('individual approval records a separate decision without mutating immutable package items', () => {
  const result = approveAccountManagerPackageItem(actor, authorizedPackage.id, authorizedPackageItem.id);
  assert.equal(result.accountManagerReviewState, 'approved');
  const unchangedItem = listRows('studio_pr_package_items', { filters: [{ column: 'id', value: authorizedPackageItem.id }], single: true }).data;
  assert.equal(unchangedItem.approvalStatus, 'pending');
  const detail = getAccountManagerPackage(actor, authorizedPackage.id);
  assert.equal(detail.items[0].accountManagerReviewState, 'approved');
  assert.ok(!Object.hasOwn(detail, 'internalNotes'));
  const rejected = rejectAccountManagerPackageItem(actor, authorizedPackage.id, authorizedPackageItem.id, {
    comment: 'Use a different approved frame.',
    priority: 'high'
  });
  assert.equal(rejected.accountManagerReviewState, 'rejected');
  assert.equal(getAccountManagerPackage(actor, authorizedPackage.id).items[0].accountManagerReviewState, 'rejected');
  assert.equal(listRows('studio_pr_package_items', { filters: [{ column: 'id', value: authorizedPackageItem.id }], single: true }).data.approvalStatus, 'pending');
  updateRows('studio_pr_packages', [{ column: 'id', value: authorizedPackage.id }], { status: 'approved_by_account_manager' });
});

test('proposal accepts recipient-approved media and rejects another recipient media', () => {
  const proposal = createAccountManagerProposal(actor, { clientId: 'client-001', eventId: 'event-001', name: 'Authorized proposal' });
  const updated = addAccountManagerProposalMedia(actor, proposal.id, { mediaVersionId: authorizedMediaVersion.id });
  assert.equal(updated.items.length, 1);
  assert.throws(() => addAccountManagerProposalMedia(actor, proposal.id, { mediaVersionId: privateMediaVersion.id }), (error) => error.status === 404 && error.code === 'MEDIA_NOT_FOUND');
});

test('normal Account Manager cannot access team-management service or API', async () => {
  assert.throws(() => listAccountManagerTeam(actor), (error) => error.status === 403 && error.code === 'TEAM_ACCESS_DENIED');
  const response = await fetch(`${baseUrl}/api/account-manager/team`, { headers: { cookie } });
  assert.equal(response.status, 403);
});

test('legacy global media workspace denies Account Managers', async () => {
  const response = await fetch(`${baseUrl}/api/media/workspace`, { headers: { cookie } });
  assert.equal(response.status, 403);
});

test('shared OneDrive, semantic search, and generic access links deny Account Managers', async () => {
  const oneDrive = await fetch(`${baseUrl}/api/onedrive/search`, { headers: { cookie } });
  assert.equal(oneDrive.status, 403);

  for (const path of ['/api/media/search', '/api/media/search/semantic', '/api/media/00000000-0000-4000-8000-000000000001/access-links']) {
    const response = await fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json', 'x-csrf-token': csrfToken },
      body: JSON.stringify({ query: 'unpublished client media' })
    });
    assert.equal(response.status, 403, path);
    const payload = await response.json();
    assert.notEqual(payload.code, 'CSRF_TOKEN_INVALID', path);
  }

  const scoped = await fetch(`${baseUrl}/api/account-manager/media`, { headers: { cookie } });
  assert.equal(scoped.status, 200);
  assert.doesNotMatch(JSON.stringify(await scoped.json()), /private\.jpg|Private Other Client/);
});

test('Account Managers cannot read or change OneDrive administration endpoints', async () => {
  const configResponse = await fetch(`${baseUrl}/api/storage/config`, { headers: { cookie } });
  const studioStatusResponse = await fetch(`${baseUrl}/api/studio-admin/storage/status`, { headers: { cookie } });
  const bootstrapResponse = await fetch(`${baseUrl}/api/storage/bootstrap`, {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ apply: false })
  });
  assert.equal(configResponse.status, 403);
  assert.equal(studioStatusResponse.status, 403);
  assert.equal(bootstrapResponse.status, 403);
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  fs.rmSync(databaseFile, { force: true });
});
