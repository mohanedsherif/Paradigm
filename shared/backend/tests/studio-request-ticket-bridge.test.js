import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';

const databaseFile = path.join(os.tmpdir(), `paradigm-studio-request-bridge-${process.pid}-${Date.now()}.json`);
process.env.PARADIGM_DATABASE_FILE = databaseFile;
process.env.DATABASE_URL = '';
process.env.NODE_ENV = 'test';

const { deleteRows, listRows } = await import('../services/localDatabase.service.js');
const { authorizeNotificationOpen, createNotification } = await import('../services/notification.service.js');
const {
  createAccountManagerStudioRequest,
  createAccountManagerStudioRequestMessage,
  listAccountManagerStudioRequestMessages,
  submitAccountManagerStudioRequest
} = await import('../services/accountManagerRequests.service.js');
const {
  createStudioTicket,
  createStudioTicketMessage,
  listStudioTickets,
  updateStudioTicket
} = await import('../services/studioAdmin.service.js');
const { assignRequestEmployee, changeRequestStatus } = await import('../services/requestConversation.service.js');

const accountManager = listRows('users', { filters: [{ column: 'id', value: 6 }], single: true }).data;
const studioEmployee = listRows('users', { filters: [{ column: 'id', value: 2 }], single: true }).data;
const studioAdmin = listRows('users', { filters: [{ column: 'id', value: 3 }], single: true }).data;

const submittedRequest = createAccountManagerStudioRequest(accountManager, {
  clientId: 'client-001',
  eventId: 'event-001',
  assignedStudioAdminId: studioAdmin.id,
  title: 'Bridge submitted request',
  requestType: 'image_editing',
  instructions: 'Prepare the approved selects for review.',
  priority: 'high',
  deadline: '2026-08-20',
  categories: ['highlights'],
  status: 'submitted'
});
assignRequestEmployee(studioAdmin, submittedRequest.id, { employeeId: studioEmployee.id });

test('direct submitted request creates a Studio-owned linked ticket and ticket notifications', () => {
  assert.ok(submittedRequest.studioTicketId);
  const rawRequest = listRows('studio_requests', { filters: [{ column: 'id', value: submittedRequest.id }], single: true }).data;
  const ticket = listRows('studio_tickets', { filters: [{ column: 'id', value: submittedRequest.studioTicketId }], single: true }).data;
  assert.equal(rawRequest.studioTicketId, ticket.id);
  assert.equal(rawRequest.relatedResourceType, 'studio_ticket');
  assert.equal(rawRequest.relatedResourceId, ticket.id);
  assert.equal(ticket.relatedResourceType, 'studio_request');
  assert.equal(String(ticket.relatedResourceId), String(rawRequest.id));
  assert.equal(String(ticket.accountManagerRequestId), String(rawRequest.id));
  assert.equal(ticket.sharedWithAccountManager, true);
  assert.notEqual(String(ticket.createdByUserId), String(accountManager.id));

  const ticketUserIds = [ticket.createdByUserId, ticket.assignedEmployeeId, ...(ticket.participants || [])].filter(Boolean);
  for (const userId of ticketUserIds) {
    const user = listRows('users', { filters: [{ column: 'id', value: Number(userId) }], single: true }).data;
    assert.ok(['studio', 'studio_admin'].includes(user.role));
  }

  const submittedNotifications = listRows('notifications').data.filter((item) => item.type === 'STUDIO_REQUEST_SUBMITTED' && String(item.resourceId) === String(ticket.id));
  assert.ok(submittedNotifications.length >= 1);
  assert.ok(submittedNotifications.every((item) => item.resourceType === 'ticket'));
  assert.ok(submittedNotifications.every((item) => String(item.userId) !== String(accountManager.id)));
  const studioAdminNotification = submittedNotifications.find((item) => String(item.userId) === String(studioAdmin.id));
  assert.ok(studioAdminNotification);
  assert.equal(authorizeNotificationOpen(studioAdminNotification.id, studioAdmin).destination, `/studio-admin/requests?request=${ticket.id}`);
  assert.ok(!listStudioTickets(accountManager).some((item) => String(item.id) === String(ticket.id)));
});

test('Account Manager notifications cannot deep-link into raw Studio tickets', () => {
  const notification = createNotification({
    userId: accountManager.id,
    type: 'FORGED_STUDIO_TICKET_LINK',
    resourceType: 'ticket',
    resourceId: submittedRequest.studioTicketId,
    eventKey: 'forged-account-manager-studio-ticket-link'
  });
  assert.throws(
    () => authorizeNotificationOpen(notification.id, { ...accountManager, role: 'account_manager_admin' }),
    (error) => error.code === 'NOTIFICATION_RESOURCE_ACCESS_DENIED' && error.status === 403
  );
  deleteRows('notifications', [{ column: 'id', value: notification.id }]);
});

