import { hasPermission } from '../config/permissions.js';
import { insertRows, listRows, updateRows, upsertRow } from './dataStore.service.js';
import { writeAuditLog } from './audit.service.js';
import { createNotification } from './notification.service.js';
import { enqueueTaskAssignmentEmail } from './notificationDispatch.service.js';
import {
  getAccountManagerClient,
  getAccountManagerEventWorkspace,
  getAccountManagerMediaAccess,
  getAccountManagerMediaThumbnail,
  listAccountManagerClients,
  listAccountManagerEvents,
  listAccountManagerMedia,
} from './accountManagerCore.service.js';
import { getAccountManagerPackage, listAccountManagerPackages } from './accountManagerPackage.service.js';
import { safeStudioRequestDto } from './accountManagerPolicy.service.js';
import {
  getAccountManagerPhotoUpdate,
  getAccountManagerStudioRequest,
  listAccountManagerPhotoUpdates,
  listAccountManagerStudioRequests,
} from './accountManagerRequests.service.js';
import {
  createAccountManagerPhotographerTask,
  getAccountManagerPhotographerTaskWithAi,
  getAccountManagerProposal,
  listAccountManagerPhotographerTasks,
  listAccountManagerProposals,
  regenerateAccountManagerPhotographerTaskLink,
  disableAccountManagerPhotographerTaskLink,
} from './accountManagerCommercial.service.js';
import { retryPhotographerUploadRequest } from './photographerUpload.service.js';
import { ensureOneDriveFolderPath } from './oneDrive.service.js';
import { createAnonymousViewLink } from './graphDrive.service.js';
import { sanitizeOneDriveName } from '../utils/storageNaming.js';
import { embedText } from './clipEmbedding.service.js';
import { searchMediaByEmbeddingForEventScope } from '../db/repositories/mediaEmbeddings.repository.js';
import { hybridRank } from './mediaSearchRanking.service.js';
import { clampLimit, cleanDate, cleanIntegerFilter, cleanOptional, toResult } from './mediaSemanticSearch.service.js';
import { env } from '../config/env.js';
import { normalizeStoredImage } from '../utils/storedImage.js';

const DEPARTMENT = 'account_management';
const ACTIVE_TASK_STATUSES = new Set(['draft', 'open', 'assigned', 'in_progress', 'waiting_for_client', 'waiting_for_photographer', 'waiting_for_studio', 'waiting_for_review', 'changes_requested', 'blocked', 'overdue']);
const COMPLETED_TASK_STATUSES = new Set(['completed', 'approved', 'delivered']);
const CLOSED_TASK_STATUSES = new Set([...COMPLETED_TASK_STATUSES, 'cancelled', 'archived']);
const TASK_STATUSES = new Set([...ACTIVE_TASK_STATUSES, ...CLOSED_TASK_STATUSES]);
const PRIORITIES = new Set(['low', 'normal', 'medium', 'high', 'urgent']);
const TASK_EVENT_OVERVIEW_STAGES = [
  { key: 'activeTasks', title: 'Active Tasks' },
  { key: 'overdueTasks', title: 'Overdue' },
  { key: 'eventsComingSoon', title: 'Events Coming Soon' },
  { key: 'completedEvents', title: 'Events Finished' },
];
const REQUEST_PENDING_ACCOUNT_MANAGER_STATUSES = new Set(['waiting_for_account_manager', 'ready_for_account_manager_review']);
const MEDIA_PENDING_REVIEW_STATUSES = new Set(['AI_PROCESSING', 'NEEDS_REVIEW', 'REVIEWED']);
const ACCEPTED_PHOTOGRAPHER_MEDIA_REVIEW_STATUSES = 'APPROVED,SEARCHABLE';
const UPCOMING_EVENT_EXCLUDED_STATUSES = new Set(['completed', 'delivered', 'cancelled', 'archived']);
const ATTENTION_PRIORITY_RANK = { overdue: 0, high: 1, medium: 2, low: 3 };
const EVENT_FOLDER_CATEGORIES = ['People', 'Podium', 'Stage Setups', 'Backdrop', 'Signage', 'Logos', 'Gates', 'Registration Counter', 'Ballroom Layouts', 'Chairs & Side Tables', 'Footer & Stage Mask', 'Other', 'Lighting System', 'Exhibition Booths', 'Mockups', 'Giveaways'];
// The six milestones shown on the Events page progress indicator — deliberately
// the same six surfaced in its hover breakdown (Brief/Studio/Photography/
// Review/Approval/Publishing), each backed by a real linked record rather than
// a guessed percentage.
const EVENT_PROGRESS_STAGES = [
  { key: 'brief', label: 'Event planning' },
  { key: 'studioRequest', label: 'Studio request' },
  { key: 'photography', label: 'Photographer task' },
  { key: 'review', label: 'Media review' },
  { key: 'approval', label: 'Approval' },
  { key: 'publish', label: 'Published package' },
];
const PACKAGE_SUBMITTED_STATUSES = new Set(['waiting_for_review', 'published_to_account_manager', 'republished', 'published']);
const PACKAGE_PUBLISHED_STATUSES = new Set(['published']);
const EVENT_STORAGE_STATUS_MAP = { not_created: 'queued', creating: 'provisioning', ready: 'ready', failed: 'failed' };

function adminError(code, message, status = 400, details) {
  const error = new Error(message);
  error.code = code;
  error.status = status;
  if (details) error.details = details;
  return error;
}

function assertAdmin(actor, permission) {
  if (!actor || actor.disabled || (actor.role !== 'account_manager_admin' && actor.role !== 'super_admin')) {
    throw adminError('ACCOUNT_MANAGER_ADMIN_REQUIRED', 'Account Manager Admin access is required.', 403);
  }
  if (permission && actor.role !== 'super_admin' && !hasPermission(actor.role, permission)) {
    throw adminError('ACCOUNT_MANAGER_ADMIN_PERMISSION_REQUIRED', 'You do not have permission to perform this action.', 403);
  }
}

const code = (value) => String(value || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
const text = (value, max = 500) => String(value || '').trim().slice(0, max);
const list = (value) => Array.isArray(value) ? value : [];
const same = (left, right) => String(left) === String(right);
const nowIso = () => new Date().toISOString();
const CLIENT_DOCUMENT_TYPES = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']);
const MAX_CLIENT_DOCUMENT_BYTES = 5 * 1024 * 1024;
const CLIENT_DOCUMENT_TYPE_BY_EXTENSION = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
};
const isOverdue = (row, field = 'dueDate') => {
  const value = row?.[field] || row?.deadline || row?.reviewDeadline || row?.uploadDeadline;
  const timestamp = Date.parse(value || '');
  return Number.isFinite(timestamp) && timestamp < Date.now() && !CLOSED_TASK_STATUSES.has(code(row?.status));
};

function page(items, query = {}) {
  const pageSize = Math.min(100, Math.max(1, Number(query.pageSize || query.limit || 25)));
  const pageNumber = Math.max(1, Number(query.page || 1));
  const search = text(query.search, 120).toLowerCase();
  let filtered = [...items];
  if (search) filtered = filtered.filter((item) => JSON.stringify(item).toLowerCase().includes(search));
  if (query.status) filtered = filtered.filter((item) => code(item.status) === code(query.status));
  if (query.priority) filtered = filtered.filter((item) => code(item.priority) === code(query.priority));
  const total = filtered.length;
  const start = (pageNumber - 1) * pageSize;
  return { items: filtered.slice(start, start + pageSize), total, page: pageNumber, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)) };
}

function normalizeClientDocuments(value) {
  return list(value).map((documentItem, index) => {
    const name = text(documentItem.name || documentItem.fileName, 255);
    if (!name) throw adminError('VALIDATION_FAILED', 'Every client document needs a file name.');
    const extension = name.includes('.') ? name.slice(name.lastIndexOf('.')).toLowerCase() : '';
    const mimeType = text(documentItem.mimeType || documentItem.type || CLIENT_DOCUMENT_TYPE_BY_EXTENSION[extension] || 'application/octet-stream', 120).toLowerCase();
    if (!CLIENT_DOCUMENT_TYPES.has(mimeType)) throw adminError('VALIDATION_FAILED', `${name} must be a PDF, image, Word, or Excel document.`);
    const dataUrl = text(documentItem.dataUrl || documentItem.content || '', 8 * 1024 * 1024);
    if (dataUrl) {
      const match = /^data:([^;]+);base64,([a-z0-9+/=\s]+)$/i.exec(dataUrl);
      if (!match || match[1].toLowerCase() !== mimeType) throw adminError('VALIDATION_FAILED', `${name} does not match its document type.`);
      const base64 = match[2].replace(/\s/g, '');
      const estimatedBytes = Math.floor((base64.length * 3) / 4) - (base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0);
      if (estimatedBytes > MAX_CLIENT_DOCUMENT_BYTES) throw adminError('VALIDATION_FAILED', `${name} must be smaller than 5 MB.`);
    }
    return {
      id: text(documentItem.id, 120) || `client-document-${Date.now()}-${index}`,
      name,
      mimeType,
      size: Math.max(0, Number(documentItem.size || documentItem.sizeBytes || 0)),
      dataUrl,
      uploadedAt: documentItem.uploadedAt || nowIso()
    };
  });
}

function users() {
  return listRows('users').data.filter((user) => user.department === DEPARTMENT && !user.disabled);
}

function accountManagers() {
  return users().filter((user) => user.role === 'account_manager');
}

function departmentScope() {
  const userIds = new Set(users().map((user) => String(user.id)));
  const clients = listRows('clients').data.filter((client) => (
    (!client.department || client.department === DEPARTMENT)
    && (!client.accountManagerUserId || userIds.has(String(client.accountManagerUserId)))
  ));
  const clientIds = new Set(clients.map((client) => String(client.id)));
  const events = listRows('events').data.filter((event) => (
    (!event.department || event.department === DEPARTMENT)
    && clientIds.has(String(event.clientId))
    && (!event.accountManagerUserId || userIds.has(String(event.accountManagerUserId)))
  ));
  return { userIds, clientIds, eventIds: new Set(events.map((event) => String(event.id))) };
}

function scopePaged(payload, predicate) {
  const items = Array.isArray(payload) ? payload : list(payload?.items);
  const scoped = items.filter(predicate);
  return Array.isArray(payload) ? scoped : { ...payload, items: scoped, total: scoped.length, pages: Math.max(1, Math.ceil(scoped.length / Math.max(1, Number(payload?.pageSize || 25)))) };
}

function safeUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    initials: user.initials,
    avatarUrl: user.avatarUrl || user.avatar || '',
    role: user.role,
    status: user.disabled ? 'disabled' : 'active',
    availability: user.availability || 'available',
    capacity: Number(user.capacity || 100),
    assignmentEligible: user.assignmentEligible !== false,
    lastActivityAt: user.lastActivityAt || user.updated_at || user.created_at || null,
  };
}

function findAccountManager(userId) {
  const user = accountManagers().find((entry) => same(entry.id, userId));
  if (!user) throw adminError('ACCOUNT_MANAGER_NOT_FOUND', 'The selected Account Manager was not found.', 404);
  if (user.assignmentEligible === false) throw adminError('ACCOUNT_MANAGER_UNAVAILABLE', 'The selected Account Manager is not accepting assignments.', 409);
  return user;
}

// Backward-compatible with tasks created before multi-assignee support: a
// task with only the legacy singular assigneeUserId/assignedTo field is
// treated as a one-person group.
function taskAssigneeIds(task) {
  const ids = Array.isArray(task.assigneeUserIds) && task.assigneeUserIds.length
    ? task.assigneeUserIds
    : [task.assigneeUserId ?? task.assignedTo];
  return ids.filter((id) => id !== undefined && id !== null && id !== '');
}

function taskHasAssignee(task, userId) {
  return taskAssigneeIds(task).some((id) => same(id, userId));
}

function departmentTasks() {
  return listRows('tasks').data.filter((task) => task.department === DEPARTMENT || accountManagers().some((user) => taskHasAssignee(task, user.id)));
}

function safeTask(task) {
  const assigneeIds = taskAssigneeIds(task);
  const usersById = new Map(users().map((user) => [String(user.id), user]));
  const assignees = assigneeIds.map((id) => usersById.get(String(id))).filter(Boolean).map((user) => ({ id: user.id, name: user.name }));
  return {
    id: task.id,
    taskNumber: task.taskNumber || `AMT-${task.id}`,
    title: task.title,
    instructions: task.instructions || task.description || '',
    taskType: task.taskType || task.type || 'other',
    clientId: task.clientId || null,
    eventId: task.eventId || null,
    assigneeUserId: assigneeIds[0] ?? null,
    assigneeName: assignees[0]?.name || null,
    assigneeUserIds: assigneeIds,
    assignees,
    priority: code(task.priority || 'normal'),
    status: code(task.status || 'draft'),
    progress: Number(task.progress || 0),
    dueDate: task.dueDate || null,
    estimatedEffort: Number(task.estimatedEffort || 0),
    checklist: list(task.checklist),
    relatedStudioRequestId: task.relatedStudioRequestId || null,
    relatedPackageId: task.relatedPackageId || null,
    relatedPhotographerTaskId: task.relatedPhotographerTaskId || null,
    unreadActivityCount: Number(task.unreadActivityCount || 0),
    completedAt: task.completedAt || null,
    completedBy: task.completedBy || null,
    archivedAt: task.archivedAt || null,
    createdAt: task.createdAt || task.created_at || null,
    updatedAt: task.updatedAt || task.updated_at || task.created_at || null,
    overdue: isOverdue(task),
  };
}

function taskHistory(taskId, previousStatus, newStatus, actor, reason = '') {
  return insertRows('account_manager_task_status_history', {
    taskId,
    previousStatus,
    newStatus,
    changedBy: actor.id,
    reason: text(reason, 1000),
    createdAt: nowIso(),
  }).data[0];
}

function audit(actor, action, resource, detail, metadata = {}) {
  return writeAuditLog({ actorUserId: actor.id, action, resource, status: 'success', detail, metadata: { department: DEPARTMENT, ...metadata } });
}

function notify(userId, type, resourceType, resourceId, priority = 'NORMAL', params = {}) {
  if (!userId) return null;
  return createNotification({ userId, type, translationKey: `accountManagerAdmin.notifications.${type}`, translationParamsJson: params, resourceType, resourceId, priority, eventKey: `${type}:${resourceType}:${resourceId}:${userId}` });
}

// Workload capacity is measured as committed work hours vs. available work
// hours (spec: "workload percentage = committed work hours / available work
// hours × 100"), not the old arbitrary weighted-count score. estimatedEffort
// on a task has always been a plain, undocumented number — this is the first
// place its unit is made explicit (hours). Studio requests, meetings, and
// recurring responsibilities have no hours field anywhere in this data model
// (confirmed: no such column/property exists on any collection), so
// committed hours currently covers task effort only.
const STANDARD_WEEKLY_CAPACITY_HOURS = 40;
const DEFAULT_TASK_EFFORT_HOURS = 4;
const DEFAULT_EFFORT_HOURS_BY_TASK_TYPE = {
  client_follow_up: 1,
  create_event_brief: 3,
  upload_photographer_images: 2,
  create_studio_request: 2,
  provide_missing_information: 1,
  review_published_package: 2,
  request_media_update: 1,
  prepare_proposal: 4,
  client_delivery: 3,
  photographer_follow_up: 1,
  internal_coordination: 2,
  other: DEFAULT_TASK_EFFORT_HOURS,
};

function effortHoursForTask(task) {
  const explicit = Number(task.estimatedEffort || 0);
  return explicit > 0 ? explicit : (DEFAULT_EFFORT_HOURS_BY_TASK_TYPE[code(task.taskType)] ?? DEFAULT_TASK_EFFORT_HOURS);
}

export function calculateAccountManagerWorkload(userId) {
  const member = findAccountManager(userId);
  const tasks = departmentTasks().filter((task) => taskHasAssignee(task, userId) && ACTIVE_TASK_STATUSES.has(code(task.status)));
  const assignments = listRows('account_manager_assignments').data.filter((assignment) => !assignment.removedAt && same(assignment.accountManagerId, userId));
  const clientIds = new Set([...list(member.assignedClientIds).map(String), ...assignments.filter((item) => item.clientId).map((item) => String(item.clientId))]);
  const eventIds = new Set([...list(member.assignedEventIds).map(String), ...assignments.filter((item) => item.eventId).map((item) => String(item.eventId))]);
  const packages = listRows('studio_pr_packages').data.filter((item) => same(item.accountManagerId ?? item.recipientUserId, userId) && ['published', 'published_to_account_manager', 'waiting_for_review'].includes(code(item.status))).length;
  const requests = listRows('studio_requests').data.filter((item) => same(item.createdBy ?? item.accountManagerId, userId) && !['completed', 'cancelled', 'archived'].includes(code(item.status))).length;
  const photographerTasks = listRows('photographer_tasks').data.filter((item) => same(item.assignedBy ?? item.accountManagerId, userId) && !['completed', 'cancelled', 'archived'].includes(code(item.status))).length;
  const proposals = listRows('proposals').data.filter((item) => same(item.createdBy ?? item.ownerUserId, userId) && !['approved', 'rejected', 'archived'].includes(code(item.status))).length;

  const committedHours = Math.round(tasks.reduce((sum, task) => sum + effortHoursForTask(task), 0) * 10) / 10;
  // "Configured" means an admin has explicitly set this employee's capacity
  // (updateAccountManagerAdminTeamMember) — with no admin-set available-hours
  // basis, a percentage would be invented, not calculated (spec: "Do not
  // invent percentages" / "Mark capacity as Not configured").
  const capacityConfigured = member.capacity !== undefined && member.capacity !== null;
  const capacityPercentSetting = capacityConfigured ? Number(member.capacity) : 100;
  const availableHours = capacityConfigured ? Math.round((STANDARD_WEEKLY_CAPACITY_HOURS * capacityPercentSetting / 100) * 10) / 10 : null;
  const onLeave = code(member.availability) === 'on_leave';
  const percent = capacityConfigured && !onLeave && availableHours > 0 ? Math.round((committedHours / availableHours) * 100) : null;
  const state = onLeave ? 'on_leave' : !capacityConfigured ? 'capacity_not_configured' : workloadStatusFor(percent);
  return {
    userId: member.id,
    committedHours,
    availableHours,
    capacityConfigured,
    capacity: capacityPercentSetting,
    percent: percent ?? 0,
    state,
    overloaded: percent !== null && percent > 100,
    activeTasks: tasks.length,
    overdueTasks: tasks.filter((task) => isOverdue(task)).length,
    blockedTasks: tasks.filter((task) => code(task.status) === 'blocked').length,
    activeClients: clientIds.size,
    activeEvents: eventIds.size,
    packageReviews: packages,
    studioRequests: requests,
    photographerTasks,
    proposals,
    explanation: onLeave
      ? 'On leave — capacity not evaluated.'
      : capacityConfigured
        ? `${committedHours}h committed (estimated effort on active tasks, defaulted by task type where a task has none) of ${availableHours}h available (${STANDARD_WEEKLY_CAPACITY_HOURS}h standard week × ${capacityPercentSetting}% configured capacity).`
        : 'Not configured — an admin has not set this employee’s capacity yet.',
  };
}

export function getAccountManagerAdminTeam(actor, query = {}) {
  assertAdmin(actor, 'account_manager_admin.team.view');
  const completedMonth = new Date().toISOString().slice(0, 7);
  const items = accountManagers().map((member) => {
    const workload = calculateAccountManagerWorkload(member.id);
    const completedThisMonth = departmentTasks().filter((task) => taskHasAssignee(task, member.id) && COMPLETED_TASK_STATUSES.has(code(task.status)) && String(task.completedAt || '').startsWith(completedMonth)).length;
    return { ...safeUser(member), ...workload, completedThisMonth };
  });
  return page(items, query);
}

// Powers the Employee Detail drawer (Overview / Assignments / Performance /
// Activity / Availability tabs) — reuses getAccountManagerAdminTeamPerformance
// for the performance numbers rather than duplicating that computation, and
// reuses the existing department-scoped, safe-DTO list functions for
// assignments rather than reading raw rows here.
export function getAccountManagerAdminTeamMember(actor, userId, query = {}) {
  assertAdmin(actor, 'account_manager_admin.team.view');
  const member = findAccountManager(userId);
  const tasks = departmentTasks().filter((task) => taskHasAssignee(task, userId)).map(safeTask);
  const performance = getAccountManagerAdminTeamPerformance(actor, { ...query, employeeId: userId, pageSize: 1, page: 1 }).items[0] || null;
  const clients = listAccountManagerAdminClients(actor, { pageSize: 100 }).items.filter((item) => same(item.accountManagerUserId, userId));
  const events = listAccountManagerAdminEvents(actor, { accountManagerId: userId, pageSize: 100 }).items;
  const studioRequests = listAccountManagerAdminStudioRequests(actor, { pageSize: 100 }).items.filter((item) => same(item.createdBy ?? item.accountManagerId, userId));
  const photographerTasks = listAccountManagerAdminPhotographerTasks(actor, { pageSize: 100 }).items.filter((item) => same(item.assignedBy ?? item.accountManagerId, userId));
  const proposals = listAccountManagerAdminProposals(actor, { pageSize: 100 }).items.filter((item) => same(item.ownerId ?? item.createdBy, userId));
  // Business activity only (audit_log, written by explicit audit() calls) —
  // never IT/system logs, which live in a separate table (systemLog.service)
  // this function never touches.
  const resourceKeys = new Set([...tasks.map((task) => `tasks/${task.id}`), ...clients.map((item) => `clients/${item.id}`), ...events.map((item) => `events/${item.id}`)]);
  const activity = getAccountManagerAdminActivity(actor, { pageSize: 200 }).items.filter((entry) => same(entry.actorUserId, userId) || resourceKeys.has(String(entry.resource || '')));
  return {
    ...safeUser(member),
    ...calculateAccountManagerWorkload(userId),
    performance,
    tasks,
    clients,
    events,
    // Named distinctly from the numeric studioRequests/photographerTasks/proposals
    // counts above (calculateAccountManagerWorkload) — these are the full row
    // lists for the Assignments tab, not counts, and must not clobber them.
    studioRequestItems: studioRequests,
    photographerTaskItems: photographerTasks,
    proposalItems: proposals,
    activity: activity.slice(0, 30),
  };
}

