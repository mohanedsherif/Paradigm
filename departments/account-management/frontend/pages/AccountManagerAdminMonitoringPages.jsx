import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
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

export function AccountManagerAdminMonitoringPage({ type, resourceId }) {
  const { t } = useTranslation(); const navigate = useNavigate(); const definition = definitions[type];
  const [search, setSearch] = useState(''); const [query, setQuery] = useState('');
  const [reassignTo, setReassignTo] = useState('');
  const resource = useAdminResource(() => resourceId && detailLoaders[type] ? detailLoaders[type](resourceId) : definition.loader({ search: query, pageSize: 100 }), `${type}:${resourceId || query}`);
  const action = useAdminAction();
  const columns = definition.columns.map((key) => ({ key, label: humanize(key), render: ['status', 'priority', 'approvalState', 'oneDriveStatus'].includes(key) ? (value) => <AdminStatus value={value} /> : undefined }));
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
