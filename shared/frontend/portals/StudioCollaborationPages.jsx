import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../auth/AuthProvider.jsx';
import { getPortalResource, patchPortalResource, postPortalResource } from '../services/api.js';
import { EmptyState } from '../components/shared/EmptyState.jsx';
import { LoadingState } from '../components/shared/LoadingState.jsx';

function getLocale(i18n) {
  return i18n.resolvedLanguage?.startsWith('ar') ? 'ar-EG' : 'en';
}

function enumKey(value) {
  return String(value || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
}

function formatEnum(value, t, fallbackKey = 'member') {
  if (!value) return t(`studioAdmin.enums.${fallbackKey}`);
  const fallback = String(value).replaceAll('_', ' ');
  return t(`studioAdmin.enums.${enumKey(value)}`, { defaultValue: fallback });
}

function formatNumber(value, locale) {
  return new Intl.NumberFormat(locale).format(Number(value || 0));
}

function formatDuration(totalSeconds, t, locale) {
  const safeSeconds = Math.max(Number(totalSeconds || 0), 0);
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  if (hours > 0) {
    return t('studioAdmin.common.duration.hoursMinutes', {
      hours: formatNumber(hours, locale),
      minutes: formatNumber(minutes, locale)
    });
  }
  return t('studioAdmin.common.duration.minutes', { minutes: formatNumber(minutes, locale) });
}

function formatTime(value, t, locale) {
  if (!value) return t('studioAdmin.common.noActivityYet');
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}

function getInitials(name) {
  return String(name || 'SU')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('') || 'SU';
}

export function StudioTeamManagementPage() {
  const { t, i18n } = useTranslation();
  const locale = getLocale(i18n);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;

    getPortalResource('studio-admin/team')
      .then((response) => {
        if (!cancelled) setData(response.data);
      })
      .catch((requestError) => {
        if (!cancelled) setError(requestError.message);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  if (error) return <EmptyState title={t('studioAdmin.team.loadError')} message={error} />;
  if (!data) return <LoadingState label={t('studioAdmin.team.loading')} />;

  const summaryCards = [
    [t('studioAdmin.team.summary.members'), formatNumber(data.summary.totalMembers, locale)],
    [t('studioAdmin.team.summary.activeAssignments'), formatNumber(data.summary.activeAssignments, locale)],
    [t('studioAdmin.team.summary.completedAssignments'), formatNumber(data.summary.completedAssignments, locale)],
    [t('studioAdmin.team.summary.trackedTime'), formatDuration(data.summary.trackedSeconds, t, locale)]
  ];

  return (
    <div className="studio-collab-layout">
      <section className="portal-panel studio-team-overview">
        <div className="studio-drawer__header">
          <div>
            <p className="eyebrow">{t('studioAdmin.team.eyebrow')}</p>
            <h3>{t('studioAdmin.team.title')}</h3>
          </div>
        </div>
        <div className="portal-card-grid studio-progress-cards">
          {summaryCards.map(([label, value]) => (
            <article key={label} className="portal-card">
              <span>{label}</span>
              <strong>{value}</strong>
            </article>
          ))}
        </div>
      </section>

      <section className="studio-team-management-grid">
        {data.employees.map((employee) => (
          <article key={employee.id} className="studio-team-member-card">
            <div className="studio-team-member-card__header">
              <div className="avatar studio-team-member-card__avatar">{getInitials(employee.name)}</div>
              <div>
                <strong>{employee.name}</strong>
                <span>{formatEnum(employee.role, t)}</span>
              </div>
            </div>
            <div className="studio-team-member-card__stats">
              <div>
                <span>{t('studioAdmin.team.active')}</span>
                <strong>{formatNumber(employee.activeTasks, locale)}</strong>
              </div>
              <div>
                <span>{t('studioAdmin.team.completed')}</span>
                <strong>{formatNumber(employee.completedTasks, locale)}</strong>
              </div>
              <div>
                <span>{t('studioAdmin.team.tracked')}</span>
                <strong>{formatDuration(employee.trackedSeconds, t, locale)}</strong>
              </div>
              <div>
                <span>{t('studioAdmin.team.total')}</span>
                <strong>{formatNumber(employee.totalTasks, locale)}</strong>
              </div>
            </div>
            <div className="studio-team-member-card__meta">
              <p><strong>{t('studioAdmin.team.currentFocus')}:</strong> {employee.focus || t('studioAdmin.team.noActiveAssignment')}</p>
              <p><strong>{t('studioAdmin.team.latestActivity')}:</strong> {employee.latestAction ? t('studioAdmin.team.activityDetail', { action: formatEnum(employee.latestAction, t), time: formatTime(employee.latestActivity, t, locale) }) : t('studioAdmin.common.noActivityYet')}</p>
            </div>
          </article>
        ))}
      </section>
    </div>
  );
}

const ticketStatuses = ['Open', 'Assigned', 'In Progress', 'Waiting for Employee', 'Waiting for Manager', 'Waiting for Account Manager', 'Blocked', 'Resolved', 'Closed', 'Reopened', 'Cancelled'];
const ticketCategories = ['Media Upload', 'Media Editing', 'Metadata', 'PR Preparation', 'Revision Request', 'OneDrive Issue', 'Technical Problem', 'Missing Files', 'Quality Issue', 'Approval Request', 'Internal Request', 'Other'];
const ticketPriorities = ['Low', 'Normal', 'High', 'Urgent'];

export function StudioTicketsPage({ scope = 'studio' }) {
  const { t, i18n } = useTranslation();
  const locale = getLocale(i18n);
  const { user } = useAuth();
  const [tickets, setTickets] = useState(null);
  const [error, setError] = useState('');
  const [selectedTicketId, setSelectedTicketId] = useState(null);
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newTicket, setNewTicket] = useState({
    title: '',
    description: '',
    category: 'Internal Request',
    priority: 'Normal',
    relatedResourceType: 'General internal work request',
    relatedResourceId: ''
  });

  const endpoint = scope === 'studio-admin' ? 'studio-admin/tickets' : 'studio/tickets';

  useEffect(() => {
    let cancelled = false;

    getPortalResource(endpoint)
      .then((response) => {
        if (cancelled) return;
        setTickets(response.data || []);
        setSelectedTicketId((current) => current || response.data?.[0]?.id || null);
      })
      .catch((requestError) => {
        if (!cancelled) setError(requestError.message);
      });

    return () => {
      cancelled = true;
    };
  }, [endpoint]);

  const selectedTicket = useMemo(
    () => tickets?.find((ticket) => String(ticket.id) === String(selectedTicketId)) || null,
    [selectedTicketId, tickets]
  );
  const messages = selectedTicket?.messages || [];

  async function handleSubmit(event) {
    event.preventDefault();
    if (!selectedTicketId || !body.trim()) return;

    setSending(true);
    setError('');

    try {
      const response = await postPortalResource(`${endpoint}/${selectedTicketId}/messages`, {
        body
      });
      setTickets((current) => (current || []).map((ticket) => (
        String(ticket.id) === String(response.data.id) ? response.data : ticket
      )));
      setBody('');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSending(false);
    }
  }

  async function handleCreateTicket(event) {
    event.preventDefault();
    if (!newTicket.title.trim()) return;

    setCreating(true);
    setError('');

    try {
      const response = await postPortalResource(endpoint, newTicket);
      setTickets((current) => [response.data, ...(current || [])]);
      setSelectedTicketId(response.data.id);
      setNewTicket({
        title: '',
        description: '',
        category: 'Internal Request',
        priority: 'Normal',
        relatedResourceType: 'General internal work request',
        relatedResourceId: ''
      });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setCreating(false);
    }
  }

  async function handleStatusChange(status) {
    if (!selectedTicketId || status === selectedTicket?.status) return;
    setError('');

    try {
      const response = await postPatchTicket({ status });
      setTickets((current) => (current || []).map((ticket) => (
        String(ticket.id) === String(response.data.id) ? response.data : ticket
      )));
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  function postPatchTicket(payload) {
    return patchPortalResource(`${endpoint}/${selectedTicketId}`, payload);
  }

  if (error && !tickets) return <EmptyState title={t('studioAdmin.tickets.loadError')} message={error} />;
  if (!tickets) return <LoadingState label={t('studioAdmin.tickets.loading')} />;

  return (
    <section className="studio-ticket-shell">
      <aside className="studio-ticket-sidebar portal-panel">
        <div className="studio-drawer__header">
          <div>
            <p className="eyebrow">{t('studioAdmin.tickets.eyebrow')}</p>
            <h3>{t('studioAdmin.tickets.title')}</h3>
          </div>
        </div>
        <form className="studio-ticket-create" onSubmit={handleCreateTicket}>
          <input
            value={newTicket.title}
            onChange={(event) => setNewTicket((current) => ({ ...current, title: event.target.value }))}
            placeholder={t('studioAdmin.tickets.newTitlePlaceholder')}
          />
          <textarea
            value={newTicket.description}
            onChange={(event) => setNewTicket((current) => ({ ...current, description: event.target.value }))}
            placeholder={t('studioAdmin.common.description')}
          />
          <div>
            <select
              value={newTicket.category}
              onChange={(event) => setNewTicket((current) => ({ ...current, category: event.target.value }))}
            >
              {ticketCategories.map((category) => <option key={category} value={category}>{formatEnum(category, t)}</option>)}
            </select>
            <select
              value={newTicket.priority}
              onChange={(event) => setNewTicket((current) => ({ ...current, priority: event.target.value }))}
            >
              {ticketPriorities.map((priority) => <option key={priority} value={priority}>{formatEnum(priority, t)}</option>)}
            </select>
          </div>
          <button className="secondary-button" type="submit" disabled={creating || !newTicket.title.trim()}>
            {creating ? t('studioAdmin.common.creating') : t('studioAdmin.tickets.create')}
          </button>
        </form>
        <div className="studio-ticket-list">
          {tickets.map((ticket) => (
            <button
              key={ticket.id}
              type="button"
              className={`studio-ticket-item ${String(ticket.id) === String(selectedTicketId) ? 'studio-ticket-item--active' : ''}`}
              onClick={() => setSelectedTicketId(ticket.id)}
            >
              <span>{ticket.ticketNumber} / {formatEnum(ticket.priority, t)}</span>
              <strong>{ticket.title}</strong>
              <small>{formatEnum(ticket.status, t)} / {formatEnum(ticket.category, t)}</small>
            </button>
          ))}
        </div>
      </aside>

      <section className="studio-ticket-panel portal-panel">
        <div className="studio-drawer__header">
          <div>
            <p className="eyebrow">{selectedTicket?.ticketNumber || t('studioAdmin.tickets.conversation')}</p>
            <h3>{selectedTicket?.title || t('studioAdmin.tickets.select')}</h3>
            <span className="studio-muted">{selectedTicket?.relatedResourceType ? formatEnum(selectedTicket.relatedResourceType, t) : t('studioAdmin.enums.general_internal_work_request')} / {selectedTicket?.relatedResourceId || t('studioAdmin.tickets.noLinkedResource')}</span>
          </div>
          {selectedTicket ? (
            <label className="studio-ticket-status">
              <span className="sr-only">{t('studioAdmin.tickets.status')}</span>
              <select value={selectedTicket.status} onChange={(event) => handleStatusChange(event.target.value)}>
                {ticketStatuses.map((status) => <option key={status} value={status}>{formatEnum(status, t)}</option>)}
              </select>
            </label>
          ) : null}
        </div>

        {selectedTicket ? (
          <div className="studio-ticket-meta">
            <span><strong>{t('studioAdmin.tickets.assigned')}:</strong> {selectedTicket.assignedEmployeeName || t('studioAdmin.common.unassigned')}</span>
            <span><strong>{t('studioAdmin.tickets.createdBy')}:</strong> {selectedTicket.createdByName}</span>
            <span><strong>{t('studioAdmin.tickets.due')}:</strong> {selectedTicket.dueDate ? new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(selectedTicket.dueDate)) : t('studioAdmin.common.noDueDate')}</span>
            <span><strong>{t('studioAdmin.tickets.participants')}:</strong> {selectedTicket.participantNames?.join(', ') || t('studioAdmin.tickets.ownerOnly')}</span>
          </div>
        ) : null}

        <div className="studio-ticket-thread">
          {messages.length ? messages.map((message) => (
            <article key={message.id} className={`studio-ticket-message ${message.isMine ? 'studio-ticket-message--mine' : ''} ${message.messageType === 'system' ? 'studio-ticket-message--system' : ''}`}>
              <div className="studio-ticket-message__meta">
                <strong>{message.senderName}</strong>
                <span>{formatTime(message.createdAt, t, locale)}</span>
              </div>
              <p>{message.body}</p>
            </article>
          )) : (
            <EmptyState title={t('studioAdmin.tickets.noMessages')} message={t('studioAdmin.tickets.noMessagesDescription')} />
          )}
        </div>

        <form className="studio-ticket-composer" onSubmit={handleSubmit}>
          <label>
            <span className="sr-only">{t('studioAdmin.tickets.message')}</span>
            <textarea
              value={body}
              onChange={(event) => setBody(event.target.value)}
              placeholder={user ? t('studioAdmin.tickets.replyAs', { name: user.name }) : t('studioAdmin.tickets.replyPlaceholder')}
              disabled={!selectedTicket}
            />
          </label>
          <div className="studio-actions">
            {error ? <span>{error}</span> : null}
            <button className="primary-button" type="submit" disabled={sending || !selectedTicket || !body.trim()}>
              {sending ? t('studioAdmin.common.sending') : t('studioAdmin.tickets.sendReply')}
            </button>
          </div>
        </form>
      </section>
    </section>
  );
}
