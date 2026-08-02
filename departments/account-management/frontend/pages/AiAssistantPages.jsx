import { useEffect, useMemo, useState } from 'react';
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
  const score = Math.round(Number(value || 0) * 100);
  const label = score >= 80 ? 'High confidence' : score >= 60 ? 'Medium confidence' : 'Low confidence — review required';
  return <span className="omi-confidence" title={`${score}% confidence`}><span>{label}</span><strong>{score}%</strong></span>;
}

function ErrorNotice({ error, onRetry }) {
  if (!error) return null;
  return <div className="omi-notice omi-notice--error" role="alert"><span>{error}</span>{onRetry ? <button type="button" className="text-button" onClick={onRetry}>Retry</button> : null}</div>;
}

function useResource(loader, dependencies = []) {
  const [state, setState] = useState({ loading: true, data: null, error: '' });
  const load = async () => {
    setState((current) => ({ ...current, loading: true, error: '' }));
    try { setState({ loading: false, data: await loader(), error: '' }); }
    catch (error) { setState({ loading: false, data: null, error: error.message || 'Unable to load this resource.' }); }
  };
  useEffect(() => { void load(); }, dependencies);
  return { ...state, reload: load, setData: (data) => setState((current) => ({ ...current, data })) };
}

export function OmiConnectionPage() {
  const resource = useResource(async () => (await getPortalResource('integrations/omi/status', { forceRefresh: true })).data, []);
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState('');
  async function act(path) {
    setWorking(true); setMessage('');
    try { await postPortalResource(path); await resource.reload(); setMessage(path.endsWith('disconnect') ? 'Omi disconnected. Imported Paradigm records were retained.' : 'Omi connection enabled.'); }
    catch (error) { setMessage(error.message); }
    finally { setWorking(false); }
  }
  if (resource.loading) return <LoadingState label="Checking Omi connection" />;
  return <div className="omi-page">
    <header className="omi-page__hero"><div><p className="eyebrow">AI Assistant</p><h1>Omi Connection</h1><p>Omi supplies conversations and transcripts. Paradigm remains the source of truth for clients, events, tasks, calendars, and approvals.</p></div><Status value={resource.data?.connected ? 'connected' : resource.data?.enabled ? 'disconnected' : 'disabled'} /></header>
    <ErrorNotice error={resource.error} onRetry={resource.reload} />
    {message ? <div className="omi-notice" role="status">{message}</div> : null}
    {!resource.data?.enabled ? <EmptyState title="Omi is disabled" message="Set OMI_ENABLED=true on the backend and VITE_OMI_ENABLED=true when building the frontend." /> : <>
      <div className="omi-consent"><strong>Recording consent required</strong><span>{resource.data.recordingConsentNotice}</span></div>
      <Panel title="Connection status">
        <dl className="omi-definition-grid"><div><dt>Provider</dt><dd>{resource.data.provider}</dd></div><div><dt>Status</dt><dd>{resource.data.connection?.status || 'Disconnected'}</dd></div><div><dt>Last sync</dt><dd>{resource.data.connection?.lastSyncedAt ? new Date(resource.data.connection.lastSyncedAt).toLocaleString() : 'Never'}</dd></div><div><dt>Production OAuth</dt><dd>{resource.data.oauthAvailable ? 'Available' : 'Pending registered Omi app'}</dd></div></dl>
        <div className="omi-actions">{resource.data.connected ? <button type="button" className="secondary-button" disabled={working} onClick={() => act('integrations/omi/disconnect')}>Disconnect</button> : <button type="button" className="primary-button" disabled={working} onClick={() => act('integrations/omi/connect-development')}>Enable development connection</button>}<a className="text-button" href={resource.data.officialDocs} target="_blank" rel="noreferrer">Official Omi documentation</a></div>
      </Panel>
    </>}
  </div>;
}

