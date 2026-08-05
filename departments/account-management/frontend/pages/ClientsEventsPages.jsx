import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router';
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

const emptyEvent = {
  name: '', clientId: '', eventDate: '', endDate: '', location: '', venue: '', description: '',
  deliveryDeadline: '', priority: 'NORMAL', status: 'DRAFT',
};

const emptyClient = {
  name: '', clientCode: '', primaryContact: '', contactEmail: '', contactPhone: '',
};

function ClientForm({ value, onChange, onSubmit, pending, submitLabel }) {
  const { t } = useTranslation();
  return (
    <form className="stack-form" onSubmit={onSubmit}>
      <div className="field-grid field-grid--double">
        <AccountManagerField label={t('accountManager.labels.clientName')}><input required value={value.name} onChange={(event) => onChange({ ...value, name: event.target.value })} /></AccountManagerField>
        <AccountManagerField label={t('accountManager.labels.clientCode')}><input value={value.clientCode || ''} onChange={(event) => onChange({ ...value, clientCode: event.target.value })} /></AccountManagerField>
        <AccountManagerField label={t('accountManager.labels.primaryContact')}><input value={value.primaryContact || ''} onChange={(event) => onChange({ ...value, primaryContact: event.target.value })} /></AccountManagerField>
        <AccountManagerField label={t('accountManager.labels.email')}><input type="email" value={value.contactEmail || ''} onChange={(event) => onChange({ ...value, contactEmail: event.target.value })} /></AccountManagerField>
        <AccountManagerField label={t('accountManager.labels.phone')}><input value={value.contactPhone || ''} onChange={(event) => onChange({ ...value, contactPhone: event.target.value })} /></AccountManagerField>
      </div>
      <button className="primary-button" type="submit" disabled={pending}>{submitLabel}</button>
    </form>
  );
}

function EventForm({ clients, value, onChange, onSubmit, pending, submitLabel }) {
  const { t } = useTranslation();
  return (
    <form className="stack-form" onSubmit={onSubmit}>
      <div className="field-grid field-grid--double">
        <AccountManagerField label={t('accountManager.labels.eventName')}><input required value={value.name} onChange={(event) => onChange({ ...value, name: event.target.value })} /></AccountManagerField>
        <AccountManagerField label={t('accountManager.labels.client')}>
          <select required value={value.clientId} onChange={(event) => onChange({ ...value, clientId: event.target.value })}>
            <option value="">{t('accountManager.actions.select')}</option>
            {clients.map((client) => <option key={client.id} value={client.id}>{client.name || client.clientName}</option>)}
          </select>
        </AccountManagerField>
        <AccountManagerField label={t('accountManager.labels.eventDate')}><input required type="date" value={value.eventDate || ''} onChange={(event) => onChange({ ...value, eventDate: event.target.value })} /></AccountManagerField>
        <AccountManagerField label={t('accountManager.labels.endDate')}><input type="date" value={value.endDate || ''} onChange={(event) => onChange({ ...value, endDate: event.target.value })} /></AccountManagerField>
        <AccountManagerField label={t('accountManager.labels.location')}><input required value={value.location || ''} onChange={(event) => onChange({ ...value, location: event.target.value })} /></AccountManagerField>
        <AccountManagerField label={t('accountManager.labels.venue')}><input value={value.venue || ''} onChange={(event) => onChange({ ...value, venue: event.target.value })} /></AccountManagerField>
        <AccountManagerField label={t('accountManager.labels.deliveryDeadline')}><input required type="date" value={value.deliveryDeadline || ''} onChange={(event) => onChange({ ...value, deliveryDeadline: event.target.value })} /></AccountManagerField>
        <AccountManagerField label={t('accountManager.labels.priority')}>
          <select value={value.priority || 'NORMAL'} onChange={(event) => onChange({ ...value, priority: event.target.value })}>
            {['LOW', 'NORMAL', 'HIGH', 'URGENT'].map((code) => <option key={code} value={code}>{t(`accountManager.priority.${code}`)}</option>)}
          </select>
        </AccountManagerField>
      </div>
      <AccountManagerField label={t('accountManager.labels.description')}><textarea value={value.description || ''} onChange={(event) => onChange({ ...value, description: event.target.value })} /></AccountManagerField>
      <button className="primary-button" type="submit" disabled={pending}>{submitLabel}</button>
    </form>
  );
}