test('Studio ticket messages are internal by default, including legacy boolean sharing hints', () => {
  const ticketId = submittedRequest.studioTicketId;
  const beforeShared = listRows('shared_request_messages').data.length;
  createStudioTicketMessage(ticketId, { body: 'PRIVATE STUDIO DISCUSSION' }, studioEmployee);
  createStudioTicketMessage(ticketId, { body: 'BOOLEAN MUST NOT SHARE', sharedWithAccountManager: true }, studioEmployee);

  const ticketMessages = listRows('studio_ticket_messages').data.filter((item) => String(item.ticketId) === String(ticketId));
  const privateMessage = ticketMessages.find((item) => item.body === 'PRIVATE STUDIO DISCUSSION');
  const booleanMessage = ticketMessages.find((item) => item.body === 'BOOLEAN MUST NOT SHARE');
  assert.equal(privateMessage.visibility, 'studio_internal');
  assert.equal(booleanMessage.visibility, 'studio_internal');
  assert.equal(listRows('shared_request_messages').data.length, beforeShared);

  const accountManagerThread = listAccountManagerStudioRequestMessages(accountManager, submittedRequest.id, { pageSize: 100 });
  assert.ok(!JSON.stringify(accountManagerThread).includes('PRIVATE STUDIO DISCUSSION'));
  assert.ok(!JSON.stringify(accountManagerThread).includes('BOOLEAN MUST NOT SHARE'));
  assert.ok(!listRows('notifications').data.some((item) => String(item.userId) === String(accountManager.id) && item.resourceType === 'ticket'));
});

test('only exact shared visibility mirrors a Studio message and notifies the Account Manager', () => {
  createStudioTicketMessage(submittedRequest.studioTicketId, {
    body: 'This response is explicitly shared.',
    visibility: 'shared_with_account_manager'
  }, studioEmployee);

  const shared = listRows('shared_request_messages').data.find((item) => item.content === 'This response is explicitly shared.');
  assert.ok(shared);
  assert.equal(shared.visibility, 'shared_with_account_manager');
  assert.equal(String(shared.requestId), String(submittedRequest.id));
  const ticketMessage = listRows('studio_ticket_messages').data.find((item) => item.body === 'This response is explicitly shared.');
  assert.equal(ticketMessage.visibility, 'shared_with_account_manager');
  assert.equal(String(ticketMessage.sharedRequestMessageId), String(shared.id));

  const accountManagerNotification = listRows('notifications').data.find((item) => (
    String(item.userId) === String(accountManager.id)
    && item.resourceType === 'studio_request'
    && String(item.resourceId) === String(submittedRequest.id)
    && item.type === 'STUDIO_REQUEST_MESSAGE'
  ));
  assert.ok(accountManagerNotification);
});

test('Account Manager shared messages mirror into the linked ticket and notify Studio via the ticket', () => {
  const message = createAccountManagerStudioRequestMessage(accountManager, submittedRequest.id, { content: 'Account Manager shared follow-up.' });
  const mirrored = listRows('studio_ticket_messages').data.find((item) => (
    String(item.ticketId) === String(submittedRequest.studioTicketId)
    && String(item.sharedRequestMessageId) === String(message.id)
  ));
  assert.ok(mirrored);
  assert.equal(mirrored.body, 'Account Manager shared follow-up.');
  assert.equal(mirrored.visibility, 'shared_with_account_manager');

  const studioNotifications = listRows('notifications').data.filter((item) => (
    item.type === 'STUDIO_REQUEST_MESSAGE'
    && item.resourceType === 'ticket'
    && String(item.resourceId) === String(submittedRequest.studioTicketId)
  ));
  assert.ok(studioNotifications.length >= 1);
  assert.ok(studioNotifications.every((item) => String(item.userId) !== String(accountManager.id)));
});

test('linked tickets cannot bypass the role-checked request lifecycle', () => {
  assert.throws(
    () => updateStudioTicket(submittedRequest.studioTicketId, { status: 'In Progress' }, studioEmployee),
    (error) => error.code === 'LINKED_REQUEST_CONTROL_REQUIRED'
  );
  changeRequestStatus(studioEmployee, submittedRequest.id, 'in_progress');
  let request = listRows('studio_requests', { filters: [{ column: 'id', value: submittedRequest.id }], single: true }).data;
  assert.equal(request.status, 'in_progress');

  changeRequestStatus(studioEmployee, submittedRequest.id, 'ready_for_account_manager_review');
  request = listRows('studio_requests', { filters: [{ column: 'id', value: submittedRequest.id }], single: true }).data;
  assert.equal(request.status, 'ready_for_account_manager_review');
  assert.throws(() => changeRequestStatus(studioEmployee, submittedRequest.id, 'approved'), (error) => error.status === 403);
});

