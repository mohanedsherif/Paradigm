import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import { deletePortalResource, getPortalResource, patchPortalResource, postPortalResource, resolveApiAssetUrl } from '@shared/services/api.js';
import { EmptyState } from '@shared/components/shared/EmptyState.jsx';
import { LoadingState } from '@shared/components/shared/LoadingState.jsx';

function Panel({ title, action, children, className = '' }) {
  return <section className={`portal-panel omi-panel ${className}`}><header className="omi-panel__header"><h2>{title}</h2>{action}</header>{children}</section>;
}

function Status({ value }) {
  const normalized = String(value || 'unknown').toLowerCase();
  return <span className={`omi-status omi-status--${normalized.replaceAll('_', '-')}`}>{normalized.replaceAll('_', ' ')}</span>;
}

function Confidence({ value }) {
  const { t } = useTranslation();
  const score = Math.round(Number(value || 0) * 100);
  const label = score >= 80 ? t('accountManager.aiAssistant.confidence.high') : score >= 60 ? t('accountManager.aiAssistant.confidence.medium') : t('accountManager.aiAssistant.confidence.low');
  return <span className="omi-confidence" title={t('accountManager.aiAssistant.confidence.percentTitle', { score })}><span>{label}</span><strong>{score}%</strong></span>;
}

function ErrorNotice({ error, onRetry }) {
  const { t } = useTranslation();
  if (!error) return null;
  return <div className="omi-notice omi-notice--error" role="alert"><span>{error}</span>{onRetry ? <button type="button" className="text-button" onClick={onRetry}>{t('accountManager.actions.retry')}</button> : null}</div>;
}

function useResource(loader, dependencies = []) {
  const { t } = useTranslation();
  const [state, setState] = useState({ loading: true, data: null, error: '' });
  const load = async () => {
    setState((current) => ({ ...current, loading: true, error: '' }));
    try { setState({ loading: false, data: await loader(), error: '' }); }
    catch (error) { setState({ loading: false, data: null, error: error.message || t('accountManager.aiAssistant.unableToLoadDefault') }); }
  };
  useEffect(() => { void load(); }, dependencies);
  return { ...state, reload: load, setData: (data) => setState((current) => ({ ...current, data })) };
}

export function OmiConnectionPage() {
  const { t } = useTranslation();
  const resource = useResource(async () => (await getPortalResource('integrations/omi/status', { forceRefresh: true })).data, []);
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState('');
  async function act(path) {
    setWorking(true); setMessage('');
    try { await postPortalResource(path); await resource.reload(); setMessage(path.endsWith('disconnect') ? t('accountManager.aiAssistant.omiDisconnected') : t('accountManager.aiAssistant.omiConnectionEnabled')); }
    catch (error) { setMessage(error.message); }
    finally { setWorking(false); }
  }
  if (resource.loading) return <LoadingState label={t('accountManager.aiAssistant.checkingConnection')} />;
  return <div className="omi-page">
    <header className="omi-page__hero"><div><p className="eyebrow">{t('accountManager.aiAssistant.eyebrow')}</p><h1>{t('accountManager.aiAssistant.omiConnectionTitle')}</h1><p>{t('accountManager.aiAssistant.omiConnectionIntro')}</p></div><Status value={resource.data?.connected ? 'connected' : resource.data?.enabled ? 'disconnected' : 'disabled'} /></header>
    <ErrorNotice error={resource.error} onRetry={resource.reload} />
    {message ? <div className="omi-notice" role="status">{message}</div> : null}
    {!resource.data?.enabled ? <EmptyState title={t('accountManager.aiAssistant.omiDisabledTitle')} message={t('accountManager.aiAssistant.omiDisabledMessage')} /> : <>
      <div className="omi-consent"><strong>{t('accountManager.aiAssistant.recordingConsentTitle')}</strong><span>{resource.data.recordingConsentNotice}</span></div>
      <Panel title={t('accountManager.aiAssistant.connectionStatus')}>
        <dl className="omi-definition-grid"><div><dt>{t('accountManager.aiAssistant.provider')}</dt><dd>{resource.data.provider}</dd></div><div><dt>{t('accountManager.aiAssistant.status')}</dt><dd>{resource.data.connection?.status || t('accountManager.aiAssistant.disconnected')}</dd></div><div><dt>{t('accountManager.aiAssistant.lastSync')}</dt><dd>{resource.data.connection?.lastSyncedAt ? new Date(resource.data.connection.lastSyncedAt).toLocaleString() : t('accountManager.aiAssistant.never')}</dd></div><div><dt>{t('accountManager.aiAssistant.productionOAuth')}</dt><dd>{resource.data.oauthAvailable ? t('accountManager.aiAssistant.available') : t('accountManager.aiAssistant.pendingRegisteredApp')}</dd></div></dl>
        <div className="omi-actions">{resource.data.connected ? <button type="button" className="secondary-button" disabled={working} onClick={() => act('integrations/omi/disconnect')}>{t('accountManager.aiAssistant.disconnect')}</button> : <button type="button" className="primary-button" disabled={working} onClick={() => act('integrations/omi/connect-development')}>{t('accountManager.aiAssistant.enableDevConnection')}</button>}<a className="text-button" href={resource.data.officialDocs} target="_blank" rel="noreferrer">{t('accountManager.aiAssistant.officialDocs')}</a></div>
      </Panel>
    </>}
  </div>;
}

