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
  if (!open) return null;
  return (
    <div className="calendar-dialog-layer" role="presentation" onMouseDown={onClose}>
      <section className="calendar-event-form-modal" role="dialog" aria-modal="true" aria-label={editing ? 'Edit event' : 'Create calendar item'} onMouseDown={(event) => event.stopPropagation()}>
        <header>
          <div><span>{editing ? 'Edit event' : 'New calendar item'}</span><h3>{editing ? form.title || 'Untitled event' : 'Add to calendar'}</h3></div>
          <button type="button" onClick={onClose} aria-label="Close event form">×</button>
        </header>
        <form onSubmit={onSubmit}>
          <input className="calendar-form-title" autoFocus value={form.title} onChange={(event) => onChange({ ...form, title: event.target.value })} placeholder="Add title" required />
          {!editing && supportsTaskCreation ? (
            <div className="calendar-form-tabs" role="tablist" aria-label="Calendar item type">
              <button className={form.type === 'personal' ? 'active' : ''} type="button" onClick={() => onChange({ ...form, type: 'personal' })}>Event</button>
              <button className={form.type === 'task' ? 'active' : ''} type="button" onClick={() => onChange({ ...form, type: 'task' })}>Task</button>
            </div>
          ) : null}
          <div className="calendar-form-grid">
            <label><span>Starts</span><input type="datetime-local" value={form.start} onChange={(event) => onChange({ ...form, start: event.target.value })} required /></label>
            <label><span>Ends</span><input type="datetime-local" value={form.end} onChange={(event) => onChange({ ...form, end: event.target.value })} required /></label>
          </div>
          <label className="calendar-form-checkbox"><input type="checkbox" checked={form.allDay} onChange={(event) => onChange({ ...form, allDay: event.target.checked })} /><span>All-day event</span></label>
          <div className="calendar-form-grid">
            <label><span>Type</span><select value={form.eventType} onChange={(event) => onChange({ ...form, eventType: event.target.value })}>
              <option value="EVENT">Event</option><option value="MEETING">Meeting</option><option value="DEADLINE">Deadline</option><option value="PERSONAL">Personal</option>
            </select></label>
            <label><span>Repeat</span><select value={form.recurrence} onChange={(event) => onChange({ ...form, recurrence: event.target.value })}>
              <option value="none">Does not repeat</option><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="yearly">Yearly</option>
            </select></label>
          </div>
          <div className="calendar-form-grid">
            <label><span>Location</span><input value={form.location} onChange={(event) => onChange({ ...form, location: event.target.value })} placeholder="Add location" /></label>
            <label><span>Reminder</span><select value={form.reminderMinutes} onChange={(event) => onChange({ ...form, reminderMinutes: event.target.value })}>
              <option value="">No reminder</option><option value="0">At event time</option><option value="5">5 minutes before</option><option value="10">10 minutes before</option><option value="30">30 minutes before</option><option value="60">1 hour before</option><option value="1440">1 day before</option>
            </select></label>
          </div>
          {users.length ? <label><span>Owner / assignee</span><select value={form.assigneeUserId} onChange={(event) => onChange({ ...form, assigneeUserId: event.target.value })}>
            <option value="">My calendar</option>{users.map((user) => <option key={user.id} value={user.id}>{user.name}</option>)}
          </select></label> : null}
          {form.type === 'task' && clients.length ? (
            <div className="calendar-form-grid">
              <label><span>Client</span><select value={form.clientId} onChange={(event) => onChange({ ...form, clientId: event.target.value, eventId: '' })} required>
                <option value="">Choose client</option>{clients.map((client) => <option key={client.id} value={client.id}>{client.name || client.companyName || client.id}</option>)}
              </select></label>
              <label><span>Related event</span><select value={form.eventId} onChange={(event) => onChange({ ...form, eventId: event.target.value })}>
                <option value="">No related event</option>{projectEvents.filter((event) => !form.clientId || String(event.clientId || event.client_id) === String(form.clientId)).map((event) => <option key={event.id} value={event.id}>{event.name || event.title || event.id}</option>)}
              </select></label>
            </div>
          ) : null}
          {form.type === 'task' ? (
            <div className="calendar-form-grid">
              <label><span>Priority</span><select value={form.priority} onChange={(event) => onChange({ ...form, priority: event.target.value })}>
                <option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="urgent">Urgent</option>
              </select></label>
              <label><span>Task type</span><select value={form.taskType} onChange={(event) => onChange({ ...form, taskType: event.target.value })}>
                <option value="other">Other</option><option value="client_follow_up">Client follow-up</option><option value="event_coordination">Event coordination</option><option value="proposal">Proposal</option>
              </select></label>
            </div>
          ) : null}
          <label><span>Description</span><textarea value={form.note} onChange={(event) => onChange({ ...form, note: event.target.value })} placeholder="Add description" /></label>
          <footer>
            <button type="button" onClick={onClose}>Cancel</button>
            <button className="primary-button" type="submit" disabled={saving}>{saving ? 'Saving…' : editing ? 'Save changes' : 'Save'}</button>
          </footer>
        </form>
      </section>
    </div>
  );
}
