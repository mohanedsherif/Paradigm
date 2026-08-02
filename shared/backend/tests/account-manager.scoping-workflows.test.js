import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';

const databaseFile = path.join(os.tmpdir(), `paradigm-account-manager-scoping-${process.pid}-${Date.now()}.json`);
process.env.PARADIGM_DATABASE_FILE = databaseFile;
process.env.DATABASE_URL = '';
process.env.NODE_ENV = 'test';

const { insertRows, listRows } = await import('../services/localDatabase.service.js');
const {
  getAccountManagerDashboard,
  getAccountManagerNavigationSummary,
  getAccountManagerEventWorkspace,
  listAccountManagerEvents,
  listAccountManagerTasks,
  updateAccountManagerEvent
} = await import('../services/accountManagerCore.service.js');
const {
  addAccountManagerProposalMedia,
  createAccountManagerProposal
} = await import('../services/accountManagerCommercial.service.js');

const actor = listRows('users', { filters: [{ column: 'id', value: 6 }], single: true }).data;
assert.ok(actor, 'the isolated seed must contain the Account Manager fixture');

const otherManager = insertRows('users', {
  username: 'account.scoping.other',
  email: 'account.scoping.other@paradigm.accounts',
  name: 'Scoping Other Account Manager',
  password: 'not-used-by-service-tests',
  role: 'account_manager',
  department: 'account_management',
  disabled: false,
  assignedClientIds: [],
  assignedEventIds: []
}).data[0];
const otherClient = insertRows('clients', {
  id: 'client-scoping-other',
  name: 'Scoping Private Client',
  accountManagerUserId: otherManager.id,
  status: 'active'
}).data[0];
const otherEvent = insertRows('events', {
  id: 'event-scoping-other',
  clientId: otherClient.id,
  name: 'Scoping Private Event',
  date: '2026-11-20',
  accountManagerUserId: otherManager.id,
  status: 'draft'
}).data[0];

test('event collections contain only the Account Manager assigned events', () => {
  const result = listAccountManagerEvents(actor, { pageSize: 100 });
  assert.ok(result.items.some((event) => event.id === 'event-001'));
  assert.ok(!result.items.some((event) => event.id === otherEvent.id));
});

test('active and completed task sections remain distinct and owner-scoped', () => {
  const activeTask = insertRows('tasks', {
    title: 'Scoping active task',
    department: 'account_management',
    assigneeUserId: actor.id,
    status: 'in_progress'
  }).data[0];
  const completedTask = insertRows('tasks', {
    title: 'Scoping completed task',
    department: 'account_management',
    assigneeUserId: actor.id,
    status: 'completed'
  }).data[0];
  const foreignTask = insertRows('tasks', {
    title: 'Scoping foreign active task',
    department: 'account_management',
    assigneeUserId: otherManager.id,
    status: 'in_progress'
  }).data[0];

  const result = listAccountManagerTasks(actor, { pageSize: 100 });
  const activeIds = new Set(result.active.map((task) => String(task.id)));
  const completedIds = new Set(result.completed.map((task) => String(task.id)));

  assert.ok(activeIds.has(String(activeTask.id)));
  assert.ok(!activeIds.has(String(completedTask.id)));
  assert.ok(completedIds.has(String(completedTask.id)));
  assert.ok(!completedIds.has(String(activeTask.id)));
  assert.ok(!activeIds.has(String(foreignTask.id)));
  assert.ok(!completedIds.has(String(foreignTask.id)));
});

