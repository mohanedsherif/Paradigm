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
  const visibleItems = items.filter((item) => filter === 'all' || (filter === 'completed' ? item.completed : !item.completed));
  return (
    <aside className={`calendar-tasks-sidebar ${open ? '' : 'calendar-tasks-sidebar--hidden'}`} aria-label="Tasks">
      <div className="calendar-tasks-header">
        <div><span>Tasks</span><strong>{items.filter((item) => !item.completed).length} active</strong></div>
        <button type="button" onClick={onToggleQuickForm}>＋ Add task</button>
      </div>
      <div className="calendar-task-filters" role="group" aria-label="Task filters">
        {['all', 'active', 'completed'].map((value) => (
          <button type="button" key={value} className={filter === value ? 'active' : ''} onClick={() => onFilter(value)}>{value}</button>
        ))}
      </div>
      {quickFormOpen ? (
        <form className="calendar-quick-task" onSubmit={onAdd}>
          <input autoFocus value={quickTodo.title} onChange={(event) => onQuickTodoChange({ ...quickTodo, title: event.target.value })} placeholder="Task title" required />
          <input type="datetime-local" value={quickTodo.start} onChange={(event) => onQuickTodoChange({ ...quickTodo, start: event.target.value })} required />
          <div>
            <button type="button" onClick={onToggleQuickForm}>Cancel</button>
            <button className="primary-button" type="submit">Add</button>
          </div>
        </form>
      ) : null}
      <div className="calendar-task-list">
        {!visibleItems.length ? <p className="calendar-empty-copy">No {filter === 'all' ? '' : `${filter} `}tasks.</p> : null}
        {visibleItems.map((item) => (
          <article className={item.completed ? 'is-complete' : ''} key={item.id}>
            {['todo', 'personal'].includes(item.source) ? (
              <button className="calendar-task-check" type="button" onClick={() => onToggle(item)} aria-label={`${item.completed ? 'Reopen' : 'Complete'} ${item.title}`}>
                {item.completed ? '✓' : ''}
              </button>
            ) : <span className="calendar-task-check calendar-task-check--readonly" aria-hidden="true" />}
            <button className="calendar-task-copy" type="button" onClick={() => onSelect(item)}>
              <strong>{item.title}</strong>
              <span>{formatEventRange(item, locale)}</span>
              <small>{item.assignee?.name || 'Unassigned'}</small>
            </button>
          </article>
        ))}
      </div>
    </aside>
  );
}

