import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getPortalResource, patchPortalResource, postPortalResource } from '@shared/services/api.js';
import { EmptyState } from '@shared/components/shared/EmptyState.jsx';
import { LoadingState } from '@shared/components/shared/LoadingState.jsx';

const priorities = ['low', 'medium', 'high'];
const statuses = ['open', 'in_progress', 'completed'];

function roleLabel(value, t) {
  return t(`admin.enums.roles.${value}`, { defaultValue: value || t('admin.common.notAvailable') });
}

function departmentLabel(value, t) {
  return t(`admin.enums.departments.${value}`, { defaultValue: value || t('admin.common.notAvailable') });
}

const taskErrorKeys = {
  'Selected employee was not found.': 'admin.tasks.errors.employeeNotFound',
  'Selected employee is disabled and cannot receive tasks.': 'admin.tasks.errors.employeeDisabled',
  'Please choose an employee for this task.': 'admin.tasks.errors.assigneeRequired',
  'Task not found.': 'admin.tasks.errors.taskNotFound'
};

function taskErrorKey(error, fallbackKey) {
  return taskErrorKeys[error?.message] || fallbackKey;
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
  const { t, i18n } = useTranslation();
  const [users, setUsers] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [editingTaskId, setEditingTaskId] = useState(null);
  const [form, setForm] = useState(createEmptyForm());

  const collator = useMemo(() => new Intl.Collator(i18n.resolvedLanguage || i18n.language), [i18n.language, i18n.resolvedLanguage]);
  const numberFormatter = useMemo(() => new Intl.NumberFormat(i18n.resolvedLanguage || i18n.language), [i18n.language, i18n.resolvedLanguage]);
  const dateFormatter = useMemo(() => new Intl.DateTimeFormat(i18n.resolvedLanguage || i18n.language, {
    dateStyle: 'medium'
  }), [i18n.language, i18n.resolvedLanguage]);

  function formatDate(value) {
    if (!value) return t('admin.common.notAvailable');
    const date = new Date(String(value).length === 10 ? `${value}T00:00:00` : value);
    return Number.isNaN(date.getTime()) ? value : dateFormatter.format(date);
  }

  const employees = useMemo(
    () => users
      .filter((user) => !user.disabled && user.role !== 'super_admin')
      .sort((left, right) => collator.compare(String(left.name || ''), String(right.name || ''))),
    [collator, users]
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
          assigneeName: assignee?.name || task.assigneeRole || null,
          assigneeRoleLabel: assignee?.role || task.assigneeRole || '-',
          creatorName: creator?.name || creator?.email || null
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
    } catch (_requestError) {
      setError('admin.tasks.errors.load');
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
        setMessage('admin.tasks.messages.updated');
      } else {
        await postPortalResource('admin/tasks', form);
        setMessage('admin.tasks.messages.assigned');
      }

      resetForm();
      await loadData();
    } catch (requestError) {
      setError(taskErrorKey(requestError, 'admin.tasks.errors.save'));
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <LoadingState label={t('admin.tasks.loading')} />;
  if (error && !tasks.length && !users.length) return <EmptyState title={t('admin.tasks.loadError')} message={t(error)} />;
  if (!employees.length) return <EmptyState title={t('admin.tasks.noEmployees.title')} message={t('admin.tasks.noEmployees.message')} />;

  return (
    <section className="portal-page">
      <div className="portal-page__intro portal-page__intro--glass">
        <p className="eyebrow">{t('admin.tasks.eyebrow')}</p>
        <h2>{t('admin.tasks.title')}</h2>
      </div>

      <section className="portal-card-grid studio-employee-summary" aria-label={t('admin.tasks.stats.summary')}>
        <article className="portal-card"><span>{t('admin.tasks.stats.total')}</span><strong>{numberFormatter.format(summary.total)}</strong></article>
        <article className="portal-card"><span>{t('admin.tasks.stats.open')}</span><strong>{numberFormatter.format(summary.open)}</strong></article>
        <article className="portal-card"><span>{t('admin.tasks.stats.inProgress')}</span><strong>{numberFormatter.format(summary.inProgress)}</strong></article>
        <article className="portal-card"><span>{t('admin.tasks.stats.completed')}</span><strong>{numberFormatter.format(summary.completed)}</strong></article>
      </section>

      <form className="portal-panel admin-task-form" onSubmit={handleSubmit}>
        <div className="portal-section-heading">
          <div>
            <p className="eyebrow">{t(editingTaskId ? 'admin.tasks.form.editEyebrow' : 'admin.tasks.form.createEyebrow')}</p>
            <h3>{t(editingTaskId ? 'admin.tasks.form.updateHeading' : 'admin.tasks.form.assignHeading')}</h3>
          </div>
          {editingTaskId ? <button className="secondary-button" type="button" onClick={resetForm}>{t('admin.tasks.form.cancelEdit')}</button> : null}
        </div>

        <div className="role-form-grid">
          <label>
            <span>{t('admin.tasks.form.title')}</span>
            <input required value={form.title} onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))} dir="auto" />
          </label>
          <label>
            <span>{t('admin.tasks.form.assignee')}</span>
            <select required value={form.assigneeUserId} onChange={(event) => setForm((current) => ({ ...current, assigneeUserId: event.target.value }))}>
              <option value="">{t('admin.tasks.form.selectEmployee')}</option>
              {employees.map((employee) => <option key={employee.id} value={employee.id}>{t('admin.tasks.form.employeeOption', { name: employee.name, role: roleLabel(employee.role, t) })}</option>)}
            </select>
          </label>
          <label>
            <span>{t('admin.tasks.form.priority')}</span>
            <select value={form.priority} onChange={(event) => setForm((current) => ({ ...current, priority: event.target.value }))}>
              {priorities.map((priority) => <option key={priority} value={priority}>{t(`admin.enums.priorities.${priority}`)}</option>)}
            </select>
          </label>
          <label>
            <span>{t('admin.tasks.form.status')}</span>
            <select value={form.status} onChange={(event) => setForm((current) => ({ ...current, status: event.target.value }))}>
              {statuses.map((status) => <option key={status} value={status}>{t(`admin.enums.statuses.${status}`)}</option>)}
            </select>
          </label>
          <label>
            <span>{t('admin.tasks.form.dueDate')}</span>
            <input type="date" value={form.dueDate} onChange={(event) => setForm((current) => ({ ...current, dueDate: event.target.value }))} dir="ltr" />
          </label>
          <label className="admin-task-assignee-meta">
            <span>{t('admin.tasks.form.departmentRole')}</span>
            <input
              readOnly
              value={form.assigneeUserId ? t('admin.tasks.form.departmentRoleValue', {
                department: departmentLabel(employeeMap[form.assigneeUserId]?.department, t),
                role: roleLabel(employeeMap[form.assigneeUserId]?.role, t)
              }) : ''}
              dir="auto"
            />
          </label>
        </div>

        <label className="admin-task-notes">
          <span>{t('admin.tasks.form.description')}</span>
          <textarea
            rows={4}
            value={form.description}
            onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))}
            placeholder={t('admin.tasks.form.descriptionPlaceholder')}
            dir="auto"
          />
        </label>

        <div className="admin-task-form__footer">
          <button className="primary-button" type="submit" disabled={saving}>{saving ? t('admin.common.saving') : t(editingTaskId ? 'admin.tasks.form.saveTask' : 'admin.tasks.form.assignTask')}</button>
          {message ? <p className="admin-task-feedback admin-task-feedback--success">{t(message)}</p> : null}
          {error ? <p className="admin-task-feedback admin-task-feedback--error">{t(error)}</p> : null}
        </div>
      </form>

      <section className="portal-panel">
        <div className="portal-section-heading">
          <div>
            <p className="eyebrow">{t('admin.tasks.list.eyebrow')}</p>
            <h3>{t('admin.tasks.list.title')}</h3>
          </div>
        </div>

        {!taskRows.length ? (
          <EmptyState title={t('admin.tasks.list.emptyTitle')} message={t('admin.tasks.list.emptyMessage')} />
        ) : (
          <div className="role-table-shell">
            <table className="role-table">
              <thead>
                <tr>
                  <th>{t('admin.tasks.list.columns.task')}</th>
                  <th>{t('admin.tasks.list.columns.employee')}</th>
                  <th>{t('admin.tasks.list.columns.department')}</th>
                  <th>{t('admin.tasks.list.columns.status')}</th>
                  <th>{t('admin.tasks.list.columns.priority')}</th>
                  <th>{t('admin.tasks.list.columns.due')}</th>
                  <th>{t('admin.tasks.list.columns.createdBy')}</th>
                  <th>{t('admin.tasks.list.columns.actions')}</th>
                </tr>
              </thead>
              <tbody>
                {taskRows.map((task) => (
                  <tr key={task.id}>
                    <td>
                      <div className="table-wrap">
                        <strong><bdi dir="auto">{task.title}</bdi></strong>
                        <div className="admin-task-table-note"><bdi dir="auto">{task.description || t('admin.tasks.list.noDescription')}</bdi></div>
                      </div>
                    </td>
                    <td><bdi dir="auto">{task.assigneeName || t('admin.tasks.list.unassigned')}</bdi></td>
                    <td>{departmentLabel(task.department, t)}</td>
                    <td><span className="role-status">{t(`admin.enums.statuses.${task.status}`, { defaultValue: task.status })}</span></td>
                    <td>{t(`admin.enums.priorities.${task.priority}`, { defaultValue: task.priority })}</td>
                    <td><bdi dir="auto">{formatDate(task.dueDate)}</bdi></td>
                    <td><bdi dir="auto">{task.creatorName || t('admin.tasks.list.system')}</bdi></td>
                    <td>
                      <div className="role-actions">
                        <button type="button" onClick={() => beginEdit(task)}>{t('admin.tasks.list.editReassign')}</button>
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