export function AccountManagerClientsEventsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [view, setView] = useState('clients');
  const [showCreate, setShowCreate] = useState(searchParams.get('create') === 'event');
  const [showCreateClient, setShowCreateClient] = useState(searchParams.get('create') === 'client');
  const [form, setForm] = useState(emptyEvent);
  const [clientForm, setClientForm] = useState(emptyClient);
  const action = useAccountManagerAction();
  const clientAction = useAccountManagerAction();
  const resource = useAccountManagerResource(async () => {
    const [clients, events] = await Promise.all([accountManagerApi.listClients(), accountManagerApi.listEvents()]);
    return { clients: asAccountManagerList(clients), events: asAccountManagerList(events) };
  }, 'clients-events');
  const clients = resource.data?.clients || [];
  const allEvents = resource.data?.events || [];
  const events = useMemo(() => allEvents.filter((item) => {
    const status = String(item.status || '').toUpperCase();
    if (view === 'upcoming') return !['COMPLETED', 'CANCELLED', 'ARCHIVED', 'DELIVERED'].includes(status) && new Date(item.eventDate || item.date) >= new Date(new Date().toDateString());
    if (view === 'completed') return ['COMPLETED', 'DELIVERED'].includes(status);
    if (view === 'archived') return ['ARCHIVED', 'CANCELLED'].includes(status);
    return true;
  }), [allEvents, view]);

  async function createEvent(event) {
    event.preventDefault();
    const created = await action.run(() => accountManagerApi.createEvent(form), t('accountManager.messages.eventCreated'));
    if (created?.id) navigate(`/account-manager/events/${encodeURIComponent(created.id)}`);
  }

  async function createClient(event) {
    event.preventDefault();
    const created = await clientAction.run(() => accountManagerApi.createClient(clientForm), t('accountManager.messages.clientCreated'));
    if (created?.id) {
      setClientForm(emptyClient);
      setShowCreateClient(false);
      setView('clients');
      resource.retry();
    }
  }

  const clientColumns = [
    { key: 'name', label: t('accountManager.labels.clientName'), render: (client) => client.name || client.clientName },
    { key: 'code', label: t('accountManager.labels.clientCode'), render: (client) => client.code || client.clientCode || '—' },
    { key: 'primaryContact', label: t('accountManager.labels.primaryContact') },
    { key: 'activeEvents', label: t('accountManager.labels.activeEvents') },
    { key: 'status', label: t('accountManager.labels.status'), render: (client) => <AccountManagerStatus value={client.status} /> },
    { key: 'actions', label: t('accountManager.labels.actions'), render: (client) => <AccountManagerLink to={`/account-manager/clients/${encodeURIComponent(client.id)}`}>{t('accountManager.actions.open')}</AccountManagerLink> },
  ];
  const eventColumns = [
    { key: 'eventCode', label: t('accountManager.labels.eventCode'), render: (item) => item.eventCode || item.code || '—' },
    { key: 'name', label: t('accountManager.labels.eventName'), render: (item) => item.name || item.eventName },
    { key: 'clientName', label: t('accountManager.labels.client') },
    { key: 'eventDate', label: t('accountManager.labels.eventDate'), render: (item) => formatAccountManagerDate(item.eventDate || item.date) },
    { key: 'deliveryDeadline', label: t('accountManager.labels.deliveryDeadline'), render: (item) => formatAccountManagerDate(item.deliveryDeadline) },
    { key: 'status', label: t('accountManager.labels.status'), render: (item) => <AccountManagerStatus value={item.status} /> },
    { key: 'actions', label: t('accountManager.labels.actions'), render: (item) => <AccountManagerLink to={`/account-manager/events/${encodeURIComponent(item.id)}`}>{t('accountManager.actions.open')}</AccountManagerLink> },
  ];

  return (
    <AccountManagerPermissionBoundary permission="account_manager.clients.view_assigned">
      <AccountManagerPage
        title={t('accountManager.pages.clientsEvents')}
        description={t('accountManager.clientsEvents.description')}
        actions={(
          <>
            <button className="secondary-button" type="button" onClick={() => setShowCreateClient((value) => !value)}>{t('accountManager.actions.createClient')}</button>
            <button className="primary-button" type="button" onClick={() => setShowCreate((value) => !value)}>{t('accountManager.actions.createEvent')}</button>
          </>
        )}
      >
        <AccountManagerResourceState loading={resource.loading} error={resource.error} retry={resource.retry}>
          {showCreateClient ? <AccountManagerSection title={t('accountManager.clientsEvents.createClient')}><ClientForm value={clientForm} onChange={setClientForm} onSubmit={createClient} pending={clientAction.pending} submitLabel={t('accountManager.actions.createClient')} /><AccountManagerActionMessage error={clientAction.error} success={clientAction.success} /></AccountManagerSection> : null}
          {showCreate ? <AccountManagerSection title={t('accountManager.clientsEvents.createEvent')}><EventForm clients={clients} value={form} onChange={setForm} onSubmit={createEvent} pending={action.pending} submitLabel={t('accountManager.actions.createEvent')} /><AccountManagerActionMessage error={action.error} success={action.success} /></AccountManagerSection> : null}
          <div className="chip-row" role="group" aria-label={t('accountManager.clientsEvents.views')}>
            {['clients', 'events', 'upcoming', 'completed', 'archived'].map((key) => <button className={`filter-chip ${view === key ? 'active' : ''}`} type="button" key={key} onClick={() => setView(key)}>{t(`accountManager.clientsEvents.${key}`)}</button>)}
          </div>
          <section className="portal-panel">
            {view === 'clients'
              ? <AccountManagerTable columns={clientColumns} rows={clients} emptyTitle={t('accountManager.states.noClients')} emptyMessage={t('accountManager.states.noClientsMessage')} />
              : <AccountManagerTable columns={eventColumns} rows={events} emptyTitle={t('accountManager.states.noEvents')} emptyMessage={t('accountManager.states.noEventsMessage')} />}
          </section>
        </AccountManagerResourceState>
      </AccountManagerPage>
    </AccountManagerPermissionBoundary>
  );
}

