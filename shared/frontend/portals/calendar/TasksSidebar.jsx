import { useTranslation } from 'react-i18next';
import { formatEventRange } from './calendarUtils.js';

export function TasksSidebar({
  open,
  items,
  filter,
  quickFormOpen,
  quickTodo,
  locale,
  onFilter,
  onToggleQuickForm,
  onQuickTodoChange,
  onAdd,
  onToggle,
  onSelect,
}) {
  const { t } = useTranslation();
  const visibleItems = items.filter((item) => filter === 'all' || (filter === 'completed' ? item.completed : !item.completed));
  const activeCount = items.filter((item) => !item.completed).length;
  const emptyMessageKey = filter === 'active' ? 'calendar.tasks.emptyActive' : filter === 'completed' ? 'calendar.tasks.emptyCompleted' : 'calendar.tasks.emptyAll';
  return (
    <aside className={`calendar-tasks-sidebar ${open ? '' : 'calendar-tasks-sidebar--hidden'}`} aria-label={t('calendar.tasks.aria')}>
      <div className="calendar-tasks-header">
        <div><span>{t('calendar.tasks.title')}</span><strong>{t('calendar.tasks.activeCount', { count: activeCount })}</strong></div>
        <button type="button" onClick={onToggleQuickForm}>＋ {t('calendar.tasks.addTask')}</button>
      </div>
      <div className="calendar-task-filters" role="group" aria-label={t('calendar.tasks.filtersAria')}>
        {['all', 'active', 'completed'].map((value) => (
          <button type="button" key={value} className={filter === value ? 'active' : ''} onClick={() => onFilter(value)}>{t(`calendar.tasks.filters.${value}`)}</button>
        ))}
      </div>
      {quickFormOpen ? (
        <form className="calendar-quick-task" onSubmit={onAdd}>
          <input autoFocus value={quickTodo.title} onChange={(event) => onQuickTodoChange({ ...quickTodo, title: event.target.value })} placeholder={t('calendar.tasks.taskTitlePlaceholder')} required />
          <input type="datetime-local" value={quickTodo.start} onChange={(event) => onQuickTodoChange({ ...quickTodo, start: event.target.value })} required />
          <div>
            <button type="button" onClick={onToggleQuickForm}>{t('calendar.tasks.cancel')}</button>
            <button className="primary-button" type="submit">{t('calendar.tasks.add')}</button>
          </div>
        </form>
      ) : null}
      <div className="calendar-task-list">
        {!visibleItems.length ? <p className="calendar-empty-copy">{t(emptyMessageKey)}</p> : null}
        {visibleItems.map((item) => (
          <article className={item.completed ? 'is-complete' : ''} key={item.id}>
            {['todo', 'personal'].includes(item.source) ? (
              <button className="calendar-task-check" type="button" onClick={() => onToggle(item)} aria-label={t(item.completed ? 'calendar.tasks.reopenAria' : 'calendar.tasks.completeAria', { title: item.title })}>
                {item.completed ? '✓' : ''}
              </button>
            ) : <span className="calendar-task-check calendar-task-check--readonly" aria-hidden="true" />}
            <button className="calendar-task-copy" type="button" onClick={() => onSelect(item)}>
              <strong>{item.title}</strong>
              <span>{formatEventRange(item, locale, t)}</span>
              <small>{item.assignee?.name || t('calendar.tasks.unassigned')}</small>
            </button>
          </article>
        ))}
      </div>
    </aside>
  );
}
