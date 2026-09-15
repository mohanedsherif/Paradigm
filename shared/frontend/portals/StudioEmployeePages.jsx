import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getPortalResource, patchPortalResource, postPortalResource } from '../services/api.js';
import { EmptyState } from '../components/shared/EmptyState.jsx';
import { LoadingState } from '../components/shared/LoadingState.jsx';
import { RequestConversation } from '../components/shared/RequestConversation.jsx';

const statusColumnKeys = ['assigned', 'in_progress', 'ready_for_review', 'changes_requested', 'completed'];

const activeStatuses = new Set(['pending', 'assigned', 'in_progress', 'changes_requested']);
const completeStatuses = new Set(['completed', 'cancelled']);

function isImageFile(file) {
  const type = String(file?.fileType || file?.type || '').toLowerCase();
  const url = String(file?.previewUrl || file?.fileUrl || file?.url || '').toLowerCase();
  return type.startsWith('image/') || /\.(png|jpe?g|gif|webp|svg)(?:[?#]|$)/.test(url) || url.startsWith('data:image/');
}

function FileList({ files }) {
  if (!files.length) return null;
  return (
    <div className="studio-version-list">
      {files.map((file) => {
        const key = file.id || file.oneDriveItemId || file.fileName;
        const openUrl = file.previewUrl || file.fileUrl;
        if (!openUrl) return <span key={key}>{file.fileName}</span>;
        if (isImageFile(file)) {
          return (
            <a key={key} className="studio-file-thumb" href={file.downloadUrl || openUrl} target="_blank" rel="noreferrer">
              <img src={file.previewUrl || openUrl} alt={file.fileName} loading="lazy" />
              <span>{file.fileName}</span>
            </a>
          );
        }
        return <a key={key} href={file.downloadUrl || openUrl} target="_blank" rel="noreferrer">{file.fileName}</a>;
      })}
    </div>
  );
}
const submissionTypeKeys = ['media_selection', 'edited_images', 'edited_videos', 'metadata_completed', 'pr_package_draft', 'pr_package_revision', 'final_export', 'contact_sheet', 'event_documents', 'other'];

function normalize(value) {
  return String(value || '').trim().toLowerCase();
}

function formatLabel(value) {
  return String(value || '').replaceAll('_', ' ') || 'None';
}

function enumLabel(t, prefix, value) {
  if (!value) return '';
  return t(`${prefix}.${String(value).toLowerCase()}`, { defaultValue: formatLabel(value) });
}

function formatTaskNumber(task) {
  return task.taskNumber || `TSK-${String(task.id || '').slice(0, 8).toUpperCase()}`;
}

function formatDate(t, value, options = { dateStyle: 'medium' }) {
  if (!value) return t('studio.employeeTasks.noDeadline');
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return t('studio.employeeTasks.noDeadline');
  return new Intl.DateTimeFormat('en', options).format(date);
}

function formatDue(t, value) {
  if (!value) return t('studio.employeeTasks.noDeadline');
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return t('studio.employeeTasks.noDeadline');
  const today = new Date();
  const tomorrow = new Date();
  tomorrow.setDate(today.getDate() + 1);
  const sameDay = (left, right) => left.toDateString() === right.toDateString();
  const timeValue = new Intl.DateTimeFormat('en', { timeStyle: 'short' }).format(date);
  if (sameDay(date, today)) return t('studio.employeeTasks.dueToday', { time: timeValue });
  if (sameDay(date, tomorrow)) return t('studio.employeeTasks.dueTomorrow', { time: timeValue });
  return new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

function readSubmissionFiles(files) {
  return Promise.all(files.map(({ file, categoryId }) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({
      fileName: file.name,
      fileType: file.type || 'application/octet-stream',
      fileSize: file.size,
      fileUrl: reader.result,
      categoryId
    });
    reader.onerror = () => reject(new Error(`Unable to read ${file.name}.`));
    reader.readAsDataURL(file);
  })));
}

function dueBucket(task) {
  if (!task.deadline || completeStatuses.has(task.status)) return 'later';
  const due = new Date(task.deadline);
  if (Number.isNaN(due.getTime())) return 'later';
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const tomorrow = new Date(today);
  tomorrow.setDate(today.getDate() + 1);
  const week = new Date(today);
  week.setDate(today.getDate() + 7);
  const dueDay = new Date(due);
  dueDay.setHours(0, 0, 0, 0);
  if (dueDay < today) return 'overdue';
  if (dueDay.getTime() === today.getTime()) return 'today';
  if (dueDay.getTime() === tomorrow.getTime()) return 'tomorrow';
  if (dueDay <= week) return 'week';
  return 'later';
}

function useStudioTasks() {
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const refresh = useCallback(({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    setError('');
    return getPortalResource('studio/tasks', { forceRefresh: true })
      .then((response) => setTasks(response.data || []))
      .catch((requestError) => setError(requestError.message))
      .finally(() => {
        if (!silent) setLoading(false);
      });
  }, []);

  useEffect(() => {
    refresh();
  }, []);

  return { tasks, loading, error, refresh };
}

function useTaskConversation(taskId) {
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const refresh = () => {
    if (!taskId) return Promise.resolve();
    setLoading(true);
    setError('');
    return getPortalResource(`studio/tasks/${taskId}/messages`, { forceRefresh: true })
      .then((response) => setMessages(response.data || []))
      .catch((requestError) => setError(requestError.message))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    refresh();
    if (!taskId) return undefined;
    const interval = window.setInterval(refresh, 15000);
    return () => window.clearInterval(interval);
  }, [taskId]);

  return { messages, loading, error, refresh };
}

function StatusBadge({ value }) {
  const { t } = useTranslation();
  return <span className={`studio-chip studio-chip--${String(value || '').replaceAll('_', '-')}`}>{enumLabel(t, 'studio.employeeTasks.status', value)}</span>;
}

function TaskFilters({ filters, onChange, tasks }) {
  const { t } = useTranslation();
  const events = [...new Set(tasks.map((task) => task.eventName).filter(Boolean))];
  return (
    <div className="studio-task-controls">
      <input type="search" value={filters.query} onChange={(event) => onChange({ ...filters, query: event.target.value })} placeholder={t('studio.employeeTasks.filters.searchPlaceholder')} />
      <select value={filters.status} onChange={(event) => onChange({ ...filters, status: event.target.value })}>
        <option value="">{t('studio.employeeTasks.filters.allStatuses')}</option>
        {statusColumnKeys.map((status) => <option key={status} value={status}>{enumLabel(t, 'studio.employeeTasks.status', status)}</option>)}
      </select>
      <select value={filters.priority} onChange={(event) => onChange({ ...filters, priority: event.target.value })}>
        <option value="">{t('studio.employeeTasks.filters.allPriorities')}</option>
        {['urgent', 'high', 'medium', 'low'].map((priority) => <option key={priority} value={priority}>{enumLabel(t, 'studio.enums', priority)}</option>)}
      </select>
      <select value={filters.deadline} onChange={(event) => onChange({ ...filters, deadline: event.target.value })}>
        <option value="">{t('studio.employeeTasks.filters.allDeadlines')}</option>
        <option value="overdue">{t('studio.employeeTasks.filters.deadlineOptions.overdue')}</option>
        <option value="today">{t('studio.employeeTasks.filters.deadlineOptions.today')}</option>
        <option value="tomorrow">{t('studio.employeeTasks.filters.deadlineOptions.tomorrow')}</option>
        <option value="week">{t('studio.employeeTasks.filters.deadlineOptions.week')}</option>
        <option value="later">{t('studio.employeeTasks.filters.deadlineOptions.later')}</option>
      </select>
      <select value={filters.eventName} onChange={(event) => onChange({ ...filters, eventName: event.target.value })}>
        <option value="">{t('studio.employeeTasks.filters.allEvents')}</option>
        {events.map((eventName) => <option key={eventName} value={eventName}>{eventName}</option>)}
      </select>
    </div>
  );
}

function TaskCard({ task, onOpen, onAction, busy }) {
  const { t } = useTranslation();
  const progress = Math.min(Math.max(Number(task.progressPercentage || 0), 0), 100);
  return (
    <article className="studio-kanban-card" onClick={() => onOpen(task.id)}>
      <div className="studio-kanban-card__top">
        <strong>{formatTaskNumber(task)}</strong>
        <span className={`studio-priority studio-priority--${task.priority || 'medium'}`}>{enumLabel(t, 'studio.enums', task.priority)}</span>
      </div>
      <h3>{task.title}</h3>
      <p>{task.eventName || task.clientName || t('studio.dashboard.eyebrow')}</p>
      <span>{t('studio.employeeTasks.accountManager', { name: task.assignedByName || t('studio.employeeTasks.workspace.info.unassigned') })}</span>
      <span>{t('studio.employeeTasks.due', { date: formatDue(t, task.deadline) })}</span>
      <div className="studio-progress-bar" aria-label={t('studio.employeeTasks.progressAria', { progress })}><span style={{ width: `${progress}%` }} /></div>
      <div className="studio-kanban-card__footer">
        <span>{t('studio.employeeTasks.messagesCount', { count: task.unreadMessageCount || task.messageCount || 0 })}</span>
        <span>{t('studio.employeeTasks.filesCount', { count: task.attachmentCount || task.referenceFiles?.length || 0 })}</span>
      </div>
      <div className="studio-kanban-card__actions" onClick={(event) => event.stopPropagation()}>
        {['assigned', 'pending'].includes(task.status) ? <button type="button" disabled={busy} onClick={() => onAction(task.id, 'in_progress')}>{t('studio.employeeTasks.actions.start')}</button> : null}
        {['in_progress', 'changes_requested'].includes(task.status) ? <button type="button" disabled={busy} onClick={() => onOpen(task.id, 'submission')}>{t('studio.employeeTasks.actions.submitFiles')}</button> : null}
        {task.status === 'ready_for_review' ? <button type="button" disabled={busy} onClick={() => onAction(task.id, 'in_progress')}>{t('studio.employeeTasks.actions.resume')}</button> : null}
      </div>
    </article>
  );
}

function TaskKanban({ tasks, onOpen, onAction, busyTaskId }) {
  const { t } = useTranslation();
  return (
    <div className="studio-kanban-board">
      {statusColumnKeys.map((columnKey) => {
        const columnTasks = tasks.filter((task) => task.status === columnKey || (columnKey === 'assigned' && task.status === 'pending'));
        return (
          <section key={columnKey} className="studio-kanban-column">
            <header><span>{enumLabel(t, 'studio.employeeTasks.status', columnKey)}</span><strong>{columnTasks.length}</strong></header>
            <div className="studio-kanban-column__body">
              {columnTasks.length ? columnTasks.map((task) => (
                <TaskCard key={task.id} task={task} onOpen={onOpen} onAction={onAction} busy={busyTaskId === task.id} />
              )) : <p className="studio-empty-note">{t('studio.employeeTasks.nothingHere')}</p>}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function TaskTable({ tasks, onOpen }) {
  const { t } = useTranslation();
  const [sortKey, setSortKey] = useState('deadline');
  const sorted = useMemo(() => [...tasks].sort((left, right) => {
    if (sortKey === 'deadline') return String(left.deadline || '9999').localeCompare(String(right.deadline || '9999'));
    if (sortKey === 'updatedAt') return String(right.updatedAt || '').localeCompare(String(left.updatedAt || ''));
    if (['progressPercentage', 'messageCount'].includes(sortKey)) return Number(right[sortKey] || 0) - Number(left[sortKey] || 0);
    return String(left[sortKey] || '').localeCompare(String(right[sortKey] || ''));
  }), [sortKey, tasks]);

  const columns = [
    ['title', t('studio.employeeTasks.table.task')],
    ['eventName', t('studio.employeeTasks.table.event')],
    ['priority', t('studio.employeeTasks.table.priority')],
    ['status', t('studio.employeeTasks.table.status')],
    ['assignedEmployeeName', t('studio.employeeTasks.table.assignee')],
    ['deadline', t('studio.employeeTasks.table.due')],
    ['progressPercentage', t('studio.employeeTasks.table.progress')],
    ['messageCount', t('studio.employeeTasks.table.messages')],
    ['updatedAt', t('studio.employeeTasks.table.updated')]
  ];

  return (
    <div className="portal-table-wrap">
      <table className="portal-table studio-task-table">
        <thead>
          <tr>
            {columns.map(([key, columnLabel]) => <th key={key}><button type="button" onClick={() => setSortKey(key)}>{columnLabel}</button></th>)}
          </tr>
        </thead>
        <tbody>
          {sorted.map((task) => (
            <tr key={task.id} className={completeStatuses.has(task.status) ? 'studio-task-row--done' : ''} onClick={() => onOpen(task.id)}>
              <td><strong>{task.title}</strong><span>{formatTaskNumber(task)}</span></td>
              <td>{task.eventName || t('studio.employeeTasks.workspace.info.general')}</td>
              <td>{enumLabel(t, 'studio.enums', task.priority)}</td>
              <td><StatusBadge value={task.status} /></td>
              <td>{task.assignedEmployeeName || t('studio.employeeTasks.workspace.info.employee')}</td>
              <td>{formatDue(t, task.deadline)}</td>
              <td>{task.progressPercentage || 0}%</td>
              <td>{task.unreadMessageCount ? t('studio.employeeTasks.table.unreadMessages', { count: task.unreadMessageCount }) : `${task.messageCount || 0}`}</td>
              <td>{formatDate(t, task.updatedAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TaskDeadlines({ tasks, onOpen }) {
  const { t } = useTranslation();
  const sections = ['overdue', 'today', 'tomorrow', 'week', 'later'];
  return (
    <div className="studio-deadline-board">
      {sections.map((key) => {
        const rows = tasks.filter((task) => dueBucket(task) === key).sort((left, right) => String(left.deadline || '').localeCompare(String(right.deadline || '')));
        return (
          <section key={key} className="portal-panel studio-deadline-section">
            <header><h3>{t(`studio.employeeTasks.deadlineBoard.sections.${key}`)}</h3><strong>{rows.length}</strong></header>
            {rows.length ? rows.map((task) => (
              <button key={task.id} type="button" className="studio-deadline-item" onClick={() => onOpen(task.id)}>
                <time>{task.deadline ? formatDate(t, task.deadline, { timeStyle: 'short' }) : t('studio.employeeTasks.deadlineBoard.noTime')}</time>
                <span><strong>{task.title}</strong><small>{enumLabel(t, 'studio.enums', task.priority)} / {task.progressPercentage || 0}% / {enumLabel(t, 'studio.employeeTasks.status', task.status)}</small></span>
              </button>
            )) : <p className="studio-empty-note">{t('studio.employeeTasks.deadlineBoard.noTasksInWindow')}</p>}
          </section>
        );
      })}
    </div>
  );
}

function TaskConversation({ task }) {
  const { t } = useTranslation();
  const { messages, loading, error, refresh } = useTaskConversation(task?.id);
  const [content, setContent] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');
  const [replyTo, setReplyTo] = useState(null);

  async function send(event) {
    event.preventDefault();
    const trimmed = content.trim();
    if (!trimmed) return;
    setSending(true);
    setSendError('');
    try {
      await postPortalResource(`studio/tasks/${task.id}/messages`, {
        content: trimmed,
        replyToMessageId: replyTo?.id || null
      });
      setContent('');
      setReplyTo(null);
      await refresh();
    } catch (requestError) {
      setSendError(requestError.message);
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="studio-task-conversation">
      <header>
        <div>
          <p className="eyebrow">{t('studio.employeeTasks.conversation.eyebrow')}</p>
          <h3>{t('studio.employeeTasks.conversation.participants')}</h3>
        </div>
        <span>{[task.accountManagerName, task.studioAdminName, task.assignedEmployeeName].filter(Boolean).join(' / ')}</span>
      </header>
      {loading ? <LoadingState label={t('studio.employeeTasks.conversation.eyebrow')} /> : null}
      {error ? <EmptyState title={t('shared.conversation.unableToLoad')} message={error} /> : null}
      {!loading && !error ? (
        <div className="studio-message-list">
          {messages.length ? messages.map((message) => (
            <article key={message.id} className={`studio-message studio-message--${normalize(message.messageType)}`}>
              <div><strong>{message.senderName}</strong><span>{t(`roles.${message.senderRole}`, { defaultValue: formatLabel(message.senderRole || message.messageType) })}</span><time>{formatDate(t, message.createdAt, { timeStyle: 'short' })}</time></div>
              {message.replyToMessageId ? <span className="studio-message__reply">{t('studio.employeeTasks.conversation.replyToEarlier')}</span> : null}
              <p dir="auto">{message.content}</p>
              {message.attachments?.length ? <div className="studio-message-files">{message.attachments.map((file) => <span key={file.id}>{file.fileName}</span>)}</div> : null}
              {normalize(message.messageType) !== 'system' ? <button className="studio-message__reply-button" type="button" onClick={() => setReplyTo(message)}>{t('studio.employeeTasks.conversation.reply')}</button> : null}
            </article>
          )) : <EmptyState title={t('studio.employeeTasks.conversation.noMessagesTitle')} message={t('studio.employeeTasks.conversation.noMessagesMessage')} />}
        </div>
      ) : null}
      {replyTo ? (
        <div className="studio-reply-preview">
          <span><strong>{t('studio.employeeTasks.conversation.replyingTo', { name: replyTo.senderName })}</strong> {replyTo.content}</span>
          <button type="button" onClick={() => setReplyTo(null)} aria-label={t('studio.employeeTasks.conversation.cancelReplyAria')}>{t('studio.employeeTasks.conversation.close')}</button>
        </div>
      ) : null}
      <form className="studio-message-composer" onSubmit={send}>
        <input value={content} onChange={(event) => setContent(event.target.value)} placeholder={t('studio.employeeTasks.conversation.writeMessagePlaceholder')} />
        <button type="submit" disabled={sending}>{sending ? t('studio.employeeTasks.conversation.sending') : t('studio.employeeTasks.conversation.send')}</button>
      </form>
      {sendError ? <p className="studio-feedback studio-feedback--error">{sendError}</p> : null}
    </section>
  );
}

function TaskWorkspace({ task, initialTab = 'overview', onBack, onAction, onSubmitted, busy, actionError }) {
  const { t } = useTranslation();
  const [detail, setDetail] = useState(task);
  const [activeTab, setActiveTab] = useState(initialTab);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [busyChecklistId, setBusyChecklistId] = useState(null);
  const [categories, setCategories] = useState([]);
  const [submission, setSubmission] = useState({
    submissionType: '',
    submissionScope: 'single_category',
    versionLabel: '',
    changeType: 'initial_submission',
    notes: '',
    otherExplanation: '',
    files: []
  });
  const [submitting, setSubmitting] = useState(false);
  const [submissionError, setSubmissionError] = useState('');
  const [submissionMessage, setSubmissionMessage] = useState('');
  const currentTask = detail || task;
  const progress = Math.min(Math.max(Number(currentTask.progressPercentage || 0), 0), 100);
  const canSubmitFiles = !completeStatuses.has(currentTask.status);
  const referenceFiles = Array.isArray(currentTask.referenceFiles) ? currentTask.referenceFiles : [];
  const deliveryFiles = Array.isArray(currentTask.mediaFiles) ? currentTask.mediaFiles : [];
  const readyWithoutDeliveryFiles = currentTask.status === 'ready_for_review' && deliveryFiles.length === 0;

  useEffect(() => {
    let cancelled = false;
    setLoadingDetail(true);
    setDetailError('');
    getPortalResource(`studio/tasks/${task.id}`, { forceRefresh: true })
      .then((response) => {
        if (!cancelled) setDetail(response.data || task);
      })
      .catch((requestError) => {
        if (!cancelled) setDetailError(requestError.message);
      })
      .finally(() => {
        if (!cancelled) setLoadingDetail(false);
      });
    return () => {
      cancelled = true;
    };
  }, [task.id, task.updatedAt]);

  useEffect(() => {
    if (activeTab !== 'submission' || categories.length) return;
    getPortalResource('studio/event-area-categories', { forceRefresh: true })
      .then((response) => setCategories(response.data || []))
      .catch((requestError) => setSubmissionError(requestError.message || t('studio.employeeTasks.workspace.files.title')));
  }, [activeTab, categories.length]);

  async function toggleChecklist(item) {
    setBusyChecklistId(item.id);
    setDetailError('');
    try {
      const response = await patchPortalResource(`studio/tasks/${currentTask.id}/checklist/${item.id}`, {
        isCompleted: !item.isCompleted
      });
      const result = response.data;
      setDetail((existing) => ({
        ...existing,
        progressPercentage: result.progressPercentage,
        checklist: existing.checklist.map((candidate) => candidate.id === item.id ? { ...candidate, ...result } : candidate)
      }));
    } catch (requestError) {
      setDetailError(requestError.message);
    } finally {
      setBusyChecklistId(null);
    }
  }

  async function submitFiles(event) {
    event.preventDefault();
    setSubmissionError('');
    setSubmissionMessage('');

    if (!submission.files.length) {
      setSubmissionError(t('studio.employeeTasks.workspace.submission.errors.filesRequired'));
      return;
    }
    if (submission.files.some((item) => !item.categoryId)) {
      setSubmissionError(t('studio.employeeTasks.workspace.submission.errors.categoriesRequired'));
      return;
    }
    const usesOtherCategory = submission.files.some((item) => categories.find((category) => String(category.id) === String(item.categoryId))?.code === 'OTHER');
    if (usesOtherCategory && !submission.otherExplanation.trim()) {
      setSubmissionError(t('studio.employeeTasks.workspace.submission.errors.otherExplanationRequired'));
      return;
    }

    setSubmitting(true);
    try {
      const files = await readSubmissionFiles(submission.files);
      await postPortalResource(`studio/tasks/${currentTask.id}/submissions`, {
        submissionType: submission.submissionType,
        submissionScope: submission.submissionScope,
        versionLabel: submission.versionLabel.trim(),
        changeType: submission.changeType,
        notes: submission.notes.trim(),
        otherExplanation: submission.otherExplanation.trim(),
        categoryIds: [...new Set(submission.files.map((item) => item.categoryId))],
        files,
        idempotencyKey: window.crypto?.randomUUID?.() || `${currentTask.id}-${Date.now()}`
      });
      setSubmission((current) => ({ ...current, notes: '', otherExplanation: '', files: [] }));
      setSubmissionMessage(t('studio.employeeTasks.workspace.submission.success'));
      setDetail((current) => ({ ...current, status: 'ready_for_review', updatedAt: new Date().toISOString() }));
      await onSubmitted();
    } catch (requestError) {
      setSubmissionError(requestError.message || t('studio.employeeTasks.workspace.submission.errors.submitFailed'));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="studio-drawer portal-panel">
      <div className="studio-task-workspace">
      <button type="button" className="text-button" onClick={onBack}>{t('studio.employeeTasks.workspace.backToTasks')}</button>
      <header className="studio-task-workspace__header">
        <div>
          <p className="eyebrow">{formatTaskNumber(currentTask)}</p>
          <h2>{currentTask.title}</h2>
          <div className="studio-task-workspace__badges"><StatusBadge value={currentTask.status} /><span className={`studio-priority studio-priority--${currentTask.priority || 'medium'}`}>{enumLabel(t, 'studio.enums', currentTask.priority)}</span><span>{t('studio.employeeTasks.due', { date: formatDue(t, currentTask.deadline) })}</span></div>
        </div>
        <div className="studio-task-workspace__actions">
          {['assigned', 'pending'].includes(currentTask.status) ? <button className="primary-button" type="button" disabled={busy} onClick={() => onAction(currentTask.id, 'in_progress')}>{t('studio.employeeTasks.actions.startTask')}</button> : null}
          {['in_progress', 'changes_requested'].includes(currentTask.status) ? <button className="primary-button" type="button" disabled={busy} onClick={() => setActiveTab('submission')}>{currentTask.status === 'changes_requested' ? t('studio.employeeTasks.actions.resubmitFiles') : t('studio.employeeTasks.actions.submitFiles')}</button> : null}
          {actionError ? <p className="studio-feedback studio-feedback--error">{actionError}</p> : null}
        </div>
      </header>
      {loadingDetail ? <LoadingState label={t('studio.employeeTasks.workspace.tabs.overview')} /> : null}
      {detailError ? <p className="studio-feedback studio-feedback--error">{detailError}</p> : null}
      <div className="studio-task-workspace__body">
        <main className="portal-panel studio-task-main">
          <nav className="studio-task-tabs" aria-label="Task workspace">
            {['overview', 'files', 'submission', 'activity'].map((tab) => <button key={tab} type="button" className={activeTab === tab ? 'is-active' : ''} onClick={() => setActiveTab(tab)}>{t(`studio.employeeTasks.workspace.tabs.${tab}`)}</button>)}
          </nav>
          {activeTab === 'overview' ? <>
          <section>
            <h3>{t('studio.employeeTasks.workspace.instructions')}</h3>
            <p>{currentTask.instructions || currentTask.description || t('studio.employeeTasks.workspace.noInstructions')}</p>
          </section>
          <section>
            <h3>{t('studio.employeeTasks.workspace.checklist')}</h3>
            <div className="studio-checklist">
              {currentTask.checklist?.length ? currentTask.checklist.map((item) => (
                <label key={item.id}>
                  <input type="checkbox" checked={Boolean(item.isCompleted)} disabled={busyChecklistId === item.id} onChange={() => toggleChecklist(item)} />
                  <span>{item.label}</span>
                </label>
              )) : <p className="studio-empty-note">{t('studio.employeeTasks.workspace.noChecklist')}</p>}
            </div>
          </section>
          <section>
            <h3>{t('studio.employeeTasks.workspace.progress')}</h3>
            <div className="studio-progress-bar studio-progress-bar--large"><span style={{ width: `${progress}%` }} /></div>
            <strong>{progress}%</strong>
          </section>
          </> : null}
          {activeTab === 'files' ? (
            <section>
              <h3>{t('studio.employeeTasks.workspace.files.title')}</h3>
              <h4>{t('studio.employeeTasks.workspace.files.deliveryFilesTitle')}</h4>
              {deliveryFiles.length ? <FileList files={deliveryFiles} /> : <p className="studio-empty-note">{t('studio.employeeTasks.workspace.files.noDeliveryFiles')}</p>}
              {readyWithoutDeliveryFiles ? <p className="studio-feedback studio-feedback--error">{t('studio.employeeTasks.workspace.files.readyWithoutDeliveryWarning')}</p> : null}
              <h4>{t('studio.employeeTasks.workspace.files.referenceFilesTitle')}</h4>
              {referenceFiles.length ? <FileList files={referenceFiles} /> : <p className="studio-empty-note">{t('studio.employeeTasks.workspace.files.noReferenceFiles')}</p>}
              {currentTask.oneDriveFolderUrl ? <a className="secondary-button" href={currentTask.oneDriveFolderUrl} target="_blank" rel="noreferrer">{t('studio.employeeTasks.workspace.files.openTaskFolder')}</a> : null}
            </section>
          ) : null}
          {activeTab === 'submission' ? (
            <section>
              <h3>{t('studio.employeeTasks.workspace.submission.title')}</h3>
              <StatusBadge value={currentTask.status} />
              <p>{readyWithoutDeliveryFiles ? t('studio.employeeTasks.workspace.submission.descriptionReadyWithoutDelivery') : currentTask.status === 'ready_for_review' ? t('studio.employeeTasks.workspace.submission.descriptionReadyForReview') : currentTask.status === 'changes_requested' ? t('studio.employeeTasks.workspace.submission.descriptionChangesRequested') : t('studio.employeeTasks.workspace.submission.descriptionDefault')}</p>
              {canSubmitFiles ? (
                <form className="studio-form studio-form--compact studio-employee-submission" onSubmit={submitFiles}>
                  <div className="studio-form__grid">
                    <label>
                      <span>{t('studio.employeeTasks.workspace.submission.type')}</span>
                      <select required value={submission.submissionType} onChange={(event) => setSubmission((current) => ({ ...current, submissionType: event.target.value }))}>
                        <option value="">{t('studio.employeeTasks.workspace.submission.selectType')}</option>
                        {submissionTypeKeys.map((value) => <option key={value} value={value}>{t(`studio.employeeTasks.workspace.submission.types.${value}`)}</option>)}
                      </select>
                    </label>
                    <label>
                      <span>{t('studio.employeeTasks.workspace.submission.scope')}</span>
                      <select required value={submission.submissionScope} onChange={(event) => setSubmission((current) => ({ ...current, submissionScope: event.target.value }))}>
                        <option value="single_category">{t('studio.employeeTasks.workspace.submission.scopes.single_category')}</option>
                        <option value="multiple_categories">{t('studio.employeeTasks.workspace.submission.scopes.multiple_categories')}</option>
                        <option value="complete_event_delivery">{t('studio.employeeTasks.workspace.submission.scopes.complete_event_delivery')}</option>
                      </select>
                    </label>
                    <label>
                      <span>{t('studio.employeeTasks.workspace.submission.versionLabel')}</span>
                      <input required value={submission.versionLabel} onChange={(event) => setSubmission((current) => ({ ...current, versionLabel: event.target.value }))} placeholder={t('studio.employeeTasks.workspace.submission.versionPlaceholder')} />
                    </label>
                    <label>
                      <span>{t('studio.employeeTasks.workspace.submission.changeType')}</span>
                      <select value={submission.changeType} onChange={(event) => setSubmission((current) => ({ ...current, changeType: event.target.value }))}>
                        <option value="initial_submission">{t('studio.employeeTasks.workspace.submission.changeTypes.initial_submission')}</option>
                        <option value="correction">{t('studio.employeeTasks.workspace.submission.changeTypes.correction')}</option>
                        <option value="retouch">{t('studio.employeeTasks.workspace.submission.changeTypes.retouch')}</option>
                        <option value="replacement">{t('studio.employeeTasks.workspace.submission.changeTypes.replacement')}</option>
                        <option value="revision">{t('studio.employeeTasks.workspace.submission.changeTypes.revision')}</option>
                        <option value="final_version">{t('studio.employeeTasks.workspace.submission.changeTypes.final_version')}</option>
                        <option value="export_version">{t('studio.employeeTasks.workspace.submission.changeTypes.export_version')}</option>
                      </select>
                    </label>
                    <label className="studio-employee-submission__files">
                      <span>{t('studio.employeeTasks.workspace.submission.completedFiles')}</span>
                      <input
                        required
                        multiple
                        type="file"
                        accept=".jpg,.jpeg,.png,.webp,.tif,.tiff,.mp4,.mov,.pdf,.zip"
                        onChange={(event) => setSubmission((current) => ({
                          ...current,
                          files: Array.from(event.target.files || []).map((file) => ({ file, categoryId: '' }))
                        }))}
                      />
                    </label>
                  </div>
                  {submission.files.length ? (
                    <div className="studio-file-categorization">
                      <strong>{t('studio.employeeTasks.workspace.submission.chooseCategoryForEveryFile')}</strong>
                      {submission.files.map((item, index) => (
                        <div key={`${item.file.name}-${item.file.lastModified}`} className="studio-file-categorization__row">
                          <span>{item.file.name} <small>({Math.max(1, Math.ceil(item.file.size / 1024))} KB)</small></span>
                          <select required value={item.categoryId} onChange={(event) => setSubmission((current) => ({
                            ...current,
                            files: current.files.map((candidate, candidateIndex) => candidateIndex === index ? { ...candidate, categoryId: event.target.value } : candidate)
                          }))}>
                            <option value="">{t('studio.employeeTasks.workspace.submission.chooseCategory')}</option>
                            {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
                          </select>
                          <button type="button" onClick={() => setSubmission((current) => ({ ...current, files: current.files.filter((_, candidateIndex) => candidateIndex !== index) }))}>{t('studio.employeeTasks.workspace.submission.remove')}</button>
                        </div>
                      ))}
                    </div>
                  ) : null}
                  {submission.files.some((item) => categories.find((category) => String(category.id) === String(item.categoryId))?.code === 'OTHER') ? (
                    <label>
                      <span>{t('studio.employeeTasks.workspace.submission.explainOtherCategory')}</span>
                      <textarea required value={submission.otherExplanation} onChange={(event) => setSubmission((current) => ({ ...current, otherExplanation: event.target.value }))} />
                    </label>
                  ) : null}
                  <label>
                    <span>{t('studio.employeeTasks.workspace.submission.notes')}</span>
                    <textarea value={submission.notes} onChange={(event) => setSubmission((current) => ({ ...current, notes: event.target.value }))} placeholder={t('studio.employeeTasks.workspace.submission.notesPlaceholder')} />
                  </label>
                  <div className="studio-actions">
                    <button className="primary-button" type="submit" disabled={submitting || !categories.length}>{submitting ? t('studio.employeeTasks.workspace.submission.uploading', { count: submission.files.length }) : t('studio.employeeTasks.workspace.submission.submit')}</button>
                    {submissionMessage ? <span className="studio-feedback studio-feedback--success">{submissionMessage}</span> : null}
                    {submissionError ? <span className="studio-feedback studio-feedback--error">{submissionError}</span> : null}
                  </div>
                </form>
              ) : <p className="studio-empty-note">{t('studio.employeeTasks.workspace.submission.readOnly')}</p>}
            </section>
          ) : null}
          {activeTab === 'activity' ? (
            <section>
              <h3>{t('studio.employeeTasks.workspace.activity.title')}</h3>
              <dl className="studio-activity-summary">
                <div><dt>{t('studio.employeeTasks.workspace.activity.created')}</dt><dd>{formatDate(t, currentTask.createdAt)}</dd></div>
                <div><dt>{t('studio.employeeTasks.workspace.activity.started')}</dt><dd>{formatDate(t, currentTask.startedAt)}</dd></div>
                <div><dt>{t('studio.employeeTasks.workspace.activity.completed')}</dt><dd>{formatDate(t, currentTask.completedAt)}</dd></div>
                <div><dt>{t('studio.employeeTasks.workspace.activity.lastUpdated')}</dt><dd>{formatDate(t, currentTask.updatedAt)}</dd></div>
              </dl>
            </section>
          ) : null}
        </main>
        <aside className="portal-panel studio-task-info">
          <h3>{t('studio.employeeTasks.workspace.info.title')}</h3>
          <dl>
            <div><dt>{t('studio.employeeTasks.workspace.info.event')}</dt><dd>{currentTask.eventName || t('studio.employeeTasks.workspace.info.general')}</dd></div>
            <div><dt>{t('studio.employeeTasks.workspace.info.client')}</dt><dd>{currentTask.clientName || t('studio.employeeTasks.workspace.info.noClient')}</dd></div>
            <div><dt>{t('studio.employeeTasks.workspace.info.location')}</dt><dd>{currentTask.location || t('studio.employeeTasks.workspace.info.noLocation')}</dd></div>
            <div><dt>{t('studio.employeeTasks.workspace.info.accountManager')}</dt><dd>{currentTask.accountManagerName || t('studio.employeeTasks.workspace.info.unassigned')}</dd></div>
            <div><dt>{t('studio.employeeTasks.workspace.info.studioAdmin')}</dt><dd>{currentTask.studioAdminName || t('studio.employeeTasks.workspace.info.unassigned')}</dd></div>
            <div><dt>{t('studio.employeeTasks.workspace.info.employee')}</dt><dd>{currentTask.assignedEmployeeName || t('studio.employeeTasks.workspace.info.unassigned')}</dd></div>
            <div><dt>{t('studio.employeeTasks.workspace.info.created')}</dt><dd>{formatDate(t, currentTask.createdAt)}</dd></div>
            <div><dt>{t('studio.employeeTasks.workspace.info.updated')}</dt><dd>{formatDate(t, currentTask.updatedAt)}</dd></div>
          </dl>
        </aside>
      </div>
        {currentTask.sourceRequestId || currentTask.requestId || currentTask.accountManagerRequestId ? <RequestConversation requestId={currentTask.sourceRequestId || currentTask.requestId || currentTask.accountManagerRequestId} /> : <TaskConversation task={currentTask} />}
      </div>
    </section>
  );
}

export function StudioEmployeeTasksPage({ title, config }) {
  const { t } = useTranslation();
  const { tasks, loading, error, refresh } = useStudioTasks();
  const [filters, setFilters] = useState({ query: '', status: '', priority: '', deadline: '', eventName: '' });
  const [view, setView] = useState('kanban');
  const [scope, setScope] = useState('active');
  const [selectedTaskId, setSelectedTaskId] = useState(null);
  const [selectedTaskTab, setSelectedTaskTab] = useState('overview');
  const [busyTaskId, setBusyTaskId] = useState(null);
  const [actionError, setActionError] = useState('');

  useEffect(() => {
    const interval = window.setInterval(() => refresh({ silent: true }), 30000);
    return () => window.clearInterval(interval);
  }, [refresh]);

  const filteredTasks = useMemo(() => {
    const query = normalize(filters.query);
    return tasks.filter((task) => (
      (!query || [task.title, task.taskNumber, task.eventName, task.clientName, task.description].some((value) => normalize(value).includes(query)))
      && (!filters.status || task.status === filters.status || (filters.status === 'assigned' && task.status === 'pending'))
      && (!filters.priority || task.priority === filters.priority)
      && (!filters.deadline || dueBucket(task) === filters.deadline)
      && (!filters.eventName || task.eventName === filters.eventName)
      && (scope === 'all' || (scope === 'completed' ? completeStatuses.has(task.status) : activeStatuses.has(task.status) || task.status === 'ready_for_review'))
    ));
  }, [filters, scope, tasks]);

  const selectedTask = useMemo(() => tasks.find((task) => String(task.id) === String(selectedTaskId)) || null, [selectedTaskId, tasks]);
  const currentTasks = useMemo(() => tasks.filter((task) => task.status === 'in_progress'), [tasks]);
  const recommendedCurrentTask = useMemo(() => {
    if (currentTasks.length === 1) return currentTasks[0];
    const active = tasks.filter((task) => activeStatuses.has(task.status));
    const rank = { urgent: 0, high: 1, medium: 2, normal: 2, low: 3 };
    return [...active].sort((left, right) => (
      (rank[left.priority] ?? 9) - (rank[right.priority] ?? 9)
      || String(left.deadline || '9999').localeCompare(String(right.deadline || '9999'))
    ))[0] || null;
  }, [currentTasks, tasks]);

  async function updateStatus(taskId, status) {
    setBusyTaskId(taskId);
    setActionError('');
    try {
      await patchPortalResource(`studio/tasks/${taskId}/status`, { status });
      await refresh({ silent: true });
    } catch (requestError) {
      setActionError(requestError.message);
    } finally {
      setBusyTaskId(null);
    }
  }

  function openTask(taskId, tab = 'overview') {
    setSelectedTaskTab(tab);
    setSelectedTaskId(taskId);
  }

  function openCurrentTask() {
    if (currentTasks.length > 1) {
      setFilters((current) => ({ ...current, status: 'in_progress' }));
      setScope('active');
      return;
    }
    if (recommendedCurrentTask) openTask(recommendedCurrentTask.id);
  }

  if (loading) return <LoadingState label={title} />;
  if (error) return <EmptyState title={t('studio.employeeTasks.error')} message={error} />;
  if (selectedTask) return <TaskWorkspace task={selectedTask} initialTab={selectedTaskTab} busy={busyTaskId === selectedTask.id} actionError={actionError} onAction={updateStatus} onSubmitted={() => refresh({ silent: true })} onBack={() => setSelectedTaskId(null)} />;

  return (
    <section className="portal-page studio-admin-page studio-task-page">
      <div className="portal-page__intro portal-page__intro--glass studio-task-page__header">
        <div>
          <p className="eyebrow">{config.titleKey ? t(config.titleKey, { defaultValue: config.title }) : config.title}</p>
          <h2>{title}</h2>
          <span className="studio-muted">{currentTasks.length > 1 ? t('studio.employeeTasks.header.multipleCurrent') : recommendedCurrentTask ? t('studio.employeeTasks.header.currentFocus', { title: recommendedCurrentTask.title }) : t('studio.employeeTasks.header.allCaughtUp')}</span>
        </div>
        <button type="button" className="primary-button" disabled={!recommendedCurrentTask && currentTasks.length < 2} onClick={openCurrentTask}>{currentTasks.length > 1 ? t('studio.employeeTasks.header.currentTasksButton') : t('studio.employeeTasks.header.openCurrentTaskButton')}</button>
      </div>

      <div className="portal-card-grid studio-employee-summary">
        <article className="portal-card"><span>{t('studio.employeeTasks.summary.myActive')}</span><strong>{tasks.filter((task) => activeStatuses.has(task.status)).length}</strong></article>
        <article className="portal-card"><span>{t('studio.employeeTasks.summary.awaitingReview')}</span><strong>{tasks.filter((task) => task.status === 'ready_for_review').length}</strong></article>
        <article className="portal-card"><span>{t('studio.employeeTasks.summary.changesRequested')}</span><strong>{tasks.filter((task) => task.status === 'changes_requested').length}</strong></article>
        <article className="portal-card"><span>{t('studio.employeeTasks.summary.completed')}</span><strong>{tasks.filter((task) => task.status === 'completed').length}</strong></article>
      </div>

      <TaskFilters filters={filters} onChange={setFilters} tasks={tasks} />

      <div className="studio-task-viewbar">
        <div className="studio-segmented">
          {['active', 'completed', 'all'].map((value) => <button key={value} type="button" className={scope === value ? 'is-active' : ''} onClick={() => setScope(value)}>{t(`studio.employeeTasks.scope.${value}`)}</button>)}
        </div>
        <div className="studio-segmented">
          {['kanban', 'table', 'deadlines'].map((value) => <button key={value} type="button" className={view === value ? 'is-active' : ''} onClick={() => setView(value)}>{t(`studio.employeeTasks.view.${value}`)}</button>)}
        </div>
      </div>

      {actionError ? <p className="studio-feedback studio-feedback--error">{actionError}</p> : null}

      {!filteredTasks.length ? (
        <EmptyState title={t('studio.employeeTasks.empty.title')} message={t('studio.employeeTasks.empty.message')} />
      ) : (
        <>
          {view === 'kanban' ? <TaskKanban tasks={filteredTasks} onOpen={openTask} onAction={updateStatus} busyTaskId={busyTaskId} /> : null}
          {view === 'table' ? <TaskTable tasks={filteredTasks} onOpen={openTask} /> : null}
          {view === 'deadlines' ? <TaskDeadlines tasks={filteredTasks} onOpen={openTask} /> : null}
        </>
      )}
    </section>
  );
}