export function AccountManagerClientDetailPage({ clientId }) {
  const { t } = useTranslation();
  const resource = useAccountManagerResource(() => accountManagerApi.getClient(clientId), `client:${clientId}`);
  const client = resource.data || {};
  const events = asAccountManagerList(client.events);
  const columns = [
    { key: 'name', label: t('accountManager.labels.eventName'), render: (event) => event.name || event.eventName },
    { key: 'eventDate', label: t('accountManager.labels.eventDate'), render: (event) => formatAccountManagerDate(event.eventDate || event.date) },
    { key: 'status', label: t('accountManager.labels.status'), render: (event) => <AccountManagerStatus value={event.status} /> },
    { key: 'actions', label: t('accountManager.labels.actions'), render: (event) => <AccountManagerLink to={`/account-manager/events/${encodeURIComponent(event.id)}`}>{t('accountManager.actions.open')}</AccountManagerLink> },
  ];
  return (
    <AccountManagerPermissionBoundary permission="account_manager.clients.view_assigned">
      <AccountManagerPage title={client.name || client.clientName || t('accountManager.pages.clientDetail')} actions={<AccountManagerLink to="/account-manager/clients">{t('accountManager.actions.back')}</AccountManagerLink>}>
        <AccountManagerResourceState loading={resource.loading} error={resource.error} retry={resource.retry}>
          <AccountManagerSection title={t('accountManager.clientsEvents.clientDetails')}>
            <dl className="detail-metadata">
              <div><dt>{t('accountManager.labels.clientCode')}</dt><dd>{client.code || client.clientCode || '—'}</dd></div>
              <div><dt>{t('accountManager.labels.primaryContact')}</dt><dd>{client.primaryContact || '—'}</dd></div>
              <div><dt>{t('accountManager.labels.email')}</dt><dd>{client.contactEmail || '—'}</dd></div>
              <div><dt>{t('accountManager.labels.phone')}</dt><dd>{client.contactPhone || '—'}</dd></div>
              <div><dt>{t('accountManager.labels.status')}</dt><dd><AccountManagerStatus value={client.status} /></dd></div>
            </dl>
          </AccountManagerSection>
          <AccountManagerSection title={t('accountManager.clientsEvents.events')}><AccountManagerTable columns={columns} rows={events} emptyTitle={t('accountManager.states.noEvents')} emptyMessage={t('accountManager.states.noEventsMessage')} /></AccountManagerSection>
        </AccountManagerResourceState>
      </AccountManagerPage>
    </AccountManagerPermissionBoundary>
  );
}

