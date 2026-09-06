import { formatEventRange, formatReminder } from './calendarUtils.js';

export function EventDialog({
  event,
  locale,
  canDelete,
  onClose,
  onEdit,
  onDelete,
  onToggleComplete,
  onOpenTask,
  onCopyLink,
}) {
  if (!event) return null;
  return (
    <div className="calendar-dialog-layer" role="presentation" onMouseDown={onClose}>
      <section className="calendar-event-popover" role="dialog" aria-modal="true" aria-label={`${event.title} details`} onMouseDown={(click) => click.stopPropagation()}>
        <div className="calendar-event-popover__header">
          <span className={`calendar-event-dot calendar-event-dot--${event.category}`} />
          <div><h3>{event.title}</h3><p>{formatEventRange(event, locale)}</p></div>
          <button type="button" onClick={onClose} aria-label="Close event details">×</button>
        </div>
        <dl>
          <div><dt>Owner</dt><dd>{event.assignee?.name || 'My calendar'}</dd></div>
          {event.raw?.location ? <div><dt>Location</dt><dd>{event.raw.location}</dd></div> : null}
          {event.source === 'personal' ? <div><dt>Reminder</dt><dd>{formatReminder(event.reminderMinutes ?? event.raw?.reminder_minutes ?? event.raw?.reminderMinutes)}</dd></div> : null}
          {event.status ? <div><dt>Status</dt><dd>{String(event.status).replaceAll('_', ' ')}</dd></div> : null}
          {event.description ? <div><dt>Details</dt><dd>{event.description}</dd></div> : null}
        </dl>
        <div className="calendar-event-popover__actions">
          {event.source === 'personal' ? <button type="button" onClick={onEdit}>Edit</button> : null}
          {['personal', 'todo'].includes(event.source) ? <button type="button" onClick={onToggleComplete}>{event.completed ? 'Reopen' : 'Mark complete'}</button> : null}
          {event.source === 'task' ? <button type="button" onClick={onOpenTask}>Open task</button> : null}
          <button type="button" onClick={onCopyLink}>Copy link</button>
          {canDelete ? <button className="danger" type="button" onClick={onDelete}>Delete</button> : null}
        </div>
      </section>
    </div>
  );
}

