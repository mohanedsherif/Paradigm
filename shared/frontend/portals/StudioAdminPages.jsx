import { useEffect, useMemo, useState } from 'react';
import { getPortalResource, patchPortalResource, postPortalResource } from '../services/api.js';
import { EmptyState } from '../components/shared/EmptyState.jsx';
import { LoadingState } from '../components/shared/LoadingState.jsx';

const priorities = ['low', 'medium', 'high', 'urgent'];
const statuses = ['pending', 'assigned', 'in_progress', 'ready_for_review', 'changes_requested', 'approved', 'completed', 'cancelled'];
const outputTypes = ['photos', 'video', 'reel', 'proposal media', 'design', 'other'];

function formatLabel(value) {
  return String(value || '').replaceAll('_', ' ') || 'None';
}

function formatDate(value) {
  if (!value) return 'No deadline';
  return new Date(value).toLocaleDateString();
}

function formatDuration(totalSeconds) {
  const safeSeconds = Math.max(Number(totalSeconds || 0), 0);
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

function readFiles(files) {
  return Promise.all(Array.from(files || []).map((file) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({
      fileName: file.name,
      fileType: file.type || 'file',
      fileSize: file.size,
      fileUrl: reader.result
    });
    reader.onerror = reject;
    reader.readAsDataURL(file);
  })));
}

