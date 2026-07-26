import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { accountManagerAdminApi, adminItems } from '../services/accountManagerAdminApi.js';
import { AdminActionMessage, AdminPage, AdminResourceState, AdminSection, AdminStatus, AdminTable, useAdminAction, useAdminResource } from '../components/AccountManagerAdminUi.jsx';

const closedStatuses = new Set(['completed', 'cancelled', 'archived']);

function getInitials(name) {
  return String(name || 'AM')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('') || 'AM';
}

function formatDate(value, fallback = 'No date') {
  if (!value) return fallback;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return fallback;
  return date.toLocaleDateString();
}

function eventDateValue(event) {
  return event.eventDate || event.date || event.startDate || null;
}

function isUpcoming(event) {
  const value = eventDateValue(event);
  if (!value) return false;
  const date = new Date(`${String(value).slice(0, 10)}T23:59:59`);
  return Number.isFinite(date.getTime()) && date.getTime() >= Date.now();
}

function isPastDeadline(value) {
  if (!value) return false;
  const date = new Date(`${String(value).slice(0, 10)}T23:59:59`);
  return Number.isFinite(date.getTime()) && date.getTime() < Date.now();
}

function normalize(value) {
  return String(value || '').trim().toLowerCase();
}

function eventTitle(event) {
  return event.name || event.eventName || event.title || event.eventCode || 'Untitled event';
}

function enrichEvents(events, clients, team) {
  const clientsById = new Map(clients.map((client) => [String(client.id), client]));
  const teamById = new Map(team.map((member) => [String(member.id), member]));
  return events.map((event) => {
    const client = clientsById.get(String(event.clientId || ''));
    const owner = teamById.get(String(event.accountManagerUserId || event.primaryAccountManagerId || ''));
    return {
      ...event,
      clientName: event.clientName || client?.name || event.clientId || 'No client',
      accountManagerName: event.accountManagerName || owner?.name || 'Unassigned',
      accountManagerInitials: owner?.initials || getInitials(owner?.name || event.accountManagerName),
      ownerState: owner?.state || owner?.availability || 'available',
      deliveryRisk: !closedStatuses.has(normalize(event.status)) && isPastDeadline(event.deliveryDeadline) ? 'overdue' : normalize(event.priority || 'normal')
    };
  });
}

function eventMatchesFilters(event, filters) {
  const search = normalize(filters.search);
  if (search && ![
    eventTitle(event),
    event.eventCode,
    event.clientName,
    event.accountManagerName,
    event.location,
    event.venue,
    event.description
  ].some((value) => normalize(value).includes(search))) return false;
  if (filters.status === 'upcoming') return isUpcoming(event);
  if (filters.status === 'overdue') return !closedStatuses.has(normalize(event.status)) && isPastDeadline(event.deliveryDeadline);
  if (filters.status && filters.status !== 'all' && normalize(event.status) !== filters.status) return false;
  if (filters.owner === '__unassigned__' && (event.accountManagerUserId || event.primaryAccountManagerId)) return false;
  if (filters.owner && String(event.accountManagerUserId || event.primaryAccountManagerId || '') !== String(filters.owner)) return false;
  if (filters.priority && normalize(event.priority) !== filters.priority) return false;
  return true;
}

