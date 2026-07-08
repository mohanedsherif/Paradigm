import { useEffect, useMemo, useState } from 'react';
import { DataTable } from '../components/shared/DataTable.jsx';
import { EmptyState } from '../components/shared/EmptyState.jsx';
import { LoadingState } from '../components/shared/LoadingState.jsx';
import { getPortalResource } from '../services/api.js';

function formatLabel(value) {
  return String(value || '').replaceAll('_', ' ').replace(/\b\w/g, (char) => char.toUpperCase()) || '-';
}

function formatDate(value) {
  return value ? String(value).slice(0, 10) : '-';
}

export function AssignedTasksPage({ title, endpoint }) {
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');

    getPortalResource(endpoint)
      .then((response) => {
        if (!cancelled) setTasks(response.data || []);
      })
      .catch((requestError) => {
        if (!cancelled) setError(requestError.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [endpoint]);

  const summary = useMemo(() => ({
    total: tasks.length,
    open: tasks.filter((task) => task.status === 'open').length,
    inProgress: tasks.filter((task) => task.status === 'in_progress').length,
    completed: tasks.filter((task) => task.status === 'completed').length
  }), [tasks]);

  const rows = useMemo(
    () => tasks.map((task) => ({
      ...task,
      statusLabel: formatLabel(task.status),
      priorityLabel: formatLabel(task.priority),
      dueDateLabel: formatDate(task.dueDate),
      departmentLabel: formatLabel(task.department)
    })),
    [tasks]
  );

  const columns = useMemo(() => [
    { key: 'title', label: 'Task' },
    {
      key: 'description',
      label: 'Description',
      render: (task) => <span className="table-wrap">{task.description || '-'}</span>
    },
    { key: 'statusLabel', label: 'Status' },
    { key: 'priorityLabel', label: 'Priority' },
    { key: 'dueDateLabel', label: 'Due Date' },
    { key: 'departmentLabel', label: 'Department' }
  ], []);

  if (loading) return <LoadingState label={`Loading ${title}`} />;
  if (error) return <EmptyState title="Unable to load tasks" message={error} />;

  return (
    <section className="portal-page">
      <div className="portal-page__intro portal-page__intro--glass">
        <p className="eyebrow">Assigned Work</p>
        <h2>{title}</h2>
      </div>

      <section className="portal-card-grid studio-employee-summary">
        <article className="portal-card"><span>Total tasks</span><strong>{summary.total}</strong></article>
        <article className="portal-card"><span>Open</span><strong>{summary.open}</strong></article>
        <article className="portal-card"><span>In progress</span><strong>{summary.inProgress}</strong></article>
        <article className="portal-card"><span>Completed</span><strong>{summary.completed}</strong></article>
      </section>

      <section className="portal-panel">
        {!rows.length ? (
          <EmptyState title="No tasks assigned" message="When an admin assigns work to you, it will appear here." />
        ) : (
          <DataTable columns={columns} rows={rows} />
        )}
      </section>
    </section>
  );
}
