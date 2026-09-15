import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { resolveApiAssetUrl } from '@shared/services/api.js';
import { accountManagerAdminApi } from '../services/accountManagerAdminApi.js';
import { AdminActionMessage, AdminPage, AdminResourceState, AdminSection, AdminStatus, AdminSummaryCards, humanize, useAdminAction, useAdminResource } from '../components/AccountManagerAdminUi.jsx';

const PAGE_SIZE = 50;
const ORGANIZE_POLL_MS = 3000;
const ACTIVE_ORGANIZATION_STATUSES = new Set(['QUEUED', 'ORGANIZING']);
const RESOLVED_STATUSES = new Set(['APPROVED', 'SEARCHABLE']);

function confidenceLabelFor(value) {
  const confidence = Number(value);
  if (!Number.isFinite(confidence)) return 'low';
  return confidence >= 85 ? 'high' : confidence >= 60 ? 'medium' : 'low';
}

function categoryLabel(category) {
  return category?.name || humanize(category?.key || category?.id || '');
}

function findCategory(categories, value) {
  const candidate = String(value || '').trim().toLowerCase();
  if (!candidate) return null;
  return categories.find((category) => [category.key, category.id, category.name, category.folderName]
    .filter(Boolean).some((entry) => String(entry).trim().toLowerCase() === candidate)) || null;
}

