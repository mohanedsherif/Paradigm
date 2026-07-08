import { useEffect, useMemo, useState } from 'react';
import { roleLabels } from '@departments/registry.js';
import { getPortalResource, patchPortalResource, postPortalResource } from '../services/api.js';
import { EmptyState } from '../components/shared/EmptyState.jsx';
import { LoadingState } from '../components/shared/LoadingState.jsx';

const priorities = ['low', 'medium', 'high', 'urgent'];
const statuses = ['pending', 'assigned', 'in_progress', 'ready_for_review', 'changes_requested', 'approved', 'completed', 'cancelled'];
const outputTypes = ['photos', 'video', 'reel', 'proposal media', 'design', 'other'];

function formatLabel(value) {
  return String(value || '').replaceAll('_', ' ') || 'None';
}

function formatStatusLabel(value) {
  if (value === 'completed') return 'Done';
  return formatLabel(value);
}

function formatDate(value) {
  if (!value) return 'No deadline';
  return new Date(value).toLocaleDateString();
}

function formatDateTime(value) {
  if (!value) return 'No activity yet';
  return new Date(value).toLocaleString();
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
  return <span className={`studio-chip studio-chip--${String(value || '').replaceAll('_', '-')}`}>{formatStatusLabel(value)}</span>;
}

function formatDeadlineStateLabel(value) {
  const labels = {
    finished_before_deadline: 'Finished before deadline',
    finished_after_deadline: 'Finished after deadline',
    overdue_open: 'Open after deadline',
    within_deadline: 'Within deadline',
    no_deadline: 'No deadline'
  };
  return labels[value] || formatLabel(value);
}

