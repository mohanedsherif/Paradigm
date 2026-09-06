import { useCallback, useEffect, useMemo, useState } from 'react';
import { getPortalResource, patchPortalResource, postPortalResource } from '../services/api.js';
import { EmptyState } from '../components/shared/EmptyState.jsx';
import { LoadingState } from '../components/shared/LoadingState.jsx';
import { RequestConversation } from '../components/shared/RequestConversation.jsx';

const statusColumns = [
  { key: 'assigned', label: 'Assigned' },
  { key: 'in_progress', label: 'In Progress' },
  { key: 'ready_for_review', label: 'Ready For Review' },
  { key: 'changes_requested', label: 'Changes Requested' },
  { key: 'completed', label: 'Completed' }
];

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
const submissionTypes = [
  ['media_selection', 'Media Selection'],
  ['edited_images', 'Edited Images'],
  ['edited_videos', 'Edited Videos'],
  ['metadata_completed', 'Metadata Completed'],
  ['pr_package_draft', 'PR Package Draft'],
  ['pr_package_revision', 'PR Package Revision'],
  ['final_export', 'Final Export'],
  ['contact_sheet', 'Contact Sheet'],
  ['event_documents', 'Event Documents'],
  ['other', 'Other']
];

function normalize(value) {
  return String(value || '').trim().toLowerCase();
}

function formatLabel(value) {
  return String(value || '').replaceAll('_', ' ') || 'None';
}

function formatTaskNumber(task) {
  return task.taskNumber || `TSK-${String(task.id || '').slice(0, 8).toUpperCase()}`;
}

function formatDate(value, options = { dateStyle: 'medium' }) {
  if (!value) return 'No deadline';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'No deadline';
  return new Intl.DateTimeFormat('en', options).format(date);
}

function formatDue(value) {
  if (!value) return 'No deadline';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'No deadline';
  const today = new Date();
  const tomorrow = new Date();
  tomorrow.setDate(today.getDate() + 1);
  const sameDay = (left, right) => left.toDateString() === right.toDateString();
  const time = new Intl.DateTimeFormat('en', { timeStyle: 'short' }).format(date);
  if (sameDay(date, today)) return `Today, ${time}`;
  if (sameDay(date, tomorrow)) return `Tomorrow, ${time}`;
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
  return <span className={`studio-chip studio-chip--${String(value || '').replaceAll('_', '-')}`}>{formatLabel(value)}</span>;
}

function TaskFilters({ filters, onChange, tasks }) {
  const events = [...new Set(tasks.map((task) => task.eventName).filter(Boolean))];
  return (
    <div className="studio-task-controls">
      <input type="search" value={filters.query} onChange={(event) => onChange({ ...filters, query: event.target.value })} placeholder="Search tasks..." />
      <select value={filters.status} onChange={(event) => onChange({ ...filters, status: event.target.value })}>
        <option value="">All statuses</option>
        {statusColumns.map((status) => <option key={status.key} value={status.key}>{status.label}</option>)}
      </select>
      <select value={filters.priority} onChange={(event) => onChange({ ...filters, priority: event.target.value })}>
        <option value="">All priorities</option>
        {['urgent', 'high', 'medium', 'low'].map((priority) => <option key={priority} value={priority}>{formatLabel(priority)}</option>)}
      </select>
      <select value={filters.deadline} onChange={(event) => onChange({ ...filters, deadline: event.target.value })}>
        <option value="">All deadlines</option>
        <option value="overdue">Overdue</option>
        <option value="today">Today</option>
        <option value="tomorrow">Tomorrow</option>
        <option value="week">This week</option>
        <option value="later">Later</option>
      </select>
      <select value={filters.eventName} onChange={(event) => onChange({ ...filters, eventName: event.target.value })}>
        <option value="">All events</option>
        {events.map((eventName) => <option key={eventName} value={eventName}>{eventName}</option>)}
      </select>
    </div>
  );
}

