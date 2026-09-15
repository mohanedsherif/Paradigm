import { useTranslation } from 'react-i18next';

export function EventFormModal({
  open,
  editing,
  form,
  users,
  clients = [],
  projectEvents = [],
  saving,
  supportsTaskCreation,
  onChange,
  onClose,
  onSubmit,
}) {
  const { t } = useTranslation();
  if (!open) return null;
  return (
    <div className="calendar-dialog-layer" role="presentation" onMouseDown={onClose}>
      <section className="calendar-event-form-modal" role="dialog" aria-modal="true" aria-label={editing ? t('calendar.form.ariaEdit') : t('calendar.form.ariaCreate')} onMouseDown={(event) => event.stopPropagation()}>
        <header>
          <div><span>{editing ? t('calendar.form.editEventLabel') : t('calendar.form.newItemLabel')}</span><h3>{editing ? form.title || t('calendar.form.untitledEvent') : t('calendar.form.addToCalendar')}</h3></div>
          <button type="button" onClick={onClose} aria-label={t('calendar.form.close')}>×</button>
        </header>
        <form onSubmit={onSubmit}>
          <input className="calendar-form-title" autoFocus value={form.title} onChange={(event) => onChange({ ...form, title: event.target.value })} placeholder={t('calendar.form.titlePlaceholder')} required />
          {!editing && supportsTaskCreation ? (
            <div className="calendar-form-tabs" role="tablist" aria-label={t('calendar.form.itemTypeAria')}>
              <button className={form.type === 'personal' ? 'active' : ''} type="button" onClick={() => onChange({ ...form, type: 'personal' })}>{t('calendar.form.tabs.event')}</button>
              <button className={form.type === 'task' ? 'active' : ''} type="button" onClick={() => onChange({ ...form, type: 'task' })}>{t('calendar.form.tabs.task')}</button>
            </div>
          ) : null}
          <div className="calendar-form-grid">
            <label><span>{t('calendar.form.fields.starts')}</span><input type="datetime-local" value={form.start} onChange={(event) => onChange({ ...form, start: event.target.value })} required /></label>
            <label><span>{t('calendar.form.fields.ends')}</span><input type="datetime-local" value={form.end} onChange={(event) => onChange({ ...form, end: event.target.value })} required /></label>
          </div>
          <label className="calendar-form-checkbox"><input type="checkbox" checked={form.allDay} onChange={(event) => onChange({ ...form, allDay: event.target.checked })} /><span>{t('calendar.form.allDay')}</span></label>
          <div className="calendar-form-grid">
            <label><span>{t('calendar.form.fields.type')}</span><select value={form.eventType} onChange={(event) => onChange({ ...form, eventType: event.target.value })}>
              <option value="EVENT">{t('calendar.form.eventTypes.event')}</option><option value="MEETING">{t('calendar.form.eventTypes.meeting')}</option><option value="DEADLINE">{t('calendar.form.eventTypes.deadline')}</option><option value="PERSONAL">{t('calendar.form.eventTypes.personal')}</option>
            </select></label>
            <label><span>{t('calendar.form.fields.repeat')}</span><select value={form.recurrence} onChange={(event) => onChange({ ...form, recurrence: event.target.value })}>
              <option value="none">{t('calendar.form.repeat.none')}</option><option value="daily">{t('calendar.form.repeat.daily')}</option><option value="weekly">{t('calendar.form.repeat.weekly')}</option><option value="monthly">{t('calendar.form.repeat.monthly')}</option><option value="yearly">{t('calendar.form.repeat.yearly')}</option>
            </select></label>
          </div>
          <div className="calendar-form-grid">
            <label><span>{t('calendar.form.fields.location')}</span><input value={form.location} onChange={(event) => onChange({ ...form, location: event.target.value })} placeholder={t('calendar.form.locationPlaceholder')} /></label>
            <label><span>{t('calendar.form.fields.reminder')}</span><select value={form.reminderMinutes} onChange={(event) => onChange({ ...form, reminderMinutes: event.target.value })}>
              <option value="">{t('calendar.reminder.none')}</option><option value="0">{t('calendar.reminder.atEventTime')}</option><option value="5">{t('calendar.reminder.min5')}</option><option value="10">{t('calendar.reminder.min10')}</option><option value="30">{t('calendar.reminder.min30')}</option><option value="60">{t('calendar.reminder.hour1')}</option><option value="1440">{t('calendar.reminder.day1')}</option>
            </select></label>
          </div>
          {users.length ? <label><span>{t('calendar.form.fields.owner')}</span><select value={form.assigneeUserId} onChange={(event) => onChange({ ...form, assigneeUserId: event.target.value })}>
            <option value="">{t('calendar.form.myCalendar')}</option>{users.map((user) => <option key={user.id} value={user.id}>{user.name}</option>)}
          </select></label> : null}
          {form.type === 'task' && clients.length ? (
            <div className="calendar-form-grid">
              <label><span>{t('calendar.form.fields.client')}</span><select value={form.clientId} onChange={(event) => onChange({ ...form, clientId: event.target.value, eventId: '' })} required>
                <option value="">{t('calendar.form.chooseClient')}</option>{clients.map((client) => <option key={client.id} value={client.id}>{client.name || client.companyName || client.id}</option>)}
              </select></label>
              <label><span>{t('calendar.form.fields.relatedEvent')}</span><select value={form.eventId} onChange={(event) => onChange({ ...form, eventId: event.target.value })}>
                <option value="">{t('calendar.form.noRelatedEvent')}</option>{projectEvents.filter((event) => !form.clientId || String(event.clientId || event.client_id) === String(form.clientId)).map((event) => <option key={event.id} value={event.id}>{event.name || event.title || event.id}</option>)}
              </select></label>
            </div>
          ) : null}
          {form.type === 'task' ? (
            <div className="calendar-form-grid">
              <label><span>{t('calendar.form.fields.priority')}</span><select value={form.priority} onChange={(event) => onChange({ ...form, priority: event.target.value })}>
                <option value="low">{t('calendar.form.priorityOptions.low')}</option><option value="medium">{t('calendar.form.priorityOptions.medium')}</option><option value="high">{t('calendar.form.priorityOptions.high')}</option><option value="urgent">{t('calendar.form.priorityOptions.urgent')}</option>
              </select></label>
              <label><span>{t('calendar.form.fields.taskType')}</span><select value={form.taskType} onChange={(event) => onChange({ ...form, taskType: event.target.value })}>
                <option value="other">{t('calendar.form.taskTypeOptions.other')}</option><option value="client_follow_up">{t('calendar.form.taskTypeOptions.clientFollowUp')}</option><option value="event_coordination">{t('calendar.form.taskTypeOptions.eventCoordination')}</option><option value="proposal">{t('calendar.form.taskTypeOptions.proposal')}</option>
              </select></label>
            </div>
          ) : null}
          <label><span>{t('calendar.form.fields.description')}</span><textarea value={form.note} onChange={(event) => onChange({ ...form, note: event.target.value })} placeholder={t('calendar.form.descriptionPlaceholder')} /></label>
          <footer>
            <button type="button" onClick={onClose}>{t('calendar.form.cancel')}</button>
            <button className="primary-button" type="submit" disabled={saving}>{saving ? t('calendar.form.saving') : editing ? t('calendar.form.saveChanges') : t('calendar.form.save')}</button>
          </footer>
        </form>
      </section>
    </div>
  );
}