// Employees are only scored on outcomes that already exist as timestamped
// business records (assignment, due date, completion) — never on activity
// monitoring. A member needs at least this many due-in-period tasks with a
// real due date before we publish a rate for them; below that we report
// 'Insufficient data' rather than a statistically meaningless percentage.
const PERFORMANCE_MIN_SAMPLE = 5;
const PERFORMANCE_THRESHOLDS = { available: 50, balanced: 80, highLoad: 100, overloadedDueThisWeek: 6, overdueAlert: 3, urgentDueHours: 48 };
const PERFORMANCE_WEIGHTS = { completion: 0.4, onTime: 0.3, approval: 0.2, response: 0.1 };
const PERFORMANCE_RANGE_LABELS = { '7d': 'Last 7 days', '30d': 'Last 30 days', this_month: 'This month', last_month: 'Last month', custom: 'Custom range' };
// No working-hours/business-calendar configuration exists in this system yet,
// so response time is measured as raw elapsed time, not business time (the
// spec's documented fallback for that case). This SLA is a deliberate,
// clearly-labelled default rather than a silent assumption — swap in an
// admin-configurable value later without changing the calculation itself.
const PERFORMANCE_RESPONSE_SLA_MINUTES = 240;
const RESPONSE_STARTING_NOTIFICATION_TYPES = new Set(['taskAssigned']);

function rate(numerator, denominator, minSample = 1) {
  if (denominator < minSample) return null;
  return Math.round((numerator / denominator) * 100);
}

// Every "in period" comparison in this file works in Africa/Cairo calendar
// days (YYYY-MM-DD string keys), not raw UTC instants, so a deadline or
// completion is judged against the business day it actually falls on. All
// dependent functions are declared with `function` (hoisted) so their
// textual order below doesn't matter, but cairoDateKey itself is a `const`
// defined later in this file — safe here because nothing calls these until
// after the whole module has finished loading.
function addCairoDays(dayKey, offset) {
  const [year, month, day] = String(dayKey).split('-').map(Number);
  return cairoDateKey(new Date(Date.UTC(year, month - 1, day + offset, 12)));
}