test('navigation badge counts ignore another Account Manager resources', () => {
  const before = getAccountManagerNavigationSummary(actor);

  const foreignRequest = insertRows('studio_requests', {
    requestNumber: 'SR-SCOPING-FOREIGN',
    clientId: otherClient.id,
    eventId: otherEvent.id,
    createdBy: otherManager.id,
    participantUserIds: [otherManager.id],
    title: 'Foreign request',
    requestType: 'image_editing',
    status: 'submitted'
  }).data[0];
  insertRows('shared_request_messages', {
    requestId: foreignRequest.id,
    senderId: 3,
    content: 'Foreign unread shared message',
    visibility: 'shared_with_account_manager',
    readBy: []
  });
  insertRows('tasks', {
    title: 'Foreign badge task',
    department: 'account_management',
    assigneeUserId: otherManager.id,
    status: 'in_progress',
    dueDate: '2020-01-01'
  });
  insertRows('notifications', {
    userId: otherManager.id,
    type: 'task',
    resourceType: 'task',
    resourceId: 'foreign',
    readAt: null,
    dismissedAt: null
  });
  insertRows('studio_pr_packages', {
    eventId: otherEvent.id,
    clientId: otherClient.id,
    name: 'Foreign published package',
    accountManagerId: otherManager.id,
    status: 'published_to_account_manager',
    publishedAt: new Date().toISOString()
  });

  const afterForeignNoise = getAccountManagerNavigationSummary(actor);
  assert.deepEqual(afterForeignNoise, before);
});

test('dashboard upload progress and failure totals remain event- and owner-scoped', () => {
  const ownRequest = insertRows('photographer_upload_requests', {
    event_id: 'event-001',
    created_by: actor.id,
    submission_code: 'SUB-DASH-OWN',
    batch_name: 'Assigned upload',
    status: 'active'
  }).data[0];
  const ownSubmission = insertRows('photographer_submissions', {
    upload_request_id: ownRequest.id,
    event_id: 'event-001',
    upload_status: 'failed'
  }).data[0];
  insertRows('media_files', {
    submission_id: ownSubmission.id,
    event_id: 'event-001',
    original_filename: 'own-failed.jpg',
    file_size_bytes: 100,
    upload_status: 'failed'
  });

  const foreignRequest = insertRows('photographer_upload_requests', {
    event_id: otherEvent.id,
    created_by: otherManager.id,
    submission_code: 'SUB-DASH-FOREIGN',
    batch_name: 'Private upload',
    status: 'active'
  }).data[0];
  const foreignSubmission = insertRows('photographer_submissions', {
    upload_request_id: foreignRequest.id,
    event_id: otherEvent.id,
    upload_status: 'failed'
  }).data[0];
  insertRows('media_files', {
    submission_id: foreignSubmission.id,
    event_id: otherEvent.id,
    original_filename: 'foreign-failed.jpg',
    file_size_bytes: 100,
    upload_status: 'failed'
  });

  const dashboard = getAccountManagerDashboard(actor);
  assert.equal(dashboard.summary.failedPhotographerUploads, 1);
  assert.equal(dashboard.metrics.failedPhotographerUploads, 1);
  assert.ok(dashboard.photographerUploadProgress.some((item) => String(item.id) === String(ownRequest.id)));
  assert.ok(!dashboard.photographerUploadProgress.some((item) => String(item.id) === String(foreignRequest.id)));
  assert.ok(dashboard.activeWork.some((item) => item.eventId === 'event-001' && item.stage === 'photographer_upload_failed'));
  assert.ok(!dashboard.activeWork.some((item) => item.eventId === otherEvent.id || item.clientId === otherClient.id));
  assert.ok(dashboard.filterOptions.clients.every((item) => item.id !== otherClient.id));
  assert.ok(dashboard.filterOptions.events.every((item) => item.id !== otherEvent.id));
  assert.ok(dashboard.operationalActivity.every((item) => item.eventId !== otherEvent.id && item.clientId !== otherClient.id));
  assert.ok(dashboard.attention.every((item, index, rows) => index === 0 || rows[index - 1].urgencyRank <= item.urgencyRank));
  assert.ok(!JSON.stringify(dashboard).includes('Private upload'));
  assert.ok(Array.isArray(dashboard.deliveryDeadlines));
  assert.ok(Array.isArray(dashboard.announcements));
});

