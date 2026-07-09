import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../auth/AuthProvider.jsx';
import { getPortalResource, postPortalResource } from '../services/api.js';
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

export function StudioTeamChatPage({ scope = 'studio' }) {
  const { user } = useAuth();
  const [workspace, setWorkspace] = useState(null);
  const [error, setError] = useState('');
  const [selectedChannelId, setSelectedChannelId] = useState(null);
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);

  const endpoint = scope === 'studio-admin' ? 'studio-admin/chat' : 'studio/chat';
  const sendEndpoint = `${endpoint}/messages`;

  useEffect(() => {
    let cancelled = false;

    getPortalResource(endpoint)
      .then((response) => {
        if (cancelled) return;
        setWorkspace(response.data);
        setSelectedChannelId((current) => current || response.data.channels?.[0]?.id || null);
      })
      .catch((requestError) => {
        if (!cancelled) setError(requestError.message);
      });

    return () => {
      cancelled = true;
    };
  }, [endpoint]);

  const selectedChannel = useMemo(
    () => workspace?.channels?.find((channel) => String(channel.id) === String(selectedChannelId)) || null,
    [selectedChannelId, workspace]
  );
  const messages = useMemo(
    () => (workspace?.messages || []).filter((message) => String(message.channelId) === String(selectedChannelId)),
    [selectedChannelId, workspace]
  );

  async function handleSubmit(event) {
    event.preventDefault();
    if (!selectedChannelId || !body.trim()) return;

    setSending(true);
    setError('');

    try {
      const response = await postPortalResource(sendEndpoint, {
        channelId: selectedChannelId,
        body
      });
      setWorkspace(response.data);
      setBody('');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSending(false);
    }
  }

  if (error && !workspace) return <EmptyState title="Unable to load team chat" message={error} />;
  if (!workspace) return <LoadingState label="Loading team chat" />;

  return (
    <section className="studio-chat-shell">
      <aside className="studio-chat-sidebar portal-panel">
        <div className="studio-drawer__header">
          <div>
            <p className="eyebrow">Channels</p>
            <h3>Studio chat</h3>
          </div>
        </div>
        <div className="studio-chat-channel-list">
          {workspace.channels.map((channel) => (
            <button
              key={channel.id}
              type="button"
              className={`studio-chat-channel ${String(channel.id) === String(selectedChannelId) ? 'studio-chat-channel--active' : ''}`}
              onClick={() => setSelectedChannelId(channel.id)}
            >
              <strong>{channel.name}</strong>
              <span>{channel.description}</span>
            </button>
          ))}
        </div>
        <div className="studio-chat-members">
          <p className="eyebrow">Members</p>
          {workspace.members.map((member) => (
            <div key={member.id} className="studio-chat-member">
              <div className="avatar">{member.initials || getInitials(member.name)}</div>
              <div>
                <strong>{member.name}</strong>
                <span>{formatRole(member.role)}</span>
              </div>
            </div>
          ))}
        </div>
      </aside>

      <section className="studio-chat-panel portal-panel">
        <div className="studio-drawer__header">
          <div>
            <p className="eyebrow">Conversation</p>
            <h3>{selectedChannel?.name || 'Team chat'}</h3>
            <span className="studio-muted">{selectedChannel?.description || 'Share updates, blockers, and approvals with the team.'}</span>
          </div>
        </div>

        <div className="studio-chat-thread">
          {messages.length ? messages.map((message) => (
            <article key={message.id} className={`studio-chat-message ${message.isMine ? 'studio-chat-message--mine' : ''}`}>
              <div className="studio-chat-message__meta">
                <strong>{message.authorName}</strong>
                <span>{formatTime(message.createdAt)}</span>
              </div>
              <p>{message.body}</p>
            </article>
          )) : (
            <EmptyState title="No messages yet" message="Start the conversation in this channel." />
          )}
        </div>

        <form className="studio-chat-composer" onSubmit={handleSubmit}>
          <label>
            <span className="sr-only">Message</span>
            <textarea
              value={body}
              onChange={(event) => setBody(event.target.value)}
              placeholder={user ? `Message ${selectedChannel?.name || 'the team'} as ${user.name}...` : 'Write a message...'}
            />
          </label>
          <div className="studio-actions">
            {error ? <span>{error}</span> : null}
            <button className="primary-button" type="submit" disabled={sending || !body.trim()}>
              {sending ? 'Sending...' : 'Send message'}
            </button>
          </div>
        </form>
      </section>
    </section>
  );
}
