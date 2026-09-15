import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { X } from 'lucide-react';
import { accountManagerAdminApi } from '../services/accountManagerAdminApi.js';
import { useAdminAction } from './AccountManagerAdminUi.jsx';

const CLOSED_EVENT_STATUSES = new Set(['completed', 'delivered', 'cancelled', 'archived']);
const AT_RISK_HEALTH = new Set(['at_risk', 'critical', 'blocked']);

function initials(name = '') {
  return String(name).split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || 'AM';
}

function isUpcoming(event) {
  const value = event.startDate;
  if (!value || CLOSED_EVENT_STATUSES.has(event.status)) return false;
  const date = new Date(`${String(value).slice(0, 10)}T23:59:59`);
  return Number.isFinite(date.getTime()) && date.getTime() >= Date.now();
}

function candidateStats(memberId, events) {
  const owned = events.filter((event) => String(event.accountManagerUserId) === String(memberId));
  return {
    active: owned.filter((event) => !CLOSED_EVENT_STATUSES.has(event.status)).length,
    upcoming: owned.filter(isUpcoming).length,
    atRisk: owned.filter((event) => AT_RISK_HEALTH.has(event.summary?.health)).length,
  };
}

export function ReassignEventModal({ event, team, events, onClose, onCompleted }) {
  const { t } = useTranslation();
  const currentOwnerId = event.accountManagerUserId || '';
  const [search, setSearch] = useState('');
  const [accountManagerId, setAccountManagerId] = useState('');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const action = useAdminAction();
  const isReassign = Boolean(currentOwnerId);

  const candidates = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return team
      .filter((member) => !needle || member.name.toLowerCase().includes(needle))
      .map((member) => ({ ...member, stats: candidateStats(member.id, events) }));
  }, [team, search, events]);

  const currentOwner = team.find((member) => String(member.id) === String(currentOwnerId));
  const unchanged = accountManagerId && String(accountManagerId) === String(currentOwnerId);

  async function submit(formEvent) {
    formEvent.preventDefault();
    if (!accountManagerId || unchanged) return;
    if (isReassign && !reason.trim()) return;
    const payload = { accountManagerId, reason: reason.trim() || undefined, note: note.trim() || undefined };
    const result = await action.run(
      () => accountManagerAdminApi.assignEvent(event.id, payload, isReassign),
      isReassign ? t('accountManagerAdmin.reassignEvent.eventReassigned') : t('accountManagerAdmin.reassignEvent.eventAssigned'),
    );
    if (result) onCompleted?.(result);
  }

  return (
    <div className="admin-drawer-backdrop" role="presentation" onClick={onClose}>
      <aside className="admin-management-drawer reassign-event-modal" role="dialog" aria-modal="true" aria-label={t('accountManagerAdmin.reassignEvent.title')} onClick={(clickEvent) => clickEvent.stopPropagation()}>
        <header>
          <div><p className="eyebrow">{event.eventCode}</p><h3>{t('accountManagerAdmin.reassignEvent.title')}</h3></div>
          <button type="button" className="icon-button" aria-label={t('accountManagerAdmin.eventForm.close')} onClick={onClose}><X size={18} strokeWidth={2} aria-hidden="true" /></button>
        </header>
        <form className="admin-management-form" onSubmit={submit}>
          {action.error ? <p className="message--warning" role="status">{action.error}</p> : null}

          <div className="field field--wide">
            <span>{t('accountManagerAdmin.reassignEvent.currentOwner')}</span>
            <div className="ecc-cell-owner" style={{ padding: '8px 0' }}>
              {currentOwner ? (
                <>
                  <span className="ecc-cell-owner__avatar">{currentOwner.initials || initials(currentOwner.name)}</span>
                  <span className="ecc-cell-owner__name">{currentOwner.name}</span>
                </>
              ) : <span className="ecc-delivery-text--none">{t('accountManagerAdmin.eventForm.unassigned')}</span>}
            </div>
          </div>

          <label className="field field--wide">
            <span>{t('accountManagerAdmin.reassignEvent.searchLabel')}</span>
            <input type="search" value={search} onChange={(inputEvent) => setSearch(inputEvent.target.value)} placeholder={t('accountManagerAdmin.reassignEvent.searchPlaceholder')} />
          </label>

          <fieldset className="field field--wide admin-assignee-picker">
            <legend>{t('accountManagerAdmin.reassignEvent.selectNewOwner')}</legend>
            {candidates.map((member) => (
              <label className={`admin-assignee-picker__option ${String(accountManagerId) === String(member.id) ? 'admin-assignee-picker__option--selected' : ''}`} key={member.id}>
                <input
                  type="radio"
                  name="reassign-event-candidate"
                  checked={String(accountManagerId) === String(member.id)}
                  onChange={() => setAccountManagerId(String(member.id))}
                />
                <span className="ecc-cell-owner__avatar">{member.initials || initials(member.name)}</span>
                <span>
                  <strong>{member.name}</strong>
                  {String(member.id) === String(currentOwnerId) ? <em> {t('accountManagerAdmin.reassignEvent.currentOwnerTag')}</em> : null}
                  <br />
                  <small>{t('accountManagerAdmin.reassignEvent.candidateStats', { active: member.stats.active, upcoming: member.stats.upcoming, atRisk: member.stats.atRisk })}</small>
                </span>
              </label>
            ))}
            {!candidates.length ? <p className="admin-panel-empty admin-panel-empty--compact">{t('accountManagerAdmin.reassignEvent.noMatches')}</p> : null}
          </fieldset>

          {unchanged ? <p className="message--warning" role="alert">{t('accountManagerAdmin.reassignEvent.alreadyAssigned')}</p> : null}

          <label className="field field--wide">
            <span>{t('accountManagerAdmin.labels.reason')} {isReassign ? t('accountManagerAdmin.reassignEvent.required') : t('accountManagerAdmin.reassignEvent.optional')}</span>
            <input required={isReassign} value={reason} onChange={(inputEvent) => setReason(inputEvent.target.value)} placeholder={t('accountManagerAdmin.reassignEvent.reasonPlaceholder')} />
          </label>
          <label className="field field--wide">
            <span>{t('accountManagerAdmin.reassignEvent.noteLabel')} {t('accountManagerAdmin.reassignEvent.optional')}</span>
            <textarea rows="2" value={note} onChange={(inputEvent) => setNote(inputEvent.target.value)} />
          </label>

          <footer>
            <button type="button" className="secondary-button" onClick={onClose}>{t('accountManagerAdmin.eventForm.cancel')}</button>
            <button className="primary-button" disabled={action.pending || !accountManagerId || unchanged || (isReassign && !reason.trim())} type="submit">
              {action.pending ? t('accountManagerAdmin.eventForm.saving') : isReassign ? t('accountManagerAdmin.actions.reassign') : t('accountManagerAdmin.actions.assign')}
            </button>
          </footer>
        </form>
      </aside>
    </div>
  );
}
