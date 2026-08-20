import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
process.env.DATABASE_URL = '';

// These services select their persistence adapter during module evaluation.
// Load them only after the local-test environment is established so a .env
// DATABASE_URL cannot make this fixture attempt a remote PostgreSQL connection.
const { deleteRows, insertRows, listRows, updateRows } = await import('../services/localDatabase.service.js');
const {
  approveAccountManagerStudioRequest,
  createAccountManagerStudioRequest,
  getAccountManagerStudioRequest,
  requestAccountManagerStudioRequestChanges
} = await import('../services/accountManagerRequests.service.js');
const {
  createStudioRequestTask,
  createStudioRequestVersion,
  sendStudioRequestVersion
} = await import('../services/studioRequestWorkspace.service.js');
const { closeRequest } = await import('../services/requestConversation.service.js');

const databasePath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../data/database.json');
const TOUCHED_TABLES = [
  'clients', 'events', 'studio_requests', 'studio_request_categories', 'studio_tickets',
  'studio_ticket_messages', 'tasks', 'studio_pr_packages', 'studio_pr_package_versions',
  'studio_pr_package_items', 'notifications', 'request_conversations',
  'request_conversation_members', 'request_messages', 'request_message_attachments',
  'request_status_history'
];

const accountManager = { id: 6, role: 'account_manager' };
const studioAdmin = { id: 3, role: 'studio_admin', department: 'studio' };
const studioEmployee = { id: 2, role: 'studio' };

function snapshotNextIds() {
  const nextIds = JSON.parse(fs.readFileSync(databasePath, 'utf8'))._meta?.nextIds || {};
  return TOUCHED_TABLES.reduce((acc, table) => ({ ...acc, [table]: nextIds[table] }), {});
}

function restoreNextIds(nextIds) {
  const database = JSON.parse(fs.readFileSync(databasePath, 'utf8'));
  database._meta = database._meta || {};
  database._meta.nextIds = { ...(database._meta.nextIds || {}), ...nextIds };
  fs.writeFileSync(databasePath, `${JSON.stringify(database, null, 2)}\n`);
}

function seedClientAndEvent() {
  const client = insertRows('clients', { name: 'Workspace Test Client', accountManagerUserId: accountManager.id, status: 'active' }).data[0];
  const event = insertRows('events', { clientId: client.id, name: 'Workspace Test Event', accountManagerUserId: accountManager.id, date: '2026-09-01' }).data[0];
  return { client, event };
}

function cleanupRequest(requestId) {
  const conversation = listRows('request_conversations').data.find((item) => String(item.requestId) === String(requestId));
  if (conversation) {
    deleteRows('request_message_attachments', [{ column: 'conversationId', value: conversation.id }]);
    deleteRows('request_messages', [{ column: 'conversationId', value: conversation.id }]);
    deleteRows('request_conversation_members', [{ column: 'conversationId', value: conversation.id }]);
    deleteRows('request_conversations', [{ column: 'id', value: conversation.id }]);
  }
  deleteRows('request_status_history', [{ column: 'requestId', value: requestId }]);
  const tasks = listRows('tasks').data.filter((task) => String(task.sourceRequestId || '') === String(requestId));
  for (const task of tasks) deleteRows('tasks', [{ column: 'id', value: task.id }]);
  const packages = listRows('studio_pr_packages').data.filter((item) => String(item.studioRequestId || '') === String(requestId));
  for (const item of packages) {
    for (const version of listRows('studio_pr_package_versions').data.filter((v) => String(v.packageId) === String(item.id))) {
      deleteRows('studio_pr_package_items', [{ column: 'packageVersionId', value: version.id }]);
      deleteRows('studio_pr_package_versions', [{ column: 'id', value: version.id }]);
    }
    deleteRows('studio_pr_packages', [{ column: 'id', value: item.id }]);
  }
  const tickets = listRows('studio_tickets').data.filter((ticket) => String(ticket.accountManagerRequestId || '') === String(requestId));
  for (const ticket of tickets) {
    deleteRows('studio_ticket_messages', [{ column: 'ticketId', value: ticket.id }]);
    deleteRows('studio_tickets', [{ column: 'id', value: ticket.id }]);
  }
  deleteRows('studio_request_categories', [{ column: 'requestId', value: requestId }]);
  deleteRows('notifications', [{ column: 'resourceId', value: requestId }]);
  deleteRows('studio_requests', [{ column: 'id', value: requestId }]);
}