function DeadlineStateBadge({ value }) {
  return <span className={`studio-chip studio-chip--deadline-${String(value || '').replaceAll('_', '-')}`}>{formatDeadlineStateLabel(value)}</span>;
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
          {statuses.map((status) => <option key={status} value={status}>{formatStatusLabel(status)}</option>)}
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
  const [selectedTaskId, setSelectedTaskId] = useState(null);
  const [selectedTask, setSelectedTask] = useState(null);
  const [selectedMode, setSelectedMode] = useState('view');
  const [loadingTask, setLoadingTask] = useState(false);
  const rows = filterTasks(tasks, filters);
  const summaryCards = [
    ['Assigned', rows.filter((task) => ['assigned', 'pending'].includes(task.status)).length],
    ['In Progress', rows.filter((task) => task.status === 'in_progress').length],
    ['Review Queue', rows.filter((task) => task.status === 'ready_for_review').length],
    ['Tracked Hours', formatDuration(rows.reduce((sum, task) => sum + Number(task.trackedSeconds || 0), 0))]
  ];

  useEffect(() => {
    if (!selectedTaskId) {
      setSelectedTask(null);
      return;
    }

    let cancelled = false;
    setLoadingTask(true);

    getPortalResource(`studio-admin/tasks/${selectedTaskId}`)
      .then((response) => {
        if (!cancelled) setSelectedTask(response.data || null);
      })
      .finally(() => {
        if (!cancelled) setLoadingTask(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedTaskId, tasks]);

  function openTask(taskId, mode = 'view') {
    setSelectedTaskId(taskId);
    setSelectedMode(mode);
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
                    <button type="button" onClick={() => openTask(task.id, 'view')}>View</button>
                    <button type="button" onClick={() => openTask(task.id, 'edit')}>Edit</button>
                    <button type="button" onClick={() => openTask(task.id, 'reassign')}>Reassign</button>
                    <button type="button" onClick={() => openTask(task.id, 'request-update')}>Request Update</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {loadingTask ? <LoadingState label="Loading task detail" /> : null}
      {selectedTask ? (
        <TaskDetail
          task={selectedTask}
          employees={employees}
          refresh={refresh}
          mode={selectedMode}
          onRefreshTask={openTask}
          onClose={() => {
            setSelectedTaskId(null);
            setSelectedTask(null);
            setSelectedMode('view');
          }}
        />
      ) : null}
    </div>
  );
}

function TaskDetail({ task, employees, refresh, mode, onRefreshTask, onClose }) {
  const [form, setForm] = useState({ ...task });
  const [versionFiles, setVersionFiles] = useState([]);
  const [versionNotes, setVersionNotes] = useState('');
  const [reassignReason, setReassignReason] = useState('');
  const [updateReason, setUpdateReason] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    setForm({ ...task });
    setReassignReason('');
    setUpdateReason('');
    setMessage('');
  }, [task]);

  const currentAssigneeId = String(task.assignedTo || task.assigneeUserId || '');
  const reassignOptions = employees.filter((employee) => String(employee.id) !== currentAssigneeId);
  const selectedEmployee = employees.find((employee) => String(employee.id) === String(form.assignedTo));
  const canSubmitReassign = Boolean(form.assignedTo) && String(form.assignedTo) !== currentAssigneeId;

  useEffect(() => {
    if (mode !== 'reassign') return;

    const nextAssignedTo = reassignOptions.find((employee) => String(employee.id) === String(form.assignedTo))
      ? String(form.assignedTo)
      : String(reassignOptions[0]?.id || '');

    setForm((current) => (String(current.assignedTo || '') === nextAssignedTo ? current : { ...current, assignedTo: nextAssignedTo }));
  }, [form.assignedTo, mode, reassignOptions]);

  async function saveTask() {
    await patchPortalResource(`studio-admin/tasks/${task.id}`, {
      ...form,
      status: form.status === 'completed' ? 'completed' : 'assigned'
    });
    await refresh();
    await onRefreshTask(task.id, 'edit');
    setMessage('Task edited and sent again to employee.');
  }

  async function submitVersion(event) {
    event.preventDefault();
    const files = await readFiles(versionFiles);
    await postPortalResource(`studio-admin/tasks/${task.id}/versions`, { files, notes: versionNotes, status: 'ready_for_review' });
    setVersionFiles([]);
    setVersionNotes('');
    await refresh();
    await onRefreshTask(task.id, mode);
  }

  async function submitReassign(event) {
    event.preventDefault();
    await patchPortalResource(`studio-admin/tasks/${task.id}/reassign`, {
      assignedTo: form.assignedTo,
      reason: reassignReason.trim()
    });
    await refresh();
    await onRefreshTask(task.id, 'reassign');
    setMessage('Task reassigned with weak-point note.');
    setReassignReason('');
  }

  async function submitRequestUpdate(event) {
    event.preventDefault();
    await patchPortalResource(`studio-admin/tasks/${task.id}`, {
      status: 'changes_requested',
      notes: `${form.notes || ''}\nWeak point / update request: ${updateReason.trim()}`.trim()
    });
    await refresh();
    await onRefreshTask(task.id, 'request-update');
    setMessage('Update request sent back to employee.');
    setUpdateReason('');
  }

  const readOnly = mode === 'view';
  const isEditMode = mode === 'edit';
  const isReassignMode = mode === 'reassign';
  const isRequestUpdateMode = mode === 'request-update';

  const summaryCards = (
    <div className="studio-task-detail-grid">
      <div className="portal-card">
        <span>Status</span>
        <strong>{formatStatusLabel(task.status)}</strong>
        <p>{task.currentVersionLabel}</p>
      </div>
      <div className="portal-card">
        <span>Tracked Time</span>
        <strong>{formatDuration(task.trackedSeconds || 0)}</strong>
        <p>{task.isTimerRunning ? 'Timer currently running' : 'Timer not running'}</p>
      </div>
      <div className="portal-card">
        <span>Started</span>
        <strong>{task.startedAt ? formatDate(task.startedAt) : 'Not started'}</strong>
        <p>{task.completedAt ? `Done ${formatDate(task.completedAt)}` : 'Still active'}</p>
      </div>
      <div className="portal-card">
        <span>Assigned</span>
        <strong>{task.assignedEmployee || 'Unassigned'}</strong>
        <p>{task.clientName && task.eventName ? `${task.clientName} / ${task.eventName}` : task.clientName || task.eventName || 'No client or event'}</p>
      </div>
    </div>
  );

  return (
    <section className="studio-drawer portal-panel">
      <div className="studio-drawer__header">
        <div>
          <p className="eyebrow">
            {mode === 'view' ? 'Request details' : null}
            {mode === 'edit' ? 'Edit request' : null}
            {mode === 'reassign' ? 'Reassign task' : null}
            {mode === 'request-update' ? 'Request employee update' : null}
          </p>
          <h3>{task.title}</h3>
        </div>
        <button type="button" className="text-button" onClick={onClose}>Close</button>
      </div>
      {summaryCards}
      {readOnly ? (
        <>
          <div className="studio-form__grid">
            <label>
              <span>Title</span>
              <input readOnly value={form.title || ''} />
            </label>
            <label>
              <span>Brief</span>
              <input readOnly value={form.brief || ''} />
            </label>
            <label>
              <span>Event</span>
              <input readOnly value={form.eventName || ''} />
            </label>
            <label>
              <span>Client</span>
              <input readOnly value={form.clientName || ''} />
            </label>
            <label>
              <span>Priority</span>
              <input readOnly value={formatLabel(form.priority)} />
            </label>
            <label>
              <span>Deadline</span>
              <input readOnly value={formatDate(form.deadline)} />
            </label>
          </div>
          <label>
            <span>Description</span>
            <textarea readOnly value={form.description || ''} />
          </label>
          <label>
            <span>Notes</span>
            <textarea readOnly value={form.notes || ''} />
          </label>
        </>
      ) : null}
      {isEditMode ? (
        <>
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
              <span>Event</span>
              <input value={form.eventName || ''} onChange={(event) => setForm({ ...form, eventName: event.target.value })} />
            </label>
            <label>
              <span>Client</span>
              <input value={form.clientName || ''} onChange={(event) => setForm({ ...form, clientName: event.target.value })} />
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
                {statuses.map((status) => <option key={status} value={status}>{formatStatusLabel(status)}</option>)}
              </select>
            </label>
            <label>
              <span>Progress</span>
              <input type="number" min="0" max="100" value={form.progressPercentage || 0} onChange={(event) => setForm({ ...form, progressPercentage: event.target.value })} />
            </label>
            <label>
              <span>Priority</span>
              <select value={form.priority || 'medium'} onChange={(event) => setForm({ ...form, priority: event.target.value })}>
                {priorities.map((priority) => <option key={priority} value={priority}>{formatLabel(priority)}</option>)}
              </select>
            </label>
            <label>
              <span>Deadline</span>
              <input type="date" value={form.deadline || ''} onChange={(event) => setForm({ ...form, deadline: event.target.value })} />
            </label>
          </div>
          <label>
            <span>Description</span>
            <textarea value={form.description || ''} onChange={(event) => setForm({ ...form, description: event.target.value })} />
          </label>
          <label>
            <span>Notes</span>
            <textarea value={form.notes || ''} onChange={(event) => setForm({ ...form, notes: event.target.value })} />
          </label>
        </>
      ) : null}
      {isEditMode ? <button className="primary-button" type="button" onClick={saveTask}>Save and send again</button> : null}
      {isReassignMode ? (
        <form className="studio-mini-form" onSubmit={submitReassign}>
          <div className="studio-form__grid">
            <label>
              <span>Current employee</span>
              <input readOnly value={task.assignedEmployee || 'Unassigned'} />
            </label>
            <label>
              <span>New employee</span>
              <select value={form.assignedTo || ''} onChange={(event) => setForm({ ...form, assignedTo: event.target.value })}>
                {!reassignOptions.length ? <option value="">No other studio employee available</option> : null}
                {reassignOptions.map((employee) => <option key={employee.id} value={employee.id}>{employee.name} ({roleLabels[employee.role] || formatLabel(employee.role)})</option>)}
              </select>
            </label>
            <label>
              <span>Current status</span>
              <input readOnly value={formatStatusLabel(task.status)} />
            </label>
            <label>
              <span>New assignee role</span>
              <input readOnly value={selectedEmployee ? `${formatLabel(selectedEmployee.department)} / ${roleLabels[selectedEmployee.role] || formatLabel(selectedEmployee.role)}` : 'No reassignment target available'} />
            </label>
          </div>
          <label>
            <span>Weak point / why reassign?</span>
            <textarea required value={reassignReason} onChange={(event) => setReassignReason(event.target.value)} placeholder="Tell what is the weak point and why another employee should continue this task." />
          </label>
          <button className="primary-button" type="submit" disabled={!canSubmitReassign}>Confirm reassign</button>
        </form>
      ) : null}
      {isRequestUpdateMode ? (
        <form className="studio-mini-form" onSubmit={submitRequestUpdate}>
          <div className="studio-form__grid">
            <label>
              <span>Employee</span>
              <input readOnly value={task.assignedEmployee || 'Unassigned'} />
            </label>
            <label>
              <span>Status to send back</span>
              <input readOnly value="Changes Requested" />
            </label>
          </div>
          <label>
            <span>What should the employee fix?</span>
            <textarea required value={updateReason} onChange={(event) => setUpdateReason(event.target.value)} placeholder="Explain the weak point and what should be updated, then send it back again to the employee." />
          </label>
          <button className="primary-button" type="submit">Send update request</button>
        </form>
      ) : null}
      {message ? <span>{message}</span> : null}
      {!isReassignMode && !isRequestUpdateMode ? (
        <>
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
        </>
      ) : null}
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

  const report = overview.report || {};
  const employeeStats = Array.isArray(overview.employeeStats) ? overview.employeeStats : [];
  const attentionTasks = Array.isArray(overview.attentionTasks) ? overview.attentionTasks : [];
  const recentFinishedTasks = Array.isArray(overview.recentFinishedTasks) ? overview.recentFinishedTasks : [];
  const deadlineReport = Array.isArray(overview.deadlineReport) ? overview.deadlineReport : [];
  const taskHoursReport = Array.isArray(overview.taskHoursReport) ? overview.taskHoursReport : [];
  const tasks = Array.isArray(overview.tasks) ? overview.tasks : [];
  const deadlineBreakdown = report.deadlineBreakdown || {};

  const cards = [
    ['Total tasks', overview.total ?? 0],
    ['Pending tasks', overview.pending ?? 0],
    ['In progress tasks', overview.inProgress ?? 0],
    ['Ready for review', overview.readyForReview ?? 0],
    ['Done tasks', overview.completed ?? 0],
    ['Overdue tasks', overview.overdue ?? 0]
  ];

  const managementCards = [
    ['Active employees', overview.activeEmployees ?? 0],
    ['Tracked time', formatDuration(overview.totalTrackedSeconds ?? 0)],
    ['Done this week', overview.doneThisWeek ?? 0],
    ['Completion rate', `${overview.completionRate ?? 0}%`],
    ['Avg hours per task', formatDuration(report.avgHoursPerTask ?? 0)],
    ['Avg hours per done task', formatDuration(report.avgHoursPerCompletedTask ?? 0)]
  ];

  const spotlightEmployees = employeeStats.slice(0, 3);

  return (
    <div className="studio-workspace">
      <section className="portal-panel studio-progress-hero">
        <div>
          <p className="eyebrow">Management dashboard</p>
          <h3>Studio team performance</h3>
          <p className="studio-muted">Track workload, deadline discipline, tracked hours, and employee output from one place.</p>
        </div>
        <div className="studio-progress-hero__stats">
          <article className="portal-card">
            <span>Top performer</span>
            <strong>{report.topPerformer?.name || 'No activity yet'}</strong>
            <p>{report.topPerformer ? `${report.topPerformer.completedTasks ?? 0} done / ${formatDuration(report.topPerformer.trackedSeconds ?? 0)} tracked` : 'No completed work yet.'}</p>
          </article>
          <article className="portal-card">
            <span>Most workload</span>
            <strong>{report.busiestEmployee?.name || 'No workload yet'}</strong>
            <p>{report.busiestEmployee ? `${report.busiestEmployee.openTasks ?? 0} open tasks / ${formatDuration(report.busiestEmployee.trackedSeconds ?? 0)} tracked` : 'No active assignments yet.'}</p>
          </article>
          <article className="portal-card">
            <span>Needs attention</span>
            <strong>{report.needsAttention?.name || 'No blockers'}</strong>
            <p>{report.needsAttention ? `${report.needsAttention.overdueTasks ?? 0} overdue / ${report.needsAttention.changesRequestedTasks ?? 0} needs fixes` : 'No employee currently blocked.'}</p>
          </article>
        </div>
      </section>

      <div className="portal-card-grid studio-progress-cards">
        {cards.map(([label, value]) => (
          <article key={label} className="portal-card">
            <span>{label}</span>
            <strong>{value}</strong>
          </article>
        ))}
      </div>

      <div className="portal-card-grid studio-progress-cards studio-progress-cards--management">
        {managementCards.map(([label, value]) => (
          <article key={label} className="portal-card">
            <span>{label}</span>
            <strong>{value}</strong>
          </article>
        ))}
      </div>

      <div className="portal-card-grid studio-progress-split">
        <article className="portal-panel">
          <div className="studio-drawer__header">
            <div>
              <p className="eyebrow">Deadline discipline</p>
              <h3>Finished before vs after deadline</h3>
            </div>
          </div>
          <div className="portal-card-grid studio-progress-cards">
            <article className="portal-card">
              <span>Finished before deadline</span>
              <strong>{deadlineBreakdown.finishedBeforeDeadline ?? 0}</strong>
            </article>
            <article className="portal-card">
              <span>Finished after deadline</span>
              <strong>{deadlineBreakdown.finishedAfterDeadline ?? 0}</strong>
            </article>
            <article className="portal-card">
              <span>Tasks without deadline</span>
              <strong>{deadlineBreakdown.withoutDeadline ?? 0}</strong>
            </article>
            <article className="portal-card">
              <span>Open after deadline</span>
              <strong>{deadlineBreakdown.overdueOpen ?? 0}</strong>
            </article>
          </div>
        </article>

        <article className="portal-panel">
          <div className="studio-drawer__header">
            <div>
              <p className="eyebrow">Team workload</p>
              <h3>Most active employees</h3>
            </div>
          </div>
          <div className="studio-progress-leaderboard">
            {spotlightEmployees.length ? spotlightEmployees.map((employee, index) => (
              <article key={employee.id} className="studio-progress-leaderboard__item">
                <div className="studio-progress-leaderboard__title">
                  <span>#{index + 1}</span>
                  <strong>{employee.name}</strong>
                </div>
                <div className="studio-progress-leaderboard__meta">
                  <span>{employee.openTasks} open</span>
                  <span>{formatDuration(employee.trackedSeconds)} tracked</span>
                  <span>{employee.averageProgress}% progress</span>
                </div>
                <div className="studio-progress-bar">
                  <span style={{ width: `${employee.averageProgress || 0}%` }} />
                </div>
              </article>
            )) : <EmptyState title="No team workload yet" message="Assign tasks to start measuring employee activity." />}
          </div>
        </article>
      </div>

      <section className="portal-panel">
        <div className="studio-drawer__header">
          <div>
            <p className="eyebrow">Employee tracking</p>
            <h3>Who is working on what and how well</h3>
          </div>
        </div>
        <div className="portal-table-wrap">
          <table className="portal-table studio-table">
            <thead>
              <tr>
                <th>Employee</th>
                <th>Role</th>
                <th>Open</th>
                <th>In progress</th>
                <th>Review</th>
                <th>Fixes</th>
                <th>Done</th>
                <th>Overdue</th>
                <th>Tracked</th>
                <th>Avg hours/task</th>
                <th>Progress</th>
                <th>Before deadline</th>
                <th>After deadline</th>
                <th>Last activity</th>
                <th>Latest finished</th>
              </tr>
            </thead>
            <tbody>
              {employeeStats.length ? employeeStats.map((employee) => (
                <tr key={employee.id}>
                  <td>
                    <strong>{employee.name}</strong>
                  </td>
                  <td>{roleLabels[employee.role] || formatLabel(employee.role)}</td>
                  <td>{employee.openTasks}</td>
                  <td>{employee.inProgressTasks}</td>
                  <td>{employee.readyForReviewTasks}</td>
                  <td>{employee.changesRequestedTasks}</td>
                  <td>{employee.completedTasks}</td>
                  <td>{employee.overdueTasks}</td>
                  <td>{formatDuration(employee.trackedSeconds)}</td>
                  <td>{formatDuration(employee.averageTaskHours || 0)}</td>
                  <td>{employee.averageProgress}%</td>
                  <td>{employee.doneBeforeDeadline ?? 0}</td>
                  <td>{employee.doneAfterDeadline ?? 0}</td>
                  <td>{formatDateTime(employee.lastActivityAt)}</td>
                  <td>{employee.latestCompletedTaskTitle || 'Nothing finished yet'}</td>
                </tr>
              )) : (
                <tr>
                  <td colSpan="15">No employee tracking data yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <div className="portal-card-grid studio-progress-split">
        <article className="portal-panel">
          <div className="studio-drawer__header">
            <div>
              <p className="eyebrow">Task hours report</p>
              <h3>Most worked tasks and hours per task</h3>
            </div>
          </div>
          <div className="portal-table-wrap">
            <table className="portal-table studio-table">
              <thead>
                <tr>
                  <th>Task</th>
                  <th>Employee</th>
                  <th>Status</th>
                  <th>Tracked</th>
                  <th>Avg effort signal</th>
                  <th>Progress</th>
                  <th>Deadline state</th>
                </tr>
              </thead>
              <tbody>
                {taskHoursReport.length ? taskHoursReport.map((task) => (
                  <tr key={task.id}>
                    <td><strong>{task.title}</strong></td>
                    <td>{task.assignedEmployee}</td>
                    <td><StudioStatusBadge value={task.status} /></td>
                    <td>{formatDuration(task.trackedSeconds)}</td>
                    <td>{task.trackedSeconds > 3600 ? 'Heavy task' : task.trackedSeconds > 900 ? 'Medium task' : 'Light task'}</td>
                    <td>{task.progressPercentage || 0}%</td>
                    <td><DeadlineStateBadge value={task.deadlineState} /></td>
                  </tr>
                )) : (
                  <tr>
                    <td colSpan="7">No task time data yet.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </article>

        <article className="portal-panel">
          <div className="studio-drawer__header">
            <div>
              <p className="eyebrow">Deadline control</p>
              <h3>Which tasks beat or missed their deadline</h3>
            </div>
          </div>
          <div className="portal-table-wrap">
            <table className="portal-table studio-table">
              <thead>
                <tr>
                  <th>Task</th>
                  <th>Employee</th>
                  <th>Status</th>
                  <th>Deadline</th>
                  <th>Finished</th>
                  <th>Tracked</th>
                  <th>Deadline state</th>
                </tr>
              </thead>
              <tbody>
                {deadlineReport.length ? deadlineReport.map((task) => (
                  <tr key={task.id}>
                    <td><strong>{task.title}</strong></td>
                    <td>{task.assignedEmployee}</td>
                    <td><StudioStatusBadge value={task.status} /></td>
                    <td>{formatDate(task.deadline)}</td>
                    <td>{formatDateTime(task.completedAt)}</td>
                    <td>{formatDuration(task.trackedSeconds)}</td>
                    <td><DeadlineStateBadge value={task.deadlineState} /></td>
                  </tr>
                )) : (
                  <tr>
                    <td colSpan="6">No deadline report data yet.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </article>
      </div>

      <div className="portal-card-grid studio-progress-split">
        <article className="portal-panel">
          <div className="studio-drawer__header">
            <div>
              <p className="eyebrow">Attention queue</p>
              <h3>Tasks that need admin focus</h3>
            </div>
          </div>
          <div className="portal-table-wrap">
            <table className="portal-table studio-table">
              <thead>
                <tr>
                  <th>Task</th>
                  <th>Employee</th>
                  <th>Status</th>
                  <th>Reason</th>
                  <th>Deadline</th>
                  <th>Tracked</th>
                  <th>Progress</th>
                  <th>Updated</th>
                </tr>
              </thead>
              <tbody>
                {attentionTasks.length ? attentionTasks.map((task) => (
                  <tr key={task.id}>
                    <td><strong>{task.title}</strong></td>
                    <td>{task.assignedEmployee}</td>
                    <td><StudioStatusBadge value={task.status} /></td>
                    <td>{task.reason}</td>
                    <td>{formatDate(task.deadline)}</td>
                    <td>{formatDuration(task.trackedSeconds)}</td>
                    <td>{task.progressPercentage || 0}%</td>
                    <td>{formatDateTime(task.latestUpdate)}</td>
                  </tr>
                )) : (
                  <tr>
                    <td colSpan="8">No tasks need attention right now.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </article>

        <article className="portal-panel">
          <div className="studio-drawer__header">
            <div>
              <p className="eyebrow">Finished report</p>
              <h3>Recently done tasks</h3>
            </div>
          </div>
          <div className="portal-table-wrap">
            <table className="portal-table studio-table">
              <thead>
                <tr>
                  <th>Task</th>
                  <th>Employee</th>
                  <th>Client / event</th>
                  <th>Finished</th>
                  <th>Tracked</th>
                  <th>Version</th>
                </tr>
              </thead>
              <tbody>
                {recentFinishedTasks.length ? recentFinishedTasks.map((task) => (
                  <tr key={task.id}>
                    <td><strong>{task.title}</strong></td>
                    <td>{task.assignedEmployee}</td>
                    <td>{task.clientName} / {task.eventName}</td>
                    <td>{formatDateTime(task.completedAt)}</td>
                    <td>{formatDuration(task.trackedSeconds)}</td>
                    <td>{task.currentVersionLabel}</td>
                  </tr>
                )) : (
                  <tr>
                    <td colSpan="6">No finished tasks yet.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </article>
      </div>

      <section className="portal-panel">
        <div className="studio-drawer__header">
          <div>
            <p className="eyebrow">Operations board</p>
            <h3>All studio tasks</h3>
          </div>
        </div>
        <TeamTasksPage tasks={tasks} employees={employees} refresh={() => {}} />
      </section>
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
