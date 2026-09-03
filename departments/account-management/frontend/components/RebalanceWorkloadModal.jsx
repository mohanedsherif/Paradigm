import { useMemo, useState } from 'react';
import { accountManagerAdminApi } from '../services/accountManagerAdminApi.js';
import { humanize, useAdminAction } from './AccountManagerAdminUi.jsx';

const CLOSED_STATUSES = new Set(['completed', 'approved', 'delivered', 'cancelled', 'archived']);

function formatDate(value) {
  if (!value) return 'No deadline';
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
    if (!selectedIds.length) { setValidationError('Select at least one task to move.'); return; }
    if (!toUserId) { setValidationError('Select a receiving Account Manager.'); return; }
    if (needsReason && !reason.trim()) { setValidationError('A reason is required for overdue, urgent, or on-leave work.'); return; }
    setValidationError('');
    const result = await action.run(
      () => accountManagerAdminApi.rebalanceWorkload(fromMember.id, { toUserId, taskIds: selectedIds, reason }),
      `Moved ${selectedIds.length} task(s) to ${toMember?.name || 'the selected employee'}.`
    );
    if (result) { onCompleted?.(result); onClose(); }
  }

  return (
    <div className="admin-drawer-backdrop" role="presentation" onClick={onClose}>
      <aside className="admin-management-drawer rebalance-modal" role="dialog" aria-modal="true" aria-label="Rebalance Workload" onClick={(event) => event.stopPropagation()}>
        <header><div><p className="eyebrow">Account Manager Admin</p><h3>Rebalance Workload — {fromMember.name}</h3></div><button type="button" className="text-button" onClick={onClose}>Close</button></header>
        <form className="admin-management-form" onSubmit={submit}>
          {action.error ? <p className="message--warning" role="status">{action.error}</p> : null}
          {validationError ? <p className="message--warning" role="alert">{validationError}</p> : null}
          <section className="team-drawer-section">
            <h4>Select tasks to move <span className="team-drawer-section__count">{selectedIds.length} selected</span></h4>
            {!movableTasks.length ? <p className="admin-panel-empty admin-panel-empty--compact">No active work to move.</p> : (
              <ul className="rebalance-modal__task-list">
                {movableTasks.map((task) => (
                  <li key={task.id}>
                    <label>
                      <input type="checkbox" checked={selectedIds.includes(String(task.id))} onChange={() => toggle(task.id)} />
                      <span className="rebalance-modal__task-title">{task.title}</span>
                      <span>{humanize(task.priority)}</span>
                      <span className={isOverdue(task) ? 'performance-overdue-flag' : ''}>{formatDate(task.dueDate)}</span>
                      <span>{Number(task.estimatedEffort || 0)}h</span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <label className="field field--wide">
            <span>Receiving Account Manager</span>
            <select required value={toUserId} onChange={(event) => { setValidationError(''); setToUserId(event.target.value); }}>
              <option value="">Select employee</option>
              {eligibleReceivers.map((member) => <option value={member.id} key={member.id}>{member.name} · {member.capacityConfigured ? `${member.percent}% capacity` : 'Capacity not configured'}{member.availability === 'on_leave' ? ' · On leave' : ''}</option>)}
            </select>
          </label>

          {toMember ? (
            <div className="assign-task-modal__capacity" aria-live="polite">
              <div className="assign-task-modal__capacity-row">
                <strong>{fromMember.name}</strong>
                <span>Current: {fromMember.capacityConfigured ? `${fromMember.percent}%` : 'Not configured'}</span>
                <span>After: {projectedPercent(fromMember, -movedHours) === null ? 'Not configured' : `${projectedPercent(fromMember, -movedHours)}%`}</span>
              </div>
              <div className="assign-task-modal__capacity-row">
                <strong>{toMember.name}</strong>
                <span>Current: {toMember.capacityConfigured ? `${toMember.percent}%` : 'Not configured'}</span>
                <span>After: {projectedPercent(toMember, movedHours) === null ? 'Not configured' : `${projectedPercent(toMember, movedHours)}%`}</span>
                {projectedPercent(toMember, movedHours) > 100 ? <span className="message--warning" role="alert">This exceeds their configured capacity.</span> : null}
              </div>
            </div>
          ) : null}

          <label className="field field--wide">
            <span>Reason{needsReason ? ' (required — overdue, urgent, or on-leave work)' : ' (optional)'}</span>
            <input required={needsReason} value={reason} onChange={(event) => { setValidationError(''); setReason(event.target.value); }} />
          </label>

          <footer>
            <button type="button" className="secondary-button" onClick={onClose}>Cancel</button>
            <button className="primary-button" disabled={action.pending} type="submit">{action.pending ? 'Moving…' : 'Confirm Rebalance'}</button>
          </footer>
        </form>
      </aside>
    </div>
  );
}
