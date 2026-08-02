import { randomUUID } from 'node:crypto';
import { env, usingPostgres } from '../config/env.js';
import { listRows } from './dataStore.service.js';
import { writeAuditLog } from './audit.service.js';
import { createNotification } from './notification.service.js';
import { createTask } from './portalData.service.js';
import { createCalendarEvent } from './phase2Persistence.service.js';
import { createAccountManagerStudioRequest } from './accountManagerRequests.service.js';
import { searchMediaSemantically } from './mediaSemanticSearch.service.js';
import { assignedEventIdSet, assertAssignedClient, assertAssignedEvent, isAccountManagerSupervisor } from './accountManagerPolicy.service.js';
import { fetchNormalizedOmiConversations, getOmiProvider } from './omiApi.service.js';
import { extractMeetingIntelligence } from './meetingExtraction.service.js';
import {
  createClientKnowledge, disconnectOmiConnection, findCalendarProposal, finishOmiSyncRun,
  getMeetingBundle, getOmiConnection, listClientKnowledge, listMeetingSessions, recordOmiAudit,
  saveMeetingReview, saveProcessedMeeting, startOmiSyncRun, touchOmiConnectionSync,
  updateCalendarProposal, updateExtractedAction, updateExtractedRequirement, updateMeetingLinks,
  upsertOmiConnection
} from '../db/repositories/omiMeeting.repository.js';

function failure(code, message, status = 400, details) {
  const error = new Error(message);
  error.code = code;
  error.status = status;
  if (details) error.details = details;
  return error;
}

export function assertOmiEnabled() {
  if (!env.omi.enabled) throw failure('OMI_FEATURE_DISABLED', 'Omi meeting intelligence is disabled.', 404);
}

function actorId(actor) {
  return actor?.profileId || actor?.id;
}

