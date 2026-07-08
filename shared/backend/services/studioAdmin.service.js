import { insertRows, listRows, updateRows } from './localDatabase.service.js';

const TASK_STATUSES = new Set([
  'pending',
  'assigned',
  'in_progress',
  'ready_for_review',
  'changes_requested',
  'approved',
  'completed',
  'cancelled'
]);

const VERSION_STATUSES = new Set([
  'draft',
  'in_progress',
  'ready_for_review',
  'changes_requested',
  'approved',
  'rejected'
]);

function createError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function nowIso() {
  return new Date().toISOString();
}

function toNumber(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function getElapsedSeconds(startedAt, endedAt = nowIso()) {
  if (!startedAt) return 0;
  const diff = Math.floor((new Date(endedAt).getTime() - new Date(startedAt).getTime()) / 1000);
  return Math.max(diff, 0);
}

function getUserLabel(userId) {
  const user = listRows('users', { filters: [{ column: 'id', value: userId }], single: true }).data;
  return user?.name || user?.email || (userId ? `User ${userId}` : 'Unassigned');
}

function getStudioTask(taskId) {
  const task = listRows('tasks', { filters: [{ column: 'id', value: taskId }], single: true }).data;
  if (!task || task.department !== 'studio') throw createError('Studio task not found.', 404);
  return task;
}

function canAccessStudioTask(task, actor) {
  if (!task || !actor) return false;
  if (['super_admin', 'manager', 'studio_admin'].includes(actor.role)) return true;
  return Number(task.assignedTo || task.assigneeUserId) === Number(actor.id) || task.assigneeRole === actor.role;
}

function assertStudioTaskAccess(task, actor) {
  if (!canAccessStudioTask(task, actor)) {
    throw createError('You do not have permission to access this studio task.', 403);
  }
}

function normalizeTaskPayload(payload, actor, current = {}) {
  const timestamp = nowIso();
  const status = payload.status || current.status || 'assigned';
  if (!TASK_STATUSES.has(status)) throw createError('Invalid task status.');

  return {
    title: String(payload.title ?? current.title ?? 'Untitled studio task').trim(),
    description: String(payload.description ?? current.description ?? '').trim(),
    eventName: String(payload.eventName ?? current.eventName ?? '').trim(),
    clientName: String(payload.clientName ?? current.clientName ?? '').trim(),
    assignedTo: Number(payload.assignedTo ?? current.assignedTo ?? payload.assigneeUserId ?? current.assigneeUserId ?? 0) || null,
    assignedBy: current.assignedBy || actor.id,
    priority: payload.priority || current.priority || 'medium',
    deadline: payload.deadline || current.deadline || payload.dueDate || current.dueDate || '',
    status,
    progressPercentage: Number(payload.progressPercentage ?? current.progressPercentage ?? 0),
    currentVersionId: payload.currentVersionId ?? current.currentVersionId ?? null,
    finalVersionId: payload.finalVersionId ?? current.finalVersionId ?? null,
    notes: String(payload.notes ?? current.notes ?? '').trim(),
    brief: String(payload.brief ?? current.brief ?? '').trim(),
    requiredOutputType: payload.requiredOutputType || current.requiredOutputType || 'photos',
    referenceFiles: Array.isArray(payload.referenceFiles) ? payload.referenceFiles : current.referenceFiles || [],
    startedAt: payload.startedAt ?? current.startedAt ?? null,
    completedAt: payload.completedAt ?? current.completedAt ?? null,
    timerStartedAt: payload.timerStartedAt ?? current.timerStartedAt ?? null,
    trackedSeconds: toNumber(payload.trackedSeconds ?? current.trackedSeconds ?? 0),
    department: 'studio',
    assigneeRole: 'studio',
    assigneeUserId: Number(payload.assignedTo ?? current.assignedTo ?? payload.assigneeUserId ?? current.assigneeUserId ?? 0) || null,
    dueDate: payload.deadline || current.deadline || payload.dueDate || current.dueDate || '',
    updatedAt: timestamp
  };
}

function enrichTask(task) {
  const versions = listRows('studio_task_versions').data
    .filter((version) => String(version.taskId) === String(task.id))
    .sort((a, b) => Number(a.versionNumber) - Number(b.versionNumber));
  const mediaFiles = listRows('studio_media_files').data
    .filter((file) => String(file.taskId) === String(task.id));
  const logs = listRows('studio_activity_logs').data
    .filter((log) => String(log.taskId) === String(task.id))
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));

  const currentVersion = versions.find((version) => String(version.id) === String(task.currentVersionId))
    || versions.find((version) => version.isLatest)
    || versions.at(-1)
    || null;
  const finalVersion = versions.find((version) => String(version.id) === String(task.finalVersionId)) || null;
  const trackedSeconds = toNumber(task.trackedSeconds || 0) + getElapsedSeconds(task.timerStartedAt);

  return {
    ...task,
    assignedEmployee: getUserLabel(task.assignedTo || task.assigneeUserId),
    assignedByName: getUserLabel(task.assignedBy || task.createdByUserId),
    currentVersion,
    finalVersion,
    currentVersionLabel: currentVersion?.versionLabel || 'No versions yet',
    versions,
    mediaFiles,
    activityLogs: logs,
    trackedSeconds,
    isTimerRunning: Boolean(task.timerStartedAt),
    latestUpdate: task.updatedAt || task.updated_at || task.createdAt || task.created_at
  };
}

