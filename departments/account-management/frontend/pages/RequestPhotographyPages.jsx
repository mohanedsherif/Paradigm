import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router';
import { resolveApiAssetUrl } from '@shared/services/api.js';
import { accountManagerApi, asAccountManagerList } from '../services/accountManagerApi.js';
import {
  getPhotographyGalleryAccess,
  getPhotographyGalleryActionState,
} from '../utils/photographyGalleryState.js';
import {
  AccountManagerActionMessage,
  AccountManagerField,
  AccountManagerLink,
  AccountManagerPage,
  AccountManagerPermissionBoundary,
  AccountManagerResourceState,
  AccountManagerSection,
  AccountManagerStatus,
  AccountManagerSummary,
  AccountManagerTable,
  formatAccountManagerDate,
  useAccountManagerAction,
  useAccountManagerResource,
} from '../components/AccountManagerUi.jsx';

const requestTypes = ['PRICING_REQUEST', 'DESIGN_REQUEST', 'PROPOSAL_REQUEST', 'IMAGE_SELECTION', 'IMAGE_EDITING', 'METADATA_CORRECTION', 'PR_PACKAGE', 'PROPOSAL_MEDIA', 'SOCIAL_MEDIA_EXPORT', 'WEBSITE_EXPORT', 'PRESS_EXPORT', 'PHOTO_UPDATE', 'MISSING_MEDIA_SEARCH', 'RE_CATEGORIZATION', 'URGENT_CLIENT_REQUEST', 'OTHER'];
function formatBytes(value) {
  const bytes = Number(value || 0);
  if (bytes >= 1024 ** 3) return `${Math.round(bytes / 1024 ** 3 * 10) / 10} GB`;
  if (bytes >= 1024 ** 2) return `${Math.round(bytes / 1024 ** 2 * 10) / 10} MB`;
  return `${bytes} B`;
}

function formatCategoryLabel(value) {
  return String(value || 'Uncategorized')
    .replaceAll('_', ' ')
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function isVideoUploadFile(file) {
  return String(file?.type || '').startsWith('video/') || /\.(mp4|mov|webm)$/i.test(String(file?.name || ''));
}

function chunkDataUrl(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer);
  const parts = [];
  for (let offset = 0; offset < bytes.length; offset += 32_768) {
    parts.push(String.fromCharCode(...bytes.subarray(offset, offset + 32_768)));
  }
  return `data:application/octet-stream;base64,${window.btoa(parts.join(''))}`;
}

function normalizePublicLink(link) {
  return String(link || '').replace('/photographer-upload/', '/photographer/task/');
}

export function AccountManagerStudioRequestsPage({ requestId, create = false }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const action = useAccountManagerAction();
  const [form, setForm] = useState({ clientId: params.get('clientId') || '', eventId: params.get('eventId') || '', title: '', requestType: 'IMAGE_SELECTION', categories: '', instructions: '', priority: 'NORMAL', deadline: '' });
  const [message, setMessage] = useState('');
  const [changeInstructions, setChangeInstructions] = useState('');
  const [confirmingApprove, setConfirmingApprove] = useState(false);
  const [listFilter, setListFilter] = useState('all');
  const resource = useAccountManagerResource(async () => {
    if (!requestId) return accountManagerApi.listStudioRequests();
    const [request, messages] = await Promise.all([accountManagerApi.getStudioRequest(requestId), accountManagerApi.listStudioRequestMessages(requestId)]);
    return { request, messages: asAccountManagerList(messages) };
  }, requestId ? `studio-request:${requestId}` : 'studio-requests');
  const record = requestId ? resource.data?.request || {} : {};
  const items = requestId ? [] : asAccountManagerList(resource.data);
  const messages = requestId ? resource.data?.messages || [] : [];

  async function createRequest(event) {
    event.preventDefault();
    const payload = { ...form, requiredCategories: form.categories.split(',').map((item) => item.trim()).filter(Boolean) };
    const created = await action.run(() => accountManagerApi.createStudioRequest(payload), t('accountManager.messages.studioRequestCreated'));
    if (created?.id) navigate(`/account-manager/studio-requests/${encodeURIComponent(created.id)}`);
  }
  async function submitRequest() {
    const updated = await action.run(() => accountManagerApi.submitStudioRequest(requestId), t('accountManager.messages.studioRequestSubmitted'));
    if (updated) resource.retry();
  }
  async function sendMessage(event) {
    event.preventDefault();
    const created = await action.run(() => accountManagerApi.addStudioRequestMessage(requestId, { content: message }), t('accountManager.messages.messageSent'));
    if (created) { setMessage(''); resource.retry(); }
  }
  async function approveRequest() {
    const updated = await action.run(() => accountManagerApi.approveStudioRequest(requestId), t('accountManager.messages.studioRequestApproved'));
    if (updated) { setConfirmingApprove(false); resource.retry(); }
  }
  async function requestChanges(event) {
    event.preventDefault();
    const updated = await action.run(() => accountManagerApi.requestStudioRequestChanges(requestId, { instructions: changeInstructions }), t('accountManager.messages.studioRequestChangesRequested'));
    if (updated) { setChangeInstructions(''); resource.retry(); }
  }
  const columns = [
    { key: 'requestNumber', label: t('accountManager.labels.requestNumber'), render: (item) => item.requestNumber || item.id },
    { key: 'title', label: t('accountManager.labels.title') },
    { key: 'eventName', label: t('accountManager.labels.event') },
    { key: 'requestType', label: t('accountManager.labels.type'), render: (item) => t(`accountManager.requestTypes.${String(item.requestType || 'OTHER').toUpperCase()}`, { defaultValue: item.requestType }) },
    { key: 'priority', label: t('accountManager.labels.priority') },
    { key: 'status', label: t('accountManager.labels.status'), render: (item) => <AccountManagerStatus value={item.status} /> },
    { key: 'deadline', label: t('accountManager.labels.deadline'), render: (item) => formatAccountManagerDate(item.deadline) },
    { key: 'actions', label: t('accountManager.labels.actions'), render: (item) => <AccountManagerLink to={`/account-manager/studio-requests/${encodeURIComponent(item.id)}`}>{t('accountManager.actions.open')}</AccountManagerLink> },
  ];

  if (create) return (
    <AccountManagerPermissionBoundary permission="account_manager.studio_requests.create">
      <AccountManagerPage title={t('accountManager.studioRequests.create')} actions={<AccountManagerLink to="/account-manager/studio-requests">{t('accountManager.actions.back')}</AccountManagerLink>}>
        <AccountManagerSection title={t('accountManager.studioRequests.details')}>
          <form className="stack-form" onSubmit={createRequest}>
            <div className="field-grid field-grid--triple">
              <AccountManagerField label={t('accountManager.labels.clientId')}><input required value={form.clientId} onChange={(event) => setForm({ ...form, clientId: event.target.value })} /></AccountManagerField>
              <AccountManagerField label={t('accountManager.labels.eventId')}><input required value={form.eventId} onChange={(event) => setForm({ ...form, eventId: event.target.value })} /></AccountManagerField>
              <AccountManagerField label={t('accountManager.labels.requestType')}><select value={form.requestType} onChange={(event) => setForm({ ...form, requestType: event.target.value })}>{requestTypes.map((code) => <option key={code} value={code}>{t(`accountManager.requestTypes.${code}`)}</option>)}</select></AccountManagerField>
              <AccountManagerField label={t('accountManager.labels.priority')}><select value={form.priority} onChange={(event) => setForm({ ...form, priority: event.target.value })}>{['LOW', 'NORMAL', 'HIGH', 'URGENT'].map((code) => <option key={code} value={code}>{t(`accountManager.priority.${code}`)}</option>)}</select></AccountManagerField>
              <AccountManagerField label={t('accountManager.labels.deadline')}><input required type="date" value={form.deadline} onChange={(event) => setForm({ ...form, deadline: event.target.value })} /></AccountManagerField>
              <AccountManagerField label={t('accountManager.labels.categories')}><input required value={form.categories} onChange={(event) => setForm({ ...form, categories: event.target.value })} placeholder={t('accountManager.studioRequests.categoriesHint')} /></AccountManagerField>
            </div>
            <AccountManagerField label={t('accountManager.labels.title')}><input required value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} /></AccountManagerField>
            <AccountManagerField label={t('accountManager.labels.instructions')}><textarea required dir="auto" value={form.instructions} onChange={(event) => setForm({ ...form, instructions: event.target.value })} /></AccountManagerField>
            <button className="primary-button" type="submit" disabled={action.pending}>{t('accountManager.actions.createRequest')}</button>
            <AccountManagerActionMessage error={action.error} success={action.success} />
          </form>
        </AccountManagerSection>
      </AccountManagerPage>
    </AccountManagerPermissionBoundary>
  );

  if (requestId) return (
    <AccountManagerPermissionBoundary permission="account_manager.studio_requests.view_own">
      <AccountManagerPage title={record.title || record.requestNumber || t('accountManager.pages.studioRequestDetail')} actions={<AccountManagerLink to="/account-manager/studio-requests">{t('accountManager.actions.back')}</AccountManagerLink>}>
        <AccountManagerResourceState loading={resource.loading} error={resource.error} retry={resource.retry}>
          <AccountManagerSection title={t('accountManager.studioRequests.details')}>
            <dl className="detail-metadata">
              <div><dt>{t('accountManager.labels.requestNumber')}</dt><dd>{record.requestNumber || record.id}</dd></div>
              <div><dt>{t('accountManager.labels.client')}</dt><dd>{record.clientName || '—'}</dd></div>
              <div><dt>{t('accountManager.labels.event')}</dt><dd>{record.eventName || '—'}</dd></div>
              <div><dt>{t('accountManager.labels.deadline')}</dt><dd>{formatAccountManagerDate(record.deadline)}</dd></div>
              <div><dt>{t('accountManager.labels.status')}</dt><dd><AccountManagerStatus value={record.status} /></dd></div>
            </dl>
            <p dir="auto">{record.instructions}</p>
            {String(record.status).toUpperCase() === 'DRAFT' ? <button className="primary-button" type="button" onClick={submitRequest} disabled={action.pending}>{t('accountManager.actions.submitRequest')}</button> : null}
          </AccountManagerSection>

          {record.versions?.length ? (
            <AccountManagerSection title={t('accountManager.studioRequests.versions', 'Delivery Versions')}>
              <div className="activity-list">
                {record.versions.map((version) => (
                  <article className="activity-item" key={version.id}>
                    <span className="activity-dot activity-dot--green" />
                    <div>
                      <strong>{t('accountManager.studioRequests.versionNumber', 'Version {{number}}', { number: version.currentVersion?.versionNumber || 1 })}</strong>
                      <p dir="auto">{version.currentVersion?.description || version.description}</p>
                      <small>{String(version.status || '').replaceAll('_', ' ')} · {formatAccountManagerDate(version.publishedAt || version.createdAt)}</small>
                    </div>
                  </article>
                ))}
              </div>
            </AccountManagerSection>
          ) : null}

          {String(record.status) === 'waiting_for_review' ? (
            <AccountManagerSection title={t('accountManager.studioRequests.reviewDelivery', 'Review Studio Delivery')} description={t('accountManager.studioRequests.reviewDeliveryNotice', 'Studio has sent a version for your approval.')}>
              {confirmingApprove ? (
                <div className="stack-form">
                  <p dir="auto">{t('accountManager.studioRequests.approveConfirm', 'Approving this version will mark the Studio Request as completed and close the request.')}</p>
                  <div className="studio-actions">
                    <button className="secondary-button" type="button" onClick={() => setConfirmingApprove(false)} disabled={action.pending}>{t('accountManager.actions.cancel', 'Cancel')}</button>
                    <button className="primary-button" type="button" onClick={approveRequest} disabled={action.pending}>{t('accountManager.studioRequests.approveAndClose', 'Approve & Close')}</button>
                  </div>
                </div>
              ) : (
                <button className="primary-button" type="button" onClick={() => setConfirmingApprove(true)} disabled={action.pending}>{t('accountManager.studioRequests.approve', 'Approve')}</button>
              )}
              <form className="stack-form" onSubmit={requestChanges}>
                <AccountManagerField label={t('accountManager.studioRequests.changeInstructions', 'Change Instructions')}>
                  <textarea required dir="auto" value={changeInstructions} onChange={(event) => setChangeInstructions(event.target.value)} />
                </AccountManagerField>
                <button className="secondary-button" type="submit" disabled={action.pending}>{t('accountManager.studioRequests.requestChanges', 'Request Changes')}</button>
              </form>
              <AccountManagerActionMessage error={action.error} success={action.success} />
            </AccountManagerSection>
          ) : null}

          <AccountManagerSection title={t('accountManager.studioRequests.sharedConversation')} description={t('accountManager.studioRequests.sharedConversationNotice')}>
            <div className="activity-list">{messages.map((item) => <article className="activity-item" key={item.id}><span className="activity-dot activity-dot--green" /><div><strong>{item.authorName || item.senderName}</strong><p dir="auto">{item.content}</p><small>{formatAccountManagerDate(item.createdAt)}</small></div></article>)}</div>
            <form className="stack-form" onSubmit={sendMessage}><AccountManagerField label={t('accountManager.labels.message')}><textarea required dir="auto" value={message} onChange={(event) => setMessage(event.target.value)} /></AccountManagerField><button className="secondary-button" type="submit" disabled={action.pending}>{t('accountManager.actions.send')}</button></form>
            <AccountManagerActionMessage error={action.error} success={action.success} />
          </AccountManagerSection>
        </AccountManagerResourceState>
      </AccountManagerPage>
    </AccountManagerPermissionBoundary>
  );

  const waitingForApprovalCount = items.filter((item) => item.status === 'waiting_for_review').length;
  const visibleItems = listFilter === 'waiting_for_review' ? items.filter((item) => item.status === 'waiting_for_review') : items;

  return (
    <AccountManagerPermissionBoundary permission="account_manager.studio_requests.view_own">
      <AccountManagerPage title={t('accountManager.pages.studioRequests')} description={t('accountManager.studioRequests.description')} actions={<AccountManagerLink className="primary-button" to="/account-manager/studio-requests/new">{t('accountManager.actions.createRequest')}</AccountManagerLink>}>
        <div className="studio-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={listFilter === 'all'} className={listFilter === 'all' ? 'studio-tab studio-tab--active' : 'studio-tab'} onClick={() => setListFilter('all')}>{t('accountManager.studioRequests.tabs.all', 'All')}</button>
          <button type="button" role="tab" aria-selected={listFilter === 'waiting_for_review'} className={listFilter === 'waiting_for_review' ? 'studio-tab studio-tab--active' : 'studio-tab'} onClick={() => setListFilter('waiting_for_review')}>
            {t('accountManager.studioRequests.tabs.waitingForApproval', 'Waiting for My Approval')}{waitingForApprovalCount ? ` (${waitingForApprovalCount})` : ''}
          </button>
        </div>
        <AccountManagerResourceState loading={resource.loading} error={resource.error} retry={resource.retry} empty={!visibleItems.length} emptyTitle={t('accountManager.states.noStudioRequests')} emptyMessage={t('accountManager.states.noStudioRequestsMessage')}>
          <section className="portal-panel"><AccountManagerTable columns={columns} rows={visibleItems} /></section>
        </AccountManagerResourceState>
      </AccountManagerPage>
    </AccountManagerPermissionBoundary>
  );
}