export function MeetingsPage({ reviewOnly = false }) {
  const navigate = useNavigate();
  const meetings = useResource(async () => (await getPortalResource(`meetings${reviewOnly ? '?reviewStatus=pending' : ''}`, { forceRefresh: true })).data, [reviewOnly]);
  const [syncing, setSyncing] = useState(false);
  const [message, setMessage] = useState('');
  async function sync() {
    setSyncing(true); setMessage('');
    try { const result = (await postPortalResource('integrations/omi/sync', { pageSize: 25, maxPages: 4 })).data; setMessage(`Imported ${result.importedCount}; skipped ${result.duplicateCount} duplicate${result.duplicateCount === 1 ? '' : 's'}.`); await meetings.reload(); }
    catch (error) { setMessage(error.message); }
    finally { setSyncing(false); }
  }
  return <div className="omi-page">
    <header className="omi-page__hero"><div><p className="eyebrow">AI Assistant</p><h1>{reviewOnly ? 'Meeting Review Queue' : 'Meetings'}</h1><p>Transcripts and AI suggestions stay private until an authorized reviewer approves them.</p></div><div className="omi-actions"><Link className="secondary-button" to="/account-manager/ai-assistant/connection">Omi connection</Link><button type="button" className="primary-button" onClick={sync} disabled={syncing}>{syncing ? 'Synchronizing…' : 'Sync conversations'}</button></div></header>
    {message ? <div className="omi-notice" role="status">{message}</div> : null}<ErrorNotice error={meetings.error} onRetry={meetings.reload} />
    {meetings.loading ? <LoadingState label="Loading meetings" /> : !meetings.data?.length ? <EmptyState title="No meetings found" message="Connect Omi and synchronize conversations to create a review package." /> : <div className="omi-meeting-grid">{meetings.data.map((meeting) => <article className="portal-panel omi-meeting-card" key={meeting.id}><div><Status value={meeting.processingStatus} /><span className="omi-meeting-card__date">{meeting.startedAt ? new Date(meeting.startedAt).toLocaleString() : 'Date not mentioned'}</span></div><h2>{meeting.title}</h2><p>{meeting.language || 'Language not reported'} · {meeting.eventId ? 'Event linked' : 'Event needs confirmation'}</p><div className="omi-actions"><button className="secondary-button" type="button" onClick={() => navigate(`/account-manager/ai-assistant/meetings/${meeting.id}`)}>Open transcript</button><button className="primary-button" type="button" onClick={() => navigate(`/account-manager/ai-assistant/review/${meeting.id}`)}>Review</button></div></article>)}</div>}
  </div>;
}

function Transcript({ segments }) {
  return <ol className="omi-transcript">{segments.map((segment) => <li id={`segment-${segment.id}`} key={segment.id}><span>{segment.start == null ? '—' : `${Math.floor(segment.start / 60)}:${String(Math.floor(segment.start % 60)).padStart(2, '0')}`}</span><div><strong>{segment.speaker}</strong><p>{segment.text}</p></div></li>)}</ol>;
}

export function MeetingDetailPage({ meetingId }) {
  const resource = useResource(async () => (await getPortalResource(`meetings/${encodeURIComponent(meetingId)}`, { forceRefresh: true })).data, [meetingId]);
  if (resource.loading) return <LoadingState label="Loading private meeting transcript" />;
  if (resource.error) return <ErrorNotice error={resource.error} onRetry={resource.reload} />;
  const bundle = resource.data;
  return <div className="omi-page"><header className="omi-page__hero"><div><p className="eyebrow">Meeting transcript</p><h1>{bundle.meeting.title}</h1><p>{bundle.meeting.startedAt ? new Date(bundle.meeting.startedAt).toLocaleString() : 'Date not mentioned'} · <Status value={bundle.meeting.status} /></p></div><div className="omi-actions"><a className="secondary-button" href={resolveApiAssetUrl(`/api/meetings/${meetingId}/report?download=1`)}>Download report</a><Link className="primary-button" to={`/account-manager/ai-assistant/review/${meetingId}`}>Review meeting</Link></div></header><div className="omi-consent"><strong>Confidential meeting data</strong><span>Viewing, downloading, and opening audio are audited. Share only with assigned, authorized users.</span></div><Panel title="Executive summary"><p className="omi-summary">{bundle.summary?.summary || 'Not mentioned'}</p></Panel><Panel title="Full transcript"><Transcript segments={bundle.segments} /></Panel></div>;
}