function EventAssignmentPanel({ selectedEvent, team, onAssigned }) {
  const { t } = useTranslation();
  const action = useAdminAction();
  const [accountManagerId, setAccountManagerId] = useState('');
  const [reason, setReason] = useState('');
  const currentOwnerId = selectedEvent?.accountManagerUserId || selectedEvent?.primaryAccountManagerId || '';

  useEffect(() => {
    setAccountManagerId(currentOwnerId || '');
    setReason('');
  }, [currentOwnerId, selectedEvent?.id]);

  async function submit(event) {
    event.preventDefault();
    if (!selectedEvent?.id || !accountManagerId) return;
    const reassign = Boolean(currentOwnerId && String(currentOwnerId) !== String(accountManagerId));
    const result = await action.run(
      () => accountManagerAdminApi.assignEvent(selectedEvent.id, { accountManagerId, reason }, reassign),
      reassign ? 'Event reassigned.' : 'Event assigned.'
    );
    if (result) onAssigned?.();
  }

  return (
    <form className="portal-panel account-manager-admin-event-assignment" onSubmit={submit}>
      <div className="studio-drawer__header">
        <div>
          <p className="eyebrow">Ownership</p>
          <h3>Assign Account Manager</h3>
        </div>
      </div>
      <AdminActionMessage action={action} />
      <label className="field">
        <span>{t('accountManagerAdmin.labels.assignee')}</span>
        <select required value={accountManagerId} onChange={(event) => setAccountManagerId(event.target.value)}>
          <option value="">Select owner</option>
          {team.map((member) => <option key={member.id} value={member.id}>{member.name} / {t(`accountManagerAdmin.workload.${member.state}`, { defaultValue: member.state || 'available' })}</option>)}
        </select>
      </label>
      <label className="field">
        <span>{t('accountManagerAdmin.labels.reason')}</span>
        <input value={reason} required={Boolean(currentOwnerId && String(currentOwnerId) !== String(accountManagerId))} onChange={(event) => setReason(event.target.value)} placeholder="Reason for reassignment" />
      </label>
      <button className="primary-button" disabled={action.pending || !selectedEvent} type="submit">
        {currentOwnerId ? t('accountManagerAdmin.actions.reassign') : t('accountManagerAdmin.actions.assign')}
      </button>
    </form>
  );
}

