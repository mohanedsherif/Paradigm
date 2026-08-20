import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../auth/AuthProvider.jsx';
import { getPortalResource, patchPortalResource, postPortalResource } from '../services/api.js';
import { EmptyState } from '../components/shared/EmptyState.jsx';
import { LoadingState } from '../components/shared/LoadingState.jsx';
import { RequestConversation } from '../components/shared/RequestConversation.jsx';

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

const defaultTeamStats = {
  totalMembers: 3,
  activeAssignments: 1,
  completedAssignments: 4,
  trackedSeconds: 365940
};

const defaultTeamMembers = [
  { id: 'studio-user', name: 'Studio User', role: 'studio', availability: 'Available', progress: 100, activeTasks: 0, completedTasks: 1, reviewTasks: 0, changeTasks: 0, overdueTasks: 0, trackedSeconds: 0, totalTasks: 1, focus: 'Prepare Desert Ceremony PR set', latestAction: '', latestActivity: null },
  { id: 'studio-admin', name: 'Studio Admin', role: 'studio_admin', availability: 'Available with active work', progress: 15, activeTasks: 1, completedTasks: 0, reviewTasks: 0, changeTasks: 0, overdueTasks: 1, trackedSeconds: 0, totalTasks: 1, focus: 'Assign winter campaign metadata pass', latestAction: 'Task completed', latestActivity: '2026-07-15T12:56:32' },
  { id: 'kaream-sayed', name: 'kaream sayed', role: 'studio', availability: 'Available', progress: 100, activeTasks: 0, completedTasks: 3, reviewTasks: 0, changeTasks: 0, overdueTasks: 0, trackedSeconds: 365940, totalTasks: 3, focus: 'Test', latestAction: 'Task started', latestActivity: '2026-07-14T10:11:42' }
];

export function StudioTeamManagementPage({ members, stats } = {}) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [selectedMemberId, setSelectedMemberId] = useState(null);

  useEffect(() => {
    if (members || stats) return undefined;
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
  }, [members, stats]);

  if (error) return <EmptyState title="Unable to load team management" message={error} />;
  if (!members && !stats && !data) return <LoadingState label="Loading team management" />;

  const resolvedMembers = members || data?.employees || defaultTeamMembers;
  const resolvedStats = stats || data?.summary || defaultTeamStats;
  const selectedMember = selectedMemberId
    ? resolvedMembers.find((member) => String(member.id || member.name) === String(selectedMemberId)) || null
    : null;

  const summaryCards = [
    ['Team Members', resolvedStats.totalMembers ?? resolvedMembers.length],
    ['Active Assignments', resolvedStats.activeAssignments ?? resolvedMembers.reduce((sum, member) => sum + Number(member.activeTasks || 0), 0)],
    ['Completed Assignments', resolvedStats.completedAssignments ?? resolvedMembers.reduce((sum, member) => sum + Number(member.completedTasks || 0), 0)],
    ['Tracked Time', formatDuration(resolvedStats.trackedSeconds ?? resolvedMembers.reduce((sum, member) => sum + Number(member.trackedSeconds || 0), 0))]
  ];

  return (
    <section className="studio-team-dashboard" aria-labelledby="studio-team-dashboard-title">
      <header className="studio-team-dashboard__header">
        <p className="studio-team-label">Team Management</p>
        <h3 id="studio-team-dashboard-title">Roster, capacity, and recent activity</h3>
      </header>

      <div className="studio-team-dashboard__stats">
        {summaryCards.map(([label, value]) => (
          <article key={label} className="studio-team-stat-card">
            <span>{label}</span>
            <strong>{value}</strong>
          </article>
        ))}
      </div>

      <div className="studio-team-dashboard__members">
        {resolvedMembers.map((employee) => (
          <button
            key={employee.id || employee.name}
            type="button"
            className={`studio-team-member-card ${String(employee.id || employee.name) === String(selectedMember?.id || selectedMember?.name) ? 'studio-team-member-card--selected' : ''}`}
            onClick={() => {
              const memberId = employee.id || employee.name;
              setSelectedMemberId((current) => (String(current) === String(memberId) ? null : memberId));
            }}
          >
            <div className="studio-team-member-card__header">
              <div className="studio-team-member-card__avatar" aria-hidden="true">{getInitials(employee.name)}</div>
              <div>
                <strong>{employee.name}</strong>
                <span>{formatRole(employee.role)}</span>
              </div>
            </div>
            <div className="studio-team-member-card__stats">
              <div>
                <span>Active</span>
                <strong>{employee.activeTasks || 0}</strong>
              </div>
              <div>
                <span>Completed</span>
                <strong>{employee.completedTasks || 0}</strong>
              </div>
              <div>
                <span>Tracked</span>
                <strong>{formatDuration(employee.trackedSeconds)}</strong>
              </div>
              <div>
                <span>Total</span>
                <strong>{employee.totalTasks || 0}</strong>
              </div>
            </div>
            <div className="studio-team-member-card__meta">
              <p><span>Current focus:</span> <strong>{employee.focus || 'No active assignment yet'}</strong></p>
              <p><span>Latest activity:</span> <strong>{employee.latestAction ? `${employee.latestAction} / ${formatTime(employee.latestActivity)}` : 'No activity yet'}</strong></p>
            </div>
          </button>
        ))}
      </div>

      {selectedMember ? (
        <section className="studio-team-detail" aria-label={`${selectedMember.name} details`}>
          <div className="studio-team-detail__identity">
            <div className="studio-team-member-card__avatar" aria-hidden="true">{getInitials(selectedMember.name)}</div>
            <div>
              <p className="studio-team-label">Employee details</p>
              <h4>{selectedMember.name}</h4>
              <span>{formatRole(selectedMember.role)} / {selectedMember.availability || 'Available'}</span>
            </div>
          </div>

          <div className="studio-team-detail__progress">
            <div>
              <span>Progress</span>
              <strong>{Math.max(0, Math.min(100, Number(selectedMember.progress || 0)))}%</strong>
            </div>
            <div className="studio-team-progress-bar" aria-hidden="true">
              <span style={{ width: `${Math.max(0, Math.min(100, Number(selectedMember.progress || 0)))}%` }} />
            </div>
          </div>

          <div className="studio-team-detail__grid">
            <div><span>Availability</span><strong>{selectedMember.availability || 'Available'}</strong></div>
            <div><span>Active</span><strong>{selectedMember.activeTasks || 0}</strong></div>
            <div><span>Completed</span><strong>{selectedMember.completedTasks || 0}</strong></div>
            <div><span>Total tasks</span><strong>{selectedMember.totalTasks || 0}</strong></div>
            <div><span>Review</span><strong>{selectedMember.reviewTasks || 0}</strong></div>
            <div><span>Fixes</span><strong>{selectedMember.changeTasks || 0}</strong></div>
            <div><span>Overdue</span><strong>{selectedMember.overdueTasks || 0}</strong></div>
            <div><span>Tracked</span><strong>{formatDuration(selectedMember.trackedSeconds)}</strong></div>
          </div>

          <div className="studio-team-detail__notes">
            <p><span>Current focus:</span> <strong>{selectedMember.focus || 'No active assignment yet'}</strong></p>
            <p><span>Latest activity:</span> <strong>{selectedMember.latestAction ? `${selectedMember.latestAction} / ${formatTime(selectedMember.latestActivity)}` : 'No activity yet'}</strong></p>
          </div>
        </section>
      ) : null}
    </section>
  );
}