function taskDueKey(task) {
  const key = String(task?.dueDate || task?.deadline || '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(key) ? key : null;
}

function taskCompletedKey(task) {
  if (!task?.completedAt) return null;
  const date = new Date(task.completedAt);
  return Number.isFinite(date.getTime()) ? cairoDateKey(date) : null;
}

// Supports the header's date-range selector: 7/30 trailing days, the current
// or previous Cairo calendar month (spec default: current month), or an
// explicit custom from/to pair. Always returns an inclusive [from, to] pair
// of Cairo day keys.
function performancePeriod(query = {}) {
  const today = cairoDateKey();
  if (query.range === 'custom' && /^\d{4}-\d{2}-\d{2}$/.test(String(query.from || '')) && /^\d{4}-\d{2}-\d{2}$/.test(String(query.to || '')) && String(query.from) <= String(query.to)) {
    return { key: 'custom', from: String(query.from), to: String(query.to), label: PERFORMANCE_RANGE_LABELS.custom };
  }
  if (query.range === '7d') return { key: '7d', from: addCairoDays(today, -6), to: today, label: PERFORMANCE_RANGE_LABELS['7d'] };
  if (query.range === '30d') return { key: '30d', from: addCairoDays(today, -29), to: today, label: PERFORMANCE_RANGE_LABELS['30d'] };
  if (query.range === 'last_month') {
    const [year, month] = today.split('-');
    const thisMonthStart = `${year}-${month}-01`;
    const lastMonthEnd = addCairoDays(thisMonthStart, -1);
    return { key: 'last_month', from: `${lastMonthEnd.slice(0, 7)}-01`, to: lastMonthEnd, label: PERFORMANCE_RANGE_LABELS.last_month };
  }
  const [year, month] = today.split('-');
  return { key: 'this_month', from: `${year}-${month}-01`, to: today, label: PERFORMANCE_RANGE_LABELS.this_month };
}

function previousEquivalentPeriod(period) {
  let spanDays = 1;
  for (let cursor = period.from; cursor < period.to; cursor = addCairoDays(cursor, 1)) spanDays += 1;
  return { from: addCairoDays(period.from, -spanDays), to: addCairoDays(period.from, -1) };
}

// Weekly by default (spec: "default to weekly grouping for the current
// month"); daily/monthly available via ?grouping=. Buckets never extend past
// the requested period, so a partial first/last week is reported as the
// partial span it actually is rather than padded out.
function periodBuckets(period, grouping = 'weekly') {
  const buckets = [];
  if (grouping === 'daily') {
    for (let day = period.from; day <= period.to; day = addCairoDays(day, 1)) buckets.push({ from: day, to: day, label: day });
    return buckets;
  }
  if (grouping === 'monthly') {
    let cursor = `${period.from.slice(0, 7)}-01`;
    while (cursor <= period.to) {
      const [year, month] = cursor.split('-').map(Number);
      const nextMonthStart = `${month === 12 ? year + 1 : year}-${String(month === 12 ? 1 : month + 1).padStart(2, '0')}-01`;
      const monthEnd = addCairoDays(nextMonthStart, -1);
      const from = cursor < period.from ? period.from : cursor;
      const to = monthEnd > period.to ? period.to : monthEnd;
      buckets.push({ from, to, label: cursor.slice(0, 7) });
      cursor = nextMonthStart;
    }
    return buckets;
  }
  let cursor = period.from;
  while (cursor <= period.to) {
    const weekEnd = addCairoDays(cursor, 6);
    const to = weekEnd > period.to ? period.to : weekEnd;
    buckets.push({ from: cursor, to, label: `${cursor.slice(5)} – ${to.slice(5)}` });
    cursor = addCairoDays(cursor, 7);
  }
  return buckets;
}

// One bucket's Completion / On-Time / First-Pass Approval, reconstructed
// directly from real task and status-history timestamps rather than
// depending on daily snapshots — so the trend chart has real numbers back to
// whenever tasks were first recorded, not just from whenever this dashboard
// shipped. A metric is null (missing), never 0, when its denominator is 0.
function bucketQualityMetrics(bucket, tasks, historyByTask) {
  const dueInBucket = tasks.filter((task) => { const key = taskDueKey(task); return key && key >= bucket.from && key <= bucket.to; });
  const completedInBucket = tasks.filter((task) => { const key = taskCompletedKey(task); return key && COMPLETED_TASK_STATUSES.has(code(task.status)) && key >= bucket.from && key <= bucket.to; });
  const completionNumerator = dueInBucket.filter((task) => COMPLETED_TASK_STATUSES.has(code(task.status))).length;
  const completedWithDueDate = completedInBucket.filter((task) => task.dueDate);
  const onTimeNumerator = completedWithDueDate.filter((task) => taskCompletedKey(task) <= taskDueKey(task)).length;
  const reviewed = completedInBucket.map((task) => reviewOutcomeForTask(task.id, historyByTask)).filter(Boolean);
  const approvalNumerator = reviewed.filter((entry) => entry.firstPass).length;
  return {
    period: bucket.label,
    from: bucket.from,
    to: bucket.to,
    completionRate: rate(completionNumerator, dueInBucket.length),
    completionNumerator,
    completionDenominator: dueInBucket.length,
    onTimeRate: rate(onTimeNumerator, completedWithDueDate.length),
    onTimeNumerator,
    onTimeDenominator: completedWithDueDate.length,
    approvalRate: rate(approvalNumerator, reviewed.length),
    approvalNumerator,
    approvalDenominator: reviewed.length,
    completedCount: completedInBucket.length,
  };
}

// A task counts as a "reviewed delivery" only once its status history shows
// it was actually submitted for review (a transition into waiting_for_review)
// — this keeps drafts nobody submitted, and tasks nobody reviewed, out of the
// First-Pass Approval denominator instead of silently counting as a pass.
// Revision cycles are read from account_manager_task_status_history, a real
// audit trail of status transitions — never inferred from filenames or text.
function taskStatusHistoryByTask() {
  const map = new Map();
  for (const row of listRows('account_manager_task_status_history').data) {
    const key = String(row.taskId);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(row);
  }
  for (const entries of map.values()) entries.sort((a, b) => Date.parse(a.createdAt || 0) - Date.parse(b.createdAt || 0));
  return map;
}

function reviewOutcomeForTask(taskId, historyByTask) {
  const history = historyByTask.get(String(taskId)) || [];
  const reviewed = history.some((entry) => entry.newStatus === 'waiting_for_review');
  if (!reviewed) return null;
  const revisionCount = history.filter((entry) => entry.newStatus === 'changes_requested').length;
  return { reviewed: true, firstPass: revisionCount === 0, revisionCount };
}

// "First valid response" = the earliest real, actor-attributed workflow
// action (status update, completion, edit, reopen) the assignee performed on
// this exact task at/after the moment they were assigned it. audit_log rows
// only exist for authenticated endpoint calls with a real actorUserId, so
// system/automated notifications can never be counted as a response.
function auditEntriesByResource() {
  const map = new Map();
  for (const row of listRows('audit_log').data) {
    if (!row.resource || !row.actorUserId) continue;
    if (!map.has(row.resource)) map.set(row.resource, []);
    map.get(row.resource).push(row);
  }
  for (const entries of map.values()) entries.sort((a, b) => Date.parse(a.occurredAt || 0) - Date.parse(b.occurredAt || 0));
  return map;
}

function firstResponseAfter(userId, taskId, sinceIso, auditByResource) {
  const since = Date.parse(sinceIso);
  if (!Number.isFinite(since)) return null;
  const entries = auditByResource.get(`tasks/${taskId}`) || [];
  return entries.find((entry) => same(entry.actorUserId, userId) && Date.parse(entry.occurredAt) >= since) || null;
}

// Real, per-assignment "task assignment" events — sourced from the
// taskAssigned notification already fired on create/reassign, one per member
// per assignment, not reconstructed from task.createdAt (which would miss
// reassignments) or guessed. Matched against the period's Cairo day keys,
// same as every other in-period check in this file.
function taskAssignmentEvents(userId, period) {
  return listRows('notifications').data.filter((row) => {
    if (!same(row.userId, userId) || !RESPONSE_STARTING_NOTIFICATION_TYPES.has(row.type) || row.resourceType !== 'task' || !row.resourceId) return false;
    const key = row.createdAt ? cairoDateKey(new Date(row.createdAt)) : null;
    return Boolean(key) && key >= period.from && key <= period.to;
  });
}

function responseSecondsForMember(userId, period, auditByResource) {
  const samples = [];
  for (const event of taskAssignmentEvents(userId, period)) {
    const response = firstResponseAfter(userId, event.resourceId, event.createdAt, auditByResource);
    if (!response) continue;
    const seconds = (Date.parse(response.occurredAt) - Date.parse(event.createdAt)) / 1000;
    if (Number.isFinite(seconds) && seconds >= 0) samples.push(seconds);
  }
  return samples;
}

function responseScoreFromSeconds(averageSeconds) {
  if (averageSeconds === null) return null;
  const minutes = averageSeconds / 60;
  if (minutes <= PERFORMANCE_RESPONSE_SLA_MINUTES) return 100;
  const overBy = (minutes - PERFORMANCE_RESPONSE_SLA_MINUTES) / PERFORMANCE_RESPONSE_SLA_MINUTES;
  return Math.max(0, Math.round(100 - overBy * 100));
}

// Weighted 40/30/20/10 (completion/on-time/approval/response) once every
// component has enough sample to publish for this employee. A component that
// is 'Insufficient data' for them is excluded and the remaining weights are
// rebalanced proportionally — never defaulted to zero, and never silently
// dropped without rebalancing (spec: score fairness + missing-SLA rules).
function weightedPerformanceScore(components) {
  const available = components.filter((component) => component.value !== null);
  if (!available.length) return null;
  const weightSum = available.reduce((sum, component) => sum + component.weight, 0);
  return Math.round(available.reduce((sum, component) => sum + component.value * (component.weight / weightSum), 0));
}

// One snapshot per Account Manager per Cairo calendar day (idempotent
// upsert on the composite `${date}:${userId}` key), so the "Trend" column
// reflects a real week-over-week change in performance score instead of a
// guess — mirrors the dashboard's own snapshot pattern.
function recordAccountManagerAdminTeamPerformanceSnapshot(userId, metrics) {
  const date = cairoDateKey();
  upsertRow('account_manager_team_performance_snapshots', { snapshotKey: `${date}:${userId}`, date, userId, capturedAt: nowIso(), ...metrics }, 'snapshotKey');
}

function teamPerformanceHistoryFor(userId, days = 8) {
  return listRows('account_manager_team_performance_snapshots').data
    .filter((row) => same(row.userId, userId))
    .sort((a, b) => String(a.date).localeCompare(String(b.date)))
    .slice(-days);
}

function performanceTrendFor(userId, currentScore) {
  const history = teamPerformanceHistoryFor(userId, 8);
  if (history.length < 2 || currentScore === null) return { trendStatus: 'collecting', trendPercent: null };
  const previous = history[0]?.performanceScore;
  if (previous === null || previous === undefined) return { trendStatus: 'collecting', trendPercent: null };
  if (previous === currentScore) return { trendStatus: 'no_change', trendPercent: 0 };
  if (previous === 0) return { trendStatus: 'new', trendPercent: null };
  return { trendStatus: 'ok', trendPercent: Math.round(((currentScore - previous) / previous) * 100) };
}

const PERFORMANCE_SORT_ACCESSORS = {
  performanceScore: (member) => member.performanceScore,
  completionRate: (member) => member.completionRate,
  onTimeRate: (member) => member.onTimeRate,
  firstPassApprovalRate: (member) => member.firstPassApprovalRate,
  averageResponseTimeMinutes: (member) => member.averageResponseTimeMinutes,
  overdue: (member) => member.overdue,
  activeWorkload: (member) => member.percent,
  name: (member) => member.name,
};

// Server-side sort so a paginated Employee Performance table sorts across
// the whole team, not just the members on the current page. Rows with a
// null metric (insufficient sample) always sort last regardless of
// direction — 'no data' is never confused with 'the worst score'.
function sortMembers(members, sort, order) {
  const accessor = PERFORMANCE_SORT_ACCESSORS[sort];
  if (!accessor) return members;
  const direction = order === 'asc' ? 1 : -1;
  return [...members].sort((left, right) => {
    const a = accessor(left);
    const b = accessor(right);
    if (a === null || a === undefined) return b === null || b === undefined ? 0 : 1;
    if (b === null || b === undefined) return -1;
    if (typeof a === 'string') return direction * a.localeCompare(b);
    return direction * (a - b);
  });
}

function workloadStatusFor(percent) {
  if (percent > PERFORMANCE_THRESHOLDS.highLoad) return 'over_capacity';
  if (percent > PERFORMANCE_THRESHOLDS.balanced) return 'high_load';
  if (percent >= PERFORMANCE_THRESHOLDS.available) return 'balanced';
  return 'available';
}

export function getAccountManagerAdminTeamPerformance(actor, query = {}) {
  assertAdmin(actor, 'account_manager_admin.team.view');
  const period = performancePeriod(query);
  const previousPeriod = previousEquivalentPeriod(period);
  const grouping = ['daily', 'weekly', 'monthly'].includes(query.grouping) ? query.grouping : 'weekly';
  const today = cairoDateKey();
  const weekEnd = addCairoDays(today, 6);
  const urgentWindowEnd = addCairoDays(today, 2);
  const tasks = departmentTasks();
  const historyByTask = taskStatusHistoryByTask();
  const auditByResource = auditEntriesByResource();
  const allMembers = accountManagers();

  const quality = { approvedFirstPass: 0, approvedAfterOneRevision: 0, multipleRevisions: 0, reviewedCount: 0 };
  const delivery = { completedOnTime: 0, completedLate: 0, currentlyOverdue: 0 };

  const members = allMembers.map((member) => {
    const workload = calculateAccountManagerWorkload(member.id);
    const memberTasks = tasks.filter((task) => taskHasAssignee(task, member.id));
    // "Work that became due or was expected during the selected period" — the
    // due date falls inside the window, independent of current status, so a
    // still-open task with a future due date is never counted as a miss.
    const dueInPeriod = memberTasks.filter((task) => { const key = taskDueKey(task); return key && key >= period.from && key <= period.to; });
    const completedInPeriod = memberTasks.filter((task) => { const key = taskCompletedKey(task); return key && COMPLETED_TASK_STATUSES.has(code(task.status)) && key >= period.from && key <= period.to; });
    const completedWithDueDate = completedInPeriod.filter((task) => task.dueDate);
    const onTimeCount = completedWithDueDate.filter((task) => taskCompletedKey(task) <= taskDueKey(task)).length;
    const onTimeRate = rate(onTimeCount, completedWithDueDate.length, PERFORMANCE_MIN_SAMPLE);
    const completionRate = rate(dueInPeriod.filter((task) => COMPLETED_TASK_STATUSES.has(code(task.status))).length, dueInPeriod.length, PERFORMANCE_MIN_SAMPLE);

    // Reviewed deliveries: completed tasks whose real status history shows
    // they were submitted for review (see reviewOutcomeForTask). Tasks nobody
    // reviewed are excluded from both numerator and denominator, never
    // counted as a failure.
    const reviewedDeliveries = completedInPeriod.map((task) => reviewOutcomeForTask(task.id, historyByTask)).filter(Boolean);
    const firstPassApprovalRate = rate(reviewedDeliveries.filter((entry) => entry.firstPass).length, reviewedDeliveries.length, PERFORMANCE_MIN_SAMPLE);
    quality.reviewedCount += reviewedDeliveries.length;
    quality.approvedFirstPass += reviewedDeliveries.filter((entry) => entry.revisionCount === 0).length;
    quality.approvedAfterOneRevision += reviewedDeliveries.filter((entry) => entry.revisionCount === 1).length;
    quality.multipleRevisions += reviewedDeliveries.filter((entry) => entry.revisionCount >= 2).length;
    delivery.completedOnTime += onTimeCount;
    delivery.completedLate += completedWithDueDate.length - onTimeCount;

    const responseSamples = responseSecondsForMember(member.id, period, auditByResource);
    const averageResponseSeconds = responseSamples.length >= PERFORMANCE_MIN_SAMPLE
      ? Math.round(responseSamples.reduce((sum, value) => sum + value, 0) / responseSamples.length)
      : null;
    const averageResponseTimeMinutes = averageResponseSeconds === null ? null : Math.round(averageResponseSeconds / 60);

    const performanceScore = weightedPerformanceScore([
      { value: completionRate, weight: PERFORMANCE_WEIGHTS.completion },
      { value: onTimeRate, weight: PERFORMANCE_WEIGHTS.onTime },
      { value: firstPassApprovalRate, weight: PERFORMANCE_WEIGHTS.approval },
      { value: responseScoreFromSeconds(averageResponseSeconds), weight: PERFORMANCE_WEIGHTS.response },
    ]);
    recordAccountManagerAdminTeamPerformanceSnapshot(member.id, { performanceScore, completionRate, onTimeRate, firstPassApprovalRate, averageResponseSeconds });
    const trend = performanceTrendFor(member.id, performanceScore);

    const overdueTasks = memberTasks.filter((task) => isOverdue(task));
    delivery.currentlyOverdue += overdueTasks.length;
    const dueThisWeekCount = memberTasks.filter((task) => { const key = taskDueKey(task); return key && ACTIVE_TASK_STATUSES.has(code(task.status)) && key >= today && key <= weekEnd; }).length;
    const urgentDueSoonCount = memberTasks.filter((task) => { const key = taskDueKey(task); return key && ['high', 'urgent'].includes(code(task.priority)) && ACTIVE_TASK_STATUSES.has(code(task.status)) && key >= today && key <= urgentWindowEnd; }).length;
    const urgentActiveCount = memberTasks.filter((task) => code(task.priority) === 'urgent' && ACTIVE_TASK_STATUSES.has(code(task.status))).length;
    const capacityConfigured = workload.capacityConfigured;

    return {
      id: member.id,
      name: member.name,
      initials: member.initials,
      role: member.role,
      availability: member.availability || 'available',
      assigned: dueInPeriod.length,
      completed: completedInPeriod.length,
      completionRate,
      onTimeRate,
      onTimeSampleSize: completedWithDueDate.length,
      firstPassApprovalRate,
      approvalSampleSize: reviewedDeliveries.length,
      averageResponseTimeMinutes,
      averageResponseTimeIsElapsed: true,
      responseSampleSize: responseSamples.length,
      overdue: overdueTasks.length,
      dueThisWeekCount,
      urgentDueSoonCount,
      urgentActiveCount,
      activeRequests: workload.studioRequests + workload.packageReviews + workload.photographerTasks + workload.proposals,
      openTasks: workload.activeTasks,
      capacityConfigured,
      capacity: workload.capacity,
      percent: workload.percent,
      state: workload.state,
      overloaded: workload.overloaded,
      performanceScore,
      insufficientSample: completionRate === null,
      trendStatus: trend.trendStatus,
      trendPercent: trend.trendPercent,
    };
  });

  // ---- Workload Balance ----
  const workloadBalance = members.map((member) => ({
    id: member.id,
    name: member.name,
    initials: member.initials,
    activeRequests: member.activeRequests,
    openTasks: member.openTasks,
    upcomingDeadlines: member.dueThisWeekCount,
    overdueItems: member.overdue,
    capacityConfigured: member.capacityConfigured,
    capacityPercent: member.capacityConfigured ? member.percent : null,
    availability: member.availability,
    status: member.availability === 'on_leave' ? 'on_leave' : (member.capacityConfigured ? workloadStatusFor(member.percent) : 'capacity_not_configured'),
  }));

  // ---- Team Performance Trend + Delivery & Deadlines weekly chart ----
  const buckets = periodBuckets(period, grouping).map((bucket) => bucketQualityMetrics(bucket, tasks, historyByTask));
  const historyStatus = buckets.filter((bucket) => bucket.completionDenominator > 0 || bucket.onTimeDenominator > 0).length >= 2 ? 'ready' : 'collecting';

  // ---- Quality & Revisions ----
  const qualityAndRevisions = {
    reviewedCount: quality.reviewedCount,
    approvedFirstPass: quality.approvedFirstPass,
    approvedFirstPassRate: rate(quality.approvedFirstPass, quality.reviewedCount),
    approvedAfterOneRevision: quality.approvedAfterOneRevision,
    approvedAfterOneRevisionRate: rate(quality.approvedAfterOneRevision, quality.reviewedCount),
    multipleRevisions: quality.multipleRevisions,
    multipleRevisionsRate: rate(quality.multipleRevisions, quality.reviewedCount),
    // Change reasons must come from a structured field captured when changes
    // are requested; this data model doesn't store one yet, and reasons are
    // never guessed from free-text comments, so this stays empty rather than
    // fabricated.
    topChangeReasons: [],
  };

  // ---- Delivery & Deadlines ----
  const deliveryAndDeadlines = {
    completedOnTime: delivery.completedOnTime,
    completedLate: delivery.completedLate,
    currentlyOverdue: delivery.currentlyOverdue,
    weeklyOnTimeRate: periodBuckets(period, 'weekly').map((bucket) => bucketQualityMetrics(bucket, tasks, historyByTask)).map((bucket) => ({ period: bucket.period, from: bucket.from, to: bucket.to, onTimeRate: bucket.onTimeRate, onTimeNumerator: bucket.onTimeNumerator, onTimeDenominator: bucket.onTimeDenominator })),
  };

  // ---- Activity & Availability ----
  const availabilityCounts = {};
  for (const member of members) availabilityCounts[member.availability] = (availabilityCounts[member.availability] || 0) + 1;
  const activityAndAvailability = {
    counts: availabilityCounts,
    upcomingLeave: members.filter((member) => member.availability === 'on_leave').map((member) => ({ id: member.id, name: member.name })),
    calendarHref: '/account-manager-admin/calendar',
  };

  // ---- Recognition & Coaching ----
  const recognitions = [];
  const onTimeLeader = [...members].filter((member) => member.onTimeRate !== null && member.onTimeSampleSize >= PERFORMANCE_MIN_SAMPLE).sort((a, b) => b.onTimeRate - a.onTimeRate)[0];
  if (onTimeLeader) recognitions.push({ type: 'top_on_time', employeeId: onTimeLeader.id, employeeName: onTimeLeader.name, detail: `${onTimeLeader.onTimeRate}% on-time delivery this period.` });
  const approvalLeader = [...members].filter((member) => member.firstPassApprovalRate !== null && member.approvalSampleSize >= PERFORMANCE_MIN_SAMPLE).sort((a, b) => b.firstPassApprovalRate - a.firstPassApprovalRate)[0];
  if (approvalLeader) recognitions.push({ type: 'highest_first_pass_approval', employeeId: approvalLeader.id, employeeName: approvalLeader.name, detail: `${approvalLeader.firstPassApprovalRate}% first-pass approval this period.` });
  const mostImproved = [...members].filter((member) => member.trendStatus === 'ok' && member.trendPercent > 0).sort((a, b) => b.trendPercent - a.trendPercent)[0];
  if (mostImproved) recognitions.push({ type: 'most_improved', employeeId: mostImproved.id, employeeName: mostImproved.name, detail: `Performance score up ${mostImproved.trendPercent}% since the last recorded snapshot.` });

  const coachingSignals = [];
  for (const member of members) {
    if (member.overloaded) coachingSignals.push({ type: 'over_capacity', employeeId: member.id, employeeName: member.name, label: 'Needs workload support', detail: `At ${member.percent}% of configured capacity, above the recommended threshold.` });
    if (member.overdue >= PERFORMANCE_THRESHOLDS.overdueAlert) coachingSignals.push({ type: 'overdue_work', employeeId: member.id, employeeName: member.name, label: 'Needs workload support', detail: `${member.overdue} overdue tasks.` });
    if (member.firstPassApprovalRate !== null && member.approvalSampleSize >= PERFORMANCE_MIN_SAMPLE && (100 - member.firstPassApprovalRate) > 40) coachingSignals.push({ type: 'high_revision_rate', employeeId: member.id, employeeName: member.name, label: 'May benefit from brief/review support', detail: `${100 - member.firstPassApprovalRate}% of reviewed deliveries needed at least one revision (sample: ${member.approvalSampleSize}).` });
    if (member.averageResponseTimeMinutes !== null && member.averageResponseTimeMinutes > PERFORMANCE_RESPONSE_SLA_MINUTES) coachingSignals.push({ type: 'slow_response', employeeId: member.id, employeeName: member.name, label: 'Needs workload support', detail: `Average response time of ${member.averageResponseTimeMinutes}m is above the ${PERFORMANCE_RESPONSE_SLA_MINUTES}m default SLA (sample: ${member.responseSampleSize}).` });
  }
  const recognitionAndCoaching = { recognitions: recognitions.slice(0, 5), coachingSignals: coachingSignals.slice(0, 8) };

  // ---- Workload warning banner (alerts) ----
  const configuredPercents = members.filter((member) => member.capacityConfigured).map((member) => member.percent);
  const teamAveragePercent = configuredPercents.length ? configuredPercents.reduce((sum, value) => sum + value, 0) / configuredPercents.length : null;
  const alerts = members.map((member) => {
    const reasons = [];
    if (member.capacityConfigured && member.percent > 100) reasons.push('is above recommended capacity');
    if (member.overdue >= PERFORMANCE_THRESHOLDS.overdueAlert) reasons.push(`has ${member.overdue} overdue tasks`);
    if (member.urgentDueSoonCount >= 2) reasons.push(`has ${member.urgentDueSoonCount} high-priority items due within 48 hours`);
    if (member.dueThisWeekCount >= PERFORMANCE_THRESHOLDS.overloadedDueThisWeek) reasons.push(`has ${member.dueThisWeekCount} tasks due this week`);
    if (['on_leave', 'unavailable'].includes(member.availability) && member.urgentActiveCount > 0) reasons.push(`is ${member.availability === 'on_leave' ? 'on leave' : 'unavailable'} while assigned ${member.urgentActiveCount} urgent task${member.urgentActiveCount === 1 ? '' : 's'}`);
    if (member.capacityConfigured && teamAveragePercent !== null && member.percent > teamAveragePercent * 1.5 && member.percent > PERFORMANCE_THRESHOLDS.available) reasons.push('carries significantly more workload than the team average');
    if (!reasons.length) return null;
    return {
      employeeId: member.id,
      employeeName: member.name,
      reason: `${member.name} ${reasons.join(' and ')}.`,
      capacityConfigured: member.capacityConfigured,
      capacityPercent: member.capacityConfigured ? member.percent : null,
      upcomingDeadlines: member.dueThisWeekCount,
      overdueCount: member.overdue,
    };
  }).filter(Boolean);

  // ---- Server-side sort/filter, then pagination ----
  let filtered = members;
  if (query.employeeId) filtered = filtered.filter((member) => same(member.id, query.employeeId));
  if (query.workloadStatus) {
    const wanted = code(query.workloadStatus);
    filtered = filtered.filter((member) => (member.availability === 'on_leave' ? 'on_leave' : (member.capacityConfigured ? workloadStatusFor(member.percent) : 'capacity_not_configured')) === wanted);
  }
  if (query.hasOverdue === 'true' || query.hasOverdue === true) filtered = filtered.filter((member) => member.overdue > 0);
  if (query.hasOverdue === 'false' || query.hasOverdue === false) filtered = filtered.filter((member) => member.overdue === 0);
  filtered = sortMembers(filtered, query.sort, query.order);

  const paged = page(filtered, query);
  const onTimeSamples = members.filter((member) => member.onTimeRate !== null);
  const approvalSamples = members.filter((member) => member.firstPassApprovalRate !== null);
  const responseSamplesAvailable = members.filter((member) => member.averageResponseTimeMinutes !== null);
  const previousSummary = teamSummaryForPeriod(allMembers, tasks, previousPeriod, historyByTask, auditByResource);
  const configuredCapacitySamples = members.filter((member) => member.capacityConfigured);
  const summary = {
    activeTeamMembers: members.length,
    tasksCompleted: members.reduce((sum, member) => sum + member.completed, 0),
    onTimeCompletion: onTimeSamples.length ? Math.round(onTimeSamples.reduce((sum, member) => sum + member.onTimeRate, 0) / onTimeSamples.length) : null,
    firstPassApproval: approvalSamples.length ? Math.round(approvalSamples.reduce((sum, member) => sum + member.firstPassApprovalRate, 0) / approvalSamples.length) : null,
    averageResponseTimeMinutes: responseSamplesAvailable.length ? Math.round(responseSamplesAvailable.reduce((sum, member) => sum + member.averageResponseTimeMinutes, 0) / responseSamplesAvailable.length) : null,
    // Point-in-time counts (right now, not bound to the selected date range).
    activeTasks: members.reduce((sum, member) => sum + member.openTasks, 0),
    overdueTasks: members.reduce((sum, member) => sum + member.overdue, 0),
    activeEvents: listRows('events').data.filter((event) => departmentScope().eventIds.has(String(event.id)) && !UPCOMING_EVENT_EXCLUDED_STATUSES.has(code(event.status))).length,
    averageCapacityPercent: configuredCapacitySamples.length ? Math.round(configuredCapacitySamples.reduce((sum, member) => sum + member.percent, 0) / configuredCapacitySamples.length) : null,
  };

  return {
    range: period.key,
    period,
    periodLabel: period.label,
    grouping,
    timezone: DASHBOARD_TIMEZONE,
    generatedAt: nowIso(),
    minimumSampleSize: PERFORMANCE_MIN_SAMPLE,
    responseSlaMinutes: PERFORMANCE_RESPONSE_SLA_MINUTES,
    scoreFormula: `Completion rate (40%) + on-time rate (30%) + first-pass approval (20%) + response time vs. a ${PERFORMANCE_RESPONSE_SLA_MINUTES}-minute default SLA (10%, elapsed time — no business-hours calendar is configured). Any component below the minimum sample of ${PERFORMANCE_MIN_SAMPLE} is excluded for that employee and the remaining weights are rebalanced proportionally rather than defaulted to zero.`,
    summary,
    summaryTrends: {
      ...summaryDeltas(summary, previousSummary),
      // Sparkline points, filtered to only the buckets with a real value —
      // a missing bucket is simply absent from the line, never rendered as
      // a fabricated zero or an interpolated guess.
      sparklines: {
        tasksCompleted: buckets.filter((bucket) => bucket.completedCount > 0 || bucket.completionDenominator > 0).map((bucket) => bucket.completedCount),
        onTimeCompletion: buckets.filter((bucket) => bucket.onTimeRate !== null).map((bucket) => bucket.onTimeRate),
        firstPassApproval: buckets.filter((bucket) => bucket.approvalRate !== null).map((bucket) => bucket.approvalRate),
      },
    },
    performanceTrend: { grouping, buckets, historyStatus },
    workloadBalance,
    qualityAndRevisions,
    deliveryAndDeadlines,
    activityAndAvailability,
    recognitionAndCoaching,
    alerts,
    items: paged.items,
    total: paged.total,
    page: paged.page,
    pageSize: paged.pageSize,
    pages: paged.pages,
  };
}

// Lightweight team-wide summary for the *previous* equivalent period, used
// only to compute the KPI cards' trend vs. "the previous equivalent period"
// — deliberately skips per-member workload/capacity, which the previous
// period's trend doesn't need.
function teamSummaryForPeriod(allMembers, tasks, period, historyByTask, auditByResource) {
  let tasksCompleted = 0;
  const onTimeRates = [];
  const approvalRates = [];
  const responseMinutes = [];
  for (const member of allMembers) {
    const memberTasks = tasks.filter((task) => taskHasAssignee(task, member.id));
    const completedInPeriod = memberTasks.filter((task) => { const key = taskCompletedKey(task); return key && COMPLETED_TASK_STATUSES.has(code(task.status)) && key >= period.from && key <= period.to; });
    tasksCompleted += completedInPeriod.length;
    const completedWithDueDate = completedInPeriod.filter((task) => task.dueDate);
    const onTimeCount = completedWithDueDate.filter((task) => taskCompletedKey(task) <= taskDueKey(task)).length;
    const onTimeRate = rate(onTimeCount, completedWithDueDate.length, PERFORMANCE_MIN_SAMPLE);
    if (onTimeRate !== null) onTimeRates.push(onTimeRate);
    const reviewed = completedInPeriod.map((task) => reviewOutcomeForTask(task.id, historyByTask)).filter(Boolean);
    const approvalRate = rate(reviewed.filter((entry) => entry.firstPass).length, reviewed.length, PERFORMANCE_MIN_SAMPLE);
    if (approvalRate !== null) approvalRates.push(approvalRate);
    const responseSamples = responseSecondsForMember(member.id, period, auditByResource);
    if (responseSamples.length >= PERFORMANCE_MIN_SAMPLE) responseMinutes.push(Math.round(responseSamples.reduce((sum, value) => sum + value, 0) / responseSamples.length / 60));
  }
  return {
    activeTeamMembers: allMembers.length,
    tasksCompleted,
    onTimeCompletion: onTimeRates.length ? Math.round(onTimeRates.reduce((sum, value) => sum + value, 0) / onTimeRates.length) : null,
    firstPassApproval: approvalRates.length ? Math.round(approvalRates.reduce((sum, value) => sum + value, 0) / approvalRates.length) : null,
    averageResponseTimeMinutes: responseMinutes.length ? Math.round(responseMinutes.reduce((sum, value) => sum + value, 0) / responseMinutes.length) : null,
  };
}

// Percentage-point deltas for rate metrics (never an incorrect % change of a
// %), a plain percent change for the count metrics, and 'insufficient' when
// either side of the comparison has no value — never a fabricated trend.
function summaryDeltas(current, previous) {
  const delta = (currentValue, previousValue, unit) => {
    if (currentValue === null || currentValue === undefined || previousValue === null || previousValue === undefined) return { status: 'insufficient', value: null, unit };
    if (unit === 'percentage_point') return { status: currentValue === previousValue ? 'no_change' : currentValue > previousValue ? 'up' : 'down', value: currentValue - previousValue, unit };
    if (!previousValue) return { status: currentValue ? 'new' : 'no_change', value: currentValue ? null : 0, unit };
    return { status: currentValue === previousValue ? 'no_change' : currentValue > previousValue ? 'up' : 'down', value: Math.round(((currentValue - previousValue) / previousValue) * 100), unit };
  };
  return {
    activeTeamMembers: delta(current.activeTeamMembers, previous.activeTeamMembers, 'percent'),
    tasksCompleted: delta(current.tasksCompleted, previous.tasksCompleted, 'percent'),
    onTimeCompletion: delta(current.onTimeCompletion, previous.onTimeCompletion, 'percentage_point'),
    firstPassApproval: delta(current.firstPassApproval, previous.firstPassApproval, 'percentage_point'),
    averageResponseTimeMinutes: delta(current.averageResponseTimeMinutes, previous.averageResponseTimeMinutes, 'percent'),
    // Point-in-time counts have no "previous period" basis to compare against
    // (they describe right now, not the selected date range) — always
    // 'insufficient' rather than a fabricated comparison.
    activeTasks: delta(current.activeTasks, previous.activeTasks, 'percent'),
    overdueTasks: delta(current.overdueTasks, previous.overdueTasks, 'percent'),
    activeEvents: delta(current.activeEvents, previous.activeEvents, 'percent'),
    averageCapacityPercent: delta(current.averageCapacityPercent, previous.averageCapacityPercent, 'percentage_point'),
  };
}

export function updateAccountManagerAdminTeamMember(actor, userId, payload = {}) {
  assertAdmin(actor, 'account_manager_admin.team.manage');
  const member = findAccountManager(userId);
  const allowedAvailability = new Set(['available', 'normal', 'high', 'at_capacity', 'unavailable', 'on_leave']);
  const availability = payload.availability === undefined ? member.availability || 'available' : code(payload.availability);
  if (!allowedAvailability.has(availability)) throw adminError('VALIDATION_FAILED', 'Invalid availability state.');
  const capacity = payload.capacity === undefined ? Number(member.capacity || 100) : Number(payload.capacity);
  if (!Number.isFinite(capacity) || capacity < 20 || capacity > 250) throw adminError('VALIDATION_FAILED', 'Capacity must be between 20 and 250.');
  const patch = { availability, capacity, assignmentEligible: payload.assignmentEligible === undefined ? member.assignmentEligible !== false : Boolean(payload.assignmentEligible), availabilityUpdatedAt: nowIso(), availabilityUpdatedBy: actor.id };
  const updated = updateRows('users', [{ column: 'id', value: member.id }], patch).data[0];
  audit(actor, 'account_manager_admin.team.update', `users/${member.id}`, `Updated workload availability for ${member.name}.`, { previous: safeUser(member), next: patch });
  return { ...safeUser(updated), ...calculateAccountManagerWorkload(updated.id) };
}

// Moves selected active tasks from one Account Manager to another within the
// same department. There is no cross-row transaction primitive anywhere in
// this data layer (dataStore.service.js exposes none, and nothing else in
// this file uses one) — updates are applied sequentially, matching every
// other multi-step write in this file; a failure partway through is
// surfaced to the caller rather than silently rolled back.
export async function rebalanceAccountManagerAdminWorkload(actor, fromUserId, payload = {}) {
  assertAdmin(actor, 'account_manager_admin.tasks.reassign');
  const fromMember = findAccountManager(fromUserId);
  const toMember = findAccountManager(payload.toUserId);
  if (same(fromMember.id, toMember.id)) throw adminError('VALIDATION_FAILED', 'Choose a different Account Manager to receive this work.');
  const taskIds = [...new Set(list(payload.taskIds).map(String))];
  if (!taskIds.length) throw adminError('VALIDATION_FAILED', 'Select at least one task to move.');
  const candidates = departmentTasks().filter((task) => taskIds.includes(String(task.id)));
  if (candidates.length !== taskIds.length) throw adminError('TASK_NOT_FOUND', 'One or more selected tasks were not found.', 404);
  const notOwned = candidates.filter((task) => !taskHasAssignee(task, fromMember.id));
  if (notOwned.length) throw adminError('VALIDATION_FAILED', `${notOwned.length} selected task(s) are not currently assigned to ${fromMember.name}.`);
  const notMovable = candidates.filter((task) => CLOSED_TASK_STATUSES.has(code(task.status)));
  if (notMovable.length) throw adminError('INVALID_TASK_TRANSITION', 'Completed, cancelled, or archived tasks cannot be rebalanced.', 409);
  const reason = text(payload.reason, 1000);
  const onLeave = code(toMember.availability) === 'on_leave';
  const needsReason = onLeave || candidates.some((task) => isOverdue(task) || code(task.priority) === 'urgent');
  if (needsReason && !reason) {
    throw adminError('REBALANCE_REASON_REQUIRED', onLeave ? `${toMember.name} is on leave — a reason is required to assign work to them anyway.` : 'A reason is required to move overdue or urgent work.');
  }

  const timestamp = nowIso();
  const moved = [];
  for (const task of candidates) {
    const nextAssigneeIds = [...new Set(taskAssigneeIds(task).map((id) => (same(id, fromMember.id) ? toMember.id : id)).map(String))];
    const updated = updateRows('tasks', [{ column: 'id', value: task.id }], { assigneeUserIds: nextAssigneeIds, assigneeUserId: nextAssigneeIds[0], updatedAt: timestamp, updatedBy: actor.id }).data[0];
    moved.push(safeTask(updated));
    // 'taskAssigned' (not a rebalance-specific type) matches the type every
    // other assignment path in this file already uses — RESPONSE_STARTING_
    // NOTIFICATION_TYPES keys response-time tracking off exactly this type,
    // so a rebalanced task's response clock starts the same way a new
    // assignment's does.
    notify(toMember.id, 'taskAssigned', 'task', updated.id, code(updated.priority) === 'urgent' ? 'URGENT' : 'NORMAL', { taskNumber: updated.taskNumber });
    if (!nextAssigneeIds.some((id) => same(id, fromMember.id))) notify(fromMember.id, 'taskUnassigned', 'task', updated.id, 'NORMAL', { taskNumber: updated.taskNumber });
    await enqueueTaskAssignmentEmail({
      task: updated,
      assignee: toMember,
      actor,
      mode: 'reassigned',
      eventKey: `account_manager_admin.task.rebalance:${updated.id}:${toMember.id}:${timestamp}`,
      actionUrl: `/account-manager-admin/tasks/${updated.id}`,
    });
  }

  audit(actor, 'account_manager_admin.task.rebalance', `users/${toMember.id}`, `Moved ${moved.length} task(s) from ${fromMember.name} to ${toMember.name}.`, { fromUserId: fromMember.id, toUserId: toMember.id, taskIds: moved.map((task) => task.id), reason: reason || null });

  return {
    movedCount: moved.length,
    tasks: moved,
    fromWorkload: calculateAccountManagerWorkload(fromMember.id),
    toWorkload: calculateAccountManagerWorkload(toMember.id),
  };
}

export function listAccountManagerAdminTasks(actor, query = {}) {
  assertAdmin(actor, 'account_manager_admin.tasks.view_all');
  let tasks = departmentTasks().map(safeTask);
  const view = code(query.view || 'active');
  if (view === 'active') tasks = tasks.filter((task) => ACTIVE_TASK_STATUSES.has(task.status));
  else if (view === 'completed') tasks = tasks.filter((task) => COMPLETED_TASK_STATUSES.has(task.status));
  else if (view === 'cancelled') tasks = tasks.filter((task) => task.status === 'cancelled');
  else if (view === 'archived') tasks = tasks.filter((task) => task.status === 'archived');
  if (query.assigneeUserId) tasks = tasks.filter((task) => task.assigneeUserIds.some((id) => same(id, query.assigneeUserId)));
  return page(tasks.sort((a, b) => Number(b.overdue) - Number(a.overdue) || String(a.dueDate || '').localeCompare(String(b.dueDate || ''))), query);
}

export function getAccountManagerAdminTask(actor, taskId) {
  assertAdmin(actor, 'account_manager_admin.tasks.view_all');
  const task = departmentTasks().find((entry) => same(entry.id, taskId));
  if (!task) throw adminError('TASK_NOT_FOUND', 'Task not found.', 404);
  return { ...safeTask(task), history: listRows('account_manager_task_status_history').data.filter((item) => same(item.taskId, task.id)) };
}

function validateTaskPayload(payload, { partial = false } = {}) {
  const output = {};
  if (!partial || payload.title !== undefined) {
    output.title = text(payload.title, 180);
    if (!output.title) throw adminError('VALIDATION_FAILED', 'Task title is required.');
  }
  if (!partial || payload.assigneeUserIds !== undefined || payload.assigneeUserId !== undefined || payload.assignedTo !== undefined) {
    const rawIds = Array.isArray(payload.assigneeUserIds) && payload.assigneeUserIds.length
      ? payload.assigneeUserIds
      : [payload.assigneeUserId ?? payload.assignedTo];
    const ids = [...new Set(rawIds.filter((id) => id !== undefined && id !== null && id !== '').map(String))];
    if (!ids.length) throw adminError('VALIDATION_FAILED', 'At least one assignee is required.');
    const members = ids.map((id) => findAccountManager(id));
    output.assigneeUserIds = members.map((member) => member.id);
    output.assigneeUserId = output.assigneeUserIds[0];
    output.assigneeRole = members[0].role;
  }
  if (payload.status !== undefined) {
    output.status = code(payload.status);
    if (!TASK_STATUSES.has(output.status)) throw adminError('VALIDATION_FAILED', 'Invalid task status.');
  }
  if (payload.priority !== undefined || !partial) {
    output.priority = code(payload.priority || 'normal');
    if (!PRIORITIES.has(output.priority)) throw adminError('VALIDATION_FAILED', 'Invalid task priority.');
  }
  for (const field of ['clientId', 'eventId', 'dueDate', 'relatedStudioRequestId', 'relatedPackageId', 'relatedPhotographerTaskId', 'reviewerUserId']) if (payload[field] !== undefined) output[field] = payload[field] || null;
  for (const field of ['taskType', 'instructions', 'internalAdminNote']) if (payload[field] !== undefined || (!partial && field !== 'internalAdminNote')) output[field] = text(payload[field], field === 'instructions' ? 4000 : 1000);
  if (!partial) {
    if (!output.taskType) throw adminError('VALIDATION_FAILED', 'Task type is required.');
    if (!output.clientId) throw adminError('VALIDATION_FAILED', 'Client is required.');
    if (!departmentScope().clientIds.has(String(output.clientId))) throw adminError('CLIENT_NOT_FOUND', 'Client not found.', 404);
    if (!output.dueDate || !Number.isFinite(Date.parse(output.dueDate))) throw adminError('VALIDATION_FAILED', 'A valid deadline is required.');
    if (!output.instructions) throw adminError('VALIDATION_FAILED', 'Task instructions are required.');
    if (output.eventId) {
      const event = listRows('events').data.find((item) => same(item.id, output.eventId));
      if (!event || !same(event.clientId, output.clientId) || !departmentScope().eventIds.has(String(event.id))) throw adminError('EVENT_NOT_FOUND', 'The selected event does not belong to this client.', 404);
    }
  }
  if (payload.estimatedEffort !== undefined) output.estimatedEffort = Math.max(0, Math.min(1000, Number(payload.estimatedEffort) || 0));
  if (payload.progress !== undefined) output.progress = Math.max(0, Math.min(100, Number(payload.progress) || 0));
  if (payload.checklist !== undefined) output.checklist = list(payload.checklist).slice(0, 100).map((entry) => ({ text: text(entry?.text ?? entry, 300), completed: Boolean(entry?.completed) })).filter((entry) => entry.text);
  return output;
}

// Keeps the response shape backward-compatible for the common single-
// assignee case (a plain workload object, as before multi-assignee support)
// while still surfacing every assignee's workload for a group task.
function workloadForAssignees(ids) {
  return ids.length === 1 ? calculateAccountManagerWorkload(ids[0]) : ids.map((id) => calculateAccountManagerWorkload(id));
}

export async function createAccountManagerAdminTask(actor, payload = {}) {
  assertAdmin(actor, 'account_manager_admin.tasks.create');
  const values = validateTaskPayload(payload);
  const timestamp = nowIso();
  const task = insertRows('tasks', { ...values, taskNumber: `AMT-${Date.now().toString(36).toUpperCase()}`, department: DEPARTMENT, status: values.status || (payload.saveDraft ? 'draft' : 'assigned'), assignedBy: actor.id, createdByUserId: actor.id, createdAt: timestamp, updatedAt: timestamp }).data[0];
  taskHistory(task.id, null, task.status, actor, 'Task created.');
  for (const assigneeId of task.assigneeUserIds) {
    notify(assigneeId, 'taskAssigned', 'task', task.id, task.priority === 'urgent' ? 'URGENT' : 'NORMAL', { taskNumber: task.taskNumber });
    // Draft tasks are not yet actionable, so no assignment email fires until
    // the task is actually assigned.
    if (task.status !== 'draft') {
      const assignee = accountManagers().find((member) => same(member.id, assigneeId));
      if (assignee) {
        await enqueueTaskAssignmentEmail({
          task,
          assignee,
          actor,
          mode: 'assigned',
          eventKey: `account_manager_admin.task.create:${task.id}:${assigneeId}`,
          actionUrl: `/account-manager-admin/tasks/${task.id}`,
        });
      }
    }
  }
  audit(actor, 'account_manager_admin.task.create', `tasks/${task.id}`, `Created ${task.taskNumber}.`, { assigneeUserIds: task.assigneeUserIds });
  return { task: safeTask(task), workload: workloadForAssignees(task.assigneeUserIds) };
}

export async function updateAccountManagerAdminTask(actor, taskId, payload = {}) {
  assertAdmin(actor, 'account_manager_admin.tasks.reassign');
  const current = departmentTasks().find((entry) => same(entry.id, taskId));
  if (!current) throw adminError('TASK_NOT_FOUND', 'Task not found.', 404);
  const patch = { ...validateTaskPayload(payload, { partial: true }), updatedAt: nowIso(), updatedBy: actor.id };
  const updated = updateRows('tasks', [{ column: 'id', value: current.id }], patch).data[0];
  if (patch.status && code(current.status) !== patch.status) taskHistory(current.id, code(current.status), patch.status, actor, payload.reason || 'Task updated.');
  if (patch.assigneeUserIds) {
    const previousIds = taskAssigneeIds(current);
    const newlyAdded = patch.assigneeUserIds.filter((id) => !previousIds.some((previousId) => same(previousId, id)));
    for (const assigneeId of newlyAdded) {
      notify(assigneeId, 'taskAssigned', 'task', current.id, 'NORMAL', { taskNumber: current.taskNumber || `AMT-${current.id}` });
    }
  }
  audit(actor, 'account_manager_admin.task.update', `tasks/${current.id}`, `Updated ${current.taskNumber || current.id}.`, { previousAssignees: taskAssigneeIds(current), nextAssignees: patch.assigneeUserIds });
  return { task: safeTask(updated), workload: patch.assigneeUserIds ? workloadForAssignees(patch.assigneeUserIds) : null };
}

export function completeAccountManagerAdminTask(actor, taskId) {
  assertAdmin(actor, 'account_manager_admin.tasks.complete');
  const current = getAccountManagerAdminTask(actor, taskId);
  if (COMPLETED_TASK_STATUSES.has(current.status)) return current;
  const timestamp = nowIso();
  const updated = updateRows('tasks', [{ column: 'id', value: current.id }], { status: 'completed', progress: 100, completedAt: timestamp, completedBy: actor.id, updatedAt: timestamp }).data[0];
  taskHistory(current.id, current.status, 'completed', actor, 'Task completed.');
  for (const assigneeId of taskAssigneeIds(updated)) {
    notify(assigneeId, 'taskCompleted', 'task', updated.id, 'NORMAL', { taskNumber: updated.taskNumber || `AMT-${updated.id}` });
  }
  audit(actor, 'account_manager_admin.task.complete', `tasks/${updated.id}`, `Completed ${updated.taskNumber || updated.id}.`);
  return safeTask(updated);
}

export function reopenAccountManagerAdminTask(actor, taskId, payload = {}) {
  assertAdmin(actor, 'account_manager_admin.tasks.reopen');
  const reason = text(payload.reason, 1000);
  if (!reason) throw adminError('REOPEN_REASON_REQUIRED', 'A reopening reason is required.');
  const current = getAccountManagerAdminTask(actor, taskId);
  if (!COMPLETED_TASK_STATUSES.has(current.status)) throw adminError('INVALID_TASK_TRANSITION', 'Only completed tasks can be reopened.', 409);
  const timestamp = nowIso();
  const updated = updateRows('tasks', [{ column: 'id', value: current.id }], { status: 'assigned', completedAt: null, completedBy: null, reopenedAt: timestamp, reopenedBy: actor.id, reopenReason: reason, updatedAt: timestamp }).data[0];
  taskHistory(current.id, current.status, 'assigned', actor, reason);
  for (const assigneeId of taskAssigneeIds(updated)) {
    notify(assigneeId, 'taskReopened', 'task', updated.id, 'HIGH', { taskNumber: updated.taskNumber || `AMT-${updated.id}` });
  }
  audit(actor, 'account_manager_admin.task.reopen', `tasks/${updated.id}`, `Reopened ${updated.taskNumber || updated.id}.`, { reason });
  return safeTask(updated);
}

export function archiveAccountManagerAdminTask(actor, taskId) {
  assertAdmin(actor, 'account_manager_admin.tasks.archive');
  const current = getAccountManagerAdminTask(actor, taskId);
  if (!COMPLETED_TASK_STATUSES.has(current.status) && current.status !== 'cancelled') throw adminError('INVALID_TASK_TRANSITION', 'Only completed or cancelled tasks can be archived.', 409);
  const timestamp = nowIso();
  const updated = updateRows('tasks', [{ column: 'id', value: current.id }], { status: 'archived', archivedAt: timestamp, archivedBy: actor.id, updatedAt: timestamp }).data[0];
  taskHistory(current.id, current.status, 'archived', actor, 'Task archived.');
  audit(actor, 'account_manager_admin.task.archive', `tasks/${updated.id}`, `Archived ${updated.taskNumber || updated.id}.`);
  return safeTask(updated);
}

function applyResourceAssignment(actor, resourceType, resource, managerId, reason, mode) {
  const table = resourceType === 'client' ? 'clients' : 'events';
  const member = findAccountManager(managerId);
  const currentOwnerId = resource.accountManagerUserId ?? resource.primaryAccountManagerId;
  if (currentOwnerId && !same(currentOwnerId, member.id) && !reason) throw adminError('REASSIGN_REASON_REQUIRED', 'A reassignment reason is required.');
  const timestamp = nowIso();
  for (const assignment of listRows('account_manager_assignments').data.filter((item) => !item.removedAt && (resourceType === 'client' ? !item.eventId && same(item.clientId, resource.id) : same(item.eventId, resource.id)))) {
    updateRows('account_manager_assignments', [{ column: 'id', value: assignment.id }], { removedAt: timestamp, removalReason: reason || 'Reassigned' });
  }
  insertRows('account_manager_assignments', { accountManagerId: member.id, clientId: resourceType === 'client' ? resource.id : resource.clientId, eventId: resourceType === 'event' ? resource.id : null, role: 'primary', assignedBy: actor.id, assignedAt: timestamp, reason: reason || null });
  const updated = updateRows(table, [{ column: 'id', value: resource.id }], { accountManagerUserId: member.id, primaryAccountManagerId: member.id, updatedAt: timestamp }).data[0];
  const field = resourceType === 'client' ? 'assignedClientIds' : 'assignedEventIds';
  for (const user of accountManagers()) {
    const values = new Set(list(user[field]).map(String));
    if (same(user.id, member.id)) values.add(String(resource.id)); else values.delete(String(resource.id));
    updateRows('users', [{ column: 'id', value: user.id }], { [field]: [...values] });
  }
  notify(member.id, `${resourceType}Assigned`, resourceType, resource.id, 'NORMAL', { name: resource.name });
  audit(actor, `account_manager_admin.${resourceType}.${mode}`, `${table}/${resource.id}`, `${mode === 'assign' ? 'Assigned' : 'Reassigned'} ${resource.name || resource.id} to ${member.name}.`, { previousOwnerId: currentOwnerId || null, nextOwnerId: member.id, reason });
  return updated;
}

function assignResource(actor, resourceType, resourceId, payload, mode) {
  const table = resourceType === 'client' ? 'clients' : 'events';
  const permission = `account_manager_admin.${resourceType}s.${mode}`;
  assertAdmin(actor, permission);
  const resource = listRows(table).data.find((item) => same(item.id, resourceId));
  if (!resource) throw adminError(`${resourceType.toUpperCase()}_NOT_FOUND`, `${resourceType === 'client' ? 'Client' : 'Event'} not found.`, 404);
  const managerId = payload.accountManagerId ?? payload.primaryAccountManagerId;
  const reason = text(payload.reason, 1000);
  return applyResourceAssignment(actor, resourceType, resource, managerId, reason, mode);
}

export function assignAccountManagerAdminClient(actor, clientId, payload) { return assignResource(actor, 'client', clientId, payload, 'assign'); }
export function reassignAccountManagerAdminClient(actor, clientId, payload) { return assignResource(actor, 'client', clientId, payload, 'reassign'); }
export function assignAccountManagerAdminEvent(actor, eventId, payload) { return safeAdminEventWithSummary(assignResource(actor, 'event', eventId, payload, 'assign')); }
export function reassignAccountManagerAdminEvent(actor, eventId, payload) { return safeAdminEventWithSummary(assignResource(actor, 'event', eventId, payload, 'reassign')); }

export function listAccountManagerAdminAssignments(actor, query = {}) {
  assertAdmin(actor, 'account_manager_admin.clients.view_all');
  const managerById = new Map(users().map((user) => [String(user.id), user.name]));
  const userById = new Map(users().map((user) => [String(user.id), user.name]));
  const clientById = new Map(listRows('clients').data.map((client) => [String(client.id), client]));
  const eventById = new Map(listRows('events').data.map((event) => [String(event.id), event]));
  const items = listRows('account_manager_assignments').data.map((item) => {
    const event = eventById.get(String(item.eventId));
    const client = clientById.get(String(item.clientId || event?.clientId));
    return {
      id: item.id,
      assignmentType: item.eventId ? 'event' : 'client',
      clientId: item.clientId || event?.clientId || null,
      clientName: client?.name || null,
      eventId: item.eventId || null,
      eventName: event?.eventName || event?.name || null,
      accountManagerId: item.accountManagerId,
      accountManagerName: managerById.get(String(item.accountManagerId)) || null,
      role: item.role || 'primary',
      assignedBy: item.assignedBy,
      assignedByName: userById.get(String(item.assignedBy)) || 'Admin',
      assignedAt: item.assignedAt || item.created_at,
      endedAt: item.removedAt || null,
      removedAt: item.removedAt || null,
      reason: item.reason || item.removalReason || null,
      status: item.removedAt ? 'ended' : 'active'
    };
  });
  return page(items, query);
}

export function listAccountManagerAdminClients(actor, query = {}) {
  assertAdmin(actor, 'account_manager_admin.clients.view_all');
  const { clientIds } = departmentScope();
  const scoped = listRows('clients').data.filter((client) => clientIds.has(String(client.id))).map((client) => safeAdminClient(client));
  return page(scoped.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''))), query);
}

