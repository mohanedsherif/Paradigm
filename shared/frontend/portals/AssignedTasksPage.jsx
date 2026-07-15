import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DataTable } from '../components/shared/DataTable.jsx';
import { EmptyState } from '../components/shared/EmptyState.jsx';
import { LoadingState } from '../components/shared/LoadingState.jsx';
import { getPortalResource } from '../services/api.js';

function normalizeTranslationKey(value) {
  return String(value || '').trim().toLowerCase().replaceAll(' ', '_').replaceAll('-', '_');
}

function formatEnumLabel(t, group, value) {
  if (!value) return '—';
  return t(`assignedTasks.enums.${group}.${normalizeTranslationKey(value)}`, {
    defaultValue: String(value).replaceAll('_', ' ')
  });
}

function formatDate(value, locale) {
  if (!value) return '—';
  const plainDate = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value));
  const date = plainDate
    ? new Date(Number(plainDate[1]), Number(plainDate[2]) - 1, Number(plainDate[3]))
    : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat(locale).format(date);
}

export function AssignedTasksPage({ title, endpoint }) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage || i18n.language;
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
      statusLabel: formatEnumLabel(t, 'status', task.status),
      priorityLabel: formatEnumLabel(t, 'priority', task.priority),
      dueDateLabel: formatDate(task.dueDate, locale),
      departmentLabel: formatEnumLabel(t, 'department', task.department)
    })),
    [locale, t, tasks]
  );

  const columns = useMemo(() => [
    { key: 'title', label: t('assignedTasks.columns.task') },
    {
      key: 'description',
      label: t('assignedTasks.columns.description'),
      render: (task) => <span className="table-wrap">{task.description || '—'}</span>
    },
    { key: 'statusLabel', label: t('assignedTasks.columns.status') },
    { key: 'priorityLabel', label: t('assignedTasks.columns.priority') },
    { key: 'dueDateLabel', label: t('assignedTasks.columns.dueDate') },
    { key: 'departmentLabel', label: t('assignedTasks.columns.department') }
  ], [t]);

  if (loading) return <LoadingState label={t('assignedTasks.loading', { title })} />;
  if (error) return <EmptyState title={t('assignedTasks.loadError')} message={error} />;

  return (
    <section className="portal-page">
      <div className="portal-page__intro portal-page__intro--glass">
        <p className="eyebrow">{t('assignedTasks.eyebrow')}</p>
        <h2>{t('assignedTasks.title', { defaultValue: title })}</h2>
      </div>

      <section className="portal-card-grid studio-employee-summary">
        <article className="portal-card"><span>{t('assignedTasks.summary.total')}</span><strong>{new Intl.NumberFormat(locale).format(summary.total)}</strong></article>
        <article className="portal-card"><span>{t('assignedTasks.summary.open')}</span><strong>{new Intl.NumberFormat(locale).format(summary.open)}</strong></article>
        <article className="portal-card"><span>{t('assignedTasks.summary.inProgress')}</span><strong>{new Intl.NumberFormat(locale).format(summary.inProgress)}</strong></article>
        <article className="portal-card"><span>{t('assignedTasks.summary.completed')}</span><strong>{new Intl.NumberFormat(locale).format(summary.completed)}</strong></article>
      </section>

      <section className="portal-panel">
        {!rows.length ? (
          <EmptyState title={t('assignedTasks.empty.title')} message={t('assignedTasks.empty.message')} />
        ) : (
          <DataTable columns={columns} rows={rows} />
        )}
      </section>
    </section>
  );
}