export function MeetingsPage({ reviewOnly = false }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const meetings = useResource(async () => (await getPortalResource(`meetings${reviewOnly ? '?reviewStatus=pending' : ''}`, { forceRefresh: true })).data, [reviewOnly]);
  const [syncing, setSyncing] = useState(false);
  const [message, setMessage] = useState('');
  async function sync() {
    setSyncing(true); setMessage('');
    try { const result = (await postPortalResource('integrations/omi/sync', { pageSize: 25, maxPages: 4 })).data; setMessage(t('accountManager.aiAssistant.importedSkipped', { imported: result.importedCount, count: result.duplicateCount })); await meetings.reload(); }
    catch (error) { setMessage(error.message); }
    finally { setSyncing(false); }
  }
  return <div className="omi-page">
    <header className="omi-page__hero"><div><p className="eyebrow">{t('accountManager.aiAssistant.eyebrow')}</p><h1>{reviewOnly ? t('accountManager.aiAssistant.meetingReviewQueueTitle') : t('accountManager.aiAssistant.meetingsTitle')}</h1><p>{t('accountManager.aiAssistant.transcriptsIntro')}</p></div><div className="omi-actions"><Link className="secondary-button" to="/account-manager/ai-assistant/connection">{t('accountManager.aiAssistant.omiConnectionLink')}</Link><button type="button" className="primary-button" onClick={sync} disabled={syncing}>{syncing ? t('accountManager.aiAssistant.synchronizing') : t('accountManager.aiAssistant.syncConversations')}</button></div></header>
    {message ? <div className="omi-notice" role="status">{message}</div> : null}<ErrorNotice error={meetings.error} onRetry={meetings.reload} />
    {meetings.loading ? <LoadingState label={t('accountManager.aiAssistant.loadingMeetings')} /> : !meetings.data?.length ? <EmptyState title={t('accountManager.aiAssistant.noMeetingsTitle')} message={t('accountManager.aiAssistant.noMeetingsMessage')} /> : <div className="omi-meeting-grid">{meetings.data.map((meeting) => <article className="portal-panel omi-meeting-card" key={meeting.id}><div><Status value={meeting.processingStatus} /><span className="omi-meeting-card__date">{meeting.startedAt ? new Date(meeting.startedAt).toLocaleString() : t('accountManager.aiAssistant.dateNotMentioned')}</span></div><h2>{meeting.title}</h2><p>{meeting.language || t('accountManager.aiAssistant.languageNotReported')} · {meeting.eventId ? t('accountManager.aiAssistant.eventLinked') : t('accountManager.aiAssistant.eventNeedsConfirmation')}</p><div className="omi-actions"><button className="secondary-button" type="button" onClick={() => navigate(`/account-manager/ai-assistant/meetings/${meeting.id}`)}>{t('accountManager.aiAssistant.openTranscript')}</button><button className="primary-button" type="button" onClick={() => navigate(`/account-manager/ai-assistant/review/${meeting.id}`)}>{t('accountManager.aiAssistant.review')}</button></div></article>)}</div>}
  </div>;
}