export function getAccountManagerAdminClient(actor, clientId) {
  assertAdmin(actor, 'account_manager_admin.clients.view_all');
  const client = assertAdminClient(clientId);
  const events = listRows('events').data.filter((event) => same(event.clientId, client.id)).map(safeAdminEvent);
  const history = listAccountManagerAdminAssignments(actor, { pageSize: 100 }).items.filter((item) => same(item.clientId, client.id) && !item.eventId);
  return { ...safeAdminClient(client), events, assignmentHistory: history };
}

export function listAccountManagerAdminEvents(actor, query = {}) {
  assertAdmin(actor, 'account_manager_admin.events.view_all');
  const { eventIds } = departmentScope();
  let events = listRows('events').data.filter((event) => eventIds.has(String(event.id))).map(safeAdminEventWithSummary);
  if (query.clientId) events = events.filter((event) => same(event.clientId, query.clientId));
  if (query.accountManagerId) events = events.filter((event) => same(event.accountManagerUserId, query.accountManagerId));
  if (query.oneDriveStatus) events = events.filter((event) => code(event.oneDriveStatus) === code(query.oneDriveStatus));
  if (query.health) events = events.filter((event) => code(event.summary.health) === code(query.health));
  return page(events.sort((a, b) => String(b.startDate || '').localeCompare(String(a.startDate || ''))), query);
}

export function getAccountManagerAdminEventWorkspace(actor, eventId) {
  assertAdmin(actor, 'account_manager_admin.events.view_all');
  const event = assertAdminEvent(eventId);
  const safeEvent = safeAdminEvent(event);
  const related = eventRelatedRecords(safeEvent.id);
  const summary = buildEventOperationalSummary(safeEvent, related);
  const history = listAccountManagerAdminAssignments(actor, { pageSize: 100 }).items.filter((item) => same(item.eventId, event.id));
  const media = listAccountManagerAdminMedia(actor, { eventId: safeEvent.id, pageSize: 100 }).items;
  const studioRequests = related.studioRequests.map(safeStudioRequestDto);
  const photographerTasks = related.photographerTasks;
  const packages = related.packages.map((item) => ({ id: item.id, name: item.name, status: item.status, publishedAt: item.publishedAt, currentVersionId: item.currentVersionId }));
  const feedback = related.feedback;
  const proposals = related.proposals;
  // Unlike users() (department-scoped), activity on this event can be authored
  // by actors outside Account Management (a Studio admin, a photographer) —
  // resolving names needs the full roster, not just this department's.
  const usersById = new Map(listRows('users').data.map((user) => [String(user.id), user]));
  const allowedActivityResources = new Set([
    `events/${event.id}`,
    ...studioRequests.map((item) => `studio_requests/${item.id}`),
    ...packages.map((item) => `studio_pr_packages/${item.id}`),
    ...photographerTasks.map((item) => `photographer_tasks/${item.id}`),
    ...feedback.map((item) => `package_feedback/${item.id}`),
    ...proposals.map((item) => `proposals/${item.id}`),
    ...media.flatMap((item) => [`media/${item.id}`, item.mediaVersionId ? `media/published:${item.mediaVersionId}` : null]).filter(Boolean),
  ]);
  const activity = listRows('audit_log').data
    .filter((entry) => allowedActivityResources.has(String(entry.resource || '')))
    .sort((a, b) => String(b.occurredAt || b.created_at || '').localeCompare(String(a.occurredAt || a.created_at || '')))
    .map((entry) => safeAdminActivityEntry(entry, usersById))
    .slice(0, 50);
  return { event: { ...safeEvent, summary }, studioRequests, photographerTasks, media, packages, feedback, proposals, activity, assignmentHistory: history };
}

export function createAccountManagerAdminClient(actor, payload = {}) {
  assertAdmin(actor, 'account_manager_admin.clients.create');
  const name = text(payload.name, 180);
  if (!name) throw adminError('VALIDATION_FAILED', 'Client name is required.');
  const clientCode = text(payload.clientCode || payload.code || nextCode('CLIENT', 'clients', 'clientCode'), 50).toUpperCase();
  if (listRows('clients').data.some((client) => String(client.clientCode || client.code || '').toUpperCase() === clientCode)) throw adminError('CLIENT_CODE_EXISTS', 'A client with this code already exists.', 409);
  const timestamp = nowIso();
  const managerId = payload.accountManagerId || payload.accountManagerUserId || payload.defaultAccountManagerId || null;
  if (managerId) findAccountManager(managerId);
  const logoUrl = normalizeStoredImage(payload.logoUrl ?? payload.logo ?? payload.imageUrl, 'Client image', {
    createError: (message, status) => adminError('VALIDATION_FAILED', message, status),
  });
  const client = insertRows('clients', {
    clientCode,
    code: clientCode,
    name,
    companyName: text(payload.companyName || payload.company, 180),
    logoUrl,
    logo: logoUrl,
    industry: text(payload.industry, 120),
    taxId: text(payload.taxId || payload.taxID || payload.taxNumber, 80),
    documents: normalizeClientDocuments(payload.documents),
    primaryContactName: text(payload.primaryContactName || payload.primaryContact, 180),
    primaryContactEmail: validateEmail(payload.primaryContactEmail || payload.contactEmail, 'Primary contact email'),
    primaryContactPhone: text(payload.primaryContactPhone || payload.contactPhone, 60),
    secondaryContactName: text(payload.secondaryContactName, 180),
    secondaryContactEmail: validateEmail(payload.secondaryContactEmail, 'Secondary contact email'),
    secondaryContactPhone: text(payload.secondaryContactPhone, 60),
    website: text(payload.website, 300),
    country: text(payload.country, 100),
    city: text(payload.city, 100),
    address: text(payload.address, 500),
    notes: text(payload.notes, 4000),
    status: code(payload.status || 'active'),
    department: DEPARTMENT,
    accountManagerUserId: managerId,
    primaryAccountManagerId: managerId,
    defaultAccountManagerId: managerId,
    createdBy: actor.id,
    createdAt: timestamp,
    updatedAt: timestamp
  }).data[0];
  if (managerId) assignResource(actor, 'client', client.id, { accountManagerId: managerId, reason: payload.reason || 'Client created with default owner.' }, 'assign');
  audit(actor, 'account_manager_admin.client.create', `clients/${client.id}`, `Created client ${client.name}.`);
  return safeAdminClient(listRows('clients').data.find((item) => same(item.id, client.id)));
}

