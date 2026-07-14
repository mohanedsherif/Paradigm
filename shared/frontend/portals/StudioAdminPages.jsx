import { useEffect, useMemo, useState } from 'react';
import { roleLabels } from '@departments/registry.js';
import { getPortalResource, patchPortalResource, postPortalResource } from '../services/api.js';
import { EmptyState } from '../components/shared/EmptyState.jsx';
import { LoadingState } from '../components/shared/LoadingState.jsx';
import { StudioTeamManagementPage, StudioTicketsPage } from './StudioCollaborationPages.jsx';
import { StudioPortalPage } from './StudioPortalPages.jsx';

const priorities = ['low', 'normal', 'medium', 'high', 'urgent'];
const statuses = ['pending', 'assigned', 'in_progress', 'ready_for_review', 'changes_requested', 'approved', 'completed', 'cancelled'];
const outputTypes = ['photos', 'video', 'reel', 'proposal media', 'design', 'other'];

function formatLabel(value) {
  return String(value || '').replaceAll('_', ' ') || 'None';
}

function formatStatusLabel(value) {
  if (value === 'completed') return 'Done';
  if (value === 'done') return 'Done';
  return formatLabel(value);
}

function formatDate(value) {
  if (!value) return 'No deadline';
  return new Date(value).toLocaleDateString();
}

function formatDateTime(value) {
  if (!value) return 'No activity yet';
  return new Date(value).toLocaleString();
}

function isPastDate(value) {
  if (!value) return false;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  date.setHours(0, 0, 0, 0);
  return date < today;
}

function formatDuration(totalSeconds) {
  const safeSeconds = Math.max(Number(totalSeconds || 0), 0);
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

function readFiles(files) {
  return Promise.all(Array.from(files || []).map((file) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({
      fileName: file.name,
      fileType: file.type || 'file',
      fileSize: file.size,
      fileUrl: reader.result
    });
    reader.onerror = reject;
    reader.readAsDataURL(file);
  })));
}

function useStudioAdminData() {
  const [data, setData] = useState({ tasks: [], employees: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const refresh = () => {
    setLoading(true);
    setError('');
    return getPortalResource('studio-admin/tasks')
      .then((response) => setData(response.data))
      .catch((requestError) => setError(requestError.message))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    refresh();
  }, []);

  // Employee status changes happen in a separate portal. Keep the admin queue
  // current so a completed task appears in Done Tasks without a page reload.
  useEffect(() => {
    const interval = window.setInterval(() => {
      getPortalResource('studio-admin/tasks')
        .then((response) => setData(response.data))
        .catch(() => {});
    }, 10000);
    return () => window.clearInterval(interval);
  }, []);

  return { ...data, loading, error, refresh };
}

function StudioStatusBadge({ value }) {
  return <span className={`studio-chip studio-chip--${String(value || '').replaceAll('_', '-')}`}>{formatStatusLabel(value)}</span>;
}

function formatDeadlineStateLabel(value) {
  const labels = {
    finished_before_deadline: 'Finished before deadline',
    finished_after_deadline: 'Finished after deadline',
    overdue_open: 'Open after deadline',
    within_deadline: 'Within deadline',
    no_deadline: 'No deadline'
  };
  return labels[value] || formatLabel(value);
}

function DeadlineStateBadge({ value }) {
  return <span className={`studio-chip studio-chip--deadline-${String(value || '').replaceAll('_', '-')}`}>{formatDeadlineStateLabel(value)}</span>;
}

function StudioFilters({ filters, onChange, tasks, employees }) {
  const clients = [...new Set(tasks.map((task) => task.clientName).filter(Boolean))];
  const events = [...new Set(tasks.map((task) => task.eventName).filter(Boolean))];

  return (
    <div className="studio-toolbar">
      <label>
        <span>Status</span>
        <select value={filters.status} onChange={(event) => onChange({ ...filters, status: event.target.value })}>
          <option value="">All statuses</option>
          {statuses.map((status) => <option key={status} value={status}>{formatStatusLabel(status)}</option>)}
        </select>
      </label>
      <label>
        <span>Employee</span>
        <select value={filters.assignedTo} onChange={(event) => onChange({ ...filters, assignedTo: event.target.value })}>
          <option value="">All employees</option>
          {employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}
        </select>
      </label>
      <label>
        <span>Priority</span>
        <select value={filters.priority} onChange={(event) => onChange({ ...filters, priority: event.target.value })}>
          <option value="">All priorities</option>
          {priorities.map((priority) => <option key={priority} value={priority}>{formatLabel(priority)}</option>)}
        </select>
      </label>
      <label>
        <span>Client</span>
        <select value={filters.clientName} onChange={(event) => onChange({ ...filters, clientName: event.target.value })}>
          <option value="">All clients</option>
          {clients.map((client) => <option key={client} value={client}>{client}</option>)}
        </select>
      </label>
      <label>
        <span>Event</span>
        <select value={filters.eventName} onChange={(event) => onChange({ ...filters, eventName: event.target.value })}>
          <option value="">All events</option>
          {events.map((eventName) => <option key={eventName} value={eventName}>{eventName}</option>)}
        </select>
      </label>
    </div>
  );
}

function filterTasks(tasks, filters) {
  return tasks.filter((task) => (
    (!filters.status || (
      filters.status === 'done'
        ? ['completed', 'approved'].includes(task.status)
        : task.status === filters.status
    ))
    && (!filters.assignedTo || String(task.assignedTo || task.assigneeUserId) === String(filters.assignedTo))
    && (!filters.priority || task.priority === filters.priority)
    && (!filters.clientName || task.clientName === filters.clientName)
    && (!filters.eventName || task.eventName === filters.eventName)
  ));
}

function AssignTaskPage({ employees, refresh }) {
  const [form, setForm] = useState({
    title: '',
    eventId: '',
    requiredCategoryIds: [],
    brief: '',
    description: '',
    assignedTo: '',
    priority: 'normal',
    deadline: '',
    requiredOutputType: 'photos',
    notes: ''
  });
  const [files, setFiles] = useState([]);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [events, setEvents] = useState([]);
  const [categories, setCategories] = useState([]);
  const [draggedItem, setDraggedItem] = useState(null);
  const studioEmployees = employees.filter((employee) => employee.role === 'studio');

  useEffect(() => {
    Promise.all([
      getPortalResource('studio-admin/events'),
      getPortalResource('studio/event-area-categories')
    ]).then(([eventsResponse, categoriesResponse]) => {
      setEvents(eventsResponse.data || []);
      setCategories(categoriesResponse.data || []);
    }).catch((requestError) => setMessage(requestError.message));
  }, []);

  useEffect(() => {
    if (!form.assignedTo && studioEmployees[0]?.id) setForm((current) => ({ ...current, assignedTo: studioEmployees[0].id }));
  }, [studioEmployees, form.assignedTo]);

  function selectCategory(categoryId, assignedTo = '') {
    setForm((current) => ({
      ...current,
      assignedTo: assignedTo || current.assignedTo,
      requiredCategoryIds: current.requiredCategoryIds.includes(String(categoryId))
        ? current.requiredCategoryIds.filter((id) => id !== String(categoryId))
        : [...current.requiredCategoryIds, String(categoryId)]
    }));
  }

  function assignFolderToEmployee(categoryId, employeeId) {
    setForm((current) => ({
      ...current,
      assignedTo: String(employeeId),
      requiredCategoryIds: current.requiredCategoryIds.includes(String(categoryId))
        ? current.requiredCategoryIds
        : [...current.requiredCategoryIds, String(categoryId)]
    }));
    setMessage(`Folder assigned to ${studioEmployees.find((employee) => String(employee.id) === String(employeeId))?.name || 'employee'}.`);
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setSaving(true);
    setMessage('');

    try {
      const referenceFiles = await readFiles(files);
      await postPortalResource('studio-admin/tasks', { ...form, referenceFiles });
      setForm({
        title: '',
        eventId: '',
        requiredCategoryIds: [],
        brief: '',
        description: '',
        assignedTo: studioEmployees[0]?.id || '',
        priority: 'normal',
        deadline: '',
        requiredOutputType: 'photos',
        notes: ''
      });
      setFiles([]);
      setMessage('Task assigned successfully.');
      refresh();
    } catch (error) {
      setMessage(error.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="studio-form studio-form--compact portal-panel portal-panel--compact" onSubmit={handleSubmit}>
      <div className="studio-form__grid">
        <label>
          <span>Task title</span>
          <input required value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} />
        </label>
        <label>
          <span>Event</span>
          <select required value={form.eventId} onChange={(event) => setForm({ ...form, eventId: event.target.value })}>
            <option value="">Select event</option>
            {events.map((studioEvent) => <option key={studioEvent.id} value={studioEvent.id}>{studioEvent.eventName || studioEvent.name} — {studioEvent.location || 'No location'} — {studioEvent.eventDate || studioEvent.date}</option>)}
          </select>
        </label>
        <label>
          <span>Quick brief</span>
          <input value={form.brief} onChange={(event) => setForm({ ...form, brief: event.target.value })} placeholder="Hero shortlist for social reel delivery" />
        </label>
        <label>
          <span>Assign to employee</span>
          <select required value={form.assignedTo} onChange={(event) => setForm({ ...form, assignedTo: event.target.value })}>
            <option value="">Select employee</option>
            {studioEmployees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}
          </select>
        </label>
        <label>
          <span>Priority</span>
          <select value={form.priority} onChange={(event) => setForm({ ...form, priority: event.target.value })}>
            {priorities.map((priority) => <option key={priority} value={priority}>{formatLabel(priority)}</option>)}
          </select>
        </label>
        <label>
          <span>Deadline</span>
          <input type="date" value={form.deadline} onChange={(event) => setForm({ ...form, deadline: event.target.value })} />
        </label>
        <label>
          <span>Required output type</span>
          <select value={form.requiredOutputType} onChange={(event) => setForm({ ...form, requiredOutputType: event.target.value })}>
            {outputTypes.map((type) => <option key={type} value={type}>{formatLabel(type)}</option>)}
          </select>
        </label>
        <label>
          <span>Optional reference files</span>
          <input type="file" multiple onChange={(event) => setFiles(event.target.files)} />
        </label>
      </div>
      <section className="studio-folder-assignment" aria-label="Folder and employee assignment">
        <div className="studio-folder-assignment__heading"><div><p className="eyebrow">Folder assignment</p><h4>Event folders</h4></div><p>Drag a folder onto an employee, or drag an employee onto a folder. Click folders to add them to this task.</p></div>
        <div className="studio-folder-assignment__body">
          <div className="studio-folder-list" aria-label="Event category folders">
            {categories.map((category) => {
              const selected = form.requiredCategoryIds.includes(String(category.id));
              return <button
                key={category.id}
                type="button"
                draggable
                className={`studio-folder-card${selected ? ' studio-folder-card--selected' : ''}`}
                onDragStart={() => setDraggedItem({ type: 'category', id: String(category.id) })}
                onDragEnd={() => setDraggedItem(null)}
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                  event.preventDefault();
                  if (draggedItem?.type === 'employee') assignFolderToEmployee(category.id, draggedItem.id);
                  setDraggedItem(null);
                }}
                onClick={() => selectCategory(category.id)}
              ><span className="studio-folder-card__icon" aria-hidden="true">▰</span><span>{category.name}</span><small>{selected ? 'Included' : category.oneDriveFolderName || category.folderName || 'Folder'}</small></button>;
            })}
          </div>
          <div className="studio-employee-drop-list" aria-label="Studio employees">
            <span className="studio-employee-drop-list__label">Drop folders on an employee</span>
            {studioEmployees.map((employee) => <button
              key={employee.id}
              type="button"
              draggable
              className={`studio-employee-drop${String(form.assignedTo) === String(employee.id) ? ' studio-employee-drop--selected' : ''}`}
              onDragStart={() => setDraggedItem({ type: 'employee', id: String(employee.id) })}
              onDragEnd={() => setDraggedItem(null)}
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault();
                if (draggedItem?.type === 'category') assignFolderToEmployee(draggedItem.id, employee.id);
                setDraggedItem(null);
              }}
              onClick={() => setForm((current) => ({ ...current, assignedTo: String(employee.id) }))}
            ><span className="studio-employee-drop__avatar">{employee.name?.slice(0, 1) || 'S'}</span><span><b>{employee.name}</b><small>{String(form.assignedTo) === String(employee.id) ? 'Task assignee' : 'Drop folder here'}</small></span></button>)}
          </div>
        </div>
      </section>
      <label>
        <span>Task description</span>
        <textarea required value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} />
      </label>
      <label>
        <span>Notes</span>
        <textarea value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} />
      </label>
      <div className="studio-actions">
        <button className="primary-button" type="submit" disabled={saving}>{saving ? 'Assigning...' : 'Submit task'}</button>
        {message ? <span>{message}</span> : null}
      </div>
    </form>
  );
}