function AccountManagerAdminEventsStudioView({ events, clients, team, onOpenEvent, onAssigned }) {
  const { t } = useTranslation();
  const [filters, setFilters] = useState({ search: '', status: 'all', owner: '', priority: '' });
  const [selectedEventId, setSelectedEventId] = useState(null);
  const rows = useMemo(() => enrichEvents(events, clients, team).filter((event) => eventMatchesFilters(event, filters)), [events, clients, team, filters]);
  const selectedEvent = rows.find((event) => String(event.id) === String(selectedEventId)) || rows[0] || null;
  const upcoming = events.filter(isUpcoming);
  const unassigned = events.filter((event) => !(event.accountManagerUserId || event.primaryAccountManagerId));
  const overdue = events.filter((event) => !closedStatuses.has(normalize(event.status)) && isPastDeadline(event.deliveryDeadline));
  const active = events.filter((event) => !closedStatuses.has(normalize(event.status)));
  const ownerRows = team.map((member) => ({
    ...member,
    activeCount: events.filter((event) => !closedStatuses.has(normalize(event.status)) && String(event.accountManagerUserId || event.primaryAccountManagerId || '') === String(member.id)).length
  })).sort((left, right) => right.activeCount - left.activeCount).slice(0, 5);

  useEffect(() => {
    if (!selectedEventId && rows[0]?.id) setSelectedEventId(rows[0].id);
    if (selectedEventId && rows.length && !rows.some((event) => String(event.id) === String(selectedEventId))) setSelectedEventId(rows[0].id);
  }, [rows, selectedEventId]);

  function setStatus(status) {
    setFilters((current) => ({ ...current, status }));
  }

  const summaryCards = [
    ['Visible Events', rows.length, 'Filtered account work'],
    ['Active', active.length, 'Open delivery records'],
    ['Upcoming', upcoming.length, 'Future event dates'],
    ['Needs Owner', unassigned.length, 'No account manager']
  ];

  return (
    <div className="studio-workspace studio-workspace--plane account-manager-admin-event-studio">
      <section className="studio-command-hero account-manager-admin-event-hero">
        <div>
          <p className="eyebrow">Account Manager Admin</p>
          <h3>Event command center</h3>
          <p className="studio-muted">Manage every department event with Studio-style visibility across owners, clients, deadlines, and delivery risk.</p>
        </div>
        <div className="studio-command-hero__stats">
          {summaryCards.map(([label, value, helper]) => (
            <article key={label} className="studio-command-stat">
              <span>{label}</span>
              <strong>{value}</strong>
              <small>{helper}</small>
            </article>
          ))}
        </div>
      </section>

      <form className="portal-panel admin-event-studio-filters" onSubmit={(event) => event.preventDefault()}>
        <label className="field"><span>{t('accountManagerAdmin.labels.search')}</span><input value={filters.search} onChange={(event) => setFilters({ ...filters, search: event.target.value })} type="search" placeholder="Search event, client, owner, location" /></label>
        <label className="field"><span>{t('accountManagerAdmin.labels.assignee')}</span><select value={filters.owner} onChange={(event) => setFilters({ ...filters, owner: event.target.value })}><option value="">All owners</option><option value="__unassigned__">Needs owner</option>{team.map((member) => <option value={member.id} key={member.id}>{member.name}</option>)}</select></label>
        <label className="field"><span>{t('accountManagerAdmin.labels.priority')}</span><select value={filters.priority} onChange={(event) => setFilters({ ...filters, priority: event.target.value })}><option value="">All priorities</option>{['low', 'normal', 'medium', 'high', 'urgent'].map((priority) => <option value={priority} key={priority}>{priority}</option>)}</select></label>
        <button className="secondary-button" type="button" onClick={() => setFilters({ search: '', status: 'all', owner: '', priority: '' })}>Reset</button>
      </form>

      <div className="studio-plane-layout">
        <aside className="studio-plane-sidebar portal-panel">
          <div className="studio-drawer__header"><div><p className="eyebrow">Control room</p><h3>Event views</h3></div></div>
          <div className="studio-focus-grid">
            <button type="button" className="studio-focus-card" onClick={() => setStatus('upcoming')}><span>Upcoming</span><strong>{upcoming.length}</strong></button>
            <button type="button" className="studio-focus-card" onClick={() => setStatus('overdue')}><span>Deadline Risk</span><strong>{overdue.length}</strong></button>
            <button type="button" className="studio-focus-card" onClick={() => setFilters((current) => ({ ...current, owner: '__unassigned__' }))}><span>Needs Owner</span><strong>{unassigned.length}</strong></button>
            <button type="button" className="studio-focus-card" disabled><span>Clients</span><strong>{new Set(events.map((event) => event.clientId).filter(Boolean)).size}</strong></button>
          </div>
          <div className="studio-plane-sidebar__groups">
            <div className="studio-plane-group">
              <strong>Status</strong>
              {['all', 'upcoming', 'draft', 'confirmed', 'in_progress', 'completed', 'archived'].map((status) => (
                <button key={status} type="button" className={`studio-plane-group__item ${filters.status === status ? 'studio-plane-group__item--active' : ''}`} onClick={() => setStatus(status)}>
                  {status.replaceAll('_', ' ')}
                </button>
              ))}
            </div>
            <div className="studio-plane-group">
              <strong>Owners</strong>
              <div className="studio-capacity-list">
                {ownerRows.map((member) => (
                  <button key={member.id} type="button" className={`studio-capacity-item ${String(filters.owner) === String(member.id) ? 'studio-capacity-item--active' : ''}`} onClick={() => setFilters((current) => ({ ...current, owner: String(current.owner) === String(member.id) ? '' : member.id }))}>
                    <span className="avatar studio-capacity-item__avatar">{member.initials || getInitials(member.name)}</span>
                    <span><strong>{member.name}</strong><small>{member.activeCount} active events</small></span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </aside>

        <section className="studio-plane-main portal-panel">
          <div className="studio-drawer__header">
            <div><p className="eyebrow">Event queue</p><h3>{filters.status === 'all' ? 'All department events' : filters.status.replaceAll('_', ' ')}</h3></div>
            <div className="studio-queue-health"><span>{rows.length} visible</span><span>{overdue.length} risk</span><span>{unassigned.length} unassigned</span></div>
          </div>
          <div className="studio-plane-list account-manager-admin-event-list">
            <div className="studio-plane-list__header"><span>#</span><span>Event</span><span>Status</span><span>Priority</span><span>Owner</span><span /></div>
            {rows.length ? rows.map((event) => (
              <article key={event.id} className={`studio-plane-row ${String(event.id) === String(selectedEvent?.id) ? 'studio-plane-row--active' : ''}`} role="button" tabIndex={0} onClick={() => setSelectedEventId(event.id)} onKeyDown={(keyboardEvent) => { if (keyboardEvent.key === 'Enter' || keyboardEvent.key === ' ') { keyboardEvent.preventDefault(); setSelectedEventId(event.id); } }}>
                <span className="studio-plane-row__id">{event.eventCode || event.id}</span>
                <div className="studio-plane-row__title">
                  <strong>{eventTitle(event)}</strong>
                  <small>{event.clientName} / {event.location || event.venue || 'No location'} / {formatDate(eventDateValue(event))}</small>
                  <div className="studio-plane-row__signals">
                    <span className="studio-plane-row__meta-tag">Delivery {formatDate(event.deliveryDeadline, 'No deadline')}</span>
                    <span className="studio-plane-row__meta-tag">{event.oneDriveFolderProvisionStatus || 'storage pending'}</span>
                    {event.deliveryRisk === 'overdue' ? <span className="status-pill status-pill--urgent">Deadline risk</span> : null}
                  </div>
                </div>
                <AdminStatus value={event.status} />
                <AdminStatus value={event.priority || 'normal'} />
                <span>{event.accountManagerName}</span>
                <div className="studio-row-actions">
                  <button type="button" onClick={(clickEvent) => { clickEvent.stopPropagation(); onOpenEvent(event); }}>{t('accountManagerAdmin.actions.view')}</button>
                </div>
              </article>
            )) : <p className="studio-muted">{t('accountManagerAdmin.states.empty')}</p>}
          </div>
        </section>

        <aside className="studio-plane-detail">
          {selectedEvent ? (
            <>
              <section className="portal-panel studio-plane-properties">
                <div className="studio-drawer__header">
                  <div>
                    <p className="eyebrow">Event properties</p>
                    <h3>{eventTitle(selectedEvent)}</h3>
                  </div>
                </div>
                <div className="account-manager-admin-event-owner">
                  <span className="avatar studio-capacity-item__avatar">{selectedEvent.accountManagerInitials}</span>
                  <div><strong>{selectedEvent.accountManagerName}</strong><small>{selectedEvent.ownerState}</small></div>
                </div>
                <div className="studio-plane-properties__grid">
                  <div><span>Client</span><strong>{selectedEvent.clientName}</strong></div>
                  <div><span>Status</span><strong>{selectedEvent.status || 'draft'}</strong></div>
                  <div><span>Event Date</span><strong>{formatDate(eventDateValue(selectedEvent))}</strong></div>
                  <div><span>Delivery</span><strong>{formatDate(selectedEvent.deliveryDeadline, 'No deadline')}</strong></div>
                  <div><span>Location</span><strong>{selectedEvent.location || selectedEvent.venue || 'No location'}</strong></div>
                  <div><span>Storage</span><strong>{selectedEvent.oneDriveFolderProvisionStatus || 'pending'}</strong></div>
                </div>
                <div className="studio-plane-properties__copy">
                  <p>{selectedEvent.description || 'No event description added yet.'}</p>
                </div>
                <div className="studio-actions"><button className="primary-button" type="button" onClick={() => onOpenEvent(selectedEvent)}>{t('accountManagerAdmin.actions.view')}</button></div>
              </section>
              <EventAssignmentPanel selectedEvent={selectedEvent} team={team} onAssigned={onAssigned} />
            </>
          ) : <section className="portal-panel"><p className="eyebrow">Event detail</p><h3>Select an event</h3><p className="studio-muted">Choose a row to inspect owner, dates, storage, and delivery status.</p></section>}
        </aside>
      </div>
    </div>
  );
}

export function AccountManagerAdminEventDetailPage({ eventId }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const resource = useAdminResource(() => accountManagerAdminApi.event(eventId), eventId);
  const data = resource.data || {};
  const event = data.event || data;

  return (
    <AdminPage title={event?.name || event?.eventName || t('accountManagerAdmin.pages.events')} description={event?.eventCode} actions={<button className="secondary-button" type="button" onClick={() => navigate('/account-manager-admin/events')}>All events</button>}>
      <AdminResourceState resource={resource}>
        {event?.id ? (
          <div className="studio-workspace account-manager-admin-event-detail">
            <AdminSection title="Event workspace">
              <dl className="admin-detail-list">
                {Object.entries(event).filter(([, value]) => typeof value !== 'object').map(([key, value]) => <div key={key}><dt>{key.replaceAll(/([A-Z])/g, ' $1')}</dt><dd>{String(value ?? '-')}</dd></div>)}
              </dl>
            </AdminSection>
            <section className="portal-card-grid account-manager-admin-summary">
              {[
                ['Media', data.media?.length || 0],
                ['Studio Requests', data.studioRequests?.length || 0],
                ['Packages', data.packages?.length || 0],
                ['Photographer Tasks', data.photographerTasks?.length || 0],
                ['Feedback', data.feedback?.length || 0],
                ['Proposals', data.proposals?.length || 0]
              ].map(([label, value]) => <article className="portal-card" key={label}><span>{label}</span><strong>{value}</strong></article>)}
            </section>
            <AdminSection title="Studio requests"><AdminTable rows={data.studioRequests || []} columns={[{ key: 'requestNumber', label: '#' }, { key: 'title', label: 'Title' }, { key: 'priority', label: 'Priority', render: (value) => <AdminStatus value={value} /> }, { key: 'status', label: 'Status', render: (value) => <AdminStatus value={value} /> }, { key: 'deadline', label: 'Deadline' }]} /></AdminSection>
            <AdminSection title="Published packages"><AdminTable rows={data.packages || []} columns={[{ key: 'name', label: 'Package' }, { key: 'status', label: 'Status', render: (value) => <AdminStatus value={value} /> }, { key: 'publishedAt', label: 'Published' }, { key: 'currentVersionId', label: 'Version' }]} /></AdminSection>
            <AdminSection title="Recent activity"><AdminTable rows={data.activity || []} columns={[{ key: 'createdAt', label: 'Created' }, { key: 'actorName', label: 'Actor' }, { key: 'action', label: 'Action' }, { key: 'detail', label: 'Detail' }]} /></AdminSection>
          </div>
        ) : null}
      </AdminResourceState>
    </AdminPage>
  );
}

export function AccountManagerAdminEventsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [revision, setRevision] = useState(0);
  const resource = useAdminResource(() => Promise.all([
    accountManagerAdminApi.events({ pageSize: 100 }),
    accountManagerAdminApi.clients({ pageSize: 100 }),
    accountManagerAdminApi.team({ pageSize: 100 })
  ]).then(([events, clients, team]) => ({ events: adminItems(events), clients: adminItems(clients), team: adminItems(team) })), `events:${revision}`);
  const data = resource.data || { events: [], clients: [], team: [] };

  return (
    <AdminPage title={t('accountManagerAdmin.pages.events')} description={t('accountManagerAdmin.descriptions.events')}>
      <AdminResourceState resource={resource} emptyMessage={t('accountManagerAdmin.states.empty')}>
        <AccountManagerAdminEventsStudioView
          events={data.events}
          clients={data.clients}
          team={data.team}
          onOpenEvent={(event) => navigate(`/account-manager-admin/events/${event.id}`)}
          onAssigned={() => { setRevision((value) => value + 1); resource.retry(); }}
        />
      </AdminResourceState>
    </AdminPage>
  );
}