export function AccountManagerPhotographerUploadsPage({ batchId, activity = false }) {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const [form, setForm] = useState({ eventId: params.get('eventId') || '', photographerTaskId: params.get('taskId') || '', batchName: '', expiresInHours: 48, maxFiles: 1000 });
  const action = useAccountManagerAction();
  const [created, setCreated] = useState(null);
  const [filters, setFilters] = useState({ search: '', uploadStatus: '', category: '', taskStatus: '' });
  const [directForm, setDirectForm] = useState({ eventId: params.get('eventId') || '', name: '' });
  const [directFiles, setDirectFiles] = useState([]);
  const [directUploadKey, setDirectUploadKey] = useState('');
  const [directUploadState, setDirectUploadState] = useState({ pending: false, error: '', success: '', progress: 0, completedFiles: 0, currentFile: '' });
  const resource = useAccountManagerResource(() => activity ? accountManagerApi.listPhotographyUploadActivity(filters) : batchId ? accountManagerApi.getPhotographerUploadBatch(batchId) : Promise.resolve(null), activity ? `upload-activity:${JSON.stringify(filters)}` : batchId ? `upload:${batchId}` : 'new-upload-link');
  const uploadSetup = useAccountManagerResource(async () => {
    if (!activity) return { events: [], categories: [] };
    const [events, categories] = await Promise.all([
      accountManagerApi.listEvents({ pageSize: 100 }),
      accountManagerApi.listPhotographyUploadCategories()
    ]);
    return { events: asAccountManagerList(events), categories: asAccountManagerList(categories) };
  }, activity ? 'photography-upload-studio-setup' : 'photography-upload-studio-disabled');
  async function createLink(event) { event.preventDefault(); const result = await action.run(() => accountManagerApi.createPhotographerUploadLink(form), t('accountManager.messages.uploadLinkCreated')); if (result) setCreated(result); }
  async function retry() { const result = await action.run(() => accountManagerApi.retryPhotographerUploadBatch(batchId), t('accountManager.messages.uploadRetryStarted')); if (result) resource.setData(result); }
  async function submitDirectUpload(event) {
    event.preventDefault();
    if (!directFiles.length) return;
    const categories = uploadSetup.data?.categories || [];
    const otherCategoryId = String(categories.find((category) => category.code === 'OTHER')?.id || '');
    if (directFiles.some((item) => !isVideoUploadFile(item.file) && !item.categoryId)) {
      setDirectUploadState((current) => ({ ...current, error: 'Choose a category for every image.', success: '' }));
      return;
    }
    if (directFiles.some((item) => String(item.categoryId) === otherCategoryId && !item.otherExplanation.trim())) {
      setDirectUploadState((current) => ({ ...current, error: 'Explain every image assigned to the Other category.', success: '' }));
      return;
    }
    setDirectUploadState({ pending: true, error: '', success: '', progress: 0, completedFiles: 0, currentFile: '' });
    try {
      const uploadKey = directUploadKey || window.crypto.randomUUID();
      setDirectUploadKey(uploadKey);
      const initialized = await accountManagerApi.createPhotographyEventUpload({
        ...directForm,
        idempotencyKey: uploadKey,
        files: directFiles.map((item) => ({
          fileName: item.file.name,
          fileType: item.file.type,
          fileSize: item.file.size,
          categoryId: isVideoUploadFile(item.file) ? '' : item.categoryId,
          otherExplanation: item.otherExplanation
        }))
      });
      for (let fileIndex = 0; fileIndex < directFiles.length; fileIndex += 1) {
        const local = directFiles[fileIndex].file;
        const remote = initialized.files[fileIndex];
        const chunkSize = Number(remote.chunkSizeBytes || 5 * 1024 * 1024);
        for (let start = Number(remote.bytesUploaded || 0); start < local.size; start += chunkSize) {
          const chunk = local.slice(start, Math.min(start + chunkSize, local.size));
          const result = await accountManagerApi.uploadPhotographyEventFileChunk(initialized.batch.id, remote.id, {
            start,
            total: local.size,
            chunkData: chunkDataUrl(await chunk.arrayBuffer())
          });
          setDirectUploadState((current) => ({
            ...current,
            currentFile: local.name,
            progress: result.progress || 0,
            completedFiles: fileIndex + (result.completed ? 1 : 0)
          }));
        }
      }
      setDirectFiles([]);
      setDirectUploadKey('');
      setDirectForm((current) => ({ ...current, name: '' }));
      setDirectUploadState({ pending: false, error: '', success: `Upload complete. ${directFiles.length} file${directFiles.length === 1 ? '' : 's'} filed in OneDrive by category.`, progress: 100, completedFiles: directFiles.length, currentFile: '' });
      resource.retry();
    } catch (uploadError) {
      setDirectUploadState((current) => ({ ...current, pending: false, error: uploadError.message || 'Unable to upload the selected event media.', success: '' }));
    }
  }
  if (activity) {
    const rows = asAccountManagerList(resource.data);
    const columns = [
      { key: 'uploadedAt', label: 'Time', render: (item) => formatAccountManagerDate(item.uploadedAt || item.createdAt) },
      { key: 'fileName', label: 'Filename' },
      { key: 'clientName', label: 'Client' },
      { key: 'eventName', label: 'Event' },
      { key: 'photographerName', label: 'Photographer' },
      { key: 'categoryKey', label: 'Category' },
      { key: 'fileSize', label: 'Size', render: (item) => item.fileSizeLabel || formatBytes(item.fileSize) },
      { key: 'syncStatus', label: 'OneDrive Status', render: (item) => <AccountManagerStatus value={item.syncStatus} /> },
      { key: 'uploadedByType', label: 'Uploaded By' },
      { key: 'status', label: 'Status', render: (item) => <AccountManagerStatus value={item.status} /> },
    ];
    const events = uploadSetup.data?.events || [];
    const categories = uploadSetup.data?.categories || [];
    const otherCategoryId = String(categories.find((category) => category.code === 'OTHER')?.id || '');
    return (
      <AccountManagerPermissionBoundary permission="account_manager.photographer_tasks.manage">
        <AccountManagerPage title="Photography Upload Studio" description="Upload assigned event media, categorize every image, and track photographer deliveries from one workspace.">
          <AccountManagerSection title="Upload event images and videos" description="Images are filed in the category you choose. Videos are routed automatically to the event's Event Video folder.">
            <AccountManagerResourceState loading={uploadSetup.loading} error={uploadSetup.error} retry={uploadSetup.retry}>
              <form className="studio-form studio-event-upload account-manager-upload-studio" onSubmit={submitDirectUpload}>
                <div className="studio-form__grid">
                  <label><span>Event</span><select required value={directForm.eventId} onChange={(event) => { setDirectUploadKey(''); setDirectForm({ ...directForm, eventId: event.target.value }); }}><option value="">Choose an assigned event</option>{events.map((item) => <option key={item.id} value={item.id}>{item.clientName ? `${item.clientName} / ` : ''}{item.name || item.eventName}</option>)}</select></label>
                  <label><span>Upload name</span><input required value={directForm.name} onChange={(event) => { setDirectUploadKey(''); setDirectForm({ ...directForm, name: event.target.value }); }} placeholder="Example: Opening ceremony originals" /></label>
                  <label><span>Images or videos</span><input multiple required type="file" accept="image/*,video/mp4,video/quicktime,video/webm" disabled={directUploadState.pending} onChange={(event) => { setDirectUploadKey(''); setDirectFiles(Array.from(event.target.files || []).map((file) => ({ file, categoryId: '', otherExplanation: '' }))); }} /></label>
                </div>
                <div className="studio-upload-dropzone">
                  <strong>{directFiles.length ? `${directFiles.length} files ready to categorize` : 'Choose images or videos to begin'}</strong>
                  <span>Maximum 100 files per batch and 2 GB per file. Uploads are resumable and stored in OneDrive.</span>
                </div>
                {directFiles.length ? <div className="studio-file-categorization">
                  <strong>File details and categories</strong>
                  {directFiles.map((item, index) => {
                    const video = isVideoUploadFile(item.file);
                    return <div key={`${item.file.name}-${index}`} className="studio-file-categorization__row studio-event-upload__file">
                      <span><strong>{item.file.name}</strong><small>{formatBytes(item.file.size)} / {video ? 'Video' : 'Image'}</small></span>
                      {video ? <b>Event Video folder</b> : <select required aria-label={`Category for ${item.file.name}`} value={item.categoryId} onChange={(event) => { setDirectUploadKey(''); setDirectFiles((current) => current.map((candidate, candidateIndex) => candidateIndex === index ? { ...candidate, categoryId: event.target.value } : candidate)); }}><option value="">Choose category</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select>}
                      {String(item.categoryId) === otherCategoryId ? <input required aria-label={`Other category explanation for ${item.file.name}`} value={item.otherExplanation} onChange={(event) => { setDirectUploadKey(''); setDirectFiles((current) => current.map((candidate, candidateIndex) => candidateIndex === index ? { ...candidate, otherExplanation: event.target.value } : candidate)); }} placeholder="Explain the Other category" /> : null}
                      <button type="button" disabled={directUploadState.pending} onClick={() => { setDirectUploadKey(''); setDirectFiles((current) => current.filter((_, candidateIndex) => candidateIndex !== index)); }}>Remove</button>
                    </div>;
                  })}
                </div> : null}
                {directUploadState.pending ? <div className="studio-event-upload__progress"><div><span style={{ width: `${directUploadState.progress}%` }} /></div><strong>{directUploadState.currentFile || 'Preparing OneDrive folders'} — {directUploadState.completedFiles}/{directFiles.length} files</strong></div> : null}
                <div className="studio-actions"><button className="primary-button" type="submit" disabled={directUploadState.pending || !directFiles.length}>{directUploadState.pending ? 'Uploading…' : 'Upload and submit media'}</button><AccountManagerActionMessage error={directUploadState.error} success={directUploadState.success} /></div>
              </form>
            </AccountManagerResourceState>
          </AccountManagerSection>
          <AccountManagerSection title="Upload activity" description="Search direct Account Manager uploads and photographer deliveries.">
            <div className="field-grid field-grid--quad">
              <AccountManagerField label="Search"><input value={filters.search} onChange={(event) => setFilters({ ...filters, search: event.target.value })} placeholder="Filename / Event / Client / Photographer" /></AccountManagerField>
              <AccountManagerField label="Upload Status"><select value={filters.uploadStatus} onChange={(event) => setFilters({ ...filters, uploadStatus: event.target.value })}><option value="">All</option>{['completed', 'uploading', 'failed', 'verification_failed', 'deleted', 'replaced'].map((status) => <option key={status} value={status}>{status}</option>)}</select></AccountManagerField>
              <AccountManagerField label="Category"><select value={filters.category} onChange={(event) => setFilters({ ...filters, category: event.target.value })}><option value="">All</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></AccountManagerField>
              <AccountManagerField label="Task Status"><select value={filters.taskStatus} onChange={(event) => setFilters({ ...filters, taskStatus: event.target.value })}><option value="">All</option>{['waiting_for_upload', 'uploading', 'under_review', 'changes_requested', 'completed'].map((status) => <option key={status} value={status}>{status}</option>)}</select></AccountManagerField>
            </div>
          </AccountManagerSection>
          <AccountManagerResourceState loading={resource.loading} error={resource.error} retry={resource.retry} empty={!rows.length} emptyTitle="No uploads yet" emptyMessage="Photography uploads will appear here after photographers or Account Managers add media.">
            <section className="portal-panel"><AccountManagerTable columns={columns} rows={rows} /></section>
          </AccountManagerResourceState>
        </AccountManagerPage>
      </AccountManagerPermissionBoundary>
    );
  }
  if (batchId) {
    const batch = resource.data || {};
    return <AccountManagerPermissionBoundary permission="account_manager.photographer_uploads.create"><AccountManagerPage title={batch.batchName || t('accountManager.pages.uploadBatch')} actions={<AccountManagerLink to="/account-manager/photographer-uploads">{t('accountManager.actions.back')}</AccountManagerLink>}><AccountManagerResourceState loading={resource.loading} error={resource.error} retry={resource.retry}><AccountManagerSummary items={[{ label: t('accountManager.labels.totalFiles'), value: batch.totalFiles || 0 }, { label: t('accountManager.labels.completedFiles'), value: batch.completedFiles || 0 }, { label: t('accountManager.labels.failedFiles'), value: batch.failedFiles || 0 }, { label: t('accountManager.labels.duplicateFiles'), value: batch.duplicateFiles || 0 }]} /><AccountManagerSection title={t('accountManager.photographerUploads.batchStatus')}><AccountManagerStatus value={batch.status} /><button className="secondary-button" type="button" disabled={!batch.failedFiles || action.pending} onClick={retry}>{t('accountManager.actions.retryFailed')}</button><AccountManagerActionMessage error={action.error} success={action.success} /></AccountManagerSection></AccountManagerResourceState></AccountManagerPage></AccountManagerPermissionBoundary>;
  }
  return (
    <AccountManagerPermissionBoundary permission="account_manager.photographer_uploads.create">
      <AccountManagerPage title={t('accountManager.pages.photographerUploads')} description={t('accountManager.photographerUploads.description')}>
        <AccountManagerSection title={t('accountManager.photographerUploads.createLink')} description={t('accountManager.photographerUploads.securityNotice')}>
          <form className="stack-form" onSubmit={createLink}>
            <div className="field-grid field-grid--double">
              <AccountManagerField label={t('accountManager.labels.eventId')}><input required value={form.eventId} onChange={(event) => setForm({ ...form, eventId: event.target.value })} /></AccountManagerField>
              <AccountManagerField label={t('accountManager.labels.photographerTaskId')}><input value={form.photographerTaskId} onChange={(event) => setForm({ ...form, photographerTaskId: event.target.value })} /></AccountManagerField>
              <AccountManagerField label={t('accountManager.labels.batchName')}><input required value={form.batchName} onChange={(event) => setForm({ ...form, batchName: event.target.value })} /></AccountManagerField>
              <AccountManagerField label={t('accountManager.labels.linkExpiry')}><input type="number" min="1" max="168" value={form.expiresInHours} onChange={(event) => setForm({ ...form, expiresInHours: Number(event.target.value) })} /></AccountManagerField>
            </div>
            <button className="primary-button" type="submit" disabled={action.pending}>{t('accountManager.actions.createUploadLink')}</button>
          </form>
          {created ? <div className="connection-card"><div className="connection-card__copy"><strong>{t('accountManager.photographerUploads.linkReady')}</strong><p><a href={created.uploadUrl || created.url} target="_blank" rel="noreferrer">{created.uploadUrl || created.url}</a></p><small>{t('accountManager.photographerUploads.originalsNotice')}</small></div></div> : null}
          <AccountManagerActionMessage error={action.error} success={action.success} />
        </AccountManagerSection>
      </AccountManagerPage>
    </AccountManagerPermissionBoundary>
  );
}