function useStudioAdminData() {
  const [data, setData] = useState({ tasks: [], employees: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const refresh = () => {
    setLoading(true);
    setError('');
    return getPortalResource('studio-admin/tasks')
      .then((response) => setData(response.data))
      .catch((requestError) => setError(requestError.message))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    refresh();
  }, []);

  return { ...data, loading, error, refresh };
}

function StudioStatusBadge({ value }) {
  return <span className={`studio-chip studio-chip--${String(value || '').replaceAll('_', '-')}`}>{formatLabel(value)}</span>;
}

function StudioFilters({ filters, onChange, tasks, employees }) {
  const clients = [...new Set(tasks.map((task) => task.clientName).filter(Boolean))];
  const events = [...new Set(tasks.map((task) => task.eventName).filter(Boolean))];

  return (
    <div className="studio-toolbar">
      <label>
        <span>Status</span>
        <select value={filters.status} onChange={(event) => onChange({ ...filters, status: event.target.value })}>
          <option value="">All statuses</option>
          {statuses.map((status) => <option key={status} value={status}>{formatLabel(status)}</option>)}
        </select>
      </label>
      <label>
        <span>Employee</span>
        <select value={filters.assignedTo} onChange={(event) => onChange({ ...filters, assignedTo: event.target.value })}>
          <option value="">All employees</option>
          {employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}
        </select>
      </label>
      <label>
        <span>Priority</span>
        <select value={filters.priority} onChange={(event) => onChange({ ...filters, priority: event.target.value })}>
          <option value="">All priorities</option>
          {priorities.map((priority) => <option key={priority} value={priority}>{formatLabel(priority)}</option>)}
        </select>
      </label>
      <label>
        <span>Client</span>
        <select value={filters.clientName} onChange={(event) => onChange({ ...filters, clientName: event.target.value })}>
          <option value="">All clients</option>
          {clients.map((client) => <option key={client} value={client}>{client}</option>)}
        </select>
      </label>
      <label>
        <span>Event</span>
        <select value={filters.eventName} onChange={(event) => onChange({ ...filters, eventName: event.target.value })}>
          <option value="">All events</option>
          {events.map((eventName) => <option key={eventName} value={eventName}>{eventName}</option>)}
        </select>
      </label>
    </div>
  );
}

function filterTasks(tasks, filters) {
  return tasks.filter((task) => (
    (!filters.status || task.status === filters.status)
    && (!filters.assignedTo || String(task.assignedTo || task.assigneeUserId) === String(filters.assignedTo))
    && (!filters.priority || task.priority === filters.priority)
    && (!filters.clientName || task.clientName === filters.clientName)
    && (!filters.eventName || task.eventName === filters.eventName)
  ));
}

function AssignTaskPage({ employees, refresh }) {
  const [form, setForm] = useState({
    title: '',
    eventName: '',
    clientName: '',
    brief: '',
    description: '',
    assignedTo: employees[0]?.id || '',
    priority: 'medium',
    deadline: '',
    requiredOutputType: 'photos',
    notes: ''
  });
  const [files, setFiles] = useState([]);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!form.assignedTo && employees[0]?.id) setForm((current) => ({ ...current, assignedTo: employees[0].id }));
  }, [employees, form.assignedTo]);

  async function handleSubmit(event) {
    event.preventDefault();
    setSaving(true);
    setMessage('');

    try {
      const referenceFiles = await readFiles(files);
      await postPortalResource('studio-admin/tasks', { ...form, referenceFiles });
      setForm({
        title: '',
        eventName: '',
        clientName: '',
        brief: '',
        description: '',
        assignedTo: employees[0]?.id || '',
        priority: 'medium',
        deadline: '',
        requiredOutputType: 'photos',
        notes: ''
      });
      setFiles([]);
      setMessage('Task assigned successfully.');
      refresh();
    } catch (error) {
      setMessage(error.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="studio-form portal-panel" onSubmit={handleSubmit}>
      <div className="studio-form__grid">
        <label>
          <span>Task title</span>
          <input required value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} />
        </label>
        <label>
          <span>Event name</span>
          <input required value={form.eventName} onChange={(event) => setForm({ ...form, eventName: event.target.value })} />
        </label>
        <label>
          <span>Client/company name</span>
          <input required value={form.clientName} onChange={(event) => setForm({ ...form, clientName: event.target.value })} />
        </label>
        <label>
          <span>Quick brief</span>
          <input value={form.brief} onChange={(event) => setForm({ ...form, brief: event.target.value })} placeholder="Hero shortlist for social reel delivery" />
        </label>
        <label>
          <span>Assign to employee</span>
          <select required value={form.assignedTo} onChange={(event) => setForm({ ...form, assignedTo: event.target.value })}>
            <option value="">Select employee</option>
            {employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}
          </select>
        </label>
        <label>
          <span>Priority</span>
          <select value={form.priority} onChange={(event) => setForm({ ...form, priority: event.target.value })}>
            {priorities.map((priority) => <option key={priority} value={priority}>{formatLabel(priority)}</option>)}
          </select>
        </label>
        <label>
          <span>Deadline</span>
          <input type="date" value={form.deadline} onChange={(event) => setForm({ ...form, deadline: event.target.value })} />
        </label>
        <label>
          <span>Required output type</span>
          <select value={form.requiredOutputType} onChange={(event) => setForm({ ...form, requiredOutputType: event.target.value })}>
            {outputTypes.map((type) => <option key={type} value={type}>{formatLabel(type)}</option>)}
          </select>
        </label>
        <label>
          <span>Optional reference files</span>
          <input type="file" multiple onChange={(event) => setFiles(event.target.files)} />
        </label>
      </div>
      <label>
        <span>Task description</span>
        <textarea required value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} />
      </label>
      <label>
        <span>Notes</span>
        <textarea value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} />
      </label>
      <div className="studio-actions">
        <button className="primary-button" type="submit" disabled={saving}>{saving ? 'Assigning...' : 'Submit task'}</button>
        {message ? <span>{message}</span> : null}
      </div>
    </form>
  );
}

