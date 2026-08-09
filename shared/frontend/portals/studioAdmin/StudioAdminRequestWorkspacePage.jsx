import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { getPortalResource, postPortalResource } from '../../services/api.js';
import { LoadingState } from '../../components/shared/LoadingState.jsx';
import { ErrorState } from '../../components/shared/ErrorState.jsx';
import { EmptyState } from '../../components/shared/EmptyState.jsx';
import { Avatar } from '../../components/shared/Avatar.jsx';
import { ProgressBar } from '../../components/shared/ProgressBar.jsx';
import { PriorityBadge } from '../../components/shared/PriorityBadge.jsx';
import { TaskStatusBadge } from '../../components/shared/TaskStatusBadge.jsx';

const TABS = ['overview', 'brief', 'tasks', 'files', 'versions', 'conversation', 'activity'];

function formatDateTime(value, locale) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(date);
}

export function StudioAdminRequestWorkspacePage({ requestId }) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const locale = i18n.resolvedLanguage?.startsWith('ar') ? 'ar-EG' : 'en';
  const [tab, setTab] = useState('overview');
  const [state, setState] = useState({ loading: true, error: null, data: null });
  const [employees, setEmployees] = useState([]);
  const [taskForm, setTaskForm] = useState({ title: '', instructions: '', assignedTo: '', priority: 'normal', deadline: '' });
  const [versionForm, setVersionForm] = useState({ notes: '' });
  const [noteBody, setNoteBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');

  const load = useCallback(() => {
    setState((prev) => ({ ...prev, loading: true, error: null }));
    getPortalResource(`studio-admin/requests/${encodeURIComponent(requestId)}`, { forceRefresh: true })
      .then((response) => setState({ loading: false, error: null, data: response.data }))
      .catch((error) => setState({ loading: false, error, data: null }));
  }, [requestId]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    getPortalResource('studio-admin/team', { forceRefresh: true })
      .then((response) => setEmployees(response.data.employees || []))
      .catch(() => setEmployees([]));
  }, []);

  async function createTask(event) {
    event.preventDefault();
    setBusy(true);
    setActionError('');
    try {
      await postPortalResource(`studio-admin/requests/${encodeURIComponent(requestId)}/tasks`, taskForm);
      setTaskForm({ title: '', instructions: '', assignedTo: '', priority: 'normal', deadline: '' });
      load();
    } catch (error) {
      setActionError(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function createVersion(event) {
    event.preventDefault();
    setBusy(true);
    setActionError('');
    try {
      await postPortalResource(`studio-admin/requests/${encodeURIComponent(requestId)}/versions`, versionForm);
      setVersionForm({ notes: '' });
      load();
    } catch (error) {
      setActionError(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function sendVersion(versionId) {
    setBusy(true);
    setActionError('');
    try {
      await postPortalResource(`studio-admin/requests/${encodeURIComponent(requestId)}/versions/${encodeURIComponent(versionId)}/send`, {});
      load();
    } catch (error) {
      setActionError(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function sendInternalNote(event) {
    event.preventDefault();
    if (!noteBody.trim() || !state.data?.ticketId) return;
    setBusy(true);
    setActionError('');
    try {
      await postPortalResource(`studio-admin/tickets/${encodeURIComponent(state.data.ticketId)}/messages`, { body: noteBody, visibility: 'studio_internal' });
      setNoteBody('');
      load();
    } catch (error) {
      setActionError(error.message);
    } finally {
      setBusy(false);
    }
  }

  if (state.loading && !state.data) return <LoadingState label={t('studioDashboard.requests.loadingWorkspace', 'Loading request...')} />;
  if (state.error) return <ErrorState message={state.error.message} onRetry={load} />;
  if (!state.data) return null;

  const request = state.data;
  const canCreateVersion = request.tasks.some((task) => ['completed', 'approved'].includes(task.status));

  return (
    <section className="studio-workspace studio-request-workspace">
      <div className="studio-drawer__header">
        <div>
          <button type="button" className="secondary-button" onClick={() => navigate('/studio-admin/requests')}>{t('studioDashboard.requests.backToRequests', '← Back to Requests')}</button>
          <p className="eyebrow">{request.requestNumber}</p>
          <h2>{request.title}</h2>
          <span className="studio-muted">{request.clientName} · {request.eventName}</span>
        </div>
        <div className="studio-actions">
          <PriorityBadge priority={request.priority} />
          <span className="studio-chip">{request.status.replaceAll('_', ' ')}</span>
        </div>
      </div>

      {actionError ? <p className="form-error">{actionError}</p> : null}

      <nav className="studio-tabs" role="tablist">
        {TABS.map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={tab === key ? 'studio-tab studio-tab--active' : 'studio-tab'}
            onClick={() => setTab(key)}
          >
            {t(`studioDashboard.requests.tabs.${key}`, key.charAt(0).toUpperCase() + key.slice(1))}
          </button>
        ))}
      </nav>

      {tab === 'overview' ? (
        <div className="sd-grid-2">
          <section className="portal-panel">
            <h3>{t('studioDashboard.requests.overview.details', 'Request Details')}</h3>
            <dl className="detail-metadata">
              <div><dt>{t('studioDashboard.requests.overview.client', 'Client')}</dt><dd>{request.clientName || '—'}</dd></div>
              <div><dt>{t('studioDashboard.requests.overview.event', 'Event')}</dt><dd>{request.eventName || '—'}</dd></div>
              <div><dt>{t('studioDashboard.requests.overview.type', 'Request Type')}</dt><dd>{request.requestType}</dd></div>
              <div><dt>{t('studioDashboard.requests.overview.accountManager', 'Account Manager')}</dt><dd>{request.accountManagerName || '—'}</dd></div>
              <div><dt>{t('studioDashboard.requests.overview.submitted', 'Submitted')}</dt><dd>{formatDateTime(request.submittedAt || request.createdAt, locale)}</dd></div>
              <div><dt>{t('studioDashboard.requests.overview.deadline', 'Required Delivery')}</dt><dd>{formatDateTime(request.deadline, locale)}</dd></div>
              <div><dt>{t('studioDashboard.requests.overview.status', 'Current Status')}</dt><dd>{request.status.replaceAll('_', ' ')}</dd></div>
              <div><dt>{t('studioDashboard.requests.overview.version', 'Current Version')}</dt><dd>{request.currentVersion ? `V${request.currentVersion.versionNumber} (${request.currentVersion.status.replaceAll('_', ' ')})` : '—'}</dd></div>
            </dl>
          </section>
          <section className="portal-panel">
            <h3>{t('studioDashboard.requests.overview.progress', 'Studio Progress')}</h3>
            <ProgressBar value={request.taskProgress.percent} label={t('studioDashboard.requests.overview.tasksComplete', '{{completed}}/{{total}} tasks completed', { completed: request.taskProgress.completed, total: request.taskProgress.total })} />
            <h4>{t('studioDashboard.requests.overview.assignedEmployees', 'Assigned Studio Employees')}</h4>
            <div className="sd-workload-list">
              {[...new Map(request.tasks.filter((task) => task.assignedEmployeeName).map((task) => [task.assignedEmployeeName, task])).values()].map((task) => (
                <div className="sd-workload-row__person" key={task.id}>
                  <Avatar name={task.assignedEmployeeName} />
                  <strong>{task.assignedEmployeeName}</strong>
                </div>
              ))}
              {!request.tasks.length ? <EmptyState title={t('studioDashboard.requests.overview.noEmployees', 'No employees assigned yet')} message="" /> : null}
            </div>
          </section>
        </div>
      ) : null}

      {tab === 'brief' ? (
        <section className="portal-panel">
          <h3>{t('studioDashboard.requests.brief.title', 'Account Manager Brief')}</h3>
          <p dir="auto">{request.instructions || t('studioDashboard.requests.brief.empty', 'No brief was provided.')}</p>
          <h4>{t('studioDashboard.requests.brief.references', 'References & Brand Guidelines')}</h4>
          {request.referenceDocuments.length || request.referenceImages.length ? (
            <ul className="activity-list">
              {[...request.referenceDocuments, ...request.referenceImages].map((item, index) => (
                <li key={index}>{item.name || item.url || String(item)}</li>
              ))}
            </ul>
          ) : <span className="studio-muted">{t('studioDashboard.requests.brief.noReferences', 'No reference files attached.')}</span>}
        </section>
      ) : null}

      {tab === 'tasks' ? (
        <section className="portal-panel">
          <h3>{t('studioDashboard.requests.tasks.title', 'Internal Studio Tasks')}</h3>
          <div className="portal-table-wrap">
            <table className="portal-table">
              <thead><tr>
                <th>{t('studioDashboard.requests.tasks.task', 'Task')}</th>
                <th>{t('studioDashboard.requests.tasks.assignee', 'Assigned')}</th>
                <th>{t('studioDashboard.requests.tasks.priority', 'Priority')}</th>
                <th>{t('studioDashboard.requests.tasks.deadline', 'Deadline')}</th>
                <th>{t('studioDashboard.requests.tasks.status', 'Status')}</th>
              </tr></thead>
              <tbody>
                {request.tasks.map((task) => (
                  <tr key={task.id}>
                    <td>{task.title}</td>
                    <td>{task.assignedEmployeeName || '—'}</td>
                    <td><PriorityBadge priority={task.priority} /></td>
                    <td>{formatDateTime(task.deadline || task.dueDate, locale)}</td>
                    <td><TaskStatusBadge status={task.status} /></td>
                  </tr>
                ))}
                {!request.tasks.length ? <tr><td colSpan={5}><EmptyState title={t('studioDashboard.requests.tasks.empty', 'No tasks created yet')} message="" /></td></tr> : null}
              </tbody>
            </table>
          </div>
          <h4>{t('studioDashboard.requests.tasks.createTitle', 'Create Task')}</h4>
          <form className="stack-form" onSubmit={createTask}>
            <div className="field-grid field-grid--triple">
              <label><span>{t('studioDashboard.requests.tasks.form.title', 'Task title')}</span><input required value={taskForm.title} onChange={(event) => setTaskForm({ ...taskForm, title: event.target.value })} /></label>
              <label><span>{t('studioDashboard.requests.tasks.form.assignee', 'Assign to')}</span>
                <select required value={taskForm.assignedTo} onChange={(event) => setTaskForm({ ...taskForm, assignedTo: event.target.value })}>
                  <option value="">{t('studioDashboard.requests.tasks.form.selectEmployee', 'Select employee')}</option>
                  {employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}
                </select>
              </label>
              <label><span>{t('studioDashboard.requests.tasks.form.priority', 'Priority')}</span>
                <select value={taskForm.priority} onChange={(event) => setTaskForm({ ...taskForm, priority: event.target.value })}>
                  {['low', 'normal', 'high', 'urgent'].map((priority) => <option key={priority} value={priority}>{priority}</option>)}
                </select>
              </label>
              <label><span>{t('studioDashboard.requests.tasks.form.deadline', 'Deadline')}</span><input type="datetime-local" value={taskForm.deadline} onChange={(event) => setTaskForm({ ...taskForm, deadline: event.target.value })} /></label>
            </div>
            <label><span>{t('studioDashboard.requests.tasks.form.instructions', 'Instructions')}</span><textarea dir="auto" value={taskForm.instructions} onChange={(event) => setTaskForm({ ...taskForm, instructions: event.target.value })} /></label>
            <button className="primary-button" type="submit" disabled={busy}>{t('studioDashboard.requests.tasks.form.submit', 'Create Task')}</button>
          </form>
        </section>
      ) : null}

      {tab === 'files' ? (
        <section className="portal-panel">
          <h3>{t('studioDashboard.requests.files.title', 'Files')}</h3>
          <h4>{t('studioDashboard.requests.files.fromAccountManager', 'From Account Manager')}</h4>
          {[...request.referenceDocuments, ...request.referenceImages].length ? (
            <ul className="activity-list">{[...request.referenceDocuments, ...request.referenceImages].map((item, index) => <li key={index}>{item.name || String(item)}</li>)}</ul>
          ) : <span className="studio-muted">{t('studioDashboard.requests.files.none', 'No files yet.')}</span>}
          <h4>{t('studioDashboard.requests.files.delivered', 'Delivered Versions')}</h4>
          {request.versions.flatMap((version) => version.currentVersion?.attachments || []).length ? (
            <ul className="activity-list">
              {request.versions.flatMap((version) => (version.currentVersion?.attachments || []).map((attachment, index) => <li key={`${version.id}-${index}`}>{attachment.name || String(attachment)}</li>))}
            </ul>
          ) : <span className="studio-muted">{t('studioDashboard.requests.files.noDeliveries', 'No delivered files yet.')}</span>}
        </section>
      ) : null}

      {tab === 'versions' ? (
        <section className="portal-panel">
          <h3>{t('studioDashboard.requests.versions.title', 'Delivery Versions')}</h3>
          <div className="portal-table-wrap">
            <table className="portal-table">
              <thead><tr>
                <th>{t('studioDashboard.requests.versions.version', 'Version')}</th>
                <th>{t('studioDashboard.requests.versions.status', 'Status')}</th>
                <th>{t('studioDashboard.requests.versions.created', 'Created')}</th>
                <th>{t('studioDashboard.requests.versions.published', 'Sent to AM')}</th>
                <th>{t('studioDashboard.requests.versions.actions', 'Actions')}</th>
              </tr></thead>
              <tbody>
                {request.versions.map((version) => (
                  <tr key={version.id}>
                    <td>V{version.currentVersion?.versionNumber || 1}</td>
                    <td>{version.status.replaceAll('_', ' ')}</td>
                    <td>{formatDateTime(version.createdAt, locale)}</td>
                    <td>{formatDateTime(version.publishedAt, locale)}</td>
                    <td>{version.status === 'draft' ? (
                      <button type="button" className="primary-button" disabled={busy} onClick={() => sendVersion(version.id)}>{t('studioDashboard.requests.versions.send', 'Send to Account Manager')}</button>
                    ) : null}</td>
                  </tr>
                ))}
                {!request.versions.length ? <tr><td colSpan={5}><EmptyState title={t('studioDashboard.requests.versions.empty', 'No versions created yet')} message="" /></td></tr> : null}
              </tbody>
            </table>
          </div>
          <h4>{t('studioDashboard.requests.versions.createTitle', 'Create New Version')}</h4>
          {!canCreateVersion ? <p className="studio-muted">{t('studioDashboard.requests.versions.needCompletedTask', 'Complete at least one internal task before creating a delivery version.')}</p> : null}
          <form className="stack-form" onSubmit={createVersion}>
            <label><span>{t('studioDashboard.requests.versions.notes', 'Delivery notes')}</span><textarea dir="auto" value={versionForm.notes} onChange={(event) => setVersionForm({ notes: event.target.value })} /></label>
            <button className="primary-button" type="submit" disabled={busy || !canCreateVersion}>{t('studioDashboard.requests.versions.create', 'Create Version')}</button>
          </form>
        </section>
      ) : null}

      {tab === 'conversation' ? (
        <div className="sd-grid-2">
          <section className="portal-panel">
            <h3>{t('studioDashboard.requests.conversation.shared', 'Shared with Account Manager')}</h3>
            <div className="activity-list">
              {request.conversation.map((message) => (
                <article className="activity-item" key={message.id}>
                  <span className="activity-dot activity-dot--green" />
                  <div><p dir="auto">{message.content}</p><small>{formatDateTime(message.createdAt, locale)}</small></div>
                </article>
              ))}
              {!request.conversation.length ? <EmptyState title={t('studioDashboard.requests.conversation.emptyShared', 'No shared messages yet')} message="" /> : null}
            </div>
          </section>
          <section className="portal-panel">
            <h3>{t('studioDashboard.requests.conversation.internal', 'Internal Studio Notes')}</h3>
            <div className="activity-list">
              {request.internalConversation.map((message) => (
                <article className="activity-item" key={message.id}>
                  <span className="activity-dot" />
                  <div><p dir="auto">{message.body}</p><small>{formatDateTime(message.createdAt, locale)}</small></div>
                </article>
              ))}
              {!request.internalConversation.length ? <EmptyState title={t('studioDashboard.requests.conversation.emptyInternal', 'No internal notes yet')} message="" /> : null}
            </div>
            <form className="stack-form" onSubmit={sendInternalNote}>
              <textarea dir="auto" value={noteBody} onChange={(event) => setNoteBody(event.target.value)} placeholder={t('studioDashboard.requests.conversation.notePlaceholder', 'Internal note (not visible to Account Manager)')} />
              <button className="secondary-button" type="submit" disabled={busy || !request.ticketId}>{t('accountManager.actions.send', 'Send')}</button>
            </form>
          </section>
        </div>
      ) : null}

      {tab === 'activity' ? (
        <section className="portal-panel">
          <h3>{t('studioDashboard.requests.activity.title', 'Timeline')}</h3>
          <div className="activity-list">
            {request.activity.map((event, index) => (
              <article className="activity-item" key={index}>
                <span className="activity-dot" />
                <div><p>{event.label}</p><small>{formatDateTime(event.at, locale)}</small></div>
              </article>
            ))}
            {!request.activity.length ? <EmptyState title={t('studioDashboard.requests.activity.empty', 'No activity yet')} message="" /> : null}
          </div>
        </section>
      ) : null}
    </section>
  );
}