export function PhotographerTaskReviewPage({ taskId }) {
  const { t } = useTranslation();
  const task = useAdminResource(() => accountManagerAdminApi.photographerTask(taskId), `photographer-task:${taskId}`);
  const summary = useAdminResource(() => accountManagerAdminApi.photographerTaskMediaSummary(taskId), `photographer-task-summary:${taskId}`);
  const action = useAdminAction();

  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [aiCategoryFilter, setAiCategoryFilter] = useState('');
  const [confidenceFilter, setConfidenceFilter] = useState('');
  const [search, setSearch] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const media = useAdminResource(
    () => accountManagerAdminApi.photographerTaskMedia(taskId, { page, limit: PAGE_SIZE, status: statusFilter, category: categoryFilter, aiCategory: aiCategoryFilter, confidence: confidenceFilter, search }),
    `photographer-task-media:${taskId}:${page}:${statusFilter}:${categoryFilter}:${aiCategoryFilter}:${confidenceFilter}:${search}`
  );

  const [selectedMedia, setSelectedMedia] = useState([]);
  const [bulkCategory, setBulkCategory] = useState('');
  const [previewMedia, setPreviewMedia] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const preloadedPreviewUrls = useRef(new Set());
  const [brokenThumbnails, setBrokenThumbnails] = useState(() => new Set());
  const [showOrganizeConfirmation, setShowOrganizeConfirmation] = useState(false);
  const [reassignTo, setReassignTo] = useState('');
  const [organizationStatus, setOrganizationStatus] = useState(null);
  const pollTimer = useRef(null);

  const taskData = task.data || {};
  const reviewCategories = taskData.reviewCategories || taskData.categories || [];
  const items = media.data?.items || [];
  const pagination = media.data?.pagination || { page: 1, limit: PAGE_SIZE, total: 0, totalPages: 1 };
  const counts = summary.data || { total: 0, approved: 0, needsReview: 0, missingCategory: 0, organized: 0 };
  const selectedSet = new Set(selectedMedia.map(String));
  const allVisibleSelected = items.length > 0 && items.every((item) => selectedSet.has(String(item.id)));

  function refreshAfterChange() {
    media.retry();
    summary.retry();
  }

  function stopPolling() {
    if (pollTimer.current) { clearTimeout(pollTimer.current); pollTimer.current = null; }
  }

  async function pollOrganizationStatus() {
    try {
      const result = await accountManagerAdminApi.photographerTaskOrganizationStatus(taskId);
      setOrganizationStatus(result);
      if (result && ACTIVE_ORGANIZATION_STATUSES.has(result.status)) {
        pollTimer.current = setTimeout(pollOrganizationStatus, ORGANIZE_POLL_MS);
      } else {
        stopPolling();
      }
    } catch {
      // Keep the last known status visible; a manual reload will re-check.
    }
  }

  useEffect(() => {
    pollOrganizationStatus();
    return stopPolling;
    // Only re-poll when navigating to a different task; filters/pagination
    // must not restart the organization poll loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskId]);

  function toggleMedia(id) {
    setSelectedMedia((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id]);
  }
  function selectAllVisible() { setSelectedMedia(items.map((item) => item.id)); }
  function clearSelection() { setSelectedMedia([]); }

  function largePreviewUrl(mediaId) {
    return resolveApiAssetUrl(accountManagerAdminApi.photographerTaskThumbnailUrl(taskId, mediaId, 'large'));
  }
  function preloadPreview(mediaId) {
    if (!mediaId) return;
    const url = largePreviewUrl(mediaId);
    if (preloadedPreviewUrls.current.has(url)) return;
    preloadedPreviewUrls.current.add(url);
    const image = new Image();
    image.src = url;
  }
  function previewItem(item) {
    if (!item) return;
    // Already-preloaded neighbors resolve from the browser cache, so the
    // enlarged image swaps instantly instead of blanking while it fetches.
    setPreviewLoading(!preloadedPreviewUrls.current.has(largePreviewUrl(item.id)));
    setPreviewMedia(item);
  }
  const previewIndex = previewMedia ? items.findIndex((item) => String(item.id) === String(previewMedia.id)) : -1;

  useEffect(() => {
    if (!previewMedia || previewIndex === -1) return;
    preloadPreview(items[previewIndex - 1]?.id);
    preloadPreview(items[previewIndex + 1]?.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewMedia, previewIndex, items]);

  async function changeCategory(mediaIds, categoryKey, aiCategoryByMediaId = {}) {
    const result = await action.run(() => accountManagerAdminApi.changePhotographyMediaCategory(taskId, { mediaIds, categoryKey, aiCategoryByMediaId }), t('accountManagerAdmin.photographerReview.finalCategoryUpdated'));
    if (result) { clearSelection(); refreshAfterChange(); }
    return result;
  }

  async function approveMedia(mediaIds, categoryByMediaId) {
    const result = await action.run(() => accountManagerAdminApi.approvePhotographyMedia(taskId, { mediaIds, categoryByMediaId }), t('accountManagerAdmin.photographerReview.mediaApproved'));
    if (result) { clearSelection(); refreshAfterChange(); }
    return result;
  }

  function acceptAi(itemsToAccept) {
    const categoryByMediaId = Object.fromEntries(itemsToAccept.map((item) => {
      const category = findCategory(reviewCategories, item.aiSuggestedCategory || item.aiCategory);
      return [item.id, category?.key || category?.id || item.aiSuggestedCategory || item.aiCategory];
    }));
    return approveMedia(itemsToAccept.map((item) => item.id), categoryByMediaId);
  }

  async function refreshAfterTaskAction(operation) {
    const result = await action.run(operation, t('accountManagerAdmin.messages.actionCompleted'));
    if (result?.taskNumber) task.setData(result);
    else if (result) task.retry();
  }

  async function startOrganize(approvedOnly) {
    const result = await action.run(() => accountManagerAdminApi.organizePhotographerTaskEvent(taskId, { approvedOnly }));
    if (!result) return;
    setShowOrganizeConfirmation(false);
    setOrganizationStatus({ status: result.status || 'QUEUED', total: 0, processed: 0, succeeded: 0, failed: 0 });
    stopPolling();
    pollOrganizationStatus();
  }

  const organizing = organizationStatus && ACTIVE_ORGANIZATION_STATUSES.has(organizationStatus.status);
  const organizeFailed = organizationStatus && ['PARTIAL_FAILURE', 'FAILED'].includes(organizationStatus.status);
  const organizePercent = organizationStatus?.total ? Math.round((organizationStatus.processed / organizationStatus.total) * 100) : 0;

  const rk = (key) => t(`accountManagerAdmin.photographerReview.${key}`);

  return (
    <AdminPage title={taskData.taskNumber || taskData.title || rk('defaultTitle')} description={`${taskData.clientName || ''}${taskData.eventName ? ` · ${taskData.eventName}` : ''}`}>
      <AdminActionMessage action={action} />
      <AdminResourceState resource={task}>
        <AdminSummaryCards items={[
          { label: rk('summary.status'), value: taskData.status || '—' },
          { label: rk('summary.totalPhotos'), value: counts.total },
          { label: rk('summary.approved'), value: counts.approved },
          { label: rk('summary.needsReview'), value: counts.needsReview },
          { label: rk('summary.missingCategory'), value: counts.missingCategory },
          { label: rk('summary.organized'), value: counts.organized },
        ]} />

        <AdminSection title={rk('commandCenter')}>
          {taskData.currentLink?.publicUrl || taskData.currentLink?.uploadUrl ? (
            <div className="connection-card"><div className="connection-card__copy"><strong>{rk('copySecretNotice')}</strong><p>{`${window.location.origin}${taskData.currentLink.publicUrl || taskData.currentLink.uploadUrl}`}</p></div><button className="primary-button" type="button" onClick={() => navigator.clipboard?.writeText(`${window.location.origin}${taskData.currentLink.publicUrl || taskData.currentLink.uploadUrl}`)}>{rk('copySecureLink')}</button></div>
          ) : null}
          <div className="studio-actions">
            <button className="secondary-button" type="button" onClick={() => refreshAfterTaskAction(() => accountManagerAdminApi.regeneratePhotographerTaskLink(taskId))}>{rk('regenerateSecureLink')}</button>
            <button className="secondary-button" type="button" onClick={() => refreshAfterTaskAction(() => accountManagerAdminApi.revokePhotographerTaskLink(taskId))}>{rk('revokeLink')}</button>
            <button className="secondary-button" type="button" onClick={() => refreshAfterTaskAction(() => accountManagerAdminApi.retryPhotographerTask(taskId))}>{rk('retryFailedUpload')}</button>
            <button className="secondary-button" type="button" disabled={['under_review', 'am_editing'].includes(String(taskData.status || '').toLowerCase())} onClick={() => refreshAfterTaskAction(() => accountManagerAdminApi.startPhotographyReview(taskId))}>{rk('startReview')}</button>
          </div>
          <div className="field-grid field-grid--double">
            <label className="field"><span>{rk('accountManagerIdLabel')}</span><input value={reassignTo} onChange={(event) => setReassignTo(event.target.value)} /></label>
            <button className="secondary-button" type="button" disabled={!reassignTo} onClick={() => refreshAfterTaskAction(() => accountManagerAdminApi.reassignPhotographerTask(taskId, reassignTo))}>{rk('reassignAccountManager')}</button>
          </div>
        </AdminSection>

        <AdminSection title={rk('approveOrganizeTitle')} description={rk('approveOrganizeDescription')}>
          {organizing ? (
            <div className="organize-progress" role="status" aria-live="polite">
              <strong>{rk('organizingEvent')}</strong>
              <progress max={Math.max(1, organizationStatus.total)} value={organizationStatus.processed} />
              <span>{rk('progressCount').replace('{{processed}}', organizationStatus.processed).replace('{{total}}', organizationStatus.total).replace('{{percent}}', organizePercent)}</span>
            </div>
          ) : (
            <div className="studio-actions">
              {organizeFailed ? (
                <span className="organize-progress__summary">
                  {rk('succeededFailed').replace('{{succeeded}}', organizationStatus.succeeded).replace('{{failed}}', organizationStatus.failed)}
                  <button className="secondary-button" type="button" disabled={action.pending} onClick={() => startOrganize(true)}>{rk('retryFailed')}</button>
                </span>
              ) : null}
              <button className="primary-button" type="button" disabled={action.pending} onClick={() => setShowOrganizeConfirmation(true)}>{rk('approveOrganizeEvent')}</button>
            </div>
          )}
          {showOrganizeConfirmation ? (
            <div className="portal-panel">
              <strong>{rk('approveEventMediaTitle')}</strong>
              <p>{t('accountManagerAdmin.photographerReview.needsReviewNotice', { count: counts.needsReview })}</p>
              <div className="studio-actions">
                <button className="secondary-button" type="button" onClick={() => setShowOrganizeConfirmation(false)}>{t('accountManagerAdmin.eventForm.cancel')}</button>
                <button className="secondary-button" type="button" disabled={action.pending} onClick={() => startOrganize(true)}>{rk('approveReviewedOnly')}</button>
                <button className="primary-button" type="button" disabled={action.pending || counts.needsReview > 0} onClick={() => startOrganize(false)}>{rk('approveOrganizeEvent')}</button>
              </div>
            </div>
          ) : null}
        </AdminSection>

        <AdminSection title={rk('imagesToReviewTitle')} description={rk('imagesToReviewDescription')}>
          <div className="admin-filter-bar">
            <label className="field"><span>{t('accountManagerAdmin.labels.status')}</span><select value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setPage(1); }}>
              <option value="">{rk('allStatuses')}</option>
              <option value="NEEDS_REVIEW">{rk('needsReviewOption')}</option>
              <option value="REVIEWED">{rk('reviewedOption')}</option>
              <option value="APPROVED">{rk('approvedOption')}</option>
              <option value="SEARCHABLE">{rk('organizedOption')}</option>
              <option value="ORGANIZATION_FAILED">{rk('organizationFailedOption')}</option>
            </select></label>
            <label className="field"><span>{rk('finalCategoryLabel')}</span><select value={categoryFilter} onChange={(event) => { setCategoryFilter(event.target.value); setPage(1); }}>
              <option value="">{rk('allCategories')}</option>
              {reviewCategories.map((category) => <option key={category.key || category.id} value={category.key || category.id}>{categoryLabel(category)}</option>)}
            </select></label>
            <label className="field"><span>{rk('aiCategoryLabel')}</span><select value={aiCategoryFilter} onChange={(event) => { setAiCategoryFilter(event.target.value); setPage(1); }}>
              <option value="">{rk('allAiCategories')}</option>
              {reviewCategories.map((category) => <option key={category.key || category.id} value={category.key || category.id}>{categoryLabel(category)}</option>)}
            </select></label>
            <label className="field"><span>{rk('confidenceLabel')}</span><select value={confidenceFilter} onChange={(event) => { setConfidenceFilter(event.target.value); setPage(1); }}>
              <option value="">{rk('allConfidence')}</option>
              <option value="high">{rk('high')}</option>
              <option value="medium">{rk('medium')}</option>
              <option value="low">{rk('low')}</option>
            </select></label>
            <form onSubmit={(event) => { event.preventDefault(); setSearch(searchInput); setPage(1); }}>
              <label className="field"><span>{rk('filenameLabel')}</span><input value={searchInput} onChange={(event) => setSearchInput(event.target.value)} type="search" /></label>
              <button className="secondary-button" type="submit">{rk('apply')}</button>
            </form>
          </div>

          <label className="admin-select-visible">
            <input type="checkbox" checked={allVisibleSelected} onChange={(event) => (event.target.checked ? selectAllVisible() : clearSelection())} />
            {` ${t('accountManagerAdmin.photographerReview.selectVisiblePhotos', { count: items.length })}`}
          </label>

          <AdminResourceState resource={media} emptyMessage={rk('noPhotosMatch')}>
            <div className="photography-gallery">{items.map((item) => {
              const confidence = Number(item.aiConfidence);
              const confidenceLabel = confidenceLabelFor(confidence);
              const selected = selectedSet.has(String(item.id));
              const fileName = item.originalFileName || item.fileName || rk('unnamedFile');
              const resolved = RESOLVED_STATUSES.has(String(item.reviewStatus || '').toUpperCase());
              const aiCategory = findCategory(reviewCategories, item.aiSuggestedCategory || item.aiCategory);
              const thumbnailBroken = brokenThumbnails.has(item.id);
              return (
                <article className={`photography-thumb ${selected ? 'photography-thumb--selected' : ''}`} key={item.id}>
                  <div className="photography-thumb__selector">
                    <button className="photography-thumb__view" type="button" aria-label={`${rk('viewOriginal')}: ${fileName}`} onClick={() => previewItem(item)}>
                      {!thumbnailBroken ? (
                        <img
                          src={resolveApiAssetUrl(accountManagerAdminApi.photographerTaskThumbnailUrl(taskId, item.id, 'medium'))}
                          alt=""
                          loading="lazy"
                          onError={() => setBrokenThumbnails((current) => (current.has(item.id) ? current : new Set(current).add(item.id)))}
                        />
                      ) : <span className="photography-thumb__placeholder">{rk('previewUnavailable')}</span>}
                    </button>
                    <button className="photography-thumb__check" type="button" aria-pressed={selected} aria-label={`${selected ? 'Deselect' : 'Select'} ${fileName}`} onClick={() => toggleMedia(item.id)}>✓</button>
                    <span className={`media-review-tray__confidence media-review-tray__confidence--${confidenceLabel}`}>{Number.isFinite(confidence) ? `${confidence}%` : rk('needsReviewBadge')}</span>
                  </div>
                  <button className="text-button" type="button" onClick={() => previewItem(item)}>{fileName}</button>
                  <small>{t('accountManagerAdmin.photographerReview.aiPrefix', { value: item.aiSuggestedCategory || item.aiCategory || rk('noDetection') })}</small>
                  {item.detections?.length ? <small className="photography-thumb__detections">{item.detections.slice(0, 2).map((detection) => detection.label).join(', ')}{item.detections.length > 2 ? ` +${item.detections.length - 2}` : ''}</small> : null}
                  <AdminStatus value={item.reviewStatus || item.processingStatus || item.status} />
                  <label className="media-review-tray__move"><span>{rk('finalCategoryLabel')}</span><select value="" disabled={action.pending} onChange={(event) => { if (event.target.value) changeCategory([item.id], event.target.value); }}>
                    <option value="">{rk('chooseCategory')}</option>
                    {reviewCategories.map((category) => <option key={category.key || category.id} value={category.key || category.id}>{categoryLabel(category)}</option>)}
                  </select></label>
                  <div className="studio-actions">
                    {!resolved && aiCategory ? <button className="secondary-button" type="button" disabled={action.pending} onClick={() => acceptAi([item])}>{rk('acceptAi')}</button> : null}
                    {!resolved ? <button className="secondary-button" type="button" disabled={action.pending} onClick={() => approveMedia([item.id])}>{rk('approve')}</button> : null}
                  </div>
                </article>
              );
            })}</div>
            <nav className="am-pagination" aria-label={rk('mediaPagination')}>
              <button type="button" disabled={pagination.page <= 1} onClick={() => setPage((value) => Math.max(1, value - 1))}>{rk('previous')}</button>
              <span>{t('accountManagerAdmin.photographerReview.pageOf', { page: pagination.page, pages: pagination.totalPages, total: pagination.total })}</span>
              <button type="button" disabled={pagination.page >= pagination.totalPages} onClick={() => setPage((value) => Math.min(pagination.totalPages, value + 1))}>{rk('next')}</button>
            </nav>
          </AdminResourceState>
        </AdminSection>

        {selectedMedia.length ? (
          <div className="bulk-toolbar" role="toolbar" aria-label={rk('bulkToolbarLabel')}>
            <strong>{t('accountManagerAdmin.photographerReview.selectedCount', { count: selectedMedia.length })}</strong>
            <button className="secondary-button" type="button" disabled={action.pending} onClick={() => acceptAi(items.filter((item) => selectedSet.has(String(item.id))))}>{rk('acceptAi')}</button>
            <label className="field field--inline"><span>{rk('setCategory')}</span><select value={bulkCategory} onChange={(event) => setBulkCategory(event.target.value)}>
              <option value="">{rk('chooseEllipsis')}</option>
              {reviewCategories.map((category) => <option key={category.key || category.id} value={category.key || category.id}>{categoryLabel(category)}</option>)}
            </select></label>
            <button className="secondary-button" type="button" disabled={!bulkCategory || action.pending} onClick={() => changeCategory(selectedMedia, bulkCategory)}>{rk('applyCategory')}</button>
            <button className="primary-button" type="button" disabled={action.pending} onClick={() => approveMedia(selectedMedia)}>{rk('approveSelected')}</button>
            <button className="text-button" type="button" onClick={clearSelection}>{rk('clear')}</button>
          </div>
        ) : null}

        {previewMedia ? (
          <div className="studio-media-preview-modal" role="dialog" aria-modal="true" aria-label={previewMedia.originalFileName || previewMedia.fileName}>
            <div className="studio-media-preview-modal__backdrop" onClick={() => setPreviewMedia(null)} />
            <section className="studio-media-preview-modal__panel">
              <header>
                <div><h3>{previewMedia.originalFileName || previewMedia.fileName}</h3><p>{t('accountManagerAdmin.photographerReview.aiPrefix', { value: previewMedia.aiSuggestedCategory || previewMedia.aiCategory || rk('noDetection') })} · {previewMedia.aiConfidence ?? '—'}%</p></div>
                <div className="studio-media-preview-modal__header-actions">
                  <span className="studio-media-preview-modal__counter">{previewIndex + 1} / {items.length}</span>
                  <a className="text-button" href={resolveApiAssetUrl(accountManagerAdminApi.photographerTaskPreviewUrl(taskId, previewMedia.id))} target="_blank" rel="noreferrer">{rk('viewOriginal')}</a>
                  <button className="text-button" type="button" onClick={() => setPreviewMedia(null)}>{t('accountManagerAdmin.eventForm.close')}</button>
                </div>
              </header>
              <div className={`studio-media-preview-modal__image ${previewLoading ? 'studio-media-preview-modal__image--loading' : ''}`}>
                <img
                  key={previewMedia.id}
                  src={largePreviewUrl(previewMedia.id)}
                  alt={previewMedia.originalFileName || previewMedia.fileName}
                  onLoad={() => setPreviewLoading(false)}
                  onError={() => setPreviewLoading(false)}
                />
                {previewLoading ? <span className="studio-media-preview-modal__spinner" role="status" aria-label={rk('loadingImage')} /> : null}
                <button className="studio-media-preview-modal__nav studio-media-preview-modal__nav--previous" type="button" aria-label={rk('previousImage')} disabled={previewIndex <= 0} onClick={() => previewItem(items[previewIndex - 1])}>‹</button>
                <button className="studio-media-preview-modal__nav studio-media-preview-modal__nav--next" type="button" aria-label={rk('nextImage')} disabled={previewIndex < 0 || previewIndex >= items.length - 1} onClick={() => previewItem(items[previewIndex + 1])}>›</button>
              </div>
              <footer className="studio-media-preview-modal__footer">
                <dl>
                  <div><dt>{t('accountManagerAdmin.labels.status')}</dt><dd>{humanize(previewMedia.reviewStatus || previewMedia.processingStatus || previewMedia.status)}</dd></div>
                  <div><dt>{rk('finalCategoryLabel')}</dt><dd>{previewMedia.finalCategory || previewMedia.reviewedCategory ? humanize(previewMedia.finalCategory || previewMedia.reviewedCategory) : rk('notAssigned')}</dd></div>
                </dl>
                <label className="media-review-tray__move"><span>{rk('finalCategoryLabel')}</span><select value="" disabled={action.pending} onChange={(event) => { if (event.target.value) { changeCategory([previewMedia.id], event.target.value); setPreviewMedia(null); } }}>
                  <option value="">{rk('chooseCategory')}</option>
                  {reviewCategories.map((category) => <option key={category.key || category.id} value={category.key || category.id}>{categoryLabel(category)}</option>)}
                </select></label>
              </footer>
            </section>
          </div>
        ) : null}

        <AdminSection title={rk('auditHistoryTitle')}><div className="activity-list">{(taskData.activity || []).map((item) => <article className="activity-item" key={item.id}><span className="activity-dot activity-dot--blue" /><div><strong>{item.action}</strong><p>{item.detail || item.resource || ''}</p><small>{item.createdAt || item.created_at}</small></div></article>)}</div></AdminSection>
      </AdminResourceState>
    </AdminPage>
  );
}
