import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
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
  const { t } = useTranslation();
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
    if (dirty && !window.confirm(t('accountManagerAdmin.eventForm.discardConfirm'))) return;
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
      editing ? t('accountManagerAdmin.eventForm.eventUpdated') : t('accountManagerAdmin.eventForm.eventCreated'),
    );
    if (result?.id) { setDirty(false); onSaved?.(result); }
  }

  return (
    <div className="admin-drawer-backdrop" role="presentation" onClick={requestClose}>
      <aside className="admin-management-drawer event-form-drawer" role="dialog" aria-modal="true" aria-label={editing ? t('accountManagerAdmin.eventForm.editTitle') : t('accountManagerAdmin.eventForm.createTitle')} onClick={(clickEvent) => clickEvent.stopPropagation()}>
        <header>
          <div><p className="eyebrow">{t('accountManagerAdmin.eventForm.eyebrow')}</p><h3>{editing ? t('accountManagerAdmin.eventForm.editHeading', { code: event.eventCode || t('accountManagerAdmin.eventForm.createTitle') }) : t('accountManagerAdmin.eventForm.createTitle')}</h3></div>
          <button type="button" className="icon-button" aria-label={t('accountManagerAdmin.eventForm.close')} onClick={requestClose}><X size={18} strokeWidth={2} aria-hidden="true" /></button>
        </header>
        <form className="admin-management-form" onSubmit={submit}>
          {action.error ? <p className="message--warning" role="status">{action.error}</p> : null}

          <h4>{t('accountManagerAdmin.eventForm.basicInfo')}</h4>
          <label className="field field--wide"><span>{t('accountManagerAdmin.eventForm.eventNameLabel')}</span><input data-tour="event-name" required value={form.name} onChange={set('name')} /></label>
          <div className="field-grid">
            <label className="field"><span>{t('accountManagerAdmin.eventForm.clientLabel')}</span>
              <select data-tour="event-client" required value={form.clientId} onChange={set('clientId')}>
                <option value="">{t('accountManagerAdmin.eventForm.selectClient')}</option>
                {clients.map((client) => <option value={client.id} key={client.id}>{client.name}</option>)}
              </select>
            </label>
            <label className="field"><span>{t('accountManagerAdmin.eventForm.eventTypeLabel')}</span>
              <select value={form.type} onChange={set('type')}>
                {EVENT_TYPES.map((value) => <option value={value} key={value}>{t(`accountManagerAdmin.eventForm.eventTypes.${value}`)}</option>)}
              </select>
            </label>
          </div>
          <label className="field field--wide"><span>{t('accountManagerAdmin.eventForm.descriptionLabel')}</span><textarea rows="3" value={form.description} onChange={set('description')} /></label>
          <label className="field"><span>{t('accountManagerAdmin.eventForm.priorityLabel')}</span>
            <select value={form.priority} onChange={set('priority')}>
              {PRIORITIES.map((value) => <option value={value} key={value}>{t(`accountManagerAdmin.eventForm.priorities.${value}`)}</option>)}
            </select>
          </label>

          <h4>{t('accountManagerAdmin.eventForm.scheduleLocation')}</h4>
          <div className="field-grid">
            <label className="field"><span>{t('accountManagerAdmin.eventForm.startDateLabel')}</span><input data-tour="event-start-date" required type="date" value={form.startDate} onChange={set('startDate')} /></label>
            <label className="field"><span>{t('accountManagerAdmin.eventForm.startTimeLabel')}</span><input type="time" value={form.startTime} onChange={set('startTime')} /></label>
          </div>
          <div className="field-grid">
            <label className="field"><span>{t('accountManagerAdmin.eventForm.endDateLabel')}</span><input type="date" value={form.endDate} onChange={set('endDate')} /></label>
            <label className="field"><span>{t('accountManagerAdmin.eventForm.endTimeLabel')}</span><input type="time" value={form.endTime} onChange={set('endTime')} /></label>
          </div>
          <div className="field-grid">
            <label className="field"><span>{t('accountManagerAdmin.eventForm.venueLabel')}</span><input data-tour="event-venue" required value={form.venue} onChange={set('venue')} /></label>
            <label className="field"><span>{t('accountManagerAdmin.eventForm.cityLabel')}</span><input value={form.city} onChange={set('city')} /></label>
          </div>

          <h4>{t('accountManagerAdmin.eventForm.ownershipDelivery')}</h4>
          <div className="field-grid">
            <label className="field"><span>{t('accountManagerAdmin.eventForm.accountManagerLabel')}</span>
              <select value={form.accountManagerId} onChange={set('accountManagerId')}>
                <option value="">{t('accountManagerAdmin.eventForm.unassigned')}</option>
                {team.map((member) => <option value={member.id} key={member.id}>{member.name}</option>)}
              </select>
            </label>
            <label className="field"><span>{t('accountManagerAdmin.eventForm.initialStatusLabel')}</span>
              <select value={form.status} onChange={set('status')}>
                {STATUSES.map((value) => <option value={value} key={value}>{t(`accountManagerAdmin.eventForm.statuses.${value}`)}</option>)}
              </select>
            </label>
          </div>
          <label className="field field--wide">
            <span>{t('accountManagerAdmin.eventForm.deliveryDeadlineLabel')}</span>
            <input type="date" disabled={form.noDeadline} value={form.deliveryDeadline} onChange={set('deliveryDeadline')} />
          </label>
          <label className="calendar-form-checkbox" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input type="checkbox" checked={form.noDeadline} onChange={set('noDeadline')} /><span>{t('accountManagerAdmin.eventForm.noDeliveryDeadline')}</span>
          </label>

          <h4>{t('accountManagerAdmin.eventForm.requirements')}</h4>
          <label className="field field--wide"><span>{t('accountManagerAdmin.eventForm.internalNotesLabel')}</span><textarea rows="2" value={form.notes} onChange={set('notes')} /></label>
          <p className="admin-panel-empty admin-panel-empty--compact">{t('accountManagerAdmin.eventForm.folderNotice')}</p>

          <footer>
            <button type="button" className="secondary-button" onClick={requestClose}>{t('accountManagerAdmin.eventForm.cancel')}</button>
            <button className="primary-button" data-tour="event-submit" disabled={action.pending || !canSubmit} type="submit">
              {action.pending ? t('accountManagerAdmin.eventForm.saving') : editing ? t('accountManagerAdmin.eventForm.saveChanges') : t('accountManagerAdmin.eventForm.createTitle')}
            </button>
          </footer>
        </form>
      </aside>
    </div>
  );
}
