import { deleteRows, insertRows, listRows, updateRows, upsertRow } from './dataStore.service.js';
import { getMediaWorkspace } from './mediaWorkspace.service.js';
import { writeAuditLog } from './audit.service.js';
import { getManagedRoles, getRolePermissions, roles, toSafeUser } from '../config/permissions.js';
import { hashPassword } from './password.service.js';
import { sendTaskAssignmentEmail } from './microsoftMail.service.js';

function createError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

const departmentEmailDomains = {
  studio: 'paradigm.studio',
  management: 'paradigm.management',
  account_management: 'paradigm.accounts',
  it: 'paradigm.it'
};

function normalizeLegacyEmail(email, department, name = '') {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  if (!normalizedEmail.endsWith('@paradigm.local')) return normalizedEmail;

  const localPart = normalizedEmail.split('@')[0] || slugFromName(name);
  const domain = departmentEmailDomains[department] || 'paradigm.local';
  return localPart ? `${localPart}@${domain}` : normalizedEmail;
}

function slugFromName(name) {
  const source = String(name || '').trim().toLowerCase();
  const ascii = source
    .normalize('NFKD')
    .replace(/[\u0300-\u036f\u064b-\u065f\u0670]/g, '')
    .replace(/\s+/g, '.')
    .replace(/[^a-z0-9._-]/g, '')
    .replace(/^[._-]+|[._-]+$/g, '');

  if (ascii) return ascii;
  if (!source) return '';

  let hash = 2166136261;
  for (const character of source) {
    hash ^= character.codePointAt(0);
    hash = Math.imul(hash, 16777619);
  }

  return `user-${(hash >>> 0).toString(36)}`;
}

function buildDepartmentEmail(name, department) {
  const localPart = slugFromName(name);
  const domain = departmentEmailDomains[department] || 'paradigm.local';
  return localPart ? `${localPart}@${domain}` : '';
}

