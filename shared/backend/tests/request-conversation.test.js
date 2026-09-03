import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';

const databaseFile = path.join(os.tmpdir(), `paradigm-request-conversation-${process.pid}-${Date.now()}.json`);
process.env.PARADIGM_DATABASE_FILE = databaseFile;
process.env.DATABASE_URL = '';
process.env.NODE_ENV = 'test';

const { insertRows, listRows } = await import('../services/localDatabase.service.js');
const {
  assertRequestConversationAccess,
  assignRequestEmployee,
  changeRequestStatus,
  closeRequest,
  createRequestMessage,
  ensureRequestConversation,
  getRequestConversation,
  listRequestMessages,
  reopenRequest
} = await import('../services/requestConversation.service.js');
const { uploadRequestAttachment } = await import('../services/requestConversation.service.js');
const { publishRequestConversationEvent, subscribeToRequestConversation } = await import('../services/requestConversationRealtime.service.js');
const { MockStorageService } = await import('../services/storage/MockStorageService.js');

const users = listRows('users').data;
const accountManager = users.find((user) => user.role === 'account_manager');
const studioAdmin = users.find((user) => user.role === 'studio_admin');
const firstEmployee = users.find((user) => user.role === 'studio');
const unrelatedAccountManager = insertRows('users', { username: 'request.other.am', email: 'request.other@paradigm.accounts', name: 'Other Account Manager', role: 'account_manager', department: 'account_management', disabled: false }).data[0];
const unrelatedStudioAdmin = insertRows('users', { username: 'request.other.admin', email: 'request.other.admin@paradigm.studio', name: 'Other Studio Admin', role: 'studio_admin', department: 'studio', disabled: false }).data[0];
const secondEmployee = insertRows('users', { username: 'request.second.studio', email: 'request.second@paradigm.studio', name: 'Second Studio Employee', role: 'studio', department: 'studio', disabled: false }).data[0];
const request = insertRows('studio_requests', { requestNumber: 'SR-CONV-1', createdBy: accountManager.id, assignedStudioAdminId: studioAdmin.id, title: 'Private launch design', priority: 'high', deadline: '2026-09-10', status: 'submitted', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }).data[0];

after(() => { try { fs.rmSync(databaseFile, { force: true }); } catch { /* best effort */ } });

test('submission creates one private conversation with Account Manager and Studio Admin', () => {
  const first = ensureRequestConversation(request, accountManager);
  const second = ensureRequestConversation(request.id, accountManager);
  assert.equal(first.conversation.id, second.conversation.id);
  const view = getRequestConversation(accountManager, request.id);
  assert.equal(view.request.status, 'new');
  assert.deepEqual(new Set(view.participants.map((member) => member.memberRole)), new Set(['account_manager', 'studio_admin']));
  assert.throws(() => assertRequestConversationAccess(unrelatedAccountManager, request.id), (error) => error.status === 404);
  assert.doesNotThrow(() => assertRequestConversationAccess(unrelatedStudioAdmin, request.id), 'Studio Admins can oversee requests sent to their department');
  assert.throws(() => assertRequestConversationAccess(firstEmployee, request.id), (error) => error.status === 404);
});

test('only Studio Admin assigns and reassignment removes the previous employee future access', () => {
  assert.throws(() => assignRequestEmployee(accountManager, request.id, { employeeId: firstEmployee.id }), (error) => error.status === 403);
  const assigned = assignRequestEmployee(studioAdmin, request.id, { employeeId: firstEmployee.id });
  assert.equal(String(assigned.request.assignedEmployeeId), String(firstEmployee.id));
  assert.doesNotThrow(() => assertRequestConversationAccess(firstEmployee, request.id));

  const original = createRequestMessage(firstEmployee, request.id, { body: 'First draft is underway.', clientMessageId: 'employee-message-1' });
  const duplicate = createRequestMessage(firstEmployee, request.id, { body: 'First draft is underway.', clientMessageId: 'employee-message-1' });
  assert.equal(original.id, duplicate.id, 'client_message_id must make retries idempotent');

  const reassigned = assignRequestEmployee(studioAdmin, request.id, { employeeId: secondEmployee.id }, { reassign: true });
  assert.equal(String(reassigned.request.assignedEmployeeId), String(secondEmployee.id));
  assert.throws(() => assertRequestConversationAccess(firstEmployee, request.id), (error) => error.status === 404);
  assert.doesNotThrow(() => assertRequestConversationAccess(secondEmployee, request.id));
  assert.ok(listRequestMessages(accountManager, request.id, { limit: 50 }).items.some((message) => message.body === 'First draft is underway.'), 'reassignment must preserve history');
});