const ticketStatuses = ['Open', 'Assigned', 'In Progress', 'Waiting for Employee', 'Waiting for Manager', 'Waiting for Account Manager', 'Blocked', 'Resolved', 'Closed', 'Reopened', 'Cancelled'];
const ticketCategories = ['Pricing', 'Design', 'Proposal', 'Media Upload', 'Media Editing', 'Metadata', 'PR Preparation', 'Revision Request', 'OneDrive Issue', 'Technical Problem', 'Missing Files', 'Quality Issue', 'Approval Request', 'Internal Request', 'Other'];
const ticketPriorities = ['Low', 'Normal', 'High', 'Urgent'];

export function StudioTicketsPage({ scope = 'studio', mode = 'tickets', employees = [] }) {
  const { user } = useAuth();
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [tickets, setTickets] = useState(null);
  const [error, setError] = useState('');
  const [selectedTicketId, setSelectedTicketId] = useState(null);
  const [body, setBody] = useState('');
  const [shareReplyWithAccountManager, setShareReplyWithAccountManager] = useState(false);
  const [sending, setSending] = useState(false);
  const [updating, setUpdating] = useState(false);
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
        const visibleTickets = mode === 'requests'
          ? (response.data || []).filter((ticket) => ticket.sharedWithAccountManager)
          : (response.data || []);
        setTickets(visibleTickets);
        const requestedTicketId = searchParams.get('request');
        setSelectedTicketId((current) => {
          const requested = requestedTicketId ? visibleTickets.find((ticket) => String(ticket.id) === String(requestedTicketId) || String(ticket.accountManagerRequestId) === String(requestedTicketId)) : null;
          if (requested) return requested.id;
          if (visibleTickets.some((ticket) => String(ticket.id) === String(current))) return current;
          return visibleTickets[0]?.id || null;
        });
      })
      .catch((requestError) => {
        if (!cancelled) setError(requestError.message);
      });

    return () => {
      cancelled = true;
    };
  }, [endpoint, mode, searchParams]);

  const selectedTicket = useMemo(
    () => tickets?.find((ticket) => String(ticket.id) === String(selectedTicketId)) || null,
    [selectedTicketId, tickets]
  );
  const messages = selectedTicket?.messages || [];

  async function sendMessage({ shareWithAccountManager = false, waitForAccountManager = false } = {}) {
    if (!selectedTicketId || !body.trim()) return;

    setSending(true);
    setError('');

    try {
      let response = await postPortalResource(`${endpoint}/${selectedTicketId}/messages`, {
        body,
        ...(selectedTicket?.sharedWithAccountManager && (shareReplyWithAccountManager || shareWithAccountManager)
          ? { visibility: 'shared_with_account_manager' }
          : {})
      });
      if (waitForAccountManager) {
        response = await patchPortalResource(`${endpoint}/${selectedTicketId}`, { status: 'Waiting for Account Manager' });
      }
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

  function handleSubmit(event) {
    event.preventDefault();
    sendMessage();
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

  async function handleTicketUpdate(payload) {
    if (!selectedTicketId) return;
    setUpdating(true);
    setError('');
    try {
      const response = await postPatchTicket(payload);
      setTickets((current) => (current || []).map((ticket) => (
        String(ticket.id) === String(response.data.id) ? response.data : ticket
      )));
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setUpdating(false);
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
            <p className="eyebrow">{mode === 'requests' ? t('studioAdmin.tickets.requestsEyebrow') : 'Internal tickets'}</p>
            <h3>{mode === 'requests' ? t('studioAdmin.tickets.requestsTitle') : 'Ticket inbox'}</h3>
          </div>
        </div>
        {mode !== 'requests' ? <form className="studio-ticket-create" onSubmit={handleCreateTicket}>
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
        </form> : <p className="studio-request-inbox-help">{t('studioAdmin.tickets.requestsHelp')}</p>}
        <div className="studio-ticket-list">
          {tickets.length ? tickets.map((ticket) => (
            <button
              key={ticket.id}
              type="button"
              className={`studio-ticket-item ${String(ticket.id) === String(selectedTicketId) ? 'studio-ticket-item--active' : ''}`}
              onClick={() => {
                setSelectedTicketId(ticket.id);
                setSearchParams({ request: ticket.accountManagerRequestId || ticket.id });
                setShareReplyWithAccountManager(false);
              }}
            >
              <span>{ticket.ticketNumber} / {ticket.priority}</span>
              <strong>{ticket.title}</strong>
              <small>{ticket.status} / {ticket.category}{ticket.assignedEmployeeName ? ` / ${ticket.assignedEmployeeName}` : ''}</small>
            </button>
          )) : <p className="studio-muted">{t('studioAdmin.tickets.noRequests')}</p>}
        </div>
      </aside>

      <section className="studio-ticket-panel portal-panel">
        <div className="studio-drawer__header">
          <div>
            <p className="eyebrow">{selectedTicket?.ticketNumber || 'Ticket conversation'}</p>
            <h3>{selectedTicket?.title || 'Select a ticket'}</h3>
            <span className="studio-muted">{selectedTicket?.relatedResourceType || 'General internal work request'} / {selectedTicket?.relatedResourceId || 'No linked resource'}</span>
          </div>
          {selectedTicket && !(mode === 'requests' && selectedTicket.accountManagerRequestId) ? (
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

        {selectedTicket?.description ? (
          <div className="studio-request-brief">
            <strong>{t('studioAdmin.tickets.requestBrief')}</strong>
            <p dir="auto">{selectedTicket.description}</p>
          </div>
        ) : null}

        {selectedTicket && mode === 'requests' && !selectedTicket.accountManagerRequestId ? (
          <div className="studio-request-actions" aria-label="Request ownership">
            <button
              className="secondary-button"
              type="button"
              disabled={updating}
              onClick={() => handleTicketUpdate({ assignedEmployeeId: user?.id, status: 'In Progress' })}
            >
              {t('studioAdmin.tickets.takeRequest')}
            </button>
            {scope === 'studio-admin' ? (
              <label>
                <span>{t('studioAdmin.tickets.assignTeamMember')}</span>
                <select
                  value={selectedTicket.assignedEmployeeId || ''}
                  disabled={updating}
                  onChange={(event) => handleTicketUpdate({
                    assignedEmployeeId: event.target.value || null,
                    status: event.target.value ? 'Assigned' : 'Open'
                  })}
                >
                  <option value="">{t('studioAdmin.tickets.unassigned')}</option>
                  {employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name || employee.email}</option>)}
                </select>
              </label>
            ) : null}
          </div>
        ) : null}

        {mode === 'requests' && selectedTicket?.accountManagerRequestId ? (
          <RequestConversation requestId={selectedTicket.accountManagerRequestId} employees={scope === 'studio-admin' ? employees : []} />
        ) : <><div className="studio-ticket-thread">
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
            {selectedTicket?.sharedWithAccountManager ? (
              <button
                className="secondary-button"
                type="button"
                disabled={sending || !body.trim()}
                onClick={() => sendMessage({ shareWithAccountManager: true, waitForAccountManager: true })}
              >
                {t('studioAdmin.tickets.sendToAccountManager')}
              </button>
            ) : null}
            <button className="primary-button" type="submit" disabled={sending || !selectedTicket || !body.trim()}>
              {sending ? 'Sending...' : 'Send reply'}
            </button>
          </div>
        </form></>}
      </section>
    </section>
  );
}


