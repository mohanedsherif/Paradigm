import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { OneDriveMediaLibraryPage } from '@shared/portals/StudioAdminPages.jsx';
import { accountManagerAdminApi, adminItems } from '../services/accountManagerAdminApi.js';
import { PhotographerTaskReviewPage } from './PhotographerTaskReviewPage.jsx';
import { AdminActionMessage, AdminFilters, AdminPage, AdminResourceState, AdminSection, AdminStatus, AdminSummaryCards, AdminTable, humanize, useAdminAction, useAdminResource } from '../components/AccountManagerAdminUi.jsx';

const definitions = {
  clients: { loader: accountManagerAdminApi.clients, columns: ['name', 'code', 'accountManagerName', 'activeEvents', 'status', 'lastActivityAt'] },
  events: { loader: accountManagerAdminApi.events, columns: ['name', 'eventCode', 'clientName', 'accountManagerName', 'eventDate', 'deliveryDeadline', 'stage', 'progress', 'status'] },
  media: { loader: accountManagerAdminApi.media, columns: ['fileName', 'eventId', 'mediaType', 'source', 'status', 'createdAt'] },
  studioRequests: { loader: accountManagerAdminApi.studioRequests, columns: ['requestNumber', 'title', 'clientName', 'eventName', 'createdByName', 'priority', 'deadline', 'status', 'lastActivityAt'] },
  packages: { loader: accountManagerAdminApi.packages, columns: ['packageNumber', 'name', 'clientName', 'eventName', 'recipientName', 'version', 'publishedAt', 'reviewDeadline', 'status', 'mediaCount'] },
  photoUpdates: { loader: accountManagerAdminApi.photoUpdates, columns: ['requestNumber', 'clientName', 'eventName', 'createdByName', 'reason', 'priority', 'deadline', 'status', 'lastActivityAt'] },
  photographerTasks: { loader: accountManagerAdminApi.photographerTasks, columns: ['taskNumber', 'eventName', 'photographerName', 'accountManagerName', 'eventDate', 'uploadDeadline', 'status', 'progress', 'failedFiles'] },
  uploads: { loader: accountManagerAdminApi.uploads, columns: ['batchName', 'clientId', 'eventId', 'status', 'totalFiles', 'completedFiles', 'failedFiles', 'duplicateFiles', 'progress', 'oneDriveStatus', 'lastActivityAt'] },
  proposals: { loader: accountManagerAdminApi.proposals, columns: ['proposalNumber', 'name', 'clientName', 'eventName', 'ownerName', 'status', 'deadline', 'mediaCount', 'updatedAt'] },
  activity: { loader: accountManagerAdminApi.activity, columns: ['createdAt', 'actorName', 'action', 'resource', 'status', 'detail'] },
};

const pageKey = { clients: 'clients', events: 'events', media: 'media', studioRequests: 'studioRequests', packages: 'packages', photoUpdates: 'photoUpdates', photographerTasks: 'photographerTasks', uploads: 'uploads', proposals: 'proposals', activity: 'activity' };

const detailLoaders = { clients: accountManagerAdminApi.client, events: accountManagerAdminApi.event, studioRequests: accountManagerAdminApi.studioRequest, packages: accountManagerAdminApi.package, photoUpdates: accountManagerAdminApi.photoUpdate, photographerTasks: accountManagerAdminApi.photographerTask, proposals: accountManagerAdminApi.proposal };

const proposalStatuses = ['submitted', 'awaiting_studio_review', 'accepted', 'assigned', 'in_progress', 'studio_internal_review', 'proposal_ready', 'delivered_to_account_manager', 'revision_requested', 'approved', 'completed', 'rejected'];
const ACCEPTED_PHOTOGRAPHER_MEDIA_STATUSES = 'APPROVED,SEARCHABLE';
const ACCEPTED_PHOTOGRAPHER_MEDIA_PAGE_SIZE = 10;

function requestLabel(t, key, fallback) {
  return t(`accountManagerAdmin.studioRequests.${key}`, { defaultValue: fallback });
}

function categoryLabel(value) {
  return humanize(String(value || '').replace(/^\d+_/, ''));
}