test('role-checked lifecycle creates system history and closing makes chat read-only until reopen', () => {
  changeRequestStatus(secondEmployee, request.id, 'in_progress');
  changeRequestStatus(secondEmployee, request.id, 'ready_for_account_manager_review');
  assert.throws(() => changeRequestStatus(secondEmployee, request.id, 'approved'), (error) => error.status === 403);
  changeRequestStatus(accountManager, request.id, 'approved', 'Looks good.');
  closeRequest(studioAdmin, request.id, 'Delivery completed.');
  assert.equal(getRequestConversation(accountManager, request.id).readOnly, true);
  assert.throws(() => createRequestMessage(accountManager, request.id, { body: 'Should not send.' }), (error) => error.code === 'CONVERSATION_READ_ONLY');
  assert.throws(() => assignRequestEmployee(studioAdmin, request.id, { employeeId: firstEmployee.id }, { reassign: true }), (error) => error.code === 'CONVERSATION_READ_ONLY');
  reopenRequest(studioAdmin, request.id, 'A final correction is required.');
  assert.equal(getRequestConversation(accountManager, request.id).readOnly, false);
  assert.doesNotThrow(() => createRequestMessage(accountManager, request.id, { body: 'Conversation is active again.', clientMessageId: 'after-reopen' }));
  const history = listRows('request_status_history').data.filter((item) => String(item.requestId) === String(request.id));
  assert.deepEqual(history.map((item) => item.newStatus), ['assigned', 'in_progress', 'ready_for_account_manager_review', 'approved', 'closed', 'in_progress']);
  assert.ok(listRequestMessages(accountManager, request.id, { limit: 50 }).items.filter((message) => message.messageType === 'status_change').length >= 5);
});

test('status activity resolves slim actor records to real user names', () => {
  const isolated = insertRows('studio_requests', {
    requestNumber: 'SR-CONV-SLIM-ACTOR',
    createdBy: accountManager.id,
    assignedStudioAdminId: studioAdmin.id,
    title: 'Slim actor audit probe',
    priority: 'normal',
    status: 'ready_for_account_manager_review',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  }).data[0];
  ensureRequestConversation(isolated, accountManager);

  changeRequestStatus({ id: accountManager.id, role: accountManager.role }, isolated.id, 'approved', 'Approved from a slim actor.');

  const messages = listRequestMessages(accountManager, isolated.id, { limit: 10 }).items;
  assert.ok(messages.some((message) => message.body.includes(accountManager.name) && !message.body.includes('undefined')));
  const audit = listRows('audit_log').data.find((item) => item.resource === `studio_requests/${isolated.id}` && item.action === 'studio_request.status.change');
  assert.ok(audit);
  assert.match(audit.detail, new RegExp(accountManager.name));
  assert.doesNotMatch(audit.detail, /undefined/);
});

test('message history uses bounded cursor pagination', () => {
  for (let index = 0; index < 7; index += 1) createRequestMessage(accountManager, request.id, { body: `Paged message ${index}`, clientMessageId: `page-${index}` });
  const first = listRequestMessages(accountManager, request.id, { limit: 3 });
  assert.equal(first.items.length, 3);
  assert.equal(first.hasMore, true);
  const second = listRequestMessages(accountManager, request.id, { limit: 3, cursor: first.nextCursor });
  assert.equal(second.items.length, 3);
  assert.equal(new Set([...first.items, ...second.items].map((message) => message.id)).size, 6);
});

test('authorized attachments are validated and stored as private OneDrive references', async () => {
  const storageService = new MockStorageService();
  const attachment = await uploadRequestAttachment(accountManager, request.id, {
    fileName: 'approved-preview.png', mimeType: 'image/png', contentBase64: Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('private image bytes')]).toString('base64')
  }, { storageService });
  assert.equal(attachment.originalName, 'approved-preview.png');
  assert.match(attachment.downloadUrl, new RegExp(`/api/studio-requests/${request.id}/attachments/`));
  const stored = listRows('request_message_attachments').data.find((item) => item.id === attachment.id);
  assert.equal(stored.storageProvider, 'onedrive');
  assert.ok(stored.storageFileId);
  assert.equal('accessToken' in stored, false);
  assert.equal('publicUrl' in stored, false);
  await assert.rejects(() => uploadRequestAttachment(accountManager, request.id, { fileName: 'unsafe.exe', mimeType: 'application/octet-stream', contentBase64: 'eA==' }, { storageService }), (error) => error.code === 'FILE_TYPE_NOT_ALLOWED');
});

test('realtime subscriptions are reauthorized before every private-room broadcast', () => {
  let allowed = true;
  let ended = false;
  const frames = [];
  const response = { write: (value) => frames.push(value), end: () => { ended = true; } };
  subscribeToRequestConversation(request.id, response, { authorize: () => { if (!allowed) throw new Error('membership revoked'); } });
  assert.equal(publishRequestConversationEvent(request.id, 'message.created', { message: { id: 'authorized' } }), 1);
  allowed = false;
  assert.equal(publishRequestConversationEvent(request.id, 'message.created', { message: { id: 'private' } }), 0);
  assert.equal(ended, true);
  assert.equal(frames.some((frame) => frame.includes('private')), false);
});