function StudioEventsPage() {
  const emptyForm = { eventName: '', eventDate: '', location: '', clientName: '', description: '', accountManagerReference: '', status: 'active' };
  const [events, setEvents] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');

  const load = () => getPortalResource('studio-admin/events', { forceRefresh: true })
    .then((response) => setEvents(response.data || []))
    .finally(() => setLoading(false));

  useEffect(() => { load().catch((error) => setMessage(error.message)); }, []);

  async function save(event) {
    event.preventDefault();
    setMessage('');
    try {
      const response = editingId
        ? await patchPortalResource(`studio-admin/events/${editingId}`, form)
        : await postPortalResource('studio-admin/events', form);
      setForm(emptyForm);
      setEditingId(null);
      setMessage(editingId ? 'Event updated.' : response?.data?.oneDriveFolderProvisionStatus === 'ready'
        ? `Event created and ${response.data.oneDriveFolderPath} was prepared in OneDrive.`
        : `Event created. OneDrive folders could not be prepared: ${response?.data?.oneDriveFolderProvisionError || 'check the OneDrive connection.'}`);
      await load();
    } catch (error) {
      setMessage(error.message);
    }
  }

  if (loading) return <LoadingState label="Loading Studio events" />;

  return <div className="studio-workspace">
    <form className="studio-form studio-form--compact portal-panel" onSubmit={save}>
      <div className="section-intro"><p className="eyebrow">Event intake</p><h3>{editingId ? 'Edit Studio event' : 'Create Studio event'}</h3><p>Event name, date, and location are controlled by Studio Admin and are read-only for employees.</p></div>
      <div className="studio-form__grid">
        <label><span>Event name</span><input required value={form.eventName} onChange={(event) => setForm({ ...form, eventName: event.target.value })} /></label>
        <label><span>Event date</span><input required type="date" value={form.eventDate} onChange={(event) => setForm({ ...form, eventDate: event.target.value })} /></label>
        <label><span>Location</span><input required value={form.location} onChange={(event) => setForm({ ...form, location: event.target.value })} placeholder="New Cairo" /></label>
        <label><span>Client name</span><input value={form.clientName} onChange={(event) => setForm({ ...form, clientName: event.target.value })} /></label>
        <label><span>Account Manager reference</span><input value={form.accountManagerReference} onChange={(event) => setForm({ ...form, accountManagerReference: event.target.value })} /></label>
        <label><span>Status</span><select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value })}><option value="active">Active</option><option value="completed">Completed</option><option value="archived">Archived</option></select></label>
      </div>
      <label><span>Description</span><textarea value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></label>
      <div className="studio-actions"><button className="primary-button" type="submit">{editingId ? 'Save event' : 'Create event'}</button>{editingId ? <button type="button" onClick={() => { setEditingId(null); setForm(emptyForm); }}>Cancel</button> : null}{message ? <span>{message}</span> : null}</div>
    </form>
    <div className="studio-compact-list">
      {events.map((studioEvent) => <article key={studioEvent.id} className="studio-list-card studio-list-card--wide"><div><strong>{studioEvent.eventName || studioEvent.name}</strong><span>{studioEvent.location} / {formatDate(studioEvent.eventDate || studioEvent.date)} / {studioEvent.clientName || 'No client'}</span></div><StudioStatusBadge value={studioEvent.status || 'active'} /><button type="button" onClick={() => { setEditingId(studioEvent.id); setForm({ eventName: studioEvent.eventName || studioEvent.name || '', eventDate: studioEvent.eventDate || studioEvent.date || '', location: studioEvent.location || '', clientName: studioEvent.clientName || '', description: studioEvent.description || '', accountManagerReference: studioEvent.accountManagerReference || '', status: studioEvent.status || 'active' }); }}>Edit</button></article>)}
    </div>
  </div>;
}