export function updateAccountManagerAdminClient(actor, clientId, payload = {}) {
  assertAdmin(actor, 'account_manager_admin.clients.update');
  const current = assertAdminClient(clientId);
  const patch = {};
  for (const [field, max] of [['name', 180], ['companyName', 180], ['industry', 120], ['taxId', 80], ['primaryContactName', 180], ['primaryContactPhone', 60], ['secondaryContactName', 180], ['secondaryContactPhone', 60], ['website', 300], ['country', 100], ['city', 100], ['address', 500], ['notes', 4000]]) {
    if (payload[field] !== undefined) patch[field] = text(payload[field], max);
  }
  if (payload.documents !== undefined) patch.documents = normalizeClientDocuments(payload.documents);
  if (payload.clientCode !== undefined) {
    const clientCode = text(payload.clientCode, 50).toUpperCase();
    if (listRows('clients').data.some((client) => !same(client.id, current.id) && String(client.clientCode || client.code || '').toUpperCase() === clientCode)) throw adminError('CLIENT_CODE_EXISTS', 'A client with this code already exists.', 409);
    patch.clientCode = clientCode;
    patch.code = clientCode;
  }
  if (payload.primaryContactEmail !== undefined) patch.primaryContactEmail = validateEmail(payload.primaryContactEmail, 'Primary contact email');
  if (payload.secondaryContactEmail !== undefined) patch.secondaryContactEmail = validateEmail(payload.secondaryContactEmail, 'Secondary contact email');
  if (payload.status !== undefined) patch.status = code(payload.status);
  if (payload.logoUrl !== undefined || payload.logo !== undefined || payload.imageUrl !== undefined) {
    const logoUrl = normalizeStoredImage(payload.logoUrl ?? payload.logo ?? payload.imageUrl, 'Client image', {
      createError: (message, status) => adminError('VALIDATION_FAILED', message, status),
    });
    patch.logoUrl = logoUrl;
    patch.logo = logoUrl;
  }
  if (payload.accountManagerId !== undefined || payload.accountManagerUserId !== undefined) {
    const managerId = payload.accountManagerId || payload.accountManagerUserId || null;
    if (managerId) findAccountManager(managerId);
    patch.accountManagerUserId = managerId;
    patch.primaryAccountManagerId = managerId;
    patch.defaultAccountManagerId = managerId;
  }
  if (!Object.keys(patch).length) throw adminError('VALIDATION_FAILED', 'No supported client changes were provided.');
  patch.updatedAt = nowIso();
  const updated = updateRows('clients', [{ column: 'id', value: current.id }], patch).data[0];
  audit(actor, 'account_manager_admin.client.update', `clients/${updated.id}`, `Updated client ${updated.name}.`);
  return safeAdminClient(updated);
}

export function archiveAccountManagerAdminClient(actor, clientId, payload = {}) {
  assertAdmin(actor, 'account_manager_admin.clients.archive');
  const current = assertAdminClient(clientId);
  const timestamp = nowIso();
  const updated = updateRows('clients', [{ column: 'id', value: current.id }], { status: 'archived', archivedAt: timestamp, updatedAt: timestamp }).data[0];
  for (const event of listRows('events').data.filter((item) => same(item.clientId, current.id) && code(item.status) !== 'archived')) {
    updateRows('events', [{ column: 'id', value: event.id }], { status: 'archived', archivedAt: timestamp, updatedAt: timestamp });
  }
  for (const assignment of listRows('account_manager_assignments').data.filter((item) => !item.removedAt && same(item.clientId, current.id))) {
    updateRows('account_manager_assignments', [{ column: 'id', value: assignment.id }], { removedAt: timestamp, removalReason: text(payload.reason, 1000) || 'Archived' });
  }
  audit(actor, 'account_manager_admin.client.archive', `clients/${updated.id}`, `Archived client ${updated.name}.`);
  return safeAdminClient(updated);
}

async function provisionAdminEventOneDrive(actor, event) {
  const folderName = sanitizeOneDriveName(`${event.eventName || event.name}_${event.startDate || event.eventDate || event.date || 'date'}_${event.city || event.venue || event.location || 'location'}`, { fallbackPrefix: 'Event' });
  updateRows('events', [{ column: 'id', value: event.id }], { oneDriveStatus: 'creating', oneDriveFolderProvisionStatus: 'creating', updatedAt: nowIso() });
  try {
    const workspace = await ensureOneDriveFolderPath(['Paradigm-Studio', 'Events', folderName]);
    for (const category of EVENT_FOLDER_CATEGORIES) {
      await ensureOneDriveFolderPath(['Paradigm-Studio', 'Events', folderName, category]);
    }
    const eventFolder = workspace.folders.at(-1);
    const patch = {
      oneDriveStatus: 'ready',
      oneDriveFolderProvisionStatus: 'ready',
      oneDriveFolderId: eventFolder?.id || '',
      oneDriveFolderUrl: eventFolder?.webUrl || '',
      oneDriveFolderPath: workspace.path,
      oneDriveFolderProvisionError: '',
      oneDriveFolderProvisionedAt: nowIso(),
      updatedAt: nowIso()
    };
    const updated = updateRows('events', [{ column: 'id', value: event.id }], patch).data[0];
    audit(actor, 'account_manager_admin.onedrive.folder_created', `events/${event.id}`, `Created OneDrive folders for ${event.name || event.eventName}.`, { path: workspace.path });
    return safeAdminEventWithSummary(updated);
  } catch (error) {
    const updated = updateRows('events', [{ column: 'id', value: event.id }], { oneDriveStatus: 'failed', oneDriveFolderProvisionStatus: 'failed', oneDriveFolderProvisionError: error.message, updatedAt: nowIso() }).data[0];
    audit(actor, 'account_manager_admin.onedrive.folder_failed', `events/${event.id}`, `OneDrive folder setup failed for ${event.name || event.eventName}.`, { error: error.message });
    return { ...safeAdminEventWithSummary(updated), oneDriveError: error.message };
  }
}

export async function createAccountManagerAdminEvent(actor, payload = {}) {
  assertAdmin(actor, 'account_manager_admin.events.create');
  const client = assertAdminClient(payload.clientId);
  const name = text(payload.name || payload.eventName, 180);
  if (!name) throw adminError('VALIDATION_FAILED', 'Event name is required.');
  const venue = text(payload.venue || payload.location, 300);
  if (!venue) throw adminError('VALIDATION_FAILED', 'Venue is required.');
  const startDate = validateDate(payload.startDate || payload.eventDate || payload.date, 'Start date', true);
  const endDate = validateDate(payload.endDate, 'End date');
  if (endDate && endDate < startDate) throw adminError('VALIDATION_FAILED', 'End date cannot be before start date.');
  const deliveryDeadline = validateDate(payload.deliveryDeadline, 'Delivery deadline') || null;
  if (deliveryDeadline && deliveryDeadline < startDate) throw adminError('VALIDATION_FAILED', 'Delivery deadline cannot be before the event start date.');
  const priority = PRIORITIES.has(code(payload.priority)) ? code(payload.priority) : 'normal';
  const eventCode = text(payload.eventCode || payload.code || nextCode('EVENT', 'events', 'eventCode'), 50).toUpperCase();
  if (listRows('events').data.some((event) => String(event.eventCode || event.code || '').toUpperCase() === eventCode)) throw adminError('EVENT_CODE_EXISTS', 'An event with this code already exists.', 409);
  const managerId = payload.accountManagerId || payload.accountManagerUserId || client.accountManagerUserId || client.primaryAccountManagerId || client.defaultAccountManagerId || null;
  if (managerId) findAccountManager(managerId);
  const timestamp = nowIso();
  const event = insertRows('events', {
    eventCode,
    code: eventCode,
    name,
    eventName: name,
    clientId: client.id,
    type: code(payload.type || payload.eventType || 'other'),
    venue,
    location: venue,
    city: text(payload.city, 100),
    startDate,
    eventDate: startDate,
    date: startDate,
    startTime: text(payload.startTime, 20),
    endDate,
    endTime: text(payload.endTime, 20),
    submissionDate: validateDate(payload.submissionDate, 'Submission date'),
    description: text(payload.description, 5000),
    expectedImageCount: Math.max(0, Number(payload.expectedImageCount || payload.expectedNumberOfImages || 0) || 0),
    status: code(payload.status || 'upcoming'),
    priority,
    deliveryDeadline,
    department: DEPARTMENT,
    accountManagerUserId: managerId,
    primaryAccountManagerId: managerId,
    accountManagerId: managerId,
    oneDriveStatus: 'not_created',
    oneDriveFolderProvisionStatus: 'not_created',
    notes: text(payload.notes, 4000),
    createdBy: actor.id,
    createdAt: timestamp,
    updatedAt: timestamp
  }).data[0];
  if (managerId) assignResource(actor, 'event', event.id, { accountManagerId: managerId, reason: payload.reason || 'Event created with owner.' }, 'assign');
  audit(actor, 'account_manager_admin.event.create', `events/${event.id}`, `Created event ${event.name}.`);
  const provisioned = await provisionAdminEventOneDrive(actor, event);
  return provisioned.oneDriveStatus === 'failed' ? { ...provisioned, warning: 'Event created, but OneDrive folders could not be created.' } : provisioned;
}

export function updateAccountManagerAdminEvent(actor, eventId, payload = {}) {
  assertAdmin(actor, 'account_manager_admin.events.update');
  const current = assertAdminEvent(eventId);
  const patch = {};
  if (payload.name !== undefined || payload.eventName !== undefined) {
    patch.name = text(payload.name ?? payload.eventName, 180);
    patch.eventName = patch.name;
  }
  if (payload.eventCode !== undefined) {
    const eventCode = text(payload.eventCode, 50).toUpperCase();
    if (listRows('events').data.some((event) => !same(event.id, current.id) && String(event.eventCode || event.code || '').toUpperCase() === eventCode)) throw adminError('EVENT_CODE_EXISTS', 'An event with this code already exists.', 409);
    patch.eventCode = eventCode;
    patch.code = eventCode;
  }
  if (payload.clientId !== undefined) patch.clientId = assertAdminClient(payload.clientId).id;
  if (payload.type !== undefined || payload.eventType !== undefined) patch.type = code(payload.type ?? payload.eventType);
  for (const [field, max] of [['venue', 300], ['city', 100], ['startTime', 20], ['endTime', 20], ['description', 5000], ['notes', 4000]]) {
    if (payload[field] !== undefined) patch[field] = text(payload[field], max);
  }
  if (payload.venue !== undefined) patch.location = patch.venue;
  if (payload.startDate !== undefined || payload.eventDate !== undefined || payload.date !== undefined) {
    patch.startDate = validateDate(payload.startDate ?? payload.eventDate ?? payload.date, 'Start date', true);
    patch.eventDate = patch.startDate;
    patch.date = patch.startDate;
  }
  if (payload.endDate !== undefined) patch.endDate = validateDate(payload.endDate, 'End date');
  if (payload.submissionDate !== undefined) patch.submissionDate = validateDate(payload.submissionDate, 'Submission date');
  if (patch.endDate && (patch.startDate || current.startDate || current.eventDate || current.date) && patch.endDate < (patch.startDate || current.startDate || current.eventDate || current.date)) throw adminError('VALIDATION_FAILED', 'End date cannot be before start date.');
  if (payload.expectedImageCount !== undefined || payload.expectedNumberOfImages !== undefined) patch.expectedImageCount = Math.max(0, Number(payload.expectedImageCount ?? payload.expectedNumberOfImages) || 0);
  if (payload.status !== undefined) patch.status = code(payload.status);
  if (payload.priority !== undefined) patch.priority = PRIORITIES.has(code(payload.priority)) ? code(payload.priority) : 'normal';
  if (payload.deliveryDeadline !== undefined) {
    patch.deliveryDeadline = validateDate(payload.deliveryDeadline, 'Delivery deadline') || null;
    const effectiveStartDate = patch.startDate || current.startDate || current.eventDate || current.date;
    if (patch.deliveryDeadline && effectiveStartDate && patch.deliveryDeadline < effectiveStartDate) throw adminError('VALIDATION_FAILED', 'Delivery deadline cannot be before the event start date.');
  }
  if (payload.accountManagerId !== undefined || payload.accountManagerUserId !== undefined) {
    const managerId = payload.accountManagerId || payload.accountManagerUserId || null;
    const currentOwnerId = current.accountManagerUserId ?? current.primaryAccountManagerId;
    if (managerId && !same(currentOwnerId, managerId)) {
      const reassigned = applyResourceAssignment(actor, 'event', current, managerId, text(payload.reason, 1000), currentOwnerId ? 'reassign' : 'assign');
      patch.accountManagerUserId = reassigned.accountManagerUserId;
      patch.primaryAccountManagerId = reassigned.primaryAccountManagerId;
      patch.accountManagerId = reassigned.accountManagerUserId;
    } else if (!managerId) {
      patch.accountManagerUserId = null;
      patch.primaryAccountManagerId = null;
      patch.accountManagerId = null;
    }
  }
  if (!Object.keys(patch).length) throw adminError('VALIDATION_FAILED', 'No supported event changes were provided.');
  patch.updatedAt = nowIso();
  const updated = updateRows('events', [{ column: 'id', value: current.id }], patch).data[0];
  audit(actor, 'account_manager_admin.event.update', `events/${updated.id}`, `Updated event ${updated.name || updated.eventName}.`);
  return safeAdminEventWithSummary(updated);
}

export function archiveAccountManagerAdminEvent(actor, eventId, payload = {}) {
  assertAdmin(actor, 'account_manager_admin.events.archive');
  const current = assertAdminEvent(eventId);
  const timestamp = nowIso();
  const updated = updateRows('events', [{ column: 'id', value: current.id }], { status: 'archived', archivedAt: timestamp, updatedAt: timestamp }).data[0];
  for (const assignment of listRows('account_manager_assignments').data.filter((item) => !item.removedAt && same(item.eventId, current.id))) {
    updateRows('account_manager_assignments', [{ column: 'id', value: assignment.id }], { removedAt: timestamp, removalReason: text(payload.reason, 1000) || 'Archived' });
  }
  audit(actor, 'account_manager_admin.event.archive', `events/${updated.id}`, `Archived event ${updated.name || updated.eventName}.`);
  return safeAdminEventWithSummary(updated);
}

export async function retryAccountManagerAdminEventOneDrive(actor, eventId) {
  assertAdmin(actor, 'account_manager_admin.events.update');
  return provisionAdminEventOneDrive(actor, assertAdminEvent(eventId));
}

export function listAccountManagerAdminMedia(actor, query = {}) {
  assertAdmin(actor, 'account_manager_admin.media.view_department');
  const { eventIds } = departmentScope();
  const month = String(query.month || '').trim();
  const monthRange = /^\d{4}-\d{2}$/.test(month)
    ? {
      dateFrom: `${month}-01`,
      dateTo: new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10),
    }
    : {};
  const payload = listAccountManagerMedia(actor, {
    ...query,
    ...monthRange,
    search: query.search || query.q,
    pageSize: query.pageSize || query.limit,
    mediaType: 'image',
    reviewStatus: ACCEPTED_PHOTOGRAPHER_MEDIA_REVIEW_STATUSES,
    source: 'photographer_original',
  }, {
    publishedOnly: false,
    allowedEventIds: eventIds
  });
  return {
    ...payload,
    items: payload.items.map((item) => {
      const {
        allowPreview: _allowPreview,
        allowDownload: _allowDownload,
        downloadUrl: _downloadUrl,
        previewUrl: _previewUrl,
        ...metadata
      } = item;
      const id = String(item.id);
      return {
        ...metadata,
        thumbnailUrl: `/api/account-manager-admin/media/${encodeURIComponent(id)}/thumbnail?size=medium`,
        previewUrl: `/api/account-manager-admin/media/${encodeURIComponent(id)}/preview`
      };
    })
  };
}

function assertAcceptedPhotographerMediaForAdmin(actor, mediaId) {
  assertAdmin(actor, 'account_manager_admin.media.view_department');
  const rawMatch = /^raw:(.+)$/.exec(String(mediaId));
  if (!rawMatch) throw adminError('MEDIA_NOT_FOUND', 'Media item not found.', 404);
  const file = listRows('media_files', { filters: [{ column: 'id', value: rawMatch[1] }], single: true }).data;
  const { eventIds } = departmentScope();
  const reviewStatus = String(file?.review_status || '').toUpperCase();
  if (
    !file
    || !eventIds.has(String(file.event_id))
    || file.upload_status !== 'completed'
    || !String(file.mime_type || '').toLowerCase().startsWith('image/')
    || !ACCEPTED_PHOTOGRAPHER_MEDIA_REVIEW_STATUSES.split(',').includes(reviewStatus)
  ) {
    throw adminError('MEDIA_NOT_FOUND', 'Media item not found.', 404);
  }
  return file;
}

export async function getAccountManagerAdminMediaThumbnail(actor, mediaId, size) {
  assertAcceptedPhotographerMediaForAdmin(actor, mediaId);
  return getAccountManagerMediaThumbnail(actor, mediaId, size);
}

export async function getAccountManagerAdminMediaAccess(actor, mediaId, action) {
  assertAcceptedPhotographerMediaForAdmin(actor, mediaId);
  return getAccountManagerMediaAccess(actor, mediaId, action);
}

// Mirrors Studio Admin's OneDrive "copy public link" action, scoped to the
// admin's own department (assertAcceptedPhotographerMediaForAdmin already
// enforces that) rather than exposing the raw drive/item id to the browser
// the way Studio's generic /api/onedrive/items/:driveId/:itemId route does.
export async function createAccountManagerAdminMediaShareLink(actor, mediaId) {
  const file = assertAcceptedPhotographerMediaForAdmin(actor, mediaId);
  if (!file.drive_id || !file.drive_item_id) {
    throw adminError('MEDIA_STORAGE_UNAVAILABLE', 'Media storage is not available yet.', 409);
  }
  const shareUrl = await createAnonymousViewLink(file.drive_id, file.drive_item_id);
  if (!shareUrl) throw adminError('ONEDRIVE_SHARE_LINK_NOT_FOUND', 'Unable to create a public share link.', 404);
  return { shareUrl };
}

// Natural-language search over the same raw OneDrive-ingested media library
// Studio searches (public.media / public.media_embeddings), scoped to events
// this admin's department administers. This is deliberately a different pool
// than listAccountManagerAdminMedia (which only shows accepted photographer
// photos after Account Manager review) — the department's full embedded photo
// library, not just approved photographer originals.
export async function searchAccountManagerAdminMediaSemantically(actor, input = {}) {
  assertAdmin(actor, 'account_manager_admin.media.view_department');
  const trimmedQuery = String(input.query ?? input.q ?? '').replace(/\s+/g, ' ').trim();
  if (!trimmedQuery) throw adminError('SEMANTIC_QUERY_REQUIRED', 'A semantic search query is required.', 400);
  if (trimmedQuery.length > 2_000) throw adminError('SEMANTIC_QUERY_TOO_LONG', 'Semantic search query is too long.', 400);

  const { eventIds } = departmentScope();
  const resultLimit = clampLimit(input.limit);
  const embedded = await embedText(trimmedQuery);
  const rows = eventIds.size ? await searchMediaByEmbeddingForEventScope({
    eventIds: Array.from(eventIds),
    embedding: embedded.embedding,
    embeddingSpace: embedded.embeddingSpace,
    limit: Math.min(100, resultLimit * Math.max(1, env.mediaSearch.candidateMultiplier)),
    location: cleanOptional(input.location),
    dateFrom: cleanDate(input.dateFrom),
    dateTo: cleanDate(input.dateTo),
    fileType: cleanOptional(input.fileType, 20),
    category: cleanOptional(input.category),
    mediaPhase: cleanOptional(input.mediaPhase),
    mediaGroup: cleanOptional(input.mediaGroup),
    mediaType: cleanOptional(input.mediaType),
    approvalStatus: cleanOptional(input.approvalStatus),
    designVersion: cleanOptional(input.designVersion),
    year: cleanIntegerFilter(input.year, { min: 1970, max: 2200, label: 'Year' }),
    month: cleanIntegerFilter(input.month, { min: 1, max: 12, label: 'Month' }),
  }) : [];

  const items = hybridRank(
    rows.map((row) => toResult(row, actor)),
    trimmedQuery,
    { vector: env.mediaSearch.vectorWeight, metadata: env.mediaSearch.metadataWeight },
  ).slice(0, resultLimit);

  console.log(JSON.stringify({
    event: 'account_manager_admin_semantic_media_search_completed',
    actorId: actor?.profileId || actor?.id,
    resultCount: items.length,
    scopedEventCount: eventIds.size,
    embeddingSpace: embedded.embeddingSpace,
  }));

  return {
    query: trimmedQuery,
    modelName: embedded.modelName,
    modelVersion: embedded.modelVersion,
    embeddingSpace: embedded.embeddingSpace,
    searchMode: 'hybrid_semantic_metadata_text_department_scoped',
    items,
    total: items.length,
  };
}

export function listAccountManagerAdminStudioRequests(actor, query = {}) {
  assertAdmin(actor, 'account_manager_admin.studio_requests.view_all');
  const { userIds, eventIds } = departmentScope();
  return scopePaged(listAccountManagerStudioRequests(actor, { ...query, pageSize: Math.max(100, Number(query.pageSize || 0)) }), (item) => userIds.has(String(item.createdBy ?? item.accountManagerId)) || eventIds.has(String(item.eventId)));
}

export function getAccountManagerAdminStudioRequest(actor, requestId) {
  assertAdmin(actor, 'account_manager_admin.studio_requests.view_all');
  const allowed = listAccountManagerAdminStudioRequests(actor, { pageSize: 100 }).items.some((item) => same(item.id, requestId));
  if (!allowed) throw adminError('STUDIO_REQUEST_NOT_FOUND', 'Studio request not found.', 404);
  return getAccountManagerStudioRequest(actor, requestId);
}