export function listStudioEmployees() {
  return listRows('users').data
    .filter((user) => user.department === 'studio' && ['studio', 'studio_admin'].includes(user.role) && !user.disabled)
    .map(({ password, passwordHash, ...user }) => user);
}

export function createStudioActivityLog(taskId, actor, action, description) {
  return insertRows('studio_activity_logs', {
    taskId,
    userId: actor.id,
    action,
    description,
    createdAt: nowIso()
  }).data[0];
}

export function listStudioAdminTasks() {
  return listRows('tasks').data
    .filter((task) => task.department === 'studio')
    .map(enrichTask)
    .sort((a, b) => String(b.createdAt || b.created_at).localeCompare(String(a.createdAt || a.created_at)));
}

export function getStudioAdminTask(taskId) {
  return enrichTask(getStudioTask(taskId));
}

export function createStudioAdminTask(payload, actor) {
  const timestamp = nowIso();
  const task = insertRows('tasks', {
    ...normalizeTaskPayload({ ...payload, status: 'assigned', progressPercentage: 0 }, actor),
    trackedSeconds: 0,
    timerStartedAt: null,
    startedAt: null,
    completedAt: null,
    createdAt: timestamp,
    updatedAt: timestamp
  }).data[0];

  createStudioActivityLog(task.id, actor, 'Task assigned', `Task assigned to ${getUserLabel(task.assignedTo)}.`);
  return enrichTask(task);
}

export function updateStudioAdminTask(taskId, payload, actor) {
  const current = getStudioTask(taskId);
  const patch = normalizeTaskPayload(payload, actor, current);
  const task = updateRows('tasks', [{ column: 'id', value: taskId }], patch).data[0];
  createStudioActivityLog(task.id, actor, 'Task updated', `Task "${task.title}" was updated.`);
  return enrichTask(task);
}

export function reassignStudioAdminTask(taskId, payload, actor) {
  const current = getStudioTask(taskId);
  const nextAssignedTo = Number(payload.assignedTo ?? payload.assigneeUserId ?? 0);
  if (!nextAssignedTo) throw createError('New studio employee is required.');

  const oldName = getUserLabel(current.assignedTo || current.assigneeUserId);
  const nextName = getUserLabel(nextAssignedTo);
  const task = updateRows('tasks', [{ column: 'id', value: taskId }], {
    assignedTo: nextAssignedTo,
    assigneeUserId: nextAssignedTo,
    reassignmentReason: payload.reason || '',
    timerStartedAt: null,
    updatedAt: nowIso()
  }).data[0];

  createStudioActivityLog(
    task.id,
    actor,
    'Task reassigned',
    `Task reassigned from ${oldName} to ${nextName}${payload.reason ? `: ${payload.reason}` : '.'}`
  );

  return enrichTask(task);
}

export function listStudioTasksForEmployee(actor) {
  return listRows('tasks').data
    .filter((task) => task.department === 'studio' && canAccessStudioTask(task, actor))
    .map(enrichTask)
    .sort((a, b) => String(a.deadline || '9999-12-31').localeCompare(String(b.deadline || '9999-12-31')));
}