function TeamTasksPage({ tasks, employees, refresh }) {
  const [filters, setFilters] = useState({ status: '', assignedTo: '', priority: '', clientName: '', eventName: '' });
  const [selectedTaskId, setSelectedTaskId] = useState(null);
  const [selectedTask, setSelectedTask] = useState(null);
  const [selectedMode, setSelectedMode] = useState('view');
  const [loadingTask, setLoadingTask] = useState(false);
  // Keep active work at the top of the queue and completed work at the bottom.
  const rows = filterTasks(tasks, filters)
    .filter((task) => filters.status === 'done' || !['approved', 'completed'].includes(task.status))
    .sort((left, right) => {
    const leftDone = ['approved', 'completed'].includes(left.status);
    const rightDone = ['approved', 'completed'].includes(right.status);
    return Number(leftDone) - Number(rightDone);
  });
  const selectedTaskSummary = selectedTask || rows[0] || null;
  const openRows = rows.filter((task) => !['approved', 'completed', 'cancelled'].includes(task.status));
  const reviewRows = rows.filter((task) => task.status === 'ready_for_review');
  const doneRows = tasks
    .filter((task) => ['approved', 'completed'].includes(task.status))
    .sort((left, right) => String(right.completedAt || right.updatedAt || '').localeCompare(String(left.completedAt || left.updatedAt || '')));
  const blockedRows = rows.filter((task) => ['changes_requested', 'cancelled'].includes(task.status));
  const overdueRows = rows.filter((task) => isPastDate(task.deadline) && !['approved', 'completed', 'cancelled'].includes(task.status));
  const avgProgress = openRows.length
    ? Math.round(openRows.reduce((sum, task) => sum + Number(task.progressPercentage || 0), 0) / openRows.length)
    : 0;
  const totalTrackedSeconds = rows.reduce((sum, task) => sum + Number(task.trackedSeconds || 0), 0);
  const busyEmployees = employees
    .map((employee) => ({
      ...employee,
      activeCount: rows.filter((task) => (
        String(task.assignedTo || task.assigneeUserId || '') === String(employee.id)
        && !['approved', 'completed', 'cancelled'].includes(task.status)
      )).length
    }))
    .sort((a, b) => b.activeCount - a.activeCount)
    .slice(0, 4);
  const summaryCards = [
    ['Visible work', rows.length, 'Filtered task load'],
    ['Awaiting review', reviewRows.length, 'Ready for manager sign-off'],
    ['Overdue open', overdueRows.length, 'Past deadline and unfinished'],
    ['Tracked time', formatDuration(totalTrackedSeconds), 'Across visible work']
  ];
  const focusCards = [
    ['Review queue', reviewRows.length, 'ready_for_review'],
    ['Blocked / fixes', blockedRows.length, 'changes_requested'],
    ['High priority', rows.filter((task) => ['high', 'urgent'].includes(task.priority)).length, 'high'],
    ['Average progress', `${avgProgress}%`, null]
  ];

  useEffect(() => {
    if (!selectedTaskId && rows[0]?.id) {
      setSelectedTaskId(rows[0].id);
    }
  }, [rows, selectedTaskId]);

  useEffect(() => {
    if (!selectedTaskId) {
      setSelectedTask(null);
      return;
    }

    let cancelled = false;
    setLoadingTask(true);

    getPortalResource(`studio-admin/tasks/${selectedTaskId}`)
      .then((response) => {
        if (!cancelled) setSelectedTask(response.data || null);
      })
      .finally(() => {
        if (!cancelled) setLoadingTask(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedTaskId, tasks]);

  function openTask(taskId, mode = 'view') {
    setSelectedTaskId(taskId);
    setSelectedMode(mode);
  }

  return (
    <div className="studio-workspace studio-workspace--plane">
      <section className="studio-command-hero">
        <div>
          <p className="eyebrow">Manager command center</p>
          <h3>Studio team tasks</h3>
          <p className="studio-muted">Track ownership, spot late work, review submitted versions, and redirect the team from one production surface.</p>
        </div>
        <div className="studio-command-hero__stats">
          {summaryCards.map(([label, value, helper]) => (
            <article key={label} className="studio-command-stat">
              <span>{label}</span>
              <strong>{value}</strong>
              <small>{helper}</small>
            </article>
          ))}
        </div>
      </section>

      <StudioFilters filters={filters} onChange={setFilters} tasks={tasks} employees={employees} />

      <div className="studio-plane-layout">
        <aside className="studio-plane-sidebar portal-panel">
          <div className="studio-drawer__header">
            <div>
              <p className="eyebrow">Control room</p>
              <h3>Manager focus</h3>
            </div>
          </div>
          <div className="studio-focus-grid">
            {focusCards.map(([label, value, target]) => (
              <button
                key={label}
                type="button"
                className="studio-focus-card"
                disabled={!target}
                onClick={() => {
                  if (target === 'ready_for_review' || target === 'changes_requested') {
                    setFilters((current) => ({ ...current, status: target }));
                  } else if (target === 'high') {
                    setFilters((current) => ({ ...current, priority: current.priority === 'high' ? '' : 'high' }));
                  }
                }}
              >
                <span>{label}</span>
                <strong>{value}</strong>
              </button>
            ))}
          </div>
          <div className="studio-plane-sidebar__groups">
            <div className="studio-plane-group">
              <strong>Views</strong>
              <button
                type="button"
                className={`studio-plane-group__item ${!filters.status ? 'studio-plane-group__item--active' : ''}`}
                onClick={() => setFilters((current) => ({ ...current, status: '' }))}
              >
                All work items
              </button>
              <button
                type="button"
                className={`studio-plane-group__item ${['assigned', 'pending'].includes(filters.status) ? 'studio-plane-group__item--active' : ''}`}
                onClick={() => setFilters((current) => ({ ...current, status: 'assigned' }))}
              >
                Backlog
              </button>
              <button
                type="button"
                className={`studio-plane-group__item ${filters.status === 'ready_for_review' ? 'studio-plane-group__item--active' : ''}`}
                onClick={() => setFilters((current) => ({ ...current, status: 'ready_for_review' }))}
              >
                Review queue
              </button>
              <button
                type="button"
                className={`studio-plane-group__item ${filters.status === 'done' ? 'studio-plane-group__item--active' : ''}`}
                onClick={() => setFilters((current) => ({ ...current, status: 'done' }))}
              >
                Done ({doneRows.length})
              </button>
            </div>
            <div className="studio-plane-group">
              <strong>Quick focus</strong>
              <button
                type="button"
                className={`studio-plane-group__item ${filters.priority === 'high' ? 'studio-plane-group__item--active' : ''}`}
                onClick={() => setFilters((current) => ({ ...current, priority: current.priority === 'high' ? '' : 'high' }))}
              >
                High priority
              </button>
              <button
                type="button"
                className="studio-plane-group__item"
                onClick={() => setFilters((current) => ({ ...current, eventName: '', clientName: '' }))}
              >
                Clear client/event
              </button>
              <button
                type="button"
                className={`studio-plane-group__item ${selectedMode === 'reassign' ? 'studio-plane-group__item--active' : ''}`}
                onClick={() => selectedTaskSummary && openTask(selectedTaskSummary.id, 'reassign')}
              >
                Reassignments
              </button>
            </div>
            <div className="studio-plane-group">
              <strong>Capacity</strong>
              <div className="studio-capacity-list">
                {busyEmployees.map((employee) => (
                  <button
                    key={employee.id}
                    type="button"
                    className={`studio-capacity-item ${String(filters.assignedTo) === String(employee.id) ? 'studio-capacity-item--active' : ''}`}
                    onClick={() => setFilters((current) => ({ ...current, assignedTo: String(current.assignedTo) === String(employee.id) ? '' : employee.id }))}
                  >
                    <span className="avatar studio-capacity-item__avatar">{getInitials(employee.name)}</span>
                    <span>
                      <strong>{employee.name}</strong>
                      <small>{employee.activeCount} active items</small>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </aside>

        <section className="studio-plane-main portal-panel">
          <div className="studio-drawer__header">
            <div>
              <p className="eyebrow">Production queue</p>
              <h3>{filters.status ? formatStatusLabel(filters.status) : 'All studio work items'}</h3>
            </div>
            <div className="studio-queue-health">
              <span>{rows.length} visible</span>
              <span>{reviewRows.length} review</span>
              <span>{overdueRows.length} overdue</span>
            </div>
          </div>
          <div className="studio-plane-list">
            <div className="studio-plane-list__header">
              <span>ID</span>
              <span>Title</span>
              <span>State</span>
              <span>Priority</span>
              <span>Assignee</span>
              <span />
            </div>
            {rows.length ? rows.map((task) => (
              <article
                key={task.id}
                className={`studio-plane-row ${String(task.id) === String(selectedTaskSummary?.id) ? 'studio-plane-row--active' : ''}`}
                onClick={() => openTask(task.id, 'view')}
                role="button"
                tabIndex={0}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    openTask(task.id, 'view');
                  }
                }}
              >
                <span className="studio-plane-row__id">{String(task.id).toUpperCase()}</span>
                <div className="studio-plane-row__title">
                  <strong>{task.title}</strong>
                  <small>{task.clientName || 'Internal'} / {task.eventName || 'No event'}</small>
                  <div className="studio-plane-row__signals">
                    <span className="studio-plane-row__meta-tag">{task.currentVersionLabel}</span>
                    <span className="studio-plane-row__meta-tag">Updated {formatDate(task.latestUpdate)}</span>
                    {isPastDate(task.deadline) && !['approved', 'completed', 'cancelled'].includes(task.status) ? (
                      <span className="studio-chip studio-chip--changes-requested">Overdue</span>
                    ) : null}
                  </div>
                  <div className="studio-progress-bar studio-progress-bar--row">
                    <span style={{ width: `${Math.max(0, Math.min(100, Number(task.progressPercentage || 0)))}%` }} />
                  </div>
                </div>
                <StudioStatusBadge value={task.status} />
                <StudioPriorityBadge value={task.priority || 'medium'} />
                <span>{task.assignedEmployee || 'Unassigned'}</span>
                <div className="studio-row-actions">
                  <button type="button" onClick={(event) => { event.stopPropagation(); openTask(task.id, 'edit'); }}>Edit</button>
                  <button type="button" aria-label="Reassign task" onClick={(event) => { event.stopPropagation(); openTask(task.id, 'reassign'); }}>Move</button>
                  <button type="button" aria-label="Request update" onClick={(event) => { event.stopPropagation(); openTask(task.id, 'request-update'); }}>Update</button>
                </div>
              </article>
            )) : (
              <EmptyState title="No work items found" message="Try changing the filters or assign a new studio task." />
            )}
          </div>
        </section>

        <aside className="studio-plane-detail">
          {loadingTask ? <LoadingState label="Loading work item" /> : null}
          {selectedTaskSummary ? (
            <>
              <section className="portal-panel studio-plane-properties">
                <div className="studio-drawer__header">
                  <div>
                    <p className="eyebrow">Properties</p>
                    <h3>{selectedTaskSummary.title}</h3>
                  </div>
                </div>
                <div className="studio-plane-properties__grid">
                  <div><span>State</span><strong>{formatStatusLabel(selectedTaskSummary.status)}</strong></div>
                  <div><span>Assignee</span><strong>{selectedTaskSummary.assignedEmployee || 'Unassigned'}</strong></div>
                  <div><span>Priority</span><strong>{formatLabel(selectedTaskSummary.priority)}</strong></div>
                  <div><span>Due date</span><strong>{formatDate(selectedTaskSummary.deadline)}</strong></div>
                  <div><span>Progress</span><strong>{selectedTaskSummary.progressPercentage || 0}%</strong></div>
                  <div><span>Tracked</span><strong>{formatDuration(selectedTaskSummary.trackedSeconds)}</strong></div>
                </div>
                <div className="studio-progress-bar studio-progress-bar--detail">
                  <span style={{ width: `${Math.max(0, Math.min(100, Number(selectedTaskSummary.progressPercentage || 0)))}%` }} />
                </div>
                <div className="studio-plane-properties__copy">
                  <p><strong>Brief:</strong> {selectedTaskSummary.brief || 'No brief added yet.'}</p>
                  <p><strong>Description:</strong> {selectedTaskSummary.description || 'No description yet.'}</p>
                </div>
                <div className="studio-version-list">
                  {(selectedTaskSummary.activityLogs || []).slice(0, 5).map((log) => (
                    <article key={log.id} className="studio-version-card">
                      <strong>{log.action}</strong>
                      <span>{log.description}</span>
                    </article>
                  ))}
                </div>
              </section>
              {selectedTask ? (
                <TaskDetail
                  task={selectedTask}
                  employees={employees}
                  refresh={refresh}
                  mode={selectedMode}
                  onRefreshTask={openTask}
                  onClose={() => {
                    setSelectedTaskId(null);
                    setSelectedTask(null);
                    setSelectedMode('view');
                  }}
                />
              ) : null}
            </>
          ) : (
            <section className="portal-panel">
              <p className="eyebrow">Work item detail</p>
              <h3>Select a task</h3>
              <p className="studio-muted">Choose any row to inspect its properties, history, versions, reassignments, and update requests.</p>
            </section>
          )}
        </aside>
      </div>

      <section className="portal-panel studio-done-tasks">
        <div className="studio-drawer__header">
          <div>
            <p className="eyebrow">Completed work</p>
            <h3>Done Tasks</h3>
            <p className="studio-muted">Tasks move here automatically when they are marked done or approved.</p>
          </div>
          <button type="button" className="text-button" onClick={() => setFilters((current) => ({ ...current, status: 'done' }))}>
            Show in queue ({doneRows.length})
          </button>
        </div>
        {doneRows.length ? (
          <div className="studio-done-tasks__list">
            {doneRows.map((task) => (
              <button key={task.id} type="button" className="studio-done-task" onClick={() => openTask(task.id, 'view')}>
                <span className="studio-done-task__check" aria-hidden="true">✓</span>
                <span>
                  <strong>{task.title}</strong>
                  <small>{task.assignedEmployee || 'Unassigned'} · {task.completedAt ? `Done ${formatDate(task.completedAt)}` : 'Approved'}</small>
                </span>
                <StudioStatusBadge value={task.status} />
              </button>
            ))}
          </div>
        ) : <EmptyState title="No done tasks yet" message="Completed tasks will appear here automatically." />}
      </section>
    </div>
  );
}

function TaskDetail({ task, employees, refresh, mode, onRefreshTask, onClose }) {
  const [form, setForm] = useState({ ...task });
  const [versionFiles, setVersionFiles] = useState([]);
  const [versionNotes, setVersionNotes] = useState('');
  const [reassignReason, setReassignReason] = useState('');
  const [updateReason, setUpdateReason] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    setForm({ ...task });
    setReassignReason('');
    setUpdateReason('');
    setMessage('');
  }, [task]);

  const currentAssigneeId = String(task.assignedTo || task.assigneeUserId || '');
  const reassignOptions = employees.filter((employee) => String(employee.id) !== currentAssigneeId);
  const selectedEmployee = employees.find((employee) => String(employee.id) === String(form.assignedTo));
  const canSubmitReassign = Boolean(form.assignedTo) && String(form.assignedTo) !== currentAssigneeId;

  useEffect(() => {
    if (mode !== 'reassign') return;

    const nextAssignedTo = reassignOptions.find((employee) => String(employee.id) === String(form.assignedTo))
      ? String(form.assignedTo)
      : String(reassignOptions[0]?.id || '');

    setForm((current) => (String(current.assignedTo || '') === nextAssignedTo ? current : { ...current, assignedTo: nextAssignedTo }));
  }, [form.assignedTo, mode, reassignOptions]);

  async function saveTask() {
    await patchPortalResource(`studio-admin/tasks/${task.id}`, {
      ...form,
      status: form.status || task.status
    });
    await refresh();
    await onRefreshTask(task.id, 'edit');
    setMessage('Task edited and sent again to employee.');
  }

  async function submitVersion(event) {
    event.preventDefault();
    const files = await readFiles(versionFiles);
    await postPortalResource(`studio-admin/tasks/${task.id}/versions`, { files, notes: versionNotes, status: 'ready_for_review' });
    setVersionFiles([]);
    setVersionNotes('');
    await refresh();
    await onRefreshTask(task.id, mode);
  }

  async function submitReassign(event) {
    event.preventDefault();
    await patchPortalResource(`studio-admin/tasks/${task.id}/reassign`, {
      assignedTo: form.assignedTo,
      reason: reassignReason.trim()
    });
    await refresh();
    await onRefreshTask(task.id, 'reassign');
    setMessage('Task reassigned with weak-point note.');
    setReassignReason('');
  }

  async function submitRequestUpdate(event) {
    event.preventDefault();
    await patchPortalResource(`studio-admin/tasks/${task.id}`, {
      status: 'changes_requested',
      notes: `${form.notes || ''}\nWeak point / update request: ${updateReason.trim()}`.trim()
    });
    await refresh();
    await onRefreshTask(task.id, 'request-update');
    setMessage('Update request sent back to employee.');
    setUpdateReason('');
  }

  async function markTaskDone() {
    await patchPortalResource(`studio-admin/tasks/${task.id}`, { status: 'completed' });
    await refresh();
    await onRefreshTask(task.id, 'view');
    setMessage('Task moved to Done.');
  }

  const readOnly = mode === 'view';
  const isEditMode = mode === 'edit';
  const isReassignMode = mode === 'reassign';
  const isRequestUpdateMode = mode === 'request-update';
  const isDone = ['completed', 'approved'].includes(task.status);

  const summaryCards = (
    <div className="studio-task-detail-grid">
      <div className="portal-card">
        <span>Status</span>
        <strong>{formatStatusLabel(task.status)}</strong>
        <p>{task.currentVersionLabel}</p>
      </div>
      <div className="portal-card">
        <span>Tracked Time</span>
        <strong>{formatDuration(task.trackedSeconds || 0)}</strong>
        <p>{task.isTimerRunning ? 'Timer currently running' : 'Timer not running'}</p>
      </div>
      <div className="portal-card">
        <span>Started</span>
        <strong>{task.startedAt ? formatDate(task.startedAt) : 'Not started'}</strong>
        <p>{task.completedAt ? `Done ${formatDate(task.completedAt)}` : 'Still active'}</p>
      </div>
      <div className="portal-card">
        <span>Assigned</span>
        <strong>{task.assignedEmployee || 'Unassigned'}</strong>
        <p>{task.clientName && task.eventName ? `${task.clientName} / ${task.eventName}` : task.clientName || task.eventName || 'No client or event'}</p>
      </div>
    </div>
  );

  return (
    <section className="studio-drawer portal-panel">
      <div className="studio-drawer__header">
        <div>
          <p className="eyebrow">
            {mode === 'view' ? 'Request details' : null}
            {mode === 'edit' ? 'Edit request' : null}
            {mode === 'reassign' ? 'Reassign task' : null}
            {mode === 'request-update' ? 'Request employee update' : null}
          </p>
          <h3>{task.title}</h3>
        </div>
        <div className="studio-actions">
          {readOnly ? <button type="button" onClick={() => onRefreshTask(task.id, 'edit')}>Edit task</button> : null}
          {readOnly && !isDone ? <button className="primary-button" type="button" onClick={markTaskDone}>Mark as done</button> : null}
          <button type="button" className="text-button" onClick={onClose}>Close</button>
        </div>
      </div>
      {summaryCards}
      {readOnly ? (
        <div className="studio-task-editor">
          <div className="studio-form__grid studio-task-editor__grid">
            <label className="studio-task-editor__field studio-task-editor__field--wide">
              <span>Title</span>
              <div className="studio-task-editor__value">{form.title || 'Untitled task'}</div>
            </label>
            <label className="studio-task-editor__field studio-task-editor__field--wide">
              <span>Brief</span>
              <div className="studio-task-editor__value">{form.brief || 'No brief added yet.'}</div>
            </label>
            <label className="studio-task-editor__field">
              <span>Event</span>
              <div className="studio-task-editor__value">{form.eventName || 'No event linked'}</div>
            </label>
            <label className="studio-task-editor__field">
              <span>Client</span>
              <div className="studio-task-editor__value">{form.clientName || 'No client linked'}</div>
            </label>
            <label className="studio-task-editor__field">
              <span>Priority</span>
              <div className="studio-task-editor__value">{formatLabel(form.priority)}</div>
            </label>
            <label className="studio-task-editor__field">
              <span>Deadline</span>
              <div className="studio-task-editor__value">{formatDate(form.deadline)}</div>
            </label>
          </div>
          <div className="studio-task-editor__stack">
            <label className="studio-task-editor__field">
              <span>Description</span>
              <div className="studio-task-editor__value studio-task-editor__value--multiline">
                {form.description || 'No description yet.'}
              </div>
            </label>
            <label className="studio-task-editor__field">
              <span>Notes</span>
              <div className="studio-task-editor__value studio-task-editor__value--multiline">
                {form.notes || 'No notes yet.'}
              </div>
            </label>
          </div>
        </div>
      ) : null}
      {isEditMode ? (
        <div className="studio-task-editor">
          <div className="studio-form__grid studio-task-editor__grid">
            <label className="studio-task-editor__field studio-task-editor__field--wide">
              <span>Title</span>
              <input value={form.title || ''} onChange={(event) => setForm({ ...form, title: event.target.value })} />
            </label>
            <label className="studio-task-editor__field studio-task-editor__field--wide">
              <span>Brief</span>
              <input value={form.brief || ''} onChange={(event) => setForm({ ...form, brief: event.target.value })} />
            </label>
            <label className="studio-task-editor__field">
              <span>Event</span>
              <input value={form.eventName || ''} onChange={(event) => setForm({ ...form, eventName: event.target.value })} />
            </label>
            <label className="studio-task-editor__field">
              <span>Client</span>
              <input value={form.clientName || ''} onChange={(event) => setForm({ ...form, clientName: event.target.value })} />
            </label>
            <label className="studio-task-editor__field">
              <span>Assigned employee</span>
              <select value={form.assignedTo || ''} onChange={(event) => setForm({ ...form, assignedTo: event.target.value })}>
                {employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}
              </select>
            </label>
            <label className="studio-task-editor__field">
              <span>Status</span>
              <select value={form.status || 'assigned'} onChange={(event) => setForm({ ...form, status: event.target.value })}>
                {statuses.map((status) => <option key={status} value={status}>{formatStatusLabel(status)}</option>)}
              </select>
            </label>
            <label className="studio-task-editor__field">
              <span>Progress</span>
              <input
                type="number"
                min="0"
                max="100"
                value={form.progressPercentage || 0}
                onChange={(event) => {
                  const progressPercentage = event.target.value;
                  setForm({
                    ...form,
                    progressPercentage,
                    status: Number(progressPercentage) >= 100 ? 'completed' : form.status
                  });
                }}
              />
            </label>
            <label className="studio-task-editor__field">
              <span>Priority</span>
              <select value={form.priority || 'medium'} onChange={(event) => setForm({ ...form, priority: event.target.value })}>
                {priorities.map((priority) => <option key={priority} value={priority}>{formatLabel(priority)}</option>)}
              </select>
            </label>
            <label className="studio-task-editor__field">
              <span>Deadline</span>
              <input type="date" value={form.deadline || ''} onChange={(event) => setForm({ ...form, deadline: event.target.value })} />
            </label>
          </div>
          <div className="studio-task-editor__stack">
            <label className="studio-task-editor__field">
              <span>Description</span>
              <textarea value={form.description || ''} onChange={(event) => setForm({ ...form, description: event.target.value })} />
            </label>
            <label className="studio-task-editor__field">
              <span>Notes</span>
              <textarea value={form.notes || ''} onChange={(event) => setForm({ ...form, notes: event.target.value })} />
            </label>
          </div>
        </div>
      ) : null}
      {isEditMode ? <button className="primary-button" type="button" onClick={saveTask}>Save and send again</button> : null}
      {isReassignMode ? (
        <form className="studio-mini-form" onSubmit={submitReassign}>
          <div className="studio-form__grid">
            <label>
              <span>Current employee</span>
              <input readOnly value={task.assignedEmployee || 'Unassigned'} />
            </label>
            <label>
              <span>New employee</span>
              <select value={form.assignedTo || ''} onChange={(event) => setForm({ ...form, assignedTo: event.target.value })}>
                {!reassignOptions.length ? <option value="">No other studio employee available</option> : null}
                {reassignOptions.map((employee) => <option key={employee.id} value={employee.id}>{employee.name} ({roleLabels[employee.role] || formatLabel(employee.role)})</option>)}
              </select>
            </label>
            <label>
              <span>Current status</span>
              <input readOnly value={formatStatusLabel(task.status)} />
            </label>
            <label>
              <span>New assignee role</span>
              <input readOnly value={selectedEmployee ? `${formatLabel(selectedEmployee.department)} / ${roleLabels[selectedEmployee.role] || formatLabel(selectedEmployee.role)}` : 'No reassignment target available'} />
            </label>
          </div>
          <label>
            <span>Weak point / why reassign?</span>
            <textarea required value={reassignReason} onChange={(event) => setReassignReason(event.target.value)} placeholder="Tell what is the weak point and why another employee should continue this task." />
          </label>
          <button className="primary-button" type="submit" disabled={!canSubmitReassign}>Confirm reassign</button>
        </form>
      ) : null}
      {isRequestUpdateMode ? (
        <form className="studio-mini-form" onSubmit={submitRequestUpdate}>
          <div className="studio-form__grid">
            <label>
              <span>Employee</span>
              <input readOnly value={task.assignedEmployee || 'Unassigned'} />
            </label>
            <label>
              <span>Status to send back</span>
              <input readOnly value="Changes Requested" />
            </label>
          </div>
          <label>
            <span>What should the employee fix?</span>
            <textarea required value={updateReason} onChange={(event) => setUpdateReason(event.target.value)} placeholder="Explain the weak point and what should be updated, then send it back again to the employee." />
          </label>
          <button className="primary-button" type="submit">Send update request</button>
        </form>
      ) : null}
      {message ? <span>{message}</span> : null}
      {!isReassignMode && !isRequestUpdateMode ? (
        <>
          <div className="studio-version-list">
            {task.versions.length ? task.versions.map((version) => (
              <article key={version.id} className="studio-version-card">
                <strong>{version.versionLabel}</strong>
                <StudioStatusBadge value={version.status} />
                <span>{version.isLatest ? 'Latest Version' : ''}</span>
                <span>{version.isFinal ? 'Final Approved Version' : ''}</span>
              </article>
            )) : <EmptyState title="No versions yet" message="Submitted versions will appear here without replacing old media." />}
          </div>
          <form className="studio-mini-form" onSubmit={submitVersion}>
            <label>
              <span>Add submitted version files</span>
              <input type="file" multiple onChange={(event) => setVersionFiles(event.target.files)} />
            </label>
            <label>
              <span>Version notes</span>
              <textarea value={versionNotes} onChange={(event) => setVersionNotes(event.target.value)} />
            </label>
            <button className="primary-button" type="submit">Create version</button>
          </form>
        </>
      ) : null}
    </section>
  );
}

function ReassignTasksPage({ tasks, employees, refresh }) {
  const [taskId, setTaskId] = useState(tasks[0]?.id || '');
  const [assignedTo, setAssignedTo] = useState('');
  const [reason, setReason] = useState('');
  const task = tasks.find((item) => String(item.id) === String(taskId));

  async function submit(event) {
    event.preventDefault();
    await patchPortalResource(`studio-admin/tasks/${taskId}/reassign`, { assignedTo, reason });
    setReason('');
    refresh();
  }

  return (
    <form className="studio-form studio-form--compact portal-panel portal-panel--compact" onSubmit={submit}>
      <div className="studio-form__grid">
        <label>
          <span>Select task</span>
          <select value={taskId} onChange={(event) => setTaskId(event.target.value)}>
            {tasks.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
          </select>
        </label>
        <label>
          <span>Current assigned employee</span>
          <input readOnly value={task?.assignedEmployee || ''} />
        </label>
        <label>
          <span>New employee</span>
          <select required value={assignedTo} onChange={(event) => setAssignedTo(event.target.value)}>
            <option value="">Select employee</option>
            {employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}
          </select>
        </label>
      </div>
      <label>
        <span>Reassignment reason</span>
        <textarea required value={reason} onChange={(event) => setReason(event.target.value)} />
      </label>
      <button className="primary-button" type="submit">Reassign task</button>
    </form>
  );
}

function StudioMediaLibraryPage() {
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    getPortalResource('studio-admin/media-library')
      .then((response) => setItems(response.data))
      .catch((requestError) => setError(requestError.message));
  }, []);

  if (error) return <EmptyState title="Unable to load media library" message={error} />;
  if (!items) return <LoadingState label="Loading media library" />;
  if (!items.length) return <EmptyState title="No approved media yet" message="Approved and final version files will appear here grouped by client, event, task, and version." />;

  return (
    <div className="studio-media-grid">
      {items.map((item) => (
        <article key={item.id} className="studio-media-card">
          <div className="studio-media-card__preview">{String(item.fileType || '').startsWith('image/') && item.fileUrl ? <img src={item.fileUrl} alt="" /> : <span>{item.fileType || 'file'}</span>}</div>
          <strong>{item.fileName}</strong>
          <span>{item.clientName} / {item.eventName}</span>
          <span>{item.taskTitle} / {item.versionLabel}</span>
          <div className="studio-actions">
            <StudioStatusBadge value={item.status} />
            {item.isFinal ? <span className="studio-chip studio-chip--completed">Final</span> : null}
          </div>
          <div className="studio-row-actions">
            <a href={item.fileUrl} target="_blank" rel="noreferrer">View version</a>
            <a href={item.fileUrl} download={item.fileName}>Download file</a>
          </div>
        </article>
      ))}
    </div>
  );
}