function RequirementEditor({ item, onChange }) {
  return <div className="omi-review-item"><div className="omi-review-item__heading"><strong>{item.category.replaceAll('_', ' ')}</strong><Confidence value={item.confidence} /></div><textarea value={item.reviewedValue ?? item.value} onChange={(event) => onChange({ ...item, value: event.target.value, reviewedValue: event.target.value })} rows={2} aria-label={`${item.category} extracted value`} /><small>Source: {item.sourceReference || 'Not mentioned'}</small><select value={item.status} onChange={(event) => onChange({ ...item, status: event.target.value })} aria-label={`${item.category} review status`}><option value="pending">Pending</option><option value="approved">Approve</option><option value="rejected">Reject</option><option value="needs_information">Needs information</option></select></div>;
}

function ActionEditor({ item, onChange }) {
  return <div className="omi-review-item"><div className="omi-review-item__heading"><input value={item.title} onChange={(event) => onChange({ ...item, title: event.target.value })} aria-label="Action item title" /><Confidence value={item.confidence} /></div><textarea value={item.description} onChange={(event) => onChange({ ...item, description: event.target.value })} rows={2} aria-label="Action item description" /><div className="omi-inline-fields"><label>Department<select value={item.department} onChange={(event) => onChange({ ...item, department: event.target.value })}><option value="account_management">Account Manager</option><option value="studio">Studio</option><option value="commercial">Commercial</option><option value="photography">Photography</option><option value="operations">Operations</option><option value="production">Production</option></select></label><label>Priority<select value={item.priority} onChange={(event) => onChange({ ...item, priority: event.target.value })}><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="urgent">Urgent</option></select></label><label>Due date<input type="date" value={item.dueDate?.slice(0, 10) || ''} onChange={(event) => onChange({ ...item, dueDate: event.target.value || null })} /></label><label>Decision<select value={item.approvalStatus} onChange={(event) => onChange({ ...item, approvalStatus: event.target.value })}><option value="pending">Pending</option><option value="approved">Approve</option><option value="rejected">Reject</option><option value="needs_information">Needs information</option></select></label></div><small>Source: {item.sourceReference || 'Omi structured action item'}</small></div>;
}

