import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { accountManagerAdminApi } from '../services/accountManagerAdminApi.js';
import { humanize, useAdminAction } from './AccountManagerAdminUi.jsx';

const CLOSED_STATUSES = new Set(['completed', 'approved', 'delivered', 'cancelled', 'archived']);

function formatDate(value, noDeadlineLabel) {
  if (!value) return noDeadlineLabel;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleDateString();
}

function isOverdue(task) {
  if (!task.dueDate) return false;
  return new Date(`${String(task.dueDate).slice(0, 10)}T23:59:59`).getTime() < Date.now();
}

function projectedPercent(member, deltaHours) {
  if (!member || !member.capacityConfigured || !member.availableHours) return null;
  return Math.max(0, Math.round(((Number(member.committedHours || 0) + deltaHours) / member.availableHours) * 100));
}

export function RebalanceWorkloadModal({ fromMember, roster, onClose, onCompleted }) {
  const { t } = useTranslation();
  const movableTasks = useMemo(() => (fromMember.tasks || []).filter((task) => !CLOSED_STATUSES.has(task.status)), [fromMember.tasks]);
  const [selectedIds, setSelectedIds] = useState([]);
  const [toUserId, setToUserId] = useState('');
  const [reason, setReason] = useState('');
  const [validationError, setValidationError] = useState('');
  const action = useAdminAction();

  const toMember = roster.find((member) => String(member.id) === String(toUserId)) || null;
  const selectedTasks = movableTasks.filter((task) => selectedIds.includes(String(task.id)));
  const movedHours = selectedTasks.reduce((sum, task) => sum + Number(task.estimatedEffort || 0), 0);
  const needsReason = (toMember && toMember.availability === 'on_leave') || selectedTasks.some((task) => isOverdue(task) || task.priority === 'urgent');
  const eligibleReceivers = roster.filter((member) => String(member.id) !== String(fromMember.id) && member.assignmentEligible !== false);

  function toggle(taskId) {
    setValidationError('');
    setSelectedIds((current) => (current.includes(String(taskId)) ? current.filter((id) => id !== String(taskId)) : [...current, String(taskId)]));
  }

  async function submit(event) {
    event.preventDefault();
    if (!selectedIds.length) { setValidationError(t('accountManagerAdmin.rebalanceWorkload.selectTaskError')); return; }
    if (!toUserId) { setValidationError(t('accountManagerAdmin.rebalanceWorkload.selectReceiverError')); return; }
    if (needsReason && !reason.trim()) { setValidationError(t('accountManagerAdmin.rebalanceWorkload.reasonRequiredError')); return; }
    setValidationError('');
    const result = await action.run(
      () => accountManagerAdminApi.rebalanceWorkload(fromMember.id, { toUserId, taskIds: selectedIds, reason }),
      t('accountManagerAdmin.rebalanceWorkload.movedTasks', { count: selectedIds.length, name: toMember?.name || t('accountManagerAdmin.rebalanceWorkload.selectedEmployee') })
    );
    if (result) { onCompleted?.(result); onClose(); }
  }

  return (
    <div className="admin-drawer-backdrop" role="presentation" onClick={onClose}>
      <aside className="admin-management-drawer rebalance-modal" role="dialog" aria-modal="true" aria-label={t('accountManagerAdmin.rebalanceWorkload.title')} onClick={(event) => event.stopPropagation()}>
        <header><div><p className="eyebrow">{t('accountManagerAdmin.eventForm.eyebrow')}</p><h3>{t('accountManagerAdmin.rebalanceWorkload.heading', { name: fromMember.name })}</h3></div><button type="button" className="text-button" onClick={onClose}>{t('accountManagerAdmin.eventForm.close')}</button></header>
        <form className="admin-management-form" onSubmit={submit}>
          {action.error ? <p className="message--warning" role="status">{action.error}</p> : null}
          {validationError ? <p className="message--warning" role="alert">{validationError}</p> : null}
          <section className="team-drawer-section">
            <h4>{t('accountManagerAdmin.rebalanceWorkload.selectTasks')} <span className="team-drawer-section__count">{t('accountManagerAdmin.rebalanceWorkload.selectedCount', { count: selectedIds.length })}</span></h4>
            {!movableTasks.length ? <p className="admin-panel-empty admin-panel-empty--compact">{t('accountManagerAdmin.rebalanceWorkload.noActiveWork')}</p> : (
              <ul className="rebalance-modal__task-list">
                {movableTasks.map((task) => (
                  <li key={task.id}>
                    <label>
                      <input type="checkbox" checked={selectedIds.includes(String(task.id))} onChange={() => toggle(task.id)} />
                      <span className="rebalance-modal__task-title">{task.title}</span>
                      <span>{humanize(task.priority)}</span>
                      <span className={isOverdue(task) ? 'performance-overdue-flag' : ''}>{formatDate(task.dueDate, t('accountManagerAdmin.rebalanceWorkload.noDeadline'))}</span>
                      <span>{Number(task.estimatedEffort || 0)}h</span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <label className="field field--wide">
            <span>{t('accountManagerAdmin.rebalanceWorkload.receivingLabel')}</span>
            <select required value={toUserId} onChange={(event) => { setValidationError(''); setToUserId(event.target.value); }}>
              <option value="">{t('accountManagerAdmin.rebalanceWorkload.selectEmployee')}</option>
              {eligibleReceivers.map((member) => <option value={member.id} key={member.id}>{member.name} · {member.capacityConfigured ? t('accountManagerAdmin.assignTask.capacityPercent', { percent: member.percent }) : t('accountManagerAdmin.assignTask.capacityNotConfigured')}{member.availability === 'on_leave' ? ` · ${t('accountManagerAdmin.assignTask.onLeave')}` : ''}</option>)}
            </select>
          </label>

          {toMember ? (
            <div className="assign-task-modal__capacity" aria-live="polite">
              <div className="assign-task-modal__capacity-row">
                <strong>{fromMember.name}</strong>
                <span>{t('accountManagerAdmin.assignTask.currentCapacity', { value: fromMember.capacityConfigured ? `${fromMember.percent}%` : t('accountManagerAdmin.assignTask.notConfigured') })}</span>
                <span>{t('accountManagerAdmin.rebalanceWorkload.afterCapacity', { value: projectedPercent(fromMember, -movedHours) === null ? t('accountManagerAdmin.assignTask.notConfigured') : `${projectedPercent(fromMember, -movedHours)}%` })}</span>
              </div>
              <div className="assign-task-modal__capacity-row">
                <strong>{toMember.name}</strong>
                <span>{t('accountManagerAdmin.assignTask.currentCapacity', { value: toMember.capacityConfigured ? `${toMember.percent}%` : t('accountManagerAdmin.assignTask.notConfigured') })}</span>
                <span>{t('accountManagerAdmin.rebalanceWorkload.afterCapacity', { value: projectedPercent(toMember, movedHours) === null ? t('accountManagerAdmin.assignTask.notConfigured') : `${projectedPercent(toMember, movedHours)}%` })}</span>
                {projectedPercent(toMember, movedHours) > 100 ? <span className="message--warning" role="alert">{t('accountManagerAdmin.assignTask.exceedsCapacity')}</span> : null}
              </div>
            </div>
          ) : null}

          <label className="field field--wide">
            <span>{t('accountManagerAdmin.labels.reason')} {needsReason ? t('accountManagerAdmin.rebalanceWorkload.reasonRequiredHint') : t('accountManagerAdmin.reassignEvent.optional')}</span>
            <input required={needsReason} value={reason} onChange={(event) => { setValidationError(''); setReason(event.target.value); }} />
          </label>

          <footer>
            <button type="button" className="secondary-button" onClick={onClose}>{t('accountManagerAdmin.eventForm.cancel')}</button>
            <button className="primary-button" disabled={action.pending} type="submit">{action.pending ? t('accountManagerAdmin.rebalanceWorkload.moving') : t('accountManagerAdmin.rebalanceWorkload.confirm')}</button>
          </footer>
        </form>
      </aside>
    </div>
  );
}