export function listAccountManagerAdminPackages(actor, query = {}) {
  assertAdmin(actor, 'account_manager_admin.packages.view_all');
  const { userIds, eventIds } = departmentScope();
  return page(listAccountManagerPackages(actor).filter((item) => userIds.has(String(item.accountManagerId ?? item.recipientUserId)) || eventIds.has(String(item.eventId))), query);
}

export function getAccountManagerAdminPackage(actor, packageId) {
  assertAdmin(actor, 'account_manager_admin.packages.view_all');
  const allowed = listAccountManagerAdminPackages(actor, { pageSize: 100 }).items.some((item) => same(item.id, packageId));
  if (!allowed) throw adminError('PACKAGE_NOT_FOUND', 'Published package not found.', 404);
  return getAccountManagerPackage(actor, packageId);
}

export function remindAccountManagerPackageReviewer(actor, packageId) {
  assertAdmin(actor, 'account_manager_admin.packages.monitor');
  const packageRecord = listRows('studio_pr_packages').data.find((item) => same(item.id, packageId));
  if (!packageRecord || !listAccountManagerAdminPackages(actor, { pageSize: 100 }).items.some((item) => same(item.id, packageId))) throw adminError('PACKAGE_NOT_FOUND', 'Published package not found.', 404);
  const recipientId = packageRecord.accountManagerId ?? packageRecord.recipientUserId;
  notify(recipientId, 'packageReviewReminder', 'package', packageRecord.id, 'HIGH', { packageName: packageRecord.name });
  audit(actor, 'account_manager_admin.package.remind_reviewer', `studio_pr_packages/${packageRecord.id}`, `Sent a package review reminder for ${packageRecord.name || packageRecord.id}.`);
  return { reminded: true, recipientUserId: recipientId };
}

export function reassignAccountManagerPackageReviewer(actor, packageId, payload = {}) {
  assertAdmin(actor, 'account_manager_admin.packages.reassign_review');
  const member = findAccountManager(payload.accountManagerId);
  const reason = text(payload.reason, 1000);
  if (!reason) throw adminError('REASSIGN_REASON_REQUIRED', 'A reassignment reason is required.');
  getAccountManagerAdminPackage(actor, packageId);
  const current = listRows('studio_pr_packages').data.find((item) => same(item.id, packageId));
  const updated = updateRows('studio_pr_packages', [{ column: 'id', value: current.id }], { accountManagerId: member.id, recipientUserId: member.id, reviewerReassignedAt: nowIso(), reviewerReassignedBy: actor.id, reviewerReassignmentReason: reason }).data[0];
  notify(member.id, 'packageReviewAssigned', 'package', updated.id, 'HIGH', { packageName: updated.name });
  audit(actor, 'account_manager_admin.package.reassign_reviewer', `studio_pr_packages/${updated.id}`, `Reassigned package review to ${member.name}.`, { previousReviewerId: current.accountManagerId, nextReviewerId: member.id, reason });
  return getAccountManagerAdminPackage(actor, packageId);
}

export function listAccountManagerAdminPhotoUpdates(actor, query = {}) {
  assertAdmin(actor, 'account_manager_admin.photo_updates.view_all');
  const { userIds, eventIds } = departmentScope();
  return scopePaged(listAccountManagerPhotoUpdates(actor, { ...query, pageSize: Math.max(100, Number(query.pageSize || 0)) }), (item) => userIds.has(String(item.createdBy ?? item.requestedByUserId)) || eventIds.has(String(item.eventId)));
}

export function getAccountManagerAdminPhotoUpdate(actor, requestId) {
  assertAdmin(actor, 'account_manager_admin.photo_updates.view_all');
  if (!listAccountManagerAdminPhotoUpdates(actor, { pageSize: 100 }).items.some((item) => same(item.id, requestId))) throw adminError('PHOTO_UPDATE_NOT_FOUND', 'Photo update request not found.', 404);
  return getAccountManagerPhotoUpdate(actor, requestId);
}

export function listAccountManagerAdminPhotographerTasks(actor, query = {}) {
  assertAdmin(actor, 'account_manager_admin.photographer_tasks.view_all');
  const { userIds, eventIds } = departmentScope();
  return scopePaged(listAccountManagerPhotographerTasks(actor, { ...query, pageSize: Math.max(100, Number(query.pageSize || 0)) }), (item) => userIds.has(String(item.assignedBy ?? item.accountManagerId)) || eventIds.has(String(item.eventId)));
}

// Authorization-only check, deliberately kept separate from
// getAccountManagerAdminPhotographerTask: several routes (thumbnail/preview
// image serving, media list/summary, organize, organization-status polling)
// only need to know the admin may access this task, not its AI-enriched
// media[] array. Loading that array on every image request or 3s poll was
// the cause of very slow gallery navigation.
export function assertAccountManagerAdminPhotographerTaskAccess(actor, taskId) {
  assertAdmin(actor, 'account_manager_admin.photographer_tasks.view_all');
  if (!listAccountManagerAdminPhotographerTasks(actor, { pageSize: 100 }).items.some((item) => same(item.id, taskId))) throw adminError('PHOTOGRAPHER_TASK_NOT_FOUND', 'Photographer task not found.', 404);
}

export async function getAccountManagerAdminPhotographerTask(actor, taskId) {
  assertAccountManagerAdminPhotographerTaskAccess(actor, taskId);
  return getAccountManagerPhotographerTaskWithAi(actor, taskId);
}

export async function createAccountManagerAdminPhotographerTask(actor, payload = {}) {
  assertAdmin(actor, 'account_manager_admin.photographer_tasks.create');
  let assignee = actor;
  if (payload.accountManagerId && String(payload.accountManagerId) !== String(actor.id)) {
    assignee = listRows('users', { filters: [{ column: 'id', value: payload.accountManagerId }], single: true }).data;
    if (!assignee || assignee.disabled || !['account_manager', 'account_manager_admin'].includes(assignee.role) || assignee.department !== DEPARTMENT) {
      throw adminError('ACCOUNT_MANAGER_NOT_FOUND', 'An active Account Manager in this department is required.', 400);
    }
  }
  const created = await createAccountManagerPhotographerTask(actor, payload);
  let task = created;
  if (String(assignee.id) !== String(actor.id)) {
    task = updateRows('photographer_tasks', [{ column: 'id', value: created.id }], {
      assignedBy: assignee.id,
      accountManagerId: assignee.id,
      updatedAt: nowIso()
    }).data[0];
    createNotification({
      userId: assignee.id,
      type: 'PHOTOGRAPHER_TASK_ASSIGNED',
      title: 'Photographer task assigned',
      message: `${task.taskNumber} · ${task.eventName || task.title}`,
      resourceType: 'photographer_task',
      resourceId: task.id
    });
  }
  audit(actor, 'account_manager_admin.photographer_task.create', `photographer_tasks/${task.id}`, `Created photographer task ${task.taskNumber}.`);
  return getAccountManagerAdminPhotographerTask(actor, task.id);
}

export function listAccountManagerAdminUploads(actor, query = {}) {
  assertAdmin(actor, 'account_manager_admin.uploads.manage');
  const { eventIds } = departmentScope();
  const items = listRows('photographer_upload_requests').data.filter((item) => eventIds.has(String(item.eventId))).map((item) => ({ id: item.id, batchName: item.batchName || item.name || `Upload ${item.id}`, clientId: item.clientId || null, eventId: item.eventId, accountManagerId: item.createdByUserId || item.accountManagerId || null, photographerId: item.photographerId || null, status: code(item.status), totalFiles: Number(item.totalFiles || 0), completedFiles: Number(item.completedFiles || 0), failedFiles: Number(item.failedFiles || 0), duplicateFiles: Number(item.duplicateFiles || 0), progress: Number(item.progress || 0), oneDriveStatus: item.syncStatus || item.oneDriveStatus || 'unknown', startedAt: item.startedAt || item.created_at, lastActivityAt: item.updated_at || item.created_at }));
  return page(items, query);
}

export function retryAccountManagerAdminUpload(actor, batchId) {
  assertAdmin(actor, 'account_manager_admin.uploads.manage');
  const result = retryPhotographerUploadRequest(batchId, actor);
  audit(actor, 'account_manager_admin.upload.retry', `photographer_upload_requests/${batchId}`, `Retried upload request ${batchId}.`);
  return result;
}

export function listAccountManagerAdminProposals(actor, query = {}) {
  assertAdmin(actor, 'account_manager_admin.proposals.view_all');
  const { userIds, eventIds } = departmentScope();
  return scopePaged(listAccountManagerProposals(actor, { ...query, pageSize: Math.max(100, Number(query.pageSize || 0)) }), (item) => userIds.has(String(item.ownerId ?? item.createdBy)) || eventIds.has(String(item.eventId)));
}

export function getAccountManagerAdminProposal(actor, proposalId) {
  assertAdmin(actor, 'account_manager_admin.proposals.view_all');
  if (!listAccountManagerAdminProposals(actor, { pageSize: 100 }).items.some((item) => same(item.id, proposalId))) throw adminError('PROPOSAL_NOT_FOUND', 'Proposal not found.', 404);
  return getAccountManagerProposal(actor, proposalId);
}

export function reassignAccountManagerAdminProposal(actor, proposalId, payload = {}) {
  assertAdmin(actor, 'account_manager_admin.proposals.reassign');
  const member = findAccountManager(payload.accountManagerId);
  const reason = text(payload.reason, 1000);
  if (!reason) throw adminError('REASSIGN_REASON_REQUIRED', 'A reassignment reason is required.');
  getAccountManagerAdminProposal(actor, proposalId);
  const current = listRows('proposals').data.find((item) => same(item.id, proposalId));
  const updated = updateRows('proposals', [{ column: 'id', value: current.id }], { ownerId: member.id, ownerUserId: member.id, updatedAt: nowIso() }).data[0];
  notify(member.id, 'proposalAssigned', 'proposal', updated.id, 'NORMAL', { proposalName: updated.name });
  audit(actor, 'account_manager_admin.proposal.reassign', `proposals/${updated.id}`, `Reassigned proposal to ${member.name}.`, { previousOwnerId: current.ownerId, nextOwnerId: member.id, reason });
  return getAccountManagerAdminProposal(actor, proposalId);
}

export function escalateAccountManagerAdminStudioRequest(actor, requestId, payload = {}) {
  assertAdmin(actor, 'account_manager_admin.studio_requests.escalate');
  const request = listRows('studio_requests').data.find((item) => same(item.id, requestId));
  if (!request) throw adminError('STUDIO_REQUEST_NOT_FOUND', 'Studio request not found.', 404);
  const reason = text(payload.reason, 1000);
  if (!reason) throw adminError('ESCALATION_REASON_REQUIRED', 'An escalation reason is required.');
  const updated = updateRows('studio_requests', [{ column: 'id', value: request.id }], { escalatedAt: nowIso(), escalatedBy: actor.id, escalationReason: reason, priority: payload.priority || request.priority || 'urgent' }).data[0];
  audit(actor, 'account_manager_admin.studio_request.escalate', `studio_requests/${request.id}`, `Escalated Studio request ${request.requestNumber || request.id}.`, { reason });
  return updated;
}

export function listAccountManagerAdminAnnouncements(actor, query = {}) {
  assertAdmin(actor, 'account_manager_admin.announcements.create');
  return page(listRows('account_manager_announcements').data.map((item) => ({ ...item, readership: listRows('account_manager_announcement_recipients').data.filter((entry) => same(entry.announcementId, item.id)).length })), query);
}

export function createAccountManagerAdminAnnouncement(actor, payload = {}) {
  assertAdmin(actor, 'account_manager_admin.announcements.create');
  const title = text(payload.title, 180);
  const content = text(payload.content, 8000);
  if (!title || !content) throw adminError('VALIDATION_FAILED', 'Announcement title and content are required.');
  if (payload.audienceType === 'all_employees') throw adminError('COMPANY_AUDIENCE_NOT_PERMITTED', 'Company-wide announcements require a separate permission.', 403);
  const status = ['draft', 'scheduled', 'published'].includes(code(payload.status)) ? code(payload.status) : 'draft';
  const announcement = insertRows('account_manager_announcements', { title, content, priority: ['normal', 'important', 'urgent'].includes(code(payload.priority)) ? code(payload.priority) : 'normal', audienceType: payload.audienceType || 'all_account_managers', audienceUserIds: list(payload.audienceUserIds), status, isPinned: Boolean(payload.isPinned), requiresAcknowledgement: Boolean(payload.requiresAcknowledgement), publishAt: payload.publishAt || null, expiresAt: payload.expiresAt || null, createdBy: actor.id, createdAt: nowIso(), updatedAt: nowIso() }).data[0];
  if (status === 'published') publishAccountManagerAdminAnnouncement(actor, announcement.id);
  audit(actor, 'account_manager_admin.announcement.create', `account_manager_announcements/${announcement.id}`, `Created announcement ${title}.`);
  return announcement;
}

export function updateAccountManagerAdminAnnouncement(actor, announcementId, payload = {}) {
  assertAdmin(actor, 'account_manager_admin.announcements.create');
  const current = listRows('account_manager_announcements').data.find((item) => same(item.id, announcementId));
  if (!current) throw adminError('ANNOUNCEMENT_NOT_FOUND', 'Announcement not found.', 404);
  const allowed = ['title', 'content', 'priority', 'audienceType', 'audienceUserIds', 'isPinned', 'requiresAcknowledgement', 'publishAt', 'expiresAt', 'status'];
  const patch = Object.fromEntries(allowed.filter((key) => payload[key] !== undefined).map((key) => [key, payload[key]]));
  if (patch.title !== undefined) patch.title = text(patch.title, 180);
  if (patch.content !== undefined) patch.content = text(patch.content, 8000);
  patch.updatedAt = nowIso();
  return updateRows('account_manager_announcements', [{ column: 'id', value: current.id }], patch).data[0];
}

export function publishAccountManagerAdminAnnouncement(actor, announcementId) {
  assertAdmin(actor, 'account_manager_admin.announcements.create');
  const current = listRows('account_manager_announcements').data.find((item) => same(item.id, announcementId));
  if (!current) throw adminError('ANNOUNCEMENT_NOT_FOUND', 'Announcement not found.', 404);
  const recipients = current.audienceType === 'selected' ? accountManagers().filter((user) => list(current.audienceUserIds).some((id) => same(id, user.id))) : accountManagers();
  for (const recipient of recipients) {
    if (!listRows('account_manager_announcement_recipients').data.some((item) => same(item.announcementId, current.id) && same(item.userId, recipient.id))) insertRows('account_manager_announcement_recipients', { announcementId: current.id, userId: recipient.id, createdAt: nowIso() });
    notify(recipient.id, 'announcementPublished', 'announcement', current.id, current.priority === 'urgent' ? 'URGENT' : 'NORMAL', { title: current.title });
  }
  const updated = updateRows('account_manager_announcements', [{ column: 'id', value: current.id }], { status: 'published', publishedAt: nowIso(), publishedBy: actor.id, updatedAt: nowIso() }).data[0];
  audit(actor, 'account_manager_admin.announcement.publish', `account_manager_announcements/${current.id}`, `Published announcement ${current.title}.`, { recipientCount: recipients.length });
  return updated;
}

export function archiveAccountManagerAdminAnnouncement(actor, announcementId) {
  assertAdmin(actor, 'account_manager_admin.announcements.create');
  const updated = updateRows('account_manager_announcements', [{ column: 'id', value: announcementId }], { status: 'archived', archivedAt: nowIso(), archivedBy: actor.id }).data[0];
  if (!updated) throw adminError('ANNOUNCEMENT_NOT_FOUND', 'Announcement not found.', 404);
  audit(actor, 'account_manager_admin.announcement.archive', `account_manager_announcements/${announcementId}`, `Archived announcement ${updated.title}.`);
  return updated;
}

export function getAccountManagerAdminActivity(actor, query = {}) {
  assertAdmin(actor, 'account_manager_admin.activity.view');
  const userById = new Map(users().map((user) => [String(user.id), user.name]));
  const { clientIds, eventIds } = departmentScope();
  const resourceInScope = (entry) => {
    const [type, id] = String(entry.resource || '').split('/');
    if (!id) return false;
    if (type === 'clients') return clientIds.has(String(id));
    if (type === 'events') return eventIds.has(String(id));
    const tableByType = { tasks: 'tasks', studio_requests: 'studio_requests', studio_pr_packages: 'studio_pr_packages', photo_update_requests: 'photo_update_requests', package_feedback: 'package_feedback', photographer_tasks: 'photographer_tasks', photographer_upload_requests: 'photographer_upload_requests', proposals: 'proposals' };
    const table = tableByType[type];
    if (!table) return false;
    const row = listRows(table).data.find((item) => same(item.id, id));
    return Boolean(row && (eventIds.has(String(row.eventId ?? row.event_id)) || clientIds.has(String(row.clientId ?? row.client_id))));
  };
  const items = listRows('audit_log').data.filter((entry) => userById.has(String(entry.actorUserId)) || resourceInScope(entry)).map((entry) => ({ id: entry.id, actorUserId: entry.actorUserId, actorName: userById.get(String(entry.actorUserId)) || 'System', action: entry.action, resource: entry.resource, status: entry.status, detail: entry.detail, createdAt: entry.createdAt || entry.created_at }));
  return page(items.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))), query);
}

export function listAccountManagerAdminNotifications(actor, query = {}) {
  assertAdmin(actor, 'account_manager_admin.notifications.view');
  const items = listRows('notifications').data.filter((item) => same(item.userId, actor.id) && !item.dismissedAt).map((item) => ({ id: item.id, type: item.type, translationKey: item.translationKey, translationParamsJson: item.translationParamsJson || {}, resourceType: item.resourceType, resourceId: item.resourceId, priority: item.priority || 'NORMAL', readAt: item.readAt || null, createdAt: item.createdAt || item.created_at }));
  return page(items.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))), query);
}

export function getAccountManagerAdminReports(actor, query = {}) {
  assertAdmin(actor, 'account_manager_admin.reports.view');
  const tasks = departmentTasks();
  const { userIds, clientIds, eventIds } = departmentScope();
  const events = listRows('events').data.filter((item) => eventIds.has(String(item.id)));
  const clients = listRows('clients').data.filter((item) => clientIds.has(String(item.id)));
  const packages = listRows('studio_pr_packages').data.filter((item) => eventIds.has(String(item.eventId)) || userIds.has(String(item.accountManagerId ?? item.recipientUserId)));
  const requests = listRows('studio_requests').data.filter((item) => eventIds.has(String(item.eventId)) || userIds.has(String(item.createdBy ?? item.accountManagerId)));
  const uploads = listRows('photographer_upload_requests').data.filter((item) => eventIds.has(String(item.eventId ?? item.event_id)));
  const photoUpdates = listRows('photo_update_requests').data.filter((item) => eventIds.has(String(item.eventId)) || userIds.has(String(item.createdBy ?? item.requestedByUserId)));
  const proposals = listRows('proposals').data.filter((item) => eventIds.has(String(item.eventId)) || userIds.has(String(item.ownerId ?? item.createdBy)));
  const feedback = listRows('package_feedback').data.filter((item) => eventIds.has(String(item.eventId)) || userIds.has(String(item.authorId ?? item.accountManagerId)));
  return {
    generatedAt: nowIso(),
    filters: query,
    summary: {
      accountManagers: accountManagers().length,
      activeClients: clients.filter((item) => code(item.status || 'active') === 'active').length,
      activeEvents: events.filter((item) => !['completed', 'cancelled', 'archived'].includes(code(item.status))).length,
      completedEvents: events.filter((item) => COMPLETED_TASK_STATUSES.has(code(item.status)) || code(item.status) === 'completed').length,
      activeTasks: tasks.filter((item) => ACTIVE_TASK_STATUSES.has(code(item.status))).length,
      overdueTasks: tasks.filter((item) => isOverdue(item)).length,
      completedTasks: tasks.filter((item) => COMPLETED_TASK_STATUSES.has(code(item.status))).length,
      packagesWaitingReview: packages.filter((item) => ['published', 'published_to_account_manager', 'waiting_for_review'].includes(code(item.status))).length,
      openStudioRequests: requests.filter((item) => !['completed', 'cancelled', 'archived'].includes(code(item.status))).length,
      failedUploads: uploads.filter((item) => code(item.status).includes('fail') || Number(item.failedFiles || 0) > 0).length,
      openPhotoUpdates: photoUpdates.filter((item) => !['approved', 'cancelled', 'archived'].includes(code(item.status))).length,
      proposalsInProgress: proposals.filter((item) => !['approved', 'rejected', 'archived'].includes(code(item.status))).length,
      unresolvedFeedback: feedback.filter((item) => !['resolved', 'cancelled'].includes(code(item.status))).length,
    },
    teamWorkload: accountManagers().map((member) => ({ name: member.name, ...calculateAccountManagerWorkload(member.id) })),
  };
}

export async function regenerateAccountManagerAdminPhotographerTaskLink(actor, taskId) {
  assertAdmin(actor, 'account_manager_admin.photographer_tasks.manage');
  getAccountManagerAdminPhotographerTask(actor, taskId);
  return regenerateAccountManagerPhotographerTaskLink(actor, taskId);
}

export function revokeAccountManagerAdminPhotographerTaskLink(actor, taskId) {
  assertAdmin(actor, 'account_manager_admin.photographer_tasks.manage');
  getAccountManagerAdminPhotographerTask(actor, taskId);
  return disableAccountManagerPhotographerTaskLink(actor, taskId);
}

