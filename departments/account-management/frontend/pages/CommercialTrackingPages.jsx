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
  accountManagerResourcePath,
  formatAccountManagerDate,
  useAccountManagerAction,
  useAccountManagerResource,
} from '../components/AccountManagerUi.jsx';

export function AccountManagerProposalsPage({ proposalId }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const action = useAccountManagerAction();
  const initialMediaId = (params.get('mediaId') || '').replace(/^published:/, '');
  const [showCreate, setShowCreate] = useState(Boolean(params.get('eventId') || initialMediaId));
  const [form, setForm] = useState({
    clientId: params.get('clientId') || '',
    eventId: params.get('eventId') || '',
    name: '',
    description: '',
    deadline: '',
    mediaVersionIds: initialMediaId ? [initialMediaId] : [],
  });
  const [mediaId, setMediaId] = useState(initialMediaId);
  const resource = useAccountManagerResource(() => proposalId ? accountManagerApi.getProposal(proposalId) : accountManagerApi.listProposals(), proposalId ? `proposal:${proposalId}` : 'proposals');
  const proposal = resource.data || {};
  const items = proposalId ? asAccountManagerList(proposal.media || proposal.items) : asAccountManagerList(resource.data);
  async function createProposal(event) { event.preventDefault(); const created = await action.run(() => accountManagerApi.createProposal(form), t('accountManager.messages.proposalCreated')); if (created?.id) navigate(`/account-manager/proposals/${encodeURIComponent(created.id)}`); }
  async function addMedia(event) { event.preventDefault(); const created = await action.run(() => accountManagerApi.addProposalMedia(proposalId, { mediaVersionId: mediaId }), t('accountManager.messages.mediaAdded')); if (created) { setMediaId(''); resource.retry(); } }
  const columns = [
    { key: 'proposalNumber', label: t('accountManager.labels.proposalNumber'), render: (item) => item.proposalNumber || item.id },
    { key: 'name', label: t('accountManager.labels.proposalName') },
    { key: 'clientName', label: t('accountManager.labels.client') },
    { key: 'eventName', label: t('accountManager.labels.event') },
    { key: 'status', label: t('accountManager.labels.status'), render: (item) => <AccountManagerStatus value={item.status} /> },
    { key: 'deadline', label: t('accountManager.labels.deadline'), render: (item) => formatAccountManagerDate(item.deadline) },
    { key: 'actions', label: t('accountManager.labels.actions'), render: (item) => <AccountManagerLink to={`/account-manager/proposals/${encodeURIComponent(item.id)}${initialMediaId ? `?mediaId=${encodeURIComponent(initialMediaId)}` : ''}`}>{t('accountManager.actions.open')}</AccountManagerLink> },
  ];
  if (proposalId) return <AccountManagerPermissionBoundary permission="account_manager.proposals.manage"><AccountManagerPage title={proposal.name || t('accountManager.pages.proposalDetail')} actions={<AccountManagerLink to="/account-manager/proposals">{t('accountManager.actions.back')}</AccountManagerLink>}><AccountManagerResourceState loading={resource.loading} error={resource.error} retry={resource.retry}><AccountManagerSection title={t('accountManager.proposals.details')}><dl className="detail-metadata"><div><dt>{t('accountManager.labels.proposalNumber')}</dt><dd>{proposal.proposalNumber || proposal.id}</dd></div><div><dt>{t('accountManager.labels.client')}</dt><dd>{proposal.clientName || '—'}</dd></div><div><dt>{t('accountManager.labels.event')}</dt><dd>{proposal.eventName || '—'}</dd></div><div><dt>{t('accountManager.labels.status')}</dt><dd><AccountManagerStatus value={proposal.status} /></dd></div></dl><p dir="auto">{proposal.description}</p></AccountManagerSection><AccountManagerSection title={t('accountManager.proposals.authorizedMedia')} description={t('accountManager.proposals.authorizedMediaNotice')}><div className="asset-grid">{items.map((item) => <article className="asset-card portal-panel" key={item.id}><strong>{item.fileName || item.name}</strong><p dir="auto">{item.caption}</p><AccountManagerStatus value={item.approvalState || item.status} /></article>)}</div><form className="stack-form" onSubmit={addMedia}><AccountManagerField label={t('accountManager.labels.authorizedMediaId')}><input required value={mediaId} onChange={(event) => setMediaId(event.target.value)} /></AccountManagerField><button className="secondary-button" type="submit" disabled={action.pending}>{t('accountManager.actions.addMedia')}</button></form><AccountManagerActionMessage error={action.error} success={action.success} /></AccountManagerSection></AccountManagerResourceState></AccountManagerPage></AccountManagerPermissionBoundary>;
  return <AccountManagerPermissionBoundary permission="account_manager.proposals.manage"><AccountManagerPage title={t('accountManager.pages.proposals')} description={t('accountManager.proposals.description')} actions={<button className="primary-button" type="button" onClick={() => setShowCreate((value) => !value)}>{t('accountManager.actions.createProposal')}</button>}>{showCreate ? <AccountManagerSection title={t('accountManager.proposals.create')}><form className="stack-form" onSubmit={createProposal}><div className="field-grid field-grid--triple"><AccountManagerField label={t('accountManager.labels.clientId')}><input required value={form.clientId} onChange={(event) => setForm({ ...form, clientId: event.target.value })} /></AccountManagerField><AccountManagerField label={t('accountManager.labels.eventId')}><input required value={form.eventId} onChange={(event) => setForm({ ...form, eventId: event.target.value })} /></AccountManagerField><AccountManagerField label={t('accountManager.labels.deadline')}><input type="date" value={form.deadline} onChange={(event) => setForm({ ...form, deadline: event.target.value })} /></AccountManagerField></div><AccountManagerField label={t('accountManager.labels.proposalName')}><input required value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></AccountManagerField><AccountManagerField label={t('accountManager.labels.description')}><textarea dir="auto" value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></AccountManagerField><button className="primary-button" type="submit" disabled={action.pending}>{t('accountManager.actions.create')}</button><AccountManagerActionMessage error={action.error} success={action.success} /></form></AccountManagerSection> : null}<AccountManagerResourceState loading={resource.loading} error={resource.error} retry={resource.retry} empty={!items.length} emptyTitle={t('accountManager.states.noProposals')} emptyMessage={t('accountManager.states.noProposalsMessage')}><section className="portal-panel"><AccountManagerTable columns={columns} rows={items} /></section></AccountManagerResourceState></AccountManagerPage></AccountManagerPermissionBoundary>;
}