function Transcript({ segments }) {
  return <ol className="omi-transcript">{segments.map((segment) => <li id={`segment-${segment.id}`} key={segment.id}><span>{segment.start == null ? '—' : `${Math.floor(segment.start / 60)}:${String(Math.floor(segment.start % 60)).padStart(2, '0')}`}</span><div><strong>{segment.speaker}</strong><p>{segment.text}</p></div></li>)}</ol>;
}

export function MeetingDetailPage({ meetingId }) {
  const { t } = useTranslation();
  const resource = useResource(async () => (await getPortalResource(`meetings/${encodeURIComponent(meetingId)}`, { forceRefresh: true })).data, [meetingId]);
  if (resource.loading) return <LoadingState label={t('accountManager.aiAssistant.loadingTranscript')} />;
  if (resource.error) return <ErrorNotice error={resource.error} onRetry={resource.reload} />;
  const bundle = resource.data;
  return <div className="omi-page"><header className="omi-page__hero"><div><p className="eyebrow">{t('accountManager.aiAssistant.meetingTranscriptEyebrow')}</p><h1>{bundle.meeting.title}</h1><p>{bundle.meeting.startedAt ? new Date(bundle.meeting.startedAt).toLocaleString() : t('accountManager.aiAssistant.dateNotMentioned')} · <Status value={bundle.meeting.status} /></p></div><div className="omi-actions"><a className="secondary-button" href={resolveApiAssetUrl(`/api/meetings/${meetingId}/report?download=1`)}>{t('accountManager.aiAssistant.downloadReport')}</a><Link className="primary-button" to={`/account-manager/ai-assistant/review/${meetingId}`}>{t('accountManager.aiAssistant.reviewMeeting')}</Link></div></header><div className="omi-consent"><strong>{t('accountManager.aiAssistant.confidentialMeetingTitle')}</strong><span>{t('accountManager.aiAssistant.confidentialMeetingBody')}</span></div><Panel title={t('accountManager.aiAssistant.executiveSummary')}><p className="omi-summary">{bundle.summary?.summary || t('accountManager.aiAssistant.notMentioned')}</p></Panel><Panel title={t('accountManager.aiAssistant.fullTranscript')}><Transcript segments={bundle.segments} /></Panel></div>;
}

function RequirementEditor({ item, onChange }) {
  const { t } = useTranslation();
  return <div className="omi-review-item"><div className="omi-review-item__heading"><strong>{item.category.replaceAll('_', ' ')}</strong><Confidence value={item.confidence} /></div><textarea value={item.reviewedValue ?? item.value} onChange={(event) => onChange({ ...item, value: event.target.value, reviewedValue: event.target.value })} rows={2} aria-label={t('accountManager.aiAssistant.categoryValueLabel', { category: item.category })} /><small>{t('accountManager.aiAssistant.sourceLabel', { value: item.sourceReference || t('accountManager.aiAssistant.notMentioned') })}</small><select value={item.status} onChange={(event) => onChange({ ...item, status: event.target.value })} aria-label={t('accountManager.aiAssistant.reviewStatusLabel', { category: item.category })}><option value="pending">{t('accountManager.aiAssistant.pending')}</option><option value="approved">{t('accountManager.aiAssistant.approve')}</option><option value="rejected">{t('accountManager.aiAssistant.reject')}</option><option value="needs_information">{t('accountManager.aiAssistant.needsInformation')}</option></select></div>;
}

