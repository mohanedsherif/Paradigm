import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getPortalDashboard, getPortalResource, patchPortalResource, postPortalResource, putPortalResource, resolveApiAssetUrl } from '../services/api.js';
import { EmptyState } from '../components/shared/EmptyState.jsx';
import { LoadingState } from '../components/shared/LoadingState.jsx';
import { useAuth } from '../auth/AuthProvider.jsx';

function formatLabel(value) {
  return String(value || '').replaceAll('_', ' ') || 'None';
}

function formatDate(value) {
  if (!value) return 'No date';
  return new Date(value).toLocaleDateString();
}

function formatDateTime(value) {
  if (!value) return 'Not recorded';
  return new Date(value).toLocaleString();
}

function formatFileSize(value) {
  const bytes = Number(value || 0);
  if (!bytes) return '';
  if (bytes < 1024 * 1024) return `${Math.ceil(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function StatusChip({ value }) {
  return <span className={`studio-chip studio-chip--${String(value || 'open').replaceAll('_', '-')}`}>{formatLabel(value)}</span>;
}

function isImageFile(file) {
  const type = String(file?.fileType || file?.type || '').toLowerCase();
  const url = String(file?.fileUrl || file?.url || '').toLowerCase();
  return type.startsWith('image/') || /\.(png|jpe?g|gif|webp|svg)(?:[?#]|$)/.test(url) || url.startsWith('data:image/');
}

function withOriginalExtension(originalName, requestedName) {
  const cleanName = String(requestedName || '').trim();
  if (!cleanName) return String(originalName || 'upload');
  const originalExtension = String(originalName || '').match(/(\.[^.\\/]+)$/)?.[1] || '';
  const hasExtension = /\.[^.\\/]+$/.test(cleanName);
  return hasExtension || !originalExtension ? cleanName : `${cleanName}${originalExtension}`;
}

function SubmittedWorkPanel({ submissions, loading, error, readOnly }) {
  if (loading) return <LoadingState label="Loading submitted work" />;
  if (error) return <EmptyState title="Unable to load submitted work" message={error} />;
  if (!submissions.length) {
    return readOnly
      ? <EmptyState title="No submitted work found" message="This completed task does not have a submission record yet." />
      : null;
  }

  return (
    <section className="portal-panel studio-submitted-work">
      <div className="section-intro">
        <p className="eyebrow">Submitted work</p>
        <h3>{readOnly ? 'Completed submission' : 'Previous submissions'}</h3>
        <p>{readOnly ? 'This task is completed, so the submitted files are read-only.' : 'Files already submitted for this task.'}</p>
      </div>
      <div className="studio-version-list">
        {submissions.map((submission) => (
          <article key={submission.id} className="studio-version-card">
            <strong>{submission.versionLabel || submission.submissionNumber || 'Submission'}</strong>
            <span>{formatLabel(submission.status)} / {formatDateTime(submission.submittedAt || submission.createdAt)}</span>
            {submission.notes ? <p>{submission.notes}</p> : null}
            {submission.categories?.length ? <small>{submission.categories.map((item) => item.category?.name || item.categoryId).filter(Boolean).join(', ')}</small> : null}
            <div className="studio-submitted-work__files">
              {(submission.files || []).map((file) => (
                <div key={file.id || file.generatedFileName || file.fileName} className="studio-submitted-work__file">
                  <span>
                    <strong>{file.originalFileName || file.fileName || file.generatedFileName}</strong>
                    <small>{[formatFileSize(file.fileSize), formatLabel(file.uploadStatus)].filter(Boolean).join(' / ')}</small>
                  </span>
                  {file.oneDrivePath ? <bdi>{file.oneDrivePath}</bdi> : null}
                </div>
              ))}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

function readSubmissionFiles(files) {
  return Promise.all(Array.from(files || []).map((file) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({
      fileName: file.name,
      fileType: file.type || 'application/octet-stream',
      fileSize: file.size,
      fileUrl: reader.result
    });
    reader.onerror = () => reject(new Error(`Unable to read ${file.name}.`));
    reader.readAsDataURL(file);
  })));
}

function chunkDataUrl(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer);
  const parts = [];
  for (let offset = 0; offset < bytes.length; offset += 32_768) {
    parts.push(String.fromCharCode(...bytes.subarray(offset, offset + 32_768)));
  }
  return `data:application/octet-stream;base64,${window.btoa(parts.join(''))}`;
}

function isVideoUploadFile(file) {
  return String(file?.type || '').startsWith('video/') || /\.(mp4|mov|webm)$/i.test(String(file?.name || ''));
}

function normalizeUploadBatchDisplay(batch) {
  const oneDriveStatus = batch.oneDriveSyncStatus || '';
  const localOnly = ['registered', 'not_uploaded'].includes(oneDriveStatus);

  if (!localOnly) {
    return {
      status: batch.status,
      oneDriveStatus,
      progress: batch.progress || 0,
      retryEnabled: ['failed', 'completed_with_errors'].includes(batch.status)
    };
  }

  return {
    status: 'registered_locally',
    oneDriveStatus: 'not_uploaded',
    progress: 0,
    retryEnabled: false
  };
}

function useStudioResource(endpoint, initialValue) {
  const [data, setData] = useState(initialValue);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const refresh = () => {
    setLoading(true);
    setError('');
    return getPortalResource(endpoint)
      .then((response) => setData(response.data ?? initialValue))
      .catch((requestError) => setError(requestError.message))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    refresh();
  }, [endpoint]);

  return { data, loading, error, refresh };
}

function Panel({ eyebrow, title, children, actions }) {
  return (
    <section className="portal-panel studio-portal-panel">
      <div className="studio-drawer__header">
        <div>
          {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
          <h3>{title}</h3>
        </div>
        {actions ? <div className="studio-actions">{actions}</div> : null}
      </div>
      {children}
    </section>
  );
}

function SummaryGrid({ cards }) {
  return (
    <div className="studio-summary-grid">
      {cards.map((card) => (
        <article key={card.label} className="portal-card">
          <span>{card.label}</span>
          <strong>{card.value}</strong>
          {card.note ? <p>{card.note}</p> : null}
        </article>
      ))}
    </div>
  );
}

function StudioDashboardPage() {
  const [dashboard, setDashboard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    getPortalDashboard('studio')
      .then((response) => setDashboard(response.data))
      .catch((requestError) => setError(requestError.message))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <LoadingState label="Loading Studio dashboard" />;
  if (error) return <EmptyState title="Unable to load Studio dashboard" message={error} />;

  const summary = dashboard.summary || {};
  const cards = [
    ['Assigned events', summary.assignedEvents],
    ['Active tasks', summary.activeTasks],
    ['Media waiting', summary.mediaWaitingForProcessing],
    ['Review queue', summary.packagesWaitingForReview],
    ['Revision requests', summary.revisionRequests],
    ['Upcoming deadlines', summary.upcomingDeadlines],
    ['Overdue tasks', summary.overdueTasks],
    ['Completed this month', summary.completedThisMonth],
    ['OneDrive issues', summary.oneDriveSyncProblems],
    ['Failed uploads', summary.failedUploads]
  ].map(([label, value]) => ({ label, value: value ?? 0 }));

  return (
    <section className="studio-workspace studio-portal">
      <section className="studio-command-hero">
        <div>
          <p className="eyebrow">Studio Department</p>
          <h3>{dashboard.scope === 'department' ? 'Department command center' : 'My production cockpit'}</h3>
          <p className="studio-muted">Track raw arrivals, active edits, review queues, publishing handoffs, and upload health from one protected workspace.</p>
        </div>
        <div className="studio-command-hero__stats">
          {cards.slice(0, 4).map((card) => (
            <article key={card.label} className="studio-command-stat">
              <span>{card.label}</span>
              <strong>{card.value}</strong>
            </article>
          ))}
        </div>
      </section>

      <SummaryGrid cards={cards} />

      <div className="studio-two-column">
        <Panel eyebrow="Work" title="My active tasks">
          <div className="studio-compact-list">
            {(dashboard.activeTasks || []).map((task) => (
              <article key={task.id} className="studio-list-card">
                <strong>{task.title}</strong>
                <span>{task.clientName || task.department} / {formatDate(task.dueDate || task.deadline)}</span>
                <StatusChip value={task.status} />
              </article>
            ))}
          </div>
        </Panel>
        <Panel eyebrow="Review" title="Packages awaiting review">
          <div className="studio-compact-list">
            {(dashboard.packagesAwaitingReview || []).map((item) => (
              <article key={item.id} className="studio-list-card">
                <strong>{item.name}</strong>
                <span>{item.clientName || item.clientId} / {formatDate(item.deadline)}</span>
                <StatusChip value={item.status} />
              </article>
            ))}
          </div>
        </Panel>
        <Panel eyebrow="Uploads" title="Upload and processing activity">
          <div className="studio-compact-list">
            {(dashboard.uploadActivity || []).map((batch) => (
              <article key={batch.id} className="studio-list-card">
                <strong>{batch.name}</strong>
                <span>{batch.completedFiles || 0}/{batch.totalFiles || 0} files / {batch.oneDriveSyncStatus}</span>
                <StatusChip value={batch.status} />
              </article>
            ))}
          </div>
        </Panel>
        <Panel eyebrow="Deadlines" title="Upcoming deadlines">
          <div className="studio-compact-list">
            {(dashboard.upcomingDeadlines || []).map((task) => (
              <article key={task.id} className="studio-list-card">
                <strong>{task.title}</strong>
                <span>{formatDate(task.dueDate || task.deadline)}</span>
                <StatusChip value={task.priority} />
              </article>
            ))}
          </div>
        </Panel>
      </div>
    </section>
  );
}

function StudioTasksPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { data: tasks, loading, error, refresh } = useStudioResource('studio/tasks', []);
  const { data: eventAreaCategories } = useStudioResource('studio/event-area-categories', []);
  const [view, setView] = useState('kanban');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [selectedTaskId, setSelectedTaskId] = useState(null);
  const [submission, setSubmission] = useState({ submissionType: '', submissionScope: 'single_category', categoryIds: [], versionLabel: '', changeType: 'initial_submission', notes: '', files: [], idempotencyKey: '' });
  const [submitting, setSubmitting] = useState(false);
  const [submissionError, setSubmissionError] = useState('');
  const [submissionMessage, setSubmissionMessage] = useState('');
  const [submissionResult, setSubmissionResult] = useState(null);
  const [submittedWork, setSubmittedWork] = useState([]);
  const [submittedWorkLoading, setSubmittedWorkLoading] = useState(false);
  const [submittedWorkError, setSubmittedWorkError] = useState('');
  const [destinations, setDestinations] = useState([]);
  const [referencePreview, setReferencePreview] = useState(null);
  const submissionFormRef = useRef(null);
  const [scrollToSubmission, setScrollToSubmission] = useState(false);

  const rows = useMemo(() => tasks.filter((task) => (
    (!query || [task.title, task.clientName, task.eventName, task.description].some((value) => String(value || '').toLowerCase().includes(query.toLowerCase())))
    && (!status || task.status === status)
  )), [tasks, query, status]);

  function openTask(taskId, options = {}) {
    setSelectedTaskId(taskId);
    setScrollToSubmission(Boolean(options.scrollToSubmission));
    setSubmission({ submissionType: '', submissionScope: 'single_category', categoryIds: [], versionLabel: '', changeType: 'initial_submission', notes: '', files: [], idempotencyKey: '' });
    setSubmissionError('');
    setSubmissionMessage('');
    setSubmissionResult(null);
  }

  async function submitDeliverable(event) {
    event.preventDefault();
    if (!selectedTask) return;
    if (!submission.files.length) {
      setSubmissionError('Attach at least one completed image, video, or file before submitting for review.');
      return;
    }

    setSubmitting(true);
    setSubmissionError('');
    setSubmissionMessage('');
    setSubmissionResult(null);
    try {
      if (!submission.submissionType || !submission.categoryIds.length || submission.files.some((file) => !file.categoryId)) {
        setSubmissionError('Choose a submission type and primary category for every file before submitting.');
        return;
      }
      const uploads = await readSubmissionFiles(submission.files.map((item) => item.file));
      const idempotencyKey = submission.idempotencyKey || window.crypto.randomUUID();
      setSubmission((current) => ({ ...current, idempotencyKey }));
      const result = await postPortalResource(`studio/tasks/${selectedTask.id}/submissions`, {
        ...submission,
        idempotencyKey,
        versionLabel: submission.versionLabel.trim(),
        notes: submission.notes.trim(),
        files: uploads.map((file, index) => ({
          ...file,
          fileName: withOriginalExtension(file.fileName, submission.files[index].storedFileName),
          categoryId: submission.files[index].categoryId
        }))
      });
      setSubmissionResult(result?.data || result || null);
      setSubmission((current) => ({ ...current, files: [], idempotencyKey: '' }));
      setSubmissionMessage('Work submitted to Studio Admin for review.');
      await refresh();
    } catch (requestError) {
      setSubmissionError(requestError.message || 'Unable to submit work. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  const selectedTask = tasks.find((task) => String(task.id) === String(selectedTaskId)) || null;
  const selectedTaskReadOnly = ['approved', 'completed', 'cancelled'].includes(selectedTask?.status);
  const canSubmit = !selectedTask
    || user?.role === 'studio_admin'
    || String(selectedTask.assignedTo ?? selectedTask.assigneeUserId ?? '') === String(user?.id ?? '');
  const versionLabelSuggestionKeys = {
    media_selection: ['initialMediaSelection', 'finalEventSelection', 'completeEventSelection'],
    edited_images: ['editedImagesV1', 'finalImageEdit', 'retouchedEventImages'],
    edited_videos: ['editedVideoV1', 'finalVideoExport', 'eventHighlightEdit'],
    metadata_completed: ['metadataCorrection', 'metadataCompletion', 'metadataRevision'],
    pr_package_draft: ['prPackageDraft', 'prShortlistDraft', 'studioReviewPackage'],
    pr_package_revision: ['accountManagerRevision', 'prPackageRevision', 'revisedMediaPackage'],
    final_export: ['finalDelivery', 'finalEventExport', 'approvedFinalFiles'],
    contact_sheet: ['eventContactSheet', 'mediaSelectionContactSheet'],
    event_documents: ['eventDocuments', 'deliveryDocumentation'],
    other: ['studioWorkSubmission']
  }[submission.submissionType] || ['finalPodiumSelection', 'completeEventSelection', 'accountManagerRevision'];
  const versionLabelSuggestions = versionLabelSuggestionKeys.map((key) => t(`studio.tasks.submission.versionSuggestions.${key}`));

  useEffect(() => {
    if (!selectedTask || !scrollToSubmission) return;
    const frame = window.requestAnimationFrame(() => {
      submissionFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setScrollToSubmission(false);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [selectedTask, scrollToSubmission]);

  useEffect(() => {
    if (!selectedTask) {
      setSubmittedWork([]);
      setSubmittedWorkError('');
      return undefined;
    }

    let cancelled = false;
    setSubmittedWorkLoading(true);
    setSubmittedWorkError('');

    getPortalResource(`studio/tasks/${selectedTask.id}/submissions`, { forceRefresh: true })
      .then((response) => Promise.all((response.data || []).map((item) => (
        getPortalResource(`studio/submissions/${item.id}`, { forceRefresh: true }).then((detailResponse) => detailResponse.data || detailResponse)
      ))))
      .then((submissions) => {
        if (!cancelled) {
          setSubmittedWork(submissions.sort((left, right) => String(right.submittedAt || right.createdAt || '').localeCompare(String(left.submittedAt || left.createdAt || ''))));
        }
      })
      .catch((requestError) => {
        if (!cancelled) setSubmittedWorkError(requestError.message || 'Unable to load submitted work.');
      })
      .finally(() => {
        if (!cancelled) setSubmittedWorkLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedTask?.id]);

  useEffect(() => {
    if (!selectedTask || !submission.categoryIds.length) {
      setDestinations([]);
      return undefined;
    }
    let cancelled = false;
    const categoryIds = submission.categoryIds.join(',');
    getPortalResource(`studio/tasks/${selectedTask.id}/submissions/destination-preview?submissionType=${encodeURIComponent(submission.submissionType || 'edited_images')}&categoryIds=${encodeURIComponent(categoryIds)}`)
      .then((response) => !cancelled && setDestinations(response.data || []))
      .catch(() => !cancelled && setDestinations([]));
    return () => { cancelled = true; };
  }, [selectedTask?.id, submission.categoryIds, submission.submissionType]);

  if (loading) return <LoadingState label="Loading Studio tasks" />;
  if (error) return <EmptyState title="Unable to load tasks" message={error} />;

  const statuses = ['assigned', 'in_progress', 'ready_for_review', 'changes_requested', 'completed', 'cancelled'];

  return (
    <section className="studio-workspace studio-portal">
      <div className="studio-toolbar">
        <label>
          <span>Search</span>
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Task, client, event" />
        </label>
        <label>
          <span>Status</span>
          <select value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="">All statuses</option>
            {statuses.map((item) => <option key={item} value={item}>{formatLabel(item)}</option>)}
          </select>
        </label>
        <div className="studio-view-toggle">
          <button className={view === 'kanban' ? 'primary-button' : ''} type="button" onClick={() => setView('kanban')}>Kanban</button>
          <button className={view === 'table' ? 'primary-button' : ''} type="button" onClick={() => setView('table')}>Table</button>
          <button className={view === 'deadline' ? 'primary-button' : ''} type="button" onClick={() => setView('deadline')}>Deadlines</button>
        </div>
      </div>

      {view === 'kanban' ? (
        <div className="studio-kanban">
          {statuses.slice(0, 5).map((columnStatus) => (
            <section key={columnStatus} className="studio-kanban__column">
              <div className="studio-kanban__column-header">
                <strong>{formatLabel(columnStatus)}</strong>
                <span>{rows.filter((task) => task.status === columnStatus).length}</span>
              </div>
              <div className="studio-kanban__cards">
                {rows.filter((task) => task.status === columnStatus).map((task) => (
                  <article
                    key={task.id}
                    className="studio-kanban-card studio-kanban-card--clickable"
                    role="button"
                    tabIndex={0}
                    onClick={() => openTask(task.id)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        openTask(task.id);
                      }
                    }}
                  >
                    <div className="studio-kanban-card__header">
                      <strong>{task.title}</strong>
                      <StatusChip value={task.priority} />
                    </div>
                    <p>{task.description || task.brief || 'No description added.'}</p>
                    <div className="studio-progress-bar"><span style={{ width: `${task.progressPercentage || 0}%` }} /></div>
                    <div className="studio-row-actions">
                      {!['ready_for_review', 'completed', 'cancelled'].includes(task.status) ? <button type="button" onClick={(event) => { event.stopPropagation(); openTask(task.id, { scrollToSubmission: true }); }}>Done</button> : null}
                    </div>
                  </article>
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : (
        <div className="studio-table-wrap">
          <table className="studio-table">
            <thead><tr><th>Task</th><th>Event</th><th>Priority</th><th>Status</th><th>Due</th><th>Progress</th></tr></thead>
            <tbody>
              {rows
                .sort((a, b) => view === 'deadline' ? String(a.deadline || a.dueDate).localeCompare(String(b.deadline || b.dueDate)) : 0)
                .map((task) => (
                  <tr key={task.id} className="studio-table__row--clickable" onClick={() => openTask(task.id)}>
                    <td><strong>{task.title}</strong><span>{task.assignedEmployee}</span></td>
                    <td>{task.eventName || 'General'}</td>
                    <td><StatusChip value={task.priority} /></td>
                    <td><StatusChip value={task.status} /></td>
                    <td>{formatDate(task.deadline || task.dueDate)}</td>
                    <td>{task.progressPercentage || 0}%</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}

      {selectedTask ? (
        <section className="portal-panel studio-task-viewer">
          <div className="studio-drawer__header">
            <div>
              <p className="eyebrow">Task details</p>
              <h3>{selectedTask.title}</h3>
              <p className="studio-muted">Sent by {selectedTask.assignedByName || 'Studio Manager'}</p>
            </div>
            <button type="button" className="text-button" onClick={() => setSelectedTaskId(null)}>Close</button>
          </div>

          <div className="studio-task-detail-grid">
            <div className="portal-card"><span>Status</span><strong>{formatLabel(selectedTask.status)}</strong></div>
            <div className="portal-card"><span>Deadline</span><strong>{formatDate(selectedTask.deadline || selectedTask.dueDate)}</strong></div>
            <div className="portal-card"><span>Priority</span><strong>{formatLabel(selectedTask.priority)}</strong></div>
            <div className="portal-card"><span>Required output</span><strong>{formatLabel(selectedTask.requiredOutputType)}</strong></div>
          </div>

          <div className="studio-task-detail-copy">
            <div><strong>Brief</strong><p>{selectedTask.brief || 'No brief added.'}</p></div>
            <div><strong>Description</strong><p>{selectedTask.description || 'No description added.'}</p></div>
            <div><strong>Manager notes</strong><p>{selectedTask.notes || 'No notes added.'}</p></div>
          </div>

          <div>
            <strong>Images and files from manager</strong>
            {selectedTask.referenceFiles?.length ? (
              <div className="studio-task-references">
                {selectedTask.referenceFiles.map((file, index) => (
                  <button key={`${file.fileName || 'file'}-${index}`} type="button" className="studio-task-reference" onClick={() => setReferencePreview(file)}>
                    {isImageFile(file) ? <img src={file.fileUrl || file.url} alt={file.fileName || 'Manager reference'} /> : <span className="studio-task-reference__file">{file.fileType || 'File'}</span>}
                    <strong>{file.fileName || `Reference file ${index + 1}`}</strong>
                    <small>{isImageFile(file) ? 'Open preview' : 'Download file'}</small>
                  </button>
                ))}
              </div>
            ) : <p className="studio-muted">No images or files were attached by the manager.</p>}
          </div>

          <SubmittedWorkPanel submissions={submittedWork} loading={submittedWorkLoading} error={submittedWorkError} readOnly={selectedTaskReadOnly} />

          {!selectedTaskReadOnly ? <form ref={submissionFormRef} className="studio-form studio-form--compact portal-panel" onSubmit={submitDeliverable}>
            <div className="section-intro">
              <p className="eyebrow">Employee delivery</p>
              <h3>Submit work for review</h3>
              <p>Attach the completed media or files and leave notes for the Studio Admin. Your submission becomes a new version and moves this task to the review queue.</p>
            </div>
            <div className="studio-form__grid">
              <label>
                <span>Submission type</span>
                <select required value={submission.submissionType} onChange={(event) => setSubmission((current) => ({ ...current, submissionType: event.target.value }))}>
                  <option value="">Select submission type</option>
                  <option value="media_selection">Media Selection</option><option value="edited_images">Edited Images</option><option value="edited_videos">Edited Videos</option>
                  <option value="metadata_completed">Metadata Completed</option><option value="pr_package_draft">PR Package Draft</option><option value="pr_package_revision">PR Package Revision</option>
                  <option value="final_export">Final Export</option><option value="contact_sheet">Contact Sheet</option><option value="event_documents">Event Documents</option><option value="other">Other</option>
                </select>
              </label>
              <label>
                <span>Submission scope</span>
                <select required value={submission.submissionScope} onChange={(event) => setSubmission((current) => ({ ...current, submissionScope: event.target.value }))}>
                  <option value="single_category">Single Category</option><option value="multiple_categories">Multiple Categories</option><option value="complete_event_delivery">Complete Event Delivery</option>
                </select>
              </label>
              <label>
                <span>Version label</span>
                <input required list="studio-version-label-suggestions" value={submission.versionLabel} onChange={(event) => setSubmission((current) => ({ ...current, versionLabel: event.target.value }))} placeholder="Select or type a version label" />
                <datalist id="studio-version-label-suggestions">
                  {versionLabelSuggestions.map((label) => <option key={label} value={label} />)}
                </datalist>
                <small className="studio-muted">Choose a suggested label or enter a custom one.</small>
              </label>
              <label><span>Change type</span><select value={submission.changeType} onChange={(event) => setSubmission((current) => ({ ...current, changeType: event.target.value }))}><option value="initial_submission">Initial Submission</option><option value="correction">Correction</option><option value="retouch">Retouch</option><option value="replacement">Replacement</option><option value="revision">Revision</option><option value="final_version">Final Version</option><option value="export_version">Export Version</option></select></label>
              <label>
                <span>Completed files</span>
                <input type="file" multiple required accept="image/*,video/*,.pdf,.zip,.doc,.docx" onChange={(event) => setSubmission((current) => ({ ...current, files: Array.from(event.target.files || []).map((file) => ({ file, storedFileName: '', categoryId: current.categoryIds[0] || '' })) }))} />
              </label>
            </div>
            <fieldset className="studio-category-selector"><legend>Event Area / Content Category</legend><p className="studio-muted">Select one or more categories. Every uploaded file needs one primary category.</p><div className="studio-category-selector__options">{eventAreaCategories.map((category) => <label key={category.id} className="studio-category-option"><input type="checkbox" checked={submission.categoryIds.includes(String(category.id))} onChange={(event) => setSubmission((current) => { const id = String(category.id); const categoryIds = event.target.checked ? [...current.categoryIds, id] : current.categoryIds.filter((item) => item !== id); return { ...current, categoryIds, files: current.files.map((item) => item.categoryId === id && !event.target.checked ? { ...item, categoryId: categoryIds[0] || '' } : item) }; })} /><span>{category.name}</span></label>)}</div></fieldset>
            {submission.files.length ? <div className="studio-file-categorization"><strong>File categorization</strong>{submission.files.map((item, index) => <div key={`${item.file.name}-${index}`} className="studio-file-categorization__row"><span>{item.file.name} <small>({Math.ceil(item.file.size / 1024)} KB)</small></span><input value={item.storedFileName || ''} onChange={(event) => setSubmission((current) => ({ ...current, files: current.files.map((currentItem, currentIndex) => currentIndex === index ? { ...currentItem, storedFileName: event.target.value } : currentItem) }))} placeholder={`Stored name, e.g. poduim${String(index + 1).padStart(2, '0')}`} aria-label={`Stored file name for ${item.file.name}`} /><select required value={item.categoryId} onChange={(event) => setSubmission((current) => ({ ...current, files: current.files.map((currentItem, currentIndex) => currentIndex === index ? { ...currentItem, categoryId: event.target.value } : currentItem) }))}><option value="">Choose primary category</option>{eventAreaCategories.filter((category) => submission.categoryIds.includes(String(category.id))).map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select><button type="button" onClick={() => setSubmission((current) => ({ ...current, files: current.files.filter((_, currentIndex) => currentIndex !== index) }))}>Remove</button></div>)}</div> : null}
            {destinations.length ? <section className="studio-destination-preview"><strong>OneDrive destination preview</strong>{destinations.map((destination) => <p key={destination.categoryId}><b>{destination.category}:</b> {destination.path}</p>)}</section> : null}
            <label>
              <span>Submission notes</span>
              <textarea value={submission.notes} onChange={(event) => setSubmission((current) => ({ ...current, notes: event.target.value }))} placeholder="Describe the completed work, editing choices, missing items, categories included and anything the reviewer should verify." />
            </label>
            <div className="studio-actions">
              <button className="primary-button" type="submit" disabled={submitting || !canSubmit}>{t(submitting ? 'studio.tasks.submission.submitting' : 'studio.tasks.submission.submit')}</button>
              {!canSubmit ? <span className="studio-feedback studio-feedback--warning">{t('studio.tasks.submission.notAssigned')}</span> : null}
              {submitting ? <span className="studio-feedback studio-upload-progress"><span className="studio-upload-progress__bar" aria-hidden="true" /><span>{t('studio.tasks.submission.uploadingFiles', { count: submission.files.length })}</span></span> : null}
              {submissionMessage ? <span className="studio-feedback studio-feedback--success">{submissionMessage}</span> : null}
              {submissionError ? <span className="studio-feedback studio-feedback--error">{submissionError}</span> : null}
            </div>
            {submissionResult?.files?.length ? (
              <div className="studio-upload-results">
                <strong>{t('studio.tasks.submission.uploadResultsTitle')}</strong>
                <ul>
                  {submissionResult.files.map((file, index) => {
                    const done = file.uploadStatus === 'completed';
                    return (
                      <li key={`${file.generatedFileName || file.fileName || 'file'}-${index}`} className={done ? 'is-done' : 'is-failed'}>
                        <span className="studio-upload-results__status" aria-hidden="true">{done ? '✓' : '✕'}</span>
                        <span className="studio-upload-results__name">{file.originalFileName || file.fileName}</span>
                        <span className="studio-upload-results__meta">{done ? <bdi>{file.oneDrivePath}</bdi> : t('studio.tasks.submission.fileFailed')}</span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : null}
          </form> : null}
        </section>
      ) : null}

      {referencePreview ? (
        <div className="studio-reference-preview" role="dialog" aria-modal="true" aria-label={`Preview ${referencePreview.fileName || 'manager reference'}`} onClick={() => setReferencePreview(null)}>
          <div className="studio-reference-preview__content" onClick={(event) => event.stopPropagation()}>
            <div><strong>{referencePreview.fileName || 'Manager reference'}</strong><button type="button" onClick={() => setReferencePreview(null)}>Close</button></div>
            {isImageFile(referencePreview) ? <img src={referencePreview.fileUrl || referencePreview.url} alt={referencePreview.fileName || 'Manager reference'} /> : <a className="primary-button" href={referencePreview.fileUrl || referencePreview.url} download={referencePreview.fileName || true}>Download file</a>}
          </div>
        </div>
      ) : null}
    </section>
  );
}

function StudioMediaPage({ mode = 'library' }) {
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const mediaEndpoint = useMemo(() => {
    if (mode !== 'library') return mode === 'archive' ? 'studio/archive' : 'studio/trash';
    const query = debouncedSearch.trim();
    return `studio/media?limit=200${query ? `&search=${encodeURIComponent(query)}` : ''}`;
  }, [debouncedSearch, mode]);
  const { data, loading, error, refresh } = useStudioResource(
    mediaEndpoint,
    mode === 'library' ? { assets: [], pagination: {} } : []
  );
  const [selected, setSelected] = useState(null);
  const assets = Array.isArray(data) ? data : data.assets || [];
  const normalizedSearch = search.trim().toLowerCase();
  const rows = assets.filter((asset) => !normalizedSearch || [asset.originalFileName, asset.clientName, asset.eventName, asset.photographer]
    .some((value) => String(value || '').toLowerCase().includes(normalizedSearch)));

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search), 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  async function archive(asset) {
    if (!window.confirm(`Archive ${asset.originalFileName}?`)) return;
    await postPortalResource(`studio/media/${asset.id}/archive`, { reason: 'Archived from Studio portal' });
    await refresh();
  }

  async function restore(asset) {
    await postPortalResource(`studio/media/${asset.id}/restore`);
    await refresh();
  }

  if (loading && !search) return <LoadingState label="Loading media library" />;
  if (error && !search) return <EmptyState title="Unable to load media" message={error} />;

  return (
    <section className="studio-workspace studio-portal">
      <div className="studio-toolbar">
        <label>
          <span>Search</span>
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="File, event, photographer" />
        </label>
        <div className="studio-queue-health">
          <span>{loading ? 'Searching...' : `${rows.length} visible`}</span>
          {data.pagination ? <span>{data.pagination.total || rows.length} total</span> : null}
        </div>
      </div>
      {error ? <EmptyState title="Unable to search media" message={error} /> : null}
      {!loading && !error && !rows.length ? <EmptyState title="No media found" message={search ? `No media matches "${search}".` : 'No media is available.'} /> : null}
      <div className="studio-media-grid studio-media-grid--library" aria-busy={loading}>
        {rows.map((asset) => (
          <article key={asset.id} className="studio-media-card">
            <button className="studio-media-card__preview" type="button" onClick={() => setSelected(asset)}>
              {asset.previewUrl && asset.mediaType === 'image' ? <img src={resolveApiAssetUrl(asset.previewUrl)} alt={asset.originalFileName} loading="lazy" /> : null}
              {asset.previewUrl && asset.mediaType === 'video' ? <video src={resolveApiAssetUrl(asset.previewUrl)} muted preload="metadata" /> : null}
              {!asset.previewUrl ? <span>{asset.mediaType === 'video' ? 'Video' : 'Image'} preview unavailable</span> : null}
            </button>
            <strong>{asset.originalFileName}</strong>
            <span>{asset.clientName} / {asset.eventName}</span>
            {asset.categoryName ? <span>{asset.categoryName}</span> : null}
            <div className="studio-card-row">
              <StatusChip value={asset.processingStatus} />
              <StatusChip value={asset.approvalStatus} />
            </div>
            <div className="studio-row-actions">
              {mode === 'library' ? <button type="button" onClick={() => setSelected(asset)}>Preview</button> : null}
              {mode === 'library' ? <button type="button" onClick={() => archive(asset)} aria-label={`Save ${asset.originalFileName} to Archive`}>♡ Save to Archive</button> : null}
              {mode === 'archive' ? <button type="button" onClick={() => setSelected(asset)}>Preview</button> : null}
              {mode === 'archive' ? <button type="button" onClick={() => restore(asset)}>Restore to Media Library</button> : null}
            </div>
          </article>
        ))}
      </div>
      {selected ? <MediaDetail asset={selected} onClose={() => setSelected(null)} onRefresh={refresh} /> : null}
    </section>
  );
}

function MediaDetail({ asset, onClose, onRefresh }) {
  const [caption, setCaption] = useState(asset.metadata?.find((item) => item.fieldKey === 'caption')?.fieldValue || '');
  const [message, setMessage] = useState('');
  const [versionForm, setVersionForm] = useState({
    fileName: asset.originalFileName.replace(/(\.[^.]+)?$/, '-edit-v2$1'),
    oneDriveDriveId: '',
    oneDriveItemId: '',
    oneDriveParentItemId: ''
  });

  async function saveMetadata() {
    await patchPortalResource(`studio/media/${asset.id}/metadata`, { fields: { caption } });
    setMessage('Metadata saved.');
    await onRefresh();
  }

  async function createVersion() {
    await postPortalResource(`studio/media/${asset.id}/versions`, {
      ...versionForm,
      changeDescription: 'Edited version registered from Studio portal'
    });
    setMessage('New traceable version created.');
    await onRefresh();
  }

  return (
    <aside className="studio-detail-overlay">
      <section className="studio-drawer portal-panel">
        <div className="studio-drawer__header">
          <div>
            <p className="eyebrow">Media detail</p>
            <h3>{asset.originalFileName}</h3>
          </div>
          <button type="button" className="text-button" onClick={onClose}>Close</button>
        </div>
        <div className="studio-detail-preview">
          {asset.previewUrl && asset.mediaType === 'image' ? <img src={resolveApiAssetUrl(asset.previewUrl)} alt={asset.originalFileName} /> : null}
          {asset.previewUrl && asset.mediaType === 'video' ? <video src={resolveApiAssetUrl(asset.previewUrl)} controls preload="metadata" /> : null}
          {!asset.previewUrl ? `${asset.mediaType === 'video' ? 'Video' : 'Image'} preview unavailable` : null}
        </div>
        <div className="studio-plane-properties__grid">
          <div><span>Dimensions</span><strong>{asset.width || '-'} x {asset.height || '-'}</strong></div>
          <div><span>Checksum</span><strong>{String(asset.checksum || '').slice(0, 12)}</strong></div>
          <div><span>OneDrive</span><strong>{asset.oneDriveSyncStatus}</strong></div>
          <div><span>Versions</span><strong>{asset.versions?.length || 0}</strong></div>
        </div>
        <label className="studio-task-editor__field">
          <span>Caption</span>
          <textarea value={caption} onChange={(event) => setCaption(event.target.value)} />
        </label>
        <Panel eyebrow="Versions" title="Version timeline">
          <div className="studio-version-list">
            {(asset.versions || []).map((version) => (
              <article key={version.id} className="studio-version-card">
                <strong>{formatLabel(version.versionType)} #{version.versionNumber}</strong>
                <span>{version.oneDrivePath}</span>
                <StatusChip value={version.approvalStatus} />
              </article>
            ))}
          </div>
          <div className="studio-mini-form">
            <label><span>New version file name</span><input value={versionForm.fileName} onChange={(event) => setVersionForm({ ...versionForm, fileName: event.target.value })} /></label>
            <label><span>OneDrive drive ID</span><input value={versionForm.oneDriveDriveId} onChange={(event) => setVersionForm({ ...versionForm, oneDriveDriveId: event.target.value })} /></label>
            <label><span>OneDrive item ID</span><input value={versionForm.oneDriveItemId} onChange={(event) => setVersionForm({ ...versionForm, oneDriveItemId: event.target.value })} /></label>
            <label><span>OneDrive parent item ID</span><input value={versionForm.oneDriveParentItemId} onChange={(event) => setVersionForm({ ...versionForm, oneDriveParentItemId: event.target.value })} /></label>
          </div>
        </Panel>
        <div className="studio-actions">
          <button className="primary-button" type="button" onClick={saveMetadata}>Save metadata</button>
          <button type="button" onClick={createVersion}>Create edited version</button>
          {message ? <span>{message}</span> : null}
        </div>
      </section>
    </aside>
  );
}

function UploadPage() {
  const { data: events } = useStudioResource('studio/events', []);
  const { data: categories } = useStudioResource('studio/event-area-categories', []);
  const { data: uploads, refresh } = useStudioResource('studio/uploads', []);
  const [form, setForm] = useState({ eventId: '', name: '' });
  const [files, setFiles] = useState([]);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [progress, setProgress] = useState({ completedFiles: 0, totalFiles: 0, currentFile: '', percent: 0 });
  const [idempotencyKey, setIdempotencyKey] = useState('');

  useEffect(() => {
    if (!form.eventId && events?.[0]?.id) setForm((current) => ({ ...current, eventId: events[0].id }));
  }, [events, form.eventId]);

  async function submit(event) {
    event.preventDefault();
    if (!files.length) return;
    if (files.some((item) => !isVideoUploadFile(item.file) && !item.categoryId)) {
      setError('Choose a category for every image. Videos are stored automatically in Event Video.');
      return;
    }
    const otherId = String(categories.find((category) => category.code === 'OTHER')?.id || '');
    if (files.some((item) => String(item.categoryId) === otherId && !item.otherExplanation.trim())) {
      setError('Explain every image assigned to the Other category.');
      return;
    }

    setSubmitting(true);
    setError('');
    setMessage('');
    const uploadKey = idempotencyKey || window.crypto.randomUUID();
    setIdempotencyKey(uploadKey);
    setProgress({ completedFiles: 0, totalFiles: files.length, currentFile: '', percent: 0 });
    try {
      const initializedResponse = await postPortalResource('studio/event-uploads', {
        ...form,
        idempotencyKey: uploadKey,
        files: files.map((item) => ({
          fileName: item.file.name,
          fileType: item.file.type,
          fileSize: item.file.size,
          categoryId: isVideoUploadFile(item.file) ? '' : item.categoryId,
          otherExplanation: item.otherExplanation
        }))
      });
      const initialized = initializedResponse.data || initializedResponse;
      for (let fileIndex = 0; fileIndex < files.length; fileIndex += 1) {
        const local = files[fileIndex].file;
        const remote = initialized.files[fileIndex];
        const chunkSize = Number(remote.chunkSizeBytes || 5 * 1024 * 1024);
        for (let start = Number(remote.bytesUploaded || 0); start < local.size; start += chunkSize) {
          const chunk = local.slice(start, Math.min(start + chunkSize, local.size));
          const chunkResponse = await putPortalResource(`studio/event-uploads/${initialized.batch.id}/files/${remote.id}/chunk`, {
            start,
            total: local.size,
            chunkData: chunkDataUrl(await chunk.arrayBuffer())
          });
          const chunkResult = chunkResponse.data || chunkResponse;
          setProgress({
            completedFiles: fileIndex + (chunkResult.completed ? 1 : 0),
            totalFiles: files.length,
            currentFile: local.name,
            percent: chunkResult.progress || 0
          });
        }
        if (remote.completed || Number(remote.bytesUploaded || 0) >= local.size) {
          setProgress({ completedFiles: fileIndex + 1, totalFiles: files.length, currentFile: local.name, percent: 100 });
        }
      }
      setFiles([]);
      setIdempotencyKey('');
      setMessage(`Upload completed. Images were filed by category and videos were stored in Event Video inside ${initialized.eventFolderPath}.`);
      await refresh();
    } catch (requestError) {
      if (['UPLOAD_SESSION_UNAVAILABLE', 'UPLOAD_SESSION_EXPIRED'].includes(requestError.code)) setIdempotencyKey('');
      setError(requestError.message || 'Unable to upload the selected event media.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="studio-workspace studio-portal">
      <form className="studio-form portal-panel studio-event-upload" onSubmit={submit}>
        <div className="section-intro">
          <p className="eyebrow">Upload Data</p>
          <h3>Upload event images and videos</h3>
          <p>Select an assigned event. Images go into the category you choose; every video goes into an Event Video folder inside that event.</p>
        </div>
        <div className="studio-form__grid">
          <label><span>Event</span><select required value={form.eventId} onChange={(event) => setForm({ ...form, eventId: event.target.value })}><option value="">Choose event</option>{events.map((item) => <option key={item.id} value={item.id}>{item.clientName} / {item.name || item.eventName}</option>)}</select></label>
          <label><span>Upload name</span><input required value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="Example: Event media delivery" /></label>
          <label><span>Images or videos</span><input multiple required type="file" accept="image/*,video/mp4,video/quicktime,video/webm" disabled={submitting} onChange={(event) => { setIdempotencyKey(''); setFiles(Array.from(event.target.files || []).map((file) => ({ file, categoryId: '', otherExplanation: '' }))); }} /></label>
        </div>
        <div className="studio-upload-dropzone">
          <strong>{files.length ? `${files.length} files ready to upload` : 'Choose images or videos'}</strong>
          <span>Maximum file size: 2 GB. Uploads are sent to OneDrive in resumable chunks.</span>
        </div>
        {files.length ? (
          <div className="studio-file-categorization">
            <strong>Choose an image category</strong>
            {files.map((item, index) => {
              const isVideo = isVideoUploadFile(item.file);
              const otherCategoryId = String(categories.find((category) => category.code === 'OTHER')?.id || '');
              return (
                <div key={`${item.file.name}-${index}`} className="studio-file-categorization__row studio-event-upload__file">
                  <span><strong>{item.file.name}</strong><small>{formatFileSize(item.file.size)} / {isVideo ? 'Event Video' : 'Image'}</small></span>
                  {isVideo ? <b>Event Video folder</b> : (
                    <select required value={item.categoryId} onChange={(event) => setFiles((current) => current.map((candidate, candidateIndex) => candidateIndex === index ? { ...candidate, categoryId: event.target.value } : candidate))}>
                      <option value="">Choose category</option>
                      {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
                    </select>
                  )}
                  {String(item.categoryId) === otherCategoryId ? <input required value={item.otherExplanation} onChange={(event) => setFiles((current) => current.map((candidate, candidateIndex) => candidateIndex === index ? { ...candidate, otherExplanation: event.target.value } : candidate))} placeholder="Explain Other category" /> : null}
                  <button type="button" disabled={submitting} onClick={() => setFiles((current) => current.filter((_, candidateIndex) => candidateIndex !== index))}>Remove</button>
                </div>
              );
            })}
          </div>
        ) : null}
        {submitting ? <div className="studio-event-upload__progress"><div><span style={{ width: `${progress.percent}%` }} /></div><strong>{progress.currentFile || 'Preparing OneDrive folders'} — {progress.completedFiles}/{progress.totalFiles} files</strong></div> : null}
        <div className="studio-actions"><button className="primary-button" type="submit" disabled={submitting || !files.length}>{submitting ? 'Uploading…' : 'Upload Data'}</button>{message ? <span>{message}</span> : null}{error ? <span className="form-error">{error}</span> : null}</div>
      </form>
      <UploadActivity uploads={uploads} onRefresh={refresh} />
    </section>
  );
}

function UploadActivity({ uploads, onRefresh, endpoint = 'studio/uploads' }) {
  const [retryingId, setRetryingId] = useState('');
  const [message, setMessage] = useState('');

  async function retry(batch) {
    setRetryingId(batch.id);
    setMessage('');
    try {
      await postPortalResource(`${endpoint}/${batch.id}/retry`);
      await onRefresh();
      setMessage(`${batch.name} was added back to the processing queue.`);
    } catch (error) {
      setMessage(error.message);
    } finally {
      setRetryingId('');
    }
  }

  const normalizedUploads = uploads.map((batch) => ({ batch, display: normalizeUploadBatchDisplay(batch) }));
  const completedCount = normalizedUploads.filter(({ display }) => ['completed', 'completed_with_errors'].includes(display.status)).length;
  const failedCount = normalizedUploads.filter(({ display }) => ['failed', 'completed_with_errors'].includes(display.status)).length;

  return (
    <Panel eyebrow="Activity" title="Upload processing queue">
      {uploads.length ? (
        <div className="studio-upload-summary" aria-label="Upload queue summary">
          <div><span>Total batches</span><strong>{uploads.length}</strong></div>
          <div><span>Completed</span><strong>{completedCount}</strong></div>
          <div><span>Needs attention</span><strong>{failedCount}</strong></div>
        </div>
      ) : null}
      {message ? <p className="studio-muted" role="status">{message}</p> : null}
      <div className="studio-compact-list">
        {normalizedUploads.length ? normalizedUploads.map(({ batch, display }) => (
            <article key={batch.id} className="studio-list-card studio-list-card--wide">
              <div>
                <strong>{batch.name}</strong>
                <span>{batch.eventName} / {batch.uploaderName} / OneDrive: {formatLabel(display.oneDriveStatus)} / {formatDateTime(batch.startedAt)}</span>
              </div>
              <div className="studio-progress-bar"><span style={{ width: `${display.progress}%` }} /></div>
              <StatusChip value={display.status} />
              {display.retryEnabled ? <button type="button" disabled={Boolean(retryingId)} onClick={() => retry(batch)}>{retryingId === batch.id ? 'Retrying…' : 'Retry failed'}</button> : <span className="studio-muted">{display.status === 'registered_locally' ? 'Local registration only' : `${display.progress}% complete`}</span>}
            </article>
          )) : <EmptyState title="No upload activity yet" message="Registered uploads and OneDrive processing batches will appear here." />}
      </div>
    </Panel>
  );
}

function UploadActivityPage({ endpoint = 'studio/uploads' }) {
  const { data: uploads, loading, error, refresh } = useStudioResource(endpoint, []);
  if (loading) return <LoadingState label="Loading upload activity" />;
  if (error) return <EmptyState title="Unable to load upload activity" message={error} />;
  return (
    <section className="studio-workspace studio-portal">
      <UploadActivity uploads={uploads} onRefresh={refresh} endpoint={endpoint} />
    </section>
  );
}

function PackagesPage({ mode = 'pr' }) {
  const { user } = useAuth();
  const { data: packages, loading, error, refresh } = useStudioResource('studio/pr-packages', []);
  const [message, setMessage] = useState('');

  async function submitReview(pkg) {
    await postPortalResource(`studio/pr-packages/${pkg.id}/submit-review`, { comment: 'Submitted from Studio portal' });
    setMessage('Package submitted for Studio review.');
    await refresh();
  }

  async function publish(pkg) {
    if (!window.confirm(`Publish ${pkg.name} to Account Manager?`)) return;
    await postPortalResource(`studio/pr-packages/${pkg.id}/publish`, { studioMessage: 'Approved package ready for account manager review.' });
    setMessage('Package published as an immutable version.');
    await refresh();
  }

  if (loading) return <LoadingState label="Loading PR packages" />;
  if (error) return <EmptyState title="Unable to load packages" message={error} />;

  const rows = mode === 'publish' ? packages.filter((item) => ['studio_approved', 'published_to_account_manager', 'republished'].includes(item.status)) : packages;

  return (
    <section className="studio-workspace studio-portal">
      {message ? <div className="studio-feedback studio-feedback--success">{message}</div> : null}
      <div className="studio-package-grid">
        {rows.map((pkg) => (
          <article key={pkg.id} className="portal-panel studio-package-card">
            <div className="studio-drawer__header">
              <div><p className="eyebrow">{pkg.clientName} / {pkg.eventName}</p><h3>{pkg.name}</h3></div>
              <StatusChip value={pkg.status} />
            </div>
            <p>{pkg.description || 'No package description.'}</p>
            <div className="studio-plane-properties__grid">
              <div><span>Items</span><strong>{pkg.items?.length || 0}</strong></div>
              <div><span>Version</span><strong>{pkg.currentVersion?.versionNumber || 1}</strong></div>
              <div><span>Account Manager</span><strong>{pkg.accountManagerName}</strong></div>
              <div><span>Deadline</span><strong>{formatDate(pkg.deadline)}</strong></div>
            </div>
            <div className="studio-row-actions">
              {pkg.status === 'draft' || pkg.status === 'in_preparation' ? <button type="button" onClick={() => submitReview(pkg)}>Submit review</button> : null}
              {mode === 'publish' && user?.role === 'studio_admin' ? <button className="primary-button" type="button" onClick={() => publish(pkg)}>Publish</button> : null}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

function ReviewsPage() {
  const { user } = useAuth();
  const { data: reviews, loading, error, refresh } = useStudioResource('studio/reviews', []);
  const {
    data: photoUpdates,
    loading: photoUpdatesLoading,
    error: photoUpdatesError,
    refresh: refreshPhotoUpdates
  } = useStudioResource('studio/photo-updates', []);
  const [comment, setComment] = useState('');
  const [replacementForms, setReplacementForms] = useState({});
  const [replacementMessage, setReplacementMessage] = useState('');

  async function complete(review, action) {
    await postPortalResource(`studio/reviews/${review.id}/complete`, { action, comment });
    setComment('');
    await refresh();
  }

  function replacementForm(item) {
    return replacementForms[item.id] || {
      fileName: item.fileName || '',
      oneDriveDriveId: '',
      oneDriveItemId: '',
      oneDriveParentItemId: '',
      changeDescription: item.reason || ''
    };
  }

  function updateReplacementForm(item, patch) {
    setReplacementForms((current) => ({ ...current, [item.id]: { ...replacementForm(item), ...patch } }));
  }

  async function createReplacement(photoUpdate, item) {
    await postPortalResource(`studio/photo-updates/${photoUpdate.id}/items/${item.id}/versions`, replacementForm(item));
    setReplacementMessage(`Replacement version created for ${item.fileName}.`);
    await refreshPhotoUpdates();
  }

  if (loading || photoUpdatesLoading) return <LoadingState label="Loading review requests" />;
  if (error || photoUpdatesError) return <EmptyState title="Unable to load reviews" message={error || photoUpdatesError} />;

  return (
    <section className="studio-workspace studio-portal">
      <Panel eyebrow="Account Manager requests" title="Photo update work">
        {replacementMessage ? <div className="studio-feedback studio-feedback--success">{replacementMessage}</div> : null}
        {!photoUpdates.length ? <p className="studio-muted">No photo updates are ready for Studio work.</p> : (
          <div className="studio-package-grid">
            {photoUpdates.map((photoUpdate) => (
              <article key={photoUpdate.id} className="portal-panel studio-package-card">
                <div className="studio-drawer__header">
                  <div><p className="eyebrow">{photoUpdate.requestNumber} / {photoUpdate.eventName}</p><h3>{photoUpdate.reason || 'Photo update'}</h3></div>
                  <StatusChip value={photoUpdate.status} />
                </div>
                <p>{photoUpdate.instructions || 'No instructions.'}</p>
                {(photoUpdate.items || []).map((item) => {
                  const form = replacementForm(item);
                  return (
                    <div className="studio-mini-form" key={item.id}>
                      <strong>{item.fileName}</strong>
                      <span>{item.reason}</span>
                      {item.replacementVersionId ? <StatusChip value={item.status} /> : null}
                      <label><span>Replacement file name</span><input value={form.fileName} onChange={(event) => updateReplacementForm(item, { fileName: event.target.value })} /></label>
                      <label><span>OneDrive drive ID</span><input value={form.oneDriveDriveId} onChange={(event) => updateReplacementForm(item, { oneDriveDriveId: event.target.value })} /></label>
                      <label><span>OneDrive item ID</span><input value={form.oneDriveItemId} onChange={(event) => updateReplacementForm(item, { oneDriveItemId: event.target.value })} /></label>
                      <label><span>OneDrive parent item ID</span><input value={form.oneDriveParentItemId} onChange={(event) => updateReplacementForm(item, { oneDriveParentItemId: event.target.value })} /></label>
                      <label><span>Change description</span><textarea value={form.changeDescription} onChange={(event) => updateReplacementForm(item, { changeDescription: event.target.value })} /></label>
                      <button className="primary-button" type="button" onClick={() => createReplacement(photoUpdate, item)}>Create replacement version</button>
                    </div>
                  );
                })}
              </article>
            ))}
          </div>
        )}
      </Panel>
      <div className="studio-package-grid">
        {reviews.map((review) => (
          <article key={review.id} className="portal-panel studio-package-card">
            <div className="studio-drawer__header"><div><p className="eyebrow">Review request</p><h3>{review.packageName}</h3></div><StatusChip value={review.status} /></div>
            <p>{review.generalComment || 'No review comment.'}</p>
            <span>Requested by {review.requestedByName} / Due {formatDate(review.deadline)}</span>
            {user?.role === 'studio_admin' ? (
              <div className="studio-mini-form">
                <label><span>Review comment</span><textarea value={comment} onChange={(event) => setComment(event.target.value)} /></label>
                <div className="studio-row-actions">
                  <button className="primary-button" type="button" onClick={() => complete(review, 'approve')}>Approve</button>
                  <button type="button" onClick={() => complete(review, 'request_changes')}>Request changes</button>
                </div>
              </div>
            ) : null}
          </article>
        ))}
      </div>
    </section>
  );
}

function NotesPage() {
  const { data: notes, loading, error, refresh } = useStudioResource('studio/notes', []);
  const [content, setContent] = useState('');

  async function addNote(event) {
    event.preventDefault();
    await postPortalResource('studio/notes', { content, entityType: 'event', visibility: 'studio_private' });
    setContent('');
    await refresh();
  }

  async function resolve(note) {
    await patchPortalResource(`studio/notes/${note.id}`, { resolved: !note.resolved });
    await refresh();
  }

  if (loading) return <LoadingState label="Loading internal notes" />;
  if (error) return <EmptyState title="Unable to load notes" message={error} />;

  return (
    <section className="studio-workspace studio-portal">
      <form className="studio-mini-form portal-panel" onSubmit={addNote}>
        <label><span>Private Studio note</span><textarea required value={content} onChange={(event) => setContent(event.target.value)} placeholder="Add an internal note. Private notes are not exposed to Account Manager APIs." /></label>
        <button className="primary-button" type="submit">Add note</button>
      </form>
      <div className="studio-compact-list">
        {notes.map((note) => (
          <article key={note.id} className="studio-list-card studio-list-card--wide">
            <div><strong>{note.content}</strong><span>{note.authorName} / {formatDateTime(note.createdAt)} / {formatLabel(note.visibility)}</span></div>
            <StatusChip value={note.resolved ? 'completed' : note.priority} />
            <button type="button" onClick={() => resolve(note)}>{note.resolved ? 'Reopen' : 'Resolve'}</button>
          </article>
        ))}
      </div>
    </section>
  );
}

function NotificationsPage() {
  const { data: notifications, loading, error, refresh } = useStudioResource('studio/notifications', []);

  async function markAll() {
    await postPortalResource('studio/notifications/read-all');
    await refresh();
  }

  async function markOne(notification) {
    await postPortalResource(`studio/notifications/${notification.id}/read`);
    await refresh();
  }

  if (loading) return <LoadingState label="Loading notifications" />;
  if (error) return <EmptyState title="Unable to load notifications" message={error} />;

  return (
    <section className="studio-workspace studio-portal">
      <Panel eyebrow="Inbox" title="Studio notifications" actions={<button type="button" onClick={markAll}>Mark all read</button>}>
        <div className="studio-compact-list">
          {notifications.map((notification) => (
            <article key={notification.id} className={`studio-list-card studio-list-card--wide ${notification.readAt ? '' : 'studio-list-card--unread'}`}>
              <div><strong>{notification.title}</strong><span>{notification.message} / {formatDateTime(notification.createdAt)}</span></div>
              <StatusChip value={notification.type} />
              {!notification.readAt ? <button type="button" onClick={() => markOne(notification)}>Mark read</button> : null}
            </article>
          ))}
        </div>
      </Panel>
    </section>
  );
}

export function StudioPortalPage({ slug, uploadActivityEndpoint = 'studio/uploads' }) {
  if (slug === 'dashboard') return <StudioDashboardPage />;
  if (slug === 'tasks') return <StudioTasksPage />;
  if (slug === 'media') return <StudioMediaPage />;
  if (slug === 'upload-data') return <UploadPage />;
  if (slug === 'upload') return <UploadPage />;
  if (slug === 'uploads') return <UploadActivityPage endpoint={uploadActivityEndpoint} />;
  if (slug === 'metadata') return <StudioMediaPage />;
  if (slug === 'pr') return <PackagesPage />;
  if (slug === 'publish') return <PackagesPage mode="publish" />;
  if (slug === 'reviews') return <ReviewsPage />;
  if (slug === 'notes') return <NotesPage />;
  if (slug === 'notifications') return <NotificationsPage />;
  if (slug === 'archive') return <StudioMediaPage mode="archive" />;
  return null;
}
