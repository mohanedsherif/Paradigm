import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import { createOneDriveShareLink, deletePortalResource, getPortalResource, patchPortalResource, postPortalResource, searchOneDriveMedia } from '../services/api.js';
import { copyTextToClipboard } from '../utils/clipboard.js';
import { EmptyState } from '../components/shared/EmptyState.jsx';
import { LoadingState } from '../components/shared/LoadingState.jsx';
import Folder from '../components/Folder.jsx';
import { StudioMediaLightbox } from '../components/StudioMediaLightbox.jsx';
import { StudioTeamManagementPage } from './StudioCollaborationPages.jsx';
import { StudioPortalPage } from './StudioPortalPages.jsx';
import { useAuth } from '../auth/AuthProvider.jsx';
import { StudioAdminDashboardPage } from './studioAdmin/StudioAdminDashboardPage.jsx';

const priorities = ['low', 'normal', 'medium', 'high', 'urgent'];
const statuses = ['pending', 'assigned', 'in_progress', 'ready_for_review', 'changes_requested', 'approved', 'completed', 'cancelled'];
const outputTypes = ['photos', 'video', 'reel', 'proposal media', 'design', 'other'];

function getLocale(i18n) {
  return i18n.resolvedLanguage?.startsWith('ar') ? 'ar-EG' : 'en';
}

function enumKey(value) {
  return String(value || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
}

function formatLabel(value, t, fallbackKey = 'none') {
  if (!value) return t(`studioAdmin.enums.${fallbackKey}`);
  const fallback = String(value).replaceAll('_', ' ');
  return t(`studioAdmin.enums.${enumKey(value)}`, { defaultValue: fallback });
}

function formatStatusLabel(value, t) {
  return formatLabel(['completed', 'done'].includes(value) ? 'done' : value, t);
}

function shortTaskCode(task) {
  const value = String(task.taskNumber || task.taskCode || task.id || '').trim();
  if (!value) return '-';
  const upper = value.toUpperCase();
  return upper.includes('-') ? upper.split('-').filter(Boolean)[0] : upper.slice(0, 8);
}

function isImageFile(file) {
  const type = String(file?.fileType || file?.type || '').toLowerCase();
  const url = String(file?.previewUrl || file?.fileUrl || file?.url || '').toLowerCase();
  return type.startsWith('image/') || /\.(png|jpe?g|gif|webp|svg)(?:[?#]|$)/.test(url) || url.startsWith('data:image/');
}

function VersionFileList({ files }) {
  if (!files?.length) return null;
  return (
    <div className="studio-version-card__files">
      {files.map((file) => {
        const key = file.id || file.oneDriveItemId || file.fileName;
        const openUrl = file.previewUrl || file.fileUrl;
        if (!openUrl) return <span key={key}>{file.fileName}</span>;
        if (isImageFile(file)) {
          return (
            <a key={key} className="studio-file-thumb" href={file.downloadUrl || openUrl} target="_blank" rel="noreferrer">
              <img src={file.previewUrl || openUrl} alt={file.fileName} loading="lazy" />
            </a>
          );
        }
        return <a key={key} href={file.downloadUrl || openUrl} target="_blank" rel="noreferrer">{file.fileName}</a>;
      })}
    </div>
  );
}

function formatNumber(value, locale, options) {
  return new Intl.NumberFormat(locale, options).format(Number(value || 0));
}

function formatPercent(value, locale) {
  return new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 }).format(Number(value || 0) / 100);
}

function formatDate(value, t, locale, fallbackKey = 'noDeadline') {
  if (!value) return t(`studioAdmin.common.${fallbackKey}`);
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(value));
}

function formatDateTime(value, t, locale) {
  if (!value) return t('studioAdmin.common.noActivityYet');
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}

function formatDateInputValue(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value).slice(0, 10);
  return date.toISOString().slice(0, 10);
}