function normalizeName(value) {
  return String(value || '').normalize('NFKC').toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function matchNamedRecord(records, transcriptText) {
  const haystack = normalizeName(transcriptText);
  const matches = records.filter((record) => {
    const name = normalizeName(record.name || record.eventName);
    return name.length >= 3 && haystack.includes(name);
  });
  return matches.length === 1 ? { ...matches[0], confidence: 0.96 } : null;
}

function matchConversation(actor, conversation) {
  const clients = listRows('clients').data.filter((client) => (
    isAccountManagerSupervisor(actor)
    || String(client.accountManagerUserId ?? client.accountManagerId) === String(actor.id)
    || (actor.assignedClientIds || []).map(String).includes(String(client.id))
  ));
  const accessibleEvents = assignedEventIdSet(actor);
  const events = listRows('events').data.filter((event) => isAccountManagerSupervisor(actor) || accessibleEvents.has(String(event.id)));
  const transcript = `${conversation.title} ${conversation.overview} ${conversation.segments.map((segment) => segment.text).join(' ')}`;
  const client = matchNamedRecord(clients, transcript);
  const eventMatches = client ? events.filter((event) => String(event.clientId) === String(client.id)) : events;
  return { client, event: matchNamedRecord(eventMatches, transcript) };
}

function assertMeetingAccess(actor, bundle) {
  if (!bundle) throw failure('MEETING_NOT_FOUND', 'Meeting not found.', 404);
  if (['account_manager_admin', 'super_admin'].includes(actor.role)) return bundle;
  const owns = String(bundle.meeting.ownerUserId) === String(actorId(actor)) || String(bundle.meeting.ownerUserId) === String(actor.id);
  const assigned = bundle.meeting.eventId && assignedEventIdSet(actor).has(String(bundle.meeting.eventId));
  if (!owns && !assigned) throw failure('MEETING_NOT_FOUND', 'Meeting not found.', 404);
  return bundle;
}

function safeBundle(bundle) {
  const { rawProviderMetadata: _privateProviderMetadata, ...safeMeeting } = bundle.meeting;
  return {
    ...bundle,
    meeting: safeMeeting,
    recording: bundle.recording ? {
      available: Boolean(bundle.recording.secureUrl || bundle.recording.secure_url),
      storageProvider: bundle.recording.storageProvider || bundle.recording.storage_provider,
      fileName: bundle.recording.fileName || bundle.recording.file_name || null,
      mimeType: bundle.recording.mimeType || bundle.recording.mime_type || null,
      durationSeconds: bundle.recording.durationSeconds || bundle.recording.duration_seconds || null,
      uploadStatus: String(bundle.recording.uploadStatus || bundle.recording.upload_status || '').toLowerCase(),
      retentionUntil: bundle.recording.retentionUntil || bundle.recording.retention_until || null
    } : null
  };
}

async function audit(actor, action, meetingId = null, metadata = {}, correlationId = null) {
  await recordOmiAudit(actor, action, meetingId, metadata, correlationId);
  writeAuditLog({ actorUserId: actor.id, action: `omi.${action}`, resource: meetingId ? `meetings/${meetingId}` : 'integrations/omi', status: 'success', metadata, detail: `Omi ${action.replaceAll('_', ' ')}.` });
}

async function notifyMeetingReady(actor, meeting) {
  const recipientIds = new Set([actorId(actor)]);
  for (const user of listRows('users').data) {
    if (user.role === 'account_manager_admin' && !user.disabled && (!usingPostgres || user.profileId)) recipientIds.add(user.profileId || user.id);
  }
  await Promise.all([...recipientIds].filter(Boolean).map((userId) => Promise.resolve(createNotification({
    userId, type: 'MEETING_REPORT_READY', title: 'Meeting report ready',
    message: `“${meeting.title}” is ready for review. Proposed tasks and calendar items require approval.`,
    resourceType: 'meeting', resourceId: meeting.id, priority: 'IMPORTANT', eventKey: `meeting-ready:${meeting.id}:${userId}`
  }))));
}

export async function getOmiStatus(actor) {
  if (!env.omi.enabled) return { enabled: false, connected: false, provider: env.omi.provider, oauthAvailable: false, webhookAvailable: false };
  const connection = await getOmiConnection(actor);
  return {
    enabled: true,
    connected: connection?.status === 'connected' || connection?.status === 'CONNECTED',
    provider: env.omi.provider,
    connection: connection ? { status: String(connection.status).toLowerCase(), lastSyncedAt: connection.lastSyncedAt || null, providerUserId: connection.providerUserId || null } : null,
    oauthAvailable: false,
    webhookAvailable: false,
    officialDocs: 'https://docs.omi.me/doc/developer/api/overview',
    recordingConsentNotice: 'Confirm that every participant has consented to recording and transcript processing before using this integration.'
  };
}

export async function connectOmiDevelopment(actor) {
  assertOmiEnabled();
  if (env.omi.provider !== 'mock' && !env.omi.devApiKey) throw failure('OMI_DEV_API_KEY_REQUIRED', 'Configure OMI_DEV_API_KEY on the backend. Secrets are never accepted from the browser.', 503);
  const result = await upsertOmiConnection(actor, { connectionMode: env.omi.provider });
  await audit(actor, 'connection_enabled', null, { provider: env.omi.provider });
  return { connected: true, provider: env.omi.provider, status: String(result.status).toLowerCase() };
}

export async function disconnectOmi(actor) {
  assertOmiEnabled();
  await disconnectOmiConnection(actor);
  await audit(actor, 'connection_disconnected');
  return { connected: false };
}

export async function syncOmiConversations(actor, input = {}, dependencies = {}) {
  assertOmiEnabled();
  const connection = await getOmiConnection(actor);
  if (!connection || !['connected', 'CONNECTED'].includes(connection.status)) throw failure('OMI_NOT_CONNECTED', 'Connect Omi before synchronizing conversations.', 409);
  const correlationId = randomUUID();
  const run = await startOmiSyncRun(actor, correlationId);
  const pageSize = Math.min(100, Math.max(1, Number(input.pageSize) || 25));
  const maxPages = Math.min(10, Math.max(1, Number(input.maxPages) || 4));
  let importedCount = 0;
  let duplicateCount = 0;
  const meetings = [];
  const provider = dependencies.provider || getOmiProvider();
  try {
    for (let page = 0; page < maxPages; page += 1) {
      const conversations = await fetchNormalizedOmiConversations({ limit: pageSize, offset: page * pageSize, startDate: input.startDate }, provider);
      for (const conversation of conversations) {
        const extraction = extractMeetingIntelligence(conversation);
        const matches = matchConversation(actor, conversation);
        const result = await saveProcessedMeeting(actor, conversation, extraction, matches);
        if (result.duplicate) duplicateCount += 1;
        else {
          importedCount += 1;
          meetings.push(result.meeting);
          await notifyMeetingReady(actor, result.meeting);
        }
      }
      if (conversations.length < pageSize) break;
    }
    await touchOmiConnectionSync(actor);
    await finishOmiSyncRun(run.id, { status: 'succeeded', importedCount, duplicateCount });
    await audit(actor, 'sync_completed', null, { importedCount, duplicateCount }, correlationId);
    return { correlationId, importedCount, duplicateCount, meetings };
  } catch (error) {
    await finishOmiSyncRun(run.id, { status: 'failed', importedCount, duplicateCount, errorCode: error.code || 'OMI_SYNC_FAILED', errorMessage: error.message });
    await recordOmiAudit(actor, 'sync_failed', null, { errorCode: error.code || 'OMI_SYNC_FAILED' }, correlationId);
    throw error;
  }
}

export async function listMeetings(actor, query = {}) {
  assertOmiEnabled();
  return listMeetingSessions(actor, query);
}

export async function getMeeting(actor, meetingId, { auditView = true } = {}) {
  assertOmiEnabled();
  const bundle = assertMeetingAccess(actor, await getMeetingBundle(meetingId));
  if (auditView) await audit(actor, 'meeting_viewed', meetingId);
  return safeBundle(bundle);
}

export async function saveMeetingDraft(actor, meetingId, input = {}) {
  const bundle = assertMeetingAccess(actor, await getMeetingBundle(meetingId));
  if (input.clientId !== undefined || input.eventId !== undefined) {
    const client = input.clientId ? assertAssignedClient(actor, input.clientId) : null;
    const event = input.eventId ? assertAssignedEvent(actor, input.eventId) : null;
    if (client && event && String(event.clientId) !== String(client.id)) throw failure('EVENT_CLIENT_MISMATCH', 'The selected event does not belong to the selected client.');
    await updateMeetingLinks(meetingId, { clientId: client?.id || null, eventId: event?.id || null });
  }
  for (const item of input.requirements || []) {
    const current = bundle.requirements.find((candidate) => String(candidate.id) === String(item.id));
    if (!current) throw failure('REQUIREMENT_NOT_FOUND', 'Extracted requirement not found.', 404);
    await updateExtractedRequirement(item.id, { value: item.value, status: item.status });
  }
  for (const item of input.actions || []) {
    const current = bundle.actions.find((candidate) => String(candidate.id) === String(item.id));
    if (!current) throw failure('ACTION_ITEM_NOT_FOUND', 'Extracted action item not found.', 404);
    await updateExtractedAction(item.id, item);
  }
  await saveMeetingReview(meetingId, actor, { status: 'draft', notes: String(input.notes || '').slice(0, 4000) });
  await audit(actor, 'review_saved', meetingId, { requirementCount: (input.requirements || []).length, actionCount: (input.actions || []).length });
  return getMeeting(actor, meetingId, { auditView: false });
}

export async function approveMeetingReview(actor, meetingId, input = {}) {
  const bundle = assertMeetingAccess(actor, await getMeetingBundle(meetingId));
  if (input.approveAllValid) {
    for (const item of bundle.requirements) if (item.status === 'pending') await updateExtractedRequirement(item.id, { status: item.confidence >= 0.65 ? 'approved' : 'needs_information' });
    for (const item of bundle.actions) if (item.approvalStatus === 'pending') await updateExtractedAction(item.id, { approvalStatus: item.confidence >= 0.65 ? 'approved' : 'needs_information' });
  }
  await saveMeetingReview(meetingId, actor, { status: 'reviewed', notes: String(input.notes || '').slice(0, 4000) });
  await audit(actor, 'review_approved', meetingId);
  return getMeeting(actor, meetingId, { auditView: false });
}

export async function createApprovedMeetingTasks(actor, meetingId, input = {}) {
  const bundle = assertMeetingAccess(actor, await getMeetingBundle(meetingId));
  if (bundle.meeting.reviewStatus !== 'reviewed') throw failure('MEETING_REVIEW_REQUIRED', 'Mark the meeting reviewed before creating official tasks.', 409);
  if (input.confirm !== true) throw failure('TASK_CREATION_CONFIRMATION_REQUIRED', 'Confirm the reviewed AI suggestions before creating official tasks.', 409);
  const selectedIds = new Set((input.actionItemIds || []).map(String));
  const candidates = bundle.actions.filter((item) => item.approvalStatus === 'approved' && !item.createdTaskId && (!selectedIds.size || selectedIds.has(String(item.id))));
  const tasks = [];
  for (const item of candidates) {
    const task = createTask({
      title: item.title, description: `${item.description}\n\nSource: meeting ${meetingId}${item.sourceReference ? ` · ${item.sourceReference}` : ''}`,
      department: item.department, assigneeUserId: item.suggestedAssigneeId, priority: item.priority,
      dueDate: item.dueDate ? item.dueDate.slice(0, 10) : '', relatedClientId: bundle.meeting.clientId,
      relatedEventId: bundle.meeting.eventId, sourceMeetingId: meetingId, sourceTranscriptReference: item.sourceReference
    }, actor);
    await updateExtractedAction(item.id, { createdTaskId: task.id });
    tasks.push(task);
  }
  await audit(actor, 'tasks_created', meetingId, { taskCount: tasks.length });
  return { tasks, createdCount: tasks.length };
}

function proposalPatch(input = {}) {
  const allowed = ['title', 'description', 'proposedStartAt', 'proposedEndAt', 'allDay', 'department', 'proposedAssigneeId', 'priority', 'reminderMinutes', 'destinationCalendar'];
  return Object.fromEntries(allowed.filter((key) => input[key] !== undefined).map((key) => [key, input[key]]));
}

export async function editCalendarProposal(actor, proposalId, input = {}) {
  const proposal = await findCalendarProposal(proposalId);
  if (!proposal) throw failure('CALENDAR_PROPOSAL_NOT_FOUND', 'Calendar proposal not found.', 404);
  assertMeetingAccess(actor, await getMeetingBundle(proposal.meetingId));
  const updated = await updateCalendarProposal(proposalId, proposalPatch(input));
  await audit(actor, 'calendar_proposal_edited', proposal.meetingId, { proposalId });
  return updated;
}

export async function acceptCalendarProposal(actor, proposalId, input = {}) {
  let proposal = await findCalendarProposal(proposalId);
  if (!proposal) throw failure('CALENDAR_PROPOSAL_NOT_FOUND', 'Calendar proposal not found.', 404);
  const bundle = assertMeetingAccess(actor, await getMeetingBundle(proposal.meetingId));
  if (!['pending_approval', 'needs_information'].includes(proposal.approvalStatus)) throw failure('CALENDAR_PROPOSAL_ALREADY_REVIEWED', 'This proposal has already been reviewed.', 409);
  if (Object.keys(proposalPatch(input)).length) proposal = await updateCalendarProposal(proposalId, proposalPatch(input));
  if (!proposal.proposedStartAt) throw failure('CALENDAR_DATE_CONFIRMATION_REQUIRED', 'Confirm a date before accepting this proposal.', 409);
  if (proposal.requiresConfirmation && input.confirmDate !== true) throw failure('CALENDAR_DATE_CONFIRMATION_REQUIRED', 'This transcript date is uncertain. Confirm the proposed date explicitly.', 409);
  if (input.confirm !== true) throw failure('CALENDAR_APPROVAL_CONFIRMATION_REQUIRED', 'Confirm the AI-generated calendar item before adding it to the official calendar.', 409);
  const mode = input.mode || 'calendar';
  let task = null;
  if (['task', 'both'].includes(mode)) {
    task = createTask({ title: proposal.title, description: `${proposal.description}\n\nSource: meeting ${proposal.meetingId}`, department: proposal.department, assigneeUserId: proposal.proposedAssigneeId, priority: proposal.priority, dueDate: proposal.dueAt?.slice(0, 10) || proposal.proposedStartAt.slice(0, 10), relatedClientId: proposal.clientId, relatedEventId: proposal.eventId, sourceMeetingId: proposal.meetingId }, actor);
  }
  let calendarEvent = null;
  if (['calendar', 'both'].includes(mode)) {
    calendarEvent = await createCalendarEvent(actor, { title: proposal.title, description: `${proposal.description}\n\nAI suggestion approved from meeting ${proposal.meetingId}`, eventType: task ? 'TASK' : 'MEETING', startsAt: proposal.proposedStartAt, endsAt: proposal.proposedEndAt, allDay: proposal.allDay, assignedTo: proposal.proposedAssigneeId || actorId(actor), relatedClientId: proposal.clientId, relatedEventId: proposal.eventId, relatedTaskId: /^[0-9a-f-]{36}$/i.test(String(task?.id || '')) ? task.id : null, reminderMinutes: proposal.reminderMinutes, visibility: 'PRIVATE' });
  }
  const updated = await updateCalendarProposal(proposalId, { approvalStatus: Object.keys(proposalPatch(input)).length ? 'edited_and_accepted' : 'accepted', reviewerId: actorId(actor), createdCalendarEventId: calendarEvent?.id || null, createdTaskId: task?.id || null });
  if (proposal.extractedActionItemId && task) await updateExtractedAction(proposal.extractedActionItemId, { createdTaskId: task.id });
  await audit(actor, 'calendar_proposal_accepted', proposal.meetingId, { proposalId, mode });
  return { proposal: updated, calendarEvent, task };
}

export async function rejectCalendarProposal(actor, proposalId, input = {}) {
  const proposal = await findCalendarProposal(proposalId);
  if (!proposal) throw failure('CALENDAR_PROPOSAL_NOT_FOUND', 'Calendar proposal not found.', 404);
  assertMeetingAccess(actor, await getMeetingBundle(proposal.meetingId));
  const status = input.needsInformation ? 'needs_information' : 'rejected';
  const updated = await updateCalendarProposal(proposalId, { approvalStatus: status, reviewerId: actorId(actor), rejectionReason: String(input.reason || '').slice(0, 1000) || null });
  await audit(actor, `calendar_proposal_${status}`, proposal.meetingId, { proposalId });
  return updated;
}

export async function bulkCalendarProposalDecision(actor, input = {}, decision) {
  const ids = [...new Set((input.proposalIds || []).map(String))];
  if (!ids.length || ids.length > 100) throw failure('INVALID_PROPOSAL_SELECTION', 'Select between 1 and 100 calendar proposals.');
  const results = [];
  for (const id of ids) results.push(decision === 'accept' ? await acceptCalendarProposal(actor, id, input) : await rejectCalendarProposal(actor, id, input));
  return { updatedCount: results.length, results };
}

export async function createStudioBrief(actor, meetingId, input = {}) {
  const bundle = assertMeetingAccess(actor, await getMeetingBundle(meetingId));
  if (bundle.meeting.reviewStatus !== 'reviewed') throw failure('MEETING_REVIEW_REQUIRED', 'Review the meeting before sending a Studio brief.', 409);
  if (!bundle.meeting.clientId || !bundle.meeting.eventId) throw failure('MEETING_LINK_REQUIRED', 'Link a client and event before creating the Studio brief.', 409);
  if (input.confirm !== true) throw failure('STUDIO_BRIEF_CONFIRMATION_REQUIRED', 'Confirm the approved brief before sending it to Studio.', 409);
  const approved = bundle.requirements.filter((item) => item.status === 'approved');
  const missing = bundle.requirements.filter((item) => item.category === 'missing_information' || item.status === 'needs_information');
  const instructions = [`Meeting summary: ${bundle.summary?.summary || 'Not mentioned'}`, '', 'Approved requirements:', ...approved.map((item) => `- ${item.category}: ${item.reviewedValue || item.value}`), '', 'Missing information:', ...(missing.length ? missing.map((item) => `- ${item.reviewedValue || item.value}`) : ['- Not mentioned'])].join('\n');
  const request = createAccountManagerStudioRequest(actor, { clientId: bundle.meeting.clientId, eventId: bundle.meeting.eventId, title: `Studio brief: ${bundle.meeting.title}`, requestType: 'design', instructions, priority: 'normal', status: 'draft', categories: [...new Set(approved.map((item) => item.category))] });
  await audit(actor, 'studio_brief_created', meetingId, { studioRequestId: request.id });
  return request;
}

export async function searchMeetingMedia(actor, meetingId, input = {}) {
  const bundle = assertMeetingAccess(actor, await getMeetingBundle(meetingId));
  const query = String(input.query || '').trim();
  if (!query) throw failure('MEDIA_SEARCH_QUERY_REQUIRED', 'Select or enter an approved visual requirement.');
  const approvedVisual = bundle.requirements.some((item) => item.status === 'approved' && (item.reviewedValue || item.value).includes(query));
  if (!approvedVisual && input.confirm !== true) throw failure('MEDIA_SEARCH_CONFIRMATION_REQUIRED', 'Confirm this reviewed requirement before searching event media.', 409);
  const result = await searchMediaSemantically({ query, clientId: bundle.meeting.clientId, eventId: bundle.meeting.eventId, limit: input.limit || 20 }, actor);
  await audit(actor, 'media_searched', meetingId, { resultCount: result.total });
  return result;
}

export async function getMeetingReport(actor, meetingId) {
  const bundle = assertMeetingAccess(actor, await getMeetingBundle(meetingId));
  await audit(actor, 'report_viewed', meetingId);
  return safeBundle(bundle);
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

export async function renderMeetingReportHtml(actor, meetingId) {
  const bundle = await getMeetingReport(actor, meetingId);
  const expectedCategories = ['budget', 'venue', 'event_date', 'deadline', 'attendees', 'branding', 'stage', 'lighting', 'audiovisual', 'photography', 'deliverable', 'risk', 'missing_information'];
  const mentionedCategories = new Set(bundle.requirements.map((item) => item.category));
  const mentionedRows = bundle.requirements.map((item) => `<tr><td>${escapeHtml(item.category)}</td><td>${escapeHtml(item.reviewedValue || item.value)}</td><td>${Math.round(item.confidence * 100)}%</td><td>${escapeHtml(item.sourceReference || 'Not mentioned')}</td><td>${escapeHtml(item.status)}</td></tr>`);
  const missingRows = expectedCategories.filter((category) => !mentionedCategories.has(category)).map((category) => `<tr><td>${escapeHtml(category)}</td><td>Not mentioned</td><td>&mdash;</td><td>Not mentioned</td><td>not mentioned</td></tr>`);
  const rows = [...mentionedRows, ...missingRows].join('');
  const actions = bundle.actions.map((item) => `<li>${escapeHtml(item.title)} — ${escapeHtml(item.approvalStatus)}${item.dueDate ? ` — ${escapeHtml(item.dueDate)}` : ''}</li>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(bundle.meeting.title)}</title><style>body{font:14px Arial,sans-serif;color:#172033;max-width:960px;margin:40px auto;line-height:1.5}h1,h2{color:#243b72}table{width:100%;border-collapse:collapse}th,td{border:1px solid #ccd4e0;padding:8px;text-align:left}.meta{display:grid;grid-template-columns:repeat(2,1fr);gap:8px;background:#f4f7fb;padding:16px}</style></head><body><h1>Meeting Report</h1><div class="meta"><span><b>Title:</b> ${escapeHtml(bundle.meeting.title)}</span><span><b>Status:</b> ${escapeHtml(bundle.meeting.status)}</span><span><b>Started:</b> ${escapeHtml(bundle.meeting.startedAt || 'Not mentioned')}</span><span><b>Ended:</b> ${escapeHtml(bundle.meeting.endedAt || 'Not mentioned')}</span><span><b>Client:</b> ${escapeHtml(bundle.meeting.clientId || 'Needs confirmation')}</span><span><b>Event:</b> ${escapeHtml(bundle.meeting.eventId || 'Needs confirmation')}</span></div><h2>Executive Summary</h2><p>${escapeHtml(bundle.summary?.summary || 'Not mentioned')}</p><h2>Important Points</h2><table><thead><tr><th>Category</th><th>Description</th><th>Confidence</th><th>Source</th><th>Review</th></tr></thead><tbody>${rows || '<tr><td colspan="5">Not mentioned</td></tr>'}</tbody></table><h2>Proposed Action Items</h2><ul>${actions || '<li>Not mentioned</li>'}</ul><h2>Audio and Transcript References</h2><p>Audio: ${bundle.recording?.available ? 'Available through authenticated Paradigm access' : 'Not provided by Omi'}.</p><h2>Approval History</h2><p>${escapeHtml(bundle.meeting.reviewStatus)}</p></body></html>`;
}

export async function getMeetingAudioReference(actor, meetingId) {
  const bundle = assertMeetingAccess(actor, await getMeetingBundle(meetingId));
  const url = bundle.recording?.secureUrl || bundle.recording?.secure_url;
  if (!url) throw failure('MEETING_AUDIO_NOT_AVAILABLE', 'Omi did not provide an official audio reference for this conversation.', 404);
  let parsed;
  try { parsed = new URL(url); } catch { throw failure('MEETING_AUDIO_REFERENCE_INVALID', 'The provider audio reference is invalid.', 502); }
  if (parsed.protocol !== 'https:') throw failure('MEETING_AUDIO_REFERENCE_INVALID', 'Meeting audio references must use HTTPS.', 502);
  await audit(actor, 'audio_opened', meetingId);
  return { url, storageProvider: bundle.recording.storageProvider || bundle.recording.storage_provider };
}

export async function getClientKnowledge(actor, clientId) {
  assertOmiEnabled();
  assertAssignedClient(actor, clientId);
  return listClientKnowledge(clientId);
}

export async function addClientKnowledge(actor, clientId, input = {}) {
  assertOmiEnabled();
  assertAssignedClient(actor, clientId);
  const content = String(input.content || '').replace(/\s+/g, ' ').trim();
  if (!content || content.length > 2000) throw failure('CLIENT_KNOWLEDGE_INVALID', 'Client knowledge must contain between 1 and 2000 characters.');
  if (/\b(?:today|tomorrow|next week|deadline|due|202\d-\d{2}-\d{2})\b|(?:اليوم|غداً|الأسبوع القادم|موعد التسليم)/iu.test(content)) throw failure('CLIENT_KNOWLEDGE_TEMPORARY', 'Temporary dates and one-time deadlines cannot be saved as stable client knowledge.', 409);
  const bundle = assertMeetingAccess(actor, await getMeetingBundle(input.sourceMeetingId));
  if (String(bundle.meeting.clientId) !== String(clientId)) throw failure('CLIENT_KNOWLEDGE_SOURCE_MISMATCH', 'The source meeting is not linked to this client.', 409);
  const created = await createClientKnowledge(actor, { clientId, content, sourceMeetingId: input.sourceMeetingId });
  await audit(actor, 'client_knowledge_created', input.sourceMeetingId, { clientId, knowledgeId: created.id });
  return created;
}
