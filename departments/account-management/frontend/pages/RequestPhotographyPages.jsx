import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { accountManagerApi, asAccountManagerList } from '../services/accountManagerApi.js';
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

const requestTypes = ['IMAGE_SELECTION', 'IMAGE_EDITING', 'METADATA_CORRECTION', 'PR_PACKAGE', 'PROPOSAL_MEDIA', 'SOCIAL_MEDIA_EXPORT', 'WEBSITE_EXPORT', 'PRESS_EXPORT', 'PHOTO_UPDATE', 'MISSING_MEDIA_SEARCH', 'RE_CATEGORIZATION', 'URGENT_CLIENT_REQUEST', 'OTHER'];
const defaultPhotographyCategories = [
  ['people', 'People'],
  ['podiums', 'Podium'],
  ['stage_setups', 'Stage Setups'],
  ['backdrops', 'Backdrop'],
  ['signage', 'Signage'],
  ['logos', 'Logos'],
  ['gates', 'Gates'],
  ['registration_counters', 'Registration Counter'],
  ['ballroom_layouts', 'Ballroom Layouts'],
  ['chairs_and_side_tables', 'Chairs & Side Tables'],
  ['lighting_systems', 'Lighting System'],
  ['exhibition_booths', 'Exhibition Booths'],
  ['mockups', 'Mockups'],
  ['giveaways', 'Giveaways'],
  ['other', 'Other'],
];

function formatBytes(value) {
  const bytes = Number(value || 0);
  if (bytes >= 1024 ** 3) return `${Math.round(bytes / 1024 ** 3 * 10) / 10} GB`;
  if (bytes >= 1024 ** 2) return `${Math.round(bytes / 1024 ** 2 * 10) / 10} MB`;
  return `${bytes} B`;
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
          <AccountManagerSection title={t('accountManager.studioRequests.sharedConversation')} description={t('accountManager.studioRequests.sharedConversationNotice')}>
            <div className="activity-list">{messages.map((item) => <article className="activity-item" key={item.id}><span className="activity-dot activity-dot--green" /><div><strong>{item.authorName || item.senderName}</strong><p dir="auto">{item.content}</p><small>{formatAccountManagerDate(item.createdAt)}</small></div></article>)}</div>
            <form className="stack-form" onSubmit={sendMessage}><AccountManagerField label={t('accountManager.labels.message')}><textarea required dir="auto" value={message} onChange={(event) => setMessage(event.target.value)} /></AccountManagerField><button className="secondary-button" type="submit" disabled={action.pending}>{t('accountManager.actions.send')}</button></form>
            <AccountManagerActionMessage error={action.error} success={action.success} />
          </AccountManagerSection>
        </AccountManagerResourceState>
      </AccountManagerPage>
    </AccountManagerPermissionBoundary>
  );

  return (
    <AccountManagerPermissionBoundary permission="account_manager.studio_requests.view_own">
      <AccountManagerPage title={t('accountManager.pages.studioRequests')} description={t('accountManager.studioRequests.description')} actions={<AccountManagerLink className="primary-button" to="/account-manager/studio-requests/new">{t('accountManager.actions.createRequest')}</AccountManagerLink>}>
        <AccountManagerResourceState loading={resource.loading} error={resource.error} retry={resource.retry} empty={!items.length} emptyTitle={t('accountManager.states.noStudioRequests')} emptyMessage={t('accountManager.states.noStudioRequestsMessage')}>
          <section className="portal-panel"><AccountManagerTable columns={columns} rows={items} /></section>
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
  const resource = useAccountManagerResource(() => activity ? accountManagerApi.listPhotographyUploadActivity(filters) : batchId ? accountManagerApi.getPhotographerUploadBatch(batchId) : Promise.resolve(null), activity ? `upload-activity:${JSON.stringify(filters)}` : batchId ? `upload:${batchId}` : 'new-upload-link');
  async function createLink(event) { event.preventDefault(); const result = await action.run(() => accountManagerApi.createPhotographerUploadLink(form), t('accountManager.messages.uploadLinkCreated')); if (result) setCreated(result); }
  async function retry() { const result = await action.run(() => accountManagerApi.retryPhotographerUploadBatch(batchId), t('accountManager.messages.uploadRetryStarted')); if (result) resource.setData(result); }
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
    return (
      <AccountManagerPermissionBoundary permission="account_manager.photographer_tasks.manage">
        <AccountManagerPage title="Photography Upload Activity">
          <AccountManagerSection title="Filters">
            <div className="field-grid field-grid--triple">
              <AccountManagerField label="Search"><input value={filters.search} onChange={(event) => setFilters({ ...filters, search: event.target.value })} placeholder="Filename / Event / Client / Photographer" /></AccountManagerField>
              <AccountManagerField label="Upload Status"><select value={filters.uploadStatus} onChange={(event) => setFilters({ ...filters, uploadStatus: event.target.value })}><option value="">All</option>{['completed', 'uploading', 'failed', 'verification_failed', 'deleted', 'replaced'].map((status) => <option key={status} value={status}>{status}</option>)}</select></AccountManagerField>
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

export function AccountManagerPhotographerTasksPage({ taskId }) {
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
