import { getDatabasePool } from '../db/client.js';
import { createNotification } from './notification.service.js';
import { NOTIFICATION_TYPES } from '../constants/notifications.js';

function taskDueAt(task) {
  return task?.dueAt || task?.due_at || task?.dueDate || task?.deadline || null;
}

function taskAssigneeIds(task) {
  return [task?.assignedTo, task?.assigned_to, task?.assigneeUserId, task?.assignedEmployeeId, ...(task?.assigneeUserIds || [])]
    .filter((value) => value !== undefined && value !== null).map(String);
}

function taskIsClosed(task) {
  return ['DONE', 'COMPLETED', 'APPROVED', 'CLOSED', 'CANCELLED', 'ARCHIVED'].includes(String(task?.status || '').toUpperCase());
}

async function loadTask(taskId, collection = 'tasks') {
  const db = getDatabasePool();
  const safeCollection = collection === 'studio_request' ? 'studio_requests' : 'tasks';
  const { rows: records } = await db.query('select data from public.application_records where collection=$1 and record_key=$2 limit 1', [safeCollection, String(taskId)]);
  if (records[0]?.data) return records[0].data;
  if (safeCollection === 'studio_requests') return null;
  const { rows } = await db.query('select * from public.tasks where id::text=$1 limit 1', [String(taskId)]);
  return rows[0] || null;
}

export async function deliverTaskReminder(job) {
  const payload = job.payload || {};
  const task = await loadTask(payload.taskId || job.entity_id, job.entity_type);
  if (!task || taskIsClosed(task)) return { skipped: true, reason: 'task_unavailable_or_closed' };
  const dueAt = new Date(taskDueAt(task) || '');
  if (Number.isNaN(dueAt.getTime()) || dueAt.toISOString() !== payload.expectedDueAt) return { skipped: true, reason: 'due_date_changed' };
  const recipientId = String(payload.recipientUserId || '');
  if (!taskAssigneeIds(task).some((id) => id === recipientId || id === String(payload.assigneeRecordId))) return { skipped: true, reason: 'assignee_changed' };
  const overdue = job.job_type === 'TASK_OVERDUE_REMINDER';
  if (overdue && dueAt.getTime() > Date.now()) return { skipped: true, reason: 'not_overdue' };
  const type = overdue ? NOTIFICATION_TYPES.TASK_OVERDUE : NOTIFICATION_TYPES.TASK_DUE_SOON;
  return createNotification({
    userId: payload.recipientUserId,
    type,
    category: 'TASK',
    title: overdue ? 'Task Overdue' : 'Task Due Soon',
    message: overdue ? `"${task.title}" is overdue and needs attention.` : `"${task.title}" is due within 24 hours.`,
    resourceType: job.entity_type === 'studio_request' ? 'studio_request' : 'task',
    resourceId: String(task.id),
    priority: overdue || String(task.priority).toUpperCase() === 'URGENT' ? 'URGENT' : 'IMPORTANT',
    actionUrl: payload.actionUrl,
    eventKey: `${type}:${task.id}:${recipientId}:${payload.expectedDueAt}`,
    metadata: { taskId: task.id, dueAt: payload.expectedDueAt, reminderWindow: payload.window }
  });
}
