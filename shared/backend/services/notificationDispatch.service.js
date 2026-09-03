// Reusable notification + email dispatch used by every task-assignment flow
// (studioAdmin.service.js, portalData.service.js) instead of each flow
// hand-rolling its own createNotification()/email call. The in-app
// notification is created inline (fast, always happens); the email is always
// queued onto the existing automation_jobs worker so a slow/broken mail
// provider never blocks or fails the assignment request (§5/§19).
import { createNotification } from './notification.service.js';
import { enqueueAutomationJob } from './automationQueue.service.js';
import { getNotificationPreferences } from './preferences.service.js';
import { recordSystemLog } from './systemLog.service.js';
import { NOTIFICATION_TYPES } from '../constants/notifications.js';
import { getDatabasePool } from '../db/client.js';

function taskActionUrl(taskId) {
  return `/studio/tasks/${taskId}`;
}

function formatDueDate(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toISOString().slice(0, 10);
}

function assignmentVersion(task) {
  return String(task.updatedAt || task.updated_at || task.assignedAt || task.createdAt || task.created_at || task.id);
}

async function taskAssignmentEmailAllowed(userId) {
  try {
    const preferences = await getNotificationPreferences(userId);
    const taskAssignmentPref = Array.isArray(preferences)
      ? preferences.find((item) => item.notificationType === 'task_assignment')
      : null;
    // Task assignment email is enabled by default (§15) — only an explicit opt-out disables it.
    return taskAssignmentPref?.emailEnabled !== false;
  } catch {
    return true;
  }
}

export async function enqueueTaskAssignmentEmail({ task, assignee, actor, mode, event, client, eventKey, actionUrl }) {
  const recipientId = assignee.id ?? assignee.profileId;
  if (!assignee?.email || !recipientId) return;
  const allowed = await taskAssignmentEmailAllowed(recipientId);
  if (!allowed) return;

  try {
    await enqueueAutomationJob({
      jobType: 'EMAIL_NOTIFICATION',
      entityType: 'task',
      entityId: String(task.id),
      idempotencyKey: `email:${eventKey}`,
      requestedBy: actor?.id ?? null,
      correlationId: eventKey,
      payload: {
        template: 'task_assignment',
        recipientUserId: recipientId,
        mode,
        task: {
          id: task.id,
          title: task.title,
          description: task.description || '',
          priority: task.priority || null,
          dueDate: formatDueDate(task.dueDate || task.dueAt)
        },
        actor: { name: actor?.name || null, email: actor?.email || null },
        client: client ? { name: client.name || client.clientName || null } : null,
        event: event ? { name: event.eventName || event.name || null } : null,
        actionUrl
      }
    });
  } catch (error) {
    // The queue itself may be unavailable (e.g. no DATABASE_URL in local/dev).
    // The in-app notification has already been created — never let a queueing
    // failure surface to the admin who just assigned the task (§5/§19).
    void recordSystemLog({
      level: 'ERROR',
      category: 'NOTIFICATION_ERROR',
      service: 'notification-dispatch',
      action: 'email_job.enqueue_failed',
      message: 'Could not enqueue the task assignment email job.',
      error,
      userId: recipientId,
      taskId: task.id
    });
  }
}

export async function dispatchTaskAssignmentNotification({ task, assignee, actor, mode = 'assigned', event, client, actionUrl: actionUrlOverride }) {
  if (!assignee) return null;
  const version = assignmentVersion(task);
  const eventKey = `TASK_ASSIGNED:${task.id}:${assignee.id}:${version}`;
  const actionUrl = actionUrlOverride || taskActionUrl(task.id);
  const dueDate = formatDueDate(task.dueDate || task.dueAt);
  const actorLabel = actor?.name || actor?.email || 'An admin';
  const title = mode === 'reassigned' ? 'Task Reassigned To You' : 'New Task Assigned';
  const message = `${actorLabel} assigned you the task "${task.title}"${dueDate ? ` (due ${dueDate})` : ''}.`;

  const notification = await createNotification({
    userId: assignee.id,
    type: NOTIFICATION_TYPES.TASK_ASSIGNED,
    title,
    message,
    resourceType: 'task',
    resourceId: task.id,
    priority: 'HIGH',
    actionUrl,
    eventKey,
    metadata: { taskId: task.id, assignedBy: actor?.id ?? null, priority: task.priority || null, dueDate }
  });

  await enqueueTaskAssignmentEmail({ task, assignee, actor, mode, event, client, eventKey, actionUrl });
  return notification;
}

export async function dispatchStudioRequestAssignmentEmail({ request, assignee, actor, mode = 'assigned', event, client }) {
  if (!getDatabasePool() || !assignee?.email) return null;
  const actionUrl = `/studio/requests?request=${encodeURIComponent(String(request.id))}`;
  const eventKey = `STUDIO_REQUEST_ASSIGNED_EMAIL:${request.id}:${assignee.id ?? assignee.profileId}:${assignmentVersion(request)}`;
  return enqueueTaskAssignmentEmail({
    task: { id: request.id, title: request.title, description: request.instructions || '', priority: request.priority, dueDate: request.deadline },
    assignee, actor, mode, event, client, eventKey, actionUrl
  });
}

export async function scheduleStudioRequestReminders({ request, assignee }) {
  if (!getDatabasePool() || !request?.deadline || !assignee) return null;
  const dueAt = new Date(request.deadline);
  if (Number.isNaN(dueAt.getTime())) return null;
  const recipientId = assignee.id ?? assignee.profileId;
  const expectedDueAt = dueAt.toISOString();
  const actionUrl = `/studio/requests?request=${encodeURIComponent(String(request.id))}`;
  const jobs = [
    { jobType: 'TASK_DUE_REMINDER', scheduledFor: new Date(dueAt.getTime() - 24 * 60 * 60 * 1000), window: '24h', priority: 65 },
    { jobType: 'TASK_OVERDUE_REMINDER', scheduledFor: dueAt, window: 'overdue', priority: 70 }
  ].filter((job) => job.scheduledFor.getTime() > Date.now());
  return Promise.all(jobs.map((job) => enqueueAutomationJob({
    jobType: job.jobType, entityType: 'studio_request', entityId: String(request.id), scheduledFor: job.scheduledFor, priority: job.priority,
    idempotencyKey: `${job.jobType}:studio-request:${request.id}:${recipientId}:${expectedDueAt}`,
    correlationId: `studio-request:${request.id}`,
    payload: { taskId: request.id, recipientUserId: recipientId, assigneeRecordId: assignee.id, expectedDueAt, window: job.window, actionUrl }
  })));
}

export async function dispatchTaskUnassignedNotification({ task, previousAssignee, actor }) {
  if (!previousAssignee) return null;
  const version = assignmentVersion(task);
  const eventKey = `TASK_UNASSIGNED:${task.id}:${previousAssignee.id}:${version}`;
  return createNotification({
    userId: previousAssignee.id,
    type: NOTIFICATION_TYPES.TASK_UNASSIGNED,
    title: 'Task Reassigned',
    message: `The task "${task.title}" is no longer assigned to you.`,
    resourceType: 'task',
    resourceId: task.id,
    priority: 'NORMAL',
    eventKey,
    metadata: { taskId: task.id, reassignedBy: actor?.id ?? null }
  });
}
