import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Calendar as BigCalendar, dateFnsLocalizer, Views } from 'react-big-calendar';
import dragAndDropAddon from 'react-big-calendar/lib/addons/dragAndDrop';
import { addMinutes, format, getDay, parse, startOfWeek } from 'date-fns';
import { enUS, ar as arLocale } from 'date-fns/locale';
import { useNavigate, useSearchParams } from 'react-router';
import 'react-big-calendar/lib/css/react-big-calendar.css';
import 'react-big-calendar/lib/addons/dragAndDrop/styles.css';
import { useAuth } from '../auth/AuthProvider.jsx';
import { LoadingState } from '../components/shared/LoadingState.jsx';
import { deletePortalResource, getPortalResource, patchPortalResource, postPortalResource } from '../services/api.js';
import { departmentResourceEndpoints } from '@departments/registry.js';
import { CalendarHeader } from './calendar/CalendarHeader.jsx';
import { CalendarSidebar } from './calendar/CalendarSidebar.jsx';
import { TasksSidebar } from './calendar/TasksSidebar.jsx';
import { EventDialog } from './calendar/EventDialog.jsx';
import { EventFormModal } from './calendar/EventFormModal.jsx';
import {
  CalendarEvent,
  elevatedTaskCreation,
  getTaskId,
  initialCalendarForm,
  normalizePersonal,
  normalizeTask,
  normalizeTodo,
  taskEndpointByPortal,
  taskUpdateByPortal,
} from './calendar/calendarAdapters.jsx';
import {
  CALENDAR_CATEGORIES,
  CALENDAR_VIEWS,
  asList,
  categoryFor,
  colorFor,
  isTypingTarget,
  navigateDate,
  toDate,
  toDateKey,
  toDateTimeInput,
  visibleRange,
} from './calendar/calendarUtils.js';

const calendarLocalizer = dateFnsLocalizer({
  format,
  parse,
  startOfWeek: (date) => startOfWeek(date, { weekStartsOn: 0 }),
  getDay,
  locales: { 'en-US': enUS, ar: arLocale },
});

const withDragAndDrop = dragAndDropAddon.default ?? dragAndDropAddon;
const DragAndDropCalendar = withDragAndDrop(BigCalendar);
const viewMap = { day: Views.DAY, week: Views.WEEK, month: Views.MONTH, agenda: Views.AGENDA };
const teamEndpointByPortal = {
  admin: 'admin/users',
  studioAdmin: 'studio-admin/team',
  accountManagerAdmin: 'account-manager-admin/team?pageSize=100',
};