export function reassignAccountManagerAdminPhotographerTask(actor, taskId, payload = {}) {
  assertAdmin(actor, 'account_manager_admin.photographer_tasks.manage');
  const current = getAccountManagerAdminPhotographerTask(actor, taskId);
  const assignee = listRows('users', { filters: [{ column: 'id', value: payload.accountManagerId }], single: true }).data;
  if (!assignee || assignee.disabled || !['account_manager', 'account_manager_admin'].includes(assignee.role) || assignee.department !== DEPARTMENT) {
    throw adminError('ACCOUNT_MANAGER_NOT_FOUND', 'An active Account Manager in this department is required.', 400);
  }
  const updated = updateRows('photographer_tasks', [{ column: 'id', value: current.id }], {
    assignedBy: assignee.id,
    accountManagerId: assignee.id,
    updatedAt: nowIso()
  }).data[0];
  audit(actor, 'account_manager_admin.photographer_task.reassign', `photographer_tasks/${taskId}`, `Reassigned ${current.taskNumber} to ${assignee.name}.`);
  createNotification({
    userId: assignee.id,
    type: 'PHOTOGRAPHER_TASK_REASSIGNED',
    title: 'Photographer task reassigned',
    message: `${current.taskNumber} · ${current.eventName || current.title}`,
    resourceType: 'photographer_task',
    resourceId: current.id
  });
  return getAccountManagerAdminPhotographerTask(actor, updated.id);
}

export function retryAccountManagerAdminPhotographerTask(actor, taskId) {
  assertAdmin(actor, 'account_manager_admin.photographer_tasks.manage');
  const current = getAccountManagerAdminPhotographerTask(actor, taskId);
  const requestId = current.currentLink?.id || current.uploadRequests?.at(-1)?.id;
  if (!requestId) throw adminError('UPLOAD_REQUEST_NOT_FOUND', 'This task has no upload request to retry.', 409);
  return retryPhotographerUploadRequest(requestId, actor);
}

function managerName(userId) {
  return users().find((user) => same(user.id, userId))?.name || null;
}

function safeAdminClient(client, events = listRows('events').data) {
  return client && {
    id: client.id,
    clientCode: client.clientCode || client.code || String(client.id),
    name: client.name,
    logoUrl: client.logoUrl || client.logo || '',
    logo: client.logoUrl || client.logo || '',
    companyName: client.companyName || client.company || client.name || '',
    industry: client.industry || '',
    taxId: client.taxId || '',
    documents: list(client.documents),
    primaryContactName: client.primaryContactName || client.primaryContact || '',
    primaryContactEmail: client.primaryContactEmail || client.contactEmail || '',
    primaryContactPhone: client.primaryContactPhone || client.contactPhone || '',
    secondaryContactName: client.secondaryContactName || '',
    secondaryContactEmail: client.secondaryContactEmail || '',
    secondaryContactPhone: client.secondaryContactPhone || '',
    website: client.website || '',
    country: client.country || '',
    city: client.city || '',
    address: client.address || '',
    notes: client.notes || '',
    status: code(client.status || 'active'),
    accountManagerUserId: client.accountManagerUserId || client.primaryAccountManagerId || client.defaultAccountManagerId || null,
    accountManagerName: managerName(client.accountManagerUserId || client.primaryAccountManagerId || client.defaultAccountManagerId),
    activeEvents: events.filter((event) => same(event.clientId, client.id) && !['completed', 'cancelled', 'archived'].includes(code(event.status))).length,
    createdBy: client.createdBy || null,
    createdAt: client.createdAt || client.created_at || null,
    updatedAt: client.updatedAt || client.updated_at || null,
    archivedAt: client.archivedAt || null,
  };
}

function clientName(clientId) {
  return listRows('clients').data.find((client) => same(client.id, clientId))?.name || null;
}

function safeAdminEvent(event) {
  return event && {
    id: event.id,
    eventCode: event.eventCode || event.code || String(event.id),
    name: event.eventName || event.name,
    clientId: event.clientId,
    clientName: clientName(event.clientId),
    type: event.type || event.eventType || '',
    venue: event.venue || event.location || '',
    location: event.location || event.venue || '',
    city: event.city || '',
    startDate: event.startDate || event.eventDate || event.date || null,
    startTime: event.startTime || '',
    endDate: event.endDate || null,
    endTime: event.endTime || '',
    submissionDate: event.submissionDate || '',
    description: event.description || '',
    expectedImageCount: Number(event.expectedImageCount || event.expectedNumberOfImages || 0),
    status: code(event.status || 'draft'),
    priority: PRIORITIES.has(code(event.priority)) ? code(event.priority) : 'normal',
    deliveryDeadline: event.deliveryDeadline || null,
    accountManagerUserId: event.accountManagerUserId || event.primaryAccountManagerId || event.accountManagerId || null,
    accountManagerName: managerName(event.accountManagerUserId || event.primaryAccountManagerId || event.accountManagerId),
    oneDriveFolderId: event.oneDriveFolderId || event.oneDriveItemId || '',
    oneDriveFolderUrl: event.oneDriveFolderUrl || event.oneDriveWebUrl || '',
    oneDriveStatus: code(event.oneDriveStatus || event.oneDriveFolderProvisionStatus || 'not_created'),
    oneDriveFolderPath: event.oneDriveFolderPath || '',
    oneDriveFolderProvisionedAt: event.oneDriveFolderProvisionedAt || null,
    oneDriveError: event.oneDriveFolderProvisionError || event.oneDriveError || '',
    notes: event.notes || '',
    createdBy: event.createdBy || null,
    createdAt: event.createdAt || event.created_at || null,
    updatedAt: event.updatedAt || event.updated_at || null,
    archivedAt: event.archivedAt || null,
  };
}

// Everything else needed to compute an event's health/progress/storage
// summary, gathered in one pass so listAccountManagerAdminEvents doesn't
// re-scan every collection per event field.
function eventRelatedRecords(eventId) {
  const studioRequests = listRows('studio_requests').data.filter((item) => same(item.eventId, eventId));
  const photographerTasks = listRows('photographer_tasks').data.filter((item) => same(item.eventId, eventId));
  const packages = listRows('studio_pr_packages').data.filter((item) => same(item.eventId, eventId));
  const packageIds = new Set(packages.map((item) => String(item.id)));
  const feedback = listRows('package_feedback').data.filter((item) => packageIds.has(String(item.publishedPackageId)));
  const proposals = listRows('proposals').data.filter((item) => same(item.eventId, eventId));
  const mediaFiles = listRows('media_files').data.filter((item) => same(item.event_id ?? item.eventId, eventId));
  const tasks = departmentTasks().filter((item) => same(item.eventId, eventId));
  return { studioRequests, photographerTasks, packages, feedback, proposals, mediaFiles, tasks };
}

// Health, progress and storage are derived only from records that actually
// exist for the event (studio requests, photographer tasks, packages, media,
// the delivery deadline) — never a fabricated or random value.
function buildEventOperationalSummary(safeEvent, related) {
  const isClosed = UPCOMING_EVENT_EXCLUDED_STATUSES.has(safeEvent.status);
  const now = Date.now();
  const deadlineTime = safeEvent.deliveryDeadline ? Date.parse(`${safeEvent.deliveryDeadline}T23:59:59`) : null;
  const deadlineOverdue = !isClosed && Number.isFinite(deadlineTime) && deadlineTime < now;
  const deadlineSoon = !isClosed && Number.isFinite(deadlineTime) && !deadlineOverdue && deadlineTime - now <= 3 * 24 * 60 * 60 * 1000;
  const blocked = related.studioRequests.some((item) => code(item.status) === 'blocked') || related.photographerTasks.some((item) => code(item.status) === 'blocked');
  const overdueRelatedCount = related.studioRequests.filter((item) => isOverdue(item)).length
    + related.photographerTasks.filter((item) => isOverdue(item)).length
    + related.tasks.filter((item) => isOverdue(item)).length;
  const failedMediaCount = related.mediaFiles.filter((item) => ['failed', 'verification_failed'].includes(item.upload_status)).length;
  const storageFailed = safeEvent.oneDriveStatus === 'failed';

  let health = 'healthy';
  if (!isClosed) {
    if (blocked) health = 'blocked';
    else if (deadlineOverdue || storageFailed) health = 'critical';
    else if (deadlineSoon || overdueRelatedCount > 0 || failedMediaCount > 0) health = 'at_risk';
  }

  const packageSubmitted = related.packages.some((item) => PACKAGE_SUBMITTED_STATUSES.has(code(item.status)));
  const packagePublished = related.packages.some((item) => PACKAGE_PUBLISHED_STATUSES.has(code(item.status)) || item.publishedAt);
  const packageApproved = packagePublished || related.feedback.some((item) => item.feedbackType === 'approved' || item.decision === 'approved');

  const stepDone = {
    brief: Boolean(String(safeEvent.description || '').trim()) || safeEvent.status !== 'draft',
    studioRequest: related.studioRequests.length > 0,
    photography: related.photographerTasks.length > 0,
    review: packageSubmitted,
    approval: packageApproved,
    publish: packagePublished,
  };
  const steps = EVENT_PROGRESS_STAGES.map((stage) => ({ ...stage, done: Boolean(stepDone[stage.key]) }));
  const completed = steps.filter((step) => step.done).length;

  return {
    health,
    deliveryOverdue: deadlineOverdue,
    deliverySoon: deadlineSoon,
    isClosed,
    storageStatus: EVENT_STORAGE_STATUS_MAP[safeEvent.oneDriveStatus] || 'queued',
    counts: {
      studioRequests: related.studioRequests.length,
      photographerTasks: related.photographerTasks.length,
      media: related.mediaFiles.length,
      packages: related.packages.length,
      proposals: related.proposals.length,
      overdueRelated: overdueRelatedCount,
      failedMedia: failedMediaCount,
    },
    progress: { completed, total: steps.length, percent: Math.round((completed / steps.length) * 100), steps },
  };
}

function safeAdminEventWithSummary(rawEvent) {
  const safeEvent = safeAdminEvent(rawEvent);
  return { ...safeEvent, summary: buildEventOperationalSummary(safeEvent, eventRelatedRecords(safeEvent.id)) };
}

function displayableAuditValue(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'object') return value.status || value.value || value.name || JSON.stringify(value);
  return String(value);
}

function safeAdminActivityEntry(entry, usersById) {
  const metadata = entry.metadata && typeof entry.metadata === 'object' ? entry.metadata : {};
  return {
    id: entry.id,
    actorId: entry.actorUserId || null,
    actorName: usersById.get(String(entry.actorUserId))?.name || 'System',
    action: entry.action,
    detail: entry.detail || '',
    reason: metadata.reason || null,
    previousValue: displayableAuditValue(entry.previousValue) ?? displayableAuditValue(metadata.previousStatus) ?? displayableAuditValue(metadata.previousOwnerId),
    newValue: displayableAuditValue(entry.newValue) ?? displayableAuditValue(metadata.newStatus) ?? displayableAuditValue(metadata.nextOwnerId),
    occurredAt: entry.occurredAt || entry.created_at || null,
  };
}

function nextCode(prefix, table, field) {
  const max = listRows(table).data.reduce((value, row) => {
    const match = new RegExp(`^${prefix}-(\\d+)$`, 'i').exec(String(row[field] || row.code || ''));
    return match ? Math.max(value, Number(match[1])) : value;
  }, 0);
  return `${prefix}-${String(max + 1).padStart(4, '0')}`;
}

function validateEmail(value, field) {
  const normalized = text(value, 254).toLowerCase();
  if (normalized && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) throw adminError('VALIDATION_FAILED', `${field} must be a valid email address.`);
  return normalized;
}

function validateDate(value, field, required = false) {
  const normalized = text(value, 20);
  if (!normalized && !required) return '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized) || Number.isNaN(Date.parse(`${normalized}T00:00:00Z`))) throw adminError('VALIDATION_FAILED', `${field} must use YYYY-MM-DD.`);
  return normalized;
}

function assertAdminClient(clientId) {
  const { clientIds } = departmentScope();
  const client = listRows('clients').data.find((item) => same(item.id, clientId));
  if (!client || !clientIds.has(String(client.id))) throw adminError('CLIENT_NOT_FOUND', 'Client not found.', 404);
  return client;
}

function assertAdminEvent(eventId) {
  const { eventIds } = departmentScope();
  const event = listRows('events').data.find((item) => same(item.id, eventId));
  if (!event || !eventIds.has(String(event.id))) throw adminError('EVENT_NOT_FOUND', 'Event not found.', 404);
  return event;
}

function buildAccountManagerAdminBrandOperations() {
  const { userIds, clientIds, eventIds } = departmentScope();
  const managerById = new Map(users().map((user) => [String(user.id), safeUser(user)]));
  const scopedClients = listRows('clients').data.filter((client) => clientIds.has(String(client.id)));
  const scopedEvents = listRows('events').data.filter((event) => eventIds.has(String(event.id)));
  const eventById = new Map(scopedEvents.map((event) => [String(event.id), event]));
  const tasks = departmentTasks();
  const studioRequests = listRows('studio_requests').data.filter((item) => eventIds.has(String(item.eventId)) || userIds.has(String(item.createdBy ?? item.accountManagerId)));
  const packages = listRows('studio_pr_packages').data.filter((item) => eventIds.has(String(item.eventId)) || userIds.has(String(item.accountManagerId ?? item.recipientUserId)));
  const photoUpdates = listRows('photo_update_requests').data.filter((item) => eventIds.has(String(item.eventId)) || userIds.has(String(item.createdBy ?? item.requestedByUserId)));
  const feedback = listRows('package_feedback').data.filter((item) => eventIds.has(String(item.eventId)) || userIds.has(String(item.authorId ?? item.accountManagerId)));
  const photographerTasks = listRows('photographer_tasks').data.filter((item) => eventIds.has(String(item.eventId)) || userIds.has(String(item.assignedBy ?? item.accountManagerId)));
  const proposals = listRows('proposals').data.filter((item) => eventIds.has(String(item.eventId)) || userIds.has(String(item.ownerId ?? item.createdBy)));
  const uploads = listRows('photographer_upload_requests').data.filter((item) => eventIds.has(String(item.eventId ?? item.event_id)));

  const clientById = new Map(scopedClients.map((client) => [String(client.id), {
    id: client.id,
    name: client.name || client.clientName || `Client ${client.id}`,
    status: code(client.status || 'active'),
    ownerId: client.accountManagerUserId ?? client.primaryAccountManagerId ?? null,
    events: [],
    counts: { activeEvents: 0, activeTasks: 0, overdueTasks: 0, studioRequests: 0, packagesWaitingReview: 0, photoUpdates: 0, unresolvedFeedback: 0, photographerTasks: 0, failedUploads: 0, proposals: 0 },
    work: [],
    deadlines: [],
    updatedAt: client.updatedAt || client.updated_at || client.createdAt || client.created_at || null,
  }]));

  const ensureClient = (clientId, fallbackName = '') => {
    const key = String(clientId || '');
    if (clientById.has(key)) return clientById.get(key);
    if (!key) return null;
    const client = { id: clientId, name: fallbackName || `Client ${clientId}`, status: 'active', ownerId: null, events: [], counts: { activeEvents: 0, activeTasks: 0, overdueTasks: 0, studioRequests: 0, packagesWaitingReview: 0, photoUpdates: 0, unresolvedFeedback: 0, photographerTasks: 0, failedUploads: 0, proposals: 0 }, work: [], deadlines: [], updatedAt: null };
    clientById.set(key, client);
    return client;
  };
  const clientFor = (item) => {
    const event = eventById.get(String(item.eventId ?? item.event_id));
    return ensureClient(item.clientId ?? item.client_id ?? event?.clientId, item.clientName || event?.clientName);
  };
  const addWork = (client, type, item, href, dateField = 'deadline') => {
    if (!client) return;
    const deadline = item[dateField] || item.deadline || item.dueDate || item.reviewDeadline || item.uploadDeadline || null;
    client.work.push({ type, id: item.id, title: item.title || item.name || item.batchName || item.requestNumber || `${type} ${item.id}`, status: code(item.status || 'open'), priority: code(item.priority || 'normal'), deadline, overdue: isOverdue(item, dateField), href });
    if (deadline && Number.isFinite(Date.parse(deadline))) client.deadlines.push(deadline);
    client.updatedAt = [client.updatedAt, item.updatedAt, item.updated_at, item.createdAt, item.created_at].filter(Boolean).sort().at(-1) || client.updatedAt;
  };

  for (const event of scopedEvents) {
    const client = ensureClient(event.clientId, event.clientName);
    if (!client) continue;
    const active = !['completed', 'cancelled', 'archived'].includes(code(event.status || 'active'));
    client.events.push({ id: event.id, name: event.name || event.eventName || `Event ${event.id}`, date: event.date || event.eventDate || null, status: code(event.status || 'active'), href: `/account-manager-admin/events/${event.id}` });
    if (active) client.counts.activeEvents += 1;
    client.ownerId = client.ownerId ?? event.accountManagerUserId ?? event.primaryAccountManagerId ?? null;
  }
  for (const task of tasks) {
    const client = clientFor(task);
    if (!client) continue;
    if (ACTIVE_TASK_STATUSES.has(code(task.status))) client.counts.activeTasks += 1;
    if (isOverdue(task)) client.counts.overdueTasks += 1;
    addWork(client, 'task', task, `/account-manager-admin/tasks/${task.id}`, 'dueDate');
  }
  for (const item of studioRequests) { const client = clientFor(item); if (client && !['completed', 'cancelled', 'archived'].includes(code(item.status))) client.counts.studioRequests += 1; addWork(client, 'studioRequest', item, `/account-manager-admin/studio-requests/${item.id}`); }
  for (const item of packages) { const client = clientFor(item); if (client && ['published', 'published_to_account_manager', 'waiting_for_review', 'viewed_by_account_manager'].includes(code(item.status))) client.counts.packagesWaitingReview += 1; addWork(client, 'package', item, `/account-manager-admin/packages/${item.id}`, 'reviewDeadline'); }
  for (const item of photoUpdates) { const client = clientFor(item); if (client && !['approved', 'cancelled', 'archived'].includes(code(item.status))) client.counts.photoUpdates += 1; addWork(client, 'photoUpdate', item, `/account-manager-admin/photo-updates/${item.id}`); }
  for (const item of feedback) { const client = clientFor(item); if (client && !['resolved', 'cancelled'].includes(code(item.status))) client.counts.unresolvedFeedback += 1; }
  for (const item of photographerTasks) { const client = clientFor(item); if (client && !['completed', 'cancelled', 'archived'].includes(code(item.status))) client.counts.photographerTasks += 1; addWork(client, 'photographerTask', item, `/account-manager-admin/photographer-tasks/${item.id}`, 'uploadDeadline'); }
  for (const item of uploads) { const client = clientFor(item); if (client && (code(item.status).includes('fail') || Number(item.failedFiles || 0) > 0)) client.counts.failedUploads += 1; addWork(client, 'upload', item, `/account-manager-admin/uploads?batch=${item.id}`); }
  for (const item of proposals) { const client = clientFor(item); if (client && !['approved', 'rejected', 'archived'].includes(code(item.status))) client.counts.proposals += 1; addWork(client, 'proposal', item, `/account-manager-admin/proposals/${item.id}`); }

  return [...clientById.values()].map((client) => {
    const openWork = client.work.filter((item) => !['completed', 'approved', 'delivered', 'cancelled', 'archived', 'resolved', 'rejected'].includes(item.status));
    const owner = managerById.get(String(client.ownerId));
    const nextDeadline = client.deadlines.filter((deadline) => Date.parse(deadline) >= Date.now()).sort()[0] || client.deadlines.sort()[0] || null;
    const riskScore = (client.counts.overdueTasks * 4) + (client.counts.failedUploads * 4) + (openWork.filter((item) => item.priority === 'urgent').length * 3) + (client.counts.unresolvedFeedback * 2) + client.counts.studioRequests + client.counts.photoUpdates;
    return {
      id: client.id,
      name: client.name,
      status: client.status,
      owner: owner ? { id: owner.id, name: owner.name, initials: owner.initials, availability: owner.availability } : null,
      activeEvents: client.counts.activeEvents,
      openWorkCount: openWork.length,
      riskLevel: riskScore >= 8 ? 'critical' : riskScore >= 4 ? 'watch' : openWork.length ? 'active' : 'calm',
      nextDeadline,
      counts: client.counts,
      currentEvents: client.events.sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))).slice(0, 3),
      currentWork: openWork.sort((a, b) => Number(b.overdue) - Number(a.overdue) || String(a.deadline || '9999').localeCompare(String(b.deadline || '9999'))).slice(0, 5),
      updatedAt: client.updatedAt,
      href: `/account-manager-admin/clients/${client.id}`,
    };
  }).sort((a, b) => ({ critical: 4, watch: 3, active: 2, calm: 1 }[b.riskLevel] || 0) - ({ critical: 4, watch: 3, active: 2, calm: 1 }[a.riskLevel] || 0) || b.openWorkCount - a.openWorkCount || String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
}

export function exportAccountManagerAdminReport(actor, query = {}) {
  assertAdmin(actor, 'account_manager_admin.reports.export');
  const report = getAccountManagerAdminReports(actor, query);
  const quote = (value) => `"${String(value ?? '').replaceAll('"', '""')}"`;
  const headers = ['Account Manager', 'Workload state', 'Committed Hours', 'Available Hours', 'Capacity %', 'Active tasks', 'Overdue tasks', 'Active clients', 'Active events'];
  const rows = report.teamWorkload.map((item) => [item.name, item.state, item.committedHours, item.capacityConfigured ? item.availableHours : 'Not configured', item.capacityConfigured ? item.capacity : 'Not configured', item.activeTasks, item.overdueTasks, item.activeClients, item.activeEvents]);
  const content = [headers, ...rows].map((row) => row.map(quote).join(',')).join('\n');
  audit(actor, 'account_manager_admin.report.export', 'reports/workload', 'Exported Account Manager workload report.', { filters: query, rowCount: rows.length });
  return { filename: `account-manager-workload-${new Date().toISOString().slice(0, 10)}.csv`, contentType: 'text/csv;charset=utf-8', content };
}