export function updateStudioTaskWorkflow(taskId, payload, actor) {
  const current = getStudioTask(taskId);
  assertStudioTaskAccess(current, actor);

  const nextStatus = payload.status || current.status;
  if (!TASK_STATUSES.has(nextStatus)) throw createError('Invalid task status.');

  const timestamp = nowIso();
  const patch = { updatedAt: timestamp };
  let action = 'Task updated';
  let description = `Task "${current.title}" was updated.`;

  if (nextStatus === 'in_progress') {
    patch.status = 'in_progress';
    patch.startedAt = current.startedAt || timestamp;
    patch.timerStartedAt = current.timerStartedAt || timestamp;
    patch.progressPercentage = Math.max(toNumber(current.progressPercentage || 0), 15);
    action = current.timerStartedAt ? 'Task resumed' : 'Task started';
    description = `${current.title} is now in progress.`;
  } else if (nextStatus === 'ready_for_review') {
    patch.status = 'ready_for_review';
    patch.timerStartedAt = null;
    patch.trackedSeconds = toNumber(current.trackedSeconds || 0) + getElapsedSeconds(current.timerStartedAt, timestamp);
    patch.progressPercentage = Math.max(toNumber(current.progressPercentage || 0), 85);
    description = `${current.title} was submitted for review.`;
    action = 'Task submitted';
  } else if (nextStatus === 'completed') {
    patch.status = 'completed';
    patch.timerStartedAt = null;
    patch.completedAt = timestamp;
    patch.trackedSeconds = toNumber(current.trackedSeconds || 0) + getElapsedSeconds(current.timerStartedAt, timestamp);
    patch.progressPercentage = 100;
    description = `${current.title} was marked complete.`;
    action = 'Task completed';
  } else if (nextStatus === 'assigned') {
    patch.status = 'assigned';
    patch.timerStartedAt = null;
    patch.trackedSeconds = toNumber(current.trackedSeconds || 0) + getElapsedSeconds(current.timerStartedAt, timestamp);
    description = `${current.title} was paused and moved back to assigned.`;
    action = 'Task paused';
  } else {
    patch.status = nextStatus;
    if (payload.progressPercentage !== undefined) {
      patch.progressPercentage = toNumber(payload.progressPercentage, toNumber(current.progressPercentage || 0));
    }
  }

  const updated = updateRows('tasks', [{ column: 'id', value: taskId }], patch).data[0];
  createStudioActivityLog(updated.id, actor, action, description);
  return enrichTask(updated);
}

export function createStudioTaskVersion(taskId, payload, actor) {
  const task = getStudioTask(taskId);
  const versions = listRows('studio_task_versions').data.filter((version) => String(version.taskId) === String(task.id));
  const versionNumber = versions.length + 1;
  const timestamp = nowIso();

  for (const version of versions) {
    if (version.isLatest) updateRows('studio_task_versions', [{ column: 'id', value: version.id }], { isLatest: false });
  }

  const status = payload.status || 'ready_for_review';
  if (!VERSION_STATUSES.has(status)) throw createError('Invalid version status.');

  const version = insertRows('studio_task_versions', {
    taskId: task.id,
    versionNumber,
    versionLabel: payload.versionLabel || `Version ${versionNumber}`,
    uploadedBy: payload.uploadedBy || actor.id,
    status,
    notes: payload.notes || '',
    reviewComment: '',
    isLatest: true,
    isFinal: false,
    createdAt: timestamp,
    updatedAt: timestamp
  }).data[0];

  const files = Array.isArray(payload.files) ? payload.files : [];
  for (const file of files) {
    insertRows('studio_media_files', {
      taskId: task.id,
      versionId: version.id,
      fileName: file.fileName || file.name || 'Uploaded file',
      fileUrl: file.fileUrl || file.url || '',
      fileType: file.fileType || file.type || 'file',
      fileSize: file.fileSize || file.size || 0,
      uploadedBy: payload.uploadedBy || actor.id,
      createdAt: timestamp
    });
  }

  updateRows('tasks', [{ column: 'id', value: task.id }], {
    currentVersionId: version.id,
    status: status === 'ready_for_review' ? 'ready_for_review' : task.status,
    progressPercentage: Math.max(Number(task.progressPercentage || 0), status === 'ready_for_review' ? 75 : 25),
    updatedAt: timestamp
  });
  createStudioActivityLog(task.id, actor, 'Version submitted', `${version.versionLabel} submitted for review.`);

  return getStudioAdminTask(task.id);
}

