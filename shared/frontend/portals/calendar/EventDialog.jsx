import { useTranslation } from 'react-i18next';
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
  const { t } = useTranslation();
  if (!event) return null;
  return (
    <div className="calendar-dialog-layer" role="presentation" onMouseDown={onClose}>
      <section className="calendar-event-popover" role="dialog" aria-modal="true" aria-label={t('calendar.dialog.detailsAria', { title: event.title })} onMouseDown={(click) => click.stopPropagation()}>
        <div className="calendar-event-popover__header">
          <span className={`calendar-event-dot calendar-event-dot--${event.category}`} />
          <div><h3>{event.title}</h3><p>{formatEventRange(event, locale, t)}</p></div>
          <button type="button" onClick={onClose} aria-label={t('calendar.dialog.close')}>×</button>
        </div>
        <dl>
          <div><dt>{t('calendar.dialog.fields.owner')}</dt><dd>{event.assignee?.name || t('calendar.form.myCalendar')}</dd></div>
          {event.raw?.location ? <div><dt>{t('calendar.dialog.fields.location')}</dt><dd>{event.raw.location}</dd></div> : null}
          {event.source === 'personal' ? <div><dt>{t('calendar.dialog.fields.reminder')}</dt><dd>{formatReminder(event.reminderMinutes ?? event.raw?.reminder_minutes ?? event.raw?.reminderMinutes, t)}</dd></div> : null}
          {event.status ? <div><dt>{t('calendar.dialog.fields.status')}</dt><dd>{String(event.status).replaceAll('_', ' ')}</dd></div> : null}
          {event.description ? <div><dt>{t('calendar.dialog.fields.details')}</dt><dd>{event.description}</dd></div> : null}
        </dl>
        <div className="calendar-event-popover__actions">
          {event.source === 'personal' ? <button type="button" onClick={onEdit}>{t('calendar.dialog.actions.edit')}</button> : null}
          {['personal', 'todo'].includes(event.source) ? <button type="button" onClick={onToggleComplete}>{event.completed ? t('calendar.dialog.actions.reopen') : t('calendar.dialog.actions.markComplete')}</button> : null}
          {event.source === 'task' ? <button type="button" onClick={onOpenTask}>{t('calendar.dialog.actions.openTask')}</button> : null}
          <button type="button" onClick={onCopyLink}>{t('calendar.dialog.actions.copyLink')}</button>
          {canDelete ? <button className="danger" type="button" onClick={onDelete}>{t('calendar.dialog.actions.delete')}</button> : null}
        </div>
      </section>
    </div>
  );
}