function CalendarProposal({ item, onUpdated }) {
  const [draft, setDraft] = useState(item);
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState('');
  async function save() { setWorking(true); try { const data = (await patchPortalResource(`calendar-proposals/${item.id}`, draft)).data; setDraft(data); onUpdated(data); setMessage('Proposal saved.'); } catch (error) { setMessage(error.message); } finally { setWorking(false); } }
  async function decide(type, mode = 'calendar') { setWorking(true); try { const data = (await postPortalResource(`calendar-proposals/${item.id}/${type}`, type === 'accept' ? { ...draft, confirm: true, confirmDate: true, mode } : { reason: 'Rejected during meeting review.' })).data; const updated = data.proposal || data; setDraft(updated); onUpdated(updated); setMessage(type === 'accept' ? 'Official item created.' : 'Proposal rejected.'); } catch (error) { setMessage(error.message); } finally { setWorking(false); } }
  return <div className="omi-review-item omi-calendar-proposal"><div className="omi-review-item__heading"><input value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} aria-label="Calendar proposal title" /><div><span className="omi-ai-label">AI Suggested</span><Status value={draft.approvalStatus} /></div></div>{draft.requiresConfirmation ? <div className="omi-notice omi-notice--warning">The transcript date is uncertain. Confirm the date, assignee, and deadline before approval.</div> : null}<div className="omi-inline-fields"><label>Date and time<input type="datetime-local" value={draft.proposedStartAt?.slice(0, 16) || ''} onChange={(event) => setDraft({ ...draft, proposedStartAt: event.target.value ? new Date(event.target.value).toISOString() : null })} /></label><label>Department<input value={draft.department || ''} onChange={(event) => setDraft({ ...draft, department: event.target.value })} /></label><label>Priority<select value={draft.priority} onChange={(event) => setDraft({ ...draft, priority: event.target.value })}><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="urgent">Urgent</option></select></label><label>Reminder<select value={draft.reminderMinutes ?? ''} onChange={(event) => setDraft({ ...draft, reminderMinutes: event.target.value === '' ? null : Number(event.target.value) })}><option value="">None</option><option value="10">10 minutes</option><option value="30">30 minutes</option><option value="60">1 hour</option><option value="1440">1 day</option></select></label></div><Confidence value={draft.confidence} />{message ? <small role="status">{message}</small> : null}<div className="omi-actions"><button type="button" className="text-button" onClick={save} disabled={working}>Save changes</button><button type="button" className="secondary-button" onClick={() => decide('reject')} disabled={working || !['pending_approval', 'needs_information'].includes(draft.approvalStatus)}>Reject</button><button type="button" className="secondary-button" onClick={() => decide('accept', 'task')} disabled={working || !['pending_approval', 'needs_information'].includes(draft.approvalStatus)}>Convert to task</button><button type="button" className="primary-button" onClick={() => decide('accept', 'both')} disabled={working || !['pending_approval', 'needs_information'].includes(draft.approvalStatus)}>Accept as task + calendar</button></div></div>;
}