const studioBoardColumns = [
  { key: 'open', label: 'Open' },
  { key: 'in_progress', label: 'In Progress' },
  { key: 'review', label: 'Review' },
  { key: 'changes_requested', label: 'Changes Requested' },
  { key: 'done', label: 'Done' }
];

function getTaskBoardLane(task) {
  const status = String(task?.status || '');
  if (['completed', 'approved'].includes(status)) return 'done';
  if (status === 'ready_for_review') return 'review';
  if (status === 'changes_requested') return 'changes_requested';
  if (status === 'in_progress') return 'in_progress';
  return 'open';
}

function getStatusForBoardLane(lane) {
  if (lane === 'done') return 'completed';
  if (lane === 'review') return 'ready_for_review';
  if (lane === 'changes_requested') return 'changes_requested';
  if (lane === 'in_progress') return 'in_progress';
  return 'assigned';
}

function getInitials(name) {
  return String(name || 'SU')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('') || 'SU';
}

function StudioPriorityBadge({ value }) {
  return <span className={`studio-chip studio-chip--priority-${String(value || '').replaceAll('_', '-')}`}>{formatLabel(value)}</span>;
}

function StudioProgressRing({ value = 0 }) {
  const safeValue = Math.max(0, Math.min(100, Number(value) || 0));
  const radius = 24;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - ((safeValue / 100) * circumference);

  return (
    <div className="studio-progress-ring" aria-label={`${safeValue}% progress`}>
      <svg viewBox="0 0 64 64" aria-hidden="true">
        <circle cx="32" cy="32" r={radius} className="studio-progress-ring__track" />
        <circle
          cx="32"
          cy="32"
          r={radius}
          className="studio-progress-ring__value"
          style={{ strokeDasharray: circumference, strokeDashoffset: dashOffset }}
        />
      </svg>
      <strong>{safeValue}%</strong>
    </div>
  );
}

