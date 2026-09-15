import { useEffect, useMemo, useRef, useState } from 'react';
import i18next from 'i18next';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import { getPortalResource, patchPortalResource, postPortalResource, putPortalResource, resolveApiAssetUrl } from '../services/api.js';
import { EmptyState } from '../components/shared/EmptyState.jsx';
import { LoadingState } from '../components/shared/LoadingState.jsx';
import { useAuth } from '../auth/AuthProvider.jsx';
import { StudioEmployeeDashboardPage } from './studio/StudioEmployeeDashboardPage.jsx';

function formatLabel(value) {
  const key = String(value || '');
  if (!key) return i18next.t('studio.enums.none', 'None');
  return i18next.t(`studio.enums.${key}`, key.replaceAll('_', ' '));
}

function formatDate(value) {
  if (!value) return i18next.t('studio.common.noDate', 'No date');
  return new Date(value).toLocaleDateString();
}

function formatDateTime(value) {
  if (!value) return i18next.t('studio.common.notRecorded', 'Not recorded');
  return new Date(value).toLocaleString();
}

function formatFileSize(value) {
  const bytes = Number(value || 0);
  if (!bytes) return '';
  if (bytes < 1024 * 1024) return i18next.t('studio.common.kilobytes', { value: Math.ceil(bytes / 1024), defaultValue: '{{value}} KB' });
  return i18next.t('studio.common.megabytes', { value: (bytes / (1024 * 1024)).toFixed(1), defaultValue: '{{value}} MB' });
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
  const { t } = useTranslation();
  if (loading) return <LoadingState label={t('studio.tasks.submittedWork.loading')} />;
  if (error) return <EmptyState title={t('studio.tasks.submittedWork.loadError')} message={error} />;
  if (!submissions.length) {
    return readOnly
      ? <EmptyState title={t('studio.tasks.submittedWork.empty.title')} message={t('studio.tasks.submittedWork.empty.message')} />
      : null;
  }

  return (
    <section className="portal-panel studio-submitted-work">
      <div className="section-intro">
        <p className="eyebrow">{t('studio.tasks.submittedWork.eyebrow')}</p>
        <h3>{readOnly ? t('studio.tasks.submittedWork.completedTitle') : t('studio.tasks.submittedWork.previousTitle')}</h3>
        <p>{readOnly ? t('studio.tasks.submittedWork.completedDescription') : t('studio.tasks.submittedWork.previousDescription')}</p>
      </div>
      <div className="studio-version-list">
        {submissions.map((submission) => (
          <article key={submission.id} className="studio-version-card">
            <strong>{submission.versionLabel || submission.submissionNumber || t('studio.tasks.submittedWork.fallbackLabel')}</strong>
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
    reader.onerror = () => reject(new Error(i18next.t('studio.tasks.submission.errors.readFile', { fileName: file.name })));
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

const DEEP_LINK_STATUS_FILTERS = new Set(['assigned', 'in_progress', 'ready_for_review', 'changes_requested', 'ready_for_delivery', 'completed', 'cancelled']);

function StudioTasksPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { data: tasks, loading, error, refresh } = useStudioResource('studio/tasks', []);
  const { data: eventAreaCategories } = useStudioResource('studio/event-area-categories', []);
  const [searchParams, setSearchParams] = useSearchParams();
  const [view, setView] = useState('kanban');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [selectedTaskId, setSelectedTaskId] = useState(null);

  // Dashboard deep-links here with ?taskId= and/or ?filter=<status> instead of a
  // dedicated task-detail route -- this page already opens a task inline.
  useEffect(() => {
    const deepLinkTaskId = searchParams.get('taskId');
    const deepLinkFilter = searchParams.get('filter');
    if (deepLinkTaskId) setSelectedTaskId(deepLinkTaskId);
    if (deepLinkFilter && DEEP_LINK_STATUS_FILTERS.has(deepLinkFilter)) setStatus(deepLinkFilter);
    if (deepLinkTaskId || deepLinkFilter) setSearchParams({}, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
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
      setSubmissionError(t('studio.tasks.submission.errors.filesRequired'));
      return;
    }

    setSubmitting(true);
    setSubmissionError('');
    setSubmissionMessage('');
    setSubmissionResult(null);
    try {
      if (!submission.submissionType || !submission.categoryIds.length || submission.files.some((file) => !file.categoryId)) {
        setSubmissionError(t('studio.tasks.submission.errors.categoriesRequired'));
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
      setSubmissionMessage(t('studio.tasks.submission.success'));
      await refresh();
    } catch (requestError) {
      setSubmissionError(requestError.message || t('studio.tasks.submission.errors.submitFailed'));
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
        if (!cancelled) setSubmittedWorkError(requestError.message || t('studio.tasks.submittedWork.loadErrorMessage'));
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

  if (loading) return <LoadingState label={t('studio.tasks.loading')} />;
  if (error) return <EmptyState title={t('studio.tasks.loadError')} message={error} />;

  const statuses = ['assigned', 'in_progress', 'ready_for_review', 'changes_requested', 'completed', 'cancelled'];

  return (
    <section className="studio-workspace studio-portal">
      <div className="studio-toolbar">
        <label>
          <span>{t('studio.common.search')}</span>
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t('studio.tasks.searchPlaceholder')} />
        </label>
        <label>
          <span>{t('studio.common.status')}</span>
          <select value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="">{t('studio.common.allStatuses')}</option>
            {statuses.map((item) => <option key={item} value={item}>{formatLabel(item)}</option>)}
          </select>
        </label>
        <div className="studio-view-toggle">
          <button className={view === 'kanban' ? 'primary-button' : ''} type="button" onClick={() => setView('kanban')}>{t('studio.tasks.views.kanban')}</button>
          <button className={view === 'table' ? 'primary-button' : ''} type="button" onClick={() => setView('table')}>{t('studio.tasks.views.table')}</button>
          <button className={view === 'deadline' ? 'primary-button' : ''} type="button" onClick={() => setView('deadline')}>{t('studio.tasks.views.deadlines')}</button>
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
                    <p>{task.description || task.brief || t('studio.common.noDescription')}</p>
                    <div className="studio-progress-bar"><span style={{ width: `${task.progressPercentage || 0}%` }} /></div>
                    <div className="studio-row-actions">
                      {!['ready_for_review', 'completed', 'cancelled'].includes(task.status) ? <button type="button" onClick={(event) => { event.stopPropagation(); openTask(task.id, { scrollToSubmission: true }); }}>{t('studio.tasks.actions.done')}</button> : null}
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
            <thead><tr><th>{t('studio.tasks.columns.task')}</th><th>{t('studio.tasks.columns.event')}</th><th>{t('studio.common.priority')}</th><th>{t('studio.common.status')}</th><th>{t('studio.tasks.columns.due')}</th><th>{t('studio.common.progress')}</th></tr></thead>
            <tbody>
              {rows
                .sort((a, b) => view === 'deadline' ? String(a.deadline || a.dueDate).localeCompare(String(b.deadline || b.dueDate)) : 0)
                .map((task) => (
                  <tr key={task.id} className="studio-table__row--clickable" onClick={() => openTask(task.id)}>
                    <td><strong>{task.title}</strong><span>{task.assignedEmployee}</span></td>
                    <td>{task.eventName || t('studio.common.general')}</td>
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
              <p className="eyebrow">{t('studio.tasks.details.eyebrow')}</p>
              <h3>{selectedTask.title}</h3>
              <p className="studio-muted">{t('studio.tasks.details.sentBy', { name: selectedTask.assignedByName || t('studio.tasks.details.studioManager') })}</p>
            </div>
            <button type="button" className="text-button" onClick={() => setSelectedTaskId(null)}>{t('studio.common.close')}</button>
          </div>

          <div className="studio-task-detail-grid">
            <div className="portal-card"><span>{t('studio.common.status')}</span><strong>{formatLabel(selectedTask.status)}</strong></div>
            <div className="portal-card"><span>{t('studio.common.deadline')}</span><strong>{formatDate(selectedTask.deadline || selectedTask.dueDate)}</strong></div>
            <div className="portal-card"><span>{t('studio.common.priority')}</span><strong>{formatLabel(selectedTask.priority)}</strong></div>
            <div className="portal-card"><span>{t('studio.tasks.details.requiredOutput')}</span><strong>{formatLabel(selectedTask.requiredOutputType)}</strong></div>
          </div>

          <div className="studio-task-detail-copy">
            <div><strong>{t('studio.tasks.details.brief')}</strong><p>{selectedTask.brief || t('studio.common.noBrief')}</p></div>
            <div><strong>{t('studio.common.description')}</strong><p>{selectedTask.description || t('studio.common.noDescription')}</p></div>
            <div><strong>{t('studio.tasks.details.managerNotes')}</strong><p>{selectedTask.notes || t('studio.common.noNotes')}</p></div>
          </div>

          <div>
            <strong>{t('studio.tasks.references.title')}</strong>
            {selectedTask.referenceFiles?.length ? (
              <div className="studio-task-references">
                {selectedTask.referenceFiles.map((file, index) => (
                  <button key={`${file.fileName || 'file'}-${index}`} type="button" className="studio-task-reference" onClick={() => setReferencePreview(file)}>
                    {isImageFile(file) ? <img src={file.fileUrl || file.url} alt={file.fileName || t('studio.tasks.references.managerReference')} /> : <span className="studio-task-reference__file">{file.fileType || t('studio.common.file')}</span>}
                    <strong>{file.fileName || t('studio.tasks.references.fileName', { number: index + 1 })}</strong>
                    <small>{isImageFile(file) ? t('studio.tasks.references.openPreview') : t('studio.common.downloadFile')}</small>
                  </button>
                ))}
              </div>
            ) : <p className="studio-muted">{t('studio.tasks.references.empty')}</p>}
          </div>

          <SubmittedWorkPanel submissions={submittedWork} loading={submittedWorkLoading} error={submittedWorkError} readOnly={selectedTaskReadOnly} />

          {!selectedTaskReadOnly ? <form ref={submissionFormRef} className="studio-form studio-form--compact portal-panel" onSubmit={submitDeliverable}>
            <div className="section-intro">
              <p className="eyebrow">{t('studio.tasks.submission.eyebrow')}</p>
              <h3>{t('studio.tasks.submission.title')}</h3>
              <p>{t('studio.tasks.submission.description')}</p>
            </div>
            <div className="studio-form__grid">
              <label>
                <span>{t('studio.tasks.submission.type')}</span>
                <select required value={submission.submissionType} onChange={(event) => setSubmission((current) => ({ ...current, submissionType: event.target.value }))}>
                  <option value="">{t('studio.tasks.submission.selectType')}</option>
                  <option value="media_selection">{t('studio.tasks.submission.types.mediaSelection')}</option><option value="edited_images">{t('studio.tasks.submission.types.editedImages')}</option><option value="edited_videos">{t('studio.tasks.submission.types.editedVideos')}</option>
                  <option value="metadata_completed">{t('studio.tasks.submission.types.metadataCompleted')}</option><option value="pr_package_draft">{t('studio.tasks.submission.types.prPackageDraft')}</option><option value="pr_package_revision">{t('studio.tasks.submission.types.prPackageRevision')}</option>
                  <option value="final_export">{t('studio.tasks.submission.types.finalExport')}</option><option value="contact_sheet">{t('studio.tasks.submission.types.contactSheet')}</option><option value="event_documents">{t('studio.tasks.submission.types.eventDocuments')}</option><option value="other">{t('studio.tasks.submission.types.other')}</option>
                </select>
              </label>
              <label>
                <span>{t('studio.tasks.submission.scope')}</span>
                <select required value={submission.submissionScope} onChange={(event) => setSubmission((current) => ({ ...current, submissionScope: event.target.value }))}>
                  <option value="single_category">{t('studio.tasks.submission.scopes.singleCategory')}</option><option value="multiple_categories">{t('studio.tasks.submission.scopes.multipleCategories')}</option><option value="complete_event_delivery">{t('studio.tasks.submission.scopes.completeEventDelivery')}</option>
                </select>
              </label>
              <label>
                <span>{t('studio.tasks.submission.versionLabel')}</span>
                <input required list="studio-version-label-suggestions" value={submission.versionLabel} onChange={(event) => setSubmission((current) => ({ ...current, versionLabel: event.target.value }))} placeholder={t('studio.tasks.submission.versionPlaceholder')} />
                <datalist id="studio-version-label-suggestions">
                  {versionLabelSuggestions.map((label) => <option key={label} value={label} />)}
                </datalist>
                <small className="studio-muted">{t('studio.tasks.submission.versionHelp')}</small>
              </label>
              <label><span>{t('studio.tasks.submission.changeType')}</span><select value={submission.changeType} onChange={(event) => setSubmission((current) => ({ ...current, changeType: event.target.value }))}><option value="initial_submission">{t('studio.tasks.submission.changeTypes.initialSubmission')}</option><option value="correction">{t('studio.tasks.submission.changeTypes.correction')}</option><option value="retouch">{t('studio.tasks.submission.changeTypes.retouch')}</option><option value="replacement">{t('studio.tasks.submission.changeTypes.replacement')}</option><option value="revision">{t('studio.tasks.submission.changeTypes.revision')}</option><option value="final_version">{t('studio.tasks.submission.changeTypes.finalVersion')}</option><option value="export_version">{t('studio.tasks.submission.changeTypes.exportVersion')}</option></select></label>
              <label>
                <span>{t('studio.tasks.submission.completedFiles')}</span>
                <input type="file" multiple required accept="image/*,video/*,.pdf,.zip,.doc,.docx" onChange={(event) => setSubmission((current) => ({ ...current, files: Array.from(event.target.files || []).map((file) => ({ file, storedFileName: '', categoryId: current.categoryIds[0] || '' })) }))} />
              </label>
            </div>
            <fieldset className="studio-category-selector"><legend>{t('studio.tasks.submission.categoryLegend')}</legend><p className="studio-muted">{t('studio.tasks.submission.categoryHelp')}</p><div className="studio-category-selector__options">{eventAreaCategories.map((category) => <label key={category.id} className="studio-category-option"><input type="checkbox" checked={submission.categoryIds.includes(String(category.id))} onChange={(event) => setSubmission((current) => { const id = String(category.id); const categoryIds = event.target.checked ? [...current.categoryIds, id] : current.categoryIds.filter((item) => item !== id); return { ...current, categoryIds, files: current.files.map((item) => item.categoryId === id && !event.target.checked ? { ...item, categoryId: categoryIds[0] || '' } : item) }; })} /><span>{category.name}</span></label>)}</div></fieldset>
            {submission.files.length ? <div className="studio-file-categorization"><strong>{t('studio.tasks.submission.fileCategorization')}</strong>{submission.files.map((item, index) => <div key={`${item.file.name}-${index}`} className="studio-file-categorization__row"><span>{item.file.name} <small>({t('studio.common.kilobytes', { value: Math.ceil(item.file.size / 1024) })})</small></span><input value={item.storedFileName || ''} onChange={(event) => setSubmission((current) => ({ ...current, files: current.files.map((currentItem, currentIndex) => currentIndex === index ? { ...currentItem, storedFileName: event.target.value } : currentItem) }))} placeholder={t('studio.tasks.submission.storedNamePlaceholder', { number: String(index + 1).padStart(2, '0') })} aria-label={t('studio.tasks.submission.storedNameAria', { fileName: item.file.name })} /><select required value={item.categoryId} onChange={(event) => setSubmission((current) => ({ ...current, files: current.files.map((currentItem, currentIndex) => currentIndex === index ? { ...currentItem, categoryId: event.target.value } : currentItem) }))}><option value="">{t('studio.tasks.submission.choosePrimaryCategory')}</option>{eventAreaCategories.filter((category) => submission.categoryIds.includes(String(category.id))).map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select><button type="button" onClick={() => setSubmission((current) => ({ ...current, files: current.files.filter((_, currentIndex) => currentIndex !== index) }))}>{t('studio.common.remove')}</button></div>)}</div> : null}
            {destinations.length ? <section className="studio-destination-preview"><strong>{t('studio.tasks.submission.destinationPreview')}</strong>{destinations.map((destination) => <p key={destination.categoryId}><b>{destination.category}:</b> {destination.path}</p>)}</section> : null}
            <label>
              <span>{t('studio.tasks.submission.notes')}</span>
              <textarea value={submission.notes} onChange={(event) => setSubmission((current) => ({ ...current, notes: event.target.value }))} placeholder={t('studio.tasks.submission.notesPlaceholder')} />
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
        <div className="studio-reference-preview" role="dialog" aria-modal="true" aria-label={t('studio.tasks.references.previewLabel', { fileName: referencePreview.fileName || t('studio.tasks.references.managerReference') })} onClick={() => setReferencePreview(null)}>
          <div className="studio-reference-preview__content" onClick={(event) => event.stopPropagation()}>
            <div><strong>{referencePreview.fileName || t('studio.tasks.references.managerReference')}</strong><button type="button" onClick={() => setReferencePreview(null)}>{t('studio.common.close')}</button></div>
            {isImageFile(referencePreview) ? <img src={referencePreview.fileUrl || referencePreview.url} alt={referencePreview.fileName || t('studio.tasks.references.managerReference')} /> : <a className="primary-button" href={referencePreview.fileUrl || referencePreview.url} download={referencePreview.fileName || true}>{t('studio.common.downloadFile')}</a>}
          </div>
        </div>
      ) : null}
    </section>
  );
}

function StudioMediaPage({ mode = 'library' }) {
  const { t } = useTranslation();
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
    if (!window.confirm(t('studio.media.confirmArchive', { fileName: asset.originalFileName }))) return;
    await postPortalResource(`studio/media/${asset.id}/archive`, { reason: 'Archived from Studio portal' });
    await refresh();
  }

  async function restore(asset) {
    await postPortalResource(`studio/media/${asset.id}/restore`);
    await refresh();
  }

  if (loading && !search) return <LoadingState label={t('studio.media.loading')} />;
  if (error && !search) return <EmptyState title={t('studio.media.loadError')} message={error} />;

  return (
    <section className="studio-workspace studio-portal">
      <div className="studio-toolbar">
        <label>
          <span>{t('studio.common.search')}</span>
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t('studio.media.searchPlaceholder')} />
        </label>
        <div className="studio-queue-health">
          <span>{loading ? t('studio.media.searching') : t('studio.common.visibleCount', { count: rows.length })}</span>
          {data.pagination ? <span>{t('studio.common.totalCount', { count: data.pagination.total || rows.length })}</span> : null}
        </div>
      </div>
      {error ? <EmptyState title={t('studio.media.searchError')} message={error} /> : null}
      {!loading && !error && !rows.length ? <EmptyState title={t('studio.media.empty.title')} message={search ? t('studio.media.empty.searchMessage', { search }) : t('studio.media.empty.message')} /> : null}
      <div className="studio-media-grid studio-media-grid--library" aria-busy={loading}>
        {rows.map((asset) => (
          <article key={asset.id} className="studio-media-card">
            <button className="studio-media-card__preview" type="button" onClick={() => setSelected(asset)}>
              {asset.previewUrl && asset.mediaType === 'image' ? <img src={resolveApiAssetUrl(asset.previewUrl)} alt={asset.originalFileName} loading="lazy" /> : null}
              {asset.previewUrl && asset.mediaType === 'video' ? <video src={resolveApiAssetUrl(asset.previewUrl)} muted preload="metadata" /> : null}
              {!asset.previewUrl ? <span>{t('studio.media.previewUnavailable', { type: asset.mediaType === 'video' ? t('studio.common.video') : t('studio.common.image') })}</span> : null}
            </button>
            <strong>{asset.originalFileName}</strong>
            <span>{asset.clientName} / {asset.eventName}</span>
            {asset.categoryName ? <span>{asset.categoryName}</span> : null}
            <div className="studio-card-row">
              <StatusChip value={asset.processingStatus} />
              <StatusChip value={asset.approvalStatus} />
            </div>
            <div className="studio-row-actions">
              {mode === 'library' ? <button type="button" onClick={() => setSelected(asset)}>{t('studio.common.preview')}</button> : null}
              {mode === 'library' ? <button type="button" onClick={() => archive(asset)} aria-label={t('studio.media.saveToArchiveAria', { fileName: asset.originalFileName })}>{t('studio.media.saveToArchive')}</button> : null}
              {mode === 'archive' ? <button type="button" onClick={() => setSelected(asset)}>{t('studio.common.preview')}</button> : null}
              {mode === 'archive' ? <button type="button" onClick={() => restore(asset)}>{t('studio.media.restoreToLibrary')}</button> : null}
            </div>
          </article>
        ))}
      </div>
      {selected ? <MediaDetail asset={selected} onClose={() => setSelected(null)} onRefresh={refresh} /> : null}
    </section>
  );
}

function MediaDetail({ asset, onClose, onRefresh }) {
  const { t } = useTranslation();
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
    setMessage(t('studio.media.detail.metadataSaved'));
    await onRefresh();
  }

  async function createVersion() {
    await postPortalResource(`studio/media/${asset.id}/versions`, {
      ...versionForm,
      changeDescription: 'Edited version registered from Studio portal'
    });
    setMessage(t('studio.media.detail.versionCreated'));
    await onRefresh();
  }

  return (
    <aside className="studio-detail-overlay">
      <section className="studio-drawer portal-panel">
        <div className="studio-drawer__header">
          <div>
            <p className="eyebrow">{t('studio.media.detail.eyebrow')}</p>
            <h3>{asset.originalFileName}</h3>
          </div>
          <button type="button" className="text-button" onClick={onClose}>{t('studio.common.close')}</button>
        </div>
        <div className="studio-detail-preview">
          {asset.previewUrl && asset.mediaType === 'image' ? <img src={resolveApiAssetUrl(asset.previewUrl)} alt={asset.originalFileName} /> : null}
          {asset.previewUrl && asset.mediaType === 'video' ? <video src={resolveApiAssetUrl(asset.previewUrl)} controls preload="metadata" /> : null}
          {!asset.previewUrl ? t('studio.media.previewUnavailable', { type: asset.mediaType === 'video' ? t('studio.common.video') : t('studio.common.image') }) : null}
        </div>
        <div className="studio-plane-properties__grid">
          <div><span>{t('studio.media.detail.dimensions')}</span><strong>{t('studio.media.detail.dimensionValue', { width: asset.width || '-', height: asset.height || '-' })}</strong></div>
          <div><span>{t('studio.media.detail.checksum')}</span><strong>{String(asset.checksum || '').slice(0, 12)}</strong></div>
          <div><span>{t('studio.common.oneDrive')}</span><strong>{formatLabel(asset.oneDriveSyncStatus)}</strong></div>
          <div><span>{t('studio.media.detail.versions')}</span><strong>{asset.versions?.length || 0}</strong></div>
        </div>
        <label className="studio-task-editor__field">
          <span>{t('studio.media.detail.caption')}</span>
          <textarea value={caption} onChange={(event) => setCaption(event.target.value)} />
        </label>
        <Panel eyebrow={t('studio.media.detail.versions')} title={t('studio.media.detail.versionTimeline')}>
          <div className="studio-version-list">
            {(asset.versions || []).map((version) => (
              <article key={version.id} className="studio-version-card">
                <strong>{t('studio.media.detail.versionName', { type: formatLabel(version.versionType), number: version.versionNumber })}</strong>
                <span>{version.oneDrivePath}</span>
                <StatusChip value={version.approvalStatus} />
              </article>
            ))}
          </div>
          <div className="studio-mini-form">
            <label><span>{t('studio.media.detail.newVersionFileName')}</span><input value={versionForm.fileName} onChange={(event) => setVersionForm({ ...versionForm, fileName: event.target.value })} /></label>
            <label><span>{t('studio.common.oneDriveDriveId')}</span><input value={versionForm.oneDriveDriveId} onChange={(event) => setVersionForm({ ...versionForm, oneDriveDriveId: event.target.value })} /></label>
            <label><span>{t('studio.common.oneDriveItemId')}</span><input value={versionForm.oneDriveItemId} onChange={(event) => setVersionForm({ ...versionForm, oneDriveItemId: event.target.value })} /></label>
            <label><span>{t('studio.common.oneDriveParentItemId')}</span><input value={versionForm.oneDriveParentItemId} onChange={(event) => setVersionForm({ ...versionForm, oneDriveParentItemId: event.target.value })} /></label>
          </div>
        </Panel>
        <div className="studio-actions">
          <button className="primary-button" type="button" onClick={saveMetadata}>{t('studio.media.detail.saveMetadata')}</button>
          <button type="button" onClick={createVersion}>{t('studio.media.detail.createVersion')}</button>
          {message ? <span>{message}</span> : null}
        </div>
      </section>
    </aside>
  );
}

function UploadPage() {
  const { t } = useTranslation();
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
      setError(t('studio.eventUpload.errors.categoryRequired'));
      return;
    }
    const otherId = String(categories.find((category) => category.code === 'OTHER')?.id || '');
    if (files.some((item) => String(item.categoryId) === otherId && !item.otherExplanation.trim())) {
      setError(t('studio.eventUpload.errors.otherExplanationRequired'));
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
      setMessage(t('studio.eventUpload.success', { path: initialized.eventFolderPath }));
      await refresh();
    } catch (requestError) {
      if (['UPLOAD_SESSION_UNAVAILABLE', 'UPLOAD_SESSION_EXPIRED'].includes(requestError.code)) setIdempotencyKey('');
      setError(requestError.message || t('studio.eventUpload.errors.uploadFailed'));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="studio-workspace studio-portal">
      <form className="studio-form portal-panel studio-event-upload" onSubmit={submit}>
        <div className="section-intro">
          <p className="eyebrow">{t('studio.eventUpload.eyebrow')}</p>
          <h3>{t('studio.eventUpload.title')}</h3>
          <p>{t('studio.eventUpload.description')}</p>
        </div>
        <div className="studio-form__grid">
          <label><span>{t('studio.common.event')}</span><select required value={form.eventId} onChange={(event) => setForm({ ...form, eventId: event.target.value })}><option value="">{t('studio.eventUpload.chooseEvent')}</option>{events.map((item) => <option key={item.id} value={item.id}>{t('studio.common.namePair', { first: item.clientName, second: item.name || item.eventName })}</option>)}</select></label>
          <label><span>{t('studio.eventUpload.uploadName')}</span><input required value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder={t('studio.eventUpload.uploadNamePlaceholder')} /></label>
          <label><span>{t('studio.eventUpload.imagesOrVideos')}</span><input multiple required type="file" accept="image/*,video/mp4,video/quicktime,video/webm" disabled={submitting} onChange={(event) => { setIdempotencyKey(''); setFiles(Array.from(event.target.files || []).map((file) => ({ file, categoryId: '', otherExplanation: '' }))); }} /></label>
        </div>
        <div className="studio-upload-dropzone">
          <strong>{files.length ? t('studio.eventUpload.filesReady', { count: files.length }) : t('studio.eventUpload.chooseImagesOrVideos')}</strong>
          <span>{t('studio.eventUpload.maxFileSizeHelp')}</span>
        </div>
        {files.length ? (
          <div className="studio-file-categorization">
            <strong>{t('studio.eventUpload.chooseImageCategory')}</strong>
            {files.map((item, index) => {
              const isVideo = isVideoUploadFile(item.file);
              const otherCategoryId = String(categories.find((category) => category.code === 'OTHER')?.id || '');
              return (
                <div key={`${item.file.name}-${index}`} className="studio-file-categorization__row studio-event-upload__file">
                  <span><strong>{item.file.name}</strong><small>{t('studio.common.namePair', { first: formatFileSize(item.file.size), second: isVideo ? t('studio.eventUpload.eventVideo') : t('studio.common.image') })}</small></span>
                  {isVideo ? <b>{t('studio.eventUpload.eventVideoFolder')}</b> : (
                    <select required value={item.categoryId} onChange={(event) => setFiles((current) => current.map((candidate, candidateIndex) => candidateIndex === index ? { ...candidate, categoryId: event.target.value } : candidate))}>
                      <option value="">{t('studio.eventUpload.chooseCategory')}</option>
                      {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
                    </select>
                  )}
                  {String(item.categoryId) === otherCategoryId ? <input required value={item.otherExplanation} onChange={(event) => setFiles((current) => current.map((candidate, candidateIndex) => candidateIndex === index ? { ...candidate, otherExplanation: event.target.value } : candidate))} placeholder={t('studio.eventUpload.explainOtherCategory')} /> : null}
                  <button type="button" disabled={submitting} onClick={() => setFiles((current) => current.filter((_, candidateIndex) => candidateIndex !== index))}>{t('studio.common.remove')}</button>
                </div>
              );
            })}
          </div>
        ) : null}
        {submitting ? <div className="studio-event-upload__progress"><div><span style={{ width: `${progress.percent}%` }} /></div><strong>{t('studio.eventUpload.progressLabel', { current: progress.currentFile || t('studio.eventUpload.preparingFolders'), completed: progress.completedFiles, total: progress.totalFiles })}</strong></div> : null}
        <div className="studio-actions"><button className="primary-button" type="submit" disabled={submitting || !files.length}>{submitting ? t('studio.eventUpload.uploading') : t('studio.eventUpload.submit')}</button>{message ? <span>{message}</span> : null}{error ? <span className="form-error">{error}</span> : null}</div>
      </form>
      <UploadActivity uploads={uploads} onRefresh={refresh} />
    </section>
  );
}

function UploadActivity({ uploads, onRefresh, endpoint = 'studio/uploads' }) {
  const { t } = useTranslation();
  const [retryingId, setRetryingId] = useState('');
  const [message, setMessage] = useState('');

  async function retry(batch) {
    setRetryingId(batch.id);
    setMessage('');
    try {
      await postPortalResource(`${endpoint}/${batch.id}/retry`);
      await onRefresh();
      setMessage(t('uploads.retriedMessage', { name: batch.name }));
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
    <Panel eyebrow={t('uploads.activity')} title={t('uploads.processingQueue')}>
      {uploads.length ? (
        <div className="studio-upload-summary" aria-label={t('uploads.summaryAria')}>
          <div><span>{t('uploads.totalBatches')}</span><strong>{uploads.length}</strong></div>
          <div><span>{t('studio.enums.completed')}</span><strong>{completedCount}</strong></div>
          <div><span>{t('uploads.needsAttention')}</span><strong>{failedCount}</strong></div>
        </div>
      ) : null}
      {message ? <p className="studio-muted" role="status">{message}</p> : null}
      <div className="studio-compact-list">
        {normalizedUploads.length ? normalizedUploads.map(({ batch, display }) => (
            <article key={batch.id} className="studio-list-card studio-list-card--wide">
              <div>
                <strong>{batch.name}</strong>
                <span>{t('uploads.batchDetails', { event: batch.eventName, uploader: batch.uploaderName, status: formatLabel(display.oneDriveStatus), date: formatDateTime(batch.startedAt) })}</span>
              </div>
              <div className="studio-progress-bar"><span style={{ width: `${display.progress}%` }} /></div>
              <StatusChip value={display.status} />
              {display.retryEnabled ? <button type="button" disabled={Boolean(retryingId)} onClick={() => retry(batch)}>{retryingId === batch.id ? t('uploads.retrying') : t('uploads.retryFailed')}</button> : <span className="studio-muted">{display.status === 'registered_locally' ? t('uploads.localRegistrationOnly') : t('uploads.percentComplete', { percent: display.progress })}</span>}
            </article>
          )) : <EmptyState title={t('uploads.empty.title')} message={t('uploads.empty.message')} />}
      </div>
    </Panel>
  );
}

function UploadActivityPage({ endpoint = 'studio/uploads' }) {
  const { t } = useTranslation();
  const { data: uploads, loading, error, refresh } = useStudioResource(endpoint, []);
  if (loading) return <LoadingState label={t('uploads.loading')} />;
  if (error) return <EmptyState title={t('uploads.loadError')} message={error} />;
  return (
    <section className="studio-workspace studio-portal">
      <UploadActivity uploads={uploads} onRefresh={refresh} endpoint={endpoint} />
    </section>
  );
}

function PackagesPage({ mode = 'pr' }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { data: packages, loading, error, refresh } = useStudioResource('studio/pr-packages', []);
  const [message, setMessage] = useState('');

  async function submitReview(pkg) {
    await postPortalResource(`studio/pr-packages/${pkg.id}/submit-review`, { comment: 'Submitted from Studio portal' });
    setMessage(t('studio.packages.submitted'));
    await refresh();
  }

  async function publish(pkg) {
    if (!window.confirm(t('studio.packages.confirmPublish', { packageName: pkg.name }))) return;
    await postPortalResource(`studio/pr-packages/${pkg.id}/publish`, { studioMessage: 'Approved package ready for account manager review.' });
    setMessage(t('studio.packages.published'));
    await refresh();
  }

  if (loading) return <LoadingState label={t('studio.packages.loading')} />;
  if (error) return <EmptyState title={t('studio.packages.loadError')} message={error} />;

  const rows = mode === 'publish' ? packages.filter((item) => ['studio_approved', 'published_to_account_manager', 'republished'].includes(item.status)) : packages;

  return (
    <section className="studio-workspace studio-portal">
      {message ? <div className="studio-feedback studio-feedback--success">{message}</div> : null}
      <div className="studio-package-grid">
        {rows.map((pkg) => (
          <article key={pkg.id} className="portal-panel studio-package-card">
            <div className="studio-drawer__header">
              <div><p className="eyebrow">{t('studio.common.namePair', { first: pkg.clientName, second: pkg.eventName })}</p><h3>{pkg.name}</h3></div>
              <StatusChip value={pkg.status} />
            </div>
            <p>{pkg.description || t('studio.packages.noDescription')}</p>
            <div className="studio-plane-properties__grid">
              <div><span>{t('studio.packages.items')}</span><strong>{pkg.items?.length || 0}</strong></div>
              <div><span>{t('studio.packages.version')}</span><strong>{pkg.currentVersion?.versionNumber || 1}</strong></div>
              <div><span>{t('studio.packages.accountManager')}</span><strong>{pkg.accountManagerName}</strong></div>
              <div><span>{t('studio.common.deadline')}</span><strong>{formatDate(pkg.deadline)}</strong></div>
            </div>
            <div className="studio-row-actions">
              {pkg.status === 'draft' || pkg.status === 'in_preparation' ? <button type="button" onClick={() => submitReview(pkg)}>{t('studio.packages.submitReview')}</button> : null}
              {mode === 'publish' && user?.role === 'studio_admin' ? <button className="primary-button" type="button" onClick={() => publish(pkg)}>{t('studio.packages.publish')}</button> : null}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

function ReviewsPage() {
  const { t } = useTranslation();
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
    setReplacementMessage(t('studio.reviews.replacementCreated', { fileName: item.fileName }));
    await refreshPhotoUpdates();
  }

  if (loading || photoUpdatesLoading) return <LoadingState label={t('studio.reviews.loading')} />;
  if (error || photoUpdatesError) return <EmptyState title={t('studio.reviews.loadError')} message={error || photoUpdatesError} />;

  return (
    <section className="studio-workspace studio-portal">
      <Panel eyebrow={t('studio.reviews.photoUpdates.eyebrow')} title={t('studio.reviews.photoUpdates.title')}>
        {replacementMessage ? <div className="studio-feedback studio-feedback--success">{replacementMessage}</div> : null}
        {!photoUpdates.length ? <p className="studio-muted">{t('studio.reviews.photoUpdates.empty')}</p> : (
          <div className="studio-package-grid">
            {photoUpdates.map((photoUpdate) => (
              <article key={photoUpdate.id} className="portal-panel studio-package-card">
                <div className="studio-drawer__header">
                  <div><p className="eyebrow">{t('studio.common.namePair', { first: photoUpdate.requestNumber, second: photoUpdate.eventName })}</p><h3>{photoUpdate.reason || t('studio.reviews.photoUpdates.fallbackReason')}</h3></div>
                  <StatusChip value={photoUpdate.status} />
                </div>
                <p>{photoUpdate.instructions || t('studio.reviews.photoUpdates.noInstructions')}</p>
                {(photoUpdate.items || []).map((item) => {
                  const form = replacementForm(item);
                  return (
                    <div className="studio-mini-form" key={item.id}>
                      <strong>{item.fileName}</strong>
                      <span>{item.reason}</span>
                      {item.replacementVersionId ? <StatusChip value={item.status} /> : null}
                      <label><span>{t('studio.reviews.photoUpdates.replacementFileName')}</span><input value={form.fileName} onChange={(event) => updateReplacementForm(item, { fileName: event.target.value })} /></label>
                      <label><span>{t('studio.common.oneDriveDriveId')}</span><input value={form.oneDriveDriveId} onChange={(event) => updateReplacementForm(item, { oneDriveDriveId: event.target.value })} /></label>
                      <label><span>{t('studio.common.oneDriveItemId')}</span><input value={form.oneDriveItemId} onChange={(event) => updateReplacementForm(item, { oneDriveItemId: event.target.value })} /></label>
                      <label><span>{t('studio.common.oneDriveParentItemId')}</span><input value={form.oneDriveParentItemId} onChange={(event) => updateReplacementForm(item, { oneDriveParentItemId: event.target.value })} /></label>
                      <label><span>{t('studio.common.changeDescription')}</span><textarea value={form.changeDescription} onChange={(event) => updateReplacementForm(item, { changeDescription: event.target.value })} /></label>
                      <button className="primary-button" type="button" onClick={() => createReplacement(photoUpdate, item)}>{t('studio.reviews.photoUpdates.createReplacement')}</button>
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
            <div className="studio-drawer__header"><div><p className="eyebrow">{t('studio.reviews.eyebrow')}</p><h3>{review.packageName}</h3></div><StatusChip value={review.status} /></div>
            <p>{review.generalComment || t('studio.reviews.noComment')}</p>
            <span>{t('studio.reviews.requestedByDue', { name: review.requestedByName, date: formatDate(review.deadline) })}</span>
            {user?.role === 'studio_admin' ? (
              <div className="studio-mini-form">
                <label><span>{t('studio.reviews.comment')}</span><textarea value={comment} onChange={(event) => setComment(event.target.value)} /></label>
                <div className="studio-row-actions">
                  <button className="primary-button" type="button" onClick={() => complete(review, 'approve')}>{t('studio.reviews.approve')}</button>
                  <button type="button" onClick={() => complete(review, 'request_changes')}>{t('studio.reviews.requestChanges')}</button>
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
  const { t } = useTranslation();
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

  if (loading) return <LoadingState label={t('studio.notes.loading')} />;
  if (error) return <EmptyState title={t('studio.notes.loadError')} message={error} />;

  return (
    <section className="studio-workspace studio-portal">
      <form className="studio-mini-form portal-panel" onSubmit={addNote}>
        <label><span>{t('studio.notes.privateNote')}</span><textarea required value={content} onChange={(event) => setContent(event.target.value)} placeholder={t('studio.notes.placeholder')} /></label>
        <button className="primary-button" type="submit">{t('studio.notes.add')}</button>
      </form>
      <div className="studio-compact-list">
        {notes.map((note) => (
          <article key={note.id} className="studio-list-card studio-list-card--wide">
            <div><strong>{note.content}</strong><span>{t('studio.notes.details', { author: note.authorName, date: formatDateTime(note.createdAt), visibility: formatLabel(note.visibility) })}</span></div>
            <StatusChip value={note.resolved ? 'completed' : note.priority} />
            <button type="button" onClick={() => resolve(note)}>{note.resolved ? t('studio.notes.reopen') : t('studio.notes.resolve')}</button>
          </article>
        ))}
      </div>
    </section>
  );
}

export function StudioPortalPage({ slug, uploadActivityEndpoint = 'studio/uploads' }) {
  if (slug === 'dashboard') return <StudioEmployeeDashboardPage />;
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
  if (slug === 'archive') return <StudioMediaPage mode="archive" />;
  return null;
}