function TaskCard({ task, onOpen, onAction, busy }) {
  const progress = Math.min(Math.max(Number(task.progressPercentage || 0), 0), 100);
  return (
    <article className="studio-kanban-card" onClick={() => onOpen(task.id)}>
      <div className="studio-kanban-card__top">
        <strong>{formatTaskNumber(task)}</strong>
        <span className={`studio-priority studio-priority--${task.priority || 'medium'}`}>{formatLabel(task.priority)}</span>
      </div>
      <h3>{task.title}</h3>
      <p>{task.eventName || task.clientName || 'General studio work'}</p>
      <span>Account Manager: {task.assignedByName || 'Unassigned'}</span>
      <span>Due {formatDue(task.deadline)}</span>
      <div className="studio-progress-bar" aria-label={`Progress ${progress}%`}><span style={{ width: `${progress}%` }} /></div>
      <div className="studio-kanban-card__footer">
        <span>Messages {task.unreadMessageCount || task.messageCount || 0}</span>
        <span>Files {task.attachmentCount || task.referenceFiles?.length || 0}</span>
      </div>
      <div className="studio-kanban-card__actions" onClick={(event) => event.stopPropagation()}>
        {['assigned', 'pending'].includes(task.status) ? <button type="button" disabled={busy} onClick={() => onAction(task.id, 'in_progress')}>Start</button> : null}
        {['in_progress', 'changes_requested'].includes(task.status) ? <button type="button" disabled={busy} onClick={() => onOpen(task.id, 'submission')}>Submit Files</button> : null}
        {task.status === 'ready_for_review' ? <button type="button" disabled={busy} onClick={() => onAction(task.id, 'in_progress')}>Resume</button> : null}
      </div>
    </article>
  );
}