test('happy path: request -> two tasks -> version -> send -> Account Manager approves and closes', async () => {
  const initialNextIds = snapshotNextIds();
  const { client, event } = seedClientAndEvent();
  let requestId = null;
  try {
    const created = createAccountManagerStudioRequest(accountManager, {
      clientId: client.id,
      eventId: event.id,
      title: 'Test Proposal Request',
      requestType: 'proposal',
      instructions: 'Prepare the proposal deck.',
      priority: 'high',
      deadline: '2026-09-10',
      categories: ['proposal_cover'],
      status: 'submitted'
    });
    requestId = created.id;
    assert.equal(created.status, 'new');

    const taskA = await createStudioRequestTask(studioAdmin, requestId, { title: 'Task A', assignedTo: studioEmployee.id, priority: 'normal' });
    const taskB = await createStudioRequestTask(studioAdmin, requestId, { title: 'Task B', assignedTo: studioEmployee.id, priority: 'normal' });
    assert.equal(taskA.sourceRequestId, requestId);
    assert.equal(getAccountManagerStudioRequest(accountManager, requestId).status, 'assigned');

    updateRows('tasks', [{ column: 'id', value: taskA.id }], { status: 'completed', completedAt: new Date().toISOString() });
    updateRows('tasks', [{ column: 'id', value: taskB.id }], { status: 'completed', completedAt: new Date().toISOString() });

    const version = createStudioRequestVersion(studioAdmin, requestId, { notes: 'First delivery.', attachments: [{ name: 'Proposal_V1.pdf' }] });
    assert.equal(version.studioRequestId, requestId);

    const sent = sendStudioRequestVersion(studioAdmin, requestId, version.id, {});
    assert.equal(sent.status, 'published_to_account_manager');
    assert.equal(getAccountManagerStudioRequest(accountManager, requestId).status, 'ready_for_account_manager_review');

    const approved = await approveAccountManagerStudioRequest(accountManager, requestId, {});
    assert.equal(approved.status, 'approved');
    assert.equal(approved.approvedBy, accountManager.id);
    assert.ok(approved.approvedAt);
    assert.equal(approved.completedAt, null);

    closeRequest(studioAdmin, requestId, 'Approved work archived.');
    assert.equal(getAccountManagerStudioRequest(accountManager, requestId).status, 'closed');
    assert.ok(getAccountManagerStudioRequest(accountManager, requestId).completedAt);
  } finally {
    if (requestId) cleanupRequest(requestId);
    deleteRows('events', [{ column: 'id', value: event.id }]);
    deleteRows('clients', [{ column: 'id', value: client.id }]);
    restoreNextIds(initialNextIds);
  }
});

test('changes requested: V1 stays changes_requested while V2 is approved, history is preserved', async () => {
  const initialNextIds = snapshotNextIds();
  const { client, event } = seedClientAndEvent();
  let requestId = null;
  try {
    const created = createAccountManagerStudioRequest(accountManager, {
      clientId: client.id,
      eventId: event.id,
      title: 'Test Revision Request',
      requestType: 'design',
      instructions: 'Create the LED screen visual.',
      priority: 'normal',
      deadline: '2026-09-12',
      categories: ['led_visual'],
      status: 'submitted'
    });
    requestId = created.id;

    const v1 = createStudioRequestVersion(studioAdmin, requestId, { notes: 'V1 delivery.', attachments: [{ name: 'Design_V1.pdf' }] });
    const sentV1 = sendStudioRequestVersion(studioAdmin, requestId, v1.id, {});
    assert.equal(sentV1.status, 'published_to_account_manager');

    const changesRequested = requestAccountManagerStudioRequestChanges(accountManager, requestId, { instructions: 'Replace the logo and fix slide 3.' });
    assert.equal(changesRequested.status, 'changes_requested');
    assert.equal(changesRequested.changeInstructions, 'Replace the logo and fix slide 3.');

    const v1AfterChanges = listRows('studio_pr_packages', { filters: [{ column: 'id', value: v1.id }], single: true }).data;
    assert.equal(v1AfterChanges.status, 'changes_requested_by_account_manager');

    const v2 = createStudioRequestVersion(studioAdmin, requestId, { notes: 'V2 delivery.', attachments: [{ name: 'Design_V2.pdf' }] });
    assert.notEqual(v2.id, v1.id);
    const sentV2 = sendStudioRequestVersion(studioAdmin, requestId, v2.id, {});
    assert.equal(sentV2.status, 'published_to_account_manager');

    const approved = await approveAccountManagerStudioRequest(accountManager, requestId, {});
    assert.equal(approved.status, 'approved');

    const v1Final = listRows('studio_pr_packages', { filters: [{ column: 'id', value: v1.id }], single: true }).data;
    const v2Final = listRows('studio_pr_packages', { filters: [{ column: 'id', value: v2.id }], single: true }).data;
    assert.equal(v1Final.status, 'changes_requested_by_account_manager');
    assert.equal(v2Final.status, 'approved_by_account_manager');
  } finally {
    if (requestId) cleanupRequest(requestId);
    deleteRows('events', [{ column: 'id', value: event.id }]);
    deleteRows('clients', [{ column: 'id', value: client.id }]);
    restoreNextIds(initialNextIds);
  }
});

test('authorization: a non-participant cannot see or approve someone else\'s request, and approval is rejected before a version is sent', async () => {
  const initialNextIds = snapshotNextIds();
  const { client, event } = seedClientAndEvent();
  let requestId = null;
  try {
    const created = createAccountManagerStudioRequest(accountManager, {
      clientId: client.id,
      eventId: event.id,
      title: 'Test Authz Request',
      requestType: 'proposal',
      instructions: 'Draft brief.',
      priority: 'normal',
      deadline: '2026-09-15',
      categories: ['proposal_cover'],
      status: 'submitted'
    });
    requestId = created.id;

    // A Studio employee is not a participant on this Account Manager request (route-level
    // protection for Studio Admin/employee-only endpoints comes from requireAnyRole/
    // requirePermission middleware, which a direct service-layer test cannot exercise).
    assert.throws(
      () => getAccountManagerStudioRequest(studioEmployee, requestId),
      (error) => error.status === 404
    );

    // No version has been sent yet, so approval must be rejected regardless of actor.
    await assert.rejects(
      () => approveAccountManagerStudioRequest(accountManager, requestId, {}),
      (error) => error.status === 409
    );
  } finally {
    if (requestId) cleanupRequest(requestId);
    deleteRows('events', [{ column: 'id', value: event.id }]);
    deleteRows('clients', [{ column: 'id', value: client.id }]);
    restoreNextIds(initialNextIds);
  }
});