function ActionEditor({ item, onChange }) {
  const { t } = useTranslation();
  return <div className="omi-review-item"><div className="omi-review-item__heading"><input value={item.title} onChange={(event) => onChange({ ...item, title: event.target.value })} aria-label={t('accountManager.aiAssistant.actionItemTitleLabel')} /><Confidence value={item.confidence} /></div><textarea value={item.description} onChange={(event) => onChange({ ...item, description: event.target.value })} rows={2} aria-label={t('accountManager.aiAssistant.actionItemDescriptionLabel')} /><div className="omi-inline-fields"><label>{t('accountManager.aiAssistant.departmentLabel')}<select value={item.department} onChange={(event) => onChange({ ...item, department: event.target.value })}><option value="account_management">{t('accountManager.aiAssistant.departments.account_management')}</option><option value="studio">{t('accountManager.aiAssistant.departments.studio')}</option><option value="commercial">{t('accountManager.aiAssistant.departments.commercial')}</option><option value="photography">{t('accountManager.aiAssistant.departments.photography')}</option><option value="operations">{t('accountManager.aiAssistant.departments.operations')}</option><option value="production">{t('accountManager.aiAssistant.departments.production')}</option></select></label><label>{t('accountManager.aiAssistant.priorityLabel')}<select value={item.priority} onChange={(event) => onChange({ ...item, priority: event.target.value })}><option value="low">{t('accountManager.aiAssistant.priorities.low')}</option><option value="medium">{t('accountManager.aiAssistant.priorities.medium')}</option><option value="high">{t('accountManager.aiAssistant.priorities.high')}</option><option value="urgent">{t('accountManager.aiAssistant.priorities.urgent')}</option></select></label><label>{t('accountManager.aiAssistant.dueDateLabel')}<input type="date" value={item.dueDate?.slice(0, 10) || ''} onChange={(event) => onChange({ ...item, dueDate: event.target.value || null })} /></label><label>{t('accountManager.aiAssistant.decisionLabel')}<select value={item.approvalStatus} onChange={(event) => onChange({ ...item, approvalStatus: event.target.value })}><option value="pending">{t('accountManager.aiAssistant.pending')}</option><option value="approved">{t('accountManager.aiAssistant.approve')}</option><option value="rejected">{t('accountManager.aiAssistant.reject')}</option><option value="needs_information">{t('accountManager.aiAssistant.needsInformation')}</option></select></label></div><small>{t('accountManager.aiAssistant.sourceLabel', { value: item.sourceReference || t('accountManager.aiAssistant.omiActionSource') })}</small></div>;
}

function CalendarProposal({ item, onUpdated }) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(item);
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState('');
  async function save() { setWorking(true); try { const data = (await patchPortalResource(`calendar-proposals/${item.id}`, draft)).data; setDraft(data); onUpdated(data); setMessage(t('accountManager.aiAssistant.proposalSaved')); } catch (error) { setMessage(error.message); } finally { setWorking(false); } }
  async function decide(type, mode = 'calendar') { setWorking(true); try { const data = (await postPortalResource(`calendar-proposals/${item.id}/${type}`, type === 'accept' ? { ...draft, confirm: true, confirmDate: true, mode } : { reason: 'Rejected during meeting review.' })).data; const updated = data.proposal || data; setDraft(updated); onUpdated(updated); setMessage(type === 'accept' ? t('accountManager.aiAssistant.officialItemCreated') : t('accountManager.aiAssistant.proposalRejected')); } catch (error) { setMessage(error.message); } finally { setWorking(false); } }
  return <div className="omi-review-item omi-calendar-proposal"><div className="omi-review-item__heading"><input value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} aria-label={t('accountManager.aiAssistant.calendarProposalTitleLabel')} /><div><span className="omi-ai-label">{t('accountManager.aiAssistant.aiSuggested')}</span><Status value={draft.approvalStatus} /></div></div>{draft.requiresConfirmation ? <div className="omi-notice omi-notice--warning">{t('accountManager.aiAssistant.uncertainDateWarning')}</div> : null}<div className="omi-inline-fields"><label>{t('accountManager.aiAssistant.dateTimeLabel')}<input type="datetime-local" value={draft.proposedStartAt?.slice(0, 16) || ''} onChange={(event) => setDraft({ ...draft, proposedStartAt: event.target.value ? new Date(event.target.value).toISOString() : null })} /></label><label>{t('accountManager.aiAssistant.departmentLabel')}<input value={draft.department || ''} onChange={(event) => setDraft({ ...draft, department: event.target.value })} /></label><label>{t('accountManager.aiAssistant.priorityLabel')}<select value={draft.priority} onChange={(event) => setDraft({ ...draft, priority: event.target.value })}><option value="low">{t('accountManager.aiAssistant.priorities.low')}</option><option value="medium">{t('accountManager.aiAssistant.priorities.medium')}</option><option value="high">{t('accountManager.aiAssistant.priorities.high')}</option><option value="urgent">{t('accountManager.aiAssistant.priorities.urgent')}</option></select></label><label>{t('accountManager.aiAssistant.reminderLabel')}<select value={draft.reminderMinutes ?? ''} onChange={(event) => setDraft({ ...draft, reminderMinutes: event.target.value === '' ? null : Number(event.target.value) })}><option value="">{t('accountManager.aiAssistant.none')}</option><option value="10">{t('accountManager.aiAssistant.reminderOptions.10')}</option><option value="30">{t('accountManager.aiAssistant.reminderOptions.30')}</option><option value="60">{t('accountManager.aiAssistant.reminderOptions.60')}</option><option value="1440">{t('accountManager.aiAssistant.reminderOptions.1440')}</option></select></label></div><Confidence value={draft.confidence} />{message ? <small role="status">{message}</small> : null}<div className="omi-actions"><button type="button" className="text-button" onClick={save} disabled={working}>{t('accountManager.aiAssistant.saveChanges')}</button><button type="button" className="secondary-button" onClick={() => decide('reject')} disabled={working || !['pending_approval', 'needs_information'].includes(draft.approvalStatus)}>{t('accountManager.aiAssistant.reject')}</button><button type="button" className="secondary-button" onClick={() => decide('accept', 'task')} disabled={working || !['pending_approval', 'needs_information'].includes(draft.approvalStatus)}>{t('accountManager.aiAssistant.convertToTask')}</button><button type="button" className="primary-button" onClick={() => decide('accept', 'both')} disabled={working || !['pending_approval', 'needs_information'].includes(draft.approvalStatus)}>{t('accountManager.aiAssistant.acceptAsTaskAndCalendar')}</button></div></div>;
}