function formatFileSize(value, locale) {
  const bytes = Number(value || 0);
  if (!bytes) return '0 MB';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const amount = bytes / 1024 ** index;
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: index > 1 ? 1 : 0 }).format(amount)} ${units[index]}`;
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

function formatDuration(totalSeconds, t, locale) {
  const safeSeconds = Math.max(Number(totalSeconds || 0), 0);
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  if (hours > 0) {
    return t('studioAdmin.common.duration.hoursMinutes', {
      hours: formatNumber(hours, locale),
      minutes: formatNumber(minutes, locale)
    });
  }
  return t('studioAdmin.common.duration.minutes', { minutes: formatNumber(minutes, locale) });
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
      .then((response) => {
        setData(response.data);
        return response.data;
      })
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
  const { t } = useTranslation();
  return <span className={`studio-chip studio-chip--${String(value || '').replaceAll('_', '-')}`}>{formatStatusLabel(value, t)}</span>;
}

function formatDeadlineStateLabel(value, t) {
  return t(`studioAdmin.deadlineStates.${enumKey(value)}`, { defaultValue: formatLabel(value, t) });
}

function DeadlineStateBadge({ value }) {
  const { t } = useTranslation();
  return <span className={`studio-chip studio-chip--deadline-${String(value || '').replaceAll('_', '-')}`}>{formatDeadlineStateLabel(value, t)}</span>;
}

function StudioFilters({ filters, onChange, tasks, employees }) {
  const { t } = useTranslation();
  const clients = [...new Set(tasks.map((task) => task.clientName).filter(Boolean))];
  const events = [...new Set(tasks.map((task) => task.eventName).filter(Boolean))];

  return (
    <div className="studio-toolbar">
      <label>
        <span>{t('studioAdmin.common.status')}</span>
        <select value={filters.status} onChange={(event) => onChange({ ...filters, status: event.target.value })}>
          <option value="">{t('studioAdmin.filters.allStatuses')}</option>
          {statuses.map((status) => <option key={status} value={status}>{formatStatusLabel(status, t)}</option>)}
        </select>
      </label>
      <label>
        <span>{t('studioAdmin.common.employee')}</span>
        <select value={filters.assignedTo} onChange={(event) => onChange({ ...filters, assignedTo: event.target.value })}>
          <option value="">{t('studioAdmin.filters.allEmployees')}</option>
          {employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}
        </select>
      </label>
      <label>
        <span>{t('studioAdmin.common.priority')}</span>
        <select value={filters.priority} onChange={(event) => onChange({ ...filters, priority: event.target.value })}>
          <option value="">{t('studioAdmin.filters.allPriorities')}</option>
          {priorities.map((priority) => <option key={priority} value={priority}>{formatLabel(priority, t)}</option>)}
        </select>
      </label>
      <label>
        <span>{t('studioAdmin.common.client')}</span>
        <select value={filters.clientName} onChange={(event) => onChange({ ...filters, clientName: event.target.value })}>
          <option value="">{t('studioAdmin.filters.allClients')}</option>
          {clients.map((client) => <option key={client} value={client}>{client}</option>)}
        </select>
      </label>
      <label>
        <span>{t('studioAdmin.common.event')}</span>
        <select value={filters.eventName} onChange={(event) => onChange({ ...filters, eventName: event.target.value })}>
          <option value="">{t('studioAdmin.filters.allEvents')}</option>
          {events.map((eventName) => <option key={eventName} value={eventName}>{eventName}</option>)}
        </select>
      </label>
    </div>
  );
}

function isDueToday(value) {
  if (!value) return false;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return false;
  const today = new Date();
  return date.getFullYear() === today.getFullYear()
    && date.getMonth() === today.getMonth()
    && date.getDate() === today.getDate();
}

function matchesStatusFilter(task, status) {
  if (!status) return true;
  if (status === 'done') return ['completed', 'approved'].includes(task.status);
  if (status === 'due_today') return isDueToday(task.deadline) && !['approved', 'completed', 'cancelled'].includes(task.status);
  if (status === 'overdue') return isPastDate(task.deadline) && !['approved', 'completed', 'cancelled'].includes(task.status);
  return task.status === status;
}

function filterTasks(tasks, filters) {
  return tasks.filter((task) => (
    matchesStatusFilter(task, filters.status)
    && (!filters.assignedTo || String(task.assignedTo || task.assigneeUserId) === String(filters.assignedTo))
    && (!filters.priority || task.priority === filters.priority)
    && (!filters.clientName || task.clientName === filters.clientName)
    && (!filters.eventName || task.eventName === filters.eventName)
  ));
}

function buildTeamDashboardProps(tasks = [], employees = []) {
  const activeStatuses = new Set(['assigned', 'pending', 'open', 'in_progress', 'ready_for_review', 'changes_requested']);
  const completedStatuses = new Set(['completed', 'approved']);
  const members = employees.map((employee) => {
    const employeeTasks = tasks.filter((task) => String(task.assignedTo || task.assigneeUserId || '') === String(employee.id));
    const activeTasks = employeeTasks.filter((task) => activeStatuses.has(task.status));
    const completedTasks = employeeTasks.filter((task) => completedStatuses.has(task.status));
    const reviewTasks = employeeTasks.filter((task) => task.status === 'ready_for_review');
    const changeTasks = employeeTasks.filter((task) => task.status === 'changes_requested');
    const overdueTasks = employeeTasks.filter((task) => isPastDate(task.deadline) && !['approved', 'completed', 'cancelled'].includes(task.status));
    const trackedSeconds = employeeTasks.reduce((sum, task) => sum + Number(task.trackedSeconds || 0), 0);
    const progress = employeeTasks.length
      ? Math.round(employeeTasks.reduce((sum, task) => sum + Number(task.progressPercentage || 0), 0) / employeeTasks.length)
      : 0;
    const latestTask = [...employeeTasks].sort((left, right) => (
      String(right.latestUpdate || right.updatedAt || right.createdAt || '').localeCompare(String(left.latestUpdate || left.updatedAt || left.createdAt || ''))
    ))[0] || null;
    const focusTask = activeTasks[0] || latestTask;
    const availability = employee.disabled
      ? 'Unavailable'
      : activeTasks.length >= 3
        ? 'At capacity'
        : activeTasks.length > 0
          ? 'Available with active work'
          : 'Available';

    return {
      id: employee.id,
      name: employee.name,
      role: employee.role,
      availability,
      progress,
      activeTasks: activeTasks.length,
      completedTasks: completedTasks.length,
      reviewTasks: reviewTasks.length,
      changeTasks: changeTasks.length,
      overdueTasks: overdueTasks.length,
      trackedSeconds,
      totalTasks: employeeTasks.length,
      focus: focusTask?.title || '',
      latestAction: latestTask ? `Task ${String(latestTask.status || 'updated').replaceAll('_', ' ')}` : '',
      latestActivity: latestTask?.latestUpdate || latestTask?.updatedAt || latestTask?.createdAt || null
    };
  });

  return {
    members,
    stats: {
      totalMembers: members.length,
      activeAssignments: members.reduce((sum, member) => sum + member.activeTasks, 0),
      completedAssignments: members.reduce((sum, member) => sum + member.completedTasks, 0),
      trackedSeconds: members.reduce((sum, member) => sum + member.trackedSeconds, 0)
    }
  };
}

function AssignTaskPage({ employees, refresh }) {
  const { t, i18n } = useTranslation();
  const locale = getLocale(i18n);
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
  const [dragOverTarget, setDragOverTarget] = useState(null);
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
    setMessage(t('studioAdmin.assignment.folderAssigned', {
      employee: studioEmployees.find((employee) => String(employee.id) === String(employeeId))?.name || t('studioAdmin.common.employeeLower')
    }));
  }

  function clearDragOverTarget(event) {
    if (event.relatedTarget && event.currentTarget.contains(event.relatedTarget)) return;
    setDragOverTarget(null);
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
      setMessage(t('studioAdmin.assignment.success'));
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
          <span>{t('studioAdmin.assignment.taskTitle')}</span>
          <input required value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} />
        </label>
        <label>
          <span>{t('studioAdmin.common.event')}</span>
          <select required value={form.eventId} onChange={(event) => setForm({ ...form, eventId: event.target.value })}>
            <option value="">{t('studioAdmin.assignment.selectEvent')}</option>
            {events.map((studioEvent) => <option key={studioEvent.id} value={studioEvent.id}>{studioEvent.eventName || studioEvent.name} — {studioEvent.location || t('studioAdmin.common.noLocation')} — {formatDate(studioEvent.eventDate || studioEvent.date, t, locale, 'noDate')}</option>)}
          </select>
        </label>
        <label>
          <span>{t('studioAdmin.assignment.quickBrief')}</span>
          <input value={form.brief} onChange={(event) => setForm({ ...form, brief: event.target.value })} placeholder={t('studioAdmin.assignment.quickBriefPlaceholder')} />
        </label>
        <label>
          <span>{t('studioAdmin.assignment.assignTo')}</span>
          <select required value={form.assignedTo} onChange={(event) => setForm({ ...form, assignedTo: event.target.value })}>
            <option value="">{t('studioAdmin.assignment.selectEmployee')}</option>
            {studioEmployees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}
          </select>
        </label>
        <label>
          <span>{t('studioAdmin.common.priority')}</span>
          <select value={form.priority} onChange={(event) => setForm({ ...form, priority: event.target.value })}>
            {priorities.map((priority) => <option key={priority} value={priority}>{formatLabel(priority, t)}</option>)}
          </select>
        </label>
        <label>
          <span>{t('studioAdmin.common.deadline')}</span>
          <input type="date" value={form.deadline} onChange={(event) => setForm({ ...form, deadline: event.target.value })} />
        </label>
        <label>
          <span>{t('studioAdmin.assignment.outputType')}</span>
          <select value={form.requiredOutputType} onChange={(event) => setForm({ ...form, requiredOutputType: event.target.value })}>
            {outputTypes.map((type) => <option key={type} value={type}>{formatLabel(type, t)}</option>)}
          </select>
        </label>
        <label>
          <span>{t('studioAdmin.assignment.referenceFiles')}</span>
          <input type="file" multiple onChange={(event) => setFiles(event.target.files)} />
        </label>
      </div>
      <section className="studio-folder-assignment" aria-label={t('studioAdmin.assignment.folderEmployeeAria')}>
        <div className="studio-folder-assignment__heading"><div><p className="eyebrow">{t('studioAdmin.assignment.folderAssignment')}</p><h4>{t('studioAdmin.assignment.eventFolders')}</h4></div><p>{t('studioAdmin.assignment.folderInstructions')}</p></div>
        <div className="studio-folder-assignment__body">
          <div className="studio-folder-list" aria-label={t('studioAdmin.assignment.categoryFoldersAria')}>
            {categories.map((category) => {
              const selected = form.requiredCategoryIds.includes(String(category.id));
              return <button
                key={category.id}
                type="button"
                draggable
                className={`studio-folder-card${selected ? ' studio-folder-card--selected' : ''}${dragOverTarget === `category-${category.id}` ? ' studio-folder-card--drop-target' : ''}`}
                onDragStart={() => setDraggedItem({ type: 'category', id: String(category.id) })}
                onDragEnd={() => { setDraggedItem(null); setDragOverTarget(null); }}
                onDragOver={(event) => {
                  event.preventDefault();
                  if (draggedItem?.type === 'employee') setDragOverTarget(`category-${category.id}`);
                }}
                onDragLeave={clearDragOverTarget}
                onDrop={(event) => {
                  event.preventDefault();
                  if (draggedItem?.type === 'employee') assignFolderToEmployee(category.id, draggedItem.id);
                  setDraggedItem(null);
                  setDragOverTarget(null);
                }}
                onClick={() => selectCategory(category.id)}
              ><span className="studio-folder-card__icon" aria-hidden="true">▰</span><span>{category.name}</span><small>{selected ? t('studioAdmin.assignment.included') : category.oneDriveFolderName || category.folderName || t('studioAdmin.assignment.folder')}</small></button>;
            })}
          </div>
          <div className="studio-employee-drop-list" aria-label={t('studioAdmin.assignment.studioEmployeesAria')}>
            <span className="studio-employee-drop-list__label">{t('studioAdmin.assignment.dropFolders')}</span>
            {studioEmployees.map((employee) => <button
              key={employee.id}
              type="button"
              draggable
              className={`studio-employee-drop${String(form.assignedTo) === String(employee.id) ? ' studio-employee-drop--selected' : ''}${dragOverTarget === `employee-${employee.id}` ? ' studio-employee-drop--drop-target' : ''}`}
              onDragStart={() => setDraggedItem({ type: 'employee', id: String(employee.id) })}
              onDragEnd={() => { setDraggedItem(null); setDragOverTarget(null); }}
              onDragOver={(event) => {
                event.preventDefault();
                if (draggedItem?.type === 'category') setDragOverTarget(`employee-${employee.id}`);
              }}
              onDragLeave={clearDragOverTarget}
              onDrop={(event) => {
                event.preventDefault();
                if (draggedItem?.type === 'category') assignFolderToEmployee(draggedItem.id, employee.id);
                setDraggedItem(null);
                setDragOverTarget(null);
              }}
              onClick={() => setForm((current) => ({ ...current, assignedTo: String(employee.id) }))}
            ><span className="studio-employee-drop__avatar">{employee.name?.slice(0, 1) || 'S'}</span><span><b>{employee.name}</b><small>{String(form.assignedTo) === String(employee.id) ? t('studioAdmin.assignment.taskAssignee') : t('studioAdmin.assignment.dropFolderHere')}</small></span></button>)}
          </div>
        </div>
      </section>
      <label>
        <span>{t('studioAdmin.assignment.taskDescription')}</span>
        <textarea required value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} />
      </label>
      <label>
        <span>{t('studioAdmin.common.notes')}</span>
        <textarea value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} />
      </label>
      <div className="studio-actions">
        <button className="primary-button" type="submit" disabled={saving}>{saving ? t('studioAdmin.assignment.assigning') : t('studioAdmin.assignment.submit')}</button>
        {message ? <span>{message}</span> : null}
      </div>
    </form>
  );
}

const EVENT_TASK_STATUS_ORDER = ['assigned', 'in_progress', 'ready_for_review', 'changes_requested', 'ready_for_delivery', 'completed', 'cancelled'];

function eventTaskCounts(eventTasks) {
  const total = eventTasks.length;
  const overdue = eventTasks.filter((task) => isPastDate(task.deadline) && !['approved', 'completed', 'cancelled'].includes(task.status)).length;
  const completed = eventTasks.filter((task) => ['completed', 'approved'].includes(task.status)).length;
  return { total, overdue, completed };
}

function EventCard({ event, eventTasks, onOpen, t, locale }) {
  const counts = eventTaskCounts(eventTasks);
  return (
    <button type="button" className="sd-event-card studio-event-card--interactive" onClick={() => onOpen(event.id)}>
      <div className="studio-event-card__top">
        <h4>{event.eventName || event.name}</h4>
        <StudioStatusBadge value={event.status || 'active'} />
      </div>
      <div className="sd-event-card__meta">
        <span>{event.clientName || t('studioAdmin.common.noClient')}</span>
        {event.location ? <span>{event.location}</span> : null}
        <span>{formatDate(event.eventDate || event.date, t, locale, 'noDate')}</span>
      </div>
      <div className="studio-event-card__counts">
        <span>{t('studioAdmin.events.taskCount', { defaultValue: '{{count}} tasks', count: counts.total })}</span>
        {counts.overdue > 0 ? (
          <span className="studio-event-card__counts-overdue">{t('studioAdmin.events.overdueCount', { defaultValue: '{{count}} overdue', count: counts.overdue })}</span>
        ) : null}
        <span>{t('studioAdmin.events.completedCount', { defaultValue: '{{count}} completed', count: counts.completed })}</span>
      </div>
    </button>
  );
}

function EventDetailView({ eventId, detail, loading, error, onBack, onEdit, t, locale }) {
  if (loading) return <LoadingState label={t('studioAdmin.events.detail.loading', 'Loading event details')} />;
  if (error) return (
    <div className="studio-workspace">
      <button type="button" className="secondary-button studio-event-detail__back" onClick={onBack}>{t('studioAdmin.events.detail.back', '← Back to all events')}</button>
      <EmptyState title={t('studioAdmin.events.detail.errorTitle', 'Unable to load this event')} message={error} />
    </div>
  );
  if (!detail) return null;

  const { event, tasks = [], tickets = [] } = detail;
  const statusBreakdown = EVENT_TASK_STATUS_ORDER
    .map((status) => ({ status, count: tasks.filter((task) => task.status === status).length }))
    .filter((entry) => entry.count > 0);

  return (
    <div className="studio-workspace studio-event-detail">
      <button type="button" className="secondary-button studio-event-detail__back" onClick={onBack}>{t('studioAdmin.events.detail.back', '← Back to all events')}</button>

      <section className="portal-panel studio-event-detail__hero">
        <div className="studio-event-detail__hero-head">
          <div>
            <p className="eyebrow">{t('studioAdmin.events.detail.eyebrow', 'Studio event')}</p>
            <h2>{event.eventName || event.name}</h2>
          </div>
          <StudioStatusBadge value={event.status || 'active'} />
        </div>
        <div className="studio-event-detail__facts">
          <div><span>{t('studioAdmin.events.date')}</span><strong>{formatDate(event.eventDate || event.date, t, locale, 'noDate')}</strong></div>
          <div><span>{t('studioAdmin.events.location')}</span><strong>{event.location || t('studioAdmin.common.noClient')}</strong></div>
          <div><span>{t('studioAdmin.events.clientName')}</span><strong>{event.clientName || t('studioAdmin.common.noClient')}</strong></div>
          <div><span>{t('studioAdmin.events.accountManagerReference')}</span><strong>{event.accountManagerReference || '—'}</strong></div>
        </div>
        {event.description ? <p className="studio-muted studio-event-detail__description">{event.description}</p> : null}
        <button type="button" className="text-button studio-event-detail__edit" onClick={() => onEdit(event)}>{t('studioAdmin.common.edit')}</button>
      </section>

      <section className="portal-panel studio-event-detail__section">
        <div className="section-intro">
          <p className="eyebrow">{t('studioAdmin.events.detail.tasksEyebrow', 'Studio work')}</p>
          <h3>{t('studioAdmin.events.detail.tasksTitle', 'Tasks for this event')}</h3>
        </div>
        {statusBreakdown.length ? (
          <div className="studio-event-detail__status-row">
            {statusBreakdown.map((entry) => (
              <span key={entry.status} className="studio-event-detail__status-pill">
                <StudioStatusBadge value={entry.status} /><strong>{entry.count}</strong>
              </span>
            ))}
          </div>
        ) : null}
        {tasks.length ? (
          <div className="studio-compact-list">
            {tasks.map((task) => (
              <article key={task.id} className="studio-list-card studio-list-card--wide">
                <div>
                  <strong>{task.title}</strong>
                  <span>{task.assignedEmployee || t('studioAdmin.common.unassigned', 'Unassigned')} · {formatDate(task.deadline, t, locale)}</span>
                </div>
                <StudioStatusBadge value={task.status} />
              </article>
            ))}
          </div>
        ) : (
          <EmptyState title={t('studioAdmin.events.detail.noTasksTitle', 'No Studio tasks yet')} message={t('studioAdmin.events.detail.noTasksMessage', 'Tasks assigned to this event will appear here.')} />
        )}
      </section>

      <section className="portal-panel studio-event-detail__section">
        <div className="section-intro">
          <p className="eyebrow">{t('studioAdmin.events.detail.ticketsEyebrow', 'Where this came from')}</p>
          <h3>{t('studioAdmin.events.detail.ticketsTitle', 'Incoming requests behind this event')}</h3>
        </div>
        {tickets.length ? (
          <div className="studio-compact-list">
            {tickets.map((ticket) => (
              <article key={ticket.id} className="studio-list-card studio-list-card--wide">
                <div>
                  <strong>{ticket.title}</strong>
                  <span>
                    {ticket.ticketNumber} · {t('studioAdmin.events.detail.requestedBy', { defaultValue: 'Requested by {{name}}', name: ticket.accountManagerName || ticket.createdByName || t('studioAdmin.common.unassigned', 'Unassigned') })} · {formatDate(ticket.createdAt, t, locale)}
                  </span>
                </div>
                <span className={`studio-chip studio-chip--priority-${String(ticket.priority || 'normal').toLowerCase()}`}>{formatLabel(ticket.priority, t)}</span>
              </article>
            ))}
          </div>
        ) : (
          <EmptyState title={t('studioAdmin.events.detail.noTicketsTitle', 'No linked request found')} message={t('studioAdmin.events.detail.noTicketsMessage', 'This event has no Account Manager request or ticket linked to it yet.')} />
        )}
      </section>
    </div>
  );
}

function StudioEventsPage({ tasks: studioTasks = [] }) {
  const { t, i18n } = useTranslation();
  const locale = getLocale(i18n);
  const [searchParams, setSearchParams] = useSearchParams();
  const eventId = searchParams.get('eventId');
  const emptyForm = { eventName: '', eventDate: '', location: '', clientName: '', description: '', accountManagerReference: '', status: 'active' };
  const [events, setEvents] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');

  const load = () => getPortalResource('studio-admin/events', { forceRefresh: true })
    .then((response) => setEvents(response.data || []))
    .finally(() => setLoading(false));

  useEffect(() => { load().catch((error) => setMessage(error.message)); }, []);

  useEffect(() => {
    if (!eventId) { setDetail(null); return undefined; }
    let cancelled = false;
    setDetailLoading(true);
    setDetailError('');
    getPortalResource(`studio-admin/events/${eventId}/detail`, { forceRefresh: true })
      .then((response) => { if (!cancelled) setDetail(response.data || null); })
      .catch((requestError) => { if (!cancelled) setDetailError(requestError.message); })
      .finally(() => { if (!cancelled) setDetailLoading(false); });
    return () => { cancelled = true; };
  }, [eventId]);

  function openEvent(id) {
    setSearchParams({ eventId: id });
  }

  function backToGrid() {
    setSearchParams({}, { replace: true });
  }

  function editEvent(studioEvent) {
    setEditingId(studioEvent.id);
    setForm({
      eventName: studioEvent.eventName || studioEvent.name || '',
      eventDate: studioEvent.eventDate || studioEvent.date || '',
      location: studioEvent.location || '',
      clientName: studioEvent.clientName || '',
      description: studioEvent.description || '',
      accountManagerReference: studioEvent.accountManagerReference || '',
      status: studioEvent.status || 'active'
    });
    setShowForm(true);
    backToGrid();
  }

  async function save(event) {
    event.preventDefault();
    setMessage('');
    try {
      const response = editingId
        ? await patchPortalResource(`studio-admin/events/${editingId}`, form)
        : await postPortalResource('studio-admin/events', form);
      setForm(emptyForm);
      setEditingId(null);
      setShowForm(false);
      setMessage(editingId ? t('studioAdmin.events.updated') : response?.data?.oneDriveFolderProvisionStatus === 'ready'
        ? t('studioAdmin.events.createdWithFolder', { path: response.data.oneDriveFolderPath })
        : t('studioAdmin.events.createdFolderFailed', { error: response?.data?.oneDriveFolderProvisionError || t('studioAdmin.events.checkConnection') }));
      await load();
    } catch (error) {
      setMessage(error.message);
    }
  }

  if (loading) return <LoadingState label={t('studioAdmin.events.loading')} />;

  if (eventId) {
    return (
      <EventDetailView
        eventId={eventId}
        detail={detail}
        loading={detailLoading}
        error={detailError}
        onBack={backToGrid}
        onEdit={editEvent}
        t={t}
        locale={locale}
      />
    );
  }

  return <div className="studio-workspace">
    <section className="studio-event-toolbar">
      <div className="section-intro">
        <p className="eyebrow">{t('studioAdmin.events.eyebrow')}</p>
        <h3>{t('studioAdmin.events.allEventsTitle', 'Studio events')}</h3>
        <p>{t('studioAdmin.events.allEventsDescription', 'Every event Studio is producing media or tasks for. Click a card to see its tasks and where the request came from.')}</p>
      </div>
      <button type="button" className={showForm ? 'secondary-button' : 'primary-button'} onClick={() => { setShowForm((current) => !current); if (showForm) { setEditingId(null); setForm(emptyForm); } }}>
        {showForm ? t('studioAdmin.common.cancel') : t('studioAdmin.events.addEvent', '+ Add Event')}
      </button>
    </section>

    {showForm ? (
      <form className="studio-form studio-form--compact portal-panel" onSubmit={save}>
        <div className="section-intro"><p className="eyebrow">{t('studioAdmin.events.eyebrow')}</p><h3>{editingId ? t('studioAdmin.events.editTitle') : t('studioAdmin.events.createTitle')}</h3><p>{t('studioAdmin.events.description')}</p></div>
        <div className="studio-form__grid">
          <label><span>{t('studioAdmin.events.name')}</span><input required value={form.eventName} onChange={(event) => setForm({ ...form, eventName: event.target.value })} /></label>
          <label><span>{t('studioAdmin.events.date')}</span><input required type="date" value={form.eventDate} onChange={(event) => setForm({ ...form, eventDate: event.target.value })} /></label>
          <label><span>{t('studioAdmin.events.location')}</span><input required value={form.location} onChange={(event) => setForm({ ...form, location: event.target.value })} placeholder={t('studioAdmin.events.locationPlaceholder')} /></label>
          <label><span>{t('studioAdmin.events.clientName')}</span><input value={form.clientName} onChange={(event) => setForm({ ...form, clientName: event.target.value })} /></label>
          <label><span>{t('studioAdmin.events.accountManagerReference')}</span><input value={form.accountManagerReference} onChange={(event) => setForm({ ...form, accountManagerReference: event.target.value })} /></label>
          <label><span>{t('studioAdmin.common.status')}</span><select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value })}><option value="active">{formatLabel('active', t)}</option><option value="completed">{formatLabel('completed', t)}</option><option value="archived">{formatLabel('archived', t)}</option></select></label>
        </div>
        <label><span>{t('studioAdmin.common.description')}</span><textarea value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></label>
        <div className="studio-actions"><button className="primary-button" type="submit">{editingId ? t('studioAdmin.events.save') : t('studioAdmin.events.create')}</button>{editingId ? <button type="button" onClick={() => { setEditingId(null); setForm(emptyForm); setShowForm(false); }}>{t('studioAdmin.common.cancel')}</button> : null}{message ? <span>{message}</span> : null}</div>
      </form>
    ) : (message ? <p className="studio-muted">{message}</p> : null)}

    {events.length ? (
      <div className="sd-event-grid">
        {events.map((studioEvent) => (
          <EventCard
            key={studioEvent.id}
            event={studioEvent}
            eventTasks={studioTasks.filter((task) => String(task.eventId || '') === String(studioEvent.id))}
            onOpen={openEvent}
            t={t}
            locale={locale}
          />
        ))}
      </div>
    ) : (
      <EmptyState title={t('studioAdmin.events.emptyTitle', 'No Studio events yet')} message={t('studioAdmin.events.emptyMessage', 'Create your first event to start tracking Studio work against it.')} />
    )}
  </div>;
}

const DEEP_LINK_STATUS_FILTERS = new Set(['assigned', 'in_progress', 'ready_for_review', 'changes_requested', 'ready_for_delivery', 'completed', 'cancelled', 'done', 'due_today', 'overdue']);

function TeamTasksPage({ tasks, employees, refresh }) {
  const { t, i18n } = useTranslation();
  const locale = getLocale(i18n);
  const [searchParams, setSearchParams] = useSearchParams();
  const [filters, setFilters] = useState({ status: '', assignedTo: '', priority: '', clientName: '', eventName: '' });
  const [selectedTaskId, setSelectedTaskId] = useState(null);
  const [selectedTask, setSelectedTask] = useState(null);
  const [selectedMode, setSelectedMode] = useState('view');
  const [loadingTask, setLoadingTask] = useState(false);
  const [actionError, setActionError] = useState('');

  // Dashboard cards/links deep-link here with ?taskId= and/or ?filter=<status>
  // instead of a dedicated task-detail route -- this page already opens a task
  // inline, so we just seed that same state from the URL once on arrival.
  useEffect(() => {
    const deepLinkTaskId = searchParams.get('taskId');
    const deepLinkFilter = searchParams.get('filter');
    const deepLinkAssignedTo = searchParams.get('assignedTo');
    if (deepLinkTaskId) setSelectedTaskId(deepLinkTaskId);
    if (deepLinkFilter && DEEP_LINK_STATUS_FILTERS.has(deepLinkFilter)) {
      setFilters((current) => ({ ...current, status: deepLinkFilter }));
    }
    if (deepLinkAssignedTo) {
      setFilters((current) => ({ ...current, assignedTo: deepLinkAssignedTo }));
    }
    if (deepLinkTaskId || deepLinkFilter || deepLinkAssignedTo) setSearchParams({}, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep active work at the top of the queue and completed work at the bottom.
  const rows = filterTasks(tasks, filters)
    .filter((task) => filters.status === 'done' || filters.status === 'cancelled' || !['approved', 'completed', 'cancelled'].includes(task.status))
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
    [t('studioAdmin.tasks.summary.visibleWork'), formatNumber(rows.length, locale), t('studioAdmin.tasks.summary.filteredLoad')],
    [t('studioAdmin.tasks.summary.awaitingReview'), formatNumber(reviewRows.length, locale), t('studioAdmin.tasks.summary.readyForSignOff')],
    [t('studioAdmin.tasks.summary.overdueOpen'), formatNumber(overdueRows.length, locale), t('studioAdmin.tasks.summary.pastDeadline')],
    [t('studioAdmin.tasks.summary.trackedTime'), formatDuration(totalTrackedSeconds, t, locale), t('studioAdmin.tasks.summary.acrossVisible')]
  ];
  const focusCards = [
    [t('studioAdmin.tasks.reviewQueue'), formatNumber(reviewRows.length, locale), 'ready_for_review'],
    [t('studioAdmin.tasks.blockedFixes'), formatNumber(blockedRows.length, locale), 'changes_requested'],
    [t('studioAdmin.tasks.highPriority'), formatNumber(rows.filter((task) => ['high', 'urgent'].includes(task.priority)).length, locale), 'high'],
    [t('studioAdmin.tasks.averageProgress'), formatPercent(avgProgress, locale), null]
  ];

  useEffect(() => {
    if (selectedTaskId && rows.length && !rows.some((task) => String(task.id) === String(selectedTaskId))) {
      setSelectedTaskId(rows[0].id);
      return;
    }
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
    setActionError('');
  }

  async function removeTask(task) {
    const confirmed = window.confirm(t('studioAdmin.tasks.confirmRemove', {
      defaultValue: 'Remove this work item? It will also disappear from the employee queue.'
    }));
    if (!confirmed) return;

    try {
      setActionError('');
      await deletePortalResource(`studio-admin/tasks/${task.id}`);
      const nextData = await refresh();
      const nextTask = filterTasks(nextData?.tasks || [], filters)
        .find((item) => String(item.id) !== String(task.id) && !['approved', 'completed', 'cancelled'].includes(item.status));
      setSelectedTaskId(nextTask?.id || null);
      setSelectedTask(null);
      setSelectedMode('view');
    } catch (requestError) {
      setActionError(requestError.message);
    }
  }

  return (
    <div className="studio-workspace studio-workspace--plane">
      <section className="studio-command-hero">
        <div>
          <p className="eyebrow">{t('studioAdmin.tasks.eyebrow')}</p>
          <h3>{t('studioAdmin.tasks.title')}</h3>
          <p className="studio-muted">{t('studioAdmin.tasks.description')}</p>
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
              <p className="eyebrow">{t('studioAdmin.tasks.controlRoom')}</p>
              <h3>{t('studioAdmin.tasks.managerFocus')}</h3>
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
              <strong>{t('studioAdmin.tasks.views')}</strong>
              <button
                type="button"
                className={`studio-plane-group__item ${!filters.status ? 'studio-plane-group__item--active' : ''}`}
                onClick={() => setFilters((current) => ({ ...current, status: '' }))}
              >
                {t('studioAdmin.tasks.allWorkItems')}
              </button>
              <button
                type="button"
                className={`studio-plane-group__item ${['assigned', 'pending'].includes(filters.status) ? 'studio-plane-group__item--active' : ''}`}
                onClick={() => setFilters((current) => ({ ...current, status: 'assigned' }))}
              >
                {t('studioAdmin.tasks.backlog')}
              </button>
              <button
                type="button"
                className={`studio-plane-group__item ${filters.status === 'ready_for_review' ? 'studio-plane-group__item--active' : ''}`}
                onClick={() => setFilters((current) => ({ ...current, status: 'ready_for_review' }))}
              >
                {t('studioAdmin.tasks.reviewQueue')}
              </button>
              <button
                type="button"
                className={`studio-plane-group__item ${filters.status === 'done' ? 'studio-plane-group__item--active' : ''}`}
                onClick={() => setFilters((current) => ({ ...current, status: 'done' }))}
              >
                {t('studioAdmin.tasks.doneCount', { count: formatNumber(doneRows.length, locale) })}
              </button>
            </div>
            <div className="studio-plane-group">
              <strong>{t('studioAdmin.tasks.quickFocus')}</strong>
              <button
                type="button"
                className={`studio-plane-group__item ${filters.priority === 'high' ? 'studio-plane-group__item--active' : ''}`}
                onClick={() => setFilters((current) => ({ ...current, priority: current.priority === 'high' ? '' : 'high' }))}
              >
                {t('studioAdmin.tasks.highPriority')}
              </button>
              <button
                type="button"
                className="studio-plane-group__item"
                onClick={() => setFilters((current) => ({ ...current, eventName: '', clientName: '' }))}
              >
                {t('studioAdmin.tasks.clearClientEvent')}
              </button>
              <button
                type="button"
                className={`studio-plane-group__item ${selectedMode === 'reassign' ? 'studio-plane-group__item--active' : ''}`}
                onClick={() => selectedTaskSummary && openTask(selectedTaskSummary.id, 'reassign')}
              >
                {t('studioAdmin.tasks.reassignments')}
              </button>
            </div>
            <div className="studio-plane-group">
              <strong>{t('studioAdmin.tasks.capacity')}</strong>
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
                      <small>{t('studioAdmin.tasks.activeItems', { count: formatNumber(employee.activeCount, locale) })}</small>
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
              <p className="eyebrow">{t('studioAdmin.tasks.productionQueue')}</p>
              <h3>{filters.status ? formatStatusLabel(filters.status, t) : t('studioAdmin.tasks.allStudioWorkItems')}</h3>
            </div>
            <div className="studio-queue-health">
              <span>{t('studioAdmin.tasks.visibleCount', { count: formatNumber(rows.length, locale) })}</span>
              <span>{t('studioAdmin.tasks.reviewCount', { count: formatNumber(reviewRows.length, locale) })}</span>
              <span>{t('studioAdmin.tasks.overdueCount', { count: formatNumber(overdueRows.length, locale) })}</span>
            </div>
          </div>
          <div className="studio-plane-list">
            {actionError ? <p className="studio-feedback studio-feedback--error">{actionError}</p> : null}
            <div className="studio-plane-list__header">
              <span>{t('studioAdmin.common.id')}</span>
              <span>{t('studioAdmin.common.title')}</span>
              <span>{t('studioAdmin.common.state')}</span>
              <span>{t('studioAdmin.common.priority')}</span>
              <span>{t('studioAdmin.common.assignee')}</span>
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
                <span className="studio-plane-row__id" title={String(task.taskNumber || task.id || '').toUpperCase()}>{shortTaskCode(task)}</span>
                <div className="studio-plane-row__title">
                  <strong>{task.title}</strong>
                  <small>{task.clientName || t('studioAdmin.common.internal')} / {task.eventName || t('studioAdmin.common.noEvent')}</small>
                  <div className="studio-plane-row__signals">
                    <span className="studio-plane-row__meta-tag">{task.currentVersionLabel}</span>
                    <span className="studio-plane-row__meta-tag">{t('studioAdmin.tasks.updated', { date: formatDate(task.latestUpdate, t, locale, 'noDate') })}</span>
                    {isPastDate(task.deadline) && !['approved', 'completed', 'cancelled'].includes(task.status) ? (
                      <span className="studio-chip studio-chip--changes-requested">{t('studioAdmin.enums.overdue')}</span>
                    ) : null}
                  </div>
                  <div className="studio-progress-bar studio-progress-bar--row">
                    <span style={{ width: `${Math.max(0, Math.min(100, Number(task.progressPercentage || 0)))}%` }} />
                  </div>
                </div>
                <StudioStatusBadge value={task.status} />
                <StudioPriorityBadge value={task.priority || 'medium'} />
                <span>{task.assignedEmployee || t('studioAdmin.common.unassigned')}</span>
                <div className="studio-row-actions">
                  <button type="button" onClick={(event) => { event.stopPropagation(); openTask(task.id, 'edit'); }}>{t('studioAdmin.common.edit')}</button>
                  <button type="button" aria-label={t('studioAdmin.tasks.reassignTaskAria')} onClick={(event) => { event.stopPropagation(); openTask(task.id, 'reassign'); }}>{t('studioAdmin.tasks.move')}</button>
                  <button type="button" aria-label={t('studioAdmin.tasks.requestUpdateAria')} onClick={(event) => { event.stopPropagation(); openTask(task.id, 'request-update'); }}>{t('studioAdmin.tasks.update')}</button>
                  <button type="button" onClick={(event) => { event.stopPropagation(); removeTask(task); }}>{t('studioAdmin.tasks.remove', { defaultValue: 'Remove' })}</button>
                </div>
              </article>
            )) : (
              <EmptyState title={t('studioAdmin.tasks.noWorkItems')} message={t('studioAdmin.tasks.noWorkItemsDescription')} />
            )}
          </div>
        </section>

        <aside className="studio-plane-detail">
          {loadingTask ? <LoadingState label={t('studioAdmin.tasks.loadingWorkItem')} /> : null}
          {selectedTaskSummary ? (
            <>
              <section className="portal-panel studio-plane-properties">
                <div className="studio-drawer__header">
                  <div>
                    <p className="eyebrow">{t('studioAdmin.tasks.properties')}</p>
                    <h3>{selectedTaskSummary.title}</h3>
                  </div>
                </div>
                <div className="studio-plane-properties__grid">
                  <div><span>{t('studioAdmin.common.state')}</span><strong>{formatStatusLabel(selectedTaskSummary.status, t)}</strong></div>
                  <div><span>{t('studioAdmin.common.assignee')}</span><strong>{selectedTaskSummary.assignedEmployee || t('studioAdmin.common.unassigned')}</strong></div>
                  <div><span>{t('studioAdmin.common.priority')}</span><strong>{formatLabel(selectedTaskSummary.priority, t)}</strong></div>
                  <div><span>{t('studioAdmin.common.dueDate')}</span><strong>{formatDate(selectedTaskSummary.deadline, t, locale)}</strong></div>
                  <div><span>{t('studioAdmin.common.progress')}</span><strong>{formatPercent(selectedTaskSummary.progressPercentage, locale)}</strong></div>
                  <div><span>{t('studioAdmin.common.tracked')}</span><strong>{formatDuration(selectedTaskSummary.trackedSeconds, t, locale)}</strong></div>
                </div>
                <div className="studio-progress-bar studio-progress-bar--detail">
                  <span style={{ width: `${Math.max(0, Math.min(100, Number(selectedTaskSummary.progressPercentage || 0)))}%` }} />
                </div>
                <div className="studio-plane-properties__copy">
                  <p><strong>{t('studioAdmin.common.brief')}:</strong> {selectedTaskSummary.brief || t('studioAdmin.common.noBrief')}</p>
                  <p><strong>{t('studioAdmin.common.description')}:</strong> {selectedTaskSummary.description || t('studioAdmin.common.noDescription')}</p>
                </div>
                <div className="studio-version-list">
                  {(selectedTaskSummary.activityLogs || []).slice(0, 5).map((log) => (
                    <article key={log.id} className="studio-version-card">
                      <strong>{formatLabel(log.action, t)}</strong>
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
              <p className="eyebrow">{t('studioAdmin.tasks.workItemDetail')}</p>
              <h3>{t('studioAdmin.tasks.selectTask')}</h3>
              <p className="studio-muted">{t('studioAdmin.tasks.selectTaskDescription')}</p>
            </section>
          )}
        </aside>
      </div>

      <section className="portal-panel studio-done-tasks">
        <div className="studio-drawer__header">
          <div>
            <p className="eyebrow">{t('studioAdmin.tasks.completedWork')}</p>
            <h3>{t('studioAdmin.tasks.doneTasks')}</h3>
            <p className="studio-muted">{t('studioAdmin.tasks.doneTasksDescription')}</p>
          </div>
          <button type="button" className="text-button" onClick={() => setFilters((current) => ({ ...current, status: 'done' }))}>
            {t('studioAdmin.tasks.showInQueue', { count: formatNumber(doneRows.length, locale) })}
          </button>
        </div>
        {doneRows.length ? (
          <div className="studio-done-tasks__list">
            {doneRows.map((task) => (
              <button key={task.id} type="button" className="studio-done-task" onClick={() => openTask(task.id, 'view')}>
                <span className="studio-done-task__check" aria-hidden="true">✓</span>
                <span>
                  <strong>{task.title}</strong>
                  <small>{task.assignedEmployee || t('studioAdmin.common.unassigned')} · {task.completedAt ? t('studioAdmin.tasks.doneOn', { date: formatDate(task.completedAt, t, locale) }) : formatStatusLabel('approved', t)}</small>
                </span>
                <StudioStatusBadge value={task.status} />
              </button>
            ))}
          </div>
        ) : <EmptyState title={t('studioAdmin.tasks.noDoneTasks')} message={t('studioAdmin.tasks.noDoneTasksDescription')} />}
      </section>
    </div>
  );
}

function TaskDetail({ task, employees, refresh, mode, onRefreshTask, onClose }) {
  const { t, i18n } = useTranslation();
  const locale = getLocale(i18n);
  const [form, setForm] = useState({ ...task });
  const [versionFiles, setVersionFiles] = useState([]);
  const [versionNotes, setVersionNotes] = useState('');
  const [reassignReason, setReassignReason] = useState('');
  const [updateReason, setUpdateReason] = useState('');
  const [message, setMessage] = useState('');
  const [messageTone, setMessageTone] = useState('info');

  useEffect(() => {
    setForm({ ...task });
    setReassignReason('');
    setUpdateReason('');
    setMessage('');
    setMessageTone('info');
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
    try {
      setMessage('');
      setMessageTone('info');
      await patchPortalResource(`studio-admin/tasks/${task.id}`, {
        ...form,
        deadline: formatDateInputValue(form.deadline),
        dueDate: formatDateInputValue(form.deadline || form.dueDate),
        status: form.status || task.status
      });
      await refresh();
      await onRefreshTask(task.id, 'edit');
      setMessageTone('success');
      setMessage(t('studioAdmin.detail.editSuccess'));
    } catch (requestError) {
      setMessageTone('error');
      setMessage(requestError.message);
    }
  }

  async function submitVersion(event) {
    event.preventDefault();
    try {
      setMessage('');
      setMessageTone('info');
      const files = await readFiles(versionFiles);
      await postPortalResource(`studio-admin/tasks/${task.id}/versions`, { files, notes: versionNotes, status: 'ready_for_review' });
      setVersionFiles([]);
      setVersionNotes('');
      await refresh();
      await onRefreshTask(task.id, mode);
      setMessageTone('success');
      setMessage(t('studioAdmin.detail.versionCreated', { defaultValue: 'Version created.' }));
    } catch (requestError) {
      setMessageTone('error');
      setMessage(requestError.message);
    }
  }

  async function submitReassign(event) {
    event.preventDefault();
    try {
      setMessage('');
      setMessageTone('info');
      await patchPortalResource(`studio-admin/tasks/${task.id}/reassign`, {
        assignedTo: form.assignedTo,
        reason: reassignReason.trim()
      });
      await refresh();
      await onRefreshTask(task.id, 'reassign');
      setMessageTone('success');
      setMessage(t('studioAdmin.detail.reassignSuccess'));
      setReassignReason('');
    } catch (requestError) {
      setMessageTone('error');
      setMessage(requestError.message);
    }
  }

  async function submitRequestUpdate(event) {
    event.preventDefault();
    try {
      setMessage('');
      setMessageTone('info');
      await patchPortalResource(`studio-admin/tasks/${task.id}`, {
        status: 'changes_requested',
        notes: `${form.notes || ''}\n${t('studioAdmin.detail.updateRequestNote', { reason: updateReason.trim() })}`.trim()
      });
      await refresh();
      await onRefreshTask(task.id, 'request-update');
      setMessageTone('success');
      setMessage(t('studioAdmin.detail.updateSuccess'));
      setUpdateReason('');
    } catch (requestError) {
      setMessageTone('error');
      setMessage(requestError.message);
    }
  }

  async function markTaskDone() {
    try {
      setMessage('');
      setMessageTone('info');
      await patchPortalResource(`studio-admin/tasks/${task.id}`, { status: 'completed' });
      await refresh();
      await onRefreshTask(task.id, 'view');
      setMessageTone('success');
      setMessage(t('studioAdmin.detail.doneSuccess'));
    } catch (requestError) {
      setMessageTone('error');
      setMessage(requestError.message);
    }
  }

  const readOnly = mode === 'view';
  const isEditMode = mode === 'edit';
  const isReassignMode = mode === 'reassign';
  const isRequestUpdateMode = mode === 'request-update';
  const isDone = ['completed', 'approved'].includes(task.status);

  const summaryCards = (
    <div className="studio-task-detail-grid">
      <div className="portal-card">
        <span>{t('studioAdmin.common.status')}</span>
        <strong>{formatStatusLabel(task.status, t)}</strong>
        <p>{task.currentVersionLabel}</p>
      </div>
      <div className="portal-card">
        <span>{t('studioAdmin.common.trackedTime')}</span>
        <strong>{formatDuration(task.trackedSeconds || 0, t, locale)}</strong>
        <p>{task.isTimerRunning ? t('studioAdmin.detail.timerRunning') : t('studioAdmin.detail.timerStopped')}</p>
      </div>
      <div className="portal-card">
        <span>{t('studioAdmin.detail.started')}</span>
        <strong>{task.startedAt ? formatDate(task.startedAt, t, locale) : t('studioAdmin.detail.notStarted')}</strong>
        <p>{task.completedAt ? t('studioAdmin.tasks.doneOn', { date: formatDate(task.completedAt, t, locale) }) : t('studioAdmin.detail.stillActive')}</p>
      </div>
      <div className="portal-card">
        <span>{t('studioAdmin.detail.assigned')}</span>
        <strong>{task.assignedEmployee || t('studioAdmin.common.unassigned')}</strong>
        <p>{task.clientName && task.eventName ? `${task.clientName} / ${task.eventName}` : task.clientName || task.eventName || t('studioAdmin.common.noClientOrEvent')}</p>
      </div>
    </div>
  );

  return (
    <section className="studio-drawer portal-panel">
      <div className="studio-drawer__header">
        <div>
          <p className="eyebrow">
            {mode === 'view' ? t('studioAdmin.detail.requestDetails') : null}
            {mode === 'edit' ? t('studioAdmin.detail.editRequest') : null}
            {mode === 'reassign' ? t('studioAdmin.detail.reassignTask') : null}
            {mode === 'request-update' ? t('studioAdmin.detail.requestEmployeeUpdate') : null}
          </p>
          <h3>{task.title}</h3>
        </div>
        <div className="studio-actions">
          {readOnly ? <button type="button" onClick={() => onRefreshTask(task.id, 'edit')}>{t('studioAdmin.detail.editTask')}</button> : null}
          {readOnly && !isDone ? <button className="primary-button" type="button" onClick={markTaskDone}>{t('studioAdmin.detail.markDone')}</button> : null}
          <button type="button" className="text-button" onClick={onClose}>{t('studioAdmin.common.close')}</button>
        </div>
      </div>
      {summaryCards}
      {readOnly ? (
        <div className="studio-task-editor">
          <div className="studio-form__grid studio-task-editor__grid">
            <label className="studio-task-editor__field studio-task-editor__field--wide">
              <span>{t('studioAdmin.common.title')}</span>
              <div className="studio-task-editor__value">{form.title || t('studioAdmin.common.untitledTask')}</div>
            </label>
            <label className="studio-task-editor__field studio-task-editor__field--wide">
              <span>{t('studioAdmin.common.brief')}</span>
              <div className="studio-task-editor__value">{form.brief || t('studioAdmin.common.noBrief')}</div>
            </label>
            <label className="studio-task-editor__field">
              <span>{t('studioAdmin.common.event')}</span>
              <div className="studio-task-editor__value">{form.eventName || t('studioAdmin.common.noEventLinked')}</div>
            </label>
            <label className="studio-task-editor__field">
              <span>{t('studioAdmin.common.client')}</span>
              <div className="studio-task-editor__value">{form.clientName || t('studioAdmin.common.noClientLinked')}</div>
            </label>
            <label className="studio-task-editor__field">
              <span>{t('studioAdmin.common.priority')}</span>
              <div className="studio-task-editor__value">{formatLabel(form.priority, t)}</div>
            </label>
            <label className="studio-task-editor__field">
              <span>{t('studioAdmin.common.deadline')}</span>
              <div className="studio-task-editor__value">{formatDate(form.deadline, t, locale)}</div>
            </label>
          </div>
          <div className="studio-task-editor__stack">
            <label className="studio-task-editor__field">
              <span>{t('studioAdmin.common.description')}</span>
              <div className="studio-task-editor__value studio-task-editor__value--multiline">
                {form.description || t('studioAdmin.common.noDescription')}
              </div>
            </label>
            <label className="studio-task-editor__field">
              <span>{t('studioAdmin.common.notes')}</span>
              <div className="studio-task-editor__value studio-task-editor__value--multiline">
                {form.notes || t('studioAdmin.common.noNotes')}
              </div>
            </label>
          </div>
        </div>
      ) : null}
      {isEditMode ? (
        <div className="studio-task-editor">
          <div className="studio-form__grid studio-task-editor__grid">
            <label className="studio-task-editor__field studio-task-editor__field--wide">
              <span>{t('studioAdmin.common.title')}</span>
              <input value={form.title || ''} onChange={(event) => setForm({ ...form, title: event.target.value })} />
            </label>
            <label className="studio-task-editor__field studio-task-editor__field--wide">
              <span>{t('studioAdmin.common.brief')}</span>
              <input value={form.brief || ''} onChange={(event) => setForm({ ...form, brief: event.target.value })} />
            </label>
            <label className="studio-task-editor__field">
              <span>{t('studioAdmin.common.event')}</span>
              <input value={form.eventName || ''} onChange={(event) => setForm({ ...form, eventName: event.target.value })} />
            </label>
            <label className="studio-task-editor__field">
              <span>{t('studioAdmin.common.client')}</span>
              <input value={form.clientName || ''} onChange={(event) => setForm({ ...form, clientName: event.target.value })} />
            </label>
            <label className="studio-task-editor__field">
              <span>{t('studioAdmin.detail.assignedEmployee')}</span>
              <select value={form.assignedTo || ''} onChange={(event) => setForm({ ...form, assignedTo: event.target.value })}>
                {employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}
              </select>
            </label>
            <label className="studio-task-editor__field">
              <span>{t('studioAdmin.common.status')}</span>
              <select value={form.status || 'assigned'} onChange={(event) => setForm({ ...form, status: event.target.value })}>
                {statuses.map((status) => <option key={status} value={status}>{formatStatusLabel(status, t)}</option>)}
              </select>
            </label>
            <label className="studio-task-editor__field">
              <span>{t('studioAdmin.common.progress')}</span>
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
              <span>{t('studioAdmin.common.priority')}</span>
              <select value={form.priority || 'medium'} onChange={(event) => setForm({ ...form, priority: event.target.value })}>
                {priorities.map((priority) => <option key={priority} value={priority}>{formatLabel(priority, t)}</option>)}
              </select>
            </label>
            <label className="studio-task-editor__field">
              <span>{t('studioAdmin.common.deadline')}</span>
              <input type="date" value={formatDateInputValue(form.deadline)} onChange={(event) => setForm({ ...form, deadline: event.target.value })} />
            </label>
          </div>
          <div className="studio-task-editor__stack">
            <label className="studio-task-editor__field">
              <span>{t('studioAdmin.common.description')}</span>
              <textarea value={form.description || ''} onChange={(event) => setForm({ ...form, description: event.target.value })} />
            </label>
            <label className="studio-task-editor__field">
              <span>{t('studioAdmin.common.notes')}</span>
              <textarea value={form.notes || ''} onChange={(event) => setForm({ ...form, notes: event.target.value })} />
            </label>
          </div>
        </div>
      ) : null}
      {isEditMode ? <button className="primary-button" type="button" onClick={saveTask}>{t('studioAdmin.detail.saveAndSend')}</button> : null}
      {isReassignMode ? (
        <form className="studio-mini-form" onSubmit={submitReassign}>
          <div className="studio-form__grid">
            <label>
              <span>{t('studioAdmin.detail.currentEmployee')}</span>
              <input readOnly value={task.assignedEmployee || t('studioAdmin.common.unassigned')} />
            </label>
            <label>
              <span>{t('studioAdmin.detail.newEmployee')}</span>
              <select value={form.assignedTo || ''} onChange={(event) => setForm({ ...form, assignedTo: event.target.value })}>
                {!reassignOptions.length ? <option value="">{t('studioAdmin.detail.noOtherEmployee')}</option> : null}
                {reassignOptions.map((employee) => <option key={employee.id} value={employee.id}>{employee.name} ({formatLabel(employee.role, t)})</option>)}
              </select>
            </label>
            <label>
              <span>{t('studioAdmin.detail.currentStatus')}</span>
              <input readOnly value={formatStatusLabel(task.status, t)} />
            </label>
            <label>
              <span>{t('studioAdmin.detail.newAssigneeRole')}</span>
              <input readOnly value={selectedEmployee ? `${formatLabel(selectedEmployee.department, t)} / ${formatLabel(selectedEmployee.role, t)}` : t('studioAdmin.detail.noReassignmentTarget')} />
            </label>
          </div>
          <label>
            <span>{t('studioAdmin.detail.reassignReason')}</span>
            <textarea required value={reassignReason} onChange={(event) => setReassignReason(event.target.value)} placeholder={t('studioAdmin.detail.reassignReasonPlaceholder')} />
          </label>
          <button className="primary-button" type="submit" disabled={!canSubmitReassign}>{t('studioAdmin.detail.confirmReassign')}</button>
        </form>
      ) : null}
      {isRequestUpdateMode ? (
        <form className="studio-mini-form" onSubmit={submitRequestUpdate}>
          <div className="studio-form__grid">
            <label>
              <span>{t('studioAdmin.common.employee')}</span>
              <input readOnly value={task.assignedEmployee || t('studioAdmin.common.unassigned')} />
            </label>
            <label>
              <span>{t('studioAdmin.detail.statusToSendBack')}</span>
              <input readOnly value={formatStatusLabel('changes_requested', t)} />
            </label>
          </div>
          <label>
            <span>{t('studioAdmin.detail.fixPrompt')}</span>
            <textarea required value={updateReason} onChange={(event) => setUpdateReason(event.target.value)} placeholder={t('studioAdmin.detail.fixPlaceholder')} />
          </label>
          <button className="primary-button" type="submit">{t('studioAdmin.detail.sendUpdateRequest')}</button>
        </form>
      ) : null}
      {message ? <span className={`studio-feedback studio-feedback--${messageTone === 'error' ? 'error' : 'success'}`}>{message}</span> : null}
      {!isReassignMode && !isRequestUpdateMode ? (
        <>
          <div className="studio-version-list">
            {task.versions.length ? task.versions.map((version) => (
              <article key={version.id} className="studio-version-card">
                <strong>{version.versionLabel}</strong>
                <StudioStatusBadge value={version.status} />
                <span>{version.isLatest ? t('studioAdmin.detail.latestVersion') : ''}</span>
                <span>{version.isFinal ? t('studioAdmin.detail.finalApprovedVersion') : ''}</span>
                <VersionFileList files={(task.mediaFiles || []).filter((file) => String(file.versionId) === String(version.id))} />
              </article>
            )) : <EmptyState title={t('studioAdmin.detail.noVersions')} message={t('studioAdmin.detail.noVersionsDescription')} />}
          </div>
          <form className="studio-mini-form" onSubmit={submitVersion}>
            <label>
              <span>{t('studioAdmin.detail.addVersionFiles')}</span>
              <input type="file" multiple onChange={(event) => setVersionFiles(event.target.files)} />
            </label>
            <label>
              <span>{t('studioAdmin.detail.versionNotes')}</span>
              <textarea value={versionNotes} onChange={(event) => setVersionNotes(event.target.value)} />
            </label>
            <button className="primary-button" type="submit">{t('studioAdmin.detail.createVersion')}</button>
          </form>
        </>
      ) : null}
    </section>
  );
}

function ReassignTasksPage({ tasks, employees, refresh }) {
  const { t } = useTranslation();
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
          <span>{t('studioAdmin.tasks.selectTask')}</span>
          <select value={taskId} onChange={(event) => setTaskId(event.target.value)}>
            {tasks.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
          </select>
        </label>
        <label>
          <span>{t('studioAdmin.reassign.currentEmployee')}</span>
          <input readOnly value={task?.assignedEmployee || ''} />
        </label>
        <label>
          <span>{t('studioAdmin.detail.newEmployee')}</span>
          <select required value={assignedTo} onChange={(event) => setAssignedTo(event.target.value)}>
            <option value="">{t('studioAdmin.assignment.selectEmployee')}</option>
            {employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}
          </select>
        </label>
      </div>
      <label>
        <span>{t('studioAdmin.reassign.reason')}</span>
        <textarea required value={reason} onChange={(event) => setReason(event.target.value)} />
      </label>
      <button className="primary-button" type="submit">{t('studioAdmin.detail.reassignTask')}</button>
    </form>
  );
}

export function OneDriveMediaLibraryPage({
  searchMedia = searchOneDriveMedia,
  imagesOnly = false,
  eyebrow,
  title,
  subtitle,
  // Studio's raw OneDrive browsing shares a public link straight from the
  // item's own driveId/id via the generic /api/onedrive/... route. Callers
  // whose items aren't raw Graph items (e.g. Account Manager Admin's
  // department-scoped media records) pass their own onShare(item) instead,
  // so the share request can be authorized and resolved to the right
  // drive/item id server-side.
  onShare,
  resolveFolderUrl,
} = {}) {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const locale = getLocale(i18n);
  const [searchParams, setSearchParams] = useSearchParams();
  const initialFilters = {
    category: searchParams.get('category') || '',
    phase: searchParams.get('phase') || '',
    mediaGroup: searchParams.get('mediaGroup') || '',
    mediaType: imagesOnly ? '' : searchParams.get('mediaType') || '',
    approvalStatus: searchParams.get('approvalStatus') || '',
    dateFrom: searchParams.get('dateFrom') || '',
    dateTo: searchParams.get('dateTo') || '',
    month: searchParams.get('month') || ''
  };
  const [query, setQuery] = useState(searchParams.get('q') || '');
  const [filters, setFilters] = useState(initialFilters);
  const [viewMode, setViewMode] = useState(() => (
    window.localStorage.getItem('paradigm.mediaView') === 'compact' ? 'compact' : 'gallery'
  ));
  const [currentFolder, setCurrentFolder] = useState(() => ({
    id: searchParams.get('folderId') || '',
    path: searchParams.get('folderPath') || '',
    webUrl: searchParams.get('folderWebUrl') || '',
    driveId: searchParams.get('folderDriveId') || ''
  }));
  const [items, setItems] = useState([]);
  const [nextCursor, setNextCursor] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [previewItem, setPreviewItem] = useState(null);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [resultTotal, setResultTotal] = useState(0);
  const [archivingId, setArchivingId] = useState('');
  const [archivedIds, setArchivedIds] = useState(() => new Set());
  const [archiveMessage, setArchiveMessage] = useState('');
  const [folderShareAction, setFolderShareAction] = useState('');
  const requestSequence = useRef(0);
  const autoSearchReady = useRef(false);
  const examples = ['Paradigm', 'Cairo ICT', 'podium', 'registration counter', '2026-07-20', 'Four Seasons', 'backdrop'];
  const categories = ['People', 'Podium', 'Stage Setups', 'Backdrop', 'Signage', 'Logos', 'Gates', 'Registration Counter', 'Ballroom Layouts', 'Chairs & Side Tables', 'Footer & Stage Mask', 'Other', 'Lighting System', 'Exhibition Booths', 'Mockups', 'Giveaways'];
  const folderTrail = parseFolderTrail(searchParams.get('folderTrail'), currentFolder);
  const insideFolder = Boolean(currentFolder.id || currentFolder.path);
  const currentOneDriveUrl = currentFolder.webUrl || folderTrail.at(-1)?.webUrl || '';
  const currentFolderDriveId = currentFolder.driveId || folderTrail.at(-1)?.driveId || '';
  const currentFolderId = currentFolder.id || folderTrail.at(-1)?.id || '';
  const canResolveCurrentFolderUrl = Boolean(currentOneDriveUrl || resolveFolderUrl || (currentFolderDriveId && currentFolderId));
  const visibleItems = imagesOnly
    ? items.filter((item) => item.type === 'folder' || item.type === 'image' || String(item.mimeType || '').toLowerCase().startsWith('image/'))
    : items;
  const previewableItems = visibleItems.filter((item) => item.type !== 'folder')
    .map((item) => ({ ...item, formattedSize: formatFileSize(item.size, locale) }));
  const previewIndex = previewableItems.findIndex((item) => item.id === previewItem?.id);

  function folderFullPath(item) {
    return [item.folderPath, item.name]
      .join('/')
      .split('/')
      .filter(Boolean)
      .join('/');
  }

  function parseFolderTrail(value, fallbackFolder = currentFolder) {
    if (!fallbackFolder.path && !fallbackFolder.id) return [];
    const segments = fallbackFolder.path.split('/').filter(Boolean);
    let parsed = [];
    try {
      const candidate = JSON.parse(value || '[]');
      if (Array.isArray(candidate) && candidate.every((item) => item?.name && item?.path)) parsed = candidate;
    } catch (_error) {
      // Ignore malformed URL state and fall back to a path-derived breadcrumb below.
    }
    // A trail built purely from clicks can be shorter than the real folder depth
    // (e.g. opening a nested search result skips the parent folders) — always
    // rebuild from the actual path so no segment (like "2026" or "Clients") is
    // silently dropped. Every segment is navigable: the current folder uses its
    // real OneDrive id, and earlier segments (even without a known id) can still
    // be opened by path via openFolderTrailItem.
    if (parsed.length === segments.length) return parsed;
    return segments.map((name, index) => {
      const isLast = index === segments.length - 1;
      const known = parsed[index];
      return {
        id: isLast ? fallbackFolder.id : known?.id || '',
        name: known?.name || name,
        path: segments.slice(0, index + 1).join('/'),
        webUrl: isLast ? fallbackFolder.webUrl || '' : known?.webUrl || '',
        driveId: isLast ? fallbackFolder.driveId || '' : known?.driveId || ''
      };
    });
  }

  function updateUrl({ folder = currentFolder, trail = folderTrail, q = query, nextFilters = filters } = {}) {
    const nextParams = new URLSearchParams();
    if (folder.id || folder.path) {
      if (folder.id) nextParams.set('folderId', folder.id);
      nextParams.set('folderPath', folder.path);
      if (folder.webUrl) nextParams.set('folderWebUrl', folder.webUrl);
      if (folder.driveId) nextParams.set('folderDriveId', folder.driveId);
      nextParams.set('folderTrail', JSON.stringify(trail));
    }
    if (q.trim()) nextParams.set('q', q.trim());
    Object.entries(nextFilters).forEach(([key, value]) => {
      if (value) nextParams.set(key, value);
    });
    setSearchParams(nextParams, { replace: true });
  }

  function runSearch({
    cursor = '',
    append = false,
    folderId = '',
    folderPath = '',
    q = query,
    nextFilters = filters,
    syncUrl = true
  } = {}) {
    const isMore = append && cursor;
    const sequence = ++requestSequence.current;
    if (isMore) setLoadingMore(true);
    else {
      setLoading(true);
      setSelectedIds(new Set());
    }
    setError('');
    if (!append && syncUrl) {
      updateUrl({
        folder: (folderId || folderPath) ? currentFolder : { id: '', path: '' },
        q,
        nextFilters,
      });
    }

    const searchRequest = searchMedia({
      q,
      folderId,
      folderPath,
      category: nextFilters.category,
      phase: nextFilters.phase,
      mediaGroup: nextFilters.mediaGroup,
      mediaType: nextFilters.mediaType,
      approvalStatus: nextFilters.approvalStatus,
      dateFrom: nextFilters.dateFrom,
      dateTo: nextFilters.dateTo,
      month: nextFilters.month,
      cursor,
      limit: 50
    });

    return searchRequest
      .then((response) => {
        if (sequence !== requestSequence.current) return;
        setItems((current) => (append ? [...current, ...(response.items || [])] : response.items || []));
        setNextCursor(response.nextCursor || '');
        setResultTotal((current) => (
          append
            ? current + Number(response.items?.length || 0)
            : Number(response.total ?? response.items?.length ?? 0)
        ));
      })
      .catch((requestError) => {
        if (sequence === requestSequence.current) setError(requestError.message);
      })
      .finally(() => {
        if (sequence !== requestSequence.current) return;
        setLoading(false);
        setLoadingMore(false);
      });
  }

  useEffect(() => {
    const folderId = searchParams.get('folderId') || '';
    const folderPath = searchParams.get('folderPath') || '';
    const folderWebUrl = searchParams.get('folderWebUrl') || '';
    const folderDriveId = searchParams.get('folderDriveId') || '';
    const initialQuery = searchParams.get('q') || '';
    if (folderId || folderPath) {
      setCurrentFolder({ id: folderId, path: folderPath, webUrl: folderWebUrl, driveId: folderDriveId });
      setQuery(initialQuery);
      runSearch({ folderId, folderPath, q: initialQuery, nextFilters: initialFilters, syncUrl: false });
      return;
    }
    runSearch({ q: initialQuery, nextFilters: initialFilters, syncUrl: false });
  }, []);

  useEffect(() => {
    if (!autoSearchReady.current) {
      autoSearchReady.current = true;
      return undefined;
    }

    const timer = window.setTimeout(() => {
      runSearch({ folderId: currentFolder.id, folderPath: currentFolder.path });
    }, 350);

    return () => window.clearTimeout(timer);
  }, [query, filters, currentFolder.id, currentFolder.path]);

  useEffect(() => {
    if (user?.role !== 'studio') return undefined;
    let cancelled = false;
    getPortalResource('studio/archive', { forceRefresh: true })
      .then((response) => {
        if (cancelled) return;
        setArchivedIds(new Set((response.data || []).map((item) => item.oneDriveItemId || item.currentVersion?.oneDriveItemId).filter(Boolean)));
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [user?.role]);


  function submit(event) {
    event.preventDefault();
    runSearch({ folderId: currentFolder.id, folderPath: currentFolder.path });
  }

  function resetSearch() {
    const emptyFilters = { category: '', phase: '', mediaGroup: '', mediaType: '', approvalStatus: '', dateFrom: '', dateTo: '', month: '' };
    setQuery('');
    setFilters(emptyFilters);
    setCurrentFolder({ id: '', path: '', webUrl: '', driveId: '' });
    setSelectedIds(new Set());
    setSearchParams({});
    runSearch({ q: '', nextFilters: emptyFilters, syncUrl: false });
  }

  function openFolder(item) {
    const emptyFilters = { category: '', phase: '', mediaGroup: '', mediaType: '', approvalStatus: '', dateFrom: '', dateTo: '', month: '' };
    setQuery('');
    setFilters(emptyFilters);
    const nextFolder = { id: item.id, path: folderFullPath(item), webUrl: item.webUrl || '', driveId: item.driveId || '' };
    const nextTrail = [...folderTrail, { id: item.id, name: item.name, path: nextFolder.path, webUrl: nextFolder.webUrl, driveId: nextFolder.driveId }];
    setCurrentFolder(nextFolder);
    updateUrl({ folder: nextFolder, trail: nextTrail, q: '', nextFilters: emptyFilters });
    runSearch({ folderId: item.id, q: '', nextFilters: emptyFilters, syncUrl: false });
  }

  function openFolderTrailItem(trailItem, index) {
    const emptyFilters = { category: '', phase: '', mediaGroup: '', mediaType: '', approvalStatus: '', dateFrom: '', dateTo: '', month: '' };
    setQuery('');
    setFilters(emptyFilters);
    const nextFolder = { id: trailItem.id, path: trailItem.path, webUrl: trailItem.webUrl || '', driveId: trailItem.driveId || '' };
    const nextTrail = folderTrail.slice(0, index + 1);
    setCurrentFolder(nextFolder);
    updateUrl({ folder: nextFolder, trail: nextTrail, q: '', nextFilters: emptyFilters });
    runSearch({ folderId: trailItem.id, folderPath: trailItem.path, q: '', nextFilters: emptyFilters, syncUrl: false });
  }

  function changeViewMode(nextMode) {
    setViewMode(nextMode);
    window.localStorage.setItem('paradigm.mediaView', nextMode);
  }

  function toggleSelected(item) {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(item.id)) next.delete(item.id);
      else next.add(item.id);
      return next;
    });
  }

  async function copyLink(item) {
    setArchiveMessage('');
    let shareUrl = '';
    try {
      // A public "anyone with the link" view link, unlike item.webUrl (requires
      // OneDrive sign-in/org access) or item.downloadUrl (a short-lived Graph
      // temporary link) — this one can be sent to anyone outside the org.
      ({ shareUrl } = onShare ? await onShare(item) : await createOneDriveShareLink(item.driveId, item.id));
    } catch (requestError) {
      setArchiveMessage(requestError.message || t('studioAdmin.media.shareLinkError'));
      return;
    }
    try {
      await copyTextToClipboard(shareUrl);
      setArchiveMessage(t('studioAdmin.media.shareLinkCopied'));
    } catch {
      // Clipboard access is blocked (browser/corporate policy) even though the
      // link itself was created fine — fall back to a manual copy so the link
      // isn't lost.
      window.prompt(t('studioAdmin.media.shareLinkManualCopy'), shareUrl);
    }
  }

  async function resolveCurrentFolderShareUrl() {
    const asOneDriveUrl = (value) => {
      try {
        const url = new URL(String(value || ''));
        const host = url.hostname.toLowerCase();
        const isMicrosoftHost = host === '1drv.ms'
          || host === 'onedrive.live.com'
          || host.endsWith('.sharepoint.com')
          || host.endsWith('.sharepoint-df.com');
        return url.protocol === 'https:' && isMicrosoftHost ? url.href : '';
      } catch {
        return '';
      }
    };

    // Prefer an explicit sharing link when the current portal can create one.
    // A drive item's normal webUrl opens the right folder, but can still be
    // restricted to signed-in organization members. The sharing endpoints
    // below create a persistent view link that also works when pasted into
    // another browser or sent through WhatsApp.
    const directUrl = asOneDriveUrl(currentOneDriveUrl);
    if (resolveFolderUrl) {
      try {
        const resolved = await resolveFolderUrl({
          id: currentFolderId,
          path: currentFolder.path || folderTrail.at(-1)?.path || '',
          driveId: currentFolderDriveId,
        });
        const resolvedUrl = typeof resolved === 'string'
          ? resolved
          : resolved?.webUrl || resolved?.oneDriveFolderUrl || '';
        const oneDriveUrl = asOneDriveUrl(resolvedUrl);
        if (oneDriveUrl) return oneDriveUrl;
      } catch (requestError) {
        if (!directUrl) throw requestError;
      }
    }
    if (currentFolderDriveId && currentFolderId) {
      try {
        const { shareUrl } = await createOneDriveShareLink(currentFolderDriveId, currentFolderId);
        const oneDriveUrl = asOneDriveUrl(shareUrl);
        if (oneDriveUrl) return oneDriveUrl;
      } catch (requestError) {
        if (!directUrl) throw requestError;
      }
    }
    return directUrl;
  }

  async function copyCurrentFolderUrl() {
    if (folderShareAction) return;
    setFolderShareAction('copying');
    setArchiveMessage('');
    let url = '';
    try {
      url = await resolveCurrentFolderShareUrl();
    } catch (requestError) {
      setArchiveMessage(requestError.message || t('studioAdmin.media.shareLinkError'));
      setFolderShareAction('');
      return;
    }
    if (!url) {
      setArchiveMessage(t('studioAdmin.media.shareLinkError'));
      setFolderShareAction('');
      return;
    }
    try {
      await copyTextToClipboard(url);
      setArchiveMessage(t('studioAdmin.media.shareLinkCopied'));
    } catch {
      window.prompt(t('studioAdmin.media.shareLinkManualCopy'), url);
    } finally {
      setFolderShareAction('');
    }
  }

  async function shareCurrentFolderOnWhatsApp() {
    if (folderShareAction) return;
    setFolderShareAction('sharing');
    setArchiveMessage('');
    const makeTarget = (url) => {
      const text = insideFolder && folderTrail.at(-1)?.name ? `${folderTrail.at(-1).name}: ${url}` : url;
      return `https://wa.me/?text=${encodeURIComponent(text)}`;
    };

    // Retain a blank tab from the click while the verified OneDrive link is
    // resolved, so popup blockers do not discard the eventual navigation.
    const pendingTab = window.open('about:blank', '_blank');
    if (pendingTab) pendingTab.opener = null;
    let url = '';
    try {
      url = await resolveCurrentFolderShareUrl();
    } catch (requestError) {
      pendingTab?.close();
      setArchiveMessage(requestError.message || t('studioAdmin.media.shareLinkError'));
      setFolderShareAction('');
      return;
    }
    if (!url) {
      pendingTab?.close();
      setArchiveMessage(t('studioAdmin.media.shareLinkError'));
      setFolderShareAction('');
      return;
    }
    const target = makeTarget(url);
    if (pendingTab) pendingTab.location.href = target;
    else window.open(target, '_blank', 'noopener,noreferrer');
    setFolderShareAction('');
  }

  async function saveToArchive(item) {
    setArchivingId(item.id);
    setArchiveMessage('');
    try {
      await postPortalResource('studio/archive', {
        driveId: item.driveId,
        itemId: item.id,
        name: item.name,
        mimeType: item.mimeType,
        size: item.size,
        folderPath: item.folderPath,
        webUrl: item.webUrl,
        event: item.event,
        category: item.category,
        location: item.location,
        reason: 'Saved for later from the Media Library'
      });
      setArchivedIds((current) => new Set([...current, item.id]));
      setArchiveMessage(`${item.name} was saved to Archive.`);
    } catch (requestError) {
      setArchiveMessage(requestError.message || 'Unable to save this item to Archive.');
    } finally {
      setArchivingId('');
    }
  }

  return (
    <section className="portal-page studio-onedrive-media">
      <div className="portal-page__intro portal-page__intro--glass">
        <p className="eyebrow">{eyebrow || t('studioAdmin.media.eyebrow')}</p>
        <h2>{title || t('studioAdmin.media.title')}</h2>
        <p>{subtitle || t('studioAdmin.media.subtitle')}</p>
      </div>

      <form className="portal-panel studio-media-search" onSubmit={submit}>
        <div className="studio-media-search__header">
          <div>
            <span>{t('studioAdmin.media.searchLabel')}</span>
            <strong>Search and browse OneDrive media</strong>
          </div>
          <div className="studio-media-search__header-actions">
            <span>{Object.values(filters).filter(Boolean).length ? `${Object.values(filters).filter(Boolean).length} active filters` : 'No active filters'}</span>
            <button className="secondary-button" type="button" onClick={resetSearch}>Clear all</button>
          </div>
        </div>
        <label className="studio-media-search__box">
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search podiums, stages, approved designs, events, locations..."
          />
          <button className="primary-button" type="submit" disabled={loading}>{t('studioAdmin.media.searchAction')}</button>
        </label>
        <div className="studio-media-examples">
          <span>Quick searches</span>
          {examples.map((example) => (
            <button key={example} type="button" className="studio-chip" onClick={() => { setQuery(example); runSearch({ q: example }); }}>{example}</button>
          ))}
        </div>
        {!imagesOnly ? <div className="studio-media-examples" role="tablist" aria-label="Media type">
          {[['', 'All'], ['design', 'Designs'], ['photo', 'Event Photos'], ['video', 'Videos']].map(([value, label]) => (
            <button key={label} type="button" className={`studio-chip ${filters.mediaType === value ? 'is-active' : ''}`} role="tab" aria-selected={filters.mediaType === value} onClick={() => { const nextFilters = { ...filters, mediaType: value }; setFilters(nextFilters); runSearch({ nextFilters }); }}>{label}</button>
          ))}
        </div> : null}
        <div className="studio-media-filters">
          {!imagesOnly ? <label><span>Phase</span><select value={filters.phase} onChange={(event) => setFilters({ ...filters, phase: event.target.value })}><option value="">All</option><option value="pre_event">Pre Event</option><option value="post_event">Post Event</option></select></label> : null}
          {!imagesOnly ? <label><span>Media type</span><select value={filters.mediaType} onChange={(event) => setFilters({ ...filters, mediaType: event.target.value })}><option value="">All</option><option value="design">Designs</option><option value="photo">Event Photos</option><option value="video">Videos</option></select></label> : null}
          {!imagesOnly ? <label><span>Approval</span><select value={filters.approvalStatus} onChange={(event) => setFilters({ ...filters, approvalStatus: event.target.value })}><option value="">All</option><option value="approved">Approved</option><option value="review">Review</option><option value="changes_requested">Changes Requested</option></select></label> : null}
          <label>
            <span>{t('studioAdmin.media.category')}</span>
            <select value={filters.category} onChange={(event) => setFilters({ ...filters, category: event.target.value })}>
              <option value="">{t('studioAdmin.filters.allCategories')}</option>
              {categories.map((category) => <option key={category} value={category}>{category}</option>)}
            </select>
          </label>
          <label>
            <span>From</span>
            <input type="date" value={filters.dateFrom} onChange={(event) => setFilters({ ...filters, dateFrom: event.target.value, month: '' })} />
          </label>
          <label>
            <span>To</span>
            <input type="date" value={filters.dateTo} onChange={(event) => setFilters({ ...filters, dateTo: event.target.value, month: '' })} />
          </label>
          <label>
            <span>Month</span>
            <input type="month" value={filters.month} onChange={(event) => setFilters({ ...filters, month: event.target.value, dateFrom: '', dateTo: '' })} />
          </label>
        </div>
      </form>

      {insideFolder ? (
        <nav className="studio-folder-url" aria-label="Current OneDrive folder">
          <div className="studio-folder-url__trail">
            <button type="button" className="studio-folder-url__crumb" onClick={resetSearch}>Media Library</button>
            {folderTrail.map((trailItem, index) => (
              <span key={trailItem.path || index} className="studio-folder-url__crumb-wrap">
                <b>/</b>
                <button type="button" className="studio-folder-url__crumb" onClick={() => openFolderTrailItem(trailItem, index)}>{trailItem.name}</button>
              </span>
            ))}
          </div>
          <div className="studio-folder-url__actions">
            <button
              type="button"
              className="studio-folder-url__copy"
              onClick={copyCurrentFolderUrl}
              disabled={Boolean(folderShareAction) || !canResolveCurrentFolderUrl}
              title={!canResolveCurrentFolderUrl ? 'OneDrive link unavailable for this folder' : undefined}
            >
              {folderShareAction === 'copying'
                ? 'Copying...'
                : 'Copy OneDrive URL'}
            </button>
            <button
              type="button"
              className="studio-folder-url__share"
              onClick={shareCurrentFolderOnWhatsApp}
              disabled={Boolean(folderShareAction) || !canResolveCurrentFolderUrl}
              title={!canResolveCurrentFolderUrl ? 'OneDrive link unavailable for this folder' : undefined}
            >
              {folderShareAction === 'sharing' ? 'Opening WhatsApp...' : 'Share via WhatsApp'}
            </button>
          </div>
        </nav>
      ) : null}

      {error ? <section className="portal-panel"><EmptyState title={t('studioAdmin.media.loadError')} message={error} /></section> : null}
      {archiveMessage ? <div className="studio-media-archive-message" role="status">{archiveMessage}</div> : null}
      {loading ? <LoadingState label={t('studioAdmin.media.loading')} /> : null}
      {!loading && !error && !visibleItems.length ? <section className="portal-panel"><EmptyState title={t('studioAdmin.media.empty')} message={t('studioAdmin.media.emptyDescription')} /></section> : null}

      {!loading && visibleItems.length ? (
        <>
          <div className="studio-media-results-toolbar">
            <div className="studio-media-results-meta" aria-live="polite">
              <strong>{insideFolder ? (query || Object.values(filters).some(Boolean) ? 'Search results in this folder' : 'Folder contents') : query || Object.values(filters).some(Boolean) ? 'Search results' : 'Recent media'}</strong>
              <span>{t('studioAdmin.media.resultsCount', { count: imagesOnly ? visibleItems.length : resultTotal || items.length })}{nextCursor ? '+' : ''}</span>
              {selectedIds.size ? <span>{t('studioAdmin.media.selectedCount', { count: selectedIds.size })}</span> : null}
            </div>
            <div className="studio-media-view-toggle" role="group" aria-label="Gallery layout">
              <button type="button" className={viewMode === 'gallery' ? 'is-active' : ''} aria-pressed={viewMode === 'gallery'} onClick={() => changeViewMode('gallery')}>Gallery</button>
              <button type="button" className={viewMode === 'compact' ? 'is-active' : ''} aria-pressed={viewMode === 'compact'} onClick={() => changeViewMode('compact')}>Compact</button>
            </div>
          </div>
          <div className={`studio-onedrive-grid studio-onedrive-grid--${viewMode}`}>
            {visibleItems.map((item) => (
              <article key={item.id} className={`studio-onedrive-card ${selectedIds.has(item.id) ? 'is-selected' : ''}`}>
                <label className="studio-onedrive-card__select">
                  <input type="checkbox" checked={selectedIds.has(item.id)} onChange={() => toggleSelected(item)} />
                  <span className="sr-only">{selectedIds.has(item.id) ? t('studioAdmin.media.unselect') : t('studioAdmin.media.select')} {item.name}</span>
                </label>
                <button className="studio-onedrive-card__preview" type="button" onClick={() => (item.type === 'folder' ? openFolder(item) : setPreviewItem(item))}>
                  {item.type === 'folder'
                    ? (
                      <Folder
                        className="studio-onedrive-card__folder-art"
                        color="#00c7a7"
                        size={0.82}
                        items={[
                          <span key="event">{item.event || item.name}</span>,
                          <span key="category">{item.category || t('studioAdmin.media.folder')}</span>,
                          <span key="date">{item.date || ''}</span>,
                        ]}
                      />
                    )
                    : item.thumbnailUrl || item.previewUrl || item.downloadUrl ? <img src={item.thumbnailUrl || item.previewUrl || item.downloadUrl} alt="" loading="lazy" /> : <span>{t('studioAdmin.media.noPreview')}</span>}
                  <span className="studio-onedrive-status">{t('studioAdmin.media.oneDriveAvailable')}</span>
                </button>
                <div className="studio-onedrive-card__body">
                  <div className="studio-onedrive-card__heading">
                    <strong title={item.name}>{item.name}</strong>
                    <span>{item.type === 'folder' ? t('studioAdmin.media.folder') : item.category || t('studioAdmin.media.image')}</span>
                  </div>
                  <div className="studio-onedrive-meta">
                    <p><span>{item.event || '-'}</span> <i>·</i> <span>{formatDate(item.date || item.modifiedAt, t, locale, 'noDate')}</span></p>
                    <p className="studio-onedrive-meta__muted"><span>{item.category || '-'}</span> <i>·</i> <span>{item.location || '-'}</span></p>
                    <p className="studio-onedrive-meta__muted">{item.type === 'folder' ? '-' : formatFileSize(item.size, locale)}</p>
                  </div>
                </div>
                <div className="studio-onedrive-actions">
                  {item.type === 'folder'
                    ? <button type="button" className="text-button" onClick={() => openFolder(item)}>{t('studioAdmin.media.open')}</button>
                    : <button type="button" className="text-button" onClick={() => setPreviewItem(item)}>{t('studioAdmin.media.preview')}</button>}
                  {item.webUrl ? <a className="text-button" href={item.webUrl} target="_blank" rel="noreferrer">{t('studioAdmin.media.open')}</a> : null}
                  {item.downloadUrl ? <a className="text-button" href={item.downloadUrl} download={item.name}>{t('studioAdmin.media.downloadFile')}</a> : null}
                  {user?.role === 'studio' && item.type !== 'folder' ? <button type="button" className="text-button" disabled={archivingId === item.id || archivedIds.has(item.id)} onClick={() => saveToArchive(item)}>{archivedIds.has(item.id) ? '♥ Archived' : archivingId === item.id ? 'Saving…' : '♡ Save to Archive'}</button> : null}
                  {onShare || (item.driveId && item.id) ? <button type="button" className="text-button" onClick={() => copyLink(item)}>{t('studioAdmin.media.copyLink')}</button> : null}
                </div>
              </article>
            ))}
          </div>
          {nextCursor ? <button className="secondary-button studio-media-load-more" type="button" disabled={loadingMore} onClick={() => runSearch({ cursor: nextCursor, append: true, folderId: currentFolder.id, folderPath: currentFolder.path })}>{loadingMore ? t('studioAdmin.media.loading') : t('studioAdmin.media.loadMore')}</button> : null}
        </>
      ) : null}

      {previewItem ? (
        <StudioMediaLightbox
          items={previewableItems}
          index={previewIndex}
          total={previewableItems.length}
          hasMore={false}
          loadingMore={false}
          onLoadMore={() => {}}
          onNavigate={(nextIndex) => setPreviewItem(previewableItems[nextIndex] || null)}
          onClose={() => setPreviewItem(null)}
          onShare={onShare}
          t={t}
        />
      ) : null}
    </section>
  );
}

