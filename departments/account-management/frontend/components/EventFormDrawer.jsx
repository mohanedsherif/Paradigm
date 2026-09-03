import { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { accountManagerAdminApi } from '../services/accountManagerAdminApi.js';
import { useAdminAction } from './AccountManagerAdminUi.jsx';

const EVENT_TYPES = ['wedding', 'corporate', 'concert', 'exhibition', 'launch', 'conference', 'other'];
const PRIORITIES = ['low', 'normal', 'high', 'urgent'];
const STATUSES = ['draft', 'planning', 'confirmed', 'in_progress', 'completed', 'cancelled'];

function blankForm() {
  return {
    name: '', clientId: '', type: 'other', description: '', priority: 'normal',
    startDate: '', startTime: '', endDate: '', endTime: '', venue: '', city: '',
    accountManagerId: '', deliveryDeadline: '', noDeadline: true, status: 'draft', notes: '',
  };
}

function formFromEvent(event) {
  return {
    name: event.name || '', clientId: event.clientId ? String(event.clientId) : '', type: event.type || 'other',
    description: event.description || '', priority: event.priority || 'normal',
    startDate: event.startDate ? String(event.startDate).slice(0, 10) : '', startTime: event.startTime || '',
    endDate: event.endDate ? String(event.endDate).slice(0, 10) : '', endTime: event.endTime || '',
    venue: event.venue || '', city: event.city || '',
    accountManagerId: event.accountManagerUserId ? String(event.accountManagerUserId) : '',
    deliveryDeadline: event.deliveryDeadline || '', noDeadline: !event.deliveryDeadline,
    status: event.status || 'draft', notes: event.notes || '',
  };
}

export function EventFormDrawer({ event, clients, team, onClose, onSaved }) {
  const editing = Boolean(event?.id);
  const [form, setForm] = useState(() => (editing ? formFromEvent(event) : blankForm()));
  const [dirty, setDirty] = useState(false);
  const action = useAdminAction();

  const set = (key) => (domEvent) => {
    const value = domEvent.target.type === 'checkbox' ? domEvent.target.checked : domEvent.target.value;
    setForm((current) => ({ ...current, [key]: value }));
    setDirty(true);
  };

  const canSubmit = useMemo(() => Boolean(form.name.trim() && form.clientId && form.venue.trim() && form.startDate), [form]);

  function requestClose() {
    if (dirty && !window.confirm('Discard unsaved changes to this event?')) return;
    onClose();
  }

  async function submit(domEvent) {
    domEvent.preventDefault();
    if (!canSubmit) return;
    const payload = {
      name: form.name.trim(),
      clientId: form.clientId,
      type: form.type,
      description: form.description.trim(),
      priority: form.priority,
      startDate: form.startDate,
      startTime: form.startTime,
      endDate: form.endDate || undefined,
      endTime: form.endTime,
      venue: form.venue.trim(),
      city: form.city.trim(),
      accountManagerId: form.accountManagerId || undefined,
      deliveryDeadline: form.noDeadline ? '' : form.deliveryDeadline,
      status: form.status,
      notes: form.notes.trim(),
    };
    const result = await action.run(
      () => (editing ? accountManagerAdminApi.updateEvent(event.id, payload) : accountManagerAdminApi.createEvent(payload)),
      editing ? 'Event updated.' : 'Event created.',
    );
    if (result?.id) { setDirty(false); onSaved?.(result); }
  }

  return (
    <div className="admin-drawer-backdrop" role="presentation" onClick={requestClose}>
      <aside className="admin-management-drawer event-form-drawer" role="dialog" aria-modal="true" aria-label={editing ? 'Edit Event' : 'Create Event'} onClick={(clickEvent) => clickEvent.stopPropagation()}>
        <header>
          <div><p className="eyebrow">Account Manager Admin</p><h3>{editing ? `Edit ${event.eventCode || 'Event'}` : 'Create Event'}</h3></div>
          <button type="button" className="icon-button" aria-label="Close" onClick={requestClose}><X size={18} strokeWidth={2} aria-hidden="true" /></button>
        </header>
        <form className="admin-management-form" onSubmit={submit}>
          {action.error ? <p className="message--warning" role="status">{action.error}</p> : null}

          <h4>Basic information</h4>
          <label className="field field--wide"><span>Event name *</span><input required value={form.name} onChange={set('name')} /></label>
          <div className="field-grid">
            <label className="field"><span>Client *</span>
              <select required value={form.clientId} onChange={set('clientId')}>
                <option value="">Select client</option>
                {clients.map((client) => <option value={client.id} key={client.id}>{client.name}</option>)}
              </select>
            </label>
            <label className="field"><span>Event type</span>
              <select value={form.type} onChange={set('type')}>
                {EVENT_TYPES.map((value) => <option value={value} key={value}>{value.replaceAll('_', ' ')}</option>)}
              </select>
            </label>
          </div>
          <label className="field field--wide"><span>Description / brief</span><textarea rows="3" value={form.description} onChange={set('description')} /></label>
          <label className="field"><span>Priority</span>
            <select value={form.priority} onChange={set('priority')}>
              {PRIORITIES.map((value) => <option value={value} key={value}>{value}</option>)}
            </select>
          </label>

          <h4>Schedule and location</h4>
          <div className="field-grid">
            <label className="field"><span>Start date *</span><input required type="date" value={form.startDate} onChange={set('startDate')} /></label>
            <label className="field"><span>Start time</span><input type="time" value={form.startTime} onChange={set('startTime')} /></label>
          </div>
          <div className="field-grid">
            <label className="field"><span>End date</span><input type="date" value={form.endDate} onChange={set('endDate')} /></label>
            <label className="field"><span>End time</span><input type="time" value={form.endTime} onChange={set('endTime')} /></label>
          </div>
          <div className="field-grid">
            <label className="field"><span>Venue *</span><input required value={form.venue} onChange={set('venue')} /></label>
            <label className="field"><span>City</span><input value={form.city} onChange={set('city')} /></label>
          </div>

          <h4>Ownership and delivery</h4>
          <div className="field-grid">
            <label className="field"><span>Account Manager</span>
              <select value={form.accountManagerId} onChange={set('accountManagerId')}>
                <option value="">Unassigned</option>
                {team.map((member) => <option value={member.id} key={member.id}>{member.name}</option>)}
              </select>
            </label>
            <label className="field"><span>Initial status</span>
              <select value={form.status} onChange={set('status')}>
                {STATUSES.map((value) => <option value={value} key={value}>{value.replaceAll('_', ' ')}</option>)}
              </select>
            </label>
          </div>
          <label className="field field--wide">
            <span>Delivery deadline</span>
            <input type="date" disabled={form.noDeadline} value={form.deliveryDeadline} onChange={set('deliveryDeadline')} />
          </label>
          <label className="calendar-form-checkbox" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input type="checkbox" checked={form.noDeadline} onChange={set('noDeadline')} /><span>No delivery deadline</span>
          </label>

          <h4>Requirements</h4>
          <label className="field field--wide"><span>Internal notes</span><textarea rows="2" value={form.notes} onChange={set('notes')} /></label>
          <p className="admin-panel-empty admin-panel-empty--compact">OneDrive folders (raw, selected, edited, and final media) are created automatically once the event is saved.</p>

          <footer>
            <button type="button" className="secondary-button" onClick={requestClose}>Cancel</button>
            <button className="primary-button" disabled={action.pending || !canSubmit} type="submit">
              {action.pending ? 'Saving…' : editing ? 'Save changes' : 'Create Event'}
            </button>
          </footer>
        </form>
      </aside>
    </div>
  );
}