function LegacyAccountManagerPhotographerTasksPage({ taskId }) {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const [showCreate, setShowCreate] = useState(Boolean(params.get('eventId')));
  const [form, setForm] = useState({ clientId: params.get('clientId') || '', eventId: params.get('eventId') || '', photographerId: '', title: '', instructions: '', priority: 'NORMAL', eventDate: '', location: '', uploadDeadline: '' });
  const [message, setMessage] = useState('');
  const action = useAccountManagerAction();
  const resource = useAccountManagerResource(async () => {
    if (!taskId) return accountManagerApi.listPhotographerTasks();
    const [task, messages] = await Promise.all([accountManagerApi.getPhotographerTask(taskId), accountManagerApi.listPhotographerTaskMessages(taskId)]);
    return { task, messages: asAccountManagerList(messages) };
  }, taskId ? `photographer-task:${taskId}` : 'photographer-tasks');
  const record = taskId ? resource.data?.task || {} : {};
  const items = taskId ? [] : asAccountManagerList(resource.data);
  async function createTask(event) { event.preventDefault(); const created = await action.run(() => accountManagerApi.createPhotographerTask(form), t('accountManager.messages.photographerTaskCreated')); if (created) { setShowCreate(false); resource.retry(); } }
  async function sendMessage(event) { event.preventDefault(); const created = await action.run(() => accountManagerApi.addPhotographerTaskMessage(taskId, { content: message }), t('accountManager.messages.messageSent')); if (created) { setMessage(''); resource.retry(); } }
  const columns = [
    { key: 'taskNumber', label: t('accountManager.labels.taskNumber'), render: (item) => item.taskNumber || item.id },
    { key: 'title', label: t('accountManager.labels.title') },
    { key: 'photographerName', label: t('accountManager.labels.photographer') },
    { key: 'eventName', label: t('accountManager.labels.event') },
    { key: 'status', label: t('accountManager.labels.status'), render: (item) => <AccountManagerStatus value={item.status} /> },
    { key: 'uploadDeadline', label: t('accountManager.labels.uploadDeadline'), render: (item) => formatAccountManagerDate(item.uploadDeadline) },
    { key: 'actions', label: t('accountManager.labels.actions'), render: (item) => <AccountManagerLink to={`/account-manager/photographer-tasks/${encodeURIComponent(item.id)}`}>{t('accountManager.actions.open')}</AccountManagerLink> },
  ];
  if (taskId) return <AccountManagerPermissionBoundary permission="account_manager.photographer_tasks.manage"><AccountManagerPage title={record.title || t('accountManager.pages.photographerTaskDetail')} actions={<AccountManagerLink to="/account-manager/photographer-tasks">{t('accountManager.actions.back')}</AccountManagerLink>}><AccountManagerResourceState loading={resource.loading} error={resource.error} retry={resource.retry}><AccountManagerSection title={t('accountManager.photographerTasks.details')}><dl className="detail-metadata"><div><dt>{t('accountManager.labels.photographer')}</dt><dd>{record.photographerName || '—'}</dd></div><div><dt>{t('accountManager.labels.event')}</dt><dd>{record.eventName || '—'}</dd></div><div><dt>{t('accountManager.labels.uploadDeadline')}</dt><dd>{formatAccountManagerDate(record.uploadDeadline)}</dd></div><div><dt>{t('accountManager.labels.status')}</dt><dd><AccountManagerStatus value={record.status} /></dd></div></dl><p dir="auto">{record.instructions}</p><AccountManagerLink className="secondary-button" to={`/account-manager/photographer-uploads?eventId=${encodeURIComponent(record.eventId || '')}&taskId=${encodeURIComponent(record.id)}`}>{t('accountManager.actions.createUploadLink')}</AccountManagerLink></AccountManagerSection><AccountManagerSection title={t('accountManager.photographerTasks.sharedConversation')} description={t('accountManager.photographerTasks.sharedConversationNotice')}><div className="activity-list">{(resource.data?.messages || []).map((item) => <article className="activity-item" key={item.id}><span className="activity-dot activity-dot--blue" /><div><strong>{item.authorName || item.senderName}</strong><p dir="auto">{item.content}</p></div></article>)}</div><form className="stack-form" onSubmit={sendMessage}><AccountManagerField label={t('accountManager.labels.message')}><textarea required dir="auto" value={message} onChange={(event) => setMessage(event.target.value)} /></AccountManagerField><button className="secondary-button" type="submit" disabled={action.pending}>{t('accountManager.actions.send')}</button></form><AccountManagerActionMessage error={action.error} success={action.success} /></AccountManagerSection></AccountManagerResourceState></AccountManagerPage></AccountManagerPermissionBoundary>;
  return <AccountManagerPermissionBoundary permission="account_manager.photographer_tasks.manage"><AccountManagerPage title={t('accountManager.pages.photographerTasks')} description={t('accountManager.photographerTasks.description')} actions={<button className="primary-button" type="button" onClick={() => setShowCreate((value) => !value)}>{t('accountManager.actions.createPhotographerTask')}</button>}>{showCreate ? <AccountManagerSection title={t('accountManager.photographerTasks.create')}><form className="stack-form" onSubmit={createTask}><div className="field-grid field-grid--triple">{['clientId', 'eventId', 'photographerId'].map((key) => <AccountManagerField key={key} label={t(`accountManager.labels.${key}`)}><input required value={form[key]} onChange={(event) => setForm({ ...form, [key]: event.target.value })} /></AccountManagerField>)}<AccountManagerField label={t('accountManager.labels.priority')}><select value={form.priority} onChange={(event) => setForm({ ...form, priority: event.target.value })}>{['LOW', 'NORMAL', 'HIGH', 'URGENT'].map((code) => <option key={code}>{code}</option>)}</select></AccountManagerField><AccountManagerField label={t('accountManager.labels.eventDate')}><input type="date" value={form.eventDate} onChange={(event) => setForm({ ...form, eventDate: event.target.value })} /></AccountManagerField><AccountManagerField label={t('accountManager.labels.uploadDeadline')}><input type="date" value={form.uploadDeadline} onChange={(event) => setForm({ ...form, uploadDeadline: event.target.value })} /></AccountManagerField></div><AccountManagerField label={t('accountManager.labels.title')}><input required value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} /></AccountManagerField><AccountManagerField label={t('accountManager.labels.instructions')}><textarea required dir="auto" value={form.instructions} onChange={(event) => setForm({ ...form, instructions: event.target.value })} /></AccountManagerField><button className="primary-button" type="submit" disabled={action.pending}>{t('accountManager.actions.create')}</button><AccountManagerActionMessage error={action.error} success={action.success} /></form></AccountManagerSection> : null}<AccountManagerResourceState loading={resource.loading} error={resource.error} retry={resource.retry} empty={!items.length} emptyTitle={t('accountManager.states.noPhotographerTasks')} emptyMessage={t('accountManager.states.noPhotographerTasksMessage')}><section className="portal-panel"><AccountManagerTable columns={columns} rows={items} /></section></AccountManagerResourceState></AccountManagerPage></AccountManagerPermissionBoundary>;
}