export function MeetingReviewPage({ meetingId }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const resource = useResource(async () => {
    const [meeting, clients, events] = await Promise.all([getPortalResource(`meetings/${encodeURIComponent(meetingId)}`, { forceRefresh: true }), getPortalResource('account-manager/clients?pageSize=200'), getPortalResource('account-manager/events?pageSize=200')]);
    return { bundle: meeting.data, clients: clients.data.items || clients.data, events: events.data.items || events.data };
  }, [meetingId]);
  const [draft, setDraft] = useState(null); const [working, setWorking] = useState(false); const [message, setMessage] = useState('');
  const [newClientName, setNewClientName] = useState('');
  const [newEvent, setNewEvent] = useState({ name: '', eventDate: '' });
  useEffect(() => { if (resource.data?.bundle) setDraft(resource.data.bundle); }, [resource.data]);
  const filteredEvents = useMemo(() => (resource.data?.events || []).filter((event) => !draft?.meeting.clientId || String(event.clientId) === String(draft.meeting.clientId)), [draft?.meeting.clientId, resource.data?.events]);
  if (resource.loading || !draft) return <LoadingState label={t('accountManager.aiAssistant.loadingMeetingReview')} />;
  if (resource.error) return <ErrorNotice error={resource.error} onRetry={resource.reload} />;
  function updateRequirement(next) { setDraft((current) => ({ ...current, requirements: current.requirements.map((item) => item.id === next.id ? next : item) })); }
  function updateAction(next) { setDraft((current) => ({ ...current, actions: current.actions.map((item) => item.id === next.id ? next : item) })); }
  function updateCalendarProposal(next) { setDraft((current) => ({ ...current, calendarProposals: current.calendarProposals.map((item) => item.id === next.id ? next : item) })); }
  async function createClientDraft() {
    if (!newClientName.trim()) return;
    setWorking(true); setMessage('');
    try {
      const client = (await postPortalResource('account-manager/clients', { name: newClientName.trim(), status: 'draft' })).data;
      resource.setData({ ...resource.data, clients: [...resource.data.clients, client], bundle: { ...resource.data.bundle, meeting: { ...resource.data.bundle.meeting, clientId: client.id, eventId: null } } });
      setDraft((current) => ({ ...current, meeting: { ...current.meeting, clientId: client.id, eventId: null } }));
      setNewClientName(''); setMessage(t('accountManager.aiAssistant.clientDraftCreated', { name: client.name }));
    } catch (error) { setMessage(error.message); } finally { setWorking(false); }
  }
  async function createEventDraft() {
    if (!draft.meeting.clientId || !newEvent.name.trim() || !newEvent.eventDate) return;
    setWorking(true); setMessage('');
    try {
      const event = (await postPortalResource('account-manager/events', { clientId: draft.meeting.clientId, name: newEvent.name.trim(), eventDate: newEvent.eventDate, status: 'draft' })).data;
      resource.setData({ ...resource.data, events: [...resource.data.events, event], bundle: { ...resource.data.bundle, meeting: { ...resource.data.bundle.meeting, eventId: event.id } } });
      setDraft((current) => ({ ...current, meeting: { ...current.meeting, eventId: event.id } }));
      setNewEvent({ name: '', eventDate: '' }); setMessage(t('accountManager.aiAssistant.eventDraftCreated', { name: event.name || event.eventName }));
    } catch (error) { setMessage(error.message); } finally { setWorking(false); }
  }
  async function bulkCalendarDecision(decision) {
    const pending = draft.calendarProposals.filter((item) => ['pending_approval', 'needs_information'].includes(item.approvalStatus));
    const selected = decision === 'accept' ? pending.filter((item) => item.proposedStartAt) : pending;
    if (!selected.length) { setMessage(decision === 'accept' ? t('accountManager.aiAssistant.noDatedPending') : t('accountManager.aiAssistant.noPendingReject')); return; }
    const verb = decision === 'accept' ? t('accountManager.aiAssistant.acceptVerb') : t('accountManager.aiAssistant.rejectVerb');
    if (!window.confirm(t('accountManager.aiAssistant.confirmPrompt', { verb }))) return;
    setWorking(true); setMessage('');
    try {
      const payload = { proposalIds: selected.map((item) => item.id), confirm: true, confirmDate: true, mode: 'both', reason: 'Bulk decision during meeting review.' };
      const result = (await postPortalResource(`calendar-proposals/${decision}-bulk`, payload)).data;
      for (const entry of result.results) updateCalendarProposal(entry.proposal || entry);
      setMessage(decision === 'accept' ? t('accountManager.aiAssistant.acceptedCount', { count: result.updatedCount }) : t('accountManager.aiAssistant.rejectedCount', { count: result.updatedCount }));
    } catch (error) { setMessage(error.message); } finally { setWorking(false); }
  }
  async function save(markReviewed = false) { setWorking(true); setMessage(''); try { await patchPortalResource(`meetings/${meetingId}/review`, { clientId: draft.meeting.clientId, eventId: draft.meeting.eventId, requirements: draft.requirements.map((item) => ({ id: item.id, value: item.reviewedValue ?? item.value, status: item.status })), actions: draft.actions, notes: draft.review?.notes || '' }); if (markReviewed) { const result = (await postPortalResource(`meetings/${meetingId}/approve`, { approveAllValid: true })).data; setDraft(result); setMessage(t('accountManager.aiAssistant.meetingReviewedMessage')); } else setMessage(t('accountManager.aiAssistant.reviewDraftSaved')); } catch (error) { setMessage(error.message); } finally { setWorking(false); } }
  async function createTasks() { if (!window.confirm(t('accountManager.aiAssistant.createTasksConfirm'))) return; setWorking(true); try { const result = (await postPortalResource(`meetings/${meetingId}/create-tasks`, { confirm: true })).data; setMessage(t('accountManager.aiAssistant.createdTasksMessage', { count: result.createdCount })); await resource.reload(); } catch (error) { setMessage(error.message); } finally { setWorking(false); } }
  async function sendStudioBrief() { if (!window.confirm(t('accountManager.aiAssistant.sendStudioBriefConfirm'))) return; setWorking(true); try { const request = (await postPortalResource(`meetings/${meetingId}/create-studio-brief`, { confirm: true })).data; setMessage(t('accountManager.aiAssistant.studioBriefCreated', { id: request.requestNumber || request.id })); } catch (error) { setMessage(error.message); } finally { setWorking(false); } }
  return <div className="omi-page"><header className="omi-page__hero"><div><p className="eyebrow">{t('accountManager.aiAssistant.humanReviewRequired')}</p><h1>{draft.meeting.title}</h1><p>{draft.meeting.startedAt ? new Date(draft.meeting.startedAt).toLocaleString() : t('accountManager.aiAssistant.dateNotMentioned')} · <Status value={draft.meeting.reviewStatus} /></p></div><div className="omi-actions"><button className="secondary-button" type="button" onClick={() => navigate(`/account-manager/ai-assistant/meetings/${meetingId}`)}>{t('accountManager.aiAssistant.transcript')}</button><a className="secondary-button" href={resolveApiAssetUrl(`/api/meetings/${meetingId}/report?download=1`)}>{t('accountManager.aiAssistant.downloadReport')}</a></div></header><div className="omi-consent"><strong>{t('accountManager.aiAssistant.approvalBoundaryTitle')}</strong><span>{t('accountManager.aiAssistant.approvalBoundaryBody')}</span></div>{message ? <div className="omi-notice" role="status">{message}</div> : null}
    <Panel title={t('accountManager.aiAssistant.meetingEventMatch')}><div className="omi-inline-fields"><label>{t('accountManager.labels.client')}<select value={draft.meeting.clientId || ''} onChange={(event) => setDraft({ ...draft, meeting: { ...draft.meeting, clientId: event.target.value || null, eventId: null } })}><option value="">{t('accountManager.aiAssistant.needsConfirmation')}</option>{resource.data.clients.map((client) => <option key={client.id} value={client.id}>{client.name}</option>)}</select></label><label>{t('accountManager.labels.event')}<select value={draft.meeting.eventId || ''} onChange={(event) => setDraft({ ...draft, meeting: { ...draft.meeting, eventId: event.target.value || null } })}><option value="">{t('accountManager.aiAssistant.needsConfirmation')}</option>{filteredEvents.map((event) => <option key={event.id} value={event.id}>{event.name || event.eventName}</option>)}</select></label></div><div className="omi-inline-fields omi-draft-creation"><label>{t('accountManager.aiAssistant.newClientDraftLabel')}<input value={newClientName} onChange={(event) => setNewClientName(event.target.value)} placeholder={t('accountManager.aiAssistant.clientNamePlaceholder')} /></label><button type="button" className="secondary-button" disabled={working || !newClientName.trim()} onClick={createClientDraft}>{t('accountManager.aiAssistant.createClientDraft')}</button><label>{t('accountManager.aiAssistant.newEventDraftLabel')}<input value={newEvent.name} onChange={(event) => setNewEvent({ ...newEvent, name: event.target.value })} placeholder={t('accountManager.aiAssistant.eventNamePlaceholder')} /></label><label>{t('accountManager.aiAssistant.eventDateLabel')}<input type="date" value={newEvent.eventDate} onChange={(event) => setNewEvent({ ...newEvent, eventDate: event.target.value })} /></label><button type="button" className="secondary-button" disabled={working || !draft.meeting.clientId || !newEvent.name.trim() || !newEvent.eventDate} onClick={createEventDraft}>{t('accountManager.aiAssistant.createEventDraft')}</button></div></Panel>
    <Panel title={t('accountManager.aiAssistant.aiSummary')}><p className="omi-summary">{draft.summary?.summary || t('accountManager.aiAssistant.notMentioned')}</p></Panel>
    <Panel title={t('accountManager.aiAssistant.extractedRequirements')}><div className="omi-review-list">{draft.requirements.length ? draft.requirements.map((item) => <RequirementEditor key={item.id} item={item} onChange={updateRequirement} />) : <p>{t('accountManager.aiAssistant.notMentioned')}</p>}</div></Panel>
    <Panel title={t('accountManager.aiAssistant.proposedTasks')}><div className="omi-review-list">{draft.actions.length ? draft.actions.map((item) => <ActionEditor key={item.id} item={item} onChange={updateAction} />) : <p>{t('accountManager.aiAssistant.noProposedTasks')}</p>}</div></Panel>
    <Panel title={t('accountManager.aiAssistant.proposedCalendarItems')} action={<div className="omi-actions"><button type="button" className="secondary-button" disabled={working} onClick={() => bulkCalendarDecision('reject')}>{t('accountManager.aiAssistant.rejectAllPending')}</button><button type="button" className="primary-button" disabled={working} onClick={() => bulkCalendarDecision('accept')}>{t('accountManager.aiAssistant.acceptAllValid')}</button></div>}><p>{t('accountManager.aiAssistant.calendarBulkNotice')}</p><div className="omi-review-list">{draft.calendarProposals.length ? draft.calendarProposals.map((item) => <CalendarProposal key={item.id} item={item} onUpdated={updateCalendarProposal} />) : <p>{t('accountManager.aiAssistant.noCalendarProposals')}</p>}</div></Panel>
    <footer className="omi-review-footer"><button type="button" className="secondary-button" disabled={working} onClick={() => save(false)}>{t('accountManager.aiAssistant.saveDraft')}</button><button type="button" className="primary-button" disabled={working} onClick={() => save(true)}>{t('accountManager.aiAssistant.approveAndMarkReviewed')}</button><button type="button" className="secondary-button" disabled={working || draft.meeting.reviewStatus !== 'reviewed'} onClick={createTasks}>{t('accountManager.aiAssistant.createApprovedTasks')}</button><button type="button" className="secondary-button" disabled={working || draft.meeting.reviewStatus !== 'reviewed'} onClick={sendStudioBrief}>{t('accountManager.aiAssistant.approveAndSendToStudio')}</button></footer>
  </div>;
}