const studioBoardColumns = [
  { key: 'open', labelKey: 'open' },
  { key: 'in_progress', labelKey: 'in_progress' },
  { key: 'review', labelKey: 'review' },
  { key: 'changes_requested', labelKey: 'changes_requested' },
  { key: 'done', labelKey: 'done' }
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
  const { t } = useTranslation();
  return <span className={`studio-chip studio-chip--priority-${String(value || '').replaceAll('_', '-')}`}>{formatLabel(value, t)}</span>;
}

function StudioProgressRing({ value = 0 }) {
  const { t, i18n } = useTranslation();
  const locale = getLocale(i18n);
  const safeValue = Math.max(0, Math.min(100, Number(value) || 0));
  const radius = 24;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - ((safeValue / 100) * circumference);

  return (
    <div className="studio-progress-ring" aria-label={t('studioAdmin.progress.progressAria', { value: formatPercent(safeValue, locale) })}>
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
      <strong>{formatPercent(safeValue, locale)}</strong>
    </div>
  );
}

function StudioDashboardEmptyState() {
  const { t } = useTranslation();
  return (
    <section className="portal-panel studio-dashboard-empty">
      <p className="eyebrow">{t('studioAdmin.progress.gettingStarted')}</p>
      <h3>{t('studioAdmin.progress.emptyTitle')}</h3>
      <p className="studio-muted">{t('studioAdmin.progress.emptyDescription')}</p>
    </section>
  );
}

