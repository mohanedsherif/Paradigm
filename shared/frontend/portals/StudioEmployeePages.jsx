import { useEffect, useMemo, useState } from 'react';
import { getPortalResource, patchPortalResource, postPortalResource } from '../services/api.js';
import { EmptyState } from '../components/shared/EmptyState.jsx';
import { LoadingState } from '../components/shared/LoadingState.jsx';

function formatLabel(value) {
  return String(value || '').replaceAll('_', ' ') || 'None';
}

function formatStatusLabel(value) {
  if (value === 'completed') return 'Done';
  return formatLabel(value);
}

function formatDate(value) {
  if (!value) return 'No deadline';
  return new Date(value).toLocaleDateString();
}

function formatDateTime(value) {
  if (!value) return 'Not started';
  return new Date(value).toLocaleString();
}

function formatDuration(totalSeconds) {
  const safeSeconds = Math.max(Number(totalSeconds || 0), 0);
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const seconds = safeSeconds % 60;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}

function useStudioTasks() {
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const refresh = () => {
    setLoading(true);
    setError('');

    return getPortalResource('studio/tasks')
      .then((response) => setTasks(response.data || []))
      .catch((requestError) => setError(requestError.message))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    refresh();
  }, []);

  return { tasks, loading, error, refresh };
}

function StudioStatusBadge({ value }) {
  return <span className={`studio-chip studio-chip--${String(value || '').replaceAll('_', '-')}`}>{formatStatusLabel(value)}</span>;
}

function StudioEmployeeSummary({ tasks, now }) {
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);

  const overdue = tasks.filter((task) => (
    task.deadline && new Date(task.deadline) < today && !['completed', 'cancelled'].includes(task.status)
  )).length;

  const cards = [
    ['Assigned', tasks.filter((task) => ['assigned', 'pending'].includes(task.status)).length],
    ['In Progress', tasks.filter((task) => task.status === 'in_progress').length],
    ['Ready For Review', tasks.filter((task) => task.status === 'ready_for_review').length],
    ['Overdue', overdue],
    ['Tracked Time', formatDuration(tasks.reduce((sum, task) => sum + Number(task.trackedSeconds || 0), 0))]
  ];

  return (
    <div className="portal-card-grid studio-employee-summary">
      {cards.map(([label, value]) => (
        <article key={label} className="portal-card">
          <span>{label}</span>
          <strong>{value}</strong>
        </article>
      ))}
    </div>
  );
}

function StudioTaskCard({ task, now, onAction, onOpen }) {
  const elapsed = Number(task.trackedSeconds || 0) + (
    task.isTimerRunning && task.timerStartedAt
      ? Math.max(Math.floor((now - new Date(task.timerStartedAt).getTime()) / 1000), 0)
      : 0
  );

  const overdue = task.deadline && new Date(task.deadline) < new Date(now) && !['completed', 'cancelled'].includes(task.status);

  return (
    <article className={`portal-panel studio-task-card ${task.isTimerRunning ? 'studio-task-card--active' : ''}`}>
      <div className="studio-task-card__header">
        <div>
          <p className="eyebrow">{task.clientName || 'Studio task'} / {task.eventName || 'General'}</p>
          <h3>{task.title}</h3>
          {task.brief ? <p className="studio-task-card__brief">{task.brief}</p> : null}
        </div>
        <StudioStatusBadge value={task.status} />
      </div>

      <div className="studio-task-card__meta studio-task-card__meta--stats">
        <div><span>Deadline</span><strong>{formatDate(task.deadline)}</strong></div>
        <div><span>Priority</span><strong>{formatLabel(task.priority)}</strong></div>
        <div><span>Output</span><strong>{formatLabel(task.requiredOutputType)}</strong></div>
        <div><span>Timer</span><strong>{formatDuration(elapsed)}</strong></div>
      </div>

      {task.description ? <p>{task.description}</p> : null}

      <div className="studio-task-card__progress">
        <div>
          <span>Progress</span>
          <strong>{task.progressPercentage || 0}%</strong>
        </div>
        <div className="studio-progress-bar">
          <span style={{ width: `${Math.min(Math.max(task.progressPercentage || 0, 0), 100)}%` }} />
        </div>
      </div>

      <div className="studio-task-card__alerts">
        {task.isTimerRunning ? <span className="studio-chip studio-chip--in-progress">Timer running</span> : null}
        {overdue ? <span className="studio-chip studio-chip--changes-requested">Overdue</span> : null}
        {task.currentVersionLabel ? <span className="studio-chip studio-chip--deadline-no-deadline">{task.currentVersionLabel}</span> : null}
      </div>

      <div className="studio-task-card__actions">
        {task.status !== 'in_progress' && !['completed', 'ready_for_review', 'cancelled'].includes(task.status) ? (
          <button type="button" className="primary-button" onClick={() => onAction(task.id, 'in_progress')}>Start task</button>
        ) : null}
        {task.status === 'in_progress' ? (
          <button type="button" className="secondary-button" onClick={() => onAction(task.id, 'assigned')}>Pause</button>
        ) : null}
        {['in_progress', 'changes_requested'].includes(task.status) ? (
          <button type="button" className="secondary-button" onClick={() => onAction(task.id, 'ready_for_review')}>Submit for review</button>
        ) : null}
        {task.status === 'ready_for_review' ? (
          <button type="button" className="secondary-button" onClick={() => onAction(task.id, 'in_progress')}>Resume fixes</button>
        ) : null}
        {task.status !== 'completed' ? (
          <button type="button" className="secondary-button" onClick={() => onAction(task.id, 'completed')}>Mark done</button>
        ) : null}
        <button type="button" className="ghost-button" onClick={() => onOpen(task)}>View details</button>
      </div>
    </article>
  );
}