export function AccountManagerPhotographerTasksPage({ taskId }) {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const [showCreate, setShowCreate] = useState(Boolean(params.get('eventId')) || params.get('create') === '1');
  const [form, setForm] = useState({
    eventId: params.get('eventId') || '',
    title: '',
    photographerName: '',
    photographerEmail: '',
    photographerPhone: '',
    photographerAgency: '',
    uploadDeadline: '',
    linkExpirationDate: '',
    instructions: '',
    notes: '',
  });
  const [createdTask, setCreatedTask] = useState(null);
  const [filters, setFilters] = useState({ search: '', status: '' });
  const [selectedMedia, setSelectedMedia] = useState([]);
  const [targetCategory, setTargetCategory] = useState('');
  const [galleryCategory, setGalleryCategory] = useState('all');
  const [reviewFilter, setReviewFilter] = useState('all');
  const [confidenceFilter, setConfidenceFilter] = useState('all');
  const [showOrganizationDialog, setShowOrganizationDialog] = useState(false);
  const [changeMessage, setChangeMessage] = useState('');
  const [reviewNote, setReviewNote] = useState('');
  const [extendedExpiry, setExtendedExpiry] = useState('');
  const action = useAccountManagerAction();
  const galleryAction = useAccountManagerAction();
  const [gallerySuccess, setGallerySuccess] = useState('');
  const [galleryWarning, setGalleryWarning] = useState('');
  const [brokenPreviews, setBrokenPreviews] = useState(() => new Set());
  const [reviewMedia, setReviewMedia] = useState(null);
  const [modalCategory, setModalCategory] = useState('');
  const resource = useAccountManagerResource(() => taskId ? accountManagerApi.getPhotographerTask(taskId) : accountManagerApi.listPhotographerTasks(filters), taskId ? `photography-task:${taskId}` : `photography-tasks:${JSON.stringify(filters)}`);
  const eventsResource = useAccountManagerResource(() => taskId ? Promise.resolve({ items: [] }) : accountManagerApi.listEvents({ pageSize: 100 }), taskId ? 'photography-events:none' : 'photography-events');
  const events = asAccountManagerList(eventsResource.data);
  const selectedEvent = events.find((item) => String(item.id) === String(form.eventId));
  const record = taskId ? resource.data || {} : {};
  const items = taskId ? [] : asAccountManagerList(resource.data);
  const media = record.media || [];
  const categories = record.categories || [];
  const reviewCategories = record.reviewCategories || categories;
  const visibleMedia = media.filter((item) => {
    const category = item.reviewedCategory || item.finalCategory || item.aiSuggestedCategory || item.aiCategory || item.categoryKey;
    const status = String(item.reviewStatus || item.processingStatus || item.status || '').toUpperCase();
    const confidence = Number(item.aiConfidence);
    const categoryMatch = galleryCategory === 'all' || String(category || '').toLowerCase() === String(galleryCategory).toLowerCase();
    const statusMatch = reviewFilter === 'all'
      || (reviewFilter === 'needs_review' && ['NEEDS_REVIEW', 'FAILED'].includes(status))
      || status === reviewFilter.toUpperCase()
      || (reviewFilter === 'high_confidence' && confidence >= 85)
      || (reviewFilter === 'low_confidence' && (!Number.isFinite(confidence) || confidence < 60));
    const confidenceMatch = confidenceFilter === 'all' || (confidenceFilter === 'high' && confidence >= 85) || (confidenceFilter === 'low' && confidence < 60);
    return categoryMatch && statusMatch && confidenceMatch;
  });
  const galleryAccess = getPhotographyGalleryAccess(record.status);
  const status = galleryAccess.status;
  const editableByAm = galleryAccess.editable;
  // Some completed uploads keep the task in waiting_for_upload until the
  // photographer workflow receives its final callback. The API still allows
  // the manager to start review, so do not hide the entry point when media is
  // already present on the task.
  const canStartReview = galleryAccess.canStartReview || (!editableByAm && media.length > 0 && ['waiting_for_upload', 'uploading', 'in_progress', 'submitted', 'resubmitted', 'revoked', 'expired'].includes(status));
  const canReview = galleryAccess.canReview;
  // The organizer is safe to resume: it skips already-organized files and only
  // retries the rest. A stuck "organizing" status (e.g. the dev server
  // restarting mid-request) must not leave the task with no path forward.
  const canRetryOrganize = status === 'organizing' || status === 'completed_with_errors';
  const missingRequiredCategories = categories.filter((category) => category.required && !category.completed);
  const allMediaSelected = media.length > 0 && media.every((item) => selectedMedia.includes(item.id));
  const galleryButtons = getPhotographyGalleryActionState({
    editable: editableByAm,
    pending: galleryAction.pending,
    selectedCount: selectedMedia.length,
    targetCategory,
  });

  const reviewMediaIndex = reviewMedia ? visibleMedia.findIndex((item) => String(item.id) === String(reviewMedia.id)) : -1;
  useEffect(() => {
    if (!reviewMedia) return;
    const updated = media.find((item) => String(item.id) === String(reviewMedia.id));
    if (updated && updated !== reviewMedia) setReviewMedia(updated);
  }, [media, reviewMedia]);

  function setField(key, value) { setForm((current) => ({ ...current, [key]: value })); }
  function openReviewMedia(item) {
    setReviewMedia(item);
    setModalCategory(item.reviewedCategory || item.finalCategory || item.categoryKey || item.aiSuggestedCategory || '');
  }
  function closeReviewMedia() {
    setReviewMedia(null);
  }
  function showPreviousReviewMedia() {
    if (reviewMediaIndex > 0) openReviewMedia(visibleMedia[reviewMediaIndex - 1]);
  }
  function showNextReviewMedia() {
    if (reviewMediaIndex !== -1 && reviewMediaIndex < visibleMedia.length - 1) openReviewMedia(visibleMedia[reviewMediaIndex + 1]);
  }
  async function saveModalCategory() {
    if (!reviewMedia || !modalCategory) return;
    setGallerySuccess('');
    setGalleryWarning('');
    const mediaId = reviewMedia.id;
    const result = await galleryAction.run(() => accountManagerApi.changePhotographyMediaCategory(taskId, {
      mediaIds: [mediaId],
      categoryKey: modalCategory,
      aiCategoryByMediaId: { [mediaId]: reviewMedia.aiSuggestedCategory || reviewMedia.aiCategory || null },
    }));
    if (!result) return;
    if (result.task?.taskNumber) resource.setData(result.task);
    else resource.retry();
    setGallerySuccess('Category updated. Files remain in staging until organized.');
  }
  async function approveModalMedia() {
    if (!reviewMedia) return;
    setGallerySuccess('');
    setGalleryWarning('');
    const result = await galleryAction.run(() => accountManagerApi.approvePhotographyMedia(taskId, { mediaIds: [reviewMedia.id] }));
    if (!result) return;
    resource.retry();
    setGallerySuccess('Image approved for final organization.');
  }
  function toggleMedia(mediaId) {
    setGallerySuccess('');
    setGalleryWarning('');
    setSelectedMedia((current) => current.includes(mediaId) ? current.filter((id) => id !== mediaId) : [...current, mediaId]);
  }
  function toggleAllMedia() {
    setGallerySuccess('');
    setGalleryWarning('');
    setSelectedMedia(allMediaSelected ? [] : media.map((item) => item.id));
  }
  async function runAndRefresh(fn, success) {
    const result = await action.run(fn, success);
    if (result?.taskNumber && taskId) resource.setData(result);
    else if (result) resource.retry();
  }
  async function startGalleryReview() {
    setGallerySuccess('');
    setGalleryWarning('');
    const result = await galleryAction.run(() => accountManagerApi.startPhotographyReview(taskId));
    if (result?.taskNumber) resource.setData(result);
    else if (result) resource.retry();
    if (result) setGallerySuccess('Review started. Gallery actions are now available.');
  }
  async function moveSelectedMedia() {
    const mediaIds = selectedMedia;
    setGallerySuccess('');
    setGalleryWarning('');
    const aiCategoryByMediaId = Object.fromEntries(mediaIds.map((id) => {
      const item = media.find((candidate) => String(candidate.id) === String(id));
      return [id, item?.aiSuggestedCategory || item?.aiCategory || null];
    }));
    const result = await galleryAction.run(() => accountManagerApi.changePhotographyMediaCategory(taskId, { mediaIds, categoryKey: targetCategory, aiCategoryByMediaId }));
    if (!result) return;
    setSelectedMedia([]);
    if (result.task?.taskNumber) resource.setData(result.task);
    else resource.retry();
    setGallerySuccess(`${mediaIds.length} image${mediaIds.length === 1 ? '' : 's'} reviewed. Files remain in staging until organized.`);
  }
  async function approveSelectedMedia() {
    const mediaIds = selectedMedia;
    const result = await galleryAction.run(() => accountManagerApi.approvePhotographyMedia(taskId, { mediaIds }));
    if (!result) return;
    setSelectedMedia([]);
    resource.retry();
    setGallerySuccess(`${mediaIds.length} image${mediaIds.length === 1 ? '' : 's'} approved for final organization.`);
  }
  async function publishSelectedMedia() {
    const mediaIds = selectedMedia;
    const categoryByMediaId = targetCategory
      ? Object.fromEntries(mediaIds.map((mediaId) => [mediaId, targetCategory]))
      : undefined;
    const result = await galleryAction.run(() => accountManagerApi.approveAndOrganizePhotographyMedia(taskId, {
      approvedOnly: true,
      mediaIds,
      categoryByMediaId,
    }));
    if (!result) return;
    setSelectedMedia([]);
    resource.setData(result.task || record);
    setGallerySuccess(`Published ${result.organized} image${result.organized === 1 ? '' : 's'} to the final event gallery.`);
  }
  async function organizeApprovedMedia(approvedOnly) {
    const result = await galleryAction.run(() => accountManagerApi.approveAndOrganizePhotographyMedia(taskId, { approvedOnly }));
    if (!result) return;
    setShowOrganizationDialog(false);
    resource.setData(result.task || record);
    setGallerySuccess(`Organized ${result.organized} image${result.organized === 1 ? '' : 's'}${result.failed ? `; ${result.failed} failed and can be retried.` : ''}`);
  }
  async function updateCategoryAndDetect() {
    const mediaIds = selectedMedia;
    setGallerySuccess('');
    setGalleryWarning('');
    if (targetCategory) {
      const moved = await galleryAction.run(() => accountManagerApi.changePhotographyMediaCategory(taskId, { mediaIds, categoryKey: targetCategory }));
      if (!moved) return;
    }
    const redetected = await galleryAction.run(() => accountManagerApi.redetectPhotographyMedia(taskId, { mediaIds }));
    if (!redetected) { resource.retry(); return; }
    setSelectedMedia([]);
    if (redetected.taskNumber && taskId) resource.setData(redetected);
    else resource.retry();
    const skippedCount = Number(redetected.redetect?.skipped?.length || 0);
    const scannedCount = Number(redetected.redetect?.scanned || 0);
    if (skippedCount) {
      setGalleryWarning(`Category updated. AI detection scanned ${scannedCount} image${scannedCount === 1 ? '' : 's'}; ${skippedCount} still await media processing.`);
    } else {
      setGallerySuccess(`Category and AI detection updated for ${mediaIds.length} image${mediaIds.length === 1 ? '' : 's'}.`);
    }
  }
  async function removeSelectedMedia() {
    const mediaIds = selectedMedia;
    setGallerySuccess('');
    setGalleryWarning('');
    const result = await galleryAction.run(() => accountManagerApi.removePhotographyMedia(taskId, { mediaIds, reason: 'Removed during Account Manager review' }));
    if (!result) return;
    setSelectedMedia([]);
    if (result.task?.taskNumber) resource.setData(result.task);
    else resource.retry();
    setGallerySuccess(`${mediaIds.length} image${mediaIds.length === 1 ? '' : 's'} removed.`);
  }
  async function createTask(event) {
    event.preventDefault();
    const result = await action.run(() => accountManagerApi.createPhotographerTask({
      ...form,
      title: form.title || `${selectedEvent?.name || 'Event'} photography delivery`,
      clientId: selectedEvent?.clientId,
      photographyDate: selectedEvent?.eventDate,
      venue: selectedEvent?.venue || selectedEvent?.location,
      allowExtraCategories: false,
      requiredCategories: ['setup', 'general'],
    }), t('accountManager.messages.photographerTaskCreated'));
    if (result) { setCreatedTask(result); setShowCreate(false); resource.retry(); }
  }
  async function copyLink() {
    const link = normalizePublicLink(record.currentLink?.publicUrl || record.currentLink?.uploadUrl || '');
    if (link) await navigator.clipboard?.writeText(`${window.location.origin}${link}`);
  }

  if (taskId) return (
    <AccountManagerPermissionBoundary permission="account_manager.photographer_tasks.manage">
      <AccountManagerPage title={canReview ? 'Photography Review' : record.title || 'Photography Task'} description={`${record.clientName || ''}${record.eventName ? ` · ${record.eventName}` : ''}`} actions={<AccountManagerLink to="/account-manager/photography/tasks">Back</AccountManagerLink>}>
        <AccountManagerResourceState loading={resource.loading} error={resource.error} retry={resource.retry}>
          <AccountManagerSummary items={[
            { label: 'Images', value: record.progress?.imageCount || 0 },
            { label: 'AI Processed', value: media.filter((item) => ['SEARCHABLE', 'NEEDS_REVIEW', 'REVIEWED', 'APPROVED'].includes(String(item.reviewStatus || '').toUpperCase())).length },
            { label: 'Reviewed', value: media.filter((item) => ['REVIEWED', 'APPROVED', 'SEARCHABLE'].includes(String(item.reviewStatus || '').toUpperCase())).length },
            { label: 'Needs Review', value: media.filter((item) => String(item.reviewStatus || '').toUpperCase() === 'NEEDS_REVIEW').length },
            { label: 'Approved', value: media.filter((item) => ['APPROVED', 'SEARCHABLE'].includes(String(item.reviewStatus || '').toUpperCase())).length },
            { label: 'Total Size', value: record.progress?.totalSizeLabel || '0 B' },
            { label: 'Upload Buckets', value: `${record.progress?.completedRequiredCategoryCount || 0} / ${record.progress?.requiredCategoryCount || categories.length || 2}` },
            { label: 'Failed Files', value: record.progress?.failedFiles || 0 },
            { label: 'Upload Progress', value: `${record.progress?.percentage || 0}%` },
            { label: 'Delivery', value: `Version ${record.currentDeliveryVersion || Math.max(1, record.deliveries?.length || 1)}` },
            { label: 'Status', value: <AccountManagerStatus value={record.status} /> },
          ]} />
          <AccountManagerSection title="Review Progress"><strong>{media.length ? Math.round((media.filter((item) => ['REVIEWED', 'APPROVED', 'SEARCHABLE'].includes(String(item.reviewStatus || '').toUpperCase())).length / media.length) * 100) : 0}%</strong><progress max={Math.max(1, media.length)} value={media.filter((item) => ['REVIEWED', 'APPROVED', 'SEARCHABLE'].includes(String(item.reviewStatus || '').toUpperCase())).length} aria-label="Media review progress" /><span>{media.filter((item) => ['REVIEWED', 'APPROVED', 'SEARCHABLE'].includes(String(item.reviewStatus || '').toUpperCase())).length} reviewed of {media.length} uploaded images</span></AccountManagerSection>
          {missingRequiredCategories.length ? <div className="photography-upload-warning" role="status"><strong>Required upload buckets are incomplete.</strong><span>{missingRequiredCategories.map((category) => category.name).join(', ')} still need files.</span></div> : null}
          <AccountManagerSection title="Overview">
            <dl className="detail-metadata">
              <div><dt>Photographer</dt><dd>{record.photographerName || '-'}</dd></div>
              <div><dt>Agency</dt><dd>{record.photographerAgency || '-'}</dd></div>
              <div><dt>Client</dt><dd>{record.clientName || '-'}</dd></div>
              <div><dt>Event</dt><dd>{record.eventName || '-'}</dd></div>
              <div><dt>Shoot Date</dt><dd>{formatAccountManagerDate(record.shootDate || record.eventDate)}</dd></div>
              <div><dt>Venue</dt><dd>{record.venue || record.location || '-'}</dd></div>
              <div><dt>Deadline</dt><dd>{formatAccountManagerDate(record.uploadDeadline)}</dd></div>
            </dl>
            <p dir="auto">{record.instructions}</p>
          </AccountManagerSection>
          <AccountManagerSection title="Secure Photographer Link">
            {record.currentLink ? <div className="connection-card"><div className="connection-card__copy"><strong>{record.currentLink.linkStatus}</strong><p>{record.currentLink.publicUrl || record.currentLink.uploadUrl ? <a href={normalizePublicLink(record.currentLink.publicUrl || record.currentLink.uploadUrl)} target="_blank" rel="noreferrer">{normalizePublicLink(record.currentLink.publicUrl || record.currentLink.uploadUrl)}</a> : 'For security, the secret link is only shown when it is created or regenerated.'}</p></div></div> : <p>No active link generated.</p>}
            <div className="studio-actions">
              <button className="secondary-button" type="button" disabled={!record.currentLink?.publicUrl && !record.currentLink?.uploadUrl} onClick={copyLink}>Copy Link</button>
              {record.currentLink?.publicUrl || record.currentLink?.uploadUrl ? <a className="secondary-button" href={normalizePublicLink(record.currentLink.publicUrl || record.currentLink.uploadUrl)} target="_blank" rel="noreferrer">Open Link</a> : <button className="secondary-button" type="button" disabled>Open Link</button>}
              <button className="secondary-button" type="button" disabled={action.pending} onClick={() => runAndRefresh(() => accountManagerApi.regeneratePhotographerTaskLink(taskId), 'Link regenerated')}>{action.pending ? 'Working…' : 'Regenerate'}</button>
              <button className="secondary-button" type="button" disabled={action.pending} onClick={() => runAndRefresh(() => accountManagerApi.disablePhotographerTaskLink(taskId), 'Link disabled')}>Disable</button>
            </div>
            <AccountManagerActionMessage error={action.error} success={action.success} />
            <div className="field-grid field-grid--double">
              <AccountManagerField label="Extend expiration"><input type="datetime-local" value={extendedExpiry} onChange={(event) => setExtendedExpiry(event.target.value)} /></AccountManagerField>
              <button className="secondary-button" type="button" disabled={!extendedExpiry} onClick={() => runAndRefresh(() => accountManagerApi.extendPhotographerTaskLink(taskId, extendedExpiry), 'Expiration extended')}>Extend Link</button>
            </div>
          </AccountManagerSection>
          <AccountManagerSection title="Photographer Upload Buckets" description="The photographer only chooses Setup or General. Detailed categories are assigned by the media pipeline.">
            <div className="photography-category-grid">{categories.map((category) => <article className="portal-card" key={category.key || category.id}><strong>{category.name}</strong><span>{category.imageCount || 0} images</span><small>{category.required ? (category.completed ? 'Complete' : 'Missing') : 'Optional'}</small></article>)}</div>
          </AccountManagerSection>
          <AccountManagerSection title="Processing">
            <div className="photography-processing-grid">
              {['UPLOADED', 'QUEUED', 'CATEGORIZING', 'GENERATING_EMBEDDING', 'ORGANIZING', 'SEARCHABLE', 'NEEDS_REVIEW', 'FAILED'].map((stage) => {
                const count = media.filter((item) => String(item.processingStatus || item.status || '').toUpperCase() === stage).length;
                return <article className="portal-card" key={stage}><span>{stage.replaceAll('_', ' ')}</span><strong>{count}</strong></article>;
              })}
            </div>
          </AccountManagerSection>
          <AccountManagerSection title="Review Actions">
            <div className="studio-actions">
              <button className="primary-button" type="button" disabled={(!editableByAm && !canRetryOrganize) || galleryAction.pending} onClick={() => setShowOrganizationDialog(true)}>{canRetryOrganize && !editableByAm ? 'Resume Publish' : 'Approve & Publish Event'}</button>
              {media.some((item) => String(item.reviewStatus || '').toUpperCase() === 'ORGANIZATION_FAILED') ? <button className="secondary-button" type="button" disabled={galleryAction.pending} onClick={() => organizeApprovedMedia(true)}>Retry Failed</button> : null}
              <button className="secondary-button" type="button" disabled={!canReview || action.pending} onClick={() => runAndRefresh(() => accountManagerApi.requestPhotographyChanges(taskId, { generalMessage: changeMessage, items: selectedMedia.map((mediaId) => ({ mediaId, type: 'OTHER', message: changeMessage })) }), 'Changes requested')}>Request Changes</button>
              <button className="secondary-button" type="button" disabled={!canReview || action.pending} onClick={() => runAndRefresh(() => accountManagerApi.startPhotographySelfEdit(taskId), 'Self edit started')}>Edit Myself</button>
            </div>
            <div className="field-grid field-grid--double">
              <AccountManagerField label="Review note"><textarea value={reviewNote} onChange={(event) => setReviewNote(event.target.value)} /></AccountManagerField>
              <AccountManagerField label="Change request message"><textarea value={changeMessage} onChange={(event) => setChangeMessage(event.target.value)} /></AccountManagerField>
            </div>
          </AccountManagerSection>
          <AccountManagerSection title="Media Review" description="AI classifications stay in staging until a reviewer explicitly approves and organizes them.">
            <div className="photography-gallery-toolbar">
              <div className="photography-gallery-toolbar__selection" id="photography-gallery-selection-help">
                <div>
                  <strong>{selectedMedia.length} of {media.length} selected</strong>
                  <span>Click an image tile to select it. Selected tiles show a check mark and highlighted border.</span>
                </div>
                <div className="studio-actions">
                  <button className="secondary-button" type="button" disabled={!media.length || allMediaSelected || galleryAction.pending} onClick={toggleAllMedia}>Select All</button>
                  <button className="secondary-button" type="button" disabled={!selectedMedia.length || galleryAction.pending} onClick={() => { setSelectedMedia([]); setGallerySuccess(''); setGalleryWarning(''); }}>Clear Selection</button>
                </div>
              </div>
              {canStartReview ? (
                <div className="photography-gallery-toolbar__notice" role="status">
                  <span>Start the delivery review to enable gallery changes.</span>
                  <button className="primary-button" type="button" disabled={galleryAction.pending} onClick={startGalleryReview}>{galleryAction.pending ? 'Starting Review…' : 'Start Review'}</button>
                </div>
              ) : null}
              {!editableByAm && !canStartReview ? <p className="photography-gallery-toolbar__notice" role="status">Gallery actions are unavailable while this task is {status.replaceAll('_', ' ') || 'not ready for review'}.</p> : null}
              <div className="photography-gallery-filters" role="tablist" aria-label="Gallery filters">
                <button type="button" className={galleryCategory === 'all' ? 'is-active' : ''} onClick={() => setGalleryCategory('all')}>All <span>{media.length}</span></button>
                <button type="button" className={reviewFilter === 'needs_review' ? 'is-active' : ''} onClick={() => setReviewFilter((value) => value === 'needs_review' ? 'all' : 'needs_review')}>Needs Review <span>{media.filter((item) => String(item.reviewStatus || '').toUpperCase() === 'NEEDS_REVIEW').length}</span></button>
                <button type="button" className={reviewFilter === 'approved' ? 'is-active' : ''} onClick={() => setReviewFilter((value) => value === 'approved' ? 'all' : 'approved')}>Approved <span>{media.filter((item) => String(item.reviewStatus || '').toUpperCase() === 'APPROVED').length}</span></button>
                <button type="button" className={reviewFilter === 'low_confidence' ? 'is-active' : ''} onClick={() => setReviewFilter((value) => value === 'low_confidence' ? 'all' : 'low_confidence')}>Low Confidence</button>
                {reviewCategories.map((category) => <button type="button" key={category.key || category.id} className={galleryCategory === (category.key || category.id) ? 'is-active' : ''} onClick={() => setGalleryCategory(category.key || category.id)}>{category.name} <span>{media.filter((item) => String(item.reviewedCategory || item.finalCategory || item.aiSuggestedCategory || '').toLowerCase() === String(category.key || category.id).toLowerCase()).length}</span></button>)}
              </div>
              <AccountManagerActionMessage error={galleryAction.error || galleryWarning} success={gallerySuccess} />
            </div>
            {resource.loading ? <div className="photography-gallery-loading" role="status">Loading gallery images…</div> : null}
            <div className="photography-gallery">{visibleMedia.map((item) => {
              // AI labels resolve against the centralized final taxonomy. A
              // correction is persisted as review metadata; it never moves a
              // OneDrive item before the explicit organization gate.
              const aiCategory = item.aiSuggestedCategory
                ? reviewCategories.find((category) => {
                  const suggestion = String(item.aiSuggestedCategory).trim().toLowerCase();
                  return [category.key, category.id, category.name]
                    .filter(Boolean)
                    .some((value) => String(value).trim().toLowerCase() === suggestion);
                })
                : null;
              const aiCategoryKey = aiCategory?.key || aiCategory?.id || null;
              const aiCategoryDiffers = aiCategoryKey && String(aiCategoryKey).toLowerCase() !== String(item.categoryKey || '').toLowerCase();
              const selected = selectedMedia.includes(item.id);
              const fileName = item.originalFileName || item.fileName;
              const categoryLabel = formatCategoryLabel(item.aiSuggestedCategory || item.categoryKey);
              return (
                <article className={`photography-thumb ${selected ? 'photography-thumb--selected' : ''}`} key={item.id}>
                  <button className="photography-thumb__selector" type="button" aria-describedby="photography-gallery-selection-help" aria-label={`${selected ? 'Deselect' : 'Select'} ${fileName}`} aria-pressed={selected} onClick={() => toggleMedia(item.id)}>
                    {(item.previewUrl || item.thumbnailUrl) && !brokenPreviews.has(item.id) ? (
                      <img
                        src={resolveApiAssetUrl(item.thumbnailUrl || item.previewUrl)}
                        alt=""
                        loading="lazy"
                        onError={() => setBrokenPreviews((current) => current.has(item.id) ? current : new Set(current).add(item.id))}
                      />
                    ) : <span className="photography-thumb__placeholder">Preview unavailable</span>}
                    <span className="photography-thumb__check" aria-hidden="true">✓</span>
                    <span className="photography-thumb__category" title={`Category: ${categoryLabel}`}>{categoryLabel}</span>
                    <span>{fileName}</span>
                  </button>
                  <small>{item.categoryKey} · {item.fileSizeLabel || formatBytes(item.fileSize)}</small>
                  <AccountManagerStatus value={item.reviewStatus || item.processingStatus || item.status} />
                  <button className="secondary-button photography-thumb__review" type="button" onClick={() => openReviewMedia(item)}>
                    Open image
                  </button>
                  {item.aiSuggestedCategory ? (
                    <div className="photography-thumb__ai" title={item.detections?.length ? item.detections.map((detection) => `${detection.label} (${detection.confidence}%)`).join(', ') : ''}>
                      <small>AI: {item.aiSuggestedCategory}{item.aiConfidence !== null ? ` · ${item.aiConfidence}%` : ''}</small>
                      {item.detections?.length ? <small className="photography-thumb__detections">{item.detections.map((detection) => detection.label).join(', ')}</small> : null}
                      {aiCategoryDiffers && editableByAm ? (
                        <button
                          type="button"
                          className="secondary-button"
                          disabled={action.pending}
                          onClick={() => runAndRefresh(() => accountManagerApi.changePhotographyMediaCategory(taskId, { mediaIds: [item.id], categoryKey: aiCategoryKey, aiCategory: item.aiSuggestedCategory, aiConfidence: item.aiConfidence }), 'Category reviewed from AI suggestion')}
                        >
                          Use AI suggestion
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </article>
              );
            })}</div>
            {selectedMedia.length ? (
              <div className="photography-gallery-bulk-toolbar" role="toolbar" aria-label="Selected image review actions">
                <div className="photography-gallery-bulk-toolbar__summary">
                  <strong>{selectedMedia.length} image{selectedMedia.length === 1 ? '' : 's'} selected</strong>
                  <span>Choose the final system category, then approve or publish.</span>
                </div>
                <div className="photography-gallery-bulk-toolbar__actions">
                  <AccountManagerField label="Final category">
                    <select value={targetCategory} onChange={(event) => { setTargetCategory(event.target.value); setGallerySuccess(''); setGalleryWarning(''); }} disabled={!editableByAm || galleryAction.pending}>
                      <option value="">Choose category</option>
                      {reviewCategories.map((category) => <option key={category.key || category.id} value={category.key || category.id}>{category.name}</option>)}
                    </select>
                  </AccountManagerField>
                  <button className="secondary-button" type="button" disabled={galleryButtons.moveDisabled} onClick={moveSelectedMedia}>{galleryAction.pending ? 'Saving…' : 'Save category'}</button>
                  <button className="primary-button" type="button" disabled={!editableByAm || !selectedMedia.length || galleryAction.pending} onClick={approveSelectedMedia}>Approve selected</button>
                  <button className="primary-button photography-gallery-bulk-toolbar__publish" type="button" disabled={!editableByAm || !selectedMedia.length || galleryAction.pending || (!targetCategory && selectedMedia.some((mediaId) => { const item = media.find((candidate) => String(candidate.id) === String(mediaId)); return !item?.reviewedCategory && !item?.finalCategory; }))} onClick={publishSelectedMedia}>Approve &amp; publish</button>
                  <button className="text-button" type="button" onClick={() => setSelectedMedia([])}>Clear</button>
                </div>
              </div>
            ) : null}
            {reviewMedia ? (
              <div className="photography-review-modal" role="dialog" aria-modal="true" aria-label={`Review ${reviewMedia.originalFileName || reviewMedia.fileName}`} onClick={(event) => { if (event.target === event.currentTarget) closeReviewMedia(); }}>
                <div className="photography-review-modal__content">
                  <div className="photography-review-modal__header">
                    <strong>{reviewMedia.originalFileName || reviewMedia.fileName}</strong>
                    <button className="secondary-button" type="button" onClick={closeReviewMedia}>Close</button>
                  </div>
                  <div className="photography-review-modal__stage">
                    <button className="photography-review-modal__nav photography-review-modal__nav--prev" type="button" aria-label="Previous image" disabled={reviewMediaIndex <= 0} onClick={showPreviousReviewMedia}>‹</button>
                    <img src={resolveApiAssetUrl(reviewMedia.taskPreviewUrl || reviewMedia.previewUrl || reviewMedia.thumbnailUrl)} alt={reviewMedia.originalFileName || reviewMedia.fileName} />
                    <button className="photography-review-modal__nav photography-review-modal__nav--next" type="button" aria-label="Next image" disabled={reviewMediaIndex === -1 || reviewMediaIndex >= visibleMedia.length - 1} onClick={showNextReviewMedia}>›</button>
                  </div>
                  <div className="photography-review-modal__details">
                    <span>Uploaded category: {reviewMedia.categoryKey || '—'}</span>
                    <span>AI category: {reviewMedia.aiSuggestedCategory || 'Not detected'}</span>
                    {reviewMedia.aiConfidence !== null && reviewMedia.aiConfidence !== undefined ? <span>AI confidence: {reviewMedia.aiConfidence}%</span> : null}
                    {reviewMedia.detections?.length ? <span>Detected objects: {reviewMedia.detections.map((detection) => `${detection.label} (${detection.confidence ?? '—'}%)`).join(', ')}</span> : null}
                  </div>
                  <div className="photography-review-modal__footer">
                    <AccountManagerField label="Final category">
                      <select value={modalCategory} onChange={(event) => setModalCategory(event.target.value)} disabled={!editableByAm || galleryAction.pending}>
                        <option value="">Choose category</option>
                        {reviewCategories.map((category) => <option key={category.key || category.id} value={category.key || category.id}>{category.name}</option>)}
                      </select>
                    </AccountManagerField>
                    <button className="secondary-button" type="button" disabled={!editableByAm || !modalCategory || galleryAction.pending} onClick={saveModalCategory}>{galleryAction.pending ? 'Saving…' : 'Save category'}</button>
                    <button className="primary-button" type="button" disabled={!editableByAm || galleryAction.pending} onClick={approveModalMedia}>Approve selected</button>
                  </div>
                </div>
              </div>
            ) : null}
            {showOrganizationDialog ? (
              <div className="photography-review-modal" role="dialog" aria-modal="true" aria-label="Approve and organize event media" onClick={(event) => { if (event.target === event.currentTarget) setShowOrganizationDialog(false); }}>
                <div className="photography-review-modal__content">
                  <div className="photography-review-modal__header"><strong>Approve &amp; Publish Event</strong><button className="secondary-button" type="button" onClick={() => setShowOrganizationDialog(false)}>Cancel</button></div>
                  <p>{media.filter((item) => String(item.reviewStatus || '').toUpperCase() === 'APPROVED').length} approved images will receive canonical filenames and move from staging into the final OneDrive event structure.</p>
                  <p>{media.filter((item) => !['APPROVED', 'SEARCHABLE'].includes(String(item.reviewStatus || '').toUpperCase())).length} images still need review.</p>
                  <p><strong>Final folder:</strong> Clients / {record.clientName || 'Client'} / Events / {String(record.eventDate || record.shootDate || '').slice(0, 4) || 'Year'} / {record.eventName || 'Event'} / 02_Post_Event / Photos</p>
                  <div className="studio-actions">
                    <button className="secondary-button" type="button" disabled={galleryAction.pending} onClick={() => organizeApprovedMedia(true)}>Approve Reviewed Only</button>
                    <button className="primary-button" type="button" disabled={galleryAction.pending || media.some((item) => !['APPROVED', 'SEARCHABLE'].includes(String(item.reviewStatus || '').toUpperCase()))} onClick={() => organizeApprovedMedia(false)}>Approve &amp; Publish Event</button>
                  </div>
                </div>
              </div>
            ) : null}
          </AccountManagerSection>
          <AccountManagerSection title="Delivery Version History">
            <div className="activity-list">{(record.deliveries || []).map((delivery) => <article className="activity-item" key={delivery.id}><span className="activity-dot activity-dot--green" /><div><strong>Version {delivery.version} · {delivery.status}</strong><p>{delivery.imageCount} images · {formatBytes(delivery.totalSize)}</p><small>{formatAccountManagerDate(delivery.reviewedAt || delivery.createdAt)}</small></div></article>)}</div>
          </AccountManagerSection>
          <AccountManagerSection title="Activity History">
            <div className="activity-list">{(record.activity || []).map((item) => <article className="activity-item" key={item.id}><span className="activity-dot activity-dot--blue" /><div><strong>{item.action}</strong><p>{item.detail || item.resource || ''}</p><small>{formatAccountManagerDate(item.createdAt || item.created_at)}</small></div></article>)}</div>
          </AccountManagerSection>
          <AccountManagerActionMessage error={action.error} success={action.success} />
        </AccountManagerResourceState>
      </AccountManagerPage>
    </AccountManagerPermissionBoundary>
  );

  const summary = {
    total: items.length,
    waiting: items.filter((item) => ['waiting_for_upload', 'link_generated'].includes(item.status)).length,
    uploading: items.filter((item) => item.status === 'uploading').length,
    review: items.filter((item) => ['submitted', 'resubmitted', 'under_review'].includes(item.status)).length,
    changes: items.filter((item) => item.status === 'changes_requested').length,
    completed: items.filter((item) => ['approved', 'completed'].includes(item.status)).length,
  };
  const columns = [
    { key: 'status', label: 'Status', render: (item) => <AccountManagerStatus value={item.status} /> },
    { key: 'title', label: 'Task' },
    { key: 'clientName', label: 'Client' },
    { key: 'eventName', label: 'Event' },
    { key: 'photographerName', label: 'Photographer' },
    { key: 'shootDate', label: 'Shoot Date', render: (item) => formatAccountManagerDate(item.shootDate || item.eventDate) },
    { key: 'progress', label: 'Upload Progress', render: (item) => `${item.progress?.percentage || 0}%` },
    { key: 'images', label: 'Images', render: (item) => item.progress?.imageCount || item.progress?.completedFiles || 0 },
    { key: 'failedFiles', label: 'Failed Files', render: (item) => item.progress?.failedFiles || 0 },
    { key: 'requiredBuckets', label: 'Required Buckets', render: (item) => `${item.progress?.completedRequiredCategoryCount || 0} / ${item.progress?.requiredCategoryCount || item.categories?.length || 2}` },
    { key: 'uploadDeadline', label: 'Deadline', render: (item) => formatAccountManagerDate(item.uploadDeadline) },
    { key: 'updatedAt', label: 'Last Activity', render: (item) => formatAccountManagerDate(item.updatedAt) },
    { key: 'actions', label: 'Actions', render: (item) => <AccountManagerLink to={`/account-manager/photography/tasks/${encodeURIComponent(item.id)}`}>View Task</AccountManagerLink> },
  ];
  return (
    <AccountManagerPermissionBoundary permission="account_manager.photographer_tasks.manage">
      <AccountManagerPage title="Photography Tasks" description="Manage photography assignments, photographer deliveries, media uploads and reviews." actions={<button className="primary-button" type="button" onClick={() => setShowCreate((value) => !value)}>+ Create Photography Task</button>}>
        <AccountManagerSummary items={[{ label: 'Total Tasks', value: summary.total }, { label: 'Waiting for Photographer', value: summary.waiting }, { label: 'Upload In Progress', value: summary.uploading }, { label: 'Waiting for Review', value: summary.review }, { label: 'Changes Requested', value: summary.changes }, { label: 'Completed', value: summary.completed }]} />
        {createdTask?.currentLink?.publicUrl || createdTask?.currentLink?.uploadUrl ? <AccountManagerSection title="Secure link created" description="Copy this link now. Paradigm stores only its hash and will not reveal the secret again.">
          <div className="connection-card"><div className="connection-card__copy"><strong>{createdTask.taskNumber}</strong><p>{`${window.location.origin}${normalizePublicLink(createdTask.currentLink.publicUrl || createdTask.currentLink.uploadUrl)}`}</p></div></div>
          <div className="studio-actions"><button className="primary-button" type="button" onClick={() => navigator.clipboard?.writeText(`${window.location.origin}${normalizePublicLink(createdTask.currentLink.publicUrl || createdTask.currentLink.uploadUrl)}`)}>Copy secure link</button><AccountManagerLink to={`/account-manager/photography/tasks/${encodeURIComponent(createdTask.id)}`}>Open task</AccountManagerLink></div>
        </AccountManagerSection> : null}
        {showCreate ? <AccountManagerSection title="Create Photography Task" description="Select an authorized Paradigm event. Client, date, and location come from the event record.">
          <form className="stack-form" onSubmit={createTask}>
            <div className="field-grid field-grid--triple">
              <AccountManagerField label="Event *"><select required value={form.eventId} onChange={(event) => setField('eventId', event.target.value)}><option value="">Select event</option>{events.map((item) => <option key={item.id} value={item.id}>{item.name} · {formatAccountManagerDate(item.eventDate)}</option>)}</select></AccountManagerField>
              <AccountManagerField label="Client"><input readOnly value={selectedEvent?.clientName || selectedEvent?.client?.name || selectedEvent?.clientId || ''} /></AccountManagerField>
              <AccountManagerField label="Event date"><input readOnly value={selectedEvent?.eventDate || ''} /></AccountManagerField>
              <AccountManagerField label="Location"><input readOnly value={selectedEvent?.venue || selectedEvent?.location || ''} /></AccountManagerField>
              <AccountManagerField label="Task Title"><input value={form.title} onChange={(event) => setField('title', event.target.value)} placeholder={selectedEvent ? `${selectedEvent.name} photography delivery` : ''} /></AccountManagerField>
              <AccountManagerField label="Photographer Name *"><input required value={form.photographerName} onChange={(event) => setField('photographerName', event.target.value)} /></AccountManagerField>
              <AccountManagerField label="Photographer Email"><input type="email" value={form.photographerEmail} onChange={(event) => setField('photographerEmail', event.target.value)} /></AccountManagerField>
              <AccountManagerField label="Photographer Phone"><input value={form.photographerPhone} onChange={(event) => setField('photographerPhone', event.target.value)} /></AccountManagerField>
              <AccountManagerField label="Company / Agency"><input value={form.photographerAgency} onChange={(event) => setField('photographerAgency', event.target.value)} /></AccountManagerField>
              <AccountManagerField label="Upload Deadline *"><input required type="datetime-local" value={form.uploadDeadline} onChange={(event) => setField('uploadDeadline', event.target.value)} /></AccountManagerField>
              <AccountManagerField label="Link Expiration Date"><input type="datetime-local" value={form.linkExpirationDate} onChange={(event) => setField('linkExpirationDate', event.target.value)} /></AccountManagerField>
            </div>
            <AccountManagerField label="Instructions"><textarea dir="auto" value={form.instructions} onChange={(event) => setField('instructions', event.target.value)} /></AccountManagerField>
            <AccountManagerField label="Notes"><textarea dir="auto" value={form.notes} onChange={(event) => setField('notes', event.target.value)} /></AccountManagerField>
            <div className="photography-category-grid"><article className="portal-card"><strong>Setup</strong><span>Stage, podium, backdrop, branding, registration, ballroom, booths, lighting and signage.</span></article><article className="portal-card"><strong>General Pictures</strong><span>People, speakers, guests, activities, crowd, ceremony and networking.</span></article></div>
            <button className="primary-button" type="submit" disabled={action.pending || eventsResource.loading}>Create Task & Generate Link</button>
            <AccountManagerActionMessage error={action.error} success={action.success} />
          </form>
        </AccountManagerSection> : null}
        <section className="portal-panel"><div className="field-grid field-grid--double"><AccountManagerField label="Search"><input value={filters.search} onChange={(event) => setFilters((current) => ({ ...current, search: event.target.value }))} placeholder="Task, event, client or photographer" /></AccountManagerField><AccountManagerField label="Status"><select value={filters.status} onChange={(event) => setFilters((current) => ({ ...current, status: event.target.value }))}><option value="">All statuses</option>{['waiting_for_upload', 'uploading', 'submitted', 'processing', 'partially_ready', 'ready', 'failed', 'expired', 'revoked'].map((value) => <option key={value} value={value}>{value.replaceAll('_', ' ')}</option>)}</select></AccountManagerField></div></section>
        <AccountManagerResourceState loading={resource.loading} error={resource.error} retry={resource.retry} empty={!items.length} emptyTitle={t('accountManager.states.noPhotographerTasks')} emptyMessage={t('accountManager.states.noPhotographerTasksMessage')}>
          <section className="portal-panel"><AccountManagerTable columns={columns} rows={items} /></section>
        </AccountManagerResourceState>
      </AccountManagerPage>
    </AccountManagerPermissionBoundary>
  );
}