function TeamTasksPage({ tasks, employees, refresh }) {
  const [filters, setFilters] = useState({ status: '', assignedTo: '', priority: '', clientName: '', eventName: '' });
  const [selectedTask, setSelectedTask] = useState(null);
  const rows = filterTasks(tasks, filters);
  const summaryCards = [
    ['Assigned', rows.filter((task) => ['assigned', 'pending'].includes(task.status)).length],
    ['In Progress', rows.filter((task) => task.status === 'in_progress').length],
    ['Review Queue', rows.filter((task) => task.status === 'ready_for_review').length],
    ['Tracked Hours', formatDuration(rows.reduce((sum, task) => sum + Number(task.trackedSeconds || 0), 0))]
  ];

  async function requestUpdate(task) {
    await patchPortalResource(`studio-admin/tasks/${task.id}`, {
      status: 'changes_requested',
      notes: `${task.notes || ''}\nUpdate requested by Studio Admin.`.trim()
    });
    refresh();
  }

  return (
    <div className="studio-workspace">
      <StudioFilters filters={filters} onChange={setFilters} tasks={tasks} employees={employees} />
      <div className="portal-card-grid studio-employee-summary">
        {summaryCards.map(([label, value]) => (
          <article key={label} className="portal-card">
            <span>{label}</span>
            <strong>{value}</strong>
          </article>
        ))}
      </div>
      <div className="portal-table-wrap">
        <table className="portal-table studio-table">
          <thead>
            <tr>
              <th>Task</th>
              <th>Event</th>
              <th>Client</th>
              <th>Assigned</th>
              <th>Status</th>
              <th>Progress</th>
              <th>Tracked</th>
              <th>Priority</th>
              <th>Deadline</th>
              <th>Version</th>
              <th>Updated</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((task) => (
              <tr key={task.id}>
                <td><strong>{task.title}</strong></td>
                <td>{task.eventName || '-'}</td>
                <td>{task.clientName || '-'}</td>
                <td>{task.assignedEmployee}</td>
                <td><StudioStatusBadge value={task.status} /></td>
                <td>{task.progressPercentage || 0}%</td>
                <td>{formatDuration(task.trackedSeconds || 0)}</td>
                <td>{formatLabel(task.priority)}</td>
                <td>{formatDate(task.deadline)}</td>
                <td>{task.currentVersionLabel}</td>
                <td>{formatDate(task.latestUpdate)}</td>
                <td>
                  <div className="studio-row-actions">
                    <button type="button" onClick={() => setSelectedTask(task)}>View</button>
                    <button type="button" onClick={() => setSelectedTask(task)}>Edit</button>
                    <button type="button" onClick={() => setSelectedTask(task)}>Reassign</button>
                    <button type="button" onClick={() => requestUpdate(task)}>Request Update</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {selectedTask ? <TaskDetail task={selectedTask} employees={employees} refresh={refresh} onClose={() => setSelectedTask(null)} /> : null}
    </div>
  );
}

function TaskDetail({ task, employees, refresh, onClose }) {
  const [form, setForm] = useState({ ...task });
  const [versionFiles, setVersionFiles] = useState([]);
  const [versionNotes, setVersionNotes] = useState('');

  async function saveTask() {
    await patchPortalResource(`studio-admin/tasks/${task.id}`, form);
    refresh();
  }

  async function submitVersion(event) {
    event.preventDefault();
    const files = await readFiles(versionFiles);
    await postPortalResource(`studio-admin/tasks/${task.id}/versions`, { files, notes: versionNotes, status: 'ready_for_review' });
    setVersionFiles([]);
    setVersionNotes('');
    refresh();
  }

  return (
    <section className="studio-drawer portal-panel">
      <div className="studio-drawer__header">
        <div>
          <p className="eyebrow">Task detail</p>
          <h3>{task.title}</h3>
        </div>
        <button type="button" className="text-button" onClick={onClose}>Close</button>
      </div>
      <div className="studio-form__grid">
        <label>
          <span>Title</span>
          <input value={form.title || ''} onChange={(event) => setForm({ ...form, title: event.target.value })} />
        </label>
        <label>
          <span>Brief</span>
          <input value={form.brief || ''} onChange={(event) => setForm({ ...form, brief: event.target.value })} />
        </label>
        <label>
          <span>Assigned employee</span>
          <select value={form.assignedTo || ''} onChange={(event) => setForm({ ...form, assignedTo: event.target.value })}>
            {employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}
          </select>
        </label>
        <label>
          <span>Status</span>
          <select value={form.status || 'assigned'} onChange={(event) => setForm({ ...form, status: event.target.value })}>
            {statuses.map((status) => <option key={status} value={status}>{formatLabel(status)}</option>)}
          </select>
        </label>
        <label>
          <span>Progress</span>
          <input type="number" min="0" max="100" value={form.progressPercentage || 0} onChange={(event) => setForm({ ...form, progressPercentage: event.target.value })} />
        </label>
      </div>
      <div className="studio-task-detail-grid">
        <div className="portal-card">
          <span>Tracked Time</span>
          <strong>{formatDuration(task.trackedSeconds || 0)}</strong>
          <p>{task.isTimerRunning ? 'Timer currently running' : 'Timer not running'}</p>
        </div>
        <div className="portal-card">
          <span>Started</span>
          <strong>{task.startedAt ? formatDate(task.startedAt) : 'Not started'}</strong>
          <p>{task.completedAt ? `Completed ${formatDate(task.completedAt)}` : 'Still active'}</p>
        </div>
      </div>
      <button className="primary-button" type="button" onClick={saveTask}>Save task</button>
      <div className="studio-version-list">
        {task.versions.length ? task.versions.map((version) => (
          <article key={version.id} className="studio-version-card">
            <strong>{version.versionLabel}</strong>
            <StudioStatusBadge value={version.status} />
            <span>{version.isLatest ? 'Latest Version' : ''}</span>
            <span>{version.isFinal ? 'Final Approved Version' : ''}</span>
          </article>
        )) : <EmptyState title="No versions yet" message="Submitted versions will appear here without replacing old media." />}
      </div>
      <form className="studio-mini-form" onSubmit={submitVersion}>
        <label>
          <span>Add submitted version files</span>
          <input type="file" multiple onChange={(event) => setVersionFiles(event.target.files)} />
        </label>
        <label>
          <span>Version notes</span>
          <textarea value={versionNotes} onChange={(event) => setVersionNotes(event.target.value)} />
        </label>
        <button className="primary-button" type="submit">Create version</button>
      </form>
    </section>
  );
}

function ReassignTasksPage({ tasks, employees, refresh }) {
  const [taskId, setTaskId] = useState(tasks[0]?.id || '');
  const [assignedTo, setAssignedTo] = useState('');
  const [reason, setReason] = useState('');
  const task = tasks.find((item) => String(item.id) === String(taskId));

  async function submit(event) {
    event.preventDefault();
    await patchPortalResource(`studio-admin/tasks/${taskId}/reassign`, { assignedTo, reason });
    setReason('');
    refresh();
  }

  return (
    <form className="studio-form portal-panel" onSubmit={submit}>
      <div className="studio-form__grid">
        <label>
          <span>Select task</span>
          <select value={taskId} onChange={(event) => setTaskId(event.target.value)}>
            {tasks.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
          </select>
        </label>
        <label>
          <span>Current assigned employee</span>
          <input readOnly value={task?.assignedEmployee || ''} />
        </label>
        <label>
          <span>New employee</span>
          <select required value={assignedTo} onChange={(event) => setAssignedTo(event.target.value)}>
            <option value="">Select employee</option>
            {employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}
          </select>
        </label>
      </div>
      <label>
        <span>Reassignment reason</span>
        <textarea required value={reason} onChange={(event) => setReason(event.target.value)} />
      </label>
      <button className="primary-button" type="submit">Reassign task</button>
    </form>
  );
}

function StudioMediaLibraryPage() {
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    getPortalResource('studio-admin/media-library')
      .then((response) => setItems(response.data))
      .catch((requestError) => setError(requestError.message));
  }, []);

  if (error) return <EmptyState title="Unable to load media library" message={error} />;
  if (!items) return <LoadingState label="Loading media library" />;
  if (!items.length) return <EmptyState title="No approved media yet" message="Approved and final version files will appear here grouped by client, event, task, and version." />;

  return (
    <div className="studio-media-grid">
      {items.map((item) => (
        <article key={item.id} className="studio-media-card">
          <div className="studio-media-card__preview">{String(item.fileType || '').startsWith('image/') && item.fileUrl ? <img src={item.fileUrl} alt="" /> : <span>{item.fileType || 'file'}</span>}</div>
          <strong>{item.fileName}</strong>
          <span>{item.clientName} / {item.eventName}</span>
          <span>{item.taskTitle} / {item.versionLabel}</span>
          <div className="studio-actions">
            <StudioStatusBadge value={item.status} />
            {item.isFinal ? <span className="studio-chip studio-chip--completed">Final</span> : null}
          </div>
          <div className="studio-row-actions">
            <a href={item.fileUrl} target="_blank" rel="noreferrer">View version</a>
            <a href={item.fileUrl} download={item.fileName}>Download file</a>
          </div>
        </article>
      ))}
    </div>
  );
}

function StudioProgressPage({ employees }) {
  const [overview, setOverview] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    getPortalResource('studio-admin/progress')
      .then((response) => setOverview(response.data))
      .catch((requestError) => setError(requestError.message));
  }, []);

  if (error) return <EmptyState title="Unable to load progress" message={error} />;
  if (!overview) return <LoadingState label="Loading studio progress" />;

  const cards = [
    ['Total tasks', overview.total],
    ['Pending tasks', overview.pending],
    ['In progress tasks', overview.inProgress],
    ['Ready for review', overview.readyForReview],
    ['Completed tasks', overview.completed],
    ['Overdue tasks', overview.overdue]
  ];

  return (
    <div className="studio-workspace">
      <div className="portal-card-grid">
        {cards.map(([label, value]) => (
          <article key={label} className="portal-card">
            <span>{label}</span>
            <strong>{value}</strong>
          </article>
        ))}
      </div>
      <TeamTasksPage tasks={overview.tasks} employees={employees} refresh={() => {}} />
    </div>
  );
}