function createReviewFile() {
  return {
    fileName: '',
    fileUrl: '',
    fileType: 'design'
  };
}

function StudioTaskDetail({ task, now, onClose, onSubmitted }) {
  const elapsed = Number(task.trackedSeconds || 0) + (
    task.isTimerRunning && task.timerStartedAt
      ? Math.max(Math.floor((now - new Date(task.timerStartedAt).getTime()) / 1000), 0)
      : 0
  );
  const [versionLabel, setVersionLabel] = useState('');
  const [reviewNotes, setReviewNotes] = useState('');
  const [files, setFiles] = useState([createReviewFile()]);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [submitMessage, setSubmitMessage] = useState('');

  function updateFile(index, field, value) {
    setFiles((current) => current.map((file, fileIndex) => (
      fileIndex === index ? { ...file, [field]: value } : file
    )));
  }

  function addFile() {
    setFiles((current) => [...current, createReviewFile()]);
  }

  function removeFile(index) {
    setFiles((current) => current.length === 1 ? [createReviewFile()] : current.filter((_, fileIndex) => fileIndex !== index));
  }

  async function submitForReview(event) {
    event.preventDefault();
    setSubmitting(true);
    setSubmitError('');
    setSubmitMessage('');

    try {
      const payloadFiles = files
        .map((file) => ({
          fileName: String(file.fileName || '').trim(),
          fileUrl: String(file.fileUrl || '').trim(),
          fileType: String(file.fileType || 'design').trim()
        }))
        .filter((file) => file.fileName && file.fileUrl);

      if (!payloadFiles.length) {
        throw new Error('Add at least one media or design link before sending to admin review.');
      }

      await postPortalResource(`studio/tasks/${task.id}/versions`, {
        versionLabel: versionLabel.trim() || undefined,
        notes: reviewNotes.trim(),
        files: payloadFiles,
        status: 'ready_for_review'
      });
      setSubmitMessage('Design/media sent to admin review successfully.');
      setVersionLabel('');
      setReviewNotes('');
      setFiles([createReviewFile()]);
      await onSubmitted(task.id);
    } catch (requestError) {
      setSubmitError(requestError.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="studio-drawer portal-panel">
      <div className="studio-drawer__header">
        <div>
          <p className="eyebrow">Task detail</p>
          <h3>{task.title}</h3>
        </div>
        <button type="button" className="text-button" onClick={onClose}>Close</button>
      </div>

      <div className="studio-task-detail-grid">
        <div className="portal-card">
          <span>Status</span>
          <strong>{formatStatusLabel(task.status)}</strong>
          <p>{task.currentVersionLabel}</p>
        </div>
        <div className="portal-card">
          <span>Tracked Time</span>
          <strong>{formatDuration(elapsed)}</strong>
          <p>Started: {formatDateTime(task.startedAt)}</p>
        </div>
        <div className="portal-card">
          <span>Deadline</span>
          <strong>{formatDate(task.deadline)}</strong>
          <p>Done: {formatDateTime(task.completedAt)}</p>
        </div>
      </div>

      <div className="studio-task-detail-copy">
        <div>
          <strong>Description</strong>
          <p>{task.description || 'No description yet.'}</p>
        </div>
        <div>
          <strong>Notes</strong>
          <p>{task.notes || 'No notes yet.'}</p>
        </div>
        <div>
          <strong>Reference files</strong>
          {task.referenceFiles?.length ? (
            <div className="studio-version-list">
              {task.referenceFiles.map((file, index) => (
                <a key={`${file.fileName}-${index}`} className="studio-version-card" href={file.fileUrl} target="_blank" rel="noreferrer">
                  <strong>{file.fileName}</strong>
                  <span>{file.fileType || 'file'}</span>
                </a>
              ))}
            </div>
          ) : (
            <p>No reference files attached.</p>
          )}
        </div>
        <div>
          <strong>Submitted versions</strong>
          {task.versions?.length ? (
            <div className="studio-version-list">
              {task.versions.map((version) => (
                <article key={version.id} className="studio-version-card">
                  <strong>{version.versionLabel}</strong>
                  <span>{formatLabel(version.status)}</span>
                  <span>{version.notes || 'No notes added.'}</span>
                </article>
              ))}
            </div>
          ) : (
            <p>No review submissions yet.</p>
          )}
        </div>
      </div>

      <form className="studio-mini-form" onSubmit={submitForReview}>
        <div className="studio-drawer__header">
          <div>
            <p className="eyebrow">Send To Admin</p>
            <h3>Submit design or media for review</h3>
          </div>
        </div>

        <div className="studio-form__grid">
          <label>
            <span>Version label</span>
            <input value={versionLabel} onChange={(event) => setVersionLabel(event.target.value)} placeholder="Version 1 / Reel draft / Final album draft" />
          </label>
          <label>
            <span>Review notes</span>
            <input value={reviewNotes} onChange={(event) => setReviewNotes(event.target.value)} placeholder="Explain what you uploaded for admin review" />
          </label>
        </div>

        <div className="studio-review-list">
          {files.map((file, index) => (
            <div key={index} className="studio-review-file">
              <div className="studio-form__grid">
                <label>
                  <span>File name</span>
                  <input value={file.fileName} onChange={(event) => updateFile(index, 'fileName', event.target.value)} placeholder="cover-design.jpg" />
                </label>
                <label>
                  <span>File type</span>
                  <input value={file.fileType} onChange={(event) => updateFile(index, 'fileType', event.target.value)} placeholder="design, photo, video, pdf" />
                </label>
              </div>
              <label>
                <span>File URL</span>
                <input value={file.fileUrl} onChange={(event) => updateFile(index, 'fileUrl', event.target.value)} placeholder="https://..." />
              </label>
              <div className="studio-actions">
                <button type="button" onClick={() => removeFile(index)}>Remove</button>
              </div>
            </div>
          ))}
        </div>

        <div className="studio-actions">
          <button type="button" onClick={addFile}>Add another file</button>
          <button className="primary-button" type="submit" disabled={submitting}>{submitting ? 'Sending...' : 'Send to admin review'}</button>
        </div>
        {submitMessage ? <p className="studio-feedback studio-feedback--success">{submitMessage}</p> : null}
        {submitError ? <p className="studio-feedback studio-feedback--error">{submitError}</p> : null}
      </form>
    </section>
  );
}

export function StudioEmployeeTasksPage({ title, config }) {
  const { tasks, loading, error, refresh } = useStudioTasks();
  const [selectedTaskId, setSelectedTaskId] = useState(null);
  const [busyTaskId, setBusyTaskId] = useState(null);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const activeTask = useMemo(
    () => tasks.find((task) => task.status === 'in_progress') || null,
    [tasks]
  );
  const selectedTask = useMemo(
    () => tasks.find((task) => String(task.id) === String(selectedTaskId)) || null,
    [selectedTaskId, tasks]
  );

  async function updateTask(taskId, status) {
    setBusyTaskId(taskId);
    try {
      await patchPortalResource(`studio/tasks/${taskId}/status`, { status });
      await refresh();
    } finally {
      setBusyTaskId(null);
    }
  }

  async function refreshSelectedTask(taskId) {
    await refresh();
    setSelectedTaskId(taskId);
  }

  if (loading) return <LoadingState label={`Loading ${title}`} />;
  if (error) return <EmptyState title="Studio task error" message={error} />;

  return (
    <section className="portal-page studio-admin-page">
      <div className="portal-page__intro portal-page__intro--glass">
        <p className="eyebrow">{config.title}</p>
        <h2>{title}</h2>
        <span className="studio-muted">
          {activeTask ? `Active now: ${activeTask.title}` : 'Pick a task, start it, and the timer runs until you finish or pause.'}
        </span>
      </div>

      <StudioEmployeeSummary tasks={tasks} now={now} />

      <div className="studio-workspace">
        {!tasks.length ? (
          <EmptyState title="No studio tasks assigned" message="New assignments from Studio Admin will appear here with deadlines, notes, and reference files." />
        ) : (
          tasks.map((task) => (
            <div key={task.id} className={busyTaskId === task.id ? 'studio-task-card-shell studio-task-card-shell--busy' : 'studio-task-card-shell'}>
              <StudioTaskCard task={task} now={now} onAction={updateTask} onOpen={(selected) => setSelectedTaskId(selected.id)} />
            </div>
          ))
        )}
      </div>

      {selectedTask ? <StudioTaskDetail task={selectedTask} now={now} onSubmitted={refreshSelectedTask} onClose={() => setSelectedTaskId(null)} /> : null}
    </section>
  );
}