function toAcceptedPhotographerGalleryItem(item) {
  const name = item.fileName || item.originalFileName || item.name || 'Event photo';
  return {
    ...item,
    id: item.id,
    type: 'image',
    name,
    event: item.eventName || item.eventId || '',
    category: categoryLabel(item.finalCategory || item.reviewedCategory || item.category),
    location: item.place || '',
    date: item.eventDate || item.createdAt || '',
    size: item.fileSize || item.size || 0,
    thumbnailUrl: item.thumbnailUrl,
    downloadUrl: item.previewUrl,
    webUrl: item.oneDriveFolderUrl || ''
  };
}

function toEventFolderItem(event) {
  const name = event.name || event.eventName || 'Untitled event';
  return {
    id: event.id,
    type: 'folder',
    name,
    event: name,
    category: event.clientName || '',
    date: event.startDate || event.eventDate || '',
    folderPath: '',
  };
}

function formatFileSize(value) {
  const bytes = Number(value || 0);
  if (!bytes) return '-';
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function ClientDocumentsList({ documents = [] }) {
  if (!documents.length) return <p className="studio-muted">No documents uploaded for this client.</p>;
  return (
    <ul className="client-document-list">
      {documents.map((documentItem) => (
        <li key={documentItem.id || documentItem.name}>
          <div>
            <strong>{documentItem.name || documentItem.fileName || 'Client document'}</strong>
            <span>{documentItem.mimeType || documentItem.type || 'Document'} · {formatFileSize(documentItem.size || documentItem.sizeBytes)}</span>
          </div>
          <div className="client-document-list__actions">
            {documentItem.dataUrl ? <a className="secondary-button" href={documentItem.dataUrl} target="_blank" rel="noreferrer">Open</a> : null}
            {documentItem.dataUrl ? <a className="text-button" href={documentItem.dataUrl} download={documentItem.name || documentItem.fileName || 'client-document'}>Download</a> : null}
          </div>
        </li>
      ))}
    </ul>
  );
}

function ClientOverview({ client }) {
  const navigate = useNavigate();
  const field = (label, value) => <div><dt>{label}</dt><dd>{value || '-'}</dd></div>;
  return (
    <AdminPage title={client.name} description={client.companyName || client.clientCode} actions={<button className="secondary-button" type="button" onClick={() => navigate('/account-manager-admin/clients')}>Back to clients</button>}>
      <section className="client-detail-hero portal-panel">
        <span className="client-logo-cell client-logo-cell--large">{client.logoUrl ? <img src={client.logoUrl} alt="" /> : (client.name || '?').slice(0, 2).toUpperCase()}</span>
        <div>
          <p className="eyebrow">Client profile</p>
          <h3>{client.name}</h3>
          <p>{client.notes || 'No client notes added yet.'}</p>
        </div>
        <AdminStatus value={client.status} />
      </section>
      <div className="client-detail-grid">
        <AdminSection title="Client details">
          <dl className="admin-detail-list">
            {field('Client Code', client.clientCode)}
            {field('Company Name', client.companyName)}
            {field('Industry', client.industry)}
            {field('Tax ID', client.taxId)}
            {field('Website', client.website)}
            {field('Country', client.country)}
            {field('City', client.city)}
            {field('Address', client.address)}
            {field('Account Manager', client.accountManagerName)}
            {field('Active Events', client.activeEvents)}
          </dl>
        </AdminSection>
        <AdminSection title="Contacts">
          <dl className="admin-detail-list">
            {field('Primary Contact', client.primaryContactName)}
            {field('Primary Email', client.primaryContactEmail)}
            {field('Primary Phone', client.primaryContactPhone)}
            {field('Secondary Contact', client.secondaryContactName)}
            {field('Secondary Email', client.secondaryContactEmail)}
            {field('Secondary Phone', client.secondaryContactPhone)}
          </dl>
        </AdminSection>
      </div>
      <AdminSection title="Documents">
        <ClientDocumentsList documents={client.documents || []} />
      </AdminSection>
      <AdminSection title="Events">
        <AdminTable rows={client.events || []} columns={[{ key: 'eventCode', label: 'Event Code' }, { key: 'name', label: 'Event' }, { key: 'venue', label: 'Venue' }, { key: 'startDate', label: 'Start Date' }, { key: 'status', label: 'Status', render: (value) => <AdminStatus value={value} /> }]} onOpen={(row) => navigate(`/account-manager-admin/events/${encodeURIComponent(row.id)}`)} />
      </AdminSection>
      <AdminSection title="Assignment History">
        <AdminTable rows={client.assignmentHistory || []} columns={[{ key: 'accountManagerName', label: 'Account Manager' }, { key: 'assignedAt', label: 'Assigned At' }, { key: 'endedAt', label: 'Ended At' }, { key: 'reason', label: 'Reason' }, { key: 'status', label: 'Status', render: (value) => <AdminStatus value={value} /> }]} />
      </AdminSection>
    </AdminPage>
  );
}

// With no folder open and no search/filters active, browse events as
// folders (mirrors the non-admin Event Media page's folder browsing) rather
// than showing a flat, ungrouped list of every approved photo. Opening a
// folder (or entering a search/filter) switches to the flat media list,
// scoped to that event via eventId.
function searchAcceptedPhotographerMedia(params = {}) {
  const hasSearchOrFilters = Boolean(String(params.q || '').trim()) || Boolean(params.category) || Boolean(params.dateFrom) || Boolean(params.dateTo) || Boolean(params.month);
  if (!params.folderId && !hasSearchOrFilters) {
    return accountManagerAdminApi.events({ pageSize: 200 }).then((response) => {
      const items = adminItems(response).map(toEventFolderItem);
      return { items, nextCursor: '', total: items.length };
    });
  }
  // OneDriveMediaLibraryPage always calls searchMedia with a hardcoded
  // limit: 50 — ignore it and keep this page's own display size (10 per
  // page) rather than inheriting that.
  const pageSize = ACCEPTED_PHOTOGRAPHER_MEDIA_PAGE_SIZE;
  const page = Number(params.cursor) || 1;
  return accountManagerAdminApi.media({
    q: params.q,
    eventId: params.folderId || undefined,
    category: params.category,
    dateFrom: params.dateFrom,
    dateTo: params.dateTo,
    month: params.month,
    page,
    pageSize,
    reviewStatus: ACCEPTED_PHOTOGRAPHER_MEDIA_STATUSES,
    source: 'photographer_original',
    mediaType: 'image',
  }).then((response) => {
    const total = response.total || 0;
    return {
      items: adminItems(response).map(toAcceptedPhotographerGalleryItem),
      nextCursor: page * pageSize < total ? String(page + 1) : '',
      total,
    };
  });
}

function isOverdue(request) {
  return request?.deadline && !['completed', 'cancelled', 'rejected'].includes(request.status) && new Date(`${request.deadline}T23:59:59`) < new Date();
}

function StudioRequestOverview({ request, action, resource }) {
  const { t } = useTranslation();
  const [escalation, setEscalation] = useState('');
  const runEscalation = async () => {
    const result = await action.run(() => accountManagerAdminApi.escalateStudioRequest(request.id, { message: escalation }), requestLabel(t, 'escalated', 'Request escalated to Studio.'));
    if (result) { setEscalation(''); resource.setData(result); }
  };
  const field = (label, value) => <div className="studio-request-detail-field"><dt>{label}</dt><dd>{value || requestLabel(t, 'notProvided', 'Not provided')}</dd></div>;
  return <>
    <AdminPage title={request.title || request.requestNumber} description={`${request.requestNumber || ''} · ${requestLabel(t, 'detailSubtitle', 'Proposal request workspace')}`} actions={<button className="secondary-button" type="button" onClick={() => window.history.back()}>{requestLabel(t, 'backToRequests', 'Back to requests')}</button>}>
      <AdminActionMessage action={action} />
      <section className={`studio-request-hero ${isOverdue(request) ? 'studio-request-hero--overdue' : ''}`}>
        <div><span className="eyebrow">{requestLabel(t, 'requestOverview', 'Request overview')}</span><h3>{request.title || request.requestNumber}</h3><p>{request.instructions || requestLabel(t, 'noDescription', 'No description provided.')}</p></div>
        <div className="studio-request-hero__meta"><AdminStatus value={request.status} /><AdminStatus value={request.priority} />{isOverdue(request) ? <span className="studio-request-overdue">{requestLabel(t, 'overdue', 'Overdue')}</span> : null}</div>
      </section>
      <div className="studio-request-detail-grid">
        <AdminSection title={requestLabel(t, 'requestDetails', 'Request details')}><dl className="studio-request-detail-list">
          {field(requestLabel(t, 'requestNumber', 'Request number'), request.requestNumber)}{field(requestLabel(t, 'client', 'Client'), request.clientId)}{field(requestLabel(t, 'event', 'Related event'), request.eventId)}{field(requestLabel(t, 'type', 'Proposal type'), request.requestType)}{field(requestLabel(t, 'deadline', 'Required delivery date'), request.deadline)}{field(requestLabel(t, 'createdBy', 'Created by'), request.createdBy)}{field(requestLabel(t, 'assignedStudioAdmin', 'Assigned Studio Admin'), request.assignedStudioAdminId)}{field(requestLabel(t, 'updated', 'Last updated'), request.updatedAt)}
        </dl></AdminSection>
        <AdminSection title={requestLabel(t, 'clientBrief', 'Client brief')} description={requestLabel(t, 'clientBriefDescription', 'Information shared with the Studio team.')}><div className="studio-request-brief"><p>{request.instructions || requestLabel(t, 'noBrief', 'No client brief has been added yet.')}</p><div className="studio-request-chip-list">{(request.categories || []).map((category) => <span key={category.id || category.categoryId}>{category.categoryId}</span>)}{!request.categories?.length ? <span>{requestLabel(t, 'noServices', 'No required services selected')}</span> : null}</div></div></AdminSection>
      </div>
      <AdminSection title={requestLabel(t, 'workflow', 'Workflow')} description={requestLabel(t, 'workflowDescription', 'Keep the Studio team aligned on the next action.')}>
        <div className="studio-request-workflow"><div className="studio-request-workflow__steps">{proposalStatuses.slice(0, 8).map((status) => <span className={status === request.status ? 'is-current' : ''} key={status}><i />{requestLabel(t, `status_${status}`, humanize(status))}</span>)}</div><div className="studio-actions"><button className="primary-button" type="button" disabled={action.pending || !escalation.trim()} onClick={runEscalation}>{requestLabel(t, 'escalate', 'Escalate to Studio')}</button><button className="secondary-button" type="button" onClick={() => resource.retry()}>{requestLabel(t, 'refresh', 'Refresh')}</button></div><textarea className="studio-request-escalation" rows="3" value={escalation} onChange={(event) => setEscalation(event.target.value)} placeholder={requestLabel(t, 'escalationPlaceholder', 'Add a message for the Studio team…')} /></div>
      </AdminSection>
      <AdminSection title={requestLabel(t, 'audit', 'Request activity')}><dl className="studio-request-detail-list studio-request-detail-list--compact">{field(requestLabel(t, 'submitted', 'Submitted'), request.submittedAt || request.createdAt)}{field(requestLabel(t, 'completed', 'Completed'), request.completedAt)}{field(requestLabel(t, 'selectedFiles', 'Reference files'), request.selectedMediaVersionIds?.length ? `${request.selectedMediaVersionIds.length}` : '0')}</dl></AdminSection>
    </AdminPage>
  </>;
}

function AccountManagerAdminStudioRequestsPage({ resourceId }) {
  const { t } = useTranslation(); const navigate = useNavigate();
  const [search, setSearch] = useState(''); const [query, setQuery] = useState(''); const [status, setStatus] = useState(''); const [priority, setPriority] = useState(''); const [cardFilter, setCardFilter] = useState('');
  const resource = useAdminResource(() => resourceId ? accountManagerAdminApi.studioRequest(resourceId) : accountManagerAdminApi.studioRequests({ search: query, status: status || cardFilter, priority, pageSize: 100 }), `studio-requests:${resourceId || query}:${status}:${priority}:${cardFilter}`); const action = useAdminAction();
  const items = adminItems(resource.data);
  if (resourceId && resource.data) return <StudioRequestOverview request={resource.data} action={action} resource={resource} />;
  const counts = Object.fromEntries(proposalStatuses.map((key) => [key, items.filter((item) => item.status === key).length]));
  const cards = [
    ['all', requestLabel(t, 'total', 'Total requests'), items.length], ['awaiting_studio_review', requestLabel(t, 'awaitingReview', 'Awaiting Studio review'), counts.awaiting_studio_review || counts.submitted || 0], ['in_progress', requestLabel(t, 'inProgress', 'In progress'), counts.in_progress], ['studio_internal_review', requestLabel(t, 'internalReview', 'Internal review'), counts.studio_internal_review], ['delivered_to_account_manager', requestLabel(t, 'waitingAccountManager', 'Waiting for Account Manager'), counts.delivered_to_account_manager], ['revision_requested', requestLabel(t, 'revisionRequested', 'Revision requested'), counts.revision_requested], ['completed', requestLabel(t, 'completed', 'Completed'), counts.completed], ['overdue', requestLabel(t, 'overdue', 'Overdue'), items.filter(isOverdue).length]
  ];
  const rows = items.filter((item) => !cardFilter || cardFilter === 'all' || (cardFilter === 'overdue' ? isOverdue(item) : item.status === cardFilter));
  const columns = [
    { key: 'requestNumber', label: requestLabel(t, 'requestNumber', 'Request number') }, { key: 'title', label: requestLabel(t, 'title', 'Proposal title') }, { key: 'clientId', label: requestLabel(t, 'client', 'Client') }, { key: 'eventId', label: requestLabel(t, 'event', 'Event') }, { key: 'requestType', label: requestLabel(t, 'type', 'Proposal type') }, { key: 'priority', label: requestLabel(t, 'priority', 'Priority'), render: (value) => <AdminStatus value={value} /> }, { key: 'status', label: requestLabel(t, 'status', 'Status'), render: (value) => <AdminStatus value={value} /> }, { key: 'deadline', label: requestLabel(t, 'deadline', 'Delivery date'), render: (value, row) => <span className={isOverdue(row) ? 'studio-request-date--overdue' : ''}>{value || '—'}</span> }, { key: 'updatedAt', label: requestLabel(t, 'updated', 'Last updated') }
  ];
  return <AdminPage title={requestLabel(t, 'titlePage', 'Proposal Requests')} description={requestLabel(t, 'description', 'Create and track proposal requests sent to the Studio team.')} actions={<button className="primary-button" type="button" onClick={() => navigate('/account-manager/studio-requests/new')}>{requestLabel(t, 'create', 'Create Proposal Request')}</button>}>
    <AdminResourceState resource={resource} emptyMessage={requestLabel(t, 'empty', 'No proposal requests match the selected filters.')}>
      <AdminSummaryCards items={cards.map(([key, label, value]) => ({ label, value, urgent: key === 'overdue' && value > 0, onClick: () => setCardFilter(key) }))} />
      <AdminFilters search={search} setSearch={setSearch} onSubmit={() => setQuery(search)}><label className="field"><span>{requestLabel(t, 'status', 'Status')}</span><select value={status} onChange={(event) => { setStatus(event.target.value); setCardFilter(''); }}><option value="">{requestLabel(t, 'allStatuses', 'All statuses')}</option>{proposalStatuses.map((value) => <option value={value} key={value}>{humanize(value)}</option>)}</select></label><label className="field"><span>{requestLabel(t, 'priority', 'Priority')}</span><select value={priority} onChange={(event) => setPriority(event.target.value)}><option value="">{requestLabel(t, 'allPriorities', 'All priorities')}</option>{['low', 'normal', 'high', 'urgent'].map((value) => <option value={value} key={value}>{humanize(value)}</option>)}</select></label></AdminFilters>
      <AdminSection title={requestLabel(t, 'queue', 'Proposal request queue')} description={requestLabel(t, 'queueDescription', `${rows.length} requests in the current view.`)}><AdminTable rows={rows} columns={columns} onOpen={(row) => navigate(`/account-manager-admin/studio-requests/${row.id}`)} caption={requestLabel(t, 'titlePage', 'Proposal Requests')} /></AdminSection>
    </AdminResourceState>
  </AdminPage>;
}

export function AccountManagerAdminMonitoringPage({ type, resourceId }) {
  if (type === 'studioRequests') return <AccountManagerAdminStudioRequestsPage resourceId={resourceId} />;
  if (type === 'photographerTasks' && resourceId) return <PhotographerTaskReviewPage taskId={resourceId} />;
  if (type === 'media') return <OneDriveMediaLibraryPage
    searchMedia={searchAcceptedPhotographerMedia}
    imagesOnly
    eyebrow="Account Management Admin / Approved Photos"
    title="Accepted Photographer Photos"
    subtitle="Search photos approved by Account Managers after photographer review."
    onShare={(item) => accountManagerAdminApi.createMediaShareLink(item.id)}
  />;
  return <AccountManagerAdminStandardMonitoringPage type={type} resourceId={resourceId} />;
}

export function AccountManagerAdminCreatePhotographerTaskPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const action = useAdminAction();
  const events = useAdminResource(() => accountManagerAdminApi.events({ pageSize: 100 }), 'photographer-task-create-events');
  const team = useAdminResource(() => accountManagerAdminApi.team({ pageSize: 100 }), 'photographer-task-create-team');
  const eventItems = adminItems(events.data);
  const teamItems = adminItems(team.data);
  const [form, setForm] = useState({
    eventId: '', accountManagerId: '', title: '', priority: 'normal',
    photographerName: '', photographerEmail: '', photographerPhone: '', photographerAgency: '',
    uploadDeadline: '', linkExpirationDate: '', instructions: '', notes: '',
  });
  const set = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));
  const selectedEvent = eventItems.find((item) => String(item.id) === String(form.eventId));
  const submit = async (event) => {
    event.preventDefault();
    const result = await action.run(() => accountManagerAdminApi.createPhotographerTask(form), t('accountManagerAdmin.messages.taskCreated'));
    if (result?.id) navigate(`/account-manager-admin/photographer-tasks/${encodeURIComponent(result.id)}`);
  };
  return <AdminPage title="Create Photographer Task" description="Select an event and photographer, then generate a secure upload link. Optionally assign the task to a specific Account Manager." actions={<button className="secondary-button" type="button" onClick={() => navigate('/account-manager-admin/photographer-tasks')}>{t('accountManagerAdmin.actions.view')}</button>}>
    <AdminActionMessage action={action} />
    <AdminSection title="Task details">
      <form className="admin-form" onSubmit={submit}>
        <div className="field-grid">
          <label className="field"><span>Event *</span><select required value={form.eventId} onChange={set('eventId')}><option value="">Select event</option>{eventItems.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <label className="field"><span>Client</span><input readOnly value={selectedEvent?.clientName || ''} /></label>
          <label className="field"><span>{t('accountManagerAdmin.labels.assignee')} (optional — defaults to you)</span><select value={form.accountManagerId} onChange={set('accountManagerId')}><option value="">— Assign to myself —</option>{teamItems.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}</select></label>
          <label className="field"><span>{t('accountManagerAdmin.labels.priority')}</span><select value={form.priority} onChange={set('priority')}>{['low', 'normal', 'high', 'urgent'].map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
          <label className="field"><span>Task Title</span><input value={form.title} onChange={set('title')} placeholder={selectedEvent ? `${selectedEvent.name} photography delivery` : ''} /></label>
          <label className="field"><span>Photographer Name *</span><input required value={form.photographerName} onChange={set('photographerName')} /></label>
          <label className="field"><span>Photographer Email</span><input type="email" value={form.photographerEmail} onChange={set('photographerEmail')} /></label>
          <label className="field"><span>Photographer Phone</span><input value={form.photographerPhone} onChange={set('photographerPhone')} /></label>
          <label className="field"><span>Company / Agency</span><input value={form.photographerAgency} onChange={set('photographerAgency')} /></label>
          <label className="field"><span>Upload Deadline *</span><input required type="datetime-local" value={form.uploadDeadline} onChange={set('uploadDeadline')} /></label>
          <label className="field"><span>Link Expiration Date</span><input type="datetime-local" value={form.linkExpirationDate} onChange={set('linkExpirationDate')} /></label>
        </div>
        <label className="field"><span>{t('accountManagerAdmin.labels.instructions')}</span><textarea dir="auto" value={form.instructions} onChange={set('instructions')} /></label>
        <label className="field"><span>Notes</span><textarea dir="auto" value={form.notes} onChange={set('notes')} /></label>
        <button className="primary-button" type="submit" disabled={action.pending || events.loading}>Create Task & Generate Link</button>
      </form>
    </AdminSection>
  </AdminPage>;
}

function AccountManagerAdminStandardMonitoringPage({ type, resourceId }) {
  const { t } = useTranslation(); const navigate = useNavigate(); const definition = definitions[type];
  const [search, setSearch] = useState(''); const [query, setQuery] = useState('');
  const resource = useAdminResource(() => resourceId && detailLoaders[type] ? detailLoaders[type](resourceId) : definition.loader({ search: query, pageSize: 100 }), `${type}:${resourceId || query}`);
  const action = useAdminAction();
  const columns = definition.columns.map((key) => ({
    key,
    label: humanize(key.replace(/([a-z\d])([A-Z])/g, '$1 $2')),
    render: ['status', 'priority', 'approvalState', 'oneDriveStatus'].includes(key)
      ? (value) => <AdminStatus value={value} />
      : key === 'progress'
        ? (value) => typeof value === 'object' && value !== null ? `${Number(value.percentage || 0)}%` : `${Number(value || 0)}%`
        : key === 'failedFiles'
          ? (value, row) => value ?? row.progress?.failedFiles ?? 0
          : undefined
  }));
  const rows = adminItems(resource.data);
  const onOpen = ['clients', 'events', 'studioRequests', 'packages', 'photoUpdates', 'photographerTasks', 'proposals'].includes(type) ? (row) => navigate(`/account-manager-admin/${type === 'studioRequests' ? 'studio-requests' : type === 'photoUpdates' ? 'photo-updates' : type === 'photographerTasks' ? 'photographer-tasks' : type}/${row.id}`) : undefined;
  const extraAction = type === 'uploads' ? (row) => <button className="text-button" type="button" onClick={() => action.run(() => accountManagerAdminApi.retryUpload(row.id), t('accountManagerAdmin.messages.actionCompleted'))}>{t('accountManagerAdmin.actions.retryUpload')}</button> : null;
  const actions = type === 'photographerTasks' && !resourceId
    ? <button className="primary-button" type="button" onClick={() => navigate('/account-manager-admin/photographer-tasks/new')}>{t('accountManager.photographerTasks.create', { defaultValue: 'Create photographer task' })}</button>
    : null;
  if (type === 'clients' && resourceId && resource.data) return <ClientOverview client={resource.data} />;
  return <AdminPage title={resourceId && resource.data?.name ? resource.data.name : t(`accountManagerAdmin.pages.${pageKey[type]}`)} description={t(`accountManagerAdmin.descriptions.${pageKey[type]}`)} actions={actions}><AdminActionMessage action={action} />{!resourceId ? <AdminFilters search={search} setSearch={setSearch} onSubmit={() => setQuery(search)} /> : null}<AdminResourceState resource={resource} emptyMessage={type === 'packages' ? t('accountManagerAdmin.states.packageEmpty') : type === 'uploads' ? t('accountManagerAdmin.states.uploadEmpty') : undefined}>{resourceId && resource.data ? <AdminSection title={resource.data.title || resource.data.name || resource.data.requestNumber || humanize(type)}><dl className="admin-detail-list">{Object.entries(resource.data).filter(([, value]) => typeof value !== 'object').map(([key, value]) => <div key={key}><dt>{humanize(key)}</dt><dd>{String(value ?? '—')}</dd></div>)}</dl></AdminSection> : <AdminTable rows={rows} columns={extraAction ? [...columns, { key: '__action', label: '', render: (_value, row) => extraAction(row) }] : columns} onOpen={onOpen} caption={t(`accountManagerAdmin.pages.${pageKey[type]}`)} />}</AdminResourceState></AdminPage>;
}

export function AccountManagerAdminAnnouncementsPage() {
  const { t } = useTranslation(); const action = useAdminAction(); const resource = useAdminResource(() => accountManagerAdminApi.announcements({ pageSize: 100 }), 'announcements');
  const [form, setForm] = useState({ title: '', content: '', priority: 'normal', audienceType: 'all_account_managers', status: 'draft', isPinned: false, requiresAcknowledgement: false });
  const set = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.type === 'checkbox' ? event.target.checked : event.target.value }));
  const submit = async (event) => { event.preventDefault(); const result = await action.run(() => accountManagerAdminApi.createAnnouncement(form), t('accountManagerAdmin.messages.announcementCreated')); if (result) { setForm({ title: '', content: '', priority: 'normal', audienceType: 'all_account_managers', status: 'draft', isPinned: false, requiresAcknowledgement: false }); resource.retry(); } };
  return <AdminPage title={t('accountManagerAdmin.pages.announcements')} description={t('accountManagerAdmin.descriptions.announcements')}><AdminActionMessage action={action} /><div className="admin-assignment-layout"><form className="portal-panel admin-form" onSubmit={submit}><label className="field"><span>{t('accountManagerAdmin.labels.title')}</span><input required value={form.title} onChange={set('title')} /></label><label className="field"><span>{t('accountManagerAdmin.labels.content')}</span><textarea required rows="6" value={form.content} onChange={set('content')} /></label><div className="field-grid"><label className="field"><span>{t('accountManagerAdmin.labels.priority')}</span><select value={form.priority} onChange={set('priority')}>{['normal', 'important', 'urgent'].map((value) => <option value={value} key={value}>{value}</option>)}</select></label><label className="field"><span>{t('accountManagerAdmin.labels.status')}</span><select value={form.status} onChange={set('status')}><option value="draft">Draft</option><option value="scheduled">Scheduled</option><option value="published">Publish now</option></select></label></div><label><input type="checkbox" checked={form.isPinned} onChange={set('isPinned')} /> Pin announcement</label><label><input type="checkbox" checked={form.requiresAcknowledgement} onChange={set('requiresAcknowledgement')} /> Require acknowledgement</label><button className="primary-button" disabled={action.pending} type="submit">{t('accountManagerAdmin.actions.create')}</button></form><AdminSection title={t('accountManagerAdmin.pages.announcements')}><AdminResourceState resource={resource}><AdminTable rows={adminItems(resource.data)} columns={[{ key: 'title', label: t('accountManagerAdmin.labels.title') }, { key: 'priority', label: t('accountManagerAdmin.labels.priority'), render: (value) => <AdminStatus value={value} /> }, { key: 'status', label: t('accountManagerAdmin.labels.status'), render: (value) => <AdminStatus value={value} /> }, { key: 'readership', label: 'Recipients' }, { key: 'publishAt', label: 'Publish at' }]} /></AdminResourceState></AdminSection></div></AdminPage>;
}