export function reviewStudioTaskVersion(taskId, versionId, payload, actor) {
  const task = getStudioTask(taskId);
  const version = listRows('studio_task_versions', { filters: [{ column: 'id', value: versionId }], single: true }).data;
  if (!version || String(version.taskId) !== String(task.id)) throw createError('Task version not found.', 404);

  const action = payload.action;
  const reviewComment = payload.reviewComment || payload.comment || '';
  let versionPatch = { updatedAt: nowIso() };
  let taskPatch = { updatedAt: nowIso() };
  let logAction = 'Version reviewed';
  let logDescription = `${version.versionLabel} was reviewed.`;

  if (action === 'approve') {
    versionPatch = { ...versionPatch, status: 'approved', reviewComment };
    taskPatch = { ...taskPatch, status: 'approved' };
    logAction = 'Version approved';
    logDescription = `${version.versionLabel} approved.`;
  } else if (action === 'reject') {
    versionPatch = { ...versionPatch, status: 'rejected', reviewComment };
    taskPatch = { ...taskPatch, status: 'changes_requested' };
    logAction = 'Version rejected';
    logDescription = `${version.versionLabel} rejected${reviewComment ? `: ${reviewComment}` : '.'}`;
  } else if (action === 'changes') {
    versionPatch = { ...versionPatch, status: 'changes_requested', reviewComment };
    taskPatch = { ...taskPatch, status: 'changes_requested' };
    logAction = 'Changes requested';
    logDescription = `Changes requested for ${version.versionLabel}${reviewComment ? `: ${reviewComment}` : '.'}`;
  } else if (action === 'final') {
    for (const otherVersion of listRows('studio_task_versions').data.filter((item) => String(item.taskId) === String(task.id))) {
      updateRows('studio_task_versions', [{ column: 'id', value: otherVersion.id }], { isFinal: false });
    }
    versionPatch = { ...versionPatch, status: 'approved', isFinal: true };
    taskPatch = { ...taskPatch, status: 'completed', progressPercentage: 100, finalVersionId: version.id, currentVersionId: version.id };
    logAction = 'Final version selected';
    logDescription = `${version.versionLabel} selected as final.`;
  } else {
    throw createError('Invalid review action.');
  }

  updateRows('studio_task_versions', [{ column: 'id', value: version.id }], versionPatch);
  updateRows('tasks', [{ column: 'id', value: task.id }], taskPatch);
  createStudioActivityLog(task.id, actor, logAction, logDescription);

  return getStudioAdminTask(task.id);
}

export function getStudioMediaLibrary() {
  const tasks = listStudioAdminTasks();
  const versions = listRows('studio_task_versions').data;
  const mediaFiles = listRows('studio_media_files').data;

  return mediaFiles
    .map((file) => {
      const task = tasks.find((item) => String(item.id) === String(file.taskId));
      const version = versions.find((item) => String(item.id) === String(file.versionId));
      if (!task || !version || (!version.isFinal && version.status !== 'approved')) return null;
      return {
        ...file,
        taskTitle: task.title,
        clientName: task.clientName,
        eventName: task.eventName,
        versionNumber: version.versionNumber,
        versionLabel: version.versionLabel,
        status: version.status,
        isFinal: version.isFinal,
        uploadedByName: getUserLabel(file.uploadedBy)
      };
    })
    .filter(Boolean);
}

export function getStudioProgressOverview() {
  const tasks = listStudioAdminTasks();
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  return {
    total: tasks.length,
    pending: tasks.filter((task) => task.status === 'pending' || task.status === 'assigned').length,
    inProgress: tasks.filter((task) => task.status === 'in_progress').length,
    readyForReview: tasks.filter((task) => task.status === 'ready_for_review').length,
    completed: tasks.filter((task) => ['completed', 'approved'].includes(task.status)).length,
    overdue: tasks.filter((task) => {
      if (!task.deadline || ['completed', 'cancelled'].includes(task.status)) return false;
      return new Date(task.deadline) < today;
    }).length,
    tasks
  };
}

export function getReviewReadyVersions() {
  return listStudioAdminTasks()
    .flatMap((task) => task.versions
      .filter((version) => version.status === 'ready_for_review')
      .map((version) => ({
        ...version,
        task,
        files: task.mediaFiles.filter((file) => String(file.versionId) === String(version.id))
      })));
}

export function listStudioActivityLogs() {
  return listRows('studio_activity_logs').data
    .map((log) => {
      const task = listRows('tasks', { filters: [{ column: 'id', value: log.taskId }], single: true }).data;
      return {
        ...log,
        taskTitle: task?.title || 'Unknown task',
        userName: getUserLabel(log.userId)
      };
    })
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}