export function CalendarPage({ config }) {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const locale = navigator.language || 'en-US';
  const viewStorageKey = `paradigm.calendar.${user?.id || user?.email || 'user'}.view`;
  const requestedView = searchParams.get('view');
  const [calendarDate, setCalendarDate] = useState(() => {
    const date = toDate(searchParams.get('date'));
    return date || new Date();
  });
  const [calendarView, setCalendarViewState] = useState(() => (
    CALENDAR_VIEWS.includes(requestedView) ? requestedView : window.localStorage.getItem(viewStorageKey) || 'week'
  ));
  const [tasks, setTasks] = useState([]);
  const [personalEvents, setPersonalEvents] = useState([]);
  const [todos, setTodos] = useState([]);
  const [users, setUsers] = useState([]);
  const [clients, setClients] = useState([]);
  const [projectEvents, setProjectEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [calendarLoading, setCalendarLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(() => initialCalendarForm(calendarDate));
  const [editingEvent, setEditingEvent] = useState(null);
  const [formOpen, setFormOpen] = useState(false);
  const [selectedEvent, setSelectedEvent] = useState(null);
  const [enabledCategories, setEnabledCategories] = useState(() => new Set(CALENDAR_CATEGORIES.map((item) => item.id)));
  const [leftSidebarOpen, setLeftSidebarOpen] = useState(false);
  const [tasksSidebarOpen, setTasksSidebarOpen] = useState(true);
  const [taskFilter, setTaskFilter] = useState('active');
  const [quickFormOpen, setQuickFormOpen] = useState(false);
  const [quickTodo, setQuickTodo] = useState(() => ({ title: '', start: toDateTimeInput(new Date()) }));
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [remoteSearchEvents, setRemoteSearchEvents] = useState([]);
  const [now, setNow] = useState(() => new Date());
  const calendarRef = useRef(null);
  const taskEndpoint = departmentResourceEndpoints[`${config.key}:calendar`] || taskEndpointByPortal[config.key] || departmentResourceEndpoints[`${config.key}:tasks`];
  const range = useMemo(() => visibleRange(calendarDate, calendarView), [calendarDate, calendarView]);

  const loadPersonalData = useCallback(async () => {
    setCalendarLoading(true);
    try {
      const query = new URLSearchParams({ from: range.start.toISOString(), to: range.end.toISOString() });
      const [eventsResponse, todoResponse] = await Promise.all([
        getPortalResource(`calendar/events?${query}`, { forceRefresh: true }),
        getPortalResource('todos?pageSize=100', { forceRefresh: true }),
      ]);
      setPersonalEvents(asList(eventsResponse.data));
      setTodos(asList(todoResponse.data?.items || todoResponse.data));
    } catch (requestError) {
      setError(requestError.message || t('calendar.page.unableToLoad'));
    } finally {
      setCalendarLoading(false);
    }
  }, [range.end.getTime(), range.start.getTime()]);

  const loadTasks = useCallback(async ({ refresh = false } = {}) => {
    if (!taskEndpoint) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const response = await getPortalResource(taskEndpoint, { forceRefresh: refresh });
      setTasks(asList(response.data));
    } catch (requestError) {
      setError(requestError.message || t('calendar.page.unableToLoadTasks'));
    } finally {
      setLoading(false);
    }
  }, [taskEndpoint]);

  useEffect(() => { void loadPersonalData(); }, [loadPersonalData]);
  useEffect(() => { void loadTasks(); }, [loadTasks]);
  useEffect(() => {
    const interval = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    const teamEndpoint = teamEndpointByPortal[config.key];
    if (!teamEndpoint) return;
    const requests = config.key === 'accountManagerAdmin'
      ? [
          getPortalResource(teamEndpoint),
          getPortalResource('account-manager-admin/clients?pageSize=100'),
          getPortalResource('account-manager-admin/events?pageSize=100'),
        ]
      : [getPortalResource(teamEndpoint)];
    Promise.allSettled(requests).then((results) => {
      setUsers(results[0]?.status === 'fulfilled'
        ? asList(results[0].value.data).filter((item) => !item.disabled && String(item.status || 'active').toLowerCase() !== 'disabled')
        : []);
      if (config.key === 'accountManagerAdmin') {
        setClients(results[1]?.status === 'fulfilled' ? asList(results[1].value.data) : []);
        setProjectEvents(results[2]?.status === 'fulfilled' ? asList(results[2].value.data) : []);
      }
    });
  }, [config.key]);

  useEffect(() => {
    window.localStorage.setItem(viewStorageKey, calendarView);
    const next = new URLSearchParams(searchParams);
    next.set('view', calendarView);
    next.set('date', toDateKey(calendarDate));
    setSearchParams(next, { replace: true });
  }, [calendarDate, calendarView, viewStorageKey]);

  const allEvents = useMemo(() => {
    const normalized = [
      ...tasks.map((task) => normalizeTask(task, user?.name)),
      ...personalEvents.map(normalizePersonal),
      ...todos.map(normalizeTodo),
    ].filter(Boolean);
    return normalized.map((event) => ({ ...event, category: categoryFor(event) }))
      .sort((left, right) => left.start - right.start || left.title.localeCompare(right.title));
  }, [personalEvents, tasks, todos, user?.name]);

  const visibleEvents = useMemo(() => allEvents.filter((event) => {
    const category = categoryFor(event);
    return enabledCategories.has(category === 'completed' ? (event.source === 'personal' ? 'personal' : 'task') : category);
  }), [allEvents, enabledCategories]);

  const eventDateKeys = useMemo(() => new Set(allEvents.map((event) => event.dateKey)), [allEvents]);
  const taskItems = useMemo(() => allEvents.filter((event) => ['task', 'todo'].includes(event.source) || event.eventType === 'DEADLINE'), [allEvents]);
  const searchResults = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return [];
    const remote = remoteSearchEvents.map(normalizePersonal).filter(Boolean).map((event) => ({ ...event, category: categoryFor(event) }));
    const candidates = [...allEvents, ...remote];
    const unique = new Map(candidates.map((event) => [event.id, event]));
    return [...unique.values()].filter((event) => [
      event.title,
      event.description,
      event.raw?.location,
      event.assignee?.name,
    ].some((value) => String(value || '').toLowerCase().includes(query))).slice(0, 12);
  }, [allEvents, remoteSearchEvents, searchQuery]);

  useEffect(() => {
    if (!searchOpen || searchQuery.trim().length < 2) {
      setRemoteSearchEvents([]);
      return undefined;
    }
    const controller = new AbortController();
    const timeout = window.setTimeout(() => {
      const from = new Date();
      from.setFullYear(from.getFullYear() - 2);
      const to = new Date();
      to.setFullYear(to.getFullYear() + 3);
      const query = new URLSearchParams({ q: searchQuery.trim(), from: from.toISOString(), to: to.toISOString() });
      getPortalResource(`calendar/events?${query}`, { forceRefresh: true })
        .then((response) => { if (!controller.signal.aborted) setRemoteSearchEvents(asList(response.data)); })
        .catch(() => { if (!controller.signal.aborted) setRemoteSearchEvents([]); });
    }, 250);
    return () => { controller.abort(); window.clearTimeout(timeout); };
  }, [searchOpen, searchQuery]);

  useEffect(() => {
    const requestedEvent = searchParams.get('event');
    if (!requestedEvent || selectedEvent) return;
    const found = allEvents.find((event) => event.entityId === requestedEvent || event.id === requestedEvent);
    if (found) setSelectedEvent(found);
  }, [allEvents, searchParams, selectedEvent]);

  function setCalendarView(view) {
    if (!CALENDAR_VIEWS.includes(view)) return;
    setCalendarViewState(view);
  }

  function goToDate(date) {
    setCalendarDate(date);
    setLeftSidebarOpen(false);
  }

  function openCreate(start = new Date(), end) {
    const next = initialCalendarForm(start);
    if (end && end > start) next.end = toDateTimeInput(end);
    setEditingEvent(null);
    setSelectedEvent(null);
    setForm(next);
    setFormOpen(true);
  }

  function openEdit(event) {
    const raw = event.raw || {};
    setEditingEvent(event);
    setForm({
      ...initialCalendarForm(event.start),
      title: event.title,
      start: toDateTimeInput(event.start),
      end: toDateTimeInput(event.end),
      allDay: event.allDay,
      note: event.description,
      eventType: raw.event_type || 'EVENT',
      recurrence: raw.recurrence_rule?.frequency?.toLowerCase() || 'none',
      location: raw.location || '',
      reminderMinutes: raw.reminder_minutes ?? '',
      assigneeUserId: raw.assigned_to || '',
    });
    setSelectedEvent(null);
    setFormOpen(true);
  }

  async function saveCalendarItem(submitEvent) {
    submitEvent.preventDefault();
    const start = toDate(form.start);
    const end = toDate(form.end);
    if (!form.title.trim() || !start || !end || end <= start) {
      setMessage(t('calendar.page.titleRequired'));
      return;
    }
    setSaving(true);
    setMessage('');
    const reminderMinutes = form.reminderMinutes === '' ? null : Number(form.reminderMinutes);
    const payload = {
      title: form.title.trim(),
      description: form.note.trim(),
      startsAt: start.toISOString(),
      endsAt: end.toISOString(),
      allDay: form.allDay,
      eventType: form.eventType,
      location: form.location.trim() || null,
      assignedTo: form.assigneeUserId || undefined,
      recurrenceRule: form.recurrence === 'none' ? null : { frequency: form.recurrence.toUpperCase(), interval: 1 },
      reminderMinutes,
    };
    try {
      if (editingEvent) {
        const response = await patchPortalResource(`calendar/events/${encodeURIComponent(editingEvent.entityId)}`, payload);
        setPersonalEvents((current) => current.map((item) => String(item.id) === editingEvent.entityId ? response.data : item));
        setMessage(t('calendar.page.eventUpdated'));
      } else if (form.type === 'task' && config.key === 'admin') {
        await postPortalResource('admin/tasks', {
          title: payload.title,
          description: payload.description,
          assigneeUserId: form.assigneeUserId,
          priority: form.priority,
          status: 'open',
          dueDate: toDateKey(start),
          deadline: toDateKey(start),
          startAt: payload.startsAt,
          endAt: payload.endsAt,
        });
        await loadTasks({ refresh: true });
        setMessage(t('calendar.page.taskAssigned'));
      } else if (form.type === 'task' && config.key === 'accountManagerAdmin') {
        if (!form.assigneeUserId || !form.clientId) throw new Error(t('calendar.page.assigneeClientRequired'));
        await postPortalResource('account-manager-admin/tasks', {
          title: payload.title,
          instructions: payload.description || payload.title,
          taskType: form.taskType,
          clientId: form.clientId,
          eventId: form.eventId || null,
          assigneeUserId: form.assigneeUserId,
          priority: form.priority === 'medium' ? 'normal' : form.priority,
          status: 'assigned',
          dueDate: toDateKey(start),
        });
        await loadTasks({ refresh: true });
        setMessage(t('calendar.page.taskAssigned'));
      } else {
        const response = await postPortalResource('calendar/events', payload);
        setPersonalEvents((current) => [...current, response.data]);
        setMessage(t('calendar.page.eventCreated'));
      }
      setFormOpen(false);
      setEditingEvent(null);
    } catch (requestError) {
      setMessage(requestError.message || t('calendar.page.saveError'));
    } finally {
      setSaving(false);
    }
  }

  async function addQuickTodo(submitEvent) {
    submitEvent.preventDefault();
    const dueAt = toDate(quickTodo.start);
    if (!quickTodo.title.trim() || !dueAt) return;
    try {
      const response = await postPortalResource('todos', { title: quickTodo.title.trim(), dueAt: dueAt.toISOString() });
      setTodos((current) => [...current, response.data]);
      setQuickTodo({ title: '', start: quickTodo.start });
      setQuickFormOpen(false);
    } catch (requestError) {
      setMessage(requestError.message || t('calendar.page.taskAddError'));
    }
  }

  async function toggleComplete(event) {
    if (!['personal', 'todo'].includes(event.source)) return;
    if (event.source === 'todo') {
      const previous = todos;
      const status = event.completed ? 'PENDING' : 'DONE';
      setTodos((current) => current.map((item) => String(item.id) === event.entityId ? { ...item, status, completed_at: status === 'DONE' ? new Date().toISOString() : null } : item));
      try {
        const response = await patchPortalResource(`todos/${encodeURIComponent(event.entityId)}`, { status });
        setTodos((current) => current.map((item) => String(item.id) === event.entityId ? response.data : item));
      } catch (requestError) {
        setTodos(previous);
        setMessage(requestError.message || t('calendar.page.taskUpdateError'));
      }
    } else {
      const previous = personalEvents;
      const completed = !event.completed;
      setPersonalEvents((current) => current.map((item) => String(item.id) === event.entityId ? { ...item, completed_at: completed ? new Date().toISOString() : null } : item));
      try {
        const response = await patchPortalResource(`calendar/events/${encodeURIComponent(event.entityId)}`, { completed });
        setPersonalEvents((current) => current.map((item) => String(item.id) === event.entityId ? response.data : item));
      } catch (requestError) {
        setPersonalEvents(previous);
        setMessage(requestError.message || t('calendar.page.eventUpdateError'));
      }
    }
    setSelectedEvent(null);
  }

  async function deleteSelected() {
    if (!selectedEvent || !['personal', 'todo'].includes(selectedEvent.source)) return;
    try {
      const endpoint = selectedEvent.source === 'todo' ? 'todos' : 'calendar/events';
      await deletePortalResource(`${endpoint}/${encodeURIComponent(selectedEvent.entityId)}`);
      if (selectedEvent.source === 'todo') setTodos((current) => current.filter((item) => String(item.id) !== selectedEvent.entityId));
      else setPersonalEvents((current) => current.filter((item) => String(item.id) !== selectedEvent.entityId));
      setSelectedEvent(null);
      setMessage(t('calendar.page.itemDeleted'));
    } catch (requestError) {
      setMessage(requestError.message || t('calendar.page.deleteError'));
    }
  }

  async function persistMove(event, start, end, allDay = false) {
    const previousPersonal = personalEvents;
    const previousTodos = todos;
    const previousTasks = tasks;
    const safeEnd = end && end > start ? end : addMinutes(start, event.source === 'todo' ? 30 : 60);
    if (event.source === 'personal') {
      setPersonalEvents((current) => current.map((item) => String(item.id) === event.entityId
        ? { ...item, starts_at: start.toISOString(), ends_at: safeEnd.toISOString(), all_day: allDay }
        : item));
      try {
        const response = await patchPortalResource(`calendar/events/${encodeURIComponent(event.entityId)}`, {
          startsAt: start.toISOString(), endsAt: safeEnd.toISOString(), allDay,
        });
        setPersonalEvents((current) => current.map((item) => String(item.id) === event.entityId ? response.data : item));
      } catch (requestError) {
        setPersonalEvents(previousPersonal);
        setMessage(requestError.message || t('calendar.page.moveEventError'));
      }
      return;
    }
    if (event.source === 'todo') {
      setTodos((current) => current.map((item) => String(item.id) === event.entityId ? { ...item, due_at: start.toISOString() } : item));
      try {
        const response = await patchPortalResource(`todos/${encodeURIComponent(event.entityId)}`, { dueAt: start.toISOString() });
        setTodos((current) => current.map((item) => String(item.id) === event.entityId ? response.data : item));
      } catch (requestError) {
        setTodos(previousTodos);
        setMessage(requestError.message || t('calendar.page.rescheduleTaskError'));
      }
      return;
    }
    const update = taskUpdateByPortal[config.key];
    if (!update) return;
    setTasks((current) => current.map((item) => String(getTaskId(item)) === event.entityId
      ? { ...item, dueDate: toDateKey(start), deadline: toDateKey(start), startAt: start.toISOString(), endAt: safeEnd.toISOString() }
      : item));
    try {
      await patchPortalResource(update.path(event.entityId), update.payload({ dateKey: toDateKey(start), start, end: safeEnd }));
    } catch (requestError) {
      setTasks(previousTasks);
      setMessage(requestError.message || t('calendar.page.moveTaskError'));
    }
  }

  function selectSearchResult(event) {
    setCalendarDate(event.start);
    setSelectedEvent(event);
    setSearchOpen(false);
    setSearchQuery('');
  }

  function openTask(event) {
    const base = config.prefix.startsWith('/') ? config.prefix : `/${config.prefix}`;
    navigate(`${base}/tasks${event.entityId ? `/${encodeURIComponent(event.entityId)}` : ''}`);
  }

  async function copyEventLink(event) {
    const url = new URL(window.location.href);
    url.searchParams.set('event', event.entityId);
    url.searchParams.set('date', event.dateKey);
    try {
      await navigator.clipboard.writeText(url.toString());
      setMessage(t('calendar.page.linkCopied'));
    } catch {
      setMessage(t('calendar.page.linkCopyError'));
    }
  }

  useEffect(() => {
    function onKeyDown(event) {
      if (isTypingTarget(event.target) || event.metaKey || event.ctrlKey || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key === 't') setCalendarDate(new Date());
      if (key === 'd') setCalendarView('day');
      if (key === 'w') setCalendarView('week');
      if (key === 'm') setCalendarView('month');
      if (key === 'a') setCalendarView('agenda');
      if (key === 'c') openCreate();
      if (event.key === 'Escape') {
        setSelectedEvent(null);
        setFormOpen(false);
        setSearchOpen(false);
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  const isInitialLoading = loading && !allEvents.length;

  return (
    <section className="calendar-page calendar-productivity-app" ref={calendarRef}>
      <CalendarHeader
        date={calendarDate}
        view={calendarView}
        locale={locale}
        searchOpen={searchOpen}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onToggleSearch={() => { setSearchOpen((current) => !current); setSearchQuery(''); }}
        onToday={() => setCalendarDate(new Date())}
        onNavigate={(direction) => setCalendarDate((date) => navigateDate(date, calendarView, direction))}
        onView={setCalendarView}
        onToggleSidebar={() => setLeftSidebarOpen((current) => !current)}
        onToggleTasks={() => setTasksSidebarOpen((current) => !current)}
      />
      {searchOpen && searchQuery ? (
        <div className="calendar-search-results" role="listbox" aria-label={t('calendar.page.searchResultsAria')}>
          {!searchResults.length ? <p>{t('calendar.page.noMatches')}</p> : searchResults.map((event) => (
            <button type="button" key={event.id} onClick={() => selectSearchResult(event)}>
              <span className={`calendar-event-dot calendar-event-dot--${event.category}`} />
              <span><strong>{event.title}</strong><small>{format(event.start, 'EEE, MMM d · p')} · {event.source}</small></span>
            </button>
          ))}
        </div>
      ) : null}
      <div className={`calendar-app-body ${tasksSidebarOpen ? '' : 'calendar-app-body--tasks-hidden'}`}>
        <CalendarSidebar
          open={leftSidebarOpen}
          selectedDate={calendarDate}
          eventDateKeys={eventDateKeys}
          enabledCategories={enabledCategories}
          onCreate={() => openCreate()}
          onSelectDate={goToDate}
          onToggleCategory={(category) => setEnabledCategories((current) => {
            const next = new Set(current);
            if (next.has(category)) next.delete(category); else next.add(category);
            return next;
          })}
          onClose={() => setLeftSidebarOpen(false)}
        />
        <main className="calendar-canvas" aria-label={t('calendar.page.interactiveAria')}>
          {message ? <div className="calendar-status-message" role="status">{message}<button type="button" onClick={() => setMessage('')} aria-label={t('calendar.page.dismissMessage')}>×</button></div> : null}
          {error ? (
            <div className="calendar-error-state" role="alert">
              <strong>{t('calendar.page.unableToLoad')}</strong><span>{error}</span><button type="button" onClick={() => { setError(''); void loadPersonalData(); void loadTasks({ refresh: true }); }}>{t('calendar.page.retry')}</button>
            </div>
          ) : null}
          {isInitialLoading ? <LoadingState label={t('calendar.page.loading')} /> : (
            <div className={`calendar-grid-shell ${calendarLoading ? 'is-refreshing' : ''}`}>
              <DragAndDropCalendar
                localizer={calendarLocalizer}
                date={calendarDate}
                view={viewMap[calendarView]}
                views={Object.values(viewMap)}
                events={visibleEvents}
                startAccessor="start"
                endAccessor="end"
                titleAccessor="title"
                toolbar={false}
                popup
                selectable
                resizable
                step={15}
                timeslots={4}
                showMultiDayTimes
                longPressThreshold={120}
                min={new Date(1970, 0, 1, 0, 0)}
                max={new Date(1970, 0, 1, 23, 59)}
                scrollToTime={new Date(1970, 0, 1, new Date().getHours() > 6 ? Math.max(0, new Date().getHours() - 2) : 7)}
                getNow={() => now}
                onNavigate={setCalendarDate}
                onView={(view) => setCalendarView(Object.entries(viewMap).find(([, mapped]) => mapped === view)?.[0] || 'week')}
                onSelectSlot={({ start, end }) => openCreate(start, end)}
                onDoubleClickEvent={openEdit}
                onSelectEvent={setSelectedEvent}
                onEventDrop={({ event, start, end, isAllDay }) => void persistMove(event, start, end, isAllDay)}
                onEventResize={({ event, start, end }) => void persistMove(event, start, end, event.allDay)}
                draggableAccessor={(event) => event.source !== 'task' || Boolean(taskUpdateByPortal[config.key])}
                resizableAccessor={(event) => event.source !== 'todo'}
                components={{ event: CalendarEvent }}
                formats={{
                  dayHeaderFormat: (date, culture, localizer) => localizer.format(date, 'EEEE, MMMM d', culture),
                  dayRangeHeaderFormat: () => '',
                  timeGutterFormat: (date, culture, localizer) => localizer.format(date, 'HH:mm', culture),
                  agendaHeaderFormat: () => '',
                }}
                culture={i18n.language === 'ar' ? 'ar' : 'en-US'}
                messages={{ agenda: t('calendar.page.agenda'), noEventsInRange: t('calendar.page.noEventsInRange') }}
                eventPropGetter={(event) => ({
                  className: `calendar-rbc-event calendar-rbc-event--${event.category} ${event.completed ? 'is-complete' : ''}`,
                  style: { '--calendar-item-color': colorFor(event) },
                })}
              />
            </div>
          )}
        </main>
        <TasksSidebar
          open={tasksSidebarOpen}
          items={taskItems}
          filter={taskFilter}
          quickFormOpen={quickFormOpen}
          quickTodo={quickTodo}
          locale={locale}
          onFilter={setTaskFilter}
          onToggleQuickForm={() => setQuickFormOpen((current) => !current)}
          onQuickTodoChange={setQuickTodo}
          onAdd={addQuickTodo}
          onToggle={toggleComplete}
          onSelect={(event) => { setCalendarDate(event.start); setSelectedEvent(event); }}
        />
      </div>
      <EventDialog
        event={selectedEvent}
        locale={locale}
        canDelete={Boolean(selectedEvent
          && ['personal', 'todo'].includes(selectedEvent.source)
          && (selectedEvent.source === 'todo'
            || user?.permissions?.includes('*')
            || user?.permissions?.includes('calendar.delete')))}
        onClose={() => setSelectedEvent(null)}
        onEdit={() => openEdit(selectedEvent)}
        onDelete={deleteSelected}
        onToggleComplete={() => void toggleComplete(selectedEvent)}
        onOpenTask={() => openTask(selectedEvent)}
        onCopyLink={() => void copyEventLink(selectedEvent)}
      />
      <EventFormModal
        open={formOpen}
        editing={Boolean(editingEvent)}
        form={form}
        users={users}
        clients={clients}
        projectEvents={projectEvents}
        saving={saving}
        supportsTaskCreation={elevatedTaskCreation.has(config.key)}
        onChange={setForm}
        onClose={() => { setFormOpen(false); setEditingEvent(null); }}
        onSubmit={saveCalendarItem}
      />
    </section>
  );
}