export function exportAccountManagerAdminTeamPerformance(actor, query = {}) {
  assertAdmin(actor, 'account_manager_admin.reports.export');
  const performance = getAccountManagerAdminTeamPerformance(actor, { ...query, pageSize: 100 });
  const quote = (value) => `"${String(value ?? '').replaceAll('"', '""')}"`;
  const generatedAt = nowIso();
  const headers = ['Account Manager', 'Assigned', 'Completed', 'Completion Rate', 'On-Time Rate', 'First-Pass Approval Rate', 'Average Response Time (minutes, elapsed)', 'Overdue', 'Capacity %', 'Performance Score', 'Score Status', 'Export Period', 'Generated At', 'Timezone'];
  const rows = performance.items.map((item) => [
    item.name,
    item.assigned,
    item.completed,
    item.completionRate === null ? 'Insufficient data' : `${item.completionRate}%`,
    item.onTimeRate === null ? 'Insufficient data' : `${item.onTimeRate}%`,
    item.firstPassApprovalRate === null ? 'Insufficient data' : `${item.firstPassApprovalRate}%`,
    item.averageResponseTimeMinutes === null ? 'Insufficient data' : item.averageResponseTimeMinutes,
    item.overdue,
    item.percent,
    item.performanceScore === null ? 'Insufficient data' : item.performanceScore,
    item.insufficientSample ? 'Insufficient data' : 'Scored',
    performance.range,
    generatedAt,
    DASHBOARD_TIMEZONE,
  ]);
  const content = [headers, ...rows].map((row) => row.map(quote).join(',')).join('\n');
  audit(actor, 'account_manager_admin.report.export', 'reports/team-performance', 'Exported Account Manager team performance report.', { filters: query, rowCount: rows.length });
  return { filename: `account-manager-team-performance-${new Date().toISOString().slice(0, 10)}.csv`, contentType: 'text/csv;charset=utf-8', content };
}

export function getAccountManagerAdminNavigationSummary(actor) {
  assertAdmin(actor, 'account_manager_admin.navigation_summary.view');
  const tasks = departmentTasks();
  const { userIds, eventIds } = departmentScope();
  const requests = listRows('studio_requests').data.filter((item) => eventIds.has(String(item.eventId)) || userIds.has(String(item.createdBy ?? item.accountManagerId)));
  const packages = listRows('studio_pr_packages').data.filter((item) => eventIds.has(String(item.eventId)) || userIds.has(String(item.accountManagerId ?? item.recipientUserId)));
  const updates = listRows('photo_update_requests').data.filter((item) => eventIds.has(String(item.eventId)) || userIds.has(String(item.createdBy ?? item.requestedByUserId)));
  const feedback = listRows('package_feedback').data.filter((item) => eventIds.has(String(item.eventId)) || userIds.has(String(item.authorId ?? item.accountManagerId)));
  const photographerTasks = listRows('photographer_tasks').data.filter((item) => eventIds.has(String(item.eventId)) || userIds.has(String(item.assignedBy ?? item.accountManagerId)));
  const uploads = listRows('photographer_upload_requests').data.filter((item) => eventIds.has(String(item.eventId ?? item.event_id)));
  return {
    activeTeamTasks: tasks.filter((item) => ACTIVE_TASK_STATUSES.has(code(item.status))).length,
    overdueTeamTasks: tasks.filter((item) => isOverdue(item)).length,
    studioRequestsNeedResponse: requests.filter((item) => code(item.status) === 'waiting_for_account_manager').length,
    urgentStudioRequests: requests.filter((item) => code(item.priority) === 'urgent' && !['completed', 'cancelled', 'archived'].includes(code(item.status))).length,
    packagesWaitingReview: packages.filter((item) => ['published', 'published_to_account_manager', 'waiting_for_review'].includes(code(item.status))).length,
    overduePackageReviews: packages.filter((item) => isOverdue(item, 'reviewDeadline')).length,
    openPhotoUpdates: updates.filter((item) => !['approved', 'cancelled', 'archived'].includes(code(item.status))).length,
    photoUpdatesReadyReview: updates.filter((item) => ['updated_version_ready', 'ready_for_review', 'account_manager_reviewing'].includes(code(item.status))).length,
    unresolvedFeedback: feedback.filter((item) => !['resolved', 'cancelled'].includes(code(item.status))).length,
    overduePhotographerTasks: photographerTasks.filter((item) => isOverdue(item, 'uploadDeadline')).length,
    failedPhotographerSubmissions: photographerTasks.filter((item) => code(item.status).includes('fail')).length,
    failedUploads: uploads.filter((item) => code(item.status).includes('fail') || Number(item.failedFiles || 0) > 0).length,
    scheduledAnnouncements: listRows('account_manager_announcements').data.filter((item) => ['draft', 'scheduled'].includes(code(item.status))).length,
    unreadNotifications: listRows('notifications').data.filter((item) => same(item.userId, actor.id) && !item.readAt && !item.dismissedAt).length,
  };
}

function dashboardScopeMaps() {
  const usersById = new Map(listRows('users').data.map((user) => [String(user.id), user]));
  const clientsById = new Map(listRows('clients').data.map((client) => [String(client.id), client]));
  const eventsById = new Map(listRows('events').data.map((event) => [String(event.id), event]));
  const clientNameForEvent = (eventId, fallbackClientId) => (
    clientsById.get(String(eventsById.get(String(eventId))?.clientId))?.name
    || clientsById.get(String(fallbackClientId))?.name
    || null
  );
  return { usersById, clientsById, eventsById, clientNameForEvent };
}

function buildAccountManagerAdminTaskEventOverview(counts) {
  const total = TASK_EVENT_OVERVIEW_STAGES.reduce((sum, stage) => sum + (counts[stage.key] || 0), 0);
  return {
    stages: TASK_EVENT_OVERVIEW_STAGES.map((stage) => ({ key: stage.key, title: stage.title, count: counts[stage.key] || 0, percent: total ? Math.round(((counts[stage.key] || 0) / total) * 100) : 0 })),
    total,
  };
}

// Turnaround for the Account Manager Admin dashboard measures the Account
// Manager team's OWN task work (tasks department = account_management),
// start = task creation, end = the real completedAt stamped by
// completeAccountManagerAdminTask / completeAccountManagerTask — not Studio's
// request-fulfillment time, which belongs on the Studio dashboard instead.
function buildAccountManagerAdminTaskTurnaround() {
  const completedTasks = departmentTasks().filter((item) => (
    COMPLETED_TASK_STATUSES.has(code(item.status)) && item.completedAt
  ));
  const days = [];
  for (let offset = 6; offset >= 0; offset -= 1) {
    const dateKey = cairoDateKey(new Date(Date.now() - offset * 24 * 60 * 60 * 1000));
    const turnarounds = completedTasks
      .filter((item) => cairoDateKey(new Date(item.completedAt)) === dateKey)
      .map((item) => {
        const start = Date.parse(item.createdAt || item.created_at || '');
        const end = Date.parse(item.completedAt);
        return Number.isFinite(start) && Number.isFinite(end) ? Math.max(0, (end - start) / 86400000) : null;
      })
      .filter((value) => value !== null);
    const averageDays = turnarounds.length ? Math.round((turnarounds.reduce((sum, value) => sum + value, 0) / turnarounds.length) * 10) / 10 : null;
    days.push({ date: dateKey, averageDays, completedCount: turnarounds.length });
  }
  const known = days.filter((day) => day.averageDays !== null);
  const hasData = known.length > 0;
  const averageDays = hasData ? Math.round((known.reduce((sum, day) => sum + day.averageDays, 0) / known.length) * 10) / 10 : null;
  return {
    days,
    averageDays,
    averageMinutes: hasData ? Math.round(averageDays * 24 * 60) : null,
    completedCount: known.reduce((sum, day) => sum + day.completedCount, 0),
    hasData,
  };
}

function buildAccountManagerAdminUpcomingEvents() {
  const { eventIds } = departmentScope();
  const now = Date.now();
  const horizon = now + 30 * 24 * 60 * 60 * 1000;
  const tasks = departmentTasks();
  return listRows('events').data
    .filter((event) => eventIds.has(String(event.id)) && !UPCOMING_EVENT_EXCLUDED_STATUSES.has(code(event.status)))
    .map((event) => ({ event, time: Date.parse(event.startDate || event.eventDate || event.date || '') }))
    .filter(({ time }) => Number.isFinite(time) && time >= now && time <= horizon)
    .sort((a, b) => a.time - b.time)
    .slice(0, 8)
    .map(({ event }) => {
      const safe = safeAdminEvent(event);
      const hasOverdueTask = tasks.some((task) => same(task.eventId, event.id) && isOverdue(task));
      const mediaStatus = hasOverdueTask ? 'at_risk' : ['draft', 'confirmed'].includes(safe.status) ? 'planning' : 'on_track';
      return { ...safe, mediaStatus };
    });
}

function countAccountManagerAdminMediaAwaitingReview() {
  const { eventIds } = departmentScope();
  return listRows('media_files').data.filter((file) => {
    if (!eventIds.has(String(file.event_id)) || file.upload_status !== 'completed') return false;
    const status = file.review_status || (file.final_category ? 'SEARCHABLE' : file.reviewed_category ? 'REVIEWED' : 'NEEDS_REVIEW');
    return MEDIA_PENDING_REVIEW_STATUSES.has(status);
  }).length;
}

function countAccountManagerAdminPendingApprovals(navigation) {
  const { userIds, eventIds } = departmentScope();
  const requests = listRows('studio_requests').data.filter((item) => (eventIds.has(String(item.eventId)) || userIds.has(String(item.createdBy ?? item.accountManagerId))) && REQUEST_PENDING_ACCOUNT_MANAGER_STATUSES.has(code(item.status))).length;
  const feedback = listRows('package_feedback').data.filter((item) => (eventIds.has(String(item.eventId)) || userIds.has(String(item.authorId ?? item.accountManagerId))) && code(item.status) === 'studio_responded').length;
  const proposals = listRows('proposals').data.filter((item) => (eventIds.has(String(item.eventId)) || userIds.has(String(item.ownerId ?? item.createdBy))) && code(item.status) === 'ready_for_review').length;
  const photographerTasks = listRows('photographer_tasks').data.filter((item) => (eventIds.has(String(item.eventId)) || userIds.has(String(item.assignedBy ?? item.accountManagerId))) && code(item.status) === 'under_review').length;
  return requests + feedback + proposals + photographerTasks + navigation.packagesWaitingReview + navigation.photoUpdatesReadyReview;
}

function buildAccountManagerAdminAttentionQueue(actor, workloads) {
  const { userIds, eventIds } = departmentScope();
  const { usersById, clientsById, clientNameForEvent } = dashboardScopeMaps();
  const now = Date.now();
  const dueSoonCutoff = now + 48 * 60 * 60 * 1000;
  const items = [];

  for (const task of departmentTasks()) {
    const dueTime = Date.parse(task.dueDate || '');
    if (isOverdue(task)) {
      items.push({
        type: 'overdue_task', reason: 'Overdue task', priority: 'overdue', title: task.title,
        clientName: clientNameForEvent(task.eventId, task.clientId) || '—',
        assigneeName: usersById.get(String(taskAssigneeIds(task)[0]))?.name || 'Unassigned',
        due: task.dueDate || null, href: `/account-manager-admin/tasks/${task.id}`,
      });
    } else if (Number.isFinite(dueTime) && dueTime <= dueSoonCutoff && ACTIVE_TASK_STATUSES.has(code(task.status))) {
      items.push({
        type: 'due_soon_task', reason: 'Due within 48 hours', priority: 'high', title: task.title,
        clientName: clientNameForEvent(task.eventId, task.clientId) || '—',
        assigneeName: usersById.get(String(taskAssigneeIds(task)[0]))?.name || 'Unassigned',
        due: task.dueDate || null, href: `/account-manager-admin/tasks/${task.id}`,
      });
    }
  }

  const requests = listRows('studio_requests').data.filter((item) => eventIds.has(String(item.eventId)) || userIds.has(String(item.createdBy ?? item.accountManagerId)));
  for (const item of requests) {
    if (!REQUEST_PENDING_ACCOUNT_MANAGER_STATUSES.has(code(item.status))) continue;
    const overdue = isOverdue(item, 'deadline');
    items.push({
      type: 'studio_request', reason: overdue ? 'Approval waiting beyond SLA' : 'Studio request awaiting your review', priority: overdue ? 'overdue' : 'high',
      title: item.title || item.requestNumber || `Request ${item.id}`,
      clientName: clientNameForEvent(item.eventId, item.clientId) || '—',
      assigneeName: usersById.get(String(item.createdBy))?.name || 'Unassigned',
      due: item.deadline || null, href: `/account-manager-admin/studio-requests/${item.id}`,
    });
  }

  const photoUpdates = listRows('photo_update_requests').data.filter((item) => eventIds.has(String(item.eventId)) || userIds.has(String(item.createdBy ?? item.requestedByUserId)));
  for (const item of photoUpdates) {
    if (!['updated_version_ready', 'ready_for_review', 'account_manager_reviewing'].includes(code(item.status))) continue;
    items.push({
      type: 'photo_update', reason: 'Media waiting for review', priority: isOverdue(item, 'deadline') ? 'overdue' : 'medium',
      title: item.requestNumber || item.reason || 'Photo update request',
      clientName: clientNameForEvent(item.eventId, item.clientId) || '—',
      assigneeName: usersById.get(String(item.createdBy ?? item.requestedByUserId))?.name || 'Unassigned',
      due: item.deadline || null, href: `/account-manager-admin/photo-updates/${item.id}`,
    });
  }

  const packages = listRows('studio_pr_packages').data.filter((item) => (eventIds.has(String(item.eventId)) || userIds.has(String(item.accountManagerId ?? item.recipientUserId))) && ['published', 'published_to_account_manager', 'waiting_for_review'].includes(code(item.status)));
  for (const item of packages) {
    items.push({
      type: 'package_review', reason: 'Media waiting for review', priority: isOverdue(item, 'reviewDeadline') ? 'overdue' : 'medium',
      title: item.name || `Package ${item.id}`,
      clientName: clientNameForEvent(item.eventId, item.clientId) || '—',
      assigneeName: usersById.get(String(item.accountManagerId ?? item.recipientUserId))?.name || 'Unassigned',
      due: item.reviewDeadline || null, href: `/account-manager-admin/packages/${item.id}`,
    });
  }

  const feedback = listRows('package_feedback').data.filter((item) => (eventIds.has(String(item.eventId)) || userIds.has(String(item.authorId ?? item.accountManagerId))) && code(item.status) === 'studio_responded');
  for (const item of feedback) {
    items.push({
      type: 'feedback_response', reason: 'Client feedback awaiting response', priority: 'medium',
      title: text(item.comment || 'Package feedback', 120),
      clientName: clientNameForEvent(item.eventId, item.clientId) || '—',
      assigneeName: usersById.get(String(item.authorId ?? item.accountManagerId))?.name || 'Unassigned',
      due: null, href: `/account-manager-admin/feedback/${item.id}`,
    });
  }

  for (const item of listAccountManagerAdminUploads(actor, { pageSize: 100 }).items) {
    if (!(code(item.status).includes('fail') || Number(item.failedFiles || 0) > 0)) continue;
    items.push({
      type: 'failed_upload', reason: 'Studio request blocked', priority: 'overdue', title: item.batchName || `Upload ${item.id}`,
      clientName: clientsById.get(String(item.clientId))?.name || '—', assigneeName: usersById.get(String(item.photographerId))?.name || 'Unassigned', due: null,
      href: `/account-manager-admin/uploads?batch=${item.id}`,
    });
  }

  for (const member of workloads.filter((item) => item.overloaded)) {
    items.push({
      type: 'overloaded_manager', reason: 'Employee above capacity', priority: 'low', title: `${member.name} is at capacity`,
      clientName: '—', assigneeName: member.name, due: null, href: `/account-manager-admin/team/${member.id}`,
    });
  }

  return items
    .sort((a, b) => (ATTENTION_PRIORITY_RANK[a.priority] - ATTENTION_PRIORITY_RANK[b.priority]) || String(a.due || '9999').localeCompare(String(b.due || '9999')))
    .slice(0, 50);
}

const DASHBOARD_TIMEZONE = 'Africa/Cairo';
const cairoDateFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: DASHBOARD_TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
// en-CA formats as YYYY-MM-DD, which is exactly the sortable/comparable key
// snapshots are keyed on — this is what makes "one row per Cairo calendar
// day" well-defined regardless of the server's own local timezone.
function cairoDateKey(date = new Date()) {
  return cairoDateFormatter.format(date);
}

// Snapshots accumulate real daily history from actual dashboard views (one
// upsert per Africa/Cairo calendar day — idempotent: viewing the dashboard
// again the same Cairo day updates that same row instead of duplicating it)
// so the stat-card trends/sparklines and the turnaround chart reflect
// genuine week-over-week change instead of fabricated numbers. There's no
// cron/backfill, so history starts building from whenever this shipped.
function recordAccountManagerAdminDashboardSnapshot(metrics) {
  upsertRow('account_manager_admin_dashboard_snapshots', { date: cairoDateKey(), capturedAt: nowIso(), ...metrics }, 'date');
}

function accountManagerAdminDashboardHistory(days = 8) {
  return listRows('account_manager_admin_dashboard_snapshots').data
    .sort((a, b) => String(a.date).localeCompare(String(b.date)))
    .slice(-days);
}

// Never fabricates a percentage: with fewer than two snapshots there is
// nothing to compare against, so callers get an explicit 'collecting'
// status instead of a misleading "0% from last 7 days".
function trendStatus(current, history, key) {
  if (history.length < 2) return { status: 'collecting', percent: null };
  const previous = Number(history[0]?.[key] ?? 0);
  const value = Number(current);
  if (previous === value) return { status: 'no_change', percent: 0 };
  if (previous === 0) return { status: 'new', percent: null };
  return { status: 'ok', percent: Math.round(((value - previous) / previous) * 100) };
}

// A single point can't draw a line — rather than fabricate a second,
// duplicate point to fake a flat sparkline, omit it entirely until there's
// genuine day-over-day variation to show.
function sparklineHistoryFor(history, key) {
  return history.length < 2 ? [] : history.map((row) => Number(row[key] || 0));
}

export function getAccountManagerAdminDashboard(actor) {
  assertAdmin(actor, 'account_manager_admin.dashboard.view');
  const reports = getAccountManagerAdminReports(actor);
  const navigation = getAccountManagerAdminNavigationSummary(actor);
  const workloads = accountManagers().map((member) => ({ ...safeUser(member), ...calculateAccountManagerWorkload(member.id) }));
  const upcomingEvents = buildAccountManagerAdminUpcomingEvents();
  const mediaAwaitingReview = countAccountManagerAdminMediaAwaitingReview();
  const pendingApprovals = countAccountManagerAdminPendingApprovals(navigation);
  const taskEventOverview = buildAccountManagerAdminTaskEventOverview({
    activeTasks: navigation.activeTeamTasks,
    overdueTasks: navigation.overdueTeamTasks,
    eventsComingSoon: upcomingEvents.length,
    completedEvents: reports.summary.completedEvents,
  });
  const turnaround = buildAccountManagerAdminTaskTurnaround();
  const attention = buildAccountManagerAdminAttentionQueue(actor, workloads);

  const snapshotMetrics = {
    activeTasks: reports.summary.activeTasks,
    activeEvents: reports.summary.activeEvents,
    activeClients: reports.summary.activeClients,
    completedEvents: reports.summary.completedEvents,
    overdueTasks: taskEventOverview.stages.find((stage) => stage.key === 'overdueTasks')?.count ?? 0,
    eventsComingSoon: taskEventOverview.stages.find((stage) => stage.key === 'eventsComingSoon')?.count ?? 0,
    taskEventOverviewTotal: taskEventOverview.total,
    turnaroundAverageMinutes: turnaround.averageMinutes,
  };
  recordAccountManagerAdminDashboardSnapshot(snapshotMetrics);
  const history = accountManagerAdminDashboardHistory(8);
  const statFor = (key, value) => ({ value, history: sparklineHistoryFor(history, key), ...trendStatus(value, history, key) });

  return {
    summary: reports.summary,
    navigation,
    teamWorkload: workloads,
    brandOperations: buildAccountManagerAdminBrandOperations(),
    attention,
    announcements: listRows('account_manager_announcements').data.filter((item) => item.status === 'published').slice(-5),
    recentActivity: getAccountManagerAdminActivity(actor, { pageSize: 10 }).items,
    upcomingEvents,
    stats: {
      activeTasks: statFor('activeTasks', snapshotMetrics.activeTasks),
      activeEvents: statFor('activeEvents', snapshotMetrics.activeEvents),
      activeClients: statFor('activeClients', snapshotMetrics.activeClients),
      completedEvents: statFor('completedEvents', snapshotMetrics.completedEvents),
    },
    taskEventOverview: { ...taskEventOverview, ...trendStatus(taskEventOverview.total, history, 'taskEventOverviewTotal') },
    turnaround,
    historyStatus: history.length < 2 ? 'collecting' : history.length < 7 ? 'partial' : 'ok',
    timezone: DASHBOARD_TIMEZONE,
    generatedAt: nowIso(),
  };
}

export function getAccountManagerAdminProgress(actor, query = {}) {
  assertAdmin(actor, 'account_manager_admin.progress.view');
  const report = getAccountManagerAdminReports(actor, query);
  const totalTasks = report.summary.activeTasks + report.summary.completedTasks;
  return {
    ...report,
    performance: {
      taskCompletionRate: totalTasks ? Math.round((report.summary.completedTasks / totalTasks) * 100) : 0,
      overdueTaskRate: totalTasks ? Math.round((report.summary.overdueTasks / totalTasks) * 100) : 0,
      uploadSuccessRate: Math.max(0, 100 - Math.round((report.summary.failedUploads / Math.max(1, listAccountManagerAdminUploads(actor, { pageSize: 100 }).total)) * 100)),
    },
    workflowStages: ['client_brief_received', 'event_created', 'photographer_assigned', 'images_received', 'studio_request_created', 'studio_processing', 'package_published', 'account_manager_review', 'changes_requested', 'updated_package_published', 'approved', 'delivered', 'completed', 'archived'],
  };
}