export function MeetingReviewPage({ meetingId }) {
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
  if (resource.loading || !draft) return <LoadingState label="Loading meeting review" />;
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
      setNewClientName(''); setMessage(`Client draft ${client.name} created and selected.`);
    } catch (error) { setMessage(error.message); } finally { setWorking(false); }
  }
  async function createEventDraft() {
    if (!draft.meeting.clientId || !newEvent.name.trim() || !newEvent.eventDate) return;
    setWorking(true); setMessage('');
    try {
      const event = (await postPortalResource('account-manager/events', { clientId: draft.meeting.clientId, name: newEvent.name.trim(), eventDate: newEvent.eventDate, status: 'draft' })).data;
      resource.setData({ ...resource.data, events: [...resource.data.events, event], bundle: { ...resource.data.bundle, meeting: { ...resource.data.bundle.meeting, eventId: event.id } } });
      setDraft((current) => ({ ...current, meeting: { ...current.meeting, eventId: event.id } }));
      setNewEvent({ name: '', eventDate: '' }); setMessage(`Event draft ${event.name || event.eventName} created and selected.`);
    } catch (error) { setMessage(error.message); } finally { setWorking(false); }
  }
  async function bulkCalendarDecision(decision) {
    const pending = draft.calendarProposals.filter((item) => ['pending_approval', 'needs_information'].includes(item.approvalStatus));
    const selected = decision === 'accept' ? pending.filter((item) => item.proposedStartAt) : pending;
    if (!selected.length) { setMessage(decision === 'accept' ? 'No dated pending proposals are ready for bulk acceptance.' : 'No pending proposals to reject.'); return; }
    const verb = decision === 'accept' ? 'accept all dated proposals as tasks and calendar items' : 'reject all pending proposals';
    if (!window.confirm(`Are you sure you want to ${verb}?`)) return;
    setWorking(true); setMessage('');
    try {
      const payload = { proposalIds: selected.map((item) => item.id), confirm: true, confirmDate: true, mode: 'both', reason: 'Bulk decision during meeting review.' };
      const result = (await postPortalResource(`calendar-proposals/${decision}-bulk`, payload)).data;
      for (const entry of result.results) updateCalendarProposal(entry.proposal || entry);
      setMessage(`${result.updatedCount} calendar proposal${result.updatedCount === 1 ? '' : 's'} ${decision === 'accept' ? 'accepted' : 'rejected'}.`);
    } catch (error) { setMessage(error.message); } finally { setWorking(false); }
  }
  async function save(markReviewed = false) { setWorking(true); setMessage(''); try { await patchPortalResource(`meetings/${meetingId}/review`, { clientId: draft.meeting.clientId, eventId: draft.meeting.eventId, requirements: draft.requirements.map((item) => ({ id: item.id, value: item.reviewedValue ?? item.value, status: item.status })), actions: draft.actions, notes: draft.review?.notes || '' }); if (markReviewed) { const result = (await postPortalResource(`meetings/${meetingId}/approve`, { approveAllValid: true })).data; setDraft(result); setMessage('Meeting marked reviewed. AI suggestions still require explicit task/calendar creation.'); } else setMessage('Review draft saved.'); } catch (error) { setMessage(error.message); } finally { setWorking(false); } }
  async function createTasks() { if (!window.confirm('Create official Paradigm tasks only from the approved proposed tasks?')) return; setWorking(true); try { const result = (await postPortalResource(`meetings/${meetingId}/create-tasks`, { confirm: true })).data; setMessage(`Created ${result.createdCount} official task${result.createdCount === 1 ? '' : 's'}.`); await resource.reload(); } catch (error) { setMessage(error.message); } finally { setWorking(false); } }
  async function sendStudioBrief() { if (!window.confirm('Approve and send this reviewed information to the existing Studio request workflow?')) return; setWorking(true); try { const request = (await postPortalResource(`meetings/${meetingId}/create-studio-brief`, { confirm: true })).data; setMessage(`Studio brief draft ${request.requestNumber || request.id} created.`); } catch (error) { setMessage(error.message); } finally { setWorking(false); } }
  return <div className="omi-page"><header className="omi-page__hero"><div><p className="eyebrow">Human review required</p><h1>{draft.meeting.title}</h1><p>{draft.meeting.startedAt ? new Date(draft.meeting.startedAt).toLocaleString() : 'Date not mentioned'} · <Status value={draft.meeting.reviewStatus} /></p></div><div className="omi-actions"><button className="secondary-button" type="button" onClick={() => navigate(`/account-manager/ai-assistant/meetings/${meetingId}`)}>Transcript</button><a className="secondary-button" href={resolveApiAssetUrl(`/api/meetings/${meetingId}/report?download=1`)}>Download report</a></div></header><div className="omi-consent"><strong>Approval boundary</strong><span>Nothing below becomes an official task or calendar item until an authorized reviewer confirms it.</span></div>{message ? <div className="omi-notice" role="status">{message}</div> : null}
    <Panel title="Meeting and event match"><div className="omi-inline-fields"><label>Client<select value={draft.meeting.clientId || ''} onChange={(event) => setDraft({ ...draft, meeting: { ...draft.meeting, clientId: event.target.value || null, eventId: null } })}><option value="">Needs confirmation</option>{resource.data.clients.map((client) => <option key={client.id} value={client.id}>{client.name}</option>)}</select></label><label>Event<select value={draft.meeting.eventId || ''} onChange={(event) => setDraft({ ...draft, meeting: { ...draft.meeting, eventId: event.target.value || null } })}><option value="">Needs confirmation</option>{filteredEvents.map((event) => <option key={event.id} value={event.id}>{event.name || event.eventName}</option>)}</select></label></div><div className="omi-inline-fields omi-draft-creation"><label>New client draft<input value={newClientName} onChange={(event) => setNewClientName(event.target.value)} placeholder="Client name" /></label><button type="button" className="secondary-button" disabled={working || !newClientName.trim()} onClick={createClientDraft}>Create client draft</button><label>New event draft<input value={newEvent.name} onChange={(event) => setNewEvent({ ...newEvent, name: event.target.value })} placeholder="Event name" /></label><label>Event date<input type="date" value={newEvent.eventDate} onChange={(event) => setNewEvent({ ...newEvent, eventDate: event.target.value })} /></label><button type="button" className="secondary-button" disabled={working || !draft.meeting.clientId || !newEvent.name.trim() || !newEvent.eventDate} onClick={createEventDraft}>Create event draft</button></div></Panel>
    <Panel title="AI summary"><p className="omi-summary">{draft.summary?.summary || 'Not mentioned'}</p></Panel>
    <Panel title="Extracted requirements"><div className="omi-review-list">{draft.requirements.length ? draft.requirements.map((item) => <RequirementEditor key={item.id} item={item} onChange={updateRequirement} />) : <p>Not mentioned</p>}</div></Panel>
    <Panel title="Proposed tasks"><div className="omi-review-list">{draft.actions.length ? draft.actions.map((item) => <ActionEditor key={item.id} item={item} onChange={updateAction} />) : <p>No proposed tasks.</p>}</div></Panel>
    <Panel title="Proposed Calendar Items" action={<div className="omi-actions"><button type="button" className="secondary-button" disabled={working} onClick={() => bulkCalendarDecision('reject')}>Reject all pending</button><button type="button" className="primary-button" disabled={working} onClick={() => bulkCalendarDecision('accept')}>Accept all valid items</button></div>}><p>This item was generated from a meeting transcript. Please confirm the date, assignee and deadline before adding it to the official calendar. Bulk acceptance excludes undated items.</p><div className="omi-review-list">{draft.calendarProposals.length ? draft.calendarProposals.map((item) => <CalendarProposal key={item.id} item={item} onUpdated={updateCalendarProposal} />) : <p>No calendar proposals.</p>}</div></Panel>
    <footer className="omi-review-footer"><button type="button" className="secondary-button" disabled={working} onClick={() => save(false)}>Save draft</button><button type="button" className="primary-button" disabled={working} onClick={() => save(true)}>Approve valid information & mark reviewed</button><button type="button" className="secondary-button" disabled={working || draft.meeting.reviewStatus !== 'reviewed'} onClick={createTasks}>Create approved tasks</button><button type="button" className="secondary-button" disabled={working || draft.meeting.reviewStatus !== 'reviewed'} onClick={sendStudioBrief}>Approve and Send to Studio</button></footer>
  </div>;
}