export function AccountManagerRequestsPage() {
  const { t } = useTranslation();
  const resource = useAccountManagerResource(() => accountManagerApi.listRequests(), 'requests');
  const items = asAccountManagerList(resource.data);
  const columns = [
    { key: 'requestNumber', label: t('accountManager.labels.requestNumber'), render: (item) => item.requestNumber || item.id },
    { key: 'title', label: t('accountManager.labels.title') },
    { key: 'requestType', label: t('accountManager.labels.type') },
    { key: 'eventName', label: t('accountManager.labels.event') },
    { key: 'status', label: t('accountManager.labels.status'), render: (item) => <AccountManagerStatus value={item.status} /> },
    { key: 'lastActivityAt', label: t('accountManager.labels.lastActivity'), render: (item) => formatAccountManagerDate(item.lastActivityAt || item.updatedAt) },
    { key: 'actions', label: t('accountManager.labels.actions'), render: (item) => <AccountManagerLink to={accountManagerResourcePath(item)}>{t('accountManager.actions.open')}</AccountManagerLink> },
  ];
  return <AccountManagerPermissionBoundary permission="account_manager.studio_requests.view_own"><AccountManagerPage title={t('accountManager.pages.requests')} description={t('accountManager.requests.description')}><AccountManagerResourceState loading={resource.loading} error={resource.error} retry={resource.retry} empty={!items.length} emptyTitle={t('accountManager.states.noRequests')} emptyMessage={t('accountManager.states.noRequestsMessage')}><section className="portal-panel"><AccountManagerTable columns={columns} rows={items} /></section></AccountManagerResourceState></AccountManagerPage></AccountManagerPermissionBoundary>;
}