export function ClientKnowledgePage() {
  const { t } = useTranslation();
  const clients = useResource(async () => (await getPortalResource('account-manager/clients?pageSize=200')).data.items || [], []);
  const [clientId, setClientId] = useState(''); const [items, setItems] = useState([]); const [error, setError] = useState('');
  useEffect(() => { if (!clientId) { setItems([]); return; } getPortalResource(`clients/${clientId}/knowledge`, { forceRefresh: true }).then((result) => setItems(result.data)).catch((requestError) => setError(requestError.message)); }, [clientId]);
  return <div className="omi-page"><header className="omi-page__hero"><div><p className="eyebrow">{t('accountManager.aiAssistant.eyebrow')}</p><h1>{t('accountManager.aiAssistant.clientKnowledgeTitle')}</h1><p>{t('accountManager.aiAssistant.clientKnowledgeIntro')}</p></div></header><ErrorNotice error={clients.error || error} /><Panel title={t('accountManager.aiAssistant.approvedClientPreferences')}><label className="omi-field">{t('accountManager.labels.client')}<select value={clientId} onChange={(event) => { setClientId(event.target.value); setError(''); }}><option value="">{t('accountManager.aiAssistant.selectClient')}</option>{(clients.data || []).map((client) => <option value={client.id} key={client.id}>{client.name}</option>)}</select></label>{clientId && !items.length ? <EmptyState title={t('accountManager.aiAssistant.noApprovedKnowledgeTitle')} message={t('accountManager.aiAssistant.noApprovedKnowledgeMessage')} /> : <ul className="omi-knowledge-list">{items.map((item) => <li key={item.id}><p>{item.content}</p><small>{t('accountManager.aiAssistant.sourceMeeting', { id: item.sourceMeetingId })} · <Status value={item.status} /></small></li>)}</ul>}</Panel></div>;
}

export function AiAssistantPage({ view = 'meetings', meetingId }) {
  if (view === 'connection') return <OmiConnectionPage />;
  if (view === 'knowledge') return <ClientKnowledgePage />;
  if (view === 'review') return meetingId ? <MeetingReviewPage meetingId={meetingId} /> : <MeetingsPage reviewOnly />;
  if (meetingId) return <MeetingDetailPage meetingId={meetingId} />;
  return <MeetingsPage />;
}
