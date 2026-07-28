import { useEffect, useMemo, useState } from 'react';
import { Calendar as BigCalendar, dateFnsLocalizer, Views } from 'react-big-calendar';
import dragAndDropAddon from 'react-big-calendar/lib/addons/dragAndDrop';
import { format, getDay, parse, startOfWeek } from 'date-fns';
import { enUS } from 'date-fns/locale';
import 'react-big-calendar/lib/css/react-big-calendar.css';
import 'react-big-calendar/lib/addons/dragAndDrop/styles.css';
import { useAuth } from '../auth/AuthProvider.jsx';
import { EmptyState } from '../components/shared/EmptyState.jsx';
import { LoadingState } from '../components/shared/LoadingState.jsx';
import { deletePortalResource, getPortalResource, patchPortalResource, postPortalResource } from '../services/api.js';
import { departmentResourceEndpoints } from '@departments/registry.js';

const calendarLocalizer = dateFnsLocalizer({
  format,
  parse,
  startOfWeek: (date) => startOfWeek(date, { weekStartsOn: 0 }),
  getDay,
  locales: { 'en-US': enUS },
});

const withDragAndDrop = dragAndDropAddon.default ?? dragAndDropAddon;
const DragAndDropCalendar = withDragAndDrop(BigCalendar);
const calendarViews = [Views.DAY, Views.WEEK, Views.MONTH, Views.AGENDA];

const taskEndpointByPortal = {
  studio: 'studio/tasks',
  studioAdmin: 'studio-admin/tasks',
  manager: 'manager/tasks',
  accountManager: 'account-manager/tasks',
  accountManagerAdmin: 'account-manager-admin/tasks',
  admin: 'admin/tasks',
};

const taskUpdateByPortal = {
  studioAdmin: {
    path: (taskId) => `studio-admin/tasks/${encodeURIComponent(taskId)}`,
    payload: ({ dateKey, start, end }) => ({ deadline: dateKey, dueDate: dateKey, startAt: start?.toISOString(), endAt: end?.toISOString() }),
  },
  manager: {
    path: (taskId) => `manager/tasks/${encodeURIComponent(taskId)}`,
    payload: ({ dateKey, start, end }) => ({ deadline: dateKey, dueDate: dateKey, startAt: start?.toISOString(), endAt: end?.toISOString() }),
  },
  accountManager: {
    path: (taskId) => `account-manager/tasks/${encodeURIComponent(taskId)}`,
    payload: ({ dateKey, start, end }) => ({ dueDate: dateKey, startAt: start?.toISOString(), endAt: end?.toISOString() }),
  },
  accountManagerAdmin: {
    path: (taskId) => `account-manager-admin/tasks/${encodeURIComponent(taskId)}`,
    payload: ({ dateKey, start, end }) => ({ dueDate: dateKey, startAt: start?.toISOString(), endAt: end?.toISOString() }),
  },
  admin: {
    path: (taskId) => `admin/tasks/${encodeURIComponent(taskId)}`,
    payload: ({ dateKey, start, end }) => ({ deadline: dateKey, dueDate: dateKey, startAt: start?.toISOString(), endAt: end?.toISOString() }),
  },
};

const statusTone = {
  completed: 'done',
  approved: 'done',
  cancelled: 'muted',
  archived: 'muted',
  in_progress: 'active',
  ready_for_review: 'review',
  changes_requested: 'review',
  urgent: 'urgent',
};

const assigneeColorPalette = [
  '#1a73e8',
  '#d93025',
  '#188038',
  '#f9ab00',
  '#a142f4',
  '#00acc1',
  '#e8710a',
  '#c2185b',
  '#7cb342',
  '#5f6368',
];

const calendarTypeColors = {
  event: '#1a73e8',
  task: '#f9ab00',
};

function hashColorIndex(value) {
  const text = String(value || 'default');
  let hash = 0;
  for (let index = 0; index < text.length; index += 1) {
    hash = (hash * 31 + text.charCodeAt(index)) % assigneeColorPalette.length;
  }
  return hash;
}

function getAssigneeColor(assigneeId) {
  if (assigneeId === 'personal') return '#00bfa5';
  return assigneeColorPalette[hashColorIndex(assigneeId)];
}

function getEventColor(event) {
  if (event.source === 'personal') return calendarTypeColors.event;
  if (event.tone === 'urgent') return '#d93025';
  if (event.tone === 'done') return '#188038';
  if (event.tone === 'muted') return '#5f6368';
  return calendarTypeColors.task;
}

function asList(payload) {
  if (!payload) return [];
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload.data)) return payload.data;
  if (Array.isArray(payload.tasks)) return payload.tasks;
  if (Array.isArray(payload.items)) return payload.items;
  if (Array.isArray(payload.results)) return payload.results;
  return [];
}