function StudioDashboardEmptyState() {
  return (
    <section className="portal-panel studio-dashboard-empty">
      <p className="eyebrow">Getting started</p>
      <h3>Start by assigning your first studio task</h3>
      <p className="studio-muted">Once the team starts working, this dashboard will show workload, progress, deadlines, tracked hours, and what was finished on time.</p>
    </section>
  );
}

function StudioProgressPage({ employees }) {
  const [overview, setOverview] = useState(null);
  const [error, setError] = useState('');
  const [operationsView, setOperationsView] = useState('board');
  const [draggingTaskId, setDraggingTaskId] = useState(null);

  const loadOverview = () => getPortalResource('studio-admin/progress')
    .then((response) => {
      setOverview(response.data);
      setError('');
    })
    .catch((requestError) => setError(requestError.message));

  useEffect(() => {
    loadOverview();
  }, []);

  const dashboard = useMemo(() => {
    const safeOverview = overview || {};
    const report = safeOverview.report || {};
    const employeeStats = Array.isArray(safeOverview.employeeStats) ? safeOverview.employeeStats : [];
    const attentionTasks = Array.isArray(safeOverview.attentionTasks) ? safeOverview.attentionTasks : [];
    const recentFinishedTasks = Array.isArray(safeOverview.recentFinishedTasks) ? safeOverview.recentFinishedTasks : [];
    const deadlineReport = Array.isArray(safeOverview.deadlineReport) ? safeOverview.deadlineReport : [];
    const taskHoursReport = Array.isArray(safeOverview.taskHoursReport) ? safeOverview.taskHoursReport : [];
    const tasks = Array.isArray(safeOverview.tasks) ? safeOverview.tasks : [];
    const deadlineBreakdown = report.deadlineBreakdown || {};
    const board = Object.fromEntries(studioBoardColumns.map((column) => [column.key, []]));
    const taskById = Object.fromEntries(tasks.map((task) => [String(task.id), task]));
    const deadlineStateByTask = Object.fromEntries(deadlineReport.map((task) => [String(task.id), task.deadlineState]));

    tasks.forEach((task) => {
      const lane = getTaskBoardLane(task);
      board[lane].push(task);
    });

    return {
      report,
      employeeStats,
      attentionTasks,
      recentFinishedTasks,
      deadlineReport,
      taskHoursReport,
      tasks,
      taskById,
      deadlineStateByTask,
      deadlineBreakdown,
      board,
      kpis: [
        ['Total Tasks', safeOverview.total ?? tasks.length],
        ['Active Employees', safeOverview.activeEmployees ?? employeeStats.filter((employee) => employee.totalTasks > 0).length],
        ['Overdue', safeOverview.overdue ?? deadlineBreakdown.overdueOpen ?? 0],
        ['Completion Rate', `${safeOverview.completionRate ?? 0}%`]
      ],
      optionalKpis: (safeOverview.completed ?? 0) >= 3 ? [
        ['Avg Hours / Task', formatDuration(report.avgHoursPerTask ?? 0)],
        ['Avg Hours / Done Task', formatDuration(report.avgHoursPerCompletedTask ?? 0)]
      ] : []
    };
  }, [overview]);

  if (error) return <EmptyState title="Unable to load progress" message={error} />;
  if (!overview) return <LoadingState label="Loading studio progress" />;

  async function moveTaskToLane(taskId, lane) {
    const task = dashboard.tasks.find((item) => String(item.id) === String(taskId));
    if (!task) return;

    const nextStatus = getStatusForBoardLane(lane);
    if (task.status === nextStatus || (getTaskBoardLane(task) === lane && lane !== 'open')) return;

    await patchPortalResource(`studio-admin/tasks/${task.id}`, {
      status: nextStatus
    });
    await loadOverview();
  }

  if (!dashboard.tasks.length) return <StudioDashboardEmptyState />;

  return (
    <div className="studio-workspace">
      <section className="portal-panel studio-progress-hero">
        <div>
          <p className="eyebrow">Creative production dashboard</p>
          <h3>Studio team performance</h3>
          <p className="studio-muted">A lightweight view of who is editing what, what needs review, and which work is slipping past deadline.</p>
        </div>
        <div className="studio-progress-hero__stats">
          <article className="portal-card">
            <span>Most active</span>
            <strong>{dashboard.report.busiestEmployee?.name || dashboard.report.topPerformer?.name || 'No activity yet'}</strong>
            <p>{dashboard.report.busiestEmployee ? `${dashboard.report.busiestEmployee.openTasks ?? 0} open tasks / ${formatDuration(dashboard.report.busiestEmployee.trackedSeconds ?? 0)} tracked` : 'Team activity will appear here.'}</p>
          </article>
          <article className="portal-card">
            <span>Done on time</span>
            <strong>{dashboard.deadlineBreakdown.finishedBeforeDeadline ?? 0}</strong>
            <p>{dashboard.deadlineBreakdown.finishedAfterDeadline ?? 0} tasks were finished after deadline.</p>
          </article>
          <article className="portal-card">
            <span>Needs attention</span>
            <strong>{dashboard.report.needsAttention?.name || 'No blockers'}</strong>
            <p>{dashboard.report.needsAttention ? `${dashboard.report.needsAttention.changesRequestedTasks ?? 0} needs fixes / ${dashboard.report.needsAttention.overdueTasks ?? 0} overdue` : 'No employee currently blocked.'}</p>
          </article>
        </div>
      </section>

      <div className="portal-card-grid studio-progress-cards">
        {dashboard.kpis.map(([label, value]) => (
          <article key={label} className="portal-card">
            <span>{label}</span>
            <strong>{value}</strong>
          </article>
        ))}
      </div>

      {dashboard.optionalKpis.length ? (
        <div className="portal-card-grid studio-progress-cards studio-progress-cards--management">
          {dashboard.optionalKpis.map(([label, value]) => (
            <article key={label} className="portal-card">
              <span>{label}</span>
              <strong>{value}</strong>
            </article>
          ))}
        </div>
      ) : null}

      <div className="portal-card-grid studio-progress-split">
        <article className="portal-panel">
          <div className="studio-drawer__header">
            <div>
              <p className="eyebrow">Team</p>
              <h3>Small-team workload</h3>
            </div>
          </div>
          {dashboard.employeeStats.length > 8 ? (
            <div className="portal-table-wrap">
              <table className="portal-table studio-table">
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>Role</th>
                    <th>Open</th>
                    <th>Tracked</th>
                    <th>Progress</th>
                  </tr>
                </thead>
                <tbody>
                  {dashboard.employeeStats.map((employee) => (
                    <tr key={employee.id}>
                      <td>{employee.name}</td>
                      <td>{roleLabels[employee.role] || formatLabel(employee.role)}</td>
                      <td>{employee.openTasks}</td>
                      <td>{formatDuration(employee.trackedSeconds)}</td>
                      <td>{employee.averageProgress}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="studio-team-grid">
              {dashboard.employeeStats.map((employee) => (
                <article key={employee.id} className="studio-team-card">
                  <div className="studio-team-card__header">
                    <div className="studio-team-card__identity">
                      <div className="avatar studio-team-card__avatar">{getInitials(employee.name)}</div>
                      <div>
                        <strong>{employee.name}</strong>
                        <span>{roleLabels[employee.role] || formatLabel(employee.role)}</span>
                      </div>
                    </div>
                    <StudioProgressRing value={employee.averageProgress} />
                  </div>
                  <div className="studio-team-card__meta">
                    <div>
                      <span>Open tasks</span>
                      <strong>{employee.openTasks}</strong>
                    </div>
                    <div>
                      <span>Tracked</span>
                      <strong>{formatDuration(employee.trackedSeconds)}</strong>
                    </div>
                    <div>
                      <span>Review / fixes</span>
                      <strong>{employee.readyForReviewTasks + employee.changesRequestedTasks}</strong>
                    </div>
                    <div>
                      <span>Done on time</span>
                      <strong>{employee.doneBeforeDeadline ?? 0}</strong>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </article>

        <article className="portal-panel">
          <div className="studio-drawer__header">
            <div>
              <p className="eyebrow">Deadline tracking</p>
              <h3>One place for deadline discipline</h3>
            </div>
          </div>
          <div className="portal-card-grid studio-progress-cards">
            <article className="portal-card">
              <span>Finished before deadline</span>
              <strong>{dashboard.deadlineBreakdown.finishedBeforeDeadline ?? 0}</strong>
            </article>
            <article className="portal-card">
              <span>Finished after deadline</span>
              <strong>{dashboard.deadlineBreakdown.finishedAfterDeadline ?? 0}</strong>
            </article>
            <article className="portal-card">
              <span>Tasks without deadline</span>
              <strong>{dashboard.deadlineBreakdown.withoutDeadline ?? 0}</strong>
            </article>
            <article className="portal-card">
              <span>Overdue now</span>
              <strong>{dashboard.deadlineBreakdown.overdueOpen ?? 0}</strong>
            </article>
          </div>
          <div className="studio-progress-deadline-list">
            {dashboard.deadlineReport.slice(0, 4).map((task) => (
              <div key={task.id} className="studio-progress-deadline-list__item">
                <div>
                  <strong>{task.title}</strong>
                  <span>{task.assignedEmployee}</span>
                </div>
                <DeadlineStateBadge value={task.deadlineState} />
              </div>
            ))}
          </div>
        </article>
      </div>

      <section className="portal-panel">
        <div className="studio-drawer__header">
          <div>
            <p className="eyebrow">Operations board</p>
            <h3>Studio workflow</h3>
            <span className="studio-muted">Board first, table second. Drag cards between columns to update status.</span>
          </div>
          <div className="studio-view-toggle" role="tablist" aria-label="Operations board view">
            <button type="button" className={operationsView === 'board' ? 'primary-button' : ''} onClick={() => setOperationsView('board')}>Board</button>
            <button type="button" className={operationsView === 'table' ? 'primary-button' : ''} onClick={() => setOperationsView('table')}>Table</button>
          </div>
        </div>

        {operationsView === 'board' ? (
          <div className="studio-kanban">
            {studioBoardColumns.map((column) => (
              <section
                key={column.key}
                className="studio-kanban__column"
                onDragOver={(event) => event.preventDefault()}
                onDrop={async (event) => {
                  event.preventDefault();
                  const taskId = event.dataTransfer.getData('text/plain') || draggingTaskId;
                  setDraggingTaskId(null);
                  if (taskId) await moveTaskToLane(taskId, column.key);
                }}
              >
                <header className="studio-kanban__column-header">
                  <div>
                    <span>{column.label}</span>
                    <strong>{dashboard.board[column.key].length}</strong>
                  </div>
                </header>
                <div className="studio-kanban__cards">
                  {dashboard.board[column.key].map((task) => (
                    <article
                      key={task.id}
                      className="studio-kanban-card"
                      draggable
                      onDragStart={(event) => {
                        setDraggingTaskId(String(task.id));
                        event.dataTransfer.setData('text/plain', String(task.id));
                      }}
                      onDragEnd={() => setDraggingTaskId(null)}
                    >
                      <div className="studio-kanban-card__header">
                        <strong>{task.title}</strong>
                        <StudioStatusBadge value={task.status} />
                      </div>
                      <div className="studio-kanban-card__meta">
                        <span>{task.assignedEmployee || 'Unassigned'}</span>
                        <span>{formatDuration(task.trackedSeconds)}</span>
                      </div>
                      <div className="studio-kanban-card__footer">
                        <StudioPriorityBadge value={task.priority || 'medium'} />
                        {task.deadline ? <DeadlineStateBadge value={dashboard.deadlineStateByTask[String(task.id)] || 'within_deadline'} /> : null}
                      </div>
                      <div className="studio-progress-bar">
                        <span style={{ width: `${Math.max(0, Math.min(100, Number(task.progressPercentage || 0)))}%` }} />
                      </div>
                    </article>
                  ))}
                </div>
              </section>
            ))}
          </div>
        ) : (
          <div className="portal-table-wrap">
            <table className="portal-table studio-table">
              <thead>
                <tr>
                  <th>Task</th>
                  <th>Employee</th>
                  <th>Status</th>
                  <th>Priority</th>
                  <th>Tracked</th>
                  <th>Deadline</th>
                  <th>Progress</th>
                </tr>
              </thead>
              <tbody>
                {dashboard.tasks.map((task) => (
                  <tr key={task.id}>
                    <td><strong>{task.title}</strong></td>
                    <td>{task.assignedEmployee || 'Unassigned'}</td>
                    <td><StudioStatusBadge value={task.status} /></td>
                    <td><StudioPriorityBadge value={task.priority || 'medium'} /></td>
                    <td>{formatDuration(task.trackedSeconds)}</td>
                    <td>{formatDate(task.deadline)}</td>
                    <td>{task.progressPercentage || 0}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="portal-card-grid studio-progress-split">
        <article className="portal-panel">
          <div className="studio-drawer__header">
            <div>
              <p className="eyebrow">Task hours</p>
              <h3>Most worked tasks</h3>
            </div>
          </div>
          <div className="portal-table-wrap">
            <table className="portal-table studio-table">
              <thead>
                <tr>
                  <th>Task</th>
                  <th>Employee</th>
                  <th>Status</th>
                  <th>Tracked</th>
                  <th>Workload</th>
                  <th>Progress</th>
                  <th>Priority</th>
                </tr>
              </thead>
              <tbody>
                {dashboard.taskHoursReport.length ? dashboard.taskHoursReport.map((task) => (
                  <tr key={task.id}>
                    <td><strong>{task.title}</strong></td>
                    <td>{task.assignedEmployee}</td>
                    <td><StudioStatusBadge value={task.status} /></td>
                    <td>{formatDuration(task.trackedSeconds)}</td>
                    <td>{task.trackedSeconds > 3600 ? 'Heavy' : task.trackedSeconds > 900 ? 'Medium' : 'Light'}</td>
                    <td>{task.progressPercentage || 0}%</td>
                    <td><StudioPriorityBadge value={dashboard.taskById[String(task.id)]?.priority || 'medium'} /></td>
                  </tr>
                )) : (
                  <tr>
                    <td colSpan="7">No task time data yet.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </article>

        <article className="portal-panel">
          <div className="studio-drawer__header">
            <div>
              <p className="eyebrow">Finished work</p>
              <h3>Recent completions</h3>
            </div>
          </div>
          <div className="portal-table-wrap">
            <table className="portal-table studio-table">
              <thead>
                <tr>
                  <th>Task</th>
                  <th>Employee</th>
                  <th>Finished</th>
                  <th>Tracked</th>
                  <th>Deadline state</th>
                </tr>
              </thead>
              <tbody>
                {dashboard.recentFinishedTasks.length ? dashboard.recentFinishedTasks.map((task) => (
                  <tr key={task.id}>
                    <td><strong>{task.title}</strong></td>
                    <td>{task.assignedEmployee}</td>
                    <td>{formatDateTime(task.completedAt)}</td>
                    <td>{formatDuration(task.trackedSeconds)}</td>
                    <td><DeadlineStateBadge value={task.deadlineState} /></td>
                  </tr>
                )) : (
                  <tr>
                    <td colSpan="5">No finished tasks yet.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </article>
      </div>

      {dashboard.attentionTasks.length ? (
        <section className="portal-panel">
          <div className="studio-drawer__header">
            <div>
              <p className="eyebrow">Attention queue</p>
              <h3>Only the tasks that need action now</h3>
            </div>
          </div>
          <div className="portal-table-wrap">
            <table className="portal-table studio-table">
              <thead>
                <tr>
                  <th>Task</th>
                  <th>Employee</th>
                  <th>Status</th>
                  <th>Reason</th>
                  <th>Tracked</th>
                  <th>Updated</th>
                </tr>
              </thead>
              <tbody>
                {dashboard.attentionTasks.map((task) => (
                  <tr key={task.id}>
                    <td><strong>{task.title}</strong></td>
                    <td>{task.assignedEmployee}</td>
                    <td><StudioStatusBadge value={task.status} /></td>
                    <td>{task.reason}</td>
                    <td>{formatDuration(task.trackedSeconds)}</td>
                    <td>{formatDateTime(task.latestUpdate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </div>
  );
}

function ReviewReadyMediaPage({ refresh }) {
  const [items, setItems] = useState(null);
  const [comments, setComments] = useState({});
  const [error, setError] = useState('');

  const load = () => getPortalResource('studio-admin/review-ready')
    .then((response) => setItems(response.data))
    .catch((requestError) => setError(requestError.message));

  useEffect(() => {
    load();
  }, []);

  async function act(taskId, versionId, action) {
    await patchPortalResource(`studio-admin/tasks/${taskId}/versions/${versionId}/review`, {
      action,
      reviewComment: comments[versionId] || ''
    });
    await load();
    refresh();
  }

  if (error) return <EmptyState title="Unable to load review queue" message={error} />;
  if (!items) return <LoadingState label="Loading review ready media" />;
  if (!items.length) return <EmptyState title="Nothing ready for review" message="Versions marked ready for review will appear here." />;

  return (
    <div className="studio-review-list">
      {items.map((version) => (
        <article key={version.id} className="portal-panel">
          <div className="studio-drawer__header">
            <div>
              <p className="eyebrow">{version.task.clientName} / {version.task.eventName}</p>
              <h3>{version.task.title} / {version.versionLabel}</h3>
            </div>
            <StudioStatusBadge value={version.status} />
          </div>
          <div className="studio-version-list">
            {version.files.map((file) => (
              <a key={file.id} className="studio-version-card" href={file.fileUrl} target="_blank" rel="noreferrer">
                <strong>{file.fileName}</strong>
                <span>{file.fileType}</span>
              </a>
            ))}
          </div>
          <label>
            <span>Review comment</span>
            <textarea value={comments[version.id] || ''} onChange={(event) => setComments({ ...comments, [version.id]: event.target.value })} />
          </label>
          <div className="studio-actions">
            <button type="button" onClick={() => act(version.taskId, version.id, 'approve')}>Approve version</button>
            <button type="button" onClick={() => act(version.taskId, version.id, 'reject')}>Reject version</button>
            <button type="button" onClick={() => act(version.taskId, version.id, 'changes')}>Request changes</button>
            <button className="primary-button" type="button" onClick={() => act(version.taskId, version.id, 'final')}>Mark final</button>
          </div>
        </article>
      ))}
    </div>
  );
}

function ActivityLogsPage({ tasks, employees }) {
  const [logs, setLogs] = useState(null);
  const [filters, setFilters] = useState({ taskId: '', userId: '', action: '', date: '' });
  const [error, setError] = useState('');

  useEffect(() => {
    getPortalResource('studio-admin/activity-logs')
      .then((response) => setLogs(response.data))
      .catch((requestError) => setError(requestError.message));
  }, []);

  const actions = [...new Set((logs || []).map((log) => log.action))];
  const rows = (logs || []).filter((log) => (
    (!filters.taskId || String(log.taskId) === String(filters.taskId))
    && (!filters.userId || String(log.userId) === String(filters.userId))
    && (!filters.action || log.action === filters.action)
    && (!filters.date || String(log.createdAt || '').startsWith(filters.date))
  ));

  if (error) return <EmptyState title="Unable to load activity logs" message={error} />;
  if (!logs) return <LoadingState label="Loading activity logs" />;

  return (
    <div className="studio-workspace">
      <div className="studio-toolbar">
        <label>
          <span>Task</span>
          <select value={filters.taskId} onChange={(event) => setFilters({ ...filters, taskId: event.target.value })}>
            <option value="">All tasks</option>
            {tasks.map((task) => <option key={task.id} value={task.id}>{task.title}</option>)}
          </select>
        </label>
        <label>
          <span>User</span>
          <select value={filters.userId} onChange={(event) => setFilters({ ...filters, userId: event.target.value })}>
            <option value="">All users</option>
            {employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}
          </select>
        </label>
        <label>
          <span>Action</span>
          <select value={filters.action} onChange={(event) => setFilters({ ...filters, action: event.target.value })}>
            <option value="">All actions</option>
            {actions.map((action) => <option key={action} value={action}>{action}</option>)}
          </select>
        </label>
        <label>
          <span>Date</span>
          <input type="date" value={filters.date} onChange={(event) => setFilters({ ...filters, date: event.target.value })} />
        </label>
      </div>
      <div className="portal-table-wrap">
        <table className="portal-table">
          <thead>
            <tr>
              <th>Action</th>
              <th>Description</th>
              <th>Task</th>
              <th>User</th>
              <th>Date/time</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((log) => (
              <tr key={log.id}>
                <td>{log.action}</td>
                <td>{log.description}</td>
                <td>{log.taskTitle}</td>
                <td>{log.userName}</td>
                <td>{new Date(log.createdAt).toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function OneDriveStatusPage() {
  const [status, setStatus] = useState(null);
  const [error, setError] = useState('');
  const [action, setAction] = useState({ busy: false, message: '' });

  const load = () => getPortalResource('studio-admin/storage/status', { forceRefresh: true })
    .then((response) => { setStatus(response.data); setError(''); })
    .catch((requestError) => setError(requestError.message));

  useEffect(() => { load(); }, []);

  async function run(endpoint, busyMessage) {
    setAction({ busy: true, message: busyMessage });
    try {
      const response = await postPortalResource(endpoint, {});
      const result = response.data;
      const message = result.message || `Reconciliation finished: ${result.checked} checked, ${result.missing} missing, ${result.errors} errors.`;
      setAction({ busy: false, message });
      await load();
    } catch (requestError) {
      setAction({ busy: false, message: requestError.message });
    }
  }

  if (error) return <EmptyState title="Unable to load OneDrive status" message={error} />;
  if (!status) return <LoadingState label="Loading OneDrive status" />;
  const config = status.applicationConfig;
  const totals = status.totals;
  const connectionAvailable = config.valid || status.delegatedConnection.connected;

  return (
    <div className="studio-workspace">
      <section className="portal-panel">
        <div className="studio-drawer__header">
          <div>
            <p className="eyebrow">Microsoft Graph storage</p>
            <h3>{config.valid ? 'Application storage is configured' : 'Storage needs configuration'}</h3>
            <span className="studio-muted">Root: {config.rootFolderName || 'Unavailable'} · Mode: {config.authMode || 'Unavailable'}</span>
          </div>
          <StudioStatusBadge value={config.valid ? 'completed' : 'changes_requested'} />
        </div>
        {!config.valid ? <p className="form-error">{config.error}</p> : null}
        <div className="studio-actions">
          <button className="primary-button" type="button" disabled={action.busy || !connectionAvailable} onClick={() => run('studio-admin/storage/test', 'Testing Microsoft Graph connection…')}>Test connection</button>
          <button type="button" disabled={action.busy || !status.delegatedConnection.connected} onClick={() => run('studio-admin/storage/bootstrap-connected', 'Creating or verifying the Studio folder structure…')}>Create / verify folders</button>
          <button type="button" disabled={action.busy || !config.valid} onClick={() => run('studio-admin/storage/reconcile', 'Reconciling tracked OneDrive items…')}>Reconcile tracked items</button>
        </div>
        {action.message ? <p className="studio-muted" role="status">{action.message}</p> : null}
      </section>

      <div className="portal-card-grid studio-progress-cards">
        <article className="portal-card"><span>Stored files</span><strong>{totals.storedFiles}</strong></article>
        <article className="portal-card"><span>Failed files</span><strong>{totals.failedFiles}</strong></article>
        <article className="portal-card"><span>Active / retry sessions</span><strong>{totals.activeUploadSessions}</strong></article>
        <article className="portal-card"><span>Expired sessions</span><strong>{totals.expiredUploadSessions}</strong></article>
        <article className="portal-card"><span>Tracked folders</span><strong>{totals.trackedFolders}</strong></article>
        <article className="portal-card"><span>Tracked items</span><strong>{totals.trackedItems}</strong></article>
      </div>

      <section className="portal-panel">
        <div className="portal-table-wrap">
          <table className="portal-table">
            <tbody>
              <tr><th>Credential encryption</th><td>{status.secretStorage.encryptionConfigured ? (status.secretStorage.needsMigration ? 'Key configured; legacy secret needs migration' : 'Configured') : 'STORAGE_ENCRYPTION_KEY is missing'}</td></tr>
              <tr><th>Delegated connection</th><td>{status.delegatedConnection.connected ? `Connected${status.delegatedConnection.account?.displayName ? ` as ${status.delegatedConnection.account.displayName}` : ''}` : 'Not connected (not required for application-only uploads)'}</td></tr>
              <tr><th>Latest sync</th><td>{formatDateTime(status.latestSync?.last_sync_completed_at)}</td></tr>
              <tr><th>Latest storage audit</th><td>{formatDateTime(status.latestAudit?.created_at)}</td></tr>
              <tr><th>Dry-run uploads</th><td>{config.dryRun ? 'Enabled' : 'Disabled'}</td></tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

export function StudioAdminPage({ slug, title, config }) {
  const { tasks, employees, loading, error, refresh } = useStudioAdminData();
  const subtitle = useMemo(() => `${tasks.length} studio tasks / ${employees.length} studio users`, [tasks.length, employees.length]);

  if (loading) return <LoadingState label={`Loading ${title}`} />;
  if (error) return <EmptyState title="Studio Admin data error" message={error} />;

  const pages = {
    events: <StudioEventsPage />,
    'tasks/assign': <AssignTaskPage employees={employees} refresh={refresh} />,
    tasks: <TeamTasksPage tasks={tasks} employees={employees} refresh={refresh} />,
    team: <StudioTeamManagementPage />,
    tickets: <StudioTicketsPage scope="studio-admin" />,
    media: <StudioMediaLibraryPage />,
    progress: <StudioProgressPage employees={employees} />,
    reviews: <><ReviewReadyMediaPage refresh={refresh} /><StudioPortalPage slug="reviews" /></>,
    'pr-approvals': <StudioPortalPage slug="reviews" />,
    publications: <StudioPortalPage slug="publish" />,
    uploads: <StudioPortalPage slug="uploads" />,
    storage: <OneDriveStatusPage />,
    'onedrive-status': <OneDriveStatusPage />,
    activity: <ActivityLogsPage tasks={tasks} employees={employees} />
  };

  return (
    <section className="portal-page studio-admin-page studio-admin-page--compact">
      <div className="portal-page__intro portal-page__intro--glass">
        <p className="eyebrow">{config.title}</p>
        <h2>{title}</h2>
        <span className="studio-muted">{subtitle}</span>
      </div>
      {pages[slug] || <EmptyState title="Studio Admin page unavailable" message="This workspace is not configured yet." />}
    </section>
  );
}