function WorkspaceCollection({ title, items, path }) {
  const { t } = useTranslation();
  return (
    <AccountManagerSection title={title}>
      {!items.length ? <p>{t('accountManager.states.emptyMessage')}</p> : items.map((item) => (
        <article className="portal-card" key={item.id}>
          <strong>{item.title || item.name || item.fileName || item.packageName || item.requestNumber}</strong>
          <p>{item.description || item.status || item.category || ''}</p>
          {path ? <AccountManagerLink to={path(item)}>{t('accountManager.actions.open')}</AccountManagerLink> : null}
        </article>
      ))}
    </AccountManagerSection>
  );
}

export function AccountManagerEventWorkspacePage({ eventId }) {
  const { t } = useTranslation();
  const [tab, setTab] = useState('overview');
  const resource = useAccountManagerResource(() => accountManagerApi.getEventWorkspace(eventId), `event-workspace:${eventId}`);
  const action = useAccountManagerAction();
  const workspace = resource.data || {};
  const eventRecord = workspace.event || workspace;
  const [form, setForm] = useState(emptyEvent);
  useEffect(() => {
    if (!eventRecord?.id) return;
    setForm({ ...emptyEvent, ...eventRecord, name: eventRecord.name || eventRecord.eventName || '' });
  }, [eventRecord.id]);
  const query = `eventId=${encodeURIComponent(eventId)}${eventRecord.clientId ? `&clientId=${encodeURIComponent(eventRecord.clientId)}` : ''}`;
  const tabs = ['overview', 'brief', 'media', 'studioRequests', 'packages', 'photographerTasks', 'feedback', 'proposals', 'activity'];

  async function saveEvent(submitEvent) {
    submitEvent.preventDefault();
    const updated = await action.run(() => accountManagerApi.updateEvent(eventId, form), t('accountManager.messages.eventUpdated'));
    if (updated) resource.retry();
  }

  const collections = {
    media: [asAccountManagerList(workspace.media), t('accountManager.eventWorkspace.media'), (item) => `/account-manager/media/${encodeURIComponent(item.id)}`],
    studioRequests: [asAccountManagerList(workspace.studioRequests), t('accountManager.eventWorkspace.studioRequests'), (item) => `/account-manager/studio-requests/${encodeURIComponent(item.id)}`],
    packages: [asAccountManagerList(workspace.packages), t('accountManager.eventWorkspace.packages'), (item) => `/account-manager/packages/${encodeURIComponent(item.id)}`],
    photographerTasks: [asAccountManagerList(workspace.photographerTasks), t('accountManager.eventWorkspace.photographerTasks'), (item) => `/account-manager/photographer-tasks/${encodeURIComponent(item.id)}`],
    feedback: [asAccountManagerList(workspace.feedback), t('accountManager.eventWorkspace.feedback'), (item) => `/account-manager/feedback/${encodeURIComponent(item.id)}`],
    proposals: [asAccountManagerList(workspace.proposals), t('accountManager.eventWorkspace.proposals'), (item) => `/account-manager/proposals/${encodeURIComponent(item.id)}`],
    activity: [asAccountManagerList(workspace.activity), t('accountManager.eventWorkspace.activity'), null],
  };
  const summary = workspace.summary || {};

  return (
    <AccountManagerPermissionBoundary permission="account_manager.events.view_assigned">
      <AccountManagerPage title={eventRecord.name || eventRecord.eventName || t('accountManager.pages.eventWorkspace')} actions={<AccountManagerLink to="/account-manager/clients">{t('accountManager.actions.back')}</AccountManagerLink>}>
        <AccountManagerResourceState loading={resource.loading} error={resource.error} retry={resource.retry}>
          <AccountManagerSummary items={[
            { label: t('accountManager.eventWorkspace.mediaCount'), value: summary.mediaCount ?? asAccountManagerList(workspace.media).length },
            { label: t('accountManager.eventWorkspace.openRequests'), value: summary.openRequests ?? asAccountManagerList(workspace.studioRequests).length },
            { label: t('accountManager.eventWorkspace.packageStatus'), value: summary.packageStatus || eventRecord.packageStatus || '—' },
            { label: t('accountManager.eventWorkspace.uploadStatus'), value: summary.photographerUploadStatus || '—' },
          ]} />
          <div className="studio-actions">
            <AccountManagerLink className="secondary-button" to={`/account-manager/photographer-uploads?${query}`}>{t('accountManager.actions.uploadPhotographerImages')}</AccountManagerLink>
            <AccountManagerLink className="secondary-button" to={`/account-manager/studio-requests/new?${query}`}>{t('accountManager.actions.createStudioRequest')}</AccountManagerLink>
            <AccountManagerLink className="secondary-button" to={`/account-manager/photographer-tasks?${query}`}>{t('accountManager.actions.createPhotographerTask')}</AccountManagerLink>
            <AccountManagerLink className="secondary-button" to={`/account-manager/proposals?${query}`}>{t('accountManager.actions.createProposal')}</AccountManagerLink>
          </div>
          <div className="chip-row" role="tablist">
            {tabs.map((key) => <button className={`filter-chip ${tab === key ? 'active' : ''}`} role="tab" aria-selected={tab === key} type="button" key={key} onClick={() => setTab(key)}>{t(`accountManager.eventWorkspace.${key}`)}</button>)}
          </div>
          {tab === 'overview' ? (
            <AccountManagerSection title={t('accountManager.eventWorkspace.overview')}>
              <dl className="detail-metadata">
                <div><dt>{t('accountManager.labels.client')}</dt><dd>{eventRecord.clientName || '—'}</dd></div>
                <div><dt>{t('accountManager.labels.eventDate')}</dt><dd>{formatAccountManagerDate(eventRecord.eventDate || eventRecord.date)}</dd></div>
                <div><dt>{t('accountManager.labels.location')}</dt><dd>{eventRecord.location || '—'}</dd></div>
                <div><dt>{t('accountManager.labels.venue')}</dt><dd>{eventRecord.venue || '—'}</dd></div>
                <div><dt>{t('accountManager.labels.deliveryDeadline')}</dt><dd>{formatAccountManagerDate(eventRecord.deliveryDeadline)}</dd></div>
                <div><dt>{t('accountManager.labels.status')}</dt><dd><AccountManagerStatus value={eventRecord.status} /></dd></div>
              </dl>
            </AccountManagerSection>
          ) : null}
          {tab === 'brief' ? <AccountManagerSection title={t('accountManager.eventWorkspace.brief')}><EventForm clients={[{ id: eventRecord.clientId, name: eventRecord.clientName }]} value={form} onChange={setForm} onSubmit={saveEvent} pending={action.pending} submitLabel={t('accountManager.actions.save')} /><AccountManagerActionMessage error={action.error} success={action.success} /></AccountManagerSection> : null}
          {collections[tab] ? <WorkspaceCollection title={collections[tab][1]} items={collections[tab][0]} path={collections[tab][2]} /> : null}
        </AccountManagerResourceState>
      </AccountManagerPage>
    </AccountManagerPermissionBoundary>
  );
}