function ReviewReadyMediaPage({ refresh }) {
  const [items, setItems] = useState(null);
  const [comments, setComments] = useState({});
  const [error, setError] = useState('');

  const load = () => getPortalResource('studio-admin/review-ready')
    .then((response) => setItems(response.data))
    .catch((requestError) => setError(requestError.message));

  useEffect(() => {
    load();
  }, []);

  async function act(taskId, versionId, action) {
    await patchPortalResource(`studio-admin/tasks/${taskId}/versions/${versionId}/review`, {
      action,
      reviewComment: comments[versionId] || ''
    });
    await load();
    refresh();
  }

  if (error) return <EmptyState title="Unable to load review queue" message={error} />;
  if (!items) return <LoadingState label="Loading review ready media" />;
  if (!items.length) return <EmptyState title="Nothing ready for review" message="Versions marked ready for review will appear here." />;

  return (
    <div className="studio-review-list">
      {items.map((version) => (
        <article key={version.id} className="portal-panel">
          <div className="studio-drawer__header">
            <div>
              <p className="eyebrow">{version.task.clientName} / {version.task.eventName}</p>
              <h3>{version.task.title} / {version.versionLabel}</h3>
            </div>
            <StudioStatusBadge value={version.status} />
          </div>
          <div className="studio-version-list">
            {version.files.map((file) => (
              <a key={file.id} className="studio-version-card" href={file.fileUrl} target="_blank" rel="noreferrer">
                <strong>{file.fileName}</strong>
                <span>{file.fileType}</span>
              </a>
            ))}
          </div>
          <label>
            <span>Review comment</span>
            <textarea value={comments[version.id] || ''} onChange={(event) => setComments({ ...comments, [version.id]: event.target.value })} />
          </label>
          <div className="studio-actions">
            <button type="button" onClick={() => act(version.taskId, version.id, 'approve')}>Approve version</button>
            <button type="button" onClick={() => act(version.taskId, version.id, 'reject')}>Reject version</button>
            <button type="button" onClick={() => act(version.taskId, version.id, 'changes')}>Request changes</button>
            <button className="primary-button" type="button" onClick={() => act(version.taskId, version.id, 'final')}>Mark final</button>
          </div>
        </article>
      ))}
    </div>
  );
}

