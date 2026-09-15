import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { accountManagerAdminApi, adminItems } from '../services/accountManagerAdminApi.js';
import { useAdminAction, useAdminResource } from './AccountManagerAdminUi.jsx';

const TASK_TYPES = ['client_follow_up', 'create_event_brief', 'upload_photographer_images', 'create_studio_request', 'provide_missing_information', 'review_published_package', 'request_media_update', 'prepare_proposal', 'client_delivery', 'photographer_follow_up', 'internal_coordination', 'other'];

function blankForm(assigneeId) {
  return {
    title: '', taskType: 'other', clientId: '', eventId: '', relatedStudioRequestId: '',
    assigneeUserIds: assigneeId ? [String(assigneeId)] : [], priority: 'normal', dueDate: '',
    instructions: '', estimatedEffort: '', internalAdminNote: '',
  };
}

function projectedPercent(member, addedHours) {
  if (!member || !member.capacityConfigured || !member.availableHours) return null;
  return Math.round(((Number(member.committedHours || 0) + addedHours) / member.availableHours) * 100);
}

export function AssignTaskModal({ roster, defaultAssigneeId, onClose, onCreated }) {
  const { t } = useTranslation();
  const [form, setForm] = useState(() => blankForm(defaultAssigneeId));
  const [overrideReason, setOverrideReason] = useState('');
  const [assigneeTouched, setAssigneeTouched] = useState(false);
  const action = useAdminAction();
  const clients = useAdminResource(() => accountManagerAdminApi.clients({ pageSize: 100 }), 'assign-task-modal-clients');
  const events = useAdminResource(() => accountManagerAdminApi.events({ pageSize: 100 }), 'assign-task-modal-events');
  const studioRequests = useAdminResource(() => accountManagerAdminApi.studioRequests({ pageSize: 100 }), 'assign-task-modal-requests');

  useEffect(() => { setForm(blankForm(defaultAssigneeId)); }, [defaultAssigneeId]);

  const set = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));
  const toggleAssignee = (memberId) => {
    setAssigneeTouched(true);
    setForm((current) => ({
      ...current,
      assigneeUserIds: current.assigneeUserIds.includes(String(memberId)) ? current.assigneeUserIds.filter((id) => id !== String(memberId)) : [...current.assigneeUserIds, String(memberId)],
    }));
  };
  const eventChoices = useMemo(() => (form.clientId ? adminItems(events.data).filter((item) => String(item.clientId) === String(form.clientId)) : adminItems(events.data)), [events.data, form.clientId]);
  const requestChoices = useMemo(() => (form.eventId ? adminItems(studioRequests.data).filter((item) => String(item.eventId) === String(form.eventId)) : adminItems(studioRequests.data)), [studioRequests.data, form.eventId]);

  const selectedMembers = form.assigneeUserIds.map((id) => roster.find((member) => String(member.id) === id)).filter(Boolean);
  const addedHours = Number(form.estimatedEffort || 0);
  const willExceed = selectedMembers.some((member) => {
    const next = projectedPercent(member, addedHours);
    return next !== null && next > 100;
  });

  async function submit(event) {
    event.preventDefault();
    if (!form.assigneeUserIds.length) { setAssigneeTouched(true); return; }
    if (willExceed && !overrideReason.trim()) return;
    const payload = { ...form };
    if (willExceed) payload.internalAdminNote = [payload.internalAdminNote, t('accountManagerAdmin.assignTask.capacityOverrideNote', { reason: overrideReason.trim() })].filter(Boolean).join(' | ');
    const result = await action.run(() => accountManagerAdminApi.createTask(payload), t('accountManagerAdmin.messages.taskCreated'));
    if (result?.task?.id) {
      onCreated?.(result);
      onClose();
    }
  }

  return (
    <div className="admin-drawer-backdrop" role="presentation" onClick={onClose}>
      <aside className="admin-management-drawer assign-task-modal" role="dialog" aria-modal="true" aria-label={t('accountManagerAdmin.assignTask.title')} onClick={(event) => event.stopPropagation()}>
        <header><div><p className="eyebrow">{t('accountManagerAdmin.eventForm.eyebrow')}</p><h3>{t('accountManagerAdmin.assignTask.title')}</h3></div><button type="button" className="text-button" onClick={onClose}>{t('accountManagerAdmin.eventForm.close')}</button></header>
        <form className="admin-management-form" onSubmit={submit}>
          {action.error ? <p className="message--warning" role="status">{action.error}</p> : null}
          <label className="field field--wide"><span>{t('accountManagerAdmin.assignTask.taskTitleLabel')}</span><input required value={form.title} onChange={set('title')} /></label>
          <label className="field field--wide"><span>{t('accountManagerAdmin.assignTask.descriptionLabel')}</span><textarea required rows="3" value={form.instructions} onChange={set('instructions')} /></label>
          <fieldset className="field field--wide admin-assignee-picker">
            <legend>{t('accountManagerAdmin.assignTask.assigneeLegend')}</legend>
            {roster.map((member) => (
              <label className="admin-assignee-picker__option" key={member.id}>
                <input type="checkbox" checked={form.assigneeUserIds.includes(String(member.id))} onChange={() => toggleAssignee(member.id)} />
                <span>{member.name} · {member.capacityConfigured ? t('accountManagerAdmin.assignTask.capacityPercent', { percent: member.percent }) : t('accountManagerAdmin.assignTask.capacityNotConfigured')}{member.availability === 'on_leave' ? ` · ${t('accountManagerAdmin.assignTask.onLeave')}` : ''}</span>
              </label>
            ))}
            {assigneeTouched && !form.assigneeUserIds.length ? <small className="message--warning">{t('accountManagerAdmin.labels.assigneeRequired')}</small> : null}
          </fieldset>
          <div className="field-grid">
            <label className="field"><span>{t('accountManagerAdmin.assignTask.taskTypeLabel')}</span><select value={form.taskType} onChange={set('taskType')}>{TASK_TYPES.map((value) => <option value={value} key={value}>{t(`accountManagerAdmin.assignTask.taskTypes.${value}`)}</option>)}</select></label>
            <label className="field"><span>{t('accountManagerAdmin.labels.priority')}</span><select value={form.priority} onChange={set('priority')}>{['low', 'normal', 'high', 'urgent'].map((value) => <option value={value} key={value}>{t(`accountManagerAdmin.eventForm.priorities.${value}`)}</option>)}</select></label>
          </div>
          <div className="field-grid">
            <label className="field"><span>{t('accountManagerAdmin.labels.client')}</span><select required value={form.clientId} onChange={(event) => setForm((current) => ({ ...current, clientId: event.target.value, eventId: '' }))}><option value="">—</option>{adminItems(clients.data).map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label>
            <label className="field"><span>{t('accountManagerAdmin.labels.event')}</span><select value={form.eventId} onChange={(event) => setForm((current) => ({ ...current, eventId: event.target.value, relatedStudioRequestId: '' }))}><option value="">—</option>{eventChoices.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label>
          </div>
          <label className="field field--wide"><span>{t('accountManagerAdmin.assignTask.relatedRequestLabel')}</span><select value={form.relatedStudioRequestId} onChange={set('relatedStudioRequestId')}><option value="">—</option>{requestChoices.map((item) => <option value={item.id} key={item.id}>{item.title || item.requestNumber || item.id}</option>)}</select></label>
          <div className="field-grid">
            <label className="field"><span>{t('accountManagerAdmin.assignTask.dueDateLabel')}</span><input required type="date" value={form.dueDate} onChange={set('dueDate')} /></label>
            <label className="field"><span>{t('accountManagerAdmin.assignTask.estimatedEffortLabel')}</span><input min="0" type="number" value={form.estimatedEffort} onChange={set('estimatedEffort')} /></label>
          </div>
          <label className="field field--wide"><span>{t('accountManagerAdmin.assignTask.notesLabel')}</span><textarea rows="2" value={form.internalAdminNote} onChange={set('internalAdminNote')} /></label>

          {selectedMembers.length ? (
            <div className="assign-task-modal__capacity" aria-live="polite">
              {selectedMembers.map((member) => {
                const before = member.capacityConfigured ? member.percent : null;
                const after = projectedPercent(member, addedHours);
                return (
                  <div key={member.id} className="assign-task-modal__capacity-row">
                    <strong>{member.name}</strong>
                    <span>{t('accountManagerAdmin.assignTask.currentCapacity', { value: before === null ? t('accountManagerAdmin.assignTask.notConfigured') : `${before}%` })}</span>
                    <span>{t('accountManagerAdmin.assignTask.afterTaskCapacity', { value: after === null ? t('accountManagerAdmin.assignTask.notConfigured') : `${after}%` })}</span>
                    {after !== null && after > 100 ? <span className="message--warning" role="alert">{t('accountManagerAdmin.assignTask.exceedsCapacity')}</span> : null}
                  </div>
                );
              })}
              {willExceed ? (
                <label className="field field--wide"><span>{t('accountManagerAdmin.assignTask.overrideReasonLabel')}</span><input required value={overrideReason} onChange={(event) => setOverrideReason(event.target.value)} /></label>
              ) : null}
            </div>
          ) : null}

          <footer>
            <button type="button" className="secondary-button" onClick={onClose}>{t('accountManagerAdmin.eventForm.cancel')}</button>
            <button className="primary-button" disabled={action.pending || !form.assigneeUserIds.length || (willExceed && !overrideReason.trim())} type="submit">{action.pending ? t('accountManagerAdmin.assignTask.assigning') : t('accountManagerAdmin.actions.assignNow')}</button>
          </footer>
        </form>
      </aside>
    </div>
  );
}
