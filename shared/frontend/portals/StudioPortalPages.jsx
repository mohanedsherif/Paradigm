import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { deletePortalResource, getPortalDashboard, getPortalResource, patchPortalResource, postPortalResource } from '../services/api.js';
import { EmptyState } from '../components/shared/EmptyState.jsx';
import { LoadingState } from '../components/shared/LoadingState.jsx';
import { useAuth } from '../auth/AuthProvider.jsx';

function normalizeTranslationKey(value) {
  return String(value || '').trim().toLowerCase().replaceAll(' ', '_').replaceAll('-', '_');
}

function formatEnumLabel(t, value) {
  if (!value) return t('studio.common.none');
  return t(`studio.enums.${normalizeTranslationKey(value)}`, {
    defaultValue: String(value).replaceAll('_', ' ')
  });
}

function formatDate(value, locale, fallback = '—') {
  if (!value) return fallback;
  const plainDate = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value));
  const date = plainDate
    ? new Date(Number(plainDate[1]), Number(plainDate[2]) - 1, Number(plainDate[3]))
    : new Date(value);
  if (Number.isNaN(date.getTime())) return fallback;
  return new Intl.DateTimeFormat(locale).format(date);
}

function formatDateTime(value, locale, fallback = '—') {
  if (!value) return fallback;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return fallback;
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

function formatNumber(value, locale, options) {
  return new Intl.NumberFormat(locale, options).format(Number(value) || 0);
}

function StatusChip({ value, label }) {
  const { t } = useTranslation();
  return <span className={`studio-chip studio-chip--${String(value || 'open').replaceAll('_', '-')}`}>{label || formatEnumLabel(t, value)}</span>;
}

function isImageFile(file) {
  const type = String(file?.fileType || file?.type || '').toLowerCase();
  const url = String(file?.fileUrl || file?.url || '').toLowerCase();
  return type.startsWith('image/') || /\.(png|jpe?g|gif|webp|svg)(?:[?#]|$)/.test(url) || url.startsWith('data:image/');
}

function readSubmissionFiles(files, t) {
  return Promise.all(Array.from(files || []).map((file) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({
      fileName: file.name,
      fileType: file.type || 'application/octet-stream',
      fileSize: file.size,
      fileUrl: reader.result
    });
    reader.onerror = () => reject(new Error(t('studio.tasks.submission.errors.readFile', { fileName: file.name })));
    reader.readAsDataURL(file);
  })));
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
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage || i18n.language;
  const [dashboard, setDashboard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    getPortalDashboard('studio')
      .then((response) => setDashboard(response.data))
      .catch((requestError) => setError(requestError.message))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <LoadingState label={t('studio.dashboard.loading')} />;
  if (error) return <EmptyState title={t('studio.dashboard.loadError')} message={error} />;

  const summary = dashboard.summary || {};
  const cards = [
    ['assignedEvents', summary.assignedEvents],
    ['activeTasks', summary.activeTasks],
    ['mediaWaiting', summary.mediaWaitingForProcessing],
    ['reviewQueue', summary.packagesWaitingForReview],
    ['revisionRequests', summary.revisionRequests],
    ['upcomingDeadlines', summary.upcomingDeadlines],
    ['overdueTasks', summary.overdueTasks],
    ['completedThisMonth', summary.completedThisMonth],
    ['oneDriveIssues', summary.oneDriveSyncProblems],
    ['failedUploads', summary.failedUploads]
  ].map(([key, value]) => ({ label: t(`studio.dashboard.summary.${key}`), value: formatNumber(value, locale) }));

  return (
    <section className="studio-workspace studio-portal">
      <section className="studio-command-hero">
        <div>
          <p className="eyebrow">{t('studio.dashboard.eyebrow')}</p>
          <h3>{t(dashboard.scope === 'department' ? 'studio.dashboard.departmentTitle' : 'studio.dashboard.personalTitle')}</h3>
          <p className="studio-muted">{t('studio.dashboard.description')}</p>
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
        <Panel eyebrow={t('studio.dashboard.sections.work')} title={t('studio.dashboard.sections.activeTasks')}>
          <div className="studio-compact-list">
            {(dashboard.activeTasks || []).map((task) => (
              <article key={task.id} className="studio-list-card">
                <strong>{task.title}</strong>
                <span>{t('studio.dashboard.itemWithDate', {
                  name: task.clientName || task.department,
                  date: formatDate(task.dueDate || task.deadline, locale, t('studio.common.noDate'))
                })}</span>
                <StatusChip value={task.status} />
              </article>
            ))}
          </div>
        </Panel>
        <Panel eyebrow={t('studio.dashboard.sections.review')} title={t('studio.dashboard.sections.packagesAwaitingReview')}>
          <div className="studio-compact-list">
            {(dashboard.packagesAwaitingReview || []).map((item) => (
              <article key={item.id} className="studio-list-card">
                <strong>{item.name}</strong>
                <span>{t('studio.dashboard.itemWithDate', {
                  name: item.clientName || item.clientId,
                  date: formatDate(item.deadline, locale, t('studio.common.noDate'))
                })}</span>
                <StatusChip value={item.status} />
              </article>
            ))}
          </div>
        </Panel>
        <Panel eyebrow={t('studio.dashboard.sections.uploads')} title={t('studio.dashboard.sections.uploadActivity')}>
          <div className="studio-compact-list">
            {(dashboard.uploadActivity || []).map((batch) => (
              <article key={batch.id} className="studio-list-card">
                <strong>{batch.name}</strong>
                <span>{t('studio.dashboard.uploadSummary', {
                  completed: formatNumber(batch.completedFiles, locale),
                  total: formatNumber(batch.totalFiles, locale),
                  status: formatEnumLabel(t, batch.oneDriveSyncStatus)
                })}</span>
                <StatusChip value={batch.status} />
              </article>
            ))}
          </div>
        </Panel>
        <Panel eyebrow={t('studio.dashboard.sections.deadlines')} title={t('studio.dashboard.sections.upcomingDeadlines')}>
          <div className="studio-compact-list">
            {(dashboard.upcomingDeadlines || []).map((task) => (
              <article key={task.id} className="studio-list-card">
                <strong>{task.title}</strong>
                <span>{formatDate(task.dueDate || task.deadline, locale, t('studio.common.noDate'))}</span>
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
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const locale = i18n.resolvedLanguage || i18n.language;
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
  const [destinations, setDestinations] = useState([]);
  const [referencePreview, setReferencePreview] = useState(null);

  const rows = useMemo(() => tasks.filter((task) => (
    (!query || [task.title, task.clientName, task.eventName, task.description].some((value) => String(value || '').toLowerCase().includes(query.toLowerCase())))
    && (!status || task.status === status)
  )), [tasks, query, status]);

  async function updateStatus(task, nextStatus) {
    await patchPortalResource(`studio/tasks/${task.id}/status`, { status: nextStatus });
    await refresh();
  }

  function openTask(taskId) {
    setSelectedTaskId(taskId);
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
      const uploads = await readSubmissionFiles(submission.files.map((item) => item.file), t);
      const idempotencyKey = submission.idempotencyKey || window.crypto.randomUUID();
      setSubmission((current) => ({ ...current, idempotencyKey }));
      const result = await postPortalResource(`studio/tasks/${selectedTask.id}/submissions`, {
        ...submission,
        idempotencyKey,
        versionLabel: submission.versionLabel.trim(),
        notes: submission.notes.trim(),
        files: uploads.map((file, index) => ({ ...file, categoryId: submission.files[index].categoryId }))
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
            {statuses.map((item) => <option key={item} value={item}>{formatEnumLabel(t, item)}</option>)}
          </select>
        </label>
        <div className="studio-view-toggle" aria-label={t('studio.tasks.viewSwitcher')}>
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
                <strong>{formatEnumLabel(t, columnStatus)}</strong>
                <span>{formatNumber(rows.filter((task) => task.status === columnStatus).length, locale)}</span>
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
                    <div className="studio-progress-bar" aria-label={t('studio.common.progressValue', { value: formatNumber(task.progressPercentage, locale) })}><span style={{ width: `${task.progressPercentage || 0}%` }} /></div>
                    <div className="studio-row-actions">
                      {task.status !== 'in_progress' ? <button type="button" onClick={(event) => { event.stopPropagation(); updateStatus(task, 'in_progress'); }}>{t('studio.tasks.actions.start')}</button> : null}
                      {task.status !== 'ready_for_review' ? <button type="button" onClick={(event) => { event.stopPropagation(); openTask(task.id); }}>{t('studio.tasks.actions.submitWork')}</button> : null}
                      {task.status !== 'completed' ? <button type="button" onClick={(event) => { event.stopPropagation(); updateStatus(task, 'completed'); }}>{t('studio.tasks.actions.done')}</button> : null}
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
                    <td>{formatDate(task.deadline || task.dueDate, locale, t('studio.common.noDate'))}</td>
                    <td>{t('studio.common.progressValue', { value: formatNumber(task.progressPercentage, locale) })}</td>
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
            <div className="portal-card"><span>{t('studio.common.status')}</span><strong>{formatEnumLabel(t, selectedTask.status)}</strong></div>
            <div className="portal-card"><span>{t('studio.common.deadline')}</span><strong>{formatDate(selectedTask.deadline || selectedTask.dueDate, locale, t('studio.common.noDate'))}</strong></div>
            <div className="portal-card"><span>{t('studio.common.priority')}</span><strong>{formatEnumLabel(t, selectedTask.priority)}</strong></div>
            <div className="portal-card"><span>{t('studio.tasks.details.requiredOutput')}</span><strong>{formatEnumLabel(t, selectedTask.requiredOutputType)}</strong></div>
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
                    <strong>{file.fileName || t('studio.tasks.references.fileName', { number: formatNumber(index + 1, locale) })}</strong>
                    <small>{isImageFile(file) ? t('studio.tasks.references.openPreview') : t('studio.common.downloadFile')}</small>
                  </button>
                ))}
              </div>
            ) : <p className="studio-muted">{t('studio.tasks.references.empty')}</p>}
          </div>

          <form className="studio-form studio-form--compact portal-panel" onSubmit={submitDeliverable}>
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
                  <option value="final_export">{t('studio.tasks.submission.types.finalExport')}</option><option value="contact_sheet">{t('studio.tasks.submission.types.contactSheet')}</option><option value="event_documents">{t('studio.tasks.submission.types.eventDocuments')}</option><option value="other">{t('studio.enums.other')}</option>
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
                <input type="file" multiple required accept="image/*,video/*,.pdf,.zip,.doc,.docx" onChange={(event) => setSubmission((current) => ({ ...current, files: Array.from(event.target.files || []).map((file) => ({ file, categoryId: current.categoryIds[0] || '' })) }))} />
              </label>
            </div>
            <fieldset className="studio-category-selector"><legend>{t('studio.tasks.submission.categoryLegend')}</legend><p className="studio-muted">{t('studio.tasks.submission.categoryHelp')}</p><div className="studio-category-selector__options">{eventAreaCategories.map((category) => <label key={category.id} className="studio-category-option"><input type="checkbox" checked={submission.categoryIds.includes(String(category.id))} onChange={(event) => setSubmission((current) => { const id = String(category.id); const categoryIds = event.target.checked ? [...current.categoryIds, id] : current.categoryIds.filter((item) => item !== id); return { ...current, categoryIds, files: current.files.map((item) => item.categoryId === id && !event.target.checked ? { ...item, categoryId: categoryIds[0] || '' } : item) }; })} /><span>{category.name}</span></label>)}</div></fieldset>
            {submission.files.length ? <div className="studio-file-categorization"><strong>{t('studio.tasks.submission.fileCategorization')}</strong>{submission.files.map((item, index) => <div key={`${item.file.name}-${index}`} className="studio-file-categorization__row"><span>{item.file.name} <small>({t('studio.common.kilobytes', { value: formatNumber(Math.ceil(item.file.size / 1024), locale) })})</small></span><select required value={item.categoryId} onChange={(event) => setSubmission((current) => ({ ...current, files: current.files.map((currentItem, currentIndex) => currentIndex === index ? { ...currentItem, categoryId: event.target.value } : currentItem) }))}><option value="">{t('studio.tasks.submission.choosePrimaryCategory')}</option>{eventAreaCategories.filter((category) => submission.categoryIds.includes(String(category.id))).map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select><button type="button" onClick={() => setSubmission((current) => ({ ...current, files: current.files.filter((_, currentIndex) => currentIndex !== index) }))}>{t('studio.common.remove')}</button></div>)}</div> : null}
            {destinations.length ? <section className="studio-destination-preview"><strong>{t('studio.tasks.submission.destinationPreview')}</strong>{destinations.map((destination) => <p key={destination.categoryId}><b>{destination.category}:</b> <bdi>{destination.path}</bdi></p>)}</section> : null}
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
          </form>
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
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage || i18n.language;
  const { data, loading, error, refresh } = useStudioResource(
    mode === 'archive' ? 'studio/archive' : mode === 'trash' ? 'studio/trash' : 'studio/media',
    mode === 'library' ? { assets: [], pagination: {} } : []
  );
  const [selected, setSelected] = useState(null);
  const [search, setSearch] = useState('');
  const assets = Array.isArray(data) ? data : data.assets || [];
  const rows = assets.filter((asset) => !search || [asset.originalFileName, asset.clientName, asset.eventName, asset.photographer].some((value) => String(value || '').toLowerCase().includes(search.toLowerCase())));

  async function archive(asset) {
    if (!window.confirm(t('studio.media.confirmArchive', { fileName: asset.originalFileName }))) return;
    await postPortalResource(`studio/media/${asset.id}/archive`, { reason: 'Archived from Studio portal' });
    await refresh();
  }

  async function trash(asset) {
    if (!window.confirm(t('studio.media.confirmTrash', { fileName: asset.originalFileName }))) return;
    await deletePortalResource(`studio/media/${asset.id}`);
    await refresh();
  }

  async function restore(asset) {
    await postPortalResource(`studio/media/${asset.id}/restore`);
    await refresh();
  }

  if (loading) return <LoadingState label={t('studio.media.loading')} />;
  if (error) return <EmptyState title={t('studio.media.loadError')} message={error} />;

  return (
    <section className="studio-workspace studio-portal">
      <div className="studio-toolbar">
        <label>
          <span>{t('studio.common.search')}</span>
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t('studio.media.searchPlaceholder')} />
        </label>
        <div className="studio-queue-health">
          <span>{t('studio.common.visibleCount', { count: formatNumber(rows.length, locale) })}</span>
          {data.pagination ? <span>{t('studio.common.totalCount', { count: formatNumber(data.pagination.total || rows.length, locale) })}</span> : null}
        </div>
      </div>
      <div className="studio-media-grid studio-media-grid--library">
        {rows.map((asset) => (
          <article key={asset.id} className="studio-media-card">
            <button className="studio-media-card__preview" type="button" onClick={() => setSelected(asset)}>
              <span>{t(asset.mediaType === 'video' ? 'studio.common.video' : 'studio.common.image')}</span>
            </button>
            <strong>{asset.originalFileName}</strong>
            <span>{asset.clientName} / {asset.eventName}</span>
            <div className="studio-card-row">
              <StatusChip value={asset.processingStatus} />
              <StatusChip value={asset.approvalStatus} />
            </div>
            <div className="studio-row-actions">
              {mode === 'library' ? <button type="button" onClick={() => setSelected(asset)}>{t('studio.common.preview')}</button> : null}
              {mode === 'library' ? <button type="button" onClick={() => archive(asset)}>{t('studio.media.archive')}</button> : null}
              {mode === 'library' ? <button type="button" onClick={() => trash(asset)}>{t('studio.media.trash')}</button> : null}
              {mode !== 'library' ? <button type="button" onClick={() => restore(asset)}>{t('studio.media.restore')}</button> : null}
            </div>
          </article>
        ))}
      </div>
      {selected ? <MediaDetail asset={selected} onClose={() => setSelected(null)} onRefresh={refresh} /> : null}
    </section>
  );
}

function MediaDetail({ asset, onClose, onRefresh }) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage || i18n.language;
  const [caption, setCaption] = useState(asset.metadata?.find((item) => item.fieldKey === 'caption')?.fieldValue || '');
  const [message, setMessage] = useState('');

  async function saveMetadata() {
    await patchPortalResource(`studio/media/${asset.id}/metadata`, { fields: { caption } });
    setMessage(t('studio.media.detail.metadataSaved'));
    await onRefresh();
  }

  async function createVersion() {
    await postPortalResource(`studio/media/${asset.id}/versions`, {
      fileName: asset.originalFileName.replace(/(\.[^.]+)?$/, '-edit-v2$1'),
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
        <div className="studio-detail-preview">{t(asset.mediaType === 'video' ? 'studio.media.detail.videoPreview' : 'studio.media.detail.imagePreview')}</div>
        <div className="studio-plane-properties__grid">
          <div><span>{t('studio.media.detail.dimensions')}</span><strong>{t('studio.media.detail.dimensionValue', { width: asset.width ? formatNumber(asset.width, locale) : '—', height: asset.height ? formatNumber(asset.height, locale) : '—' })}</strong></div>
          <div><span>{t('studio.media.detail.checksum')}</span><strong><bdi>{String(asset.checksum || '').slice(0, 12) || '—'}</bdi></strong></div>
          <div><span>{t('studio.common.oneDrive')}</span><strong>{formatEnumLabel(t, asset.oneDriveSyncStatus)}</strong></div>
          <div><span>{t('studio.media.detail.versions')}</span><strong>{formatNumber(asset.versions?.length, locale)}</strong></div>
        </div>
        <label className="studio-task-editor__field">
          <span>{t('studio.media.detail.caption')}</span>
          <textarea value={caption} onChange={(event) => setCaption(event.target.value)} />
        </label>
        <Panel eyebrow={t('studio.media.detail.versions')} title={t('studio.media.detail.versionTimeline')}>
          <div className="studio-version-list">
            {(asset.versions || []).map((version) => (
              <article key={version.id} className="studio-version-card">
                <strong>{t('studio.media.detail.versionName', { type: formatEnumLabel(t, version.versionType), number: formatNumber(version.versionNumber, locale) })}</strong>
                <span><bdi>{version.oneDrivePath}</bdi></span>
                <StatusChip value={version.approvalStatus} />
              </article>
            ))}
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
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage || i18n.language;
  const { data: events } = useStudioResource('studio/events', []);
  const { data: uploads, refresh } = useStudioResource('studio/uploads', []);
  const [form, setForm] = useState({ eventId: '', name: '', photographer: '', assignedTo: '' });
  const [files, setFiles] = useState([]);
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!form.eventId && events?.[0]?.id) setForm((current) => ({ ...current, eventId: events[0].id }));
  }, [events, form.eventId]);

  async function submit(event) {
    event.preventDefault();
    await postPortalResource('studio/uploads', {
      ...form,
      files: files.map((file) => ({ name: file.name, type: file.type, size: file.size, lastModified: file.lastModified }))
    });
    setFiles([]);
    setMessage(t('studio.uploads.registeredMessage'));
    await refresh();
  }

  return (
    <section className="studio-workspace studio-portal">
      <form className="studio-form portal-panel" onSubmit={submit}>
        <div className="studio-form__grid">
          <label><span>{t('studio.common.event')}</span><select required value={form.eventId} onChange={(event) => setForm({ ...form, eventId: event.target.value })}>{events.map((item) => <option key={item.id} value={item.id}>{t('studio.common.namePair', { first: item.clientName, second: item.name })}</option>)}</select></label>
          <label><span>{t('studio.uploads.batchName')}</span><input required value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
          <label><span>{t('studio.uploads.photographer')}</span><input value={form.photographer} onChange={(event) => setForm({ ...form, photographer: event.target.value })} /></label>
          <label><span>{t('studio.common.files')}</span><input multiple type="file" onChange={(event) => setFiles(Array.from(event.target.files || []))} /></label>
        </div>
        <div className="studio-upload-dropzone">
          <strong>{files.length ? t('studio.uploads.filesSelected', { count: formatNumber(files.length, locale) }) : t('studio.uploads.chooseFiles')}</strong>
          <span>{t('studio.uploads.localOnlyHelp')}</span>
        </div>
        <div className="studio-actions"><button className="primary-button" type="submit">{t('studio.uploads.registerBatch')}</button>{message ? <span>{message}</span> : null}</div>
      </form>
      <UploadActivity uploads={uploads} onRefresh={refresh} />
    </section>
  );
}

function UploadActivity({ uploads, onRefresh }) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage || i18n.language;

  async function retry(batch) {
    await postPortalResource(`studio/uploads/${batch.id}/retry`);
    await onRefresh();
  }

  return (
    <Panel eyebrow={t('uploads.activity')} title={t('uploads.processingQueue')}>
      <div className="studio-compact-list">
        {uploads.map((batch) => {
          const display = normalizeUploadBatchDisplay(batch);
          const oneDriveStatus = t(`uploads.status.${display.oneDriveStatus}`, {
            defaultValue: formatEnumLabel(t, display.oneDriveStatus)
          });
          const status = t(`uploads.status.${display.status}`, {
            defaultValue: formatEnumLabel(t, display.status)
          });

          return (
            <article key={batch.id} className="studio-list-card studio-list-card--wide">
              <div>
                <strong>{batch.name}</strong>
                <span>{t('uploads.batchDetails', {
                  event: batch.eventName,
                  uploader: batch.uploaderName,
                  status: oneDriveStatus,
                  date: batch.startedAt ? formatDateTime(batch.startedAt, locale, t('uploads.notRecorded')) : t('uploads.notRecorded')
                })}</span>
              </div>
              <div className="studio-progress-bar" aria-label={t('studio.common.progressValue', { value: formatNumber(display.progress, locale) })}><span style={{ width: `${display.progress}%` }} /></div>
              <StatusChip value={display.status} label={status} />
              {display.retryEnabled ? <button type="button" onClick={() => retry(batch)}>{t('uploads.retryFailed')}</button> : <span className="studio-muted">{t('uploads.noOneDriveUpload')}</span>}
            </article>
          );
        })}
      </div>
    </Panel>
  );
}

function UploadActivityPage() {
  const { t } = useTranslation();
  const { data: uploads, loading, error, refresh } = useStudioResource('studio/uploads', []);
  if (loading) return <LoadingState label={t('uploads.loading')} />;
  if (error) return <EmptyState title={t('uploads.loadError')} message={error} />;
  return (
    <section className="studio-workspace studio-portal">
      <UploadActivity uploads={uploads} onRefresh={refresh} />
    </section>
  );
}

function PackagesPage({ mode = 'pr' }) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage || i18n.language;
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
              <div><span>{t('studio.packages.items')}</span><strong>{formatNumber(pkg.items?.length, locale)}</strong></div>
              <div><span>{t('studio.packages.version')}</span><strong>{formatNumber(pkg.currentVersion?.versionNumber || 1, locale)}</strong></div>
              <div><span>{t('studio.packages.accountManager')}</span><strong>{pkg.accountManagerName}</strong></div>
              <div><span>{t('studio.common.deadline')}</span><strong>{formatDate(pkg.deadline, locale, t('studio.common.noDate'))}</strong></div>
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
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage || i18n.language;
  const { user } = useAuth();
  const { data: reviews, loading, error, refresh } = useStudioResource('studio/reviews', []);
  const [comment, setComment] = useState('');

  async function complete(review, action) {
    await postPortalResource(`studio/reviews/${review.id}/complete`, { action, comment });
    setComment('');
    await refresh();
  }

  if (loading) return <LoadingState label={t('studio.reviews.loading')} />;
  if (error) return <EmptyState title={t('studio.reviews.loadError')} message={error} />;

  return (
    <section className="studio-workspace studio-portal">
      <div className="studio-package-grid">
        {reviews.map((review) => (
          <article key={review.id} className="portal-panel studio-package-card">
            <div className="studio-drawer__header"><div><p className="eyebrow">{t('studio.reviews.eyebrow')}</p><h3>{review.packageName}</h3></div><StatusChip value={review.status} /></div>
            <p>{review.generalComment || t('studio.reviews.noComment')}</p>
            <span>{t('studio.reviews.requestedByDue', { name: review.requestedByName, date: formatDate(review.deadline, locale, t('studio.common.noDate')) })}</span>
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
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage || i18n.language;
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
            <div><strong>{note.content}</strong><span>{t('studio.notes.details', { author: note.authorName, date: formatDateTime(note.createdAt, locale, t('studio.common.notRecorded')), visibility: formatEnumLabel(t, note.visibility) })}</span></div>
            <StatusChip value={note.resolved ? 'completed' : note.priority} />
            <button type="button" onClick={() => resolve(note)}>{t(note.resolved ? 'studio.notes.reopen' : 'studio.notes.resolve')}</button>
          </article>
        ))}
      </div>
    </section>
  );
}

function NotificationsPage() {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage || i18n.language;
  const { data: notifications, loading, error, refresh } = useStudioResource('studio/notifications', []);

  async function markAll() {
    await postPortalResource('studio/notifications/read-all');
    await refresh();
  }

  async function markOne(notification) {
    await postPortalResource(`studio/notifications/${notification.id}/read`);
    await refresh();
  }

  if (loading) return <LoadingState label={t('studio.notifications.loading')} />;
  if (error) return <EmptyState title={t('studio.notifications.loadError')} message={error} />;

  return (
    <section className="studio-workspace studio-portal">
      <Panel eyebrow={t('studio.notifications.eyebrow')} title={t('studio.notifications.title')} actions={<button type="button" onClick={markAll}>{t('studio.notifications.markAllRead')}</button>}>
        <div className="studio-compact-list">
          {notifications.map((notification) => (
            <article key={notification.id} className={`studio-list-card studio-list-card--wide ${notification.readAt ? '' : 'studio-list-card--unread'}`}>
              <div><strong>{notification.title}</strong><span>{t('studio.notifications.details', { message: notification.message, date: formatDateTime(notification.createdAt, locale, t('studio.common.notRecorded')) })}</span></div>
              <StatusChip value={notification.type} />
              {!notification.readAt ? <button type="button" onClick={() => markOne(notification)}>{t('studio.notifications.markRead')}</button> : null}
            </article>
          ))}
        </div>
      </Panel>
    </section>
  );
}

export function StudioPortalPage({ slug }) {
  if (slug === 'dashboard') return <StudioDashboardPage />;
  if (slug === 'tasks') return <StudioTasksPage />;
  if (slug === 'media') return <StudioMediaPage />;
  if (slug === 'upload') return <UploadPage />;
  if (slug === 'uploads') return <UploadActivityPage />;
  if (slug === 'metadata') return <StudioMediaPage />;
  if (slug === 'pr') return <PackagesPage />;
  if (slug === 'publish') return <PackagesPage mode="publish" />;
  if (slug === 'reviews') return <ReviewsPage />;
  if (slug === 'notes') return <NotesPage />;
  if (slug === 'notifications') return <NotificationsPage />;
  if (slug === 'archive') return <StudioMediaPage mode="archive" />;
  if (slug === 'trash') return <StudioMediaPage mode="trash" />;
  return null;
}