export function ClientKnowledgePage() {
  const clients = useResource(async () => (await getPortalResource('account-manager/clients?pageSize=200')).data.items || [], []);
  const [clientId, setClientId] = useState(''); const [items, setItems] = useState([]); const [error, setError] = useState('');
  useEffect(() => { if (!clientId) { setItems([]); return; } getPortalResource(`clients/${clientId}/knowledge`, { forceRefresh: true }).then((result) => setItems(result.data)).catch((requestError) => setError(requestError.message)); }, [clientId]);
  return <div className="omi-page"><header className="omi-page__hero"><div><p className="eyebrow">AI Assistant</p><h1>Client Knowledge</h1><p>Only stable, human-approved preferences belong here. One-time requests and deadlines are rejected.</p></div></header><ErrorNotice error={clients.error || error} /><Panel title="Approved client preferences"><label className="omi-field">Client<select value={clientId} onChange={(event) => { setClientId(event.target.value); setError(''); }}><option value="">Select a client</option>{(clients.data || []).map((client) => <option value={client.id} key={client.id}>{client.name}</option>)}</select></label>{clientId && !items.length ? <EmptyState title="No approved client knowledge" message="Approve a stable preference from a linked meeting to add it here." /> : <ul className="omi-knowledge-list">{items.map((item) => <li key={item.id}><p>{item.content}</p><small>Source meeting: {item.sourceMeetingId} · <Status value={item.status} /></small></li>)}</ul>}</Panel></div>;
}

export function AiAssistantPage({ view = 'meetings', meetingId }) {
  if (view === 'connection') return <OmiConnectionPage />;
  if (view === 'knowledge') return <ClientKnowledgePage />;
  if (view === 'review') return meetingId ? <MeetingReviewPage meetingId={meetingId} /> : <MeetingsPage reviewOnly />;
  if (meetingId) return <MeetingDetailPage meetingId={meetingId} />;
  return <MeetingsPage />;
}