function TaskKanban({ tasks, onOpen, onAction, busyTaskId }) {
  return (
    <div className="studio-kanban-board">
      {statusColumns.map((column) => {
        const columnTasks = tasks.filter((task) => task.status === column.key || (column.key === 'assigned' && task.status === 'pending'));
        return (
          <section key={column.key} className="studio-kanban-column">
            <header><span>{column.label}</span><strong>{columnTasks.length}</strong></header>
            <div className="studio-kanban-column__body">
              {columnTasks.length ? columnTasks.map((task) => (
                <TaskCard key={task.id} task={task} onOpen={onOpen} onAction={onAction} busy={busyTaskId === task.id} />
              )) : <p className="studio-empty-note">Nothing here.</p>}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function TaskTable({ tasks, onOpen }) {
  const [sortKey, setSortKey] = useState('deadline');
  const sorted = useMemo(() => [...tasks].sort((left, right) => {
    if (sortKey === 'deadline') return String(left.deadline || '9999').localeCompare(String(right.deadline || '9999'));
    if (sortKey === 'updatedAt') return String(right.updatedAt || '').localeCompare(String(left.updatedAt || ''));
    if (['progressPercentage', 'messageCount'].includes(sortKey)) return Number(right[sortKey] || 0) - Number(left[sortKey] || 0);
    return String(left[sortKey] || '').localeCompare(String(right[sortKey] || ''));
  }), [sortKey, tasks]);

  return (
    <div className="portal-table-wrap">
      <table className="portal-table studio-task-table">
        <thead>
          <tr>
            {[
              ['title', 'Task'],
              ['eventName', 'Event'],
              ['priority', 'Priority'],
              ['status', 'Status'],
              ['assignedEmployeeName', 'Assignee'],
              ['deadline', 'Due'],
              ['progressPercentage', 'Progress'],
              ['messageCount', 'Messages'],
              ['updatedAt', 'Updated']
            ].map(([key, label]) => <th key={key}><button type="button" onClick={() => setSortKey(key)}>{label}</button></th>)}
          </tr>
        </thead>
        <tbody>
          {sorted.map((task) => (
            <tr key={task.id} className={completeStatuses.has(task.status) ? 'studio-task-row--done' : ''} onClick={() => onOpen(task.id)}>
              <td><strong>{task.title}</strong><span>{formatTaskNumber(task)}</span></td>
              <td>{task.eventName || 'General'}</td>
              <td>{formatLabel(task.priority)}</td>
              <td><StatusBadge value={task.status} /></td>
              <td>{task.assignedEmployeeName || 'Me'}</td>
              <td>{formatDue(task.deadline)}</td>
              <td>{task.progressPercentage || 0}%</td>
              <td>{task.unreadMessageCount ? `${task.unreadMessageCount} unread` : `${task.messageCount || 0}`}</td>
              <td>{formatDate(task.updatedAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TaskDeadlines({ tasks, onOpen }) {
  const sections = [
    ['overdue', 'Overdue'],
    ['today', 'Today'],
    ['tomorrow', 'Tomorrow'],
    ['week', 'This Week'],
    ['later', 'Later']
  ];
  return (
    <div className="studio-deadline-board">
      {sections.map(([key, label]) => {
        const rows = tasks.filter((task) => dueBucket(task) === key).sort((left, right) => String(left.deadline || '').localeCompare(String(right.deadline || '')));
        return (
          <section key={key} className="portal-panel studio-deadline-section">
            <header><h3>{label}</h3><strong>{rows.length}</strong></header>
            {rows.length ? rows.map((task) => (
              <button key={task.id} type="button" className="studio-deadline-item" onClick={() => onOpen(task.id)}>
                <time>{task.deadline ? formatDate(task.deadline, { timeStyle: 'short' }) : 'No time'}</time>
                <span><strong>{task.title}</strong><small>{formatLabel(task.priority)} / {task.progressPercentage || 0}% / {formatLabel(task.status)}</small></span>
              </button>
            )) : <p className="studio-empty-note">No tasks in this window.</p>}
          </section>
        );
      })}
    </div>
  );
}

function TaskConversation({ task }) {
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
          <p className="eyebrow">Task Conversation</p>
          <h3>Participants</h3>
        </div>
        <span>{[task.accountManagerName, task.studioAdminName, task.assignedEmployeeName].filter(Boolean).join(' / ')}</span>
      </header>
      {loading ? <LoadingState label="Loading conversation" /> : null}
      {error ? <EmptyState title="Unable to load conversation" message={error} /> : null}
      {!loading && !error ? (
        <div className="studio-message-list">
          {messages.length ? messages.map((message) => (
            <article key={message.id} className={`studio-message studio-message--${normalize(message.messageType)}`}>
              <div><strong>{message.senderName}</strong><span>{formatLabel(message.senderRole || message.messageType)}</span><time>{formatDate(message.createdAt, { timeStyle: 'short' })}</time></div>
              {message.replyToMessageId ? <span className="studio-message__reply">Reply to an earlier message</span> : null}
              <p dir="auto">{message.content}</p>
              {message.attachments?.length ? <div className="studio-message-files">{message.attachments.map((file) => <span key={file.id}>{file.fileName}</span>)}</div> : null}
              {normalize(message.messageType) !== 'system' ? <button className="studio-message__reply-button" type="button" onClick={() => setReplyTo(message)}>Reply</button> : null}
            </article>
          )) : <EmptyState title="No messages yet" message="Use this conversation to ask questions about the task." />}
        </div>
      ) : null}
      {replyTo ? (
        <div className="studio-reply-preview">
          <span><strong>Replying to {replyTo.senderName}</strong> {replyTo.content}</span>
          <button type="button" onClick={() => setReplyTo(null)} aria-label="Cancel reply">Close</button>
        </div>
      ) : null}
      <form className="studio-message-composer" onSubmit={send}>
        <input value={content} onChange={(event) => setContent(event.target.value)} placeholder="Write a message..." />
        <button type="submit" disabled={sending}>{sending ? 'Sending...' : 'Send'}</button>
      </form>
      {sendError ? <p className="studio-feedback studio-feedback--error">{sendError}</p> : null}
    </section>
  );
}

function TaskWorkspace({ task, initialTab = 'overview', onBack, onAction, onSubmitted, busy, actionError }) {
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
      .catch((requestError) => setSubmissionError(requestError.message || 'Unable to load file categories.'));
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
      setSubmissionError('Choose at least one completed file.');
      return;
    }
    if (submission.files.some((item) => !item.categoryId)) {
      setSubmissionError('Choose a category for every file.');
      return;
    }
    const usesOtherCategory = submission.files.some((item) => categories.find((category) => String(category.id) === String(item.categoryId))?.code === 'OTHER');
    if (usesOtherCategory && !submission.otherExplanation.trim()) {
      setSubmissionError('Explain the files assigned to the Other category.');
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
      setSubmissionMessage('Files uploaded and submitted for Studio Admin review.');
      setDetail((current) => ({ ...current, status: 'ready_for_review', updatedAt: new Date().toISOString() }));
      await onSubmitted();
    } catch (requestError) {
      setSubmissionError(requestError.message || 'Unable to submit files. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="studio-drawer portal-panel">
      <div className="studio-task-workspace">
      <button type="button" className="text-button" onClick={onBack}>Back to My Tasks</button>
      <header className="studio-task-workspace__header">
        <div>
          <p className="eyebrow">{formatTaskNumber(currentTask)}</p>
          <h2>{currentTask.title}</h2>
          <div className="studio-task-workspace__badges"><StatusBadge value={currentTask.status} /><span className={`studio-priority studio-priority--${currentTask.priority || 'medium'}`}>{formatLabel(currentTask.priority)}</span><span>Due {formatDue(currentTask.deadline)}</span></div>
        </div>
        <div className="studio-task-workspace__actions">
          {['assigned', 'pending'].includes(currentTask.status) ? <button className="primary-button" type="button" disabled={busy} onClick={() => onAction(currentTask.id, 'in_progress')}>Start Task</button> : null}
          {['in_progress', 'changes_requested'].includes(currentTask.status) ? <button className="primary-button" type="button" disabled={busy} onClick={() => setActiveTab('submission')}>{currentTask.status === 'changes_requested' ? 'Resubmit Files' : 'Submit Files'}</button> : null}
          {actionError ? <p className="studio-feedback studio-feedback--error">{actionError}</p> : null}
        </div>
      </header>
      {loadingDetail ? <LoadingState label="Loading task workspace" /> : null}
      {detailError ? <p className="studio-feedback studio-feedback--error">{detailError}</p> : null}
      <div className="studio-task-workspace__body">
        <main className="portal-panel studio-task-main">
          <nav className="studio-task-tabs" aria-label="Task workspace">
            {['overview', 'files', 'submission', 'activity'].map((tab) => <button key={tab} type="button" className={activeTab === tab ? 'is-active' : ''} onClick={() => setActiveTab(tab)}>{formatLabel(tab)}</button>)}
          </nav>
          {activeTab === 'overview' ? <>
          <section>
            <h3>Instructions</h3>
            <p>{currentTask.instructions || currentTask.description || 'No instructions have been added yet.'}</p>
          </section>
          <section>
            <h3>Checklist</h3>
            <div className="studio-checklist">
              {currentTask.checklist?.length ? currentTask.checklist.map((item) => (
                <label key={item.id}>
                  <input type="checkbox" checked={Boolean(item.isCompleted)} disabled={busyChecklistId === item.id} onChange={() => toggleChecklist(item)} />
                  <span>{item.label}</span>
                </label>
              )) : <p className="studio-empty-note">No checklist items were added to this task.</p>}
            </div>
          </section>
          <section>
            <h3>Progress</h3>
            <div className="studio-progress-bar studio-progress-bar--large"><span style={{ width: `${progress}%` }} /></div>
            <strong>{progress}%</strong>
          </section>
          </> : null}
          {activeTab === 'files' ? (
            <section>
              <h3>Task Files</h3>
              <h4>Submitted delivery files</h4>
              {deliveryFiles.length ? <FileList files={deliveryFiles} /> : <p className="studio-empty-note">No completed delivery files have been submitted.</p>}
              {readyWithoutDeliveryFiles ? <p className="studio-feedback studio-feedback--error">This task was marked ready for review without a delivery file. Open the Submission tab and submit at least one completed file.</p> : null}
              <h4>Reference files</h4>
              {referenceFiles.length ? <FileList files={referenceFiles} /> : <p className="studio-empty-note">No reference files were attached to the assignment.</p>}
              {currentTask.oneDriveFolderUrl ? <a className="secondary-button" href={currentTask.oneDriveFolderUrl} target="_blank" rel="noreferrer">Open task folder</a> : null}
            </section>
          ) : null}
          {activeTab === 'submission' ? (
            <section>
              <h3>Submission</h3>
              <StatusBadge value={currentTask.status} />
              <p>{readyWithoutDeliveryFiles ? 'This task was marked ready without a delivery file. Attach the completed work below to create a valid review submission.' : currentTask.status === 'ready_for_review' ? 'This task has delivery files awaiting Studio Admin review.' : currentTask.status === 'changes_requested' ? 'Review the requested changes in the conversation, attach the revised files, then resubmit.' : 'Attach the completed work before submitting it for review.'}</p>
              {canSubmitFiles ? (
                <form className="studio-form studio-form--compact studio-employee-submission" onSubmit={submitFiles}>
                  <div className="studio-form__grid">
                    <label>
                      <span>Submission type</span>
                      <select required value={submission.submissionType} onChange={(event) => setSubmission((current) => ({ ...current, submissionType: event.target.value }))}>
                        <option value="">Select submission type</option>
                        {submissionTypes.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                      </select>
                    </label>
                    <label>
                      <span>Submission scope</span>
                      <select required value={submission.submissionScope} onChange={(event) => setSubmission((current) => ({ ...current, submissionScope: event.target.value }))}>
                        <option value="single_category">Single Category</option>
                        <option value="multiple_categories">Multiple Categories</option>
                        <option value="complete_event_delivery">Complete Event Delivery</option>
                      </select>
                    </label>
                    <label>
                      <span>Version label</span>
                      <input required value={submission.versionLabel} onChange={(event) => setSubmission((current) => ({ ...current, versionLabel: event.target.value }))} placeholder="For example: Final edit" />
                    </label>
                    <label>
                      <span>Change type</span>
                      <select value={submission.changeType} onChange={(event) => setSubmission((current) => ({ ...current, changeType: event.target.value }))}>
                        <option value="initial_submission">Initial Submission</option>
                        <option value="correction">Correction</option>
                        <option value="retouch">Retouch</option>
                        <option value="replacement">Replacement</option>
                        <option value="revision">Revision</option>
                        <option value="final_version">Final Version</option>
                        <option value="export_version">Export Version</option>
                      </select>
                    </label>
                    <label className="studio-employee-submission__files">
                      <span>Completed files</span>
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
                      <strong>Choose a category for every file</strong>
                      {submission.files.map((item, index) => (
                        <div key={`${item.file.name}-${item.file.lastModified}`} className="studio-file-categorization__row">
                          <span>{item.file.name} <small>({Math.max(1, Math.ceil(item.file.size / 1024))} KB)</small></span>
                          <select required value={item.categoryId} onChange={(event) => setSubmission((current) => ({
                            ...current,
                            files: current.files.map((candidate, candidateIndex) => candidateIndex === index ? { ...candidate, categoryId: event.target.value } : candidate)
                          }))}>
                            <option value="">Choose category</option>
                            {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
                          </select>
                          <button type="button" onClick={() => setSubmission((current) => ({ ...current, files: current.files.filter((_, candidateIndex) => candidateIndex !== index) }))}>Remove</button>
                        </div>
                      ))}
                    </div>
                  ) : null}
                  {submission.files.some((item) => categories.find((category) => String(category.id) === String(item.categoryId))?.code === 'OTHER') ? (
                    <label>
                      <span>Explain the Other category</span>
                      <textarea required value={submission.otherExplanation} onChange={(event) => setSubmission((current) => ({ ...current, otherExplanation: event.target.value }))} />
                    </label>
                  ) : null}
                  <label>
                    <span>Notes for Studio Admin</span>
                    <textarea value={submission.notes} onChange={(event) => setSubmission((current) => ({ ...current, notes: event.target.value }))} placeholder="Describe the completed work or anything the reviewer should check." />
                  </label>
                  <div className="studio-actions">
                    <button className="primary-button" type="submit" disabled={submitting || !categories.length}>{submitting ? `Uploading ${submission.files.length} file${submission.files.length === 1 ? '' : 's'}...` : 'Submit files for review'}</button>
                    {submissionMessage ? <span className="studio-feedback studio-feedback--success">{submissionMessage}</span> : null}
                    {submissionError ? <span className="studio-feedback studio-feedback--error">{submissionError}</span> : null}
                  </div>
                </form>
              ) : <p className="studio-empty-note">Completed and cancelled tasks are read-only.</p>}
            </section>
          ) : null}
          {activeTab === 'activity' ? (
            <section>
              <h3>Activity</h3>
              <dl className="studio-activity-summary">
                <div><dt>Created</dt><dd>{formatDate(currentTask.createdAt)}</dd></div>
                <div><dt>Started</dt><dd>{formatDate(currentTask.startedAt)}</dd></div>
                <div><dt>Completed</dt><dd>{formatDate(currentTask.completedAt)}</dd></div>
                <div><dt>Last updated</dt><dd>{formatDate(currentTask.updatedAt)}</dd></div>
              </dl>
            </section>
          ) : null}
        </main>
        <aside className="portal-panel studio-task-info">
          <h3>Task Information</h3>
          <dl>
            <div><dt>Event</dt><dd>{currentTask.eventName || 'General'}</dd></div>
            <div><dt>Client</dt><dd>{currentTask.clientName || 'No client'}</dd></div>
            <div><dt>Location</dt><dd>{currentTask.location || 'No location'}</dd></div>
            <div><dt>Account Manager</dt><dd>{currentTask.accountManagerName || 'Unassigned'}</dd></div>
            <div><dt>Studio Admin</dt><dd>{currentTask.studioAdminName || 'Unassigned'}</dd></div>
            <div><dt>Employee</dt><dd>{currentTask.assignedEmployeeName || 'Unassigned'}</dd></div>
            <div><dt>Created</dt><dd>{formatDate(currentTask.createdAt)}</dd></div>
            <div><dt>Updated</dt><dd>{formatDate(currentTask.updatedAt)}</dd></div>
          </dl>
        </aside>
      </div>
        {currentTask.sourceRequestId || currentTask.requestId || currentTask.accountManagerRequestId ? <RequestConversation requestId={currentTask.sourceRequestId || currentTask.requestId || currentTask.accountManagerRequestId} /> : <TaskConversation task={currentTask} />}
      </div>
    </section>
  );
}

export function StudioEmployeeTasksPage({ title, config }) {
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

  if (loading) return <LoadingState label={`Loading ${title}`} />;
  if (error) return <EmptyState title="Studio task error" message={error} />;
  if (selectedTask) return <TaskWorkspace task={selectedTask} initialTab={selectedTaskTab} busy={busyTaskId === selectedTask.id} actionError={actionError} onAction={updateStatus} onSubmitted={() => refresh({ silent: true })} onBack={() => setSelectedTaskId(null)} />;

  return (
    <section className="portal-page studio-admin-page studio-task-page">
      <div className="portal-page__intro portal-page__intro--glass studio-task-page__header">
        <div>
          <p className="eyebrow">{config.title}</p>
          <h2>{title}</h2>
          <span className="studio-muted">{currentTasks.length > 1 ? 'Multiple current tasks are in progress.' : recommendedCurrentTask ? `Current focus: ${recommendedCurrentTask.title}` : 'You are all caught up.'}</span>
        </div>
        <button type="button" className="primary-button" disabled={!recommendedCurrentTask && currentTasks.length < 2} onClick={openCurrentTask}>{currentTasks.length > 1 ? 'Current Tasks' : 'Open Current Task'}</button>
      </div>

      <div className="portal-card-grid studio-employee-summary">
        <article className="portal-card"><span>My Active</span><strong>{tasks.filter((task) => activeStatuses.has(task.status)).length}</strong></article>
        <article className="portal-card"><span>Awaiting Review</span><strong>{tasks.filter((task) => task.status === 'ready_for_review').length}</strong></article>
        <article className="portal-card"><span>Changes Requested</span><strong>{tasks.filter((task) => task.status === 'changes_requested').length}</strong></article>
        <article className="portal-card"><span>Completed</span><strong>{tasks.filter((task) => task.status === 'completed').length}</strong></article>
      </div>

      <TaskFilters filters={filters} onChange={setFilters} tasks={tasks} />

      <div className="studio-task-viewbar">
        <div className="studio-segmented">
          {['active', 'completed', 'all'].map((value) => <button key={value} type="button" className={scope === value ? 'is-active' : ''} onClick={() => setScope(value)}>{formatLabel(value)}</button>)}
        </div>
        <div className="studio-segmented">
          {['kanban', 'table', 'deadlines'].map((value) => <button key={value} type="button" className={view === value ? 'is-active' : ''} onClick={() => setView(value)}>{formatLabel(value)}</button>)}
        </div>
      </div>

      {actionError ? <p className="studio-feedback studio-feedback--error">{actionError}</p> : null}

      {!filteredTasks.length ? (
        <EmptyState title="No assigned tasks" message="New Studio assignments will appear here." />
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