function ActivityLogsPage({ tasks, employees }) {
  const [logs, setLogs] = useState(null);
  const [filters, setFilters] = useState({ taskId: '', userId: '', action: '', date: '' });
  const [error, setError] = useState('');

  useEffect(() => {
    getPortalResource('studio-admin/activity-logs')
      .then((response) => setLogs(response.data))
      .catch((requestError) => setError(requestError.message));
  }, []);

  const actions = [...new Set((logs || []).map((log) => log.action))];
  const rows = (logs || []).filter((log) => (
    (!filters.taskId || String(log.taskId) === String(filters.taskId))
    && (!filters.userId || String(log.userId) === String(filters.userId))
    && (!filters.action || log.action === filters.action)
    && (!filters.date || String(log.createdAt || '').startsWith(filters.date))
  ));

  if (error) return <EmptyState title="Unable to load activity logs" message={error} />;
  if (!logs) return <LoadingState label="Loading activity logs" />;

  return (
    <div className="studio-workspace">
      <div className="studio-toolbar">
        <label>
          <span>Task</span>
          <select value={filters.taskId} onChange={(event) => setFilters({ ...filters, taskId: event.target.value })}>
            <option value="">All tasks</option>
            {tasks.map((task) => <option key={task.id} value={task.id}>{task.title}</option>)}
          </select>
        </label>
        <label>
          <span>User</span>
          <select value={filters.userId} onChange={(event) => setFilters({ ...filters, userId: event.target.value })}>
            <option value="">All users</option>
            {employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}
          </select>
        </label>
        <label>
          <span>Action</span>
          <select value={filters.action} onChange={(event) => setFilters({ ...filters, action: event.target.value })}>
            <option value="">All actions</option>
            {actions.map((action) => <option key={action} value={action}>{action}</option>)}
          </select>
        </label>
        <label>
          <span>Date</span>
          <input type="date" value={filters.date} onChange={(event) => setFilters({ ...filters, date: event.target.value })} />
        </label>
      </div>
      <div className="portal-table-wrap">
        <table className="portal-table">
          <thead>
            <tr>
              <th>Action</th>
              <th>Description</th>
              <th>Task</th>
              <th>User</th>
              <th>Date/time</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((log) => (
              <tr key={log.id}>
                <td>{log.action}</td>
                <td>{log.description}</td>
                <td>{log.taskTitle}</td>
                <td>{log.userName}</td>
                <td>{new Date(log.createdAt).toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function StudioAdminPage({ slug, title, config }) {
  const { tasks, employees, loading, error, refresh } = useStudioAdminData();
  const subtitle = useMemo(() => `${tasks.length} studio tasks / ${employees.length} studio users`, [tasks.length, employees.length]);

  if (loading) return <LoadingState label={`Loading ${title}`} />;
  if (error) return <EmptyState title="Studio Admin data error" message={error} />;

  const pages = {
    'assign-task': <AssignTaskPage employees={employees} refresh={refresh} />,
    'team-tasks': <TeamTasksPage tasks={tasks} employees={employees} refresh={refresh} />,
    reassign: <ReassignTasksPage tasks={tasks} employees={employees} refresh={refresh} />,
    media: <StudioMediaLibraryPage />,
    progress: <StudioProgressPage employees={employees} />,
    'review-ready': <ReviewReadyMediaPage refresh={refresh} />,
    logs: <ActivityLogsPage tasks={tasks} employees={employees} />
  };

  return (
    <section className="portal-page studio-admin-page">
      <div className="portal-page__intro portal-page__intro--glass">
        <p className="eyebrow">{config.title}</p>
        <h2>{title}</h2>
        <span className="studio-muted">{subtitle}</span>
      </div>
      {pages[slug] || <EmptyState title="Studio Admin page unavailable" message="This workspace is not configured yet." />}
    </section>
  );
}
