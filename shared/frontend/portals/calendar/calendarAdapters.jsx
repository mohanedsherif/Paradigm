import i18next from 'i18next';
import { addMinutes, format } from 'date-fns';
import { addDefaultHour, toDate, toDateKey, toDateTimeInput } from './calendarUtils.js';

export const taskEndpointByPortal = {
  studio: 'studio/tasks',
  studioAdmin: 'studio-admin/tasks',
  manager: 'manager/tasks',
  accountManager: 'account-manager/tasks',
  accountManagerAdmin: 'account-manager-admin/tasks',
  admin: 'admin/tasks',
};

export const taskUpdateByPortal = {
  studioAdmin: {
    path: (id) => `studio-admin/tasks/${encodeURIComponent(id)}`,
    payload: ({ dateKey, start, end }) => ({ deadline: dateKey, dueDate: dateKey, startAt: start.toISOString(), endAt: end.toISOString() }),
  },
  manager: {
    path: (id) => `manager/tasks/${encodeURIComponent(id)}`,
    payload: ({ dateKey, start, end }) => ({ deadline: dateKey, dueDate: dateKey, startAt: start.toISOString(), endAt: end.toISOString() }),
  },
  accountManager: {
    path: (id) => `account-manager/tasks/${encodeURIComponent(id)}`,
    payload: ({ dateKey, start, end }) => ({ dueDate: dateKey, startAt: start.toISOString(), endAt: end.toISOString() }),
  },
  accountManagerAdmin: {
    path: (id) => `account-manager-admin/tasks/${encodeURIComponent(id)}`,
    payload: ({ dateKey, start, end }) => ({ dueDate: dateKey, startAt: start.toISOString(), endAt: end.toISOString() }),
  },
  admin: {
    path: (id) => `admin/tasks/${encodeURIComponent(id)}`,
    payload: ({ dateKey, start, end }) => ({ deadline: dateKey, dueDate: dateKey, startAt: start.toISOString(), endAt: end.toISOString() }),
  },
};

export const elevatedTaskCreation = new Set(['admin', 'accountManagerAdmin']);
const completedStatuses = new Set(['completed', 'approved', 'done']);

export function getTaskId(task) {
  return task.id || task.taskId || task.resourceId || task.taskNumber || task.title;
}

export function normalizeTask(task, fallbackName) {
  const sourceDate = task.startAt || task.start_at || task.deadline || task.dueDate || task.due_date || task.uploadDeadline || task.eventDate || task.startDate;
  const start = toDate(sourceDate);
  if (!start) return null;
  const suppliedEnd = toDate(task.endAt || task.end_at);
  const status = String(task.status || '').toLowerCase();
  const assigneeName = task.assignedEmployee || task.assignedEmployeeName || task.assigneeName || task.assignedToName || task.ownerName || task.responsible?.name || fallbackName || i18next.t('calendar.tasks.unassigned', 'Unassigned');
  const assigneeId = task.assigneeUserId || task.assignedTo || task.assignedEmployeeId || task.ownerId || task.responsible?.id || assigneeName;
  const id = String(getTaskId(task));
  const completed = completedStatuses.has(status);
  return {
    id: `task-${id}`,
    entityId: id,
    source: 'task',
    title: task.title || task.name || task.eventName || i18next.t('calendar.adapters.assignedTask', 'Assigned task'),
    description: task.description || task.instructions || task.brief || '',
    start,
    end: suppliedEnd && suppliedEnd > start ? suppliedEnd : addMinutes(start, 60),
    allDay: !(task.startAt || task.start_at),
    dateKey: toDateKey(start),
    assignee: { id: String(assigneeId), name: assigneeName },
    status,
    completed,
    tone: task.overdue ? 'urgent' : completed ? 'done' : 'active',
    raw: task,
  };
}

export function normalizePersonal(event) {
  const start = toDate(event.starts_at || event.startsAt || event.start);
  if (!start) return null;
  const end = toDate(event.ends_at || event.endsAt || event.end) || addMinutes(start, 60);
  const completed = Boolean(event.completed_at || event.completedAt);
  return {
    id: `personal-${event.occurrence_id || event.id}`,
    entityId: String(event.series_id || event.id),
    source: 'personal',
    title: event.title || i18next.t('calendar.adapters.untitledEvent', 'Untitled event'),
    description: event.description || '',
    start,
    end,
    allDay: Boolean(event.all_day ?? event.allDay),
    dateKey: toDateKey(start),
    eventType: event.event_type || event.eventType || 'PERSONAL',
    reminderMinutes: event.reminder_minutes ?? event.reminderMinutes ?? null,
    assignee: { id: 'personal', name: event.owner_name || i18next.t('calendar.form.myCalendar', 'My calendar') },
    status: completed ? 'done' : 'pending',
    completed,
    tone: completed ? 'done' : 'personal',
    raw: event,
  };
}

export function normalizeTodo(todo) {
  const start = toDate(todo.due_at || todo.dueAt);
  if (!start) return null;
  const completed = String(todo.status || '').toUpperCase() === 'DONE';
  return {
    id: `todo-${todo.id}`,
    entityId: String(todo.id),
    source: 'todo',
    title: todo.title || i18next.t('calendar.adapters.todo', 'To-do'),
    description: todo.description || '',
    start,
    end: addMinutes(start, 30),
    allDay: false,
    dateKey: toDateKey(start),
    assignee: { id: 'personal', name: i18next.t('calendar.adapters.myTasks', 'My tasks') },
    status: completed ? 'done' : 'pending',
    completed,
    tone: completed ? 'done' : 'task',
    raw: todo,
  };
}

export function CalendarEvent({ event }) {
  return (
    <span className="calendar-event-content">
      <strong>{event.title}</strong>
      {!event.allDay && event.end ? <small>{format(event.start, 'p')} – {format(event.end, 'p')}</small> : null}
    </span>
  );
}

export function initialCalendarForm(date = new Date()) {
  const range = addDefaultHour(date);
  return {
    type: 'personal',
    title: '',
    start: toDateTimeInput(range.start),
    end: toDateTimeInput(range.end),
    allDay: false,
    note: '',
    eventType: 'EVENT',
    recurrence: 'none',
    location: '',
    reminderMinutes: '',
    assigneeUserId: '',
    priority: 'medium',
    clientId: '',
    eventId: '',
    taskType: 'other',
  };
}