test('draft requests stay out of Studio until submission, then link and mirror existing shared context', () => {
  const draft = createAccountManagerStudioRequest(accountManager, {
    clientId: 'client-001',
    eventId: 'event-001',
    assignedStudioAdminId: studioAdmin.id,
    title: 'Bridge draft request',
    requestType: 'metadata',
    instructions: 'Normalize captions and keywords.',
    deadline: '2026-08-22',
    categories: ['metadata'],
    status: 'draft'
  });
  assert.equal(draft.studioTicketId, null);
  const draftMessage = createAccountManagerStudioRequestMessage(accountManager, draft.id, { content: 'Context saved before submission.' });
  assert.ok(!listRows('studio_ticket_messages').data.some((item) => String(item.sharedRequestMessageId) === String(draftMessage.id)));

  const submitted = submitAccountManagerStudioRequest(accountManager, draft.id);
  assert.ok(submitted.studioTicketId);
  const mirrored = listRows('studio_ticket_messages').data.find((item) => String(item.sharedRequestMessageId) === String(draftMessage.id));
  assert.ok(mirrored);
  assert.equal(String(mirrored.ticketId), String(submitted.studioTicketId));
});

test('unlinked internal tickets cannot opt into Account Manager message sharing', () => {
  assert.throws(
    () => createStudioTicketMessage('ticket-001', { body: 'Must not cross the boundary.', visibility: 'shared_with_account_manager' }, studioAdmin),
    (error) => error.status === 409 && error.code === 'TICKET_NOT_SHARED_WITH_ACCOUNT_MANAGER'
  );
  assert.ok(!listRows('shared_request_messages').data.some((item) => item.content === 'Must not cross the boundary.'));
});

test('a Studio-created ticket cannot forge a request link using related resource fields', () => {
  const unlinkedRequest = createAccountManagerStudioRequest(accountManager, {
    clientId: 'client-001',
    eventId: 'event-001',
    title: 'Unlinked privacy target',
    requestType: 'other',
    status: 'draft'
  });
  const forgedTicket = createStudioTicket({
    title: 'Forged related-resource ticket',
    participants: [studioEmployee.id],
    relatedResourceType: 'studio_request',
    relatedResourceId: unlinkedRequest.id,
    sharedWithAccountManager: true
  }, studioAdmin);

  assert.throws(
    () => createStudioTicketMessage(forgedTicket.id, { body: 'FORGED CROSS-BOUNDARY MESSAGE', visibility: 'shared_with_account_manager' }, studioAdmin),
    (error) => error.status === 409 && error.code === 'TICKET_NOT_SHARED_WITH_ACCOUNT_MANAGER'
  );
  assert.ok(!listRows('shared_request_messages').data.some((item) => item.content === 'FORGED CROSS-BOUNDARY MESSAGE'));
  const rawRequest = listRows('studio_requests', { filters: [{ column: 'id', value: unlinkedRequest.id }], single: true }).data;
  assert.equal(rawRequest.studioTicketId, undefined);
});

test('pricing, design, and proposal requests use clear Studio categories and safe assignment', () => {
  const cases = [
    ['PRICING_REQUEST', 'Pricing'],
    ['DESIGN_REQUEST', 'Design'],
    ['PROPOSAL_REQUEST', 'Proposal']
  ];

  let pricingRequest = null;
  for (const [requestType, expectedCategory] of cases) {
    const request = createAccountManagerStudioRequest(accountManager, {
      clientId: 'client-001',
      eventId: 'event-001',
      assignedStudioAdminId: studioAdmin.id,
      title: `${expectedCategory} workflow request`,
      requestType,
      instructions: `Prepare the ${expectedCategory.toLowerCase()} response.`,
      priority: 'normal',
      deadline: '2026-08-25',
      categories: [expectedCategory.toLowerCase()],
      status: 'submitted'
    });
    const ticket = listRows('studio_tickets', { filters: [{ column: 'id', value: request.studioTicketId }], single: true }).data;
    assert.equal(ticket.category, expectedCategory);
    if (expectedCategory === 'Pricing') pricingRequest = request;
  }

  const pricingTicket = listRows('studio_tickets').data.find((ticket) => ticket.category === 'Pricing');
  assignRequestEmployee(studioAdmin, pricingRequest.id, { employeeId: studioEmployee.id });
  const assigned = listRows('studio_tickets', { filters: [{ column: 'id', value: pricingTicket.id }], single: true }).data;
  assert.equal(String(assigned.assignedEmployeeId), String(studioEmployee.id));
  const assignmentNotification = listRows('notifications').data.find((item) => (
    item.type === 'STUDIO_REQUEST_ASSIGNED'
    && item.resourceType === 'studio_request'
    && String(item.resourceId) === String(pricingRequest.id)
    && String(item.userId) === String(studioEmployee.id)
  ));
  assert.ok(assignmentNotification);
  assert.match(authorizeNotificationOpen(assignmentNotification.id, studioEmployee).destination, new RegExp(`^/studio/requests\\?request=${pricingRequest.id}&message=`));
  assert.throws(
    () => assignRequestEmployee(studioAdmin, pricingRequest.id, { employeeId: accountManager.id }, { reassign: true }),
    (error) => error.status === 400
  );
});

after(() => {
  fs.rmSync(databaseFile, { force: true });
});
