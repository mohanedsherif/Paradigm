import { useEffect, useRef, useState } from 'react';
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

  function previewItem(item) { setPreviewMedia(item); }
  const previewIndex = previewMedia ? items.findIndex((item) => String(item.id) === String(previewMedia.id)) : -1;

  async function changeCategory(mediaIds, categoryKey, aiCategoryByMediaId = {}) {
    const result = await action.run(() => accountManagerAdminApi.changePhotographyMediaCategory(taskId, { mediaIds, categoryKey, aiCategoryByMediaId }), 'Final category updated.');
    if (result) { clearSelection(); refreshAfterChange(); }
    return result;
  }

  async function approveMedia(mediaIds, categoryByMediaId) {
    const result = await action.run(() => accountManagerAdminApi.approvePhotographyMedia(taskId, { mediaIds, categoryByMediaId }), 'Media approved.');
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
    const result = await action.run(operation, 'Action completed.');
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

  return (
    <AdminPage title={taskData.taskNumber || taskData.title || 'Photographer Task'} description={`${taskData.clientName || ''}${taskData.eventName ? ` · ${taskData.eventName}` : ''}`}>
      <AdminActionMessage action={action} />
      <AdminResourceState resource={task}>
        <AdminSummaryCards items={[
          { label: 'Status', value: taskData.status || '—' },
          { label: 'Total Photos', value: counts.total },
          { label: 'Approved', value: counts.approved },
          { label: 'Needs Review', value: counts.needsReview },
          { label: 'Missing Category', value: counts.missingCategory },
          { label: 'Organized', value: counts.organized },
        ]} />

        <AdminSection title="Command Center">
          {taskData.currentLink?.publicUrl || taskData.currentLink?.uploadUrl ? (
            <div className="connection-card"><div className="connection-card__copy"><strong>Copy this regenerated secret now</strong><p>{`${window.location.origin}${taskData.currentLink.publicUrl || taskData.currentLink.uploadUrl}`}</p></div><button className="primary-button" type="button" onClick={() => navigator.clipboard?.writeText(`${window.location.origin}${taskData.currentLink.publicUrl || taskData.currentLink.uploadUrl}`)}>Copy secure link</button></div>
          ) : null}
          <div className="studio-actions">
            <button className="secondary-button" type="button" onClick={() => refreshAfterTaskAction(() => accountManagerAdminApi.regeneratePhotographerTaskLink(taskId))}>Regenerate secure link</button>
            <button className="secondary-button" type="button" onClick={() => refreshAfterTaskAction(() => accountManagerAdminApi.revokePhotographerTaskLink(taskId))}>Revoke link</button>
            <button className="secondary-button" type="button" onClick={() => refreshAfterTaskAction(() => accountManagerAdminApi.retryPhotographerTask(taskId))}>Retry failed upload</button>
            <button className="secondary-button" type="button" disabled={['under_review', 'am_editing'].includes(String(taskData.status || '').toLowerCase())} onClick={() => refreshAfterTaskAction(() => accountManagerAdminApi.startPhotographyReview(taskId))}>Start Review</button>
          </div>
          <div className="field-grid field-grid--double">
            <label className="field"><span>Account Manager ID</span><input value={reassignTo} onChange={(event) => setReassignTo(event.target.value)} /></label>
            <button className="secondary-button" type="button" disabled={!reassignTo} onClick={() => refreshAfterTaskAction(() => accountManagerAdminApi.reassignPhotographerTask(taskId, reassignTo))}>Reassign Account Manager</button>
          </div>
        </AdminSection>

        <AdminSection title="Approve & Organize Event" description="Organization runs as a background job — approved photos are moved into the final OneDrive structure without blocking this page.">
          {organizing ? (
            <div className="organize-progress" role="status" aria-live="polite">
              <strong>Organizing Event…</strong>
              <progress max={Math.max(1, organizationStatus.total)} value={organizationStatus.processed} />
              <span>{organizationStatus.processed} / {organizationStatus.total} ({organizePercent}%)</span>
            </div>
          ) : (
            <div className="studio-actions">
              {organizeFailed ? (
                <span className="organize-progress__summary">
                  {organizationStatus.succeeded} succeeded, {organizationStatus.failed} failed
                  <button className="secondary-button" type="button" disabled={action.pending} onClick={() => startOrganize(true)}>Retry Failed</button>
                </span>
              ) : null}
              <button className="primary-button" type="button" disabled={action.pending} onClick={() => setShowOrganizeConfirmation(true)}>Approve &amp; Organize Event</button>
            </div>
          )}
          {showOrganizeConfirmation ? (
            <div className="portal-panel">
              <strong>Approve Event Media</strong>
              <p>{counts.needsReview} images still need review. Final organization creates only the required category folders and makes approved media searchable.</p>
              <div className="studio-actions">
                <button className="secondary-button" type="button" onClick={() => setShowOrganizeConfirmation(false)}>Cancel</button>
                <button className="secondary-button" type="button" disabled={action.pending} onClick={() => startOrganize(true)}>Approve Reviewed Only</button>
                <button className="primary-button" type="button" disabled={action.pending || counts.needsReview > 0} onClick={() => startOrganize(false)}>Approve &amp; Organize Event</button>
              </div>
            </div>
          ) : null}
        </AdminSection>

        <AdminSection title="Images to Review" description="Filters and pagination run server-side — this page never downloads the full event.">
          <div className="admin-filter-bar">
            <label className="field"><span>Status</span><select value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setPage(1); }}>
              <option value="">All statuses</option>
              <option value="NEEDS_REVIEW">Needs Review</option>
              <option value="REVIEWED">Reviewed</option>
              <option value="APPROVED">Approved</option>
              <option value="SEARCHABLE">Organized</option>
              <option value="ORGANIZATION_FAILED">Organization Failed</option>
            </select></label>
            <label className="field"><span>Final Category</span><select value={categoryFilter} onChange={(event) => { setCategoryFilter(event.target.value); setPage(1); }}>
              <option value="">All categories</option>
              {reviewCategories.map((category) => <option key={category.key || category.id} value={category.key || category.id}>{categoryLabel(category)}</option>)}
            </select></label>
            <label className="field"><span>AI Category</span><select value={aiCategoryFilter} onChange={(event) => { setAiCategoryFilter(event.target.value); setPage(1); }}>
              <option value="">All AI categories</option>
              {reviewCategories.map((category) => <option key={category.key || category.id} value={category.key || category.id}>{categoryLabel(category)}</option>)}
            </select></label>
            <label className="field"><span>Confidence</span><select value={confidenceFilter} onChange={(event) => { setConfidenceFilter(event.target.value); setPage(1); }}>
              <option value="">All confidence</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select></label>
            <form onSubmit={(event) => { event.preventDefault(); setSearch(searchInput); setPage(1); }}>
              <label className="field"><span>Filename</span><input value={searchInput} onChange={(event) => setSearchInput(event.target.value)} type="search" /></label>
              <button className="secondary-button" type="submit">Apply</button>
            </form>
          </div>

          <label className="admin-select-visible">
            <input type="checkbox" checked={allVisibleSelected} onChange={(event) => (event.target.checked ? selectAllVisible() : clearSelection())} />
            {` Select ${items.length} visible photo${items.length === 1 ? '' : 's'}`}
          </label>

          <AdminResourceState resource={media} emptyMessage="No photos match the selected filters.">
            <div className="photography-gallery">{items.map((item) => {
              const confidence = Number(item.aiConfidence);
              const confidenceLabel = confidenceLabelFor(confidence);
              const selected = selectedSet.has(String(item.id));
              const fileName = item.originalFileName || item.fileName || 'Unnamed file';
              const resolved = RESOLVED_STATUSES.has(String(item.reviewStatus || '').toUpperCase());
              const aiCategory = findCategory(reviewCategories, item.aiSuggestedCategory || item.aiCategory);
              const thumbnailBroken = brokenThumbnails.has(item.id);
              return (
                <article className={`photography-thumb ${selected ? 'photography-thumb--selected' : ''}`} key={item.id}>
                  <button className="photography-thumb__selector" type="button" aria-pressed={selected} onClick={() => toggleMedia(item.id)}>
                    {!thumbnailBroken ? (
                      <img
                        src={resolveApiAssetUrl(accountManagerAdminApi.photographerTaskThumbnailUrl(taskId, item.id, 'medium'))}
                        alt=""
                        loading="lazy"
                        onError={() => setBrokenThumbnails((current) => (current.has(item.id) ? current : new Set(current).add(item.id)))}
                      />
                    ) : <span className="photography-thumb__placeholder">Preview unavailable</span>}
                    <span className="photography-thumb__check" aria-hidden="true">✓</span>
                    <span className={`media-review-tray__confidence media-review-tray__confidence--${confidenceLabel}`}>{Number.isFinite(confidence) ? `${confidence}%` : 'Needs review'}</span>
                  </button>
                  <button className="text-button" type="button" onClick={() => previewItem(item)}>{fileName}</button>
                  <small>AI: {item.aiSuggestedCategory || item.aiCategory || 'No detection'}</small>
                  {item.detections?.length ? <small className="photography-thumb__detections">{item.detections.slice(0, 2).map((detection) => detection.label).join(', ')}{item.detections.length > 2 ? ` +${item.detections.length - 2}` : ''}</small> : null}
                  <AdminStatus value={item.reviewStatus || item.processingStatus || item.status} />
                  <label className="media-review-tray__move"><span>Final Category</span><select value="" disabled={action.pending} onChange={(event) => { if (event.target.value) changeCategory([item.id], event.target.value); }}>
                    <option value="">Choose category</option>
                    {reviewCategories.map((category) => <option key={category.key || category.id} value={category.key || category.id}>{categoryLabel(category)}</option>)}
                  </select></label>
                  <div className="studio-actions">
                    {!resolved && aiCategory ? <button className="secondary-button" type="button" disabled={action.pending} onClick={() => acceptAi([item])}>Accept AI</button> : null}
                    {!resolved ? <button className="secondary-button" type="button" disabled={action.pending} onClick={() => approveMedia([item.id])}>Approve</button> : null}
                  </div>
                </article>
              );
            })}</div>
            <nav className="am-pagination" aria-label="Media pagination">
              <button type="button" disabled={pagination.page <= 1} onClick={() => setPage((value) => Math.max(1, value - 1))}>Previous</button>
              <span>Page {pagination.page} of {pagination.totalPages} · {pagination.total} photos</span>
              <button type="button" disabled={pagination.page >= pagination.totalPages} onClick={() => setPage((value) => Math.min(pagination.totalPages, value + 1))}>Next</button>
            </nav>
          </AdminResourceState>
        </AdminSection>

        {selectedMedia.length ? (
          <div className="bulk-toolbar" role="toolbar" aria-label="Bulk media actions">
            <strong>{selectedMedia.length} selected</strong>
            <button className="secondary-button" type="button" disabled={action.pending} onClick={() => acceptAi(items.filter((item) => selectedSet.has(String(item.id))))}>Accept AI</button>
            <label className="field field--inline"><span>Set Category</span><select value={bulkCategory} onChange={(event) => setBulkCategory(event.target.value)}>
              <option value="">Choose…</option>
              {reviewCategories.map((category) => <option key={category.key || category.id} value={category.key || category.id}>{categoryLabel(category)}</option>)}
            </select></label>
            <button className="secondary-button" type="button" disabled={!bulkCategory || action.pending} onClick={() => changeCategory(selectedMedia, bulkCategory)}>Apply Category</button>
            <button className="primary-button" type="button" disabled={action.pending} onClick={() => approveMedia(selectedMedia)}>Approve Selected</button>
            <button className="text-button" type="button" onClick={clearSelection}>Clear</button>
          </div>
        ) : null}

        {previewMedia ? (
          <div className="studio-media-preview-modal" role="dialog" aria-modal="true" aria-label={previewMedia.originalFileName || previewMedia.fileName}>
            <div className="studio-media-preview-modal__backdrop" onClick={() => setPreviewMedia(null)} />
            <section className="studio-media-preview-modal__panel">
              <header>
                <div><h3>{previewMedia.originalFileName || previewMedia.fileName}</h3><p>AI: {previewMedia.aiSuggestedCategory || previewMedia.aiCategory || 'No detection'} · {previewMedia.aiConfidence ?? '—'}%</p></div>
                <div className="studio-media-preview-modal__header-actions">
                  <span className="studio-media-preview-modal__counter">{previewIndex + 1} / {items.length}</span>
                  <a className="text-button" href={resolveApiAssetUrl(accountManagerAdminApi.photographerTaskPreviewUrl(taskId, previewMedia.id))} target="_blank" rel="noreferrer">View Original</a>
                  <button className="text-button" type="button" onClick={() => setPreviewMedia(null)}>Close</button>
                </div>
              </header>
              <div className="studio-media-preview-modal__image">
                <img src={resolveApiAssetUrl(accountManagerAdminApi.photographerTaskThumbnailUrl(taskId, previewMedia.id, 'large'))} alt={previewMedia.originalFileName || previewMedia.fileName} />
                <button className="studio-media-preview-modal__nav studio-media-preview-modal__nav--previous" type="button" aria-label="Previous image" disabled={previewIndex <= 0} onClick={() => previewItem(items[previewIndex - 1])}>‹</button>
                <button className="studio-media-preview-modal__nav studio-media-preview-modal__nav--next" type="button" aria-label="Next image" disabled={previewIndex < 0 || previewIndex >= items.length - 1} onClick={() => previewItem(items[previewIndex + 1])}>›</button>
              </div>
              <footer className="studio-media-preview-modal__footer">
                <dl>
                  <div><dt>Status</dt><dd>{humanize(previewMedia.reviewStatus || previewMedia.processingStatus || previewMedia.status)}</dd></div>
                  <div><dt>Final Category</dt><dd>{humanize(previewMedia.finalCategory || previewMedia.reviewedCategory || 'Not assigned')}</dd></div>
                </dl>
                <label className="media-review-tray__move"><span>Final Category</span><select value="" disabled={action.pending} onChange={(event) => { if (event.target.value) { changeCategory([previewMedia.id], event.target.value); setPreviewMedia(null); } }}>
                  <option value="">Choose category</option>
                  {reviewCategories.map((category) => <option key={category.key || category.id} value={category.key || category.id}>{categoryLabel(category)}</option>)}
                </select></label>
              </footer>
            </section>
          </div>
        ) : null}

        <AdminSection title="Audit History"><div className="activity-list">{(taskData.activity || []).map((item) => <article className="activity-item" key={item.id}><span className="activity-dot activity-dot--blue" /><div><strong>{item.action}</strong><p>{item.detail || item.resource || ''}</p><small>{item.createdAt || item.created_at}</small></div></article>)}</div></AdminSection>
      </AdminResourceState>
    </AdminPage>
  );
}