function toDate(value) {
  if (!value) return null;
  const plainDate = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value));
  const date = plainDate
    ? new Date(Number(plainDate[1]), Number(plainDate[2]) - 1, Number(plainDate[3]))
    : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function toDateKey(value) {
  const date = toDate(value);
  if (!date) return '';
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function addMinutes(date, minutes) {
  const nextDate = new Date(date);
  nextDate.setMinutes(nextDate.getMinutes() + minutes);
  return nextDate;
}

function toDateTimeInput(value) {
  const date = toDate(value);
  if (!date) return '';
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${year}-${month}-${day}T${hours}:${minutes}`;
}

function formatDate(value, locale) {
  const date = toDate(value);
  if (!date) return 'No date';
  return new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', year: 'numeric' }).format(date);
}

function formatDateTimeRange(event, locale) {
  const start = toDate(event.start || event.date);
  const end = toDate(event.end);
  if (!start) return 'No date';
  if (event.allDay || !end) return formatDate(start, locale);
  return `${new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(start)} - ${new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' }).format(end)}`;
}

function isAllDayRange(start, end) {
  if (!start || !end) return false;
  return start.getHours() === 0
    && start.getMinutes() === 0
    && end.getHours() === 0
    && end.getMinutes() === 0
    && end.getTime() - start.getTime() >= 24 * 60 * 60 * 1000;
}

function getTaskDate(task) {
  return task.startAt || task.start_at || task.deadline || task.dueDate || task.due_date || task.uploadDeadline || task.eventDate || task.startDate || task.createdAt || task.created_at;
}

function getTaskEndDate(task) {
  return task.endAt || task.end_at || null;
}

function getTaskId(task) {
  return task.id || task.taskId || task.resourceId || task.taskNumber || task.title;
}

function getTaskDateFields(task) {
  return ['deadline', 'dueDate', 'due_date', 'uploadDeadline', 'eventDate', 'startDate']
    .filter((field) => task[field] !== undefined);
}

function getAssignee(task, fallbackName) {
  const name = task.assignedEmployee
    || task.assignedEmployeeName
    || task.assigneeName
    || task.assignedToName
    || task.ownerName
    || task.responsible?.name
    || task.employeeName
    || fallbackName
    || 'Unassigned';
  const id = task.assigneeUserId || task.assignedTo || task.assignedEmployeeId || task.ownerId || task.responsible?.id || name;
  return { id: String(id || name), name };
}

function normalizeTaskEvent(task, fallbackName) {
  const date = getTaskDate(task);
  const dateKey = toDateKey(date);
  if (!dateKey) return null;
  const start = toDate(date);
  const end = toDate(getTaskEndDate(task));
  const taskId = getTaskId(task);
  const assignee = getAssignee(task, fallbackName);
  const status = String(task.status || task.priority || '').toLowerCase();
  return {
    id: `task-${taskId}`,
    entityId: String(taskId),
    source: 'task',
    title: task.title || task.name || task.eventName || 'Assigned task',
    description: task.description || task.instructions || task.brief || '',
    date,
    dateKey,
    start,
    end: end && end > start ? end : null,
    allDay: !(task.startAt || task.start_at),
    raw: task,
    assignee,
    status,
    tone: task.overdue ? 'urgent' : statusTone[status] || 'active',
    meta: task.departmentLabel || task.department || task.priority || '',
  };
}

function normalizePersonalEvent(event) {
  const start = toDate(event.starts_at || event.startsAt || event.start || event.date);
  if (!start) return null;
  const end = toDate(event.ends_at || event.endsAt || event.end) || addMinutes(start, 60);
  return {
    ...event,
    id: `personal-${event.id}`,
    source: 'personal',
    date: event.starts_at || event.startsAt || event.date || event.start,
    dateKey: toDateKey(start),
    start,
    end,
    allDay: Boolean(event.allDay),
    assignee: { id: 'personal', name: 'My time' },
    tone: 'personal',
  };
}

function normalizeTodoEvent(todo) {
  const start = toDate(todo.due_at || todo.dueAt || todo.created_at);
  if (!start) return null;
  return {
    id: `todo-${todo.id}`,
    entityId: String(todo.id),
    source: 'todo',
    title: todo.title || 'To-do',
    description: todo.description || '',
    date: todo.due_at || todo.dueAt || todo.created_at,
    dateKey: toDateKey(start),
    start,
    end: addMinutes(start, 30),
    allDay: false,
    assignee: { id: 'personal', name: 'My to-dos' },
    status: String(todo.status || 'PENDING').toLowerCase(),
    tone: String(todo.status || '').toUpperCase() === 'DONE' ? 'done' : 'personal',
    meta: todo.priority || '',
    raw: todo,
  };
}

function sortEvents(left, right) {
  return new Date(left.date) - new Date(right.date) || left.title.localeCompare(right.title);
}

function CalendarEvent({ event, onRemove }) {
  return (
    <span className="calendar-big-event" title={event.description || event.title}>
      <span>{event.title}</span>
      {event.source === 'personal' ? (
        <button
          type="button"
          aria-label={`Remove ${event.title}`}
          onMouseDown={(clickEvent) => clickEvent.stopPropagation()}
          onClick={(clickEvent) => {
            clickEvent.stopPropagation();
            onRemove(event.id);
          }}
        >
          x
        </button>
      ) : null}
    </span>
  );
}

export function CalendarPage({ config, title = 'Calendar' }) {
  const { user } = useAuth();
  const locale = navigator.language || 'en-US';
  const [calendarDate, setCalendarDate] = useState(() => new Date());
  const [calendarView, setCalendarView] = useState(Views.DAY);
  const [selectedAssignee, setSelectedAssignee] = useState('all');
  const [tasks, setTasks] = useState([]);
  const [users, setUsers] = useState([]);
  const [clients, setClients] = useState([]);
  const [events, setEvents] = useState([]);
  const [personalEvents, setPersonalEvents] = useState([]);
  const [todos, setTodos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [moveMessage, setMoveMessage] = useState('');
  const [selectedEvent, setSelectedEvent] = useState(null);
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [detailForm, setDetailForm] = useState({ assigneeUserId: '', status: '', dueDate: '' });
  const [form, setForm] = useState(() => {
    const start = new Date();
    const end = addMinutes(start, 60);
    return { type: 'personal', title: '', start: toDateTimeInput(start), end: toDateTimeInput(end), note: '', assigneeUserId: '', priority: 'medium', clientId: '', eventId: '', taskType: 'other' };
  });
  const [quickTodo, setQuickTodo] = useState(() => ({ title: '', start: toDateTimeInput(new Date()) }));
  const endpoint = departmentResourceEndpoints[`${config.key}:calendar`] || taskEndpointByPortal[config.key] || departmentResourceEndpoints[`${config.key}:tasks`];

  useEffect(() => {
    let cancelled = false;
    Promise.allSettled([
      getPortalResource('calendar/events', { forceRefresh: true }),
      getPortalResource('todos', { forceRefresh: true }),
    ]).then(([calendarResponse, todoResponse]) => {
      if (cancelled) return;
      setPersonalEvents(calendarResponse.status === 'fulfilled' ? asList(calendarResponse.value.data) : []);
      setTodos(todoResponse.status === 'fulfilled' ? asList(todoResponse.value.data?.items || todoResponse.value.data) : []);
    });
    return () => { cancelled = true; };
  }, []);

  async function loadTasks({ showLoading = true } = {}) {
    if (!endpoint) {
      setLoading(false);
      return;
    }
    if (showLoading) setLoading(true);
    setError('');
    try {
      const response = await getPortalResource(endpoint, { forceRefresh: !showLoading });
      setTasks(asList(response.data));
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      if (showLoading) setLoading(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    setLoading(Boolean(endpoint));
    setError('');
    if (!endpoint) {
      setLoading(false);
      return undefined;
    }

    getPortalResource(endpoint)
      .then((response) => {
        if (!cancelled) setTasks(asList(response.data));
      })
      .catch((requestError) => {
        if (!cancelled) setError(requestError.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [endpoint]);

  useEffect(() => {
    let cancelled = false;
    if (config.key !== 'admin') return undefined;

    getPortalResource('admin/users')
      .then((response) => {
        if (!cancelled) setUsers(asList(response.data).filter((entry) => !entry.disabled && entry.role !== 'super_admin'));
      })
      .catch(() => {
        if (!cancelled) setUsers([]);
      });

    return () => {
      cancelled = true;
    };
  }, [config.key]);

  useEffect(() => {
    let cancelled = false;
    if (config.key !== 'accountManagerAdmin') return undefined;

    Promise.allSettled([
      getPortalResource('account-manager-admin/team?pageSize=100'),
      getPortalResource('account-manager-admin/clients?pageSize=100'),
      getPortalResource('account-manager-admin/events?pageSize=100'),
    ]).then(([teamResponse, clientsResponse, eventsResponse]) => {
      if (cancelled) return;
      setUsers(teamResponse.status === 'fulfilled' ? asList(teamResponse.value.data) : []);
      setClients(clientsResponse.status === 'fulfilled' ? asList(clientsResponse.value.data) : []);
      setEvents(eventsResponse.status === 'fulfilled' ? asList(eventsResponse.value.data) : []);
    });

    return () => {
      cancelled = true;
    };
  }, [config.key]);

  useEffect(() => {
    if (form.type === 'task' && !form.assigneeUserId && users[0]?.id) {
      setForm((current) => ({ ...current, assigneeUserId: String(users[0].id) }));
    }
  }, [form.assigneeUserId, form.type, users]);

  useEffect(() => {
    if (form.type === 'task' && config.key === 'accountManagerAdmin' && !form.clientId && clients[0]?.id) {
      setForm((current) => ({ ...current, clientId: String(clients[0].id) }));
    }
  }, [clients, config.key, form.clientId, form.type]);

  const taskEvents = useMemo(
    () => tasks
      .map((task) => normalizeTaskEvent(task, user?.name))
      .filter(Boolean),
    [tasks, user]
  );

  const personalCalendarEvents = useMemo(() => personalEvents.map(normalizePersonalEvent).filter(Boolean), [personalEvents]);

  const todoCalendarEvents = useMemo(() => todos.map(normalizeTodoEvent).filter(Boolean), [todos]);

  const allEvents = useMemo(
    () => [...taskEvents, ...personalCalendarEvents, ...todoCalendarEvents].sort(sortEvents),
    [personalCalendarEvents, taskEvents, todoCalendarEvents]
  );

  const sharedEvents = useMemo(
    () => [...taskEvents].sort(sortEvents),
    [taskEvents]
  );

  const assignees = useMemo(() => {
    const map = new Map();
    taskEvents.forEach((event) => {
      map.set(event.assignee.id, {
        ...event.assignee,
        color: getAssigneeColor(event.assignee.id),
        count: (map.get(event.assignee.id)?.count || 0) + 1,
      });
    });
    if (personalCalendarEvents.length) {
      map.set('personal', { id: 'personal', name: 'My time', color: getAssigneeColor('personal'), count: personalCalendarEvents.length });
    }
    return [...map.values()].sort((left, right) => left.name.localeCompare(right.name));
  }, [personalCalendarEvents.length, taskEvents]);

  const visibleEvents = useMemo(() => {
    if (selectedAssignee === 'all') return allEvents;
    if (selectedAssignee === 'personal') return personalCalendarEvents;

    return sharedEvents.filter((event) => event.assignee.id === selectedAssignee);
  }, [allEvents, personalCalendarEvents, selectedAssignee, sharedEvents]);

  const calendarEvents = useMemo(() => visibleEvents.map((event) => {
    if (event.source === 'personal') return event;
    const start = toDate(event.start || event.date);
    const end = event.end ? toDate(event.end) : addMinutes(start, 60);
    return { ...event, start, end, allDay: Boolean(event.allDay) };
  }), [visibleEvents]);

  const todayKey = toDateKey(new Date());
  const upcoming = visibleEvents.filter((event) => event.dateKey >= todayKey).slice(0, 6);
  const todoItems = useMemo(() => (
    visibleEvents
      .map((event) => ({ ...event, completed: ['completed', 'approved', 'done'].includes(event.status) }))
      .sort((left, right) => Number(left.completed) - Number(right.completed) || sortEvents(left, right))
      .slice(0, 12)
  ), [visibleEvents]);
  const openTodoCount = todoItems.filter((event) => !event.completed).length;

  async function addPlannerEvent(event) {
    event.preventDefault();
    const start = toDate(form.start);
    const end = toDate(form.end) || addMinutes(start, 60);
    const dateKey = toDateKey(start);
    if (!form.title.trim() || !dateKey) return;
    setSaving(true);
    setMoveMessage('');

    if (form.type === 'task' && config.key === 'accountManagerAdmin') {
      if (!form.assigneeUserId) {
        setMoveMessage('Choose an employee before assigning the task.');
        setSaving(false);
        return;
      }
      if (!form.clientId) {
        setMoveMessage('Choose a client before assigning the task.');
        setSaving(false);
        return;
      }

      try {
        await postPortalResource('account-manager-admin/tasks', {
          title: form.title.trim(),
          instructions: form.note.trim() || form.title.trim(),
          taskType: form.taskType || 'other',
          clientId: form.clientId,
          eventId: form.eventId || null,
          assigneeUserId: form.assigneeUserId,
          priority: form.priority === 'medium' ? 'normal' : form.priority,
          status: 'assigned',
          dueDate: dateKey,
        });
        setMoveMessage('Task assigned.');
        await loadTasks({ showLoading: false });
        setCreateDialogOpen(false);
      } catch (requestError) {
        setMoveMessage(requestError.message || 'Could not assign task.');
      } finally {
        setSaving(false);
      }

      setForm((current) => ({ ...current, title: '', note: '', start: form.start, end: form.end }));
      return;
    }

    if (form.type === 'task' && config.key === 'admin') {
      if (!form.assigneeUserId) {
        setMoveMessage('Choose an employee before assigning the task.');
        setSaving(false);
        return;
      }

      try {
        await postPortalResource('admin/tasks', {
          title: form.title.trim(),
          description: form.note.trim(),
          assigneeUserId: form.assigneeUserId,
          priority: form.priority,
          status: 'open',
          dueDate: dateKey,
          deadline: dateKey,
          startAt: start.toISOString(),
          endAt: (end > start ? end : addMinutes(start, 60)).toISOString(),
        });
        setMoveMessage('Task assigned.');
        await loadTasks({ showLoading: false });
        setCreateDialogOpen(false);
      } catch (requestError) {
        setMoveMessage(requestError.message || 'Could not assign task.');
      } finally {
        setSaving(false);
      }

      setForm((current) => ({ ...current, title: '', note: '', start: form.start, end: form.end }));
      return;
    }

    try {
      const response = await postPortalResource('calendar/events', {
        title: form.title.trim(), description: form.note.trim(), startsAt: start.toISOString(),
        endsAt: (end > start ? end : addMinutes(start, 60)).toISOString(), allDay: false,
      });
      setPersonalEvents((current) => [...current, response.data]);
      setForm((current) => ({ ...current, title: '', note: '', start: form.start, end: form.end }));
      setSelectedAssignee('personal');
      setCreateDialogOpen(false);
    } catch (requestError) {
      setMoveMessage(requestError.message || 'Could not create calendar event.');
    } finally { setSaving(false); }
  }

  async function addQuickTodo(event) {
    event.preventDefault();
    const start = toDate(quickTodo.start);
    if (!quickTodo.title.trim() || !start) return;
    try {
      const response = await postPortalResource('todos', { title: quickTodo.title.trim(), dueAt: start.toISOString() });
      setTodos((current) => [...current, response.data]);
      setQuickTodo({ title: '', start: quickTodo.start });
      setSelectedAssignee('personal');
    } catch (requestError) { setMoveMessage(requestError.message || 'Could not add to-do.'); }
  }

  async function removePersonalEvent(eventId) {
    const [kind, id] = String(eventId).split('-', 2);
    try {
      await deletePortalResource(kind === 'todo' ? `todos/${encodeURIComponent(id)}` : `calendar/events/${encodeURIComponent(id)}`);
      if (kind === 'todo') setTodos((current) => current.filter((item) => String(item.id) !== id));
      else setPersonalEvents((current) => current.filter((item) => String(item.id) !== id));
    } catch (requestError) { setMoveMessage(requestError.message || 'Could not remove item.'); }
  }

  async function toggleTodo(eventId) {
    if (!String(eventId).startsWith('todo-')) return;
    const id = String(eventId).slice(5);
    const todo = todos.find((item) => String(item.id) === id);
    if (!todo) return;
    const status = String(todo.status).toUpperCase() === 'DONE' ? 'PENDING' : 'DONE';
    try {
      const response = await patchPortalResource(`todos/${encodeURIComponent(id)}`, { status });
      setTodos((current) => current.map((item) => String(item.id) === id ? response.data : item));
    } catch (requestError) { setMoveMessage(requestError.message || 'Could not update to-do.'); }
  }

  function updateTaskDate(taskId, dateKey, start, end) {
    setTasks((currentTasks) => currentTasks.map((task) => {
      if (String(getTaskId(task)) !== String(taskId)) return task;
      const fields = getTaskDateFields(task);
      const datePatch = fields.length
        ? Object.fromEntries(fields.map((field) => [field, dateKey]))
        : { dueDate: dateKey, deadline: dateKey };
      return {
        ...task,
        ...datePatch,
        startAt: start?.toISOString(),
        endAt: (end && end > start ? end : addMinutes(start, 60))?.toISOString(),
      };
    }));
  }

  async function persistTaskDate(taskId, dateKey, start, end) {
    const updateConfig = taskUpdateByPortal[config.key];
    if (!updateConfig) {
      setMoveMessage('Moved on this calendar. This role does not have a task deadline update route yet.');
      return;
    }

    await patchPortalResource(updateConfig.path(taskId), updateConfig.payload({ dateKey, start, end }));
    setMoveMessage('Task date updated.');
  }

  async function updatePersonalEventTime(eventId, start, end) {
    const dateKey = toDateKey(start);
    const id = String(eventId).slice('personal-'.length);
    const response = await patchPortalResource(`calendar/events/${encodeURIComponent(id)}`, {
      startsAt: start.toISOString(), endsAt: (end || addMinutes(start, 60)).toISOString(), allDay: false,
    });
    setPersonalEvents((current) => current.map((item) => String(item.id) === id ? response.data : item));
    return dateKey;
  }

  async function moveEvent(eventId, start, end) {
    const event = allEvents.find((item) => item.id === eventId);
    const dateKey = toDateKey(start);
    if (!event || !dateKey) return;
    setMoveMessage('');

    if (event.source === 'personal') {
      try { await updatePersonalEventTime(eventId, start, end); setMoveMessage('Personal block moved.'); }
      catch (requestError) { setMoveMessage(requestError.message || 'Could not move calendar event.'); }
      return;
    }

    const previousTasks = tasks;
    updateTaskDate(event.entityId, dateKey, start, end);
    try {
      await persistTaskDate(event.entityId, dateKey, start, end);
    } catch (requestError) {
      setTasks(previousTasks);
      setMoveMessage(requestError.message || 'Could not move task.');
    }
  }

  function handleEventDrop({ event, start }) {
    setCalendarDate(start);
    void moveEvent(event.id, start, event.end);
  }

  function handleEventResize({ event, start, end }) {
    if (event.source === 'personal') {
      void updatePersonalEventTime(event.id, start, end)
        .then(() => setMoveMessage('Personal block resized.'))
        .catch((requestError) => setMoveMessage(requestError.message || 'Could not resize calendar event.'));
      return;
    }

    void moveEvent(event.id, start, end);
  }

  function handleSelectSlot({ start, end }) {
    const nextEnd = end && end > start && !isAllDayRange(start, end) ? end : addMinutes(start, 60);
    setForm((current) => ({ ...current, start: toDateTimeInput(start), end: toDateTimeInput(nextEnd) }));
    setQuickTodo((current) => ({ ...current, start: toDateTimeInput(start) }));
    setSelectedEvent(null);
    setCreateDialogOpen(true);
  }

  function openCreateDialog() {
    const start = new Date();
    const end = addMinutes(start, 60);
    setForm((current) => ({ ...current, type: ['admin', 'accountManagerAdmin'].includes(config.key) ? current.type : 'personal', start: toDateTimeInput(start), end: toDateTimeInput(end) }));
    setSelectedEvent(null);
    setCreateDialogOpen(true);
  }

  function openEventDetails(calendarEvent) {
    setSelectedEvent(calendarEvent);
    setDetailForm({
      assigneeUserId: String(calendarEvent.raw?.assigneeUserId || calendarEvent.raw?.assignedTo || ''),
      status: calendarEvent.raw?.status || '',
      dueDate: calendarEvent.dateKey || '',
    });
  }

  async function saveTaskDetails(event) {
    event.preventDefault();
    if (!selectedEvent || selectedEvent.source !== 'task' || config.key !== 'admin') return;
    setSaving(true);
    setMoveMessage('');

    try {
      const payload = {
        dueDate: detailForm.dueDate,
        deadline: detailForm.dueDate,
        status: detailForm.status || selectedEvent.raw?.status || 'open',
      };
      if (detailForm.assigneeUserId) payload.assigneeUserId = detailForm.assigneeUserId;

      await patchPortalResource(`admin/tasks/${encodeURIComponent(selectedEvent.entityId)}`, payload);
      setMoveMessage('Task details updated.');
      await loadTasks({ showLoading: false });
      setSelectedEvent(null);
    } catch (requestError) {
      setMoveMessage(requestError.message || 'Could not update task.');
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <LoadingState label={`Loading ${title}`} />;

  return (
    <section className="portal-page calendar-page">
      <div className="portal-page__intro portal-page__intro--glass calendar-hero">
        <div>
          <p className="eyebrow">{config.title}</p>
          <h2>{title}</h2>
        </div>
        <div className="calendar-hero__stats">
          <span><strong>{taskEvents.length}</strong> assigned tasks</span>
          <span><strong>{personalCalendarEvents.length}</strong> private blocks</span>
          <span><strong>{assignees.length}</strong> people</span>
        </div>
      </div>

      {error ? <EmptyState title="Task calendar could not load" message={error} /> : null}

      <div className="calendar-layout">
        <aside className="calendar-sidebar portal-panel" aria-label="Calendar filters">
          <div className="calendar-section-heading">
            <span>Employees</span>
            <strong>{assignees.length}</strong>
          </div>
          <button className={`calendar-person ${selectedAssignee === 'all' ? 'calendar-person--active' : ''}`} type="button" onClick={() => setSelectedAssignee('all')}>
            <span className="calendar-person__avatar">All</span>
            <span><strong>Everyone</strong><small>{allEvents.length} calendar items</small></span>
          </button>
          {assignees.map((assignee) => (
            <button className={`calendar-person ${selectedAssignee === assignee.id ? 'calendar-person--active' : ''}`} type="button" key={assignee.id} onClick={() => setSelectedAssignee(assignee.id)}>
              <span className="calendar-person__avatar" style={{ '--calendar-person-color': assignee.color }}>{assignee.name.slice(0, 2).toUpperCase()}</span>
              <span><strong>{assignee.name}</strong><small>{assignee.count} items</small></span>
            </button>
          ))}

          <div className="calendar-create-panel">
            <button className="primary-button calendar-create-button" type="button" onClick={openCreateDialog}>Create</button>
            <p>Select time on the calendar to create an item. Every employee has their own reminders here.</p>
          </div>
        </aside>

        <div className="calendar-main">
          <section className="calendar-big-shell portal-panel" aria-label="Interactive calendar">
            <div className="calendar-big-heading">
              <div>
                <span>Schedule</span>
                <p>Switch views, select a date, or drag an item to reschedule it.</p>
              </div>
              <strong>{calendarEvents.length} items</strong>
            </div>
            {moveMessage ? <p className="calendar-move-message" role="status">{moveMessage}</p> : null}
            <DragAndDropCalendar
              localizer={calendarLocalizer}
              culture="en-US"
              date={calendarDate}
              view={calendarView}
              views={calendarViews}
              events={calendarEvents}
              startAccessor="start"
              endAccessor="end"
              allDayAccessor="allDay"
              titleAccessor="title"
              onNavigate={setCalendarDate}
              onView={setCalendarView}
              onEventDrop={handleEventDrop}
              onEventResize={handleEventResize}
              onSelectEvent={openEventDetails}
              onSelectSlot={handleSelectSlot}
              draggableAccessor={() => true}
              resizable
              selectable
              popup
              step={30}
              timeslots={2}
              scrollToTime={new Date(1970, 0, 1, 8)}
              eventPropGetter={(calendarEvent) => {
                const color = getEventColor(calendarEvent);
                const start = toDate(calendarEvent.start);
                const end = toDate(calendarEvent.end);
                const durationMinutes = start && end ? (end.getTime() - start.getTime()) / 60000 : 0;
                const sizeClass = durationMinutes && durationMinutes <= 30 ? 'calendar-event--compact' : 'calendar-event--roomy';
                return {
                  className: `calendar-event--${calendarEvent.tone} ${sizeClass}`,
                  style: {
                    backgroundColor: color,
                    borderInlineStart: `4px solid ${color}`,
                  },
                };
              }}
              components={{
                event: (eventProps) => <CalendarEvent {...eventProps} onRemove={removePersonalEvent} />,
              }}
              messages={{ showMore: (count) => `+${count} more` }}
              min={new Date(1970, 0, 1, 0)}
              max={new Date(1970, 0, 1, 23, 59)}
            />
          </section>
        </div>

        <aside className="calendar-agenda portal-panel" aria-label="To-do list">
          <div className="calendar-section-heading">
            <span>Tasks</span>
            <strong>{openTodoCount}</strong>
          </div>
          <form className="calendar-todo-form" onSubmit={addQuickTodo}>
            <label>
              <span>Task</span>
              <input value={quickTodo.title} onChange={(event) => setQuickTodo({ ...quickTodo, title: event.target.value })} placeholder="Add a task" />
            </label>
            <label>
              <span>When</span>
              <input type="datetime-local" value={quickTodo.start} onChange={(event) => setQuickTodo({ ...quickTodo, start: event.target.value })} />
            </label>
            <button className="primary-button" type="submit">Add task</button>
          </form>
          {!todoItems.length ? (
            <EmptyState title="No to-do items" message="Assigned tasks and personal to-dos will appear here." />
          ) : todoItems.map((event) => (
            <article className={`calendar-agenda-item calendar-agenda-item--${event.tone} ${event.completed ? 'calendar-agenda-item--complete' : ''}`} key={event.id} style={{ '--calendar-item-color': getEventColor(event) }}>
              <label className="calendar-todo-check">
                <input type="checkbox" checked={event.completed} onChange={() => toggleTodo(event.id)} />
                <span>
                  <time dateTime={event.dateKey}>{formatDateTimeRange(event, locale)}</time>
                  <strong>{event.title}</strong>
                  <small>{event.assignee.name}{event.meta ? ` / ${event.meta}` : ''}</small>
                </span>
              </label>
              {['personal', 'todo'].includes(event.source) ? <button className="calendar-todo-remove" type="button" onClick={() => removePersonalEvent(event.id)} aria-label={`Remove ${event.title}`}>x</button> : null}
            </article>
          ))}
          {upcoming.length ? (
            <div className="calendar-upcoming-summary">
              <span>Upcoming</span>
              <strong>{upcoming.length}</strong>
            </div>
          ) : null}
        </aside>
      </div>

      {createDialogOpen ? (
        <div className="calendar-detail-backdrop" role="presentation" onMouseDown={() => setCreateDialogOpen(false)}>
          <section
            className="calendar-detail-modal calendar-create-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Create calendar item"
            style={{
              '--calendar-create-accent': form.type === 'task' ? calendarTypeColors.task : calendarTypeColors.event,
              '--calendar-create-ink': form.type === 'task' ? '#1f2937' : '#ffffff',
            }}
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="calendar-create-modal__bar">
              <span aria-hidden="true">-</span>
              <button className="calendar-modal-close" type="button" onClick={() => setCreateDialogOpen(false)} aria-label="Close create item">x</button>
            </div>
            <form className="calendar-create-form" onSubmit={addPlannerEvent}>
              <input className="calendar-create-title" autoFocus value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} placeholder="Add title" />
              {['admin', 'accountManagerAdmin'].includes(config.key) ? (
                <div className="calendar-create-tabs" role="tablist" aria-label="Calendar item type">
                  <button className={form.type === 'personal' ? 'calendar-create-tab calendar-create-tab--event calendar-create-tab--active' : 'calendar-create-tab calendar-create-tab--event'} type="button" onClick={() => setForm({ ...form, type: 'personal' })}>Event</button>
                  <button className={form.type === 'task' ? 'calendar-create-tab calendar-create-tab--task calendar-create-tab--active' : 'calendar-create-tab calendar-create-tab--task'} type="button" onClick={() => setForm({ ...form, type: 'task' })}>Task</button>
                </div>
              ) : (
                <div className="calendar-create-tabs" role="tablist" aria-label="Calendar item type">
                  <button className="calendar-create-tab calendar-create-tab--event calendar-create-tab--active" type="button">Event</button>
                  <button className="calendar-create-tab calendar-create-tab--task" type="button" disabled>Task</button>
                </div>
              )}
              <div className="calendar-create-row calendar-create-row--time">
                <span className="calendar-create-icon" aria-hidden="true">o</span>
                <label>
                  <span>Start</span>
                  <input type="datetime-local" value={form.start} onChange={(event) => setForm({ ...form, start: event.target.value })} />
                </label>
                {form.type !== 'task' ? (
                  <label>
                    <span>End</span>
                    <input type="datetime-local" value={form.end} onChange={(event) => setForm({ ...form, end: event.target.value })} />
                  </label>
                ) : null}
              </div>
              {config.key === 'admin' && form.type === 'task' ? (
                <label className="calendar-create-row">
                  <span className="calendar-create-icon" aria-hidden="true">+</span>
                  <span>Assign To</span>
                  <select required value={form.assigneeUserId} onChange={(event) => setForm({ ...form, assigneeUserId: event.target.value })}>
                    <option value="">Choose employee</option>
                    {users.map((employee) => <option key={employee.id} value={employee.id}>{employee.name} / {employee.role}</option>)}
                  </select>
                </label>
              ) : null}
              {config.key === 'accountManagerAdmin' && form.type === 'task' ? (
                <>
                  <label className="calendar-create-row">
                    <span className="calendar-create-icon" aria-hidden="true">+</span>
                    <span>Assign To</span>
                    <select required value={form.assigneeUserId} onChange={(event) => setForm({ ...form, assigneeUserId: event.target.value })}>
                      <option value="">Choose account manager</option>
                      {users.map((employee) => <option key={employee.id} value={employee.id}>{employee.name} / {String(employee.state || employee.role || 'account_manager').replaceAll('_', ' ')}</option>)}
                    </select>
                  </label>
                  <label className="calendar-create-row">
                    <span className="calendar-create-icon" aria-hidden="true">#</span>
                    <span>Client</span>
                    <select required value={form.clientId} onChange={(event) => setForm({ ...form, clientId: event.target.value, eventId: '' })}>
                      <option value="">Choose client</option>
                      {clients.map((client) => <option key={client.id} value={client.id}>{client.name}</option>)}
                    </select>
                  </label>
                  <label className="calendar-create-row">
                    <span className="calendar-create-icon" aria-hidden="true">@</span>
                    <span>Event</span>
                    <select value={form.eventId} onChange={(event) => setForm({ ...form, eventId: event.target.value })}>
                      <option value="">No event</option>
                      {events
                        .filter((item) => !form.clientId || String(item.clientId) === String(form.clientId))
                        .map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                    </select>
                  </label>
                  <label className="calendar-create-row">
                    <span className="calendar-create-icon" aria-hidden="true">*</span>
                    <span>Task Type</span>
                    <select value={form.taskType} onChange={(event) => setForm({ ...form, taskType: event.target.value })}>
                      {['client_follow_up', 'create_event_brief', 'upload_photographer_images', 'create_studio_request', 'provide_missing_information', 'review_published_package', 'request_media_update', 'prepare_proposal', 'client_delivery', 'photographer_follow_up', 'internal_coordination', 'other'].map((value) => <option value={value} key={value}>{value.replaceAll('_', ' ')}</option>)}
                    </select>
                  </label>
                </>
              ) : null}
              {form.type === 'task' ? (
                <label className="calendar-create-row">
                  <span className="calendar-create-icon" aria-hidden="true">!</span>
                  <span>Priority</span>
                  <select value={form.priority} onChange={(event) => setForm({ ...form, priority: event.target.value })}>
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                  </select>
                </label>
              ) : null}
              <label className="calendar-create-row calendar-create-form__wide">
                <span className="calendar-create-icon" aria-hidden="true">=</span>
                <span>Note</span>
                <textarea value={form.note} onChange={(event) => setForm({ ...form, note: event.target.value })} placeholder="Optional note" />
              </label>
              <div className="calendar-create-footer">
                <span>{user?.name || 'My calendar'}</span>
                <button className="primary-button" type="submit" disabled={saving}>{saving ? 'Saving...' : form.type === 'task' ? 'Save task' : 'Save'}</button>
              </div>
            </form>
          </section>
        </div>
      ) : null}

      {selectedEvent ? (
        <div className="calendar-detail-backdrop" role="presentation" onMouseDown={() => setSelectedEvent(null)}>
          <section className="calendar-detail-modal" role="dialog" aria-modal="true" aria-label={`${selectedEvent.title} details`} onMouseDown={(event) => event.stopPropagation()}>
            <div className="calendar-detail-header">
              <div>
                <p className="eyebrow">{selectedEvent.source === 'task' ? 'Task Details' : 'Reminder Details'}</p>
                <h3>{selectedEvent.title}</h3>
              </div>
              <button className="calendar-modal-close" type="button" onClick={() => setSelectedEvent(null)} aria-label="Close details">x</button>
            </div>
            <dl className="calendar-detail-list">
              <div><dt>When</dt><dd>{formatDateTimeRange(selectedEvent, locale)}</dd></div>
              <div><dt>Assigned</dt><dd>{selectedEvent.assignee?.name || 'Unassigned'}</dd></div>
              {selectedEvent.status ? <div><dt>Status</dt><dd>{selectedEvent.status.replaceAll('_', ' ')}</dd></div> : null}
              {selectedEvent.meta ? <div><dt>Department</dt><dd>{selectedEvent.meta}</dd></div> : null}
              {selectedEvent.description ? <div><dt>Details</dt><dd>{selectedEvent.description}</dd></div> : null}
            </dl>
            {selectedEvent.source === 'task' && config.key === 'admin' ? (
              <form className="calendar-detail-form" onSubmit={saveTaskDetails}>
                <label>
                  <span>Assign To</span>
                  <select value={detailForm.assigneeUserId} onChange={(event) => setDetailForm({ ...detailForm, assigneeUserId: event.target.value })}>
                    <option value="">Unassigned</option>
                    {users.map((employee) => <option key={employee.id} value={employee.id}>{employee.name} / {employee.role}</option>)}
                  </select>
                </label>
                <label>
                  <span>Due Date</span>
                  <input type="date" value={detailForm.dueDate} onChange={(event) => setDetailForm({ ...detailForm, dueDate: event.target.value })} />
                </label>
                <label>
                  <span>Status</span>
                  <select value={detailForm.status} onChange={(event) => setDetailForm({ ...detailForm, status: event.target.value })}>
                    <option value="open">Open</option>
                    <option value="in_progress">In progress</option>
                    <option value="completed">Completed</option>
                  </select>
                </label>
                <button className="primary-button" type="submit" disabled={saving}>{saving ? 'Saving...' : 'Save task'}</button>
              </form>
            ) : null}
          </section>
        </div>
      ) : null}
    </section>
  );
}