function StudioProgressPage({ employees }) {
  const { t, i18n } = useTranslation();
  const locale = getLocale(i18n);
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
        [t('studioAdmin.progress.totalTasks'), formatNumber(safeOverview.total ?? tasks.length, locale)],
        [t('studioAdmin.progress.activeEmployees'), formatNumber(safeOverview.activeEmployees ?? employeeStats.filter((employee) => employee.totalTasks > 0).length, locale)],
        [t('studioAdmin.enums.overdue'), formatNumber(safeOverview.overdue ?? deadlineBreakdown.overdueOpen ?? 0, locale)],
        [t('studioAdmin.progress.completionRate'), formatPercent(safeOverview.completionRate ?? 0, locale)]
      ],
      optionalKpis: (safeOverview.completed ?? 0) >= 3 ? [
        [t('studioAdmin.progress.avgHoursTask'), formatDuration(report.avgHoursPerTask ?? 0, t, locale)],
        [t('studioAdmin.progress.avgHoursDoneTask'), formatDuration(report.avgHoursPerCompletedTask ?? 0, t, locale)]
      ] : []
    };
  }, [locale, overview, t]);

  if (error) return <EmptyState title={t('studioAdmin.progress.loadError')} message={error} />;
  if (!overview) return <LoadingState label={t('studioAdmin.progress.loading')} />;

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
          <p className="eyebrow">{t('studioAdmin.progress.eyebrow')}</p>
          <h3>{t('studioAdmin.progress.title')}</h3>
          <p className="studio-muted">{t('studioAdmin.progress.description')}</p>
        </div>
        <div className="studio-progress-hero__stats">
          <article className="portal-card">
            <span>{t('studioAdmin.progress.mostActive')}</span>
            <strong>{dashboard.report.busiestEmployee?.name || dashboard.report.topPerformer?.name || t('studioAdmin.common.noActivityYet')}</strong>
            <p>{dashboard.report.busiestEmployee ? t('studioAdmin.progress.activeDetail', { count: formatNumber(dashboard.report.busiestEmployee.openTasks ?? 0, locale), duration: formatDuration(dashboard.report.busiestEmployee.trackedSeconds ?? 0, t, locale) }) : t('studioAdmin.progress.activityPlaceholder')}</p>
          </article>
          <article className="portal-card">
            <span>{t('studioAdmin.progress.doneOnTime')}</span>
            <strong>{formatNumber(dashboard.deadlineBreakdown.finishedBeforeDeadline ?? 0, locale)}</strong>
            <p>{t('studioAdmin.progress.finishedLateDetail', { count: formatNumber(dashboard.deadlineBreakdown.finishedAfterDeadline ?? 0, locale) })}</p>
          </article>
          <article className="portal-card">
            <span>{t('studioAdmin.progress.needsAttention')}</span>
            <strong>{dashboard.report.needsAttention?.name || t('studioAdmin.progress.noBlockers')}</strong>
            <p>{dashboard.report.needsAttention ? t('studioAdmin.progress.attentionDetail', { fixes: formatNumber(dashboard.report.needsAttention.changesRequestedTasks ?? 0, locale), overdue: formatNumber(dashboard.report.needsAttention.overdueTasks ?? 0, locale) }) : t('studioAdmin.progress.noBlockedEmployee')}</p>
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
              <p className="eyebrow">{t('studioAdmin.progress.team')}</p>
              <h3>{t('studioAdmin.progress.teamWorkload')}</h3>
            </div>
          </div>
          {dashboard.employeeStats.length > 8 ? (
            <div className="portal-table-wrap">
              <table className="portal-table studio-table">
                <thead>
                  <tr>
                    <th>{t('studioAdmin.common.employee')}</th>
                    <th>{t('studioAdmin.common.role')}</th>
                    <th>{t('studioAdmin.enums.open')}</th>
                    <th>{t('studioAdmin.common.tracked')}</th>
                    <th>{t('studioAdmin.common.progress')}</th>
                  </tr>
                </thead>
                <tbody>
                  {dashboard.employeeStats.map((employee) => (
                    <tr key={employee.id}>
                      <td>{employee.name}</td>
                      <td>{formatLabel(employee.role, t)}</td>
                      <td>{formatNumber(employee.openTasks, locale)}</td>
                      <td>{formatDuration(employee.trackedSeconds, t, locale)}</td>
                      <td>{formatPercent(employee.averageProgress, locale)}</td>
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
                        <span>{formatLabel(employee.role, t)}</span>
                      </div>
                    </div>
                    <StudioProgressRing value={employee.averageProgress} />
                  </div>
                  <div className="studio-team-card__meta">
                    <div>
                      <span>{t('studioAdmin.progress.openTasks')}</span>
                      <strong>{formatNumber(employee.openTasks, locale)}</strong>
                    </div>
                    <div>
                      <span>{t('studioAdmin.common.tracked')}</span>
                      <strong>{formatDuration(employee.trackedSeconds, t, locale)}</strong>
                    </div>
                    <div>
                      <span>{t('studioAdmin.progress.reviewFixes')}</span>
                      <strong>{formatNumber(employee.readyForReviewTasks + employee.changesRequestedTasks, locale)}</strong>
                    </div>
                    <div>
                      <span>{t('studioAdmin.progress.doneOnTime')}</span>
                      <strong>{formatNumber(employee.doneBeforeDeadline ?? 0, locale)}</strong>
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
              <p className="eyebrow">{t('studioAdmin.progress.deadlineTracking')}</p>
              <h3>{t('studioAdmin.progress.deadlineTitle')}</h3>
            </div>
          </div>
          <div className="portal-card-grid studio-progress-cards">
            <article className="portal-card">
              <span>{t('studioAdmin.deadlineStates.finished_before_deadline')}</span>
              <strong>{formatNumber(dashboard.deadlineBreakdown.finishedBeforeDeadline ?? 0, locale)}</strong>
            </article>
            <article className="portal-card">
              <span>{t('studioAdmin.deadlineStates.finished_after_deadline')}</span>
              <strong>{formatNumber(dashboard.deadlineBreakdown.finishedAfterDeadline ?? 0, locale)}</strong>
            </article>
            <article className="portal-card">
              <span>{t('studioAdmin.progress.tasksWithoutDeadline')}</span>
              <strong>{formatNumber(dashboard.deadlineBreakdown.withoutDeadline ?? 0, locale)}</strong>
            </article>
            <article className="portal-card">
              <span>{t('studioAdmin.progress.overdueNow')}</span>
              <strong>{formatNumber(dashboard.deadlineBreakdown.overdueOpen ?? 0, locale)}</strong>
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
            <p className="eyebrow">{t('studioAdmin.progress.operationsBoard')}</p>
            <h3>{t('studioAdmin.progress.workflow')}</h3>
            <span className="studio-muted">{t('studioAdmin.progress.boardDescription')}</span>
          </div>
          <div className="studio-view-toggle" role="tablist" aria-label={t('studioAdmin.progress.boardViewAria')}>
            <button type="button" className={operationsView === 'board' ? 'primary-button' : ''} onClick={() => setOperationsView('board')}>{t('studioAdmin.progress.board')}</button>
            <button type="button" className={operationsView === 'table' ? 'primary-button' : ''} onClick={() => setOperationsView('table')}>{t('studioAdmin.progress.table')}</button>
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
                    <span>{t(`studioAdmin.enums.${column.labelKey}`)}</span>
                    <strong>{formatNumber(dashboard.board[column.key].length, locale)}</strong>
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
                        <span>{task.assignedEmployee || t('studioAdmin.common.unassigned')}</span>
                        <span>{formatDuration(task.trackedSeconds, t, locale)}</span>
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
                  <th>{t('studioAdmin.common.task')}</th>
                  <th>{t('studioAdmin.common.employee')}</th>
                  <th>{t('studioAdmin.common.status')}</th>
                  <th>{t('studioAdmin.common.priority')}</th>
                  <th>{t('studioAdmin.common.tracked')}</th>
                  <th>{t('studioAdmin.common.deadline')}</th>
                  <th>{t('studioAdmin.common.progress')}</th>
                </tr>
              </thead>
              <tbody>
                {dashboard.tasks.map((task) => (
                  <tr key={task.id}>
                    <td><strong>{task.title}</strong></td>
                    <td>{task.assignedEmployee || t('studioAdmin.common.unassigned')}</td>
                    <td><StudioStatusBadge value={task.status} /></td>
                    <td><StudioPriorityBadge value={task.priority || 'medium'} /></td>
                    <td>{formatDuration(task.trackedSeconds, t, locale)}</td>
                    <td>{formatDate(task.deadline, t, locale)}</td>
                    <td>{formatPercent(task.progressPercentage, locale)}</td>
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
              <p className="eyebrow">{t('studioAdmin.progress.taskHours')}</p>
              <h3>{t('studioAdmin.progress.mostWorkedTasks')}</h3>
            </div>
          </div>
          <div className="portal-table-wrap">
            <table className="portal-table studio-table">
              <thead>
                <tr>
                  <th>{t('studioAdmin.common.task')}</th>
                  <th>{t('studioAdmin.common.employee')}</th>
                  <th>{t('studioAdmin.common.status')}</th>
                  <th>{t('studioAdmin.common.tracked')}</th>
                  <th>{t('studioAdmin.progress.workload')}</th>
                  <th>{t('studioAdmin.common.progress')}</th>
                  <th>{t('studioAdmin.common.priority')}</th>
                </tr>
              </thead>
              <tbody>
                {dashboard.taskHoursReport.length ? dashboard.taskHoursReport.map((task) => (
                  <tr key={task.id}>
                    <td><strong>{task.title}</strong></td>
                    <td>{task.assignedEmployee}</td>
                    <td><StudioStatusBadge value={task.status} /></td>
                    <td>{formatDuration(task.trackedSeconds, t, locale)}</td>
                    <td>{formatLabel(task.trackedSeconds > 3600 ? 'heavy' : task.trackedSeconds > 900 ? 'medium' : 'light', t)}</td>
                    <td>{formatPercent(task.progressPercentage, locale)}</td>
                    <td><StudioPriorityBadge value={dashboard.taskById[String(task.id)]?.priority || 'medium'} /></td>
                  </tr>
                )) : (
                  <tr>
                    <td colSpan="7">{t('studioAdmin.progress.noTaskTime')}</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </article>

        <article className="portal-panel">
          <div className="studio-drawer__header">
            <div>
              <p className="eyebrow">{t('studioAdmin.progress.finishedWork')}</p>
              <h3>{t('studioAdmin.progress.recentCompletions')}</h3>
            </div>
          </div>
          <div className="portal-table-wrap">
            <table className="portal-table studio-table">
              <thead>
                <tr>
                  <th>{t('studioAdmin.common.task')}</th>
                  <th>{t('studioAdmin.common.employee')}</th>
                  <th>{t('studioAdmin.progress.finished')}</th>
                  <th>{t('studioAdmin.common.tracked')}</th>
                  <th>{t('studioAdmin.progress.deadlineState')}</th>
                </tr>
              </thead>
              <tbody>
                {dashboard.recentFinishedTasks.length ? dashboard.recentFinishedTasks.map((task) => (
                  <tr key={task.id}>
                    <td><strong>{task.title}</strong></td>
                    <td>{task.assignedEmployee}</td>
                    <td>{formatDateTime(task.completedAt, t, locale)}</td>
                    <td>{formatDuration(task.trackedSeconds, t, locale)}</td>
                    <td><DeadlineStateBadge value={task.deadlineState} /></td>
                  </tr>
                )) : (
                  <tr>
                    <td colSpan="5">{t('studioAdmin.progress.noFinishedTasks')}</td>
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
              <p className="eyebrow">{t('studioAdmin.progress.attentionQueue')}</p>
              <h3>{t('studioAdmin.progress.attentionTitle')}</h3>
            </div>
          </div>
          <div className="portal-table-wrap">
            <table className="portal-table studio-table">
              <thead>
                <tr>
                  <th>{t('studioAdmin.common.task')}</th>
                  <th>{t('studioAdmin.common.employee')}</th>
                  <th>{t('studioAdmin.common.status')}</th>
                  <th>{t('studioAdmin.progress.reason')}</th>
                  <th>{t('studioAdmin.common.tracked')}</th>
                  <th>{t('studioAdmin.progress.updated')}</th>
                </tr>
              </thead>
              <tbody>
                {dashboard.attentionTasks.map((task) => (
                  <tr key={task.id}>
                    <td><strong>{task.title}</strong></td>
                    <td>{task.assignedEmployee}</td>
                    <td><StudioStatusBadge value={task.status} /></td>
                    <td>{task.reason}</td>
                    <td>{formatDuration(task.trackedSeconds, t, locale)}</td>
                    <td>{formatDateTime(task.latestUpdate, t, locale)}</td>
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
  const { t } = useTranslation();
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

  if (error) return <EmptyState title={t('studioAdmin.review.loadError')} message={error} />;
  if (!items) return <LoadingState label={t('studioAdmin.review.loading')} />;
  if (!items.length) return <EmptyState title={t('studioAdmin.review.empty')} message={t('studioAdmin.review.emptyDescription')} />;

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
            {version.files.map((file) => {
              const openUrl = file.previewUrl || file.fileUrl;
              return (
                <a key={file.id} className="studio-version-card" href={file.downloadUrl || openUrl} target="_blank" rel="noreferrer">
                  {isImageFile(file) ? <img className="studio-version-card__preview-image" src={file.previewUrl || openUrl} alt={file.fileName} loading="lazy" /> : null}
                  <strong>{file.fileName}</strong>
                  <span>{file.fileType}</span>
                </a>
              );
            })}
          </div>
          <label>
            <span>{t('studioAdmin.review.comment')}</span>
            <textarea value={comments[version.id] || ''} onChange={(event) => setComments({ ...comments, [version.id]: event.target.value })} />
          </label>
          <div className="studio-actions">
            <button type="button" onClick={() => act(version.taskId, version.id, 'approve')}>{t('studioAdmin.review.approve')}</button>
            <button type="button" onClick={() => act(version.taskId, version.id, 'reject')}>{t('studioAdmin.review.reject')}</button>
            <button type="button" onClick={() => act(version.taskId, version.id, 'changes')}>{t('studioAdmin.review.requestChanges')}</button>
            <button className="primary-button" type="button" onClick={() => act(version.taskId, version.id, 'final')}>{t('studioAdmin.review.markFinal')}</button>
          </div>
        </article>
      ))}
    </div>
  );
}

function ActivityLogsPage({ tasks, employees }) {
  const { t, i18n } = useTranslation();
  const locale = getLocale(i18n);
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

  if (error) return <EmptyState title={t('studioAdmin.logs.loadError')} message={error} />;
  if (!logs) return <LoadingState label={t('studioAdmin.logs.loading')} />;

  return (
    <div className="studio-workspace">
      <div className="studio-toolbar">
        <label>
          <span>{t('studioAdmin.common.task')}</span>
          <select value={filters.taskId} onChange={(event) => setFilters({ ...filters, taskId: event.target.value })}>
            <option value="">{t('studioAdmin.logs.allTasks')}</option>
            {tasks.map((task) => <option key={task.id} value={task.id}>{task.title}</option>)}
          </select>
        </label>
        <label>
          <span>{t('studioAdmin.common.user')}</span>
          <select value={filters.userId} onChange={(event) => setFilters({ ...filters, userId: event.target.value })}>
            <option value="">{t('studioAdmin.logs.allUsers')}</option>
            {employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}
          </select>
        </label>
        <label>
          <span>{t('studioAdmin.logs.action')}</span>
          <select value={filters.action} onChange={(event) => setFilters({ ...filters, action: event.target.value })}>
            <option value="">{t('studioAdmin.logs.allActions')}</option>
            {actions.map((action) => <option key={action} value={action}>{formatLabel(action, t)}</option>)}
          </select>
        </label>
        <label>
          <span>{t('studioAdmin.logs.date')}</span>
          <input type="date" value={filters.date} onChange={(event) => setFilters({ ...filters, date: event.target.value })} />
        </label>
      </div>
      <div className="portal-table-wrap">
        <table className="portal-table">
          <thead>
            <tr>
              <th>{t('studioAdmin.logs.action')}</th>
              <th>{t('studioAdmin.common.description')}</th>
              <th>{t('studioAdmin.common.task')}</th>
              <th>{t('studioAdmin.common.user')}</th>
              <th>{t('studioAdmin.logs.dateTime')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((log) => (
              <tr key={log.id}>
                <td>{formatLabel(log.action, t)}</td>
                <td>{log.description}</td>
                <td>{log.taskTitle}</td>
                <td>{log.userName}</td>
                <td>{formatDateTime(log.createdAt, t, locale)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function OneDriveStatusPage() {
  const { t, i18n } = useTranslation();
  const locale = getLocale(i18n);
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
      const message = result.message || t('studioAdmin.storage.reconciliationResult', {
        checked: formatNumber(result.checked, locale),
        missing: formatNumber(result.missing, locale),
        errors: formatNumber(result.errors, locale)
      });
      setAction({ busy: false, message });
      await load();
    } catch (requestError) {
      setAction({ busy: false, message: requestError.message });
    }
  }

  if (error) return <EmptyState title={t('studioAdmin.storage.loadError')} message={error} />;
  if (!status) return <LoadingState label={t('studioAdmin.storage.loading')} />;
  const config = status.applicationConfig;
  const totals = status.totals;
  const connectionAvailable = config.valid || status.delegatedConnection.connected;

  return (
    <div className="studio-workspace">
      <section className="portal-panel">
        <div className="studio-drawer__header">
          <div>
            <p className="eyebrow">{t('studioAdmin.storage.eyebrow')}</p>
            <h3>{config.valid ? t('studioAdmin.storage.configured') : t('studioAdmin.storage.needsConfiguration')}</h3>
            <span className="studio-muted">{t('studioAdmin.storage.rootMode', { root: config.rootFolderName || t('studioAdmin.common.unavailable'), mode: config.authMode || t('studioAdmin.common.unavailable') })}</span>
          </div>
          <StudioStatusBadge value={config.valid ? 'completed' : 'changes_requested'} />
        </div>
        {!config.valid ? <p className="form-error">{config.error}</p> : null}
        <div className="studio-actions">
          <button className="primary-button" type="button" disabled={action.busy || !connectionAvailable} onClick={() => run('studio-admin/storage/test', t('studioAdmin.storage.testing'))}>{t('studioAdmin.storage.testConnection')}</button>
          <button type="button" disabled={action.busy || !status.delegatedConnection.connected} onClick={() => run('studio-admin/storage/bootstrap-connected', t('studioAdmin.storage.creatingFolders'))}>{t('studioAdmin.storage.createVerifyFolders')}</button>
          <button type="button" disabled={action.busy || !config.valid} onClick={() => run('studio-admin/storage/reconcile', t('studioAdmin.storage.reconciling'))}>{t('studioAdmin.storage.reconcile')}</button>
        </div>
        {action.message ? <p className="studio-muted" role="status">{action.message}</p> : null}
      </section>

      <div className="portal-card-grid studio-progress-cards">
        <article className="portal-card"><span>{t('studioAdmin.storage.storedFiles')}</span><strong>{formatNumber(totals.storedFiles, locale)}</strong></article>
        <article className="portal-card"><span>{t('studioAdmin.storage.failedFiles')}</span><strong>{formatNumber(totals.failedFiles, locale)}</strong></article>
        <article className="portal-card"><span>{t('studioAdmin.storage.activeSessions')}</span><strong>{formatNumber(totals.activeUploadSessions, locale)}</strong></article>
        <article className="portal-card"><span>{t('studioAdmin.storage.expiredSessions')}</span><strong>{formatNumber(totals.expiredUploadSessions, locale)}</strong></article>
        <article className="portal-card"><span>{t('studioAdmin.storage.trackedFolders')}</span><strong>{formatNumber(totals.trackedFolders, locale)}</strong></article>
        <article className="portal-card"><span>{t('studioAdmin.storage.trackedItems')}</span><strong>{formatNumber(totals.trackedItems, locale)}</strong></article>
      </div>

      <section className="portal-panel">
        <div className="portal-table-wrap">
          <table className="portal-table">
            <tbody>
              <tr><th>{t('studioAdmin.storage.credentialEncryption')}</th><td>{status.secretStorage.encryptionConfigured ? (status.secretStorage.needsMigration ? t('studioAdmin.storage.keyNeedsMigration') : t('studioAdmin.storage.configuredShort')) : t('studioAdmin.storage.keyMissing')}</td></tr>
              <tr><th>{t('studioAdmin.storage.delegatedConnection')}</th><td>{status.delegatedConnection.connected ? (status.delegatedConnection.account?.displayName ? t('studioAdmin.storage.connectedAs', { name: status.delegatedConnection.account.displayName }) : t('studioAdmin.enums.connected')) : t('studioAdmin.storage.notConnectedOptional')}</td></tr>
              <tr><th>{t('studioAdmin.storage.latestSync')}</th><td>{formatDateTime(status.latestSync?.last_sync_completed_at, t, locale)}</td></tr>
              <tr><th>{t('studioAdmin.storage.latestAudit')}</th><td>{formatDateTime(status.latestAudit?.created_at, t, locale)}</td></tr>
              <tr><th>{t('studioAdmin.storage.dryRunUploads')}</th><td>{config.dryRun ? t('studioAdmin.enums.enabled') : t('studioAdmin.enums.disabled')}</td></tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function StudioAnnouncementsPage() {
  const { t, i18n } = useTranslation();
  const locale = getLocale(i18n);
  const [announcements, setAnnouncements] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [historyQuery, setHistoryQuery] = useState('');
  const [historyStatus, setHistoryStatus] = useState('');
  const [form, setForm] = useState({
    title: '',
    content: '',
    priority: 'normal',
    audienceType: 'all_employees',
    department: 'studio',
    publishNow: true
  });

  const load = () => {
    setLoading(true);
    return getPortalResource('studio-admin/announcements', { forceRefresh: true })
      .then((response) => { setAnnouncements(response.data || []); setError(''); })
      .catch((requestError) => setError(requestError.message))
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, []);

  function setField(key, value) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function submit(event) {
    event.preventDefault();
    setSubmitting(true);
    setMessage('');
    try {
      const response = await postPortalResource('studio-admin/announcements', {
        title: form.title,
        content: form.content,
        priority: form.priority,
        audienceType: form.audienceType,
        department: form.audienceType === 'department' ? form.department : '',
        status: form.publishNow ? 'published' : 'draft'
      });
      setMessage(form.publishNow ? `Announcement sent to ${response.data?.recipientCount || 0} employee(s).` : 'Announcement saved as draft.');
      setForm((current) => ({ ...current, title: '', content: '' }));
      await load();
    } catch (requestError) {
      setMessage(requestError.message);
    } finally {
      setSubmitting(false);
    }
  }

  async function runAction(endpoint, successMessage) {
    setSubmitting(true);
    setMessage('');
    try {
      const response = await postPortalResource(endpoint, {});
      setMessage(typeof successMessage === 'function' ? successMessage(response.data) : successMessage);
      await load();
    } catch (requestError) {
      setMessage(requestError.message);
    } finally {
      setSubmitting(false);
    }
  }

  const filteredAnnouncements = useMemo(() => {
    const normalizedQuery = historyQuery.trim().toLowerCase();
    return announcements.filter((announcement) => (
      (!historyStatus || announcement.status === historyStatus)
      && (!normalizedQuery || [announcement.title, announcement.content, announcement.audienceType, announcement.priority]
        .some((value) => String(value || '').toLowerCase().includes(normalizedQuery)))
    ));
  }, [announcements, historyQuery, historyStatus]);

  if (loading) return <LoadingState label={t('studioAdmin.announcements.loading')} />;
  if (error) return <EmptyState title={t('studioAdmin.announcements.loadError')} message={error} />;

  return (
    <div className="studio-workspace">
      <form className="portal-panel studio-form" onSubmit={submit}>
        <div className="section-intro">
          <p className="eyebrow">{t('studioAdmin.announcements.broadcast')}</p>
          <h3>{t('studioAdmin.announcements.send')}</h3>
          <p>{t('studioAdmin.announcements.description')}</p>
        </div>
        <div className="studio-form__grid">
          <label><span>{t('studioAdmin.announcements.title')}</span><input required value={form.title} onChange={(event) => setField('title', event.target.value)} /></label>
          <label><span>{t('studioAdmin.announcements.priority')}</span><select value={form.priority} onChange={(event) => setField('priority', event.target.value)}>{['normal', 'important', 'urgent'].map((value) => <option value={value} key={value}>{formatLabel(value, t)}</option>)}</select></label>
          <label><span>{t('studioAdmin.announcements.audience')}</span><select value={form.audienceType} onChange={(event) => setField('audienceType', event.target.value)}><option value="all_employees">{t('studioAdmin.announcements.allEmployees')}</option><option value="department">{t('studioAdmin.announcements.oneDepartment')}</option></select></label>
          {form.audienceType === 'department' ? <label><span>{t('studioAdmin.announcements.department')}</span><select value={form.department} onChange={(event) => setField('department', event.target.value)}>{['studio', 'account_management', 'management', 'it'].map((value) => <option value={value} key={value}>{formatLabel(value, t)}</option>)}</select></label> : null}
        </div>
        <label><span>{t('studioAdmin.announcements.message')}</span><textarea required rows="5" value={form.content} onChange={(event) => setField('content', event.target.value)} /></label>
        <label className="studio-checkbox"><input type="checkbox" checked={form.publishNow} onChange={(event) => setField('publishNow', event.target.checked)} /> {t('studioAdmin.announcements.publishNow')}</label>
        <div className="studio-actions">
          <button className="primary-button" type="submit" disabled={submitting}>{form.publishNow ? t('studioAdmin.announcements.send') : t('studioAdmin.announcements.saveDraft')}</button>
          {message ? <span>{message}</span> : null}
        </div>
      </form>
      <section className="portal-panel studio-portal-panel">
        <div className="studio-drawer__header">
          <div>
            <p className="eyebrow">{t('studioAdmin.announcements.history')}</p>
            <h3>{t('studioAdmin.announcements.heading')}</h3>
          </div>
          <span className="studio-muted">{t('studioAdmin.announcements.count', { filtered: formatNumber(filteredAnnouncements.length, locale), total: formatNumber(announcements.length, locale) })}</span>
        </div>
        <div className="studio-announcement-filters">
          <label>
            <span className="sr-only">{t('studioAdmin.announcements.searchAria')}</span>
            <input type="search" value={historyQuery} onChange={(event) => setHistoryQuery(event.target.value)} placeholder={t('studioAdmin.announcements.searchPlaceholder')} />
          </label>
          <label>
            <span className="sr-only">{t('studioAdmin.announcements.filterAria')}</span>
            <select value={historyStatus} onChange={(event) => setHistoryStatus(event.target.value)}>
              <option value="">{t('studioAdmin.announcements.allStatuses')}</option>
              {['draft', 'published', 'archived'].map((value) => <option value={value} key={value}>{t(`studioAdmin.announcements.${value}`)}</option>)}
            </select>
          </label>
        </div>
        <div className="studio-compact-list">
          {filteredAnnouncements.length ? filteredAnnouncements.map((announcement) => (
            <article key={announcement.id} className="studio-list-card studio-list-card--wide">
              <div>
                <strong>{announcement.title}</strong>
                <span>{formatLabel(announcement.audienceType, t)} / {formatLabel(announcement.priority, t)} / {formatDateTime(announcement.publishedAt || announcement.createdAt || announcement.created_at, t, locale)}</span>
                <p>{announcement.content}</p>
              </div>
              <StudioStatusBadge value={announcement.status} />
              <span className="studio-muted">{t('studioAdmin.announcements.recipients', { count: formatNumber(announcement.recipientCount, locale) })}</span>
              {announcement.status !== 'published' ? <button type="button" disabled={submitting} onClick={() => runAction(`studio-admin/announcements/${announcement.id}/publish`, (data) => t('studioAdmin.announcements.sent', { count: data?.recipientCount || 0 }))}>{t('studioAdmin.announcements.publish')}</button> : null}
              {announcement.status !== 'archived' ? <button type="button" disabled={submitting} onClick={() => runAction(`studio-admin/announcements/${announcement.id}/archive`, t('studioAdmin.announcements.archivedMessage'))}>{t('studioAdmin.announcements.archive')}</button> : null}
            </article>
          )) : <EmptyState title={t(`studioAdmin.announcements.${announcements.length ? 'noMatches' : 'none'}`)} message={t(`studioAdmin.announcements.${announcements.length ? 'trySearch' : 'emptyMessage'}`)} />}
        </div>
      </section>
    </div>
  );
}

function StudioAdminStandalonePage({ slug, title, config }) {
  const { t } = useTranslation();
  const localizedTitle = t(`studioAdmin.page.titles.${slug.replaceAll('/', '_').replaceAll('-', '_')}`, { defaultValue: title });
  const pages = {
    announcements: <StudioAnnouncementsPage />,
    uploads: <StudioPortalPage slug="uploads" uploadActivityEndpoint="studio-admin/uploads" />
  };

  return (
    <section className="portal-page studio-admin-page studio-admin-page--compact">
      <div className="portal-page__intro portal-page__intro--glass">
        <p className="eyebrow">{t('studioAdmin.page.portalTitle', { defaultValue: config.title })}</p>
        <h2>{localizedTitle}</h2>
        <span className="studio-muted">{t('studioAdmin.page.operationsSubtitle', {
          defaultValue: 'Operational status and storage activity'
        })}</span>
      </div>
      {pages[slug] || <EmptyState title={t('studioAdmin.page.unavailable')} message={t('studioAdmin.page.unavailableDescription')} />}
    </section>
  );
}

function StudioAdminDataPage({ slug, title, config }) {
  const { t, i18n } = useTranslation();
  const locale = getLocale(i18n);
  const { tasks, employees, loading, error, refresh } = useStudioAdminData();
  const localizedTitle = t(`studioAdmin.page.titles.${slug.replaceAll('/', '_').replaceAll('-', '_')}`, { defaultValue: title });
  const subtitle = useMemo(() => t('studioAdmin.page.subtitle', {
    tasks: formatNumber(tasks.length, locale),
    users: formatNumber(employees.length, locale)
  }), [employees.length, locale, t, tasks.length]);
  const teamDashboard = buildTeamDashboardProps(tasks, employees);

  if (loading) return <LoadingState label={t('studioAdmin.page.loading', { title: localizedTitle })} />;
  if (error) return <EmptyState title={t('studioAdmin.page.dataError')} message={error} />;

  const pages = {
    'tasks/assign': <AssignTaskPage employees={employees} refresh={refresh} />,
    tasks: <TeamTasksPage tasks={tasks} employees={employees} refresh={refresh} />,
    team: <StudioTeamManagementPage members={teamDashboard.members} stats={teamDashboard.stats} />,
    events: <StudioEventsPage tasks={tasks} />,
    media: <OneDriveMediaLibraryPage />,
    progress: <StudioProgressPage employees={employees} />,
    reviews: <><ReviewReadyMediaPage refresh={refresh} /><StudioPortalPage slug="reviews" /></>,
    publications: <StudioPortalPage slug="publish" />,
    activity: <ActivityLogsPage tasks={tasks} employees={employees} />
  };

  return (
    <section className="portal-page studio-admin-page studio-admin-page--compact">
      {slug === 'dashboard' ? null : (
        <div className="portal-page__intro portal-page__intro--glass">
          <p className="eyebrow">{t('studioAdmin.page.portalTitle', { defaultValue: config.title })}</p>
          <h2>{localizedTitle}</h2>
          <span className="studio-muted">{subtitle}</span>
        </div>
      )}
      {pages[slug] || <EmptyState title={t('studioAdmin.page.unavailable')} message={t('studioAdmin.page.unavailableDescription')} />}
    </section>
  );
}

export function StudioAdminPage({ slug, title, config }) {
  if (slug === 'dashboard') {
    return <StudioAdminDashboardPage />;
  }

  if (['announcements', 'uploads'].includes(slug)) {
    return <StudioAdminStandalonePage slug={slug} title={title} config={config} />;
  }

  return <StudioAdminDataPage slug={slug} title={title} config={config} />;
}