export function AccountManagerNotificationsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const action = useAccountManagerAction();
  const resource = useAccountManagerResource(() => accountManagerApi.listNotifications({ pageSize: 100 }), 'notifications');
  const items = asAccountManagerList(resource.data);
  async function openNotification(item) {
    const opened = await action.run(() => accountManagerApi.openNotification(item.id));
    if (opened?.destination) navigate(opened.destination);
  }
  return <AccountManagerPage title={t('accountManager.pages.notifications')} description={t('accountManager.notifications.description')}><AccountManagerResourceState loading={resource.loading} error={resource.error} retry={resource.retry} empty={!items.length} emptyTitle={t('accountManager.states.noNotifications')} emptyMessage={t('accountManager.states.noNotificationsMessage')}><AccountManagerSection title={t('accountManager.notifications.recent')}>{items.map((item) => <article className={`notification-item ${item.readAt ? '' : 'notification-item--unread'}`} key={item.id}><div><strong>{t(item.translationKey || `notifications.${item.type}`, { ...(item.translationParamsJson || {}), defaultValue: item.title || item.type })}</strong><small>{formatAccountManagerDate(item.createdAt)}</small><button className="text-button" type="button" disabled={action.pending} onClick={() => openNotification(item)}>{t('accountManager.actions.open')}</button></div></article>)}<AccountManagerActionMessage error={action.error} /></AccountManagerSection></AccountManagerResourceState></AccountManagerPage>;
}

export function AccountManagerTeamPage({ userId }) {
  const { t } = useTranslation();
  const action = useAccountManagerAction();
  const [availability, setAvailability] = useState('AVAILABLE');
  const resource = useAccountManagerResource(() => userId ? accountManagerApi.getTeamMember(userId) : accountManagerApi.listTeam(), userId ? `team:${userId}` : 'team');
  const member = resource.data || {};
  const items = userId ? [] : asAccountManagerList(resource.data);
  async function saveAvailability() { const updated = await action.run(() => accountManagerApi.updateTeamMemberAvailability(userId, { availability }), t('accountManager.messages.availabilityUpdated')); if (updated) resource.setData(updated); }
  const columns = [
    { key: 'name', label: t('accountManager.labels.teamMember') },
    { key: 'assignedClients', label: t('accountManager.labels.assignedClients') },
    { key: 'activeEvents', label: t('accountManager.labels.activeEvents') },
    { key: 'activeTasks', label: t('accountManager.labels.activeTasks') },
    { key: 'overdueTasks', label: t('accountManager.labels.overdueTasks') },
    { key: 'availability', label: t('accountManager.labels.availability'), render: (item) => <AccountManagerStatus value={item.availability} /> },
    { key: 'actions', label: t('accountManager.labels.actions'), render: (item) => <AccountManagerLink to={`/account-manager/team/${encodeURIComponent(item.id)}`}>{t('accountManager.actions.open')}</AccountManagerLink> },
  ];
  if (userId) return <AccountManagerPermissionBoundary permission="account_manager.team.view"><AccountManagerPage title={member.name || t('accountManager.pages.teamMember')} actions={<AccountManagerLink to="/account-manager/team">{t('accountManager.actions.back')}</AccountManagerLink>}><AccountManagerResourceState loading={resource.loading} error={resource.error} retry={resource.retry}><AccountManagerSummary items={[{ label: t('accountManager.labels.assignedClients'), value: member.assignedClients || 0 }, { label: t('accountManager.labels.activeEvents'), value: member.activeEvents || 0 }, { label: t('accountManager.labels.activeTasks'), value: member.activeTasks || 0 }, { label: t('accountManager.labels.overdueTasks'), value: member.overdueTasks || 0 }]} /><AccountManagerSection title={t('accountManager.team.availability')}><AccountManagerField label={t('accountManager.labels.availability')}><select value={availability} onChange={(event) => setAvailability(event.target.value)}>{['AVAILABLE', 'BUSY', 'AWAY', 'ON_LEAVE'].map((code) => <option key={code} value={code}>{t(`accountManager.status.${code}`)}</option>)}</select></AccountManagerField><button className="secondary-button" type="button" onClick={saveAvailability} disabled={action.pending}>{t('accountManager.actions.save')}</button><AccountManagerActionMessage error={action.error} success={action.success} /></AccountManagerSection></AccountManagerResourceState></AccountManagerPage></AccountManagerPermissionBoundary>;
  return <AccountManagerPermissionBoundary permission="account_manager.team.view"><AccountManagerPage title={t('accountManager.pages.team')} description={t('accountManager.team.description')}><AccountManagerResourceState loading={resource.loading} error={resource.error} retry={resource.retry} empty={!items.length} emptyTitle={t('accountManager.states.noTeam')} emptyMessage={t('accountManager.states.noTeamMessage')}><section className="portal-panel"><AccountManagerTable columns={columns} rows={items} /></section></AccountManagerResourceState></AccountManagerPage></AccountManagerPermissionBoundary>;
}
