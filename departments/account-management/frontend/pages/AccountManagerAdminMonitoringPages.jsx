import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { resolveApiAssetUrl } from '@shared/services/api.js';
import { accountManagerAdminApi, adminItems } from '../services/accountManagerAdminApi.js';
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

function requestLabel(t, key, fallback) {
  return t(`accountManagerAdmin.studioRequests.${key}`, { defaultValue: fallback });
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
  const { t } = useTranslation(); const navigate = useNavigate(); const definition = definitions[type];
  if (type === 'studioRequests') return <AccountManagerAdminStudioRequestsPage resourceId={resourceId} />;
  const [search, setSearch] = useState(''); const [query, setQuery] = useState('');
  const [reassignTo, setReassignTo] = useState('');
  const resource = useAdminResource(() => resourceId && detailLoaders[type] ? detailLoaders[type](resourceId) : definition.loader({ search: query, pageSize: 100 }), `${type}:${resourceId || query}`);
  const action = useAdminAction();
  const columns = definition.columns.map((key) => ({
    key,
    label: humanize(key),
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
  if (resourceId && type === 'photographerTasks') {
    const task = resource.data || {};
    const refreshAfter = async (operation) => {
      const result = await action.run(operation, t('accountManagerAdmin.messages.actionCompleted'));
      if (result?.taskNumber) resource.setData(result);
      else if (result) resource.retry();
    };
    return <AdminPage title={task.taskNumber || task.title || 'Photographer Task'} description={`${task.clientName || ''}${task.eventName ? ` · ${task.eventName}` : ''}`}>
      <AdminActionMessage action={action} />
      <AdminResourceState resource={resource}>
        <AdminSummaryCards items={[
          { label: 'Status', value: task.status || '—' },
          { label: 'Images', value: task.progress?.imageCount || 0 },
          { label: 'Uploaded', value: `${task.progress?.percentage || 0}%` },
          { label: 'Failed', value: task.progress?.failedFiles || 0 },
          { label: 'Ready Buckets', value: `${task.progress?.completedRequiredCategoryCount || 0} / ${task.progress?.requiredCategoryCount || 2}` },
        ]} />
        <AdminSection title="Command Center">
          {task.currentLink?.publicUrl || task.currentLink?.uploadUrl ? <div className="connection-card"><div className="connection-card__copy"><strong>Copy this regenerated secret now</strong><p>{`${window.location.origin}${task.currentLink.publicUrl || task.currentLink.uploadUrl}`}</p></div><button className="primary-button" type="button" onClick={() => navigator.clipboard?.writeText(`${window.location.origin}${task.currentLink.publicUrl || task.currentLink.uploadUrl}`)}>Copy secure link</button></div> : null}
          <div className="studio-actions">
            <button className="secondary-button" type="button" onClick={() => refreshAfter(() => accountManagerAdminApi.regeneratePhotographerTaskLink(resourceId))}>Regenerate secure link</button>
            <button className="secondary-button" type="button" onClick={() => refreshAfter(() => accountManagerAdminApi.revokePhotographerTaskLink(resourceId))}>Revoke link</button>
            <button className="secondary-button" type="button" onClick={() => refreshAfter(() => accountManagerAdminApi.retryPhotographerTask(resourceId))}>Retry failed upload</button>
          </div>
          <div className="field-grid field-grid--double">
            <label className="field"><span>Account Manager ID</span><input value={reassignTo} onChange={(event) => setReassignTo(event.target.value)} /></label>
            <button className="secondary-button" type="button" disabled={!reassignTo} onClick={() => refreshAfter(() => accountManagerAdminApi.reassignPhotographerTask(resourceId, reassignTo))}>Reassign Account Manager</button>
          </div>
        </AdminSection>
        <AdminSection title="Task Overview"><dl className="admin-detail-list">{Object.entries(task).filter(([, value]) => typeof value !== 'object').map(([key, value]) => <div key={key}><dt>{humanize(key)}</dt><dd>{String(value ?? '—')}</dd></div>)}</dl></AdminSection>
        <AdminSection title="Media Gallery" description="Categories detected or assigned to each uploaded image.">
          <div className="admin-photographer-category-options" aria-label="Available categories">{(task.categories || []).map((category) => <span key={category.key || category.id}>{humanize(category.name || category.key || category.id)}</span>)}</div>
          <div className="admin-photographer-gallery">{(task.media || []).map((item) => {
            const category = humanize(item.aiSuggestedCategory || item.categoryKey || 'uncategorized');
            const preview = item.id ? `/api/account-manager-admin/photographer-tasks/${encodeURIComponent(task.id)}/media/${encodeURIComponent(item.id)}/preview` : null;
            return <article className="admin-photographer-gallery__item" key={item.id}>
              <div className="admin-photographer-gallery__image">
                {preview ? <a href={resolveApiAssetUrl(preview)} target="_blank" rel="noreferrer" aria-label={`Open ${item.originalFileName || item.fileName || 'image'}`}><img src={resolveApiAssetUrl(preview)} alt={item.originalFileName || item.fileName || ''} loading="lazy" /></a> : <span>Preview unavailable</span>}
                <strong title={`Category: ${category}`}>{category}</strong>
              </div>
              <small>{item.originalFileName || item.fileName || 'Unnamed file'}</small>
            </article>;
          })}</div>
        </AdminSection>
        <AdminSection title="Processing Queue"><AdminTable rows={task.media || []} columns={['originalFileName', 'categoryKey', 'status', 'processingStatus', 'classificationStatus', 'embeddingStatus'].map((key) => ({ key, label: humanize(key), render: key.toLowerCase().includes('status') ? (value) => <AdminStatus value={value} /> : undefined }))} /></AdminSection>
        <AdminSection title="Audit History"><AdminTable rows={task.activity || []} columns={['createdAt', 'actorName', 'action', 'detail'].map((key) => ({ key, label: humanize(key) }))} /></AdminSection>
      </AdminResourceState>
    </AdminPage>;
  }
  return <AdminPage title={resourceId && resource.data?.name ? resource.data.name : t(`accountManagerAdmin.pages.${pageKey[type]}`)} description={t(`accountManagerAdmin.descriptions.${pageKey[type]}`)}><AdminActionMessage action={action} />{!resourceId ? <AdminFilters search={search} setSearch={setSearch} onSubmit={() => setQuery(search)} /> : null}<AdminResourceState resource={resource} emptyMessage={type === 'packages' ? t('accountManagerAdmin.states.packageEmpty') : type === 'uploads' ? t('accountManagerAdmin.states.uploadEmpty') : undefined}>{resourceId && resource.data ? <AdminSection title={resource.data.title || resource.data.name || resource.data.requestNumber || humanize(type)}><dl className="admin-detail-list">{Object.entries(resource.data).filter(([, value]) => typeof value !== 'object').map(([key, value]) => <div key={key}><dt>{humanize(key)}</dt><dd>{String(value ?? '—')}</dd></div>)}</dl></AdminSection> : <AdminTable rows={rows} columns={extraAction ? [...columns, { key: '__action', label: '', render: (_value, row) => extraAction(row) }] : columns} onOpen={onOpen} caption={t(`accountManagerAdmin.pages.${pageKey[type]}`)} />}</AdminResourceState></AdminPage>;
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
