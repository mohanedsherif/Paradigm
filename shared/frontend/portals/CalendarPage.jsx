import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../auth/AuthProvider.jsx';
import { EmptyState } from '../components/shared/EmptyState.jsx';
import { LoadingState } from '../components/shared/LoadingState.jsx';
import { getPortalResource, patchPortalResource } from '../services/api.js';
import { departmentResourceEndpoints } from '@departments/registry.js';

const taskEndpointByPortal = {
  studio: 'studio/tasks',
  studioAdmin: 'studio-admin/tasks',
  manager: 'manager/tasks',
  marketing: 'marketing/tasks',
  accountManager: 'account-manager/tasks',
  accountManagerAdmin: 'account-manager-admin/tasks',
  admin: 'admin/tasks',
};

const taskUpdateByPortal = {
  studioAdmin: {
    path: (taskId) => `studio-admin/tasks/${encodeURIComponent(taskId)}`,
    payload: (dateKey) => ({ deadline: dateKey, dueDate: dateKey }),
  },
  manager: {
    path: (taskId) => `manager/tasks/${encodeURIComponent(taskId)}`,
    payload: (dateKey) => ({ deadline: dateKey, dueDate: dateKey }),
  },
  accountManager: {
    path: (taskId) => `account-manager/tasks/${encodeURIComponent(taskId)}`,
    payload: (dateKey) => ({ dueDate: dateKey }),
  },
  accountManagerAdmin: {
    path: (taskId) => `account-manager-admin/tasks/${encodeURIComponent(taskId)}`,
    payload: (dateKey) => ({ dueDate: dateKey }),
  },
  admin: {
    path: (taskId) => `admin/tasks/${encodeURIComponent(taskId)}`,
    payload: (dateKey) => ({ deadline: dateKey, dueDate: dateKey }),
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

function formatDate(value, locale) {
  const date = toDate(value);
  if (!date) return 'No date';
  return new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', year: 'numeric' }).format(date);
}

function addDays(date, count) {
  const next = new Date(date);
  next.setDate(next.getDate() + count);
  return next;
}

function startOfMonth(date) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function endOfMonth(date) {
  return new Date(date.getFullYear(), date.getMonth() + 1, 0);
}

function getCalendarDays(monthDate) {
  const first = startOfMonth(monthDate);
  const last = endOfMonth(monthDate);
  const start = addDays(first, -first.getDay());
  const end = addDays(last, 6 - last.getDay());
  const days = [];
  for (let day = start; day <= end; day = addDays(day, 1)) {
    days.push(new Date(day));
  }
  return days;
}

function getTaskDate(task) {
  return task.deadline || task.dueDate || task.due_date || task.uploadDeadline || task.eventDate || task.startDate || task.createdAt || task.created_at;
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

function isTaskAssignedToCurrentUser(task, user) {
  if (!task || !user) return false;
  const userId = String(user.id ?? '');
  const role = String(user.role ?? '');
  const candidateUserIds = [
    task.assigneeUserId,
    task.assignedTo,
    task.assignedEmployeeId,
    task.accountManagerId,
    task.ownerId,
    task.ownerUserId,
    task.responsible?.id,
  ].filter((value) => value !== undefined && value !== null && value !== '');

  if (userId && candidateUserIds.some((value) => String(value) === userId)) return true;

  const candidateRoles = [
    task.assigneeRole,
    task.role,
    task.ownerRole,
    task.responsible?.role,
  ].filter(Boolean);

  return Boolean(role && candidateRoles.some((value) => String(value) === role));
}

function normalizeTaskEvent(task, fallbackName) {
  const date = getTaskDate(task);
  const dateKey = toDateKey(date);
  if (!dateKey) return null;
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
    assignee,
    status,
    tone: task.overdue ? 'urgent' : statusTone[status] || 'active',
    meta: task.departmentLabel || task.department || task.priority || '',
  };
}

function personalStorageKey(user, config) {
  return `paradigm.calendar.${config.key}.${user?.id || user?.email || 'guest'}`;
}

function todoStorageKey(user, config) {
  return `paradigm.calendar.todos.${config.key}.${user?.id || user?.email || 'guest'}`;
}

function sortEvents(left, right) {
  return new Date(left.date) - new Date(right.date) || left.title.localeCompare(right.title);
}

export function CalendarPage({ config, title = 'Calendar' }) {
  const { user } = useAuth();
  const locale = navigator.language || 'en-US';
  const [monthDate, setMonthDate] = useState(() => startOfMonth(new Date()));
  const [selectedAssignee, setSelectedAssignee] = useState('all');
  const [tasks, setTasks] = useState([]);
  const [personalEvents, setPersonalEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [draggedEventId, setDraggedEventId] = useState('');
  const [dropTargetDate, setDropTargetDate] = useState('');
  const [moveMessage, setMoveMessage] = useState('');
  const [form, setForm] = useState({ title: '', date: toDateKey(new Date()), note: '' });
  const [quickTodo, setQuickTodo] = useState({ title: '', date: toDateKey(new Date()) });
  const [completedTodoIds, setCompletedTodoIds] = useState([]);
  const storageKey = useMemo(() => personalStorageKey(user, config), [config, user]);
  const todoKey = useMemo(() => todoStorageKey(user, config), [config, user]);
  const endpoint = departmentResourceEndpoints[`${config.key}:calendar`] || taskEndpointByPortal[config.key] || departmentResourceEndpoints[`${config.key}:tasks`];

  useEffect(() => {
    try {
      setPersonalEvents(JSON.parse(window.localStorage.getItem(storageKey) || '[]'));
    } catch {
      setPersonalEvents([]);
    }
  }, [storageKey]);

  useEffect(() => {
    try {
      setCompletedTodoIds(JSON.parse(window.localStorage.getItem(todoKey) || '[]'));
    } catch {
      setCompletedTodoIds([]);
    }
  }, [todoKey]);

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

  const taskEvents = useMemo(
    () => tasks
      .filter((task) => isTaskAssignedToCurrentUser(task, user))
      .map((task) => normalizeTaskEvent(task, user?.name))
      .filter(Boolean),
    [tasks, user]
  );

  const personalCalendarEvents = useMemo(() => personalEvents.map((event) => ({
    ...event,
    id: `personal-${event.id}`,
    source: 'personal',
    dateKey: toDateKey(event.date),
    assignee: { id: 'personal', name: 'My time' },
    tone: 'personal',
  })).filter((event) => event.dateKey), [personalEvents]);

  const allEvents = useMemo(
    () => [...taskEvents, ...personalCalendarEvents].sort(sortEvents),
    [personalCalendarEvents, taskEvents]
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
        count: (map.get(event.assignee.id)?.count || 0) + 1,
      });
    });
    if (personalCalendarEvents.length) {
      map.set('personal', { id: 'personal', name: 'My time', count: personalCalendarEvents.length });
    }
    return [...map.values()].sort((left, right) => left.name.localeCompare(right.name));
  }, [personalCalendarEvents.length, taskEvents]);

  const visibleEvents = useMemo(() => {
    if (selectedAssignee === 'all') return sharedEvents;
    if (selectedAssignee === 'personal') return personalCalendarEvents;

    return sharedEvents.filter((event) => event.assignee.id === selectedAssignee);
  }, [personalCalendarEvents, selectedAssignee, sharedEvents]);

  const eventsByDate = useMemo(() => visibleEvents.reduce((map, event) => {
    map[event.dateKey] ||= [];
    map[event.dateKey].push(event);
    return map;
  }, {}), [visibleEvents]);

  const monthDays = useMemo(() => getCalendarDays(monthDate), [monthDate]);
  const todayKey = toDateKey(new Date());
  const monthLabel = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(monthDate);
  const upcoming = visibleEvents.filter((event) => event.dateKey >= todayKey).slice(0, 6);
  const completedTodoSet = useMemo(() => new Set(completedTodoIds), [completedTodoIds]);
  const todoItems = useMemo(() => (
    visibleEvents
      .map((event) => ({ ...event, completed: completedTodoSet.has(event.id) || ['completed', 'approved'].includes(event.status) }))
      .sort((left, right) => Number(left.completed) - Number(right.completed) || sortEvents(left, right))
      .slice(0, 12)
  ), [completedTodoSet, visibleEvents]);
  const openTodoCount = todoItems.filter((event) => !event.completed).length;

  function savePersonalEvents(nextEvents) {
    setPersonalEvents(nextEvents);
    window.localStorage.setItem(storageKey, JSON.stringify(nextEvents));
  }

  function saveCompletedTodoIds(nextIds) {
    setCompletedTodoIds(nextIds);
    window.localStorage.setItem(todoKey, JSON.stringify(nextIds));
  }

  function addPersonalEvent(event) {
    event.preventDefault();
    if (!form.title.trim() || !toDateKey(form.date)) return;
    savePersonalEvents([
      ...personalEvents,
      {
        id: `${Date.now()}`,
        title: form.title.trim(),
        description: form.note.trim(),
        date: form.date,
      },
    ]);
    setForm({ title: '', date: form.date, note: '' });
    setSelectedAssignee('personal');
  }

  function addQuickTodo(event) {
    event.preventDefault();
    if (!quickTodo.title.trim() || !toDateKey(quickTodo.date)) return;
    savePersonalEvents([
      ...personalEvents,
      {
        id: `${Date.now()}`,
        title: quickTodo.title.trim(),
        description: '',
        date: quickTodo.date,
      },
    ]);
    setQuickTodo({ title: '', date: quickTodo.date });
    setSelectedAssignee('personal');
  }

  function removePersonalEvent(eventId) {
    savePersonalEvents(personalEvents.filter((event) => `personal-${event.id}` !== eventId));
    saveCompletedTodoIds(completedTodoIds.filter((id) => id !== eventId));
  }

  function toggleTodo(eventId) {
    saveCompletedTodoIds(
      completedTodoSet.has(eventId)
        ? completedTodoIds.filter((id) => id !== eventId)
        : [...completedTodoIds, eventId]
    );
  }

  function updateTaskDate(taskId, dateKey) {
    setTasks((currentTasks) => currentTasks.map((task) => {
      if (String(getTaskId(task)) !== String(taskId)) return task;
      const fields = getTaskDateFields(task);
      const datePatch = fields.length
        ? Object.fromEntries(fields.map((field) => [field, dateKey]))
        : { dueDate: dateKey, deadline: dateKey };
      return { ...task, ...datePatch };
    }));
  }

  async function persistTaskDate(taskId, dateKey) {
    const updateConfig = taskUpdateByPortal[config.key];
    if (!updateConfig) {
      setMoveMessage('Moved on this calendar. This role does not have a task deadline update route yet.');
      return;
    }

    await patchPortalResource(updateConfig.path(taskId), updateConfig.payload(dateKey));
    setMoveMessage('Task date updated.');
  }

  async function moveEvent(eventId, dateKey) {
    const event = allEvents.find((item) => item.id === eventId);
    if (!event || !dateKey || event.dateKey === dateKey) return;
    setMoveMessage('');

    if (event.source === 'personal') {
      savePersonalEvents(personalEvents.map((item) => (
        `personal-${item.id}` === eventId ? { ...item, date: dateKey } : item
      )));
      setMoveMessage('Personal block moved.');
      return;
    }

    const previousTasks = tasks;
    updateTaskDate(event.entityId, dateKey);
    try {
      await persistTaskDate(event.entityId, dateKey);
    } catch (requestError) {
      setTasks(previousTasks);
      setMoveMessage(requestError.message || 'Could not move task.');
    }
  }

  function handleDragStart(event, calendarEvent) {
    setDraggedEventId(calendarEvent.id);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', calendarEvent.id);
  }

  function handleDragEnd() {
    setDraggedEventId('');
    setDropTargetDate('');
  }

  function handleDragOver(event, dateKey) {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    setDropTargetDate(dateKey);
  }

  function handleDrop(event, dateKey) {
    event.preventDefault();
    const eventId = event.dataTransfer.getData('text/plain') || draggedEventId;
    setDraggedEventId('');
    setDropTargetDate('');
    void moveEvent(eventId, dateKey);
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
            <span><strong>Everyone</strong><small>{sharedEvents.length} shared items</small></span>
          </button>
          {assignees.map((assignee) => (
            <button className={`calendar-person ${selectedAssignee === assignee.id ? 'calendar-person--active' : ''}`} type="button" key={assignee.id} onClick={() => setSelectedAssignee(assignee.id)}>
              <span className="calendar-person__avatar">{assignee.name.slice(0, 2).toUpperCase()}</span>
              <span><strong>{assignee.name}</strong><small>{assignee.count} items</small></span>
            </button>
          ))}

          <form className="calendar-personal-form" onSubmit={addPersonalEvent}>
            <div className="calendar-section-heading">
              <span>My Private Time</span>
              <strong>+</strong>
            </div>
            <label>
              <span>Title</span>
              <input value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} placeholder="Focus block or meeting" />
            </label>
            <label>
              <span>Date</span>
              <input type="date" value={form.date} onChange={(event) => setForm({ ...form, date: event.target.value })} />
            </label>
            <label>
              <span>Note</span>
              <textarea value={form.note} onChange={(event) => setForm({ ...form, note: event.target.value })} placeholder="Optional note" />
            </label>
            <button className="primary-button" type="submit">Add to calendar</button>
          </form>
        </aside>

        <div className="calendar-main">
          <section className="portal-panel calendar-toolbar">
            <button type="button" onClick={() => setMonthDate(startOfMonth(addDays(monthDate, -1)))} aria-label="Previous month">
              <svg aria-hidden="true" viewBox="0 0 24 24"><path d="m15 6-6 6 6 6" /></svg>
            </button>
            <div>
              <h3>{monthLabel}</h3>
              <p>Drag a task or personal block onto another day.</p>
              {moveMessage ? <small>{moveMessage}</small> : null}
            </div>
            <button type="button" onClick={() => setMonthDate(startOfMonth(addDays(endOfMonth(monthDate), 1)))} aria-label="Next month">
              <svg aria-hidden="true" viewBox="0 0 24 24"><path d="m9 6 6 6-6 6" /></svg>
            </button>
          </section>

          <section className="calendar-grid portal-panel" aria-label={`${monthLabel} calendar`}>
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => <div className="calendar-weekday" key={day}>{day}</div>)}
            {monthDays.map((day) => {
              const dateKey = toDateKey(day);
              const dayEvents = eventsByDate[dateKey] || [];
              const outside = day.getMonth() !== monthDate.getMonth();
              return (
                <article
                  className={`calendar-day ${outside ? 'calendar-day--outside' : ''} ${dateKey === todayKey ? 'calendar-day--today' : ''} ${dropTargetDate === dateKey ? 'calendar-day--drop-target' : ''}`}
                  key={dateKey}
                  onDragEnter={() => setDropTargetDate(dateKey)}
                  onDragLeave={() => setDropTargetDate((current) => (current === dateKey ? '' : current))}
                  onDragOver={(event) => handleDragOver(event, dateKey)}
                  onDrop={(event) => handleDrop(event, dateKey)}
                >
                  <time dateTime={dateKey}>{day.getDate()}</time>
                  <div>
                    {dayEvents.slice(0, 3).map((event) => (
                      <span
                        className={`calendar-event calendar-event--${event.tone} ${draggedEventId === event.id ? 'calendar-event--dragging' : ''}`}
                        key={event.id}
                        title={event.description || event.title}
                        draggable
                        onDragStart={(dragEvent) => handleDragStart(dragEvent, event)}
                        onDragEnd={handleDragEnd}
                      >
                        {event.title}
                        {event.source === 'personal' ? <button type="button" aria-label={`Remove ${event.title}`} onClick={() => removePersonalEvent(event.id)}>x</button> : null}
                      </span>
                    ))}
                    {dayEvents.length > 3 ? <small className="calendar-more">+{dayEvents.length - 3} more</small> : null}
                  </div>
                </article>
              );
            })}
          </section>
        </div>

        <aside className="calendar-agenda portal-panel" aria-label="To-do list">
          <div className="calendar-section-heading">
            <span>To Do</span>
            <strong>{openTodoCount}</strong>
          </div>
          <form className="calendar-todo-form" onSubmit={addQuickTodo}>
            <label>
              <span>Task</span>
              <input value={quickTodo.title} onChange={(event) => setQuickTodo({ ...quickTodo, title: event.target.value })} placeholder="Add a to-do" />
            </label>
            <label>
              <span>Date</span>
              <input type="date" value={quickTodo.date} onChange={(event) => setQuickTodo({ ...quickTodo, date: event.target.value })} />
            </label>
            <button className="primary-button" type="submit">Add to-do</button>
          </form>
          {!todoItems.length ? (
            <EmptyState title="No to-do items" message="Assigned tasks and personal to-dos will appear here." />
          ) : todoItems.map((event) => (
            <article className={`calendar-agenda-item calendar-agenda-item--${event.tone} ${event.completed ? 'calendar-agenda-item--complete' : ''}`} key={event.id}>
              <label className="calendar-todo-check">
                <input type="checkbox" checked={event.completed} onChange={() => toggleTodo(event.id)} />
                <span>
                  <time dateTime={event.dateKey}>{formatDate(event.date, locale)}</time>
                  <strong>{event.title}</strong>
                  <small>{event.assignee.name}{event.meta ? ` / ${event.meta}` : ''}</small>
                </span>
              </label>
              {event.source === 'personal' ? <button className="calendar-todo-remove" type="button" onClick={() => removePersonalEvent(event.id)} aria-label={`Remove ${event.title}`}>x</button> : null}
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
    </section>
  );
}