export function AccountManagerAdminReportsPage() {
  const { t } = useTranslation(); const resource = useAdminResource(() => accountManagerAdminApi.reports({}), 'reports');
  return <AdminPage title={t('accountManagerAdmin.pages.reports')} description={t('accountManagerAdmin.descriptions.reports')}><AdminResourceState resource={resource}>{resource.data ? <><AdminSummaryCards items={Object.entries(resource.data.summary || {}).map(([key, value]) => ({ label: humanize(key), value }))} /><AdminSection title={t('accountManagerAdmin.labels.teamWorkload')}><AdminTable rows={resource.data.teamWorkload || []} columns={[{ key: 'name', label: t('accountManagerAdmin.labels.assignee') }, { key: 'state', label: t('accountManagerAdmin.labels.workload'), render: (value) => <AdminStatus value={value} /> }, { key: 'percent', label: '%' }, { key: 'activeTasks', label: t('accountManagerAdmin.labels.activeTasks') }, { key: 'overdueTasks', label: t('accountManagerAdmin.labels.overdueTasks') }, { key: 'explanation', label: 'Calculation' }]} /></AdminSection></> : null}</AdminResourceState></AdminPage>;
}

export function AccountManagerAdminNotificationsPage() {
  const { t } = useTranslation(); const navigate = useNavigate(); const resource = useAdminResource(() => accountManagerAdminApi.notifications({ pageSize: 100 }), 'notifications'); const action = useAdminAction();
  const rows = adminItems(resource.data);
  return <AdminPage title={t('accountManagerAdmin.pages.notifications')} description={t('accountManagerAdmin.descriptions.notifications')}><AdminActionMessage action={action} /><AdminResourceState resource={resource}><div className="admin-notification-list">{rows.map((item) => <button className={`portal-panel admin-notification ${item.readAt ? '' : 'admin-notification--unread'}`} type="button" key={item.id} onClick={async () => { const result = await action.run(() => accountManagerAdminApi.openNotification(item.id)); if (result?.href) navigate(result.href); resource.retry(); }}><AdminStatus value={item.priority || 'normal'} /><strong>{item.title || item.translationKey || item.type}</strong><span>{item.message || item.createdAt || item.created_at}</span></button>)}</div></AdminResourceState></AdminPage>;
}