function normalizeComparableText(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function getFolderIndex() {
  return new Map(listRows('folders').data.map((folder) => [folder.id, folder]));
}

function getFolderAncestryIds(folderId, folderIndex) {
  const ids = [];
  let currentId = folderId;

  while (currentId) {
    ids.push(currentId);
    const currentFolder = folderIndex.get(currentId);
    currentId = currentFolder?.parentId || null;
  }

  return ids;
}

function isStudioAsset(asset, folderIndex = getFolderIndex()) {
  const ancestryIds = getFolderAncestryIds(asset.folderId, folderIndex);
  return ancestryIds.includes('photographers');
}

// A task assigned to a group (assigneeUserIds, added for multi-employee task
// assignment) has no single assigneeUserId to compare against — treat a task
// with only the legacy singular field as a one-person group so both shapes
// are checked the same way.
function taskHasAssignee(task, userId) {
  const ids = Array.isArray(task.assigneeUserIds) && task.assigneeUserIds.length
    ? task.assigneeUserIds
    : [task.assigneeUserId];
  return ids.some((id) => id !== undefined && id !== null && String(id) === String(userId));
}

function isTaskAssignedToUser(task, user) {
  return taskHasAssignee(task, user.id) || task.assigneeRole === user.role;
}

function getAssignedTasks(user) {
  return listRows('tasks').data.filter((task) => (
    taskHasAssignee(task, user.id) || task.assigneeRole === user.role
  ));
}

function taskSummary(tasks) {
  return {
    total: tasks.length,
    open: tasks.filter((task) => task.status === 'open').length,
    inProgress: tasks.filter((task) => task.status === 'in_progress').length,
    completed: tasks.filter((task) => task.status === 'completed').length
  };
}

function mediaSummary(workspace) {
  return {
    totalAssets: workspace.assets.length,
    ready: workspace.assets.filter((asset) => asset.status === 'Ready').length,
    review: workspace.assets.filter((asset) => asset.status !== 'Ready').length,
    featured: workspace.assets.filter((asset) => asset.featured).length
  };
}

function eventMatchesAsset(event, asset) {
  return normalizeComparableText(event?.name) === normalizeComparableText(asset?.project);
}

function getTaskForUpdate(taskId, actor, options = {}) {
  const task = listRows('tasks', { filters: [{ column: 'id', value: taskId }], single: true }).data;
  if (!task) throw createError('Task not found.', 404);

  if (options.department && task.department !== options.department) {
    throw createError('Task not found.', 404);
  }

  if (actor.role === 'super_admin' || actor.role === 'manager') {
    return task;
  }

  if (options.requireAssigned && !isTaskAssignedToUser(task, actor)) {
    throw createError('You do not have permission to update this task.', 403);
  }

  return task;
}

function getAssetById(assetId) {
  const asset = listRows('assets', { filters: [{ column: 'id', value: assetId }], single: true }).data;
  if (!asset) throw createError('Asset not found.', 404);
  return asset;
}

function getScopedMediaWorkspace(user, scope, options = {}) {
  const folderIndex = getFolderIndex();

  if (!user || user.role === 'super_admin' || user.role === 'manager' || scope === 'all') {
    return getMediaWorkspace();
  }

  if (scope === 'studio') {
    return getMediaWorkspace((asset) => isStudioAsset(asset, folderIndex));
  }

  if (scope === 'assigned_events') {
    const assignedEvents = listAssignedEvents(user);
    const allowedEvents = options.eventId
      ? assignedEvents.filter((event) => String(event.id) === String(options.eventId))
      : assignedEvents;

    if (options.eventId && allowedEvents.length === 0) {
      throw createError('Event not found.', 404);
    }

    return getMediaWorkspace((asset) => allowedEvents.some((event) => eventMatchesAsset(event, asset)));
  }

  return getMediaWorkspace();
}

export function getDashboard(user, portal) {
  const tasks = portal === 'manager'
    ? listRows('tasks').data
    : getAssignedTasks(user);

  const scopedMedia = portal === 'studio' || portal === 'studio-admin'
      ? getScopedMediaWorkspace(user, 'studio')
      : portal === 'account-manager' || portal === 'account-manager-admin'
        ? getScopedMediaWorkspace(user, 'assigned_events')
        : getMediaWorkspace();

  const media = mediaSummary(scopedMedia);
  const requests = listRows('requests').data;
  const photoUpdates = listRows('photo_update_requests').data;

  return {
    user: toSafeUser(user),
    portal,
    permissions: getRolePermissions(user.role),
    cards: [
      { label: 'Open tasks', value: String(taskSummary(tasks).open), note: 'Tasks waiting for action' },
      { label: 'Media ready', value: String(media.ready), note: 'Assets prepared for publishing' },
      { label: 'Review queue', value: String(media.review), note: 'Assets needing approval or metadata' },
      { label: 'Requests', value: String(requests.filter((request) => request.status !== 'closed').length), note: 'Active cross-team requests' }
    ],
    taskSummary: taskSummary(tasks),
    mediaSummary: media,
    pendingPhotoUpdates: photoUpdates.filter((request) => request.status === 'pending').length
  };
}

export function getTasksForUser(user, scope = 'assigned') {
  const tasks = listRows('tasks').data;
  const usersById = new Map(listRows('users').data.map((entry) => [String(entry.id), entry]));
  const withAssigneeDetails = (task) => {
    const assigneeId = task.assigneeUserId || task.assignedTo || task.assignedEmployeeId || task.ownerId || task.ownerUserId;
    const assignee = assigneeId ? usersById.get(String(assigneeId)) : null;
    if (!assignee) return task;

    return {
      ...task,
      assigneeUserId: task.assigneeUserId || assignee.id,
      assignedEmployeeName: task.assignedEmployeeName || task.assigneeName || assignee.name,
      assignedEmployeeEmail: task.assignedEmployeeEmail || assignee.email,
    };
  };

  const scopedTasks = user.role === 'super_admin' || scope === 'all'
    ? tasks
    : scope === 'department'
      ? tasks.filter((task) => task.department === user.department)
      : tasks.filter((task) => taskHasAssignee(task, user.id) || task.assigneeRole === user.role);

  return scopedTasks.map(withAssigneeDetails);
}

function resolveTaskAssignee(userId) {
  const assignee = listRows('users', {
    filters: [{ column: 'id', value: Number(userId) }],
    single: true
  }).data;

  if (!assignee) throw createError('Selected employee was not found.', 404);
  if (assignee.disabled) throw createError('Selected employee is disabled and cannot receive tasks.', 409);
  return assignee;
}

function triggerTaskAssignmentEmail({ task, assignee, actor, mode }) {
  void sendTaskAssignmentEmail({ task, assignee, actor, mode })
    .then((result) => {
      if (result?.skipped) {
        writeAuditLog({
          actorUserId: actor?.id || null,
          action: 'tasks.email.skipped',
          resource: `tasks/${task.id}`,
          status: 'info',
          detail: `Task email was skipped for ${assignee?.email || 'unknown recipient'}: ${result.reason}.`
        });
        return;
      }

      writeAuditLog({
        actorUserId: actor?.id || null,
        action: 'tasks.email.sent',
        resource: `tasks/${task.id}`,
        status: 'success',
        detail: `Task email was queued for ${assignee?.email || 'unknown recipient'}.`
      });
    })
    .catch((error) => {
      writeAuditLog({
        actorUserId: actor?.id || null,
        action: 'tasks.email.failed',
        resource: `tasks/${task.id}`,
        status: 'error',
        detail: error.message
      });
    });
}

export function createTask(payload, actor, defaults = {}) {
  const assigneeId = payload.assigneeUserId || defaults.assigneeUserId || null;
  const assignee = assigneeId ? resolveTaskAssignee(assigneeId) : null;
  const task = insertRows('tasks', {
    title: String(payload.title || defaults.title || 'New task').trim(),
    description: String(payload.description || '').trim(),
    department: payload.department || defaults.department || actor.department,
    assigneeRole: payload.assigneeRole || assignee?.role || defaults.assigneeRole || actor.role,
    assigneeUserId: assignee?.id || assigneeId,
    status: payload.status || 'open',
    priority: payload.priority || 'medium',
    dueDate: payload.dueDate || '',
    createdByUserId: actor.id,
    relatedClientId: payload.relatedClientId || null,
    relatedEventId: payload.relatedEventId || null,
    sourceMeetingId: payload.sourceMeetingId || null,
    sourceTranscriptReference: payload.sourceTranscriptReference || null
  }).data[0];

  writeAuditLog({
    actorUserId: actor.id,
    action: 'tasks.create',
    resource: `tasks/${task.id}`,
    status: 'success',
    detail: `Created task ${task.title}.`
  });

  if (assignee) {
    triggerTaskAssignmentEmail({
      task,
      assignee,
      actor,
      mode: 'assigned'
    });
  }

  return task;
}

export function createAdminAssignedTask(payload, actor) {
  const assigneeId = payload.assigneeUserId ?? payload.assignedTo;
  if (!assigneeId) throw createError('Please choose an employee for this task.');

  const assignee = resolveTaskAssignee(assigneeId);
  return createTask({
    ...payload,
    department: payload.department || assignee.department,
    assigneeRole: payload.assigneeRole || assignee.role,
    assigneeUserId: assignee.id
  }, actor);
}

export function updateTask(taskId, patch, actor, options = {}) {
  getTaskForUpdate(taskId, actor, options);
  const updated = updateRows('tasks', [{ column: 'id', value: taskId }], patch).data[0];
  if (!updated) throw createError('Task not found.', 404);

  writeAuditLog({
    actorUserId: actor.id,
    action: 'tasks.update',
    resource: `tasks/${taskId}`,
    status: 'success',
    detail: 'Updated task.'
  });

  return updated;
}

export function updateAdminAssignedTask(taskId, payload, actor) {
  const current = listRows('tasks', {
    filters: [{ column: 'id', value: taskId }],
    single: true
  }).data;
  if (!current) throw createError('Task not found.', 404);

  const patch = { ...payload };
  const assigneeId = payload.assigneeUserId ?? payload.assignedTo;
  let nextAssignee = null;

  if (assigneeId !== undefined && assigneeId !== null && String(assigneeId) !== '') {
    nextAssignee = resolveTaskAssignee(assigneeId);
    patch.assigneeUserId = nextAssignee.id;
    patch.assigneeRole = nextAssignee.role;
    patch.department = nextAssignee.department;
  }

  if (patch.assignedTo !== undefined) delete patch.assignedTo;
  const updated = updateTask(taskId, patch, actor);

  if (nextAssignee && Number(nextAssignee.id) !== Number(current.assigneeUserId)) {
    triggerTaskAssignmentEmail({
      task: updated,
      assignee: nextAssignee,
      actor,
      mode: 'reassigned'
    });
  }

  return updated;
}

export function listMedia() {
  return getMediaWorkspace();
}

export function listDepartmentMedia(departmentKey) {
  if (departmentKey === 'studio') return getScopedMediaWorkspace({ role: 'studio' }, 'studio');
  return getMediaWorkspace();
}

export function listAssignedMedia(user, options = {}) {
  return getScopedMediaWorkspace(user, 'assigned_events', options);
}

export function updateMediaAsset(assetId, patch, actor, options = {}) {
  const asset = getAssetById(assetId);
  const folderIndex = getFolderIndex();

  let allowed = actor.role === 'super_admin' || actor.role === 'manager';

  if (!allowed && options.scope === 'studio') {
    allowed = ['studio', 'studio_admin'].includes(actor.role) && isStudioAsset(asset, folderIndex);
  }

  if (!allowed) {
    throw createError('You do not have permission to update this asset.', 403);
  }

  return updateRows('assets', [{ column: 'id', value: assetId }], patch).data[0];
}

export function createRequest(payload, actor, type = 'studio_request') {
  return insertRows('requests', {
    title: payload.title || 'Studio request',
    type,
    department: actor.department,
    requestedByUserId: actor.id,
    status: 'submitted',
    detail: payload.detail || ''
  }).data[0];
}

export function listAssignedClients(user) {
  const clients = listRows('clients').data;
  if (user.role === 'super_admin' || user.role === 'account_manager_admin') return clients;
  return clients.filter((client) => user.assignedClientIds?.includes(client.id) || client.accountManagerUserId === user.id);
}

export function listAssignedEvents(user) {
  const events = listRows('events').data;
  if (user.role === 'super_admin' || user.role === 'account_manager_admin') return events;
  return events.filter((event) => user.assignedEventIds?.includes(event.id) || event.accountManagerUserId === user.id);
}

export function listAssignedStudies(user) {
  const studies = listRows('studies').data;
  if (user.role === 'super_admin' || user.role === 'account_manager_admin') return studies;

  const assignedClientIds = new Set(listAssignedClients(user).map((client) => client.id));
  const assignedEventIds = new Set(listAssignedEvents(user).map((event) => event.id));

  return studies.filter((study) => (
    study.ownerUserId === user.id
    || assignedClientIds.has(study.clientId)
    || assignedEventIds.has(study.eventId)
  ));
}

export function addStudyComment(studyId, payload, actor) {
  const study = listAssignedStudies(actor).find((entry) => String(entry.id) === String(studyId));
  if (!study) throw createError('Study not found.', 404);

  return insertRows('comments', {
    parentType: 'study',
    parentId: studyId,
    body: payload.body || payload.comment || '',
    createdByUserId: actor.id
  }).data[0];
}

export function createPhotoUpdateRequest(payload, actor) {
  const assignedEventIds = new Set(listAssignedEvents(actor).map((event) => String(event.id)));
  if (payload.eventId && !assignedEventIds.has(String(payload.eventId)) && actor.role !== 'account_manager_admin' && actor.role !== 'super_admin') {
    throw createError('You do not have permission to request updates for this event.', 403);
  }

  return insertRows('photo_update_requests', {
    assetId: payload.assetId || '',
    eventId: payload.eventId || '',
    requestedByUserId: actor.id,
    status: 'pending',
    reason: payload.reason || ''
  }).data[0];
}

export function decidePhotoUpdateRequest(requestId, decision, actor) {
  const status = decision === 'approve' ? 'accepted' : 'cancelled';
  const updated = updateRows('photo_update_requests', [{ column: 'id', value: requestId }], {
    status,
    decidedByUserId: actor.id,
    decidedAt: new Date().toISOString()
  }).data[0];

  if (!updated) throw createError('Photo update request not found.', 404);

  insertRows('approval_history', {
    requestId,
    decision: status,
    decidedByUserId: actor.id,
    decidedAt: new Date().toISOString()
  });

  writeAuditLog({
    actorUserId: actor.id,
    action: `photo_updates.${status}`,
    resource: `photo_update_requests/${requestId}`,
    status: 'success',
    detail: `Photo update request ${status}.`
  });

  return updated;
}

export function listAdminUsers() {
  return listRows('users').data.map(({ password, passwordHash, ...user }) => ({
    ...user,
    email: normalizeLegacyEmail(user.email, user.department, user.name)
  }));
}

function countActiveSuperAdmins(exceptUserId = null) {
  return listRows('users').data.filter((user) => (
    user.role === 'super_admin' && !user.disabled && user.id !== Number(exceptUserId)
  )).length;
}

export function createAdminUser(payload, actor) {
  const users = listRows('users').data;
  const department = payload.department || 'studio';
  const generatedEmail = buildDepartmentEmail(payload.name, department);
  const email = normalizeLegacyEmail(payload.email || generatedEmail || '', department, payload.name);
  const username = String(payload.username || email.split('@')[0] || '').trim().toLowerCase();

  if (!email) throw createError('Email is required.');
  if (users.some((user) => String(user.email || '').toLowerCase() === email)) {
    throw createError('A user with this email already exists.', 409);
  }
  if (users.some((user) => String(user.username || '').toLowerCase() === username)) {
    throw createError('A user with this username already exists.', 409);
  }

  const user = insertRows('users', {
    username,
    email,
    name: payload.name,
    password: hashPassword(payload.password || 'changeme123'),
    role: payload.role || 'studio',
    department,
    disabled: Boolean(payload.disabled),
    initials: payload.initials || String(payload.name || payload.username || 'U').slice(0, 2).toUpperCase(),
    assignedClientIds: payload.assignedClientIds || [],
    assignedEventIds: payload.assignedEventIds || []
  }).data[0];

  writeAuditLog({
    actorUserId: actor.id,
    action: 'users.create',
    resource: `users/${user.id}`,
    status: 'success',
    detail: `Created user ${user.email}.`
  });

  const { password, ...safeUser } = user;
  return safeUser;
}

export function updateAdminUser(userId, payload, actor) {
  const current = listRows('users', { filters: [{ column: 'id', value: Number(userId) }], single: true }).data;
  if (!current) throw createError('User not found.', 404);
  const users = listRows('users').data;

  if (current.role === 'super_admin' && payload.disabled === true && countActiveSuperAdmins(userId) === 0) {
    throw createError('Cannot disable the last active Super Admin.', 409);
  }

  const patch = { ...payload };
  if (patch.email) {
    patch.email = normalizeLegacyEmail(patch.email, patch.department || current.department, patch.name || current.name);
    if (users.some((user) => user.id !== Number(userId) && String(user.email || '').toLowerCase() === patch.email)) {
      throw createError('A user with this email already exists.', 409);
    }
  }
  if (patch.username) {
    patch.username = String(patch.username).trim().toLowerCase();
    if (users.some((user) => user.id !== Number(userId) && String(user.username || '').toLowerCase() === patch.username)) {
      throw createError('A user with this username already exists.', 409);
    }
  }
  if (patch.password) {
    patch.password = hashPassword(patch.password);
  }
  const updated = updateRows('users', [{ column: 'id', value: Number(userId) }], patch).data[0];

  writeAuditLog({
    actorUserId: actor.id,
    action: 'users.update',
    resource: `users/${userId}`,
    status: 'success',
    detail: `Updated user ${updated.email}.`
  });

  const { password, ...safeUser } = updated;
  return safeUser;
}

export function deleteAdminUser(userId, actor) {
  const current = listRows('users', { filters: [{ column: 'id', value: Number(userId) }], single: true }).data;
  if (!current) throw createError('User not found.', 404);

  if (current.role === 'super_admin' && countActiveSuperAdmins(userId) === 0) {
    throw createError('Cannot delete the last active Super Admin.', 409);
  }

  deleteRows('users', [{ column: 'id', value: Number(userId) }]);
  writeAuditLog({
    actorUserId: actor.id,
    action: 'users.delete',
    resource: `users/${userId}`,
    status: 'success',
    detail: `Deleted user ${current.email}.`
  });

  return { id: Number(userId), deleted: true };
}

export function getRedactedSettings() {
  const settings = listRows('app_settings').data;
  return settings.map((setting) => ({
    ...setting,
    value: String(setting.key || '').toLowerCase().includes('secret') ? '[redacted]' : setting.value
  }));
}

const CUSTOM_ROLES_KEY = 'custom_roles';
const SYSTEM_ROLE_OVERRIDES_KEY = 'system_role_overrides';

function readStoredRoles(settingKey) {
  const setting = listRows('app_settings', {
    filters: [{ column: 'key', value: settingKey }],
    single: true
  }).data;

  if (!setting?.value) return {};

  try {
    return JSON.parse(setting.value);
  } catch (_error) {
    return {};
  }
}

function readCustomRoles() {
  return readStoredRoles(CUSTOM_ROLES_KEY);
}

function readSystemRoleOverrides() {
  return readStoredRoles(SYSTEM_ROLE_OVERRIDES_KEY);
}

function writeStoredRoles(settingKey, storedRoles) {
  upsertRow('app_settings', {
    key: settingKey,
    value: JSON.stringify(storedRoles)
  }, 'key');
}

function writeCustomRoles(customRoles) {
  writeStoredRoles(CUSTOM_ROLES_KEY, customRoles);
}

function writeSystemRoleOverrides(roleOverrides) {
  writeStoredRoles(SYSTEM_ROLE_OVERRIDES_KEY, roleOverrides);
}

function normalizeManagedRole(payload, options = {}) {
  const key = String(payload.key || payload.id || '').trim();
  if (!key) throw createError('Role key is required.');
  if (!/^[a-z0-9_]+$/.test(key)) throw createError('Role key can only contain lowercase letters, numbers, and underscores.');

  return {
    id: key,
    key,
    label: String(payload.label || key).trim(),
    portal: String(payload.portal || 'admin').trim(),
    dashboardPath: String(payload.dashboardPath || `/${payload.portal || 'admin'}/dashboard`).trim(),
    permissions: Array.isArray(payload.permissions) ? [...new Set(payload.permissions)] : [],
    inherits: Array.isArray(payload.inherits) ? [...new Set(payload.inherits)] : [],
    isSystem: Boolean(options.isSystem),
    status: payload.status === 'disabled' ? 'disabled' : 'active',
    updatedAt: new Date().toISOString().slice(0, 10),
    updatedBy: payload.updatedBy || 'admin@paradigm.it'
  };
}

export function listManagedRoles() {
  const managedRoles = getManagedRoles();
  return Object.fromEntries(
    Object.entries(managedRoles).map(([key, role]) => [
      key,
      {
        ...role,
        id: key,
        key,
        isSystem: Boolean(role.isSystem),
        status: role.status || 'active',
        updatedAt: role.updatedAt || '2026-07-07',
        updatedBy: role.updatedBy || 'admin@paradigm.it'
      }
    ])
  );
}

export function createManagedRole(payload, actor) {
  const customRoles = readCustomRoles();
  const role = normalizeManagedRole({ ...payload, updatedBy: actor.email }, { isSystem: false });

  if (getManagedRoles()[role.key] || customRoles[role.key]) {
    throw createError('Role key already exists.', 409);
  }

  customRoles[role.key] = role;
  writeCustomRoles(customRoles);
  writeAuditLog({
    actorUserId: actor.id,
    action: 'roles.create',
    resource: `roles/${role.key}`,
    status: 'success',
    detail: `Created custom role ${role.label}.`
  });

  return role;
}

export function updateManagedRole(roleKey, payload, actor) {
  if (roles[roleKey]) {
    const systemRoleOverrides = readSystemRoleOverrides();
    const currentRole = getManagedRoles()[roleKey] || roles[roleKey];
    const role = normalizeManagedRole(
      {
        ...currentRole,
        ...payload,
        key: roleKey,
        updatedBy: actor.email
      },
      { isSystem: true }
    );

    systemRoleOverrides[roleKey] = role;
    writeSystemRoleOverrides(systemRoleOverrides);
    writeAuditLog({
      actorUserId: actor.id,
      action: 'roles.update',
      resource: `roles/${role.key}`,
      status: 'success',
      detail: `Updated system role ${role.label}.`
    });

    return role;
  }

  const customRoles = readCustomRoles();
  if (!customRoles[roleKey]) throw createError('Custom role not found.', 404);

  const role = normalizeManagedRole({ ...customRoles[roleKey], ...payload, key: roleKey, updatedBy: actor.email }, { isSystem: false });
  customRoles[roleKey] = role;
  writeCustomRoles(customRoles);
  writeAuditLog({
    actorUserId: actor.id,
    action: 'roles.update',
    resource: `roles/${role.key}`,
    status: 'success',
    detail: `Updated custom role ${role.label}.`
  });

  return role;
}

export function deleteManagedRole(roleKey, actor) {
  if (roles[roleKey]) {
    throw createError('System roles are protected and cannot be deleted.', 409);
  }

  const customRoles = readCustomRoles();
  if (!customRoles[roleKey]) throw createError('Custom role not found.', 404);
  const deleted = customRoles[roleKey];
  delete customRoles[roleKey];
  writeCustomRoles(customRoles);
  writeAuditLog({
    actorUserId: actor.id,
    action: 'roles.delete',
    resource: `roles/${roleKey}`,
    status: 'success',
    detail: `Deleted custom role ${deleted.label}.`
  });

  return { id: roleKey, deleted: true };
}