test('proposal media rejects a recipient-visible but unapproved media version', () => {
  const mediaAsset = insertRows('studio_media_assets', {
    eventId: 'event-001',
    clientId: 'client-001',
    originalFileName: 'not-approved.jpg',
    mediaType: 'image',
    approvalStatus: 'pending'
  }).data[0];
  const mediaVersion = insertRows('studio_media_versions', {
    mediaAssetId: mediaAsset.id,
    versionNumber: 1,
    fileName: 'not-approved.jpg',
    approvalStatus: 'pending',
    isFinal: false
  }).data[0];
  const publishedPackage = insertRows('studio_pr_packages', {
    eventId: 'event-001',
    clientId: 'client-001',
    name: 'Visible but not approved package',
    accountManagerId: actor.id,
    status: 'published_to_account_manager',
    publishedAt: new Date().toISOString()
  }).data[0];
  const packageVersion = insertRows('studio_pr_package_versions', {
    packageId: publishedPackage.id,
    versionNumber: 1,
    immutable: true,
    status: 'published_to_account_manager',
    publishedAt: new Date().toISOString()
  }).data[0];
  insertRows('studio_pr_package_items', {
    packageVersionId: packageVersion.id,
    mediaVersionId: mediaVersion.id,
    position: 1,
    approvalStatus: 'pending'
  });
  const proposal = createAccountManagerProposal(actor, {
    clientId: 'client-001',
    eventId: 'event-001',
    name: 'Unapproved media boundary'
  });

  assert.throws(
    () => addAccountManagerProposalMedia(actor, proposal.id, { mediaVersionId: mediaVersion.id }),
    (error) => error.status === 404 && error.code === 'MEDIA_NOT_FOUND'
  );
});

test('centralized event workflow rejects an invalid status jump without changing the event', () => {
  const before = listRows('events', { filters: [{ column: 'id', value: 'event-001' }], single: true }).data;
  assert.throws(
    () => updateAccountManagerEvent(actor, 'event-001', { status: 'delivered' }),
    (error) => error.status === 409 && error.code === 'INVALID_STATUS_TRANSITION'
  );
  const afterAttempt = listRows('events', { filters: [{ column: 'id', value: 'event-001' }], single: true }).data;
  assert.equal(afterAttempt.status, before.status);
});

test('supervisor event reassignment removes stale access and assignment rows', () => {
  const supervisor = listRows('users', { filters: [{ column: 'id', value: 7 }], single: true }).data;
  insertRows('account_manager_assignments', {
    accountManagerId: otherManager.id,
    clientId: otherClient.id,
    eventId: otherEvent.id,
    assignedBy: supervisor.id,
    assignedAt: new Date().toISOString(),
    removedAt: null
  });

  updateAccountManagerEvent(supervisor, otherEvent.id, { accountManagerUserId: actor.id });

  const refreshedOldManager = listRows('users', { filters: [{ column: 'id', value: otherManager.id }], single: true }).data;
  const refreshedNewManager = listRows('users', { filters: [{ column: 'id', value: actor.id }], single: true }).data;
  assert.equal(listAccountManagerEvents(refreshedOldManager, { pageSize: 100 }).items.some((event) => event.id === otherEvent.id), false);
  assert.equal(listAccountManagerEvents(refreshedNewManager, { pageSize: 100 }).items.some((event) => event.id === otherEvent.id), true);
  const oldAssignments = listRows('account_manager_assignments').data.filter((assignment) => (
    String(assignment.accountManagerId) === String(otherManager.id)
    && String(assignment.eventId) === String(otherEvent.id)
  ));
  assert.ok(oldAssignments.every((assignment) => assignment.removedAt));
});

test('event workspace exposes only sanitized Account Manager activity', () => {
  const refreshedActor = listRows('users', { filters: [{ column: 'id', value: actor.id }], single: true }).data;
  insertRows('audit_log', {
    actorUserId: 3,
    action: 'studio.internal_note.create',
    resource: `events/${otherEvent.id}`,
    detail: 'Private Studio performance note',
    metadata: { privateNote: 'must never be returned' },
    ipAddress: '10.0.0.1',
    userAgent: 'private-agent',
    occurredAt: new Date().toISOString()
  });
  const workspace = getAccountManagerEventWorkspace(refreshedActor, otherEvent.id);
  assert.equal(workspace.activity.some((entry) => String(entry.action).startsWith('studio.')), false);
  assert.ok(workspace.activity.every((entry) => !('metadata' in entry) && !('ipAddress' in entry) && !('userAgent' in entry)));
});

after(() => {
  fs.rmSync(databaseFile, { force: true });
});
