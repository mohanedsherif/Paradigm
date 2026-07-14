import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../auth/AuthProvider.jsx';
import { getPortalResource, patchPortalResource, postPortalResource } from '../services/api.js';
import { EmptyState } from '../components/shared/EmptyState.jsx';
import { LoadingState } from '../components/shared/LoadingState.jsx';

function formatRole(value) {
  return String(value || '').replaceAll('_', ' ') || 'member';
}

function formatDuration(totalSeconds) {
  const safeSeconds = Math.max(Number(totalSeconds || 0), 0);
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

function formatTime(value) {
  if (!value) return 'No activity yet';
  return new Date(value).toLocaleString();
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

  if (error) return <EmptyState title="Unable to load team management" message={error} />;
  if (!data) return <LoadingState label="Loading team management" />;

  const summaryCards = [
    ['Team members', data.summary.totalMembers],
    ['Active assignments', data.summary.activeAssignments],
    ['Completed assignments', data.summary.completedAssignments],
    ['Tracked time', formatDuration(data.summary.trackedSeconds)]
  ];

  return (
    <div className="studio-collab-layout">
      <section className="portal-panel studio-team-overview">
        <div className="studio-drawer__header">
          <div>
            <p className="eyebrow">Team management</p>
            <h3>Roster, capacity, and recent activity</h3>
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
                <span>{formatRole(employee.role)}</span>
              </div>
            </div>
            <div className="studio-team-member-card__stats">
              <div>
                <span>Active</span>
                <strong>{employee.activeTasks}</strong>
              </div>
              <div>
                <span>Completed</span>
                <strong>{employee.completedTasks}</strong>
              </div>
              <div>
                <span>Tracked</span>
                <strong>{formatDuration(employee.trackedSeconds)}</strong>
              </div>
              <div>
                <span>Total</span>
                <strong>{employee.totalTasks}</strong>
              </div>
            </div>
            <div className="studio-team-member-card__meta">
              <p><strong>Current focus:</strong> {employee.focus || 'No active assignment yet'}</p>
              <p><strong>Latest activity:</strong> {employee.latestAction ? `${employee.latestAction} • ${formatTime(employee.latestActivity)}` : 'No activity yet'}</p>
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
  const { user } = useAuth();
  const [tickets, setTickets] = useState(null);
  const [error, setError] = useState('');
  const [selectedTicketId, setSelectedTicketId] = useState(null);
  const [body, setBody] = useState('');
  const [shareReplyWithAccountManager, setShareReplyWithAccountManager] = useState(false);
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
        body,
        ...(selectedTicket?.sharedWithAccountManager && shareReplyWithAccountManager
          ? { visibility: 'shared_with_account_manager' }
          : {})
      });
      setTickets((current) => (current || []).map((ticket) => (
        String(ticket.id) === String(response.data.id) ? response.data : ticket
      )));
      setBody('');
      setShareReplyWithAccountManager(false);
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

  if (error && !tickets) return <EmptyState title="Unable to load tickets" message={error} />;
  if (!tickets) return <LoadingState label="Loading tickets" />;

  return (
    <section className="studio-ticket-shell">
      <aside className="studio-ticket-sidebar portal-panel">
        <div className="studio-drawer__header">
          <div>
            <p className="eyebrow">Internal tickets</p>
            <h3>Ticket inbox</h3>
          </div>
        </div>
        <form className="studio-ticket-create" onSubmit={handleCreateTicket}>
          <input
            value={newTicket.title}
            onChange={(event) => setNewTicket((current) => ({ ...current, title: event.target.value }))}
            placeholder="New ticket title"
          />
          <textarea
            value={newTicket.description}
            onChange={(event) => setNewTicket((current) => ({ ...current, description: event.target.value }))}
            placeholder="Description"
          />
          <div>
            <select
              value={newTicket.category}
              onChange={(event) => setNewTicket((current) => ({ ...current, category: event.target.value }))}
            >
              {ticketCategories.map((category) => <option key={category} value={category}>{category}</option>)}
            </select>
            <select
              value={newTicket.priority}
              onChange={(event) => setNewTicket((current) => ({ ...current, priority: event.target.value }))}
            >
              {ticketPriorities.map((priority) => <option key={priority} value={priority}>{priority}</option>)}
            </select>
          </div>
          <button className="secondary-button" type="submit" disabled={creating || !newTicket.title.trim()}>
            {creating ? 'Creating...' : 'Create ticket'}
          </button>
        </form>
        <div className="studio-ticket-list">
          {tickets.map((ticket) => (
            <button
              key={ticket.id}
              type="button"
              className={`studio-ticket-item ${String(ticket.id) === String(selectedTicketId) ? 'studio-ticket-item--active' : ''}`}
              onClick={() => {
                setSelectedTicketId(ticket.id);
                setShareReplyWithAccountManager(false);
              }}
            >
              <span>{ticket.ticketNumber} / {ticket.priority}</span>
              <strong>{ticket.title}</strong>
              <small>{ticket.status} / {ticket.category}</small>
            </button>
          ))}
        </div>
      </aside>

      <section className="studio-ticket-panel portal-panel">
        <div className="studio-drawer__header">
          <div>
            <p className="eyebrow">{selectedTicket?.ticketNumber || 'Ticket conversation'}</p>
            <h3>{selectedTicket?.title || 'Select a ticket'}</h3>
            <span className="studio-muted">{selectedTicket?.relatedResourceType || 'General internal work request'} / {selectedTicket?.relatedResourceId || 'No linked resource'}</span>
          </div>
          {selectedTicket ? (
            <label className="studio-ticket-status">
              <span className="sr-only">Ticket status</span>
              <select value={selectedTicket.status} onChange={(event) => handleStatusChange(event.target.value)}>
                {ticketStatuses.map((status) => <option key={status} value={status}>{status}</option>)}
              </select>
            </label>
          ) : null}
        </div>

        {selectedTicket ? (
          <div className="studio-ticket-meta">
            <span><strong>Assigned:</strong> {selectedTicket.assignedEmployeeName || 'Unassigned'}</span>
            <span><strong>Created by:</strong> {selectedTicket.createdByName}</span>
            <span><strong>Due:</strong> {selectedTicket.dueDate ? new Date(selectedTicket.dueDate).toLocaleDateString() : 'No due date'}</span>
            <span><strong>Participants:</strong> {selectedTicket.participantNames?.join(', ') || 'Ticket owner only'}</span>
          </div>
        ) : null}

        <div className="studio-ticket-thread">
          {messages.length ? messages.map((message) => (
            <article key={message.id} className={`studio-ticket-message ${message.isMine ? 'studio-ticket-message--mine' : ''} ${message.messageType === 'system' ? 'studio-ticket-message--system' : ''}`}>
              <div className="studio-ticket-message__meta">
                <strong>{message.senderName}</strong>
                <span>
                  {selectedTicket?.sharedWithAccountManager && message.messageType !== 'system'
                    ? `${message.visibility === 'shared_with_account_manager' ? 'Shared with Account Manager' : 'Studio internal'} / `
                    : ''}
                  {formatTime(message.createdAt)}
                </span>
              </div>
              <p>{message.body}</p>
            </article>
          )) : (
            <EmptyState title="No ticket messages yet" message="Authorized participants can start the ticket conversation here." />
          )}
        </div>

        <form className="studio-ticket-composer" onSubmit={handleSubmit}>
          <label>
            <span className="sr-only">Ticket message</span>
            <textarea
              value={body}
              onChange={(event) => setBody(event.target.value)}
              placeholder={user ? `Reply as ${user.name}...` : 'Write a ticket reply...'}
              disabled={!selectedTicket}
            />
          </label>
          {selectedTicket?.sharedWithAccountManager ? (
            <label className="studio-ticket-share-control">
              <input
                type="checkbox"
                checked={shareReplyWithAccountManager}
                onChange={(event) => setShareReplyWithAccountManager(event.target.checked)}
              />
              <span>Share this reply with the Account Manager</span>
              <small>Off by default. Unshared replies remain Studio internal.</small>
            </label>
          ) : null}
          <div className="studio-actions">
            {error ? <span>{error}</span> : null}
            <button className="primary-button" type="submit" disabled={sending || !selectedTicket || !body.trim()}>
              {sending ? 'Sending...' : 'Send reply'}
            </button>
          </div>
        </form>
      </section>
    </section>
  );
}
