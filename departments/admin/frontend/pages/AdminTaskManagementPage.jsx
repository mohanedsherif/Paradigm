import { useEffect, useMemo, useState } from 'react';
import { getPortalResource, patchPortalResource, postPortalResource } from '@shared/services/api.js';
import { EmptyState } from '@shared/components/shared/EmptyState.jsx';
import { LoadingState } from '@shared/components/shared/LoadingState.jsx';

const priorities = ['low', 'medium', 'high'];
const statuses = ['open', 'in_progress', 'completed'];

function formatLabel(value) {
  return String(value || '').replaceAll('_', ' ').replace(/\b\w/g, (char) => char.toUpperCase()) || '-';
}

function formatDate(value) {
  return value ? String(value).slice(0, 10) : '-';
}

function createEmptyForm(assigneeUserId = '') {
  return {
    title: '',
    description: '',
    assigneeUserId,
    priority: 'medium',
    status: 'open',
    dueDate: ''
  };
}

export function AdminTaskManagementPage() {
  const [users, setUsers] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [editingTaskId, setEditingTaskId] = useState(null);
  const [form, setForm] = useState(createEmptyForm());

  const employees = useMemo(
    () => users
      .filter((user) => !user.disabled && user.role !== 'super_admin')
      .sort((left, right) => String(left.name || '').localeCompare(String(right.name || ''))),
    [users]
  );

  const employeeMap = useMemo(
    () => Object.fromEntries(employees.map((employee) => [String(employee.id), employee])),
    [employees]
  );

  const taskRows = useMemo(
    () => [...tasks]
      .map((task) => {
        const assignee = employeeMap[String(task.assigneeUserId)];
        const creator = users.find((user) => String(user.id) === String(task.createdByUserId));
        return {
          ...task,
          assigneeName: assignee?.name || task.assigneeRole || 'Unassigned',
          assigneeRoleLabel: assignee?.role || task.assigneeRole || '-',
          creatorName: creator?.name || creator?.email || 'System'
        };
      })
      .sort((left, right) => String(right.created_at || '').localeCompare(String(left.created_at || ''))),
    [employeeMap, tasks, users]
  );

  const summary = useMemo(() => ({
    total: taskRows.length,
    open: taskRows.filter((task) => task.status === 'open').length,
    inProgress: taskRows.filter((task) => task.status === 'in_progress').length,
    completed: taskRows.filter((task) => task.status === 'completed').length
  }), [taskRows]);

  useEffect(() => {
    if (!form.assigneeUserId && employees[0]?.id) {
      setForm((current) => ({ ...current, assigneeUserId: String(employees[0].id) }));
    }
  }, [employees, form.assigneeUserId]);

  useEffect(() => {
    loadData();
  }, []);

  async function loadData() {
    setLoading(true);
    setError('');

    try {
      const [usersResponse, tasksResponse] = await Promise.all([
        getPortalResource('admin/users'),
        getPortalResource('admin/tasks')
      ]);
      setUsers(usersResponse.data || []);
      setTasks(tasksResponse.data || []);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }

  function beginEdit(task) {
    setEditingTaskId(task.id);
    setMessage('');
    setForm({
      title: task.title || '',
      description: task.description || '',
      assigneeUserId: String(task.assigneeUserId || ''),
      priority: task.priority || 'medium',
      status: task.status || 'open',
      dueDate: task.dueDate || ''
    });
  }

  function resetForm() {
    setEditingTaskId(null);
    setForm(createEmptyForm(employees[0]?.id ? String(employees[0].id) : ''));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setSaving(true);
    setError('');
    setMessage('');

    try {
      if (editingTaskId) {
        await patchPortalResource(`admin/tasks/${editingTaskId}`, form);
        setMessage('Task updated and reassigned successfully.');
      } else {
        await postPortalResource('admin/tasks', form);
        setMessage('Task assigned successfully.');
      }

      resetForm();
      await loadData();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <LoadingState label="Loading task management" />;
  if (error && !tasks.length && !users.length) return <EmptyState title="Unable to load task management" message={error} />;
  if (!employees.length) return <EmptyState title="No employees available" message="Create an active employee account first, then you can assign tasks here." />;

  return (
    <section className="portal-page">
      <div className="portal-page__intro portal-page__intro--glass">
        <p className="eyebrow">Admin Workflow</p>
        <h2>Task Management</h2>
      </div>

      <section className="portal-card-grid studio-employee-summary">
        <article className="portal-card"><span>Total tasks</span><strong>{summary.total}</strong></article>
        <article className="portal-card"><span>Open</span><strong>{summary.open}</strong></article>
        <article className="portal-card"><span>In progress</span><strong>{summary.inProgress}</strong></article>
        <article className="portal-card"><span>Completed</span><strong>{summary.completed}</strong></article>
      </section>

      <form className="portal-panel admin-task-form" onSubmit={handleSubmit}>
        <div className="portal-section-heading">
          <div>
            <p className="eyebrow">{editingTaskId ? 'Edit Existing Task' : 'Create New Task'}</p>
            <h3>{editingTaskId ? 'Update or reassign task' : 'Assign task to employee'}</h3>
          </div>
          {editingTaskId ? <button className="secondary-button" type="button" onClick={resetForm}>Cancel Edit</button> : null}
        </div>

        <div className="role-form-grid">
          <label>
            <span>Task title</span>
            <input required value={form.title} onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))} />
          </label>
          <label>
            <span>Assign to</span>
            <select required value={form.assigneeUserId} onChange={(event) => setForm((current) => ({ ...current, assigneeUserId: event.target.value }))}>
              <option value="">Select employee</option>
              {employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name} ({formatLabel(employee.role)})</option>)}
            </select>
          </label>
          <label>
            <span>Priority</span>
            <select value={form.priority} onChange={(event) => setForm((current) => ({ ...current, priority: event.target.value }))}>
              {priorities.map((priority) => <option key={priority} value={priority}>{formatLabel(priority)}</option>)}
            </select>
          </label>
          <label>
            <span>Status</span>
            <select value={form.status} onChange={(event) => setForm((current) => ({ ...current, status: event.target.value }))}>
              {statuses.map((status) => <option key={status} value={status}>{formatLabel(status)}</option>)}
            </select>
          </label>
          <label>
            <span>Due date</span>
            <input type="date" value={form.dueDate} onChange={(event) => setForm((current) => ({ ...current, dueDate: event.target.value }))} />
          </label>
          <label className="admin-task-assignee-meta">
            <span>Department / role</span>
            <input
              readOnly
              value={form.assigneeUserId ? `${formatLabel(employeeMap[form.assigneeUserId]?.department)} / ${formatLabel(employeeMap[form.assigneeUserId]?.role)}` : ''}
            />
          </label>
        </div>

        <label className="admin-task-notes">
          <span>Task description</span>
          <textarea
            rows={4}
            value={form.description}
            onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))}
            placeholder="Write what Mohaned needs to do, deliver, or review."
          />
        </label>

        <div className="admin-task-form__footer">
          <button className="primary-button" type="submit" disabled={saving}>{saving ? 'Saving...' : editingTaskId ? 'Save Task' : 'Assign Task'}</button>
          {message ? <p className="admin-task-feedback admin-task-feedback--success">{message}</p> : null}
          {error ? <p className="admin-task-feedback admin-task-feedback--error">{error}</p> : null}
        </div>
      </form>

      <section className="portal-panel">
        <div className="portal-section-heading">
          <div>
            <p className="eyebrow">Assigned Tasks</p>
            <h3>All employee tasks</h3>
          </div>
        </div>

        {!taskRows.length ? (
          <EmptyState title="No tasks assigned yet" message="Use the form above to create the first employee task." />
        ) : (
          <div className="role-table-shell">
            <table className="role-table">
              <thead>
                <tr>
                  <th>Task</th>
                  <th>Employee</th>
                  <th>Department</th>
                  <th>Status</th>
                  <th>Priority</th>
                  <th>Due</th>
                  <th>Created By</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {taskRows.map((task) => (
                  <tr key={task.id}>
                    <td>
                      <div className="table-wrap">
                        <strong>{task.title}</strong>
                        <div className="admin-task-table-note">{task.description || 'No description provided.'}</div>
                      </div>
                    </td>
                    <td>{task.assigneeName}</td>
                    <td>{formatLabel(task.department)}</td>
                    <td><span className={`role-status ${task.status === 'completed' ? '' : ''}`}>{formatLabel(task.status)}</span></td>
                    <td>{formatLabel(task.priority)}</td>
                    <td>{formatDate(task.dueDate)}</td>
                    <td>{task.creatorName}</td>
                    <td>
                      <div className="role-actions">
                        <button type="button" onClick={() => beginEdit(task)}>Edit / Reassign</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </section>
  );
}
