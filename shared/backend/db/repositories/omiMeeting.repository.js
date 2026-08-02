import { randomUUID } from 'node:crypto';
import { env, usingPostgres } from '../../config/env.js';
import { getDatabasePool } from '../client.js';
import { insertRows, listRows, updateRows } from '../../services/dataStore.service.js';

const localTables = {
  connections: 'omi_connections', syncRuns: 'omi_sync_runs', meetings: 'meeting_sessions',
  segments: 'meeting_transcript_segments', summaries: 'meeting_summaries', requirements: 'extracted_requirements',
  actions: 'extracted_action_items', reviews: 'meeting_reviews', recordings: 'meeting_recordings',
  reports: 'meeting_reports', proposals: 'proposed_calendar_items', knowledge: 'client_knowledge',
  audits: 'integration_audit_logs'
};

function database() {
  const pool = getDatabasePool();
  if (!pool) throw Object.assign(new Error('PostgreSQL is required for Omi production persistence.'), { code: 'OMI_DATABASE_UNAVAILABLE', status: 503 });
  return pool;
}

function actorUserId(actor) {
  return actor?.profileId || actor?.id;
}

function iso(value) {
  return value ? new Date(value).toISOString() : null;
}

function localOne(table, filters) {
  return listRows(table, { filters, single: true }).data;
}

function localInsert(table, value) {
  return insertRows(table, { id: randomUUID(), ...value }).data[0];
}

function localUpdate(table, id, patch) {
  return updateRows(table, [{ column: 'id', value: id }], patch).data[0];
}

function meetingDto(row) {
  if (!row) return null;
  return {
    id: row.id,
    providerConversationId: row.providerConversationId ?? row.omi_conversation_id,
    ownerUserId: row.ownerUserId ?? row.user_id,
    clientId: row.clientId ?? row.client_id ?? null,
    eventId: row.eventId ?? row.event_id ?? null,
    title: row.title,
    language: row.language || '',
    startedAt: iso(row.startedAt ?? row.started_at),
    endedAt: iso(row.endedAt ?? row.ended_at),
    status: String(row.status || '').toLowerCase(),
    processingStatus: String(row.processingStatus ?? row.processing_status ?? '').toLowerCase(),
    reviewStatus: String(row.reviewStatus ?? row.review_status ?? '').toLowerCase(),
    rawProviderMetadata: row.rawProviderMetadata ?? row.raw_provider_metadata ?? {},
    processingError: row.processingError ?? row.processing_error ?? null,
    createdAt: iso(row.createdAt ?? row.created_at),
    updatedAt: iso(row.updatedAt ?? row.updated_at)
  };
}

function segmentDto(row) {
  return {
    id: row.id,
    meetingId: row.meetingId ?? row.meeting_id,
    providerSegmentId: row.providerSegmentId ?? row.provider_segment_id ?? null,
    speaker: row.speaker || 'Speaker', text: row.text,
    start: row.start ?? row.started_at ?? null, end: row.end ?? row.ended_at ?? null,
    sequenceNumber: row.sequenceNumber ?? row.sequence_number
  };
}

function requirementDto(row) {
  return {
    id: row.id, meetingId: row.meetingId ?? row.meeting_id, category: row.category, value: row.value,
    confidence: Number(row.confidence), sourceSegmentId: row.sourceSegmentId ?? row.source_segment_id ?? null,
    sourceReference: row.sourceReference ?? row.source_reference ?? null,
    status: String(row.status || '').toLowerCase(), reviewedValue: row.reviewedValue ?? row.reviewed_value ?? null
  };
}

function actionDto(row) {
  return {
    id: row.id, meetingId: row.meetingId ?? row.meeting_id, title: row.title, description: row.description || '',
    department: row.department || 'account_management', suggestedAssigneeId: row.suggestedAssigneeId ?? row.suggested_assignee_id ?? null,
    dueDate: iso(row.dueDate ?? row.due_date), originalDateText: row.originalDateText ?? row.original_date_text ?? null,
    priority: String(row.priority || 'MEDIUM').toLowerCase(), confidence: Number(row.confidence),
    sourceSegmentId: row.sourceSegmentId ?? row.source_segment_id ?? null, sourceReference: row.sourceReference ?? row.source_reference ?? null,
    approvalStatus: String(row.approvalStatus ?? row.approval_status ?? '').toLowerCase(), createdTaskId: row.createdTaskId ?? row.created_task_id ?? null
  };
}

function proposalDto(row) {
  return {
    id: row.id, meetingId: row.meetingId ?? row.meeting_id,
    extractedActionItemId: row.extractedActionItemId ?? row.extracted_action_item_id ?? null,
    title: row.title, description: row.description || '', originalDateText: row.originalDateText ?? row.original_date_text ?? null,
    proposedStartAt: iso(row.proposedStartAt ?? row.proposed_start_at), proposedEndAt: iso(row.proposedEndAt ?? row.proposed_end_at),
    allDay: Boolean(row.allDay ?? row.all_day), dueAt: iso(row.dueAt ?? row.due_at), department: row.department || 'account_management',
    proposedAssigneeId: row.proposedAssigneeId ?? row.proposed_assignee_id ?? null, clientId: row.clientId ?? row.client_id ?? null,
    eventId: row.eventId ?? row.event_id ?? null, priority: String(row.priority || 'MEDIUM').toLowerCase(), confidence: Number(row.confidence),
    dateConfidence: row.dateConfidence ?? row.date_confidence ?? null, requiresConfirmation: Boolean(row.requiresConfirmation ?? row.requires_confirmation),
    reminderMinutes: row.reminderMinutes ?? row.reminder_minutes ?? null, destinationCalendar: row.destinationCalendar ?? row.destination_calendar ?? 'PARADIGM',
    approvalStatus: String(row.approvalStatus ?? row.approval_status ?? '').toLowerCase(), reviewerId: row.reviewerId ?? row.reviewer_id ?? null,
    reviewedAt: iso(row.reviewedAt ?? row.reviewed_at), rejectionReason: row.rejectionReason ?? row.rejection_reason ?? null,
    createdCalendarEventId: row.createdCalendarEventId ?? row.created_calendar_event_id ?? null, createdTaskId: row.createdTaskId ?? row.created_task_id ?? null
  };
}

export async function getOmiConnection(actor) {
  const userId = actorUserId(actor);
  if (!usingPostgres) {
    const row = localOne(localTables.connections, [{ column: 'userId', value: userId }, { column: 'provider', value: 'omi' }]);
    return row ? { ...row, encryptedAccessToken: undefined, encryptedRefreshToken: undefined } : null;
  }
  const { rows } = await database().query('select id,user_id,provider,provider_user_id,status,last_synced_at,created_at,updated_at from public.omi_connections where user_id=$1 and provider=$2 limit 1', [userId, 'omi']);
  const row = rows[0];
  return row && { id: row.id, userId: row.user_id, provider: row.provider, providerUserId: row.provider_user_id, status: row.status.toLowerCase(), lastSyncedAt: iso(row.last_synced_at), createdAt: iso(row.created_at), updatedAt: iso(row.updated_at) };
}

export async function upsertOmiConnection(actor, input = {}) {
  const userId = actorUserId(actor);
  const now = new Date().toISOString();
  if (!usingPostgres) {
    const current = localOne(localTables.connections, [{ column: 'userId', value: userId }, { column: 'provider', value: 'omi' }]);
    const values = { userId, provider: 'omi', providerUserId: input.providerUserId || null, status: 'connected', connectionMode: input.connectionMode, lastSyncedAt: current?.lastSyncedAt || null, updatedAt: now };
    return current ? localUpdate(localTables.connections, current.id, values) : localInsert(localTables.connections, { ...values, createdAt: now });
  }
  const { rows } = await database().query(`insert into public.omi_connections(user_id,provider,provider_user_id,status) values($1,'omi',$2,'CONNECTED') on conflict(user_id,provider) do update set provider_user_id=excluded.provider_user_id,status='CONNECTED',updated_at=now() returning id,user_id,provider,provider_user_id,status,last_synced_at,created_at,updated_at`, [userId, input.providerUserId || null]);
  return getOmiConnection(actor);
}

export async function disconnectOmiConnection(actor) {
  const userId = actorUserId(actor);
  if (!usingPostgres) {
    const current = localOne(localTables.connections, [{ column: 'userId', value: userId }, { column: 'provider', value: 'omi' }]);
    return current ? localUpdate(localTables.connections, current.id, { status: 'disconnected', encryptedAccessToken: null, encryptedRefreshToken: null, updatedAt: new Date().toISOString() }) : null;
  }
  await database().query("update public.omi_connections set status='DISCONNECTED',encrypted_access_token=null,encrypted_refresh_token=null,updated_at=now() where user_id=$1 and provider='omi'", [userId]);
  return getOmiConnection(actor);
}

export async function startOmiSyncRun(actor, correlationId) {
  const userId = actorUserId(actor);
  if (!usingPostgres) return localInsert(localTables.syncRuns, { userId, status: 'running', correlationId, importedCount: 0, duplicateCount: 0, startedAt: new Date().toISOString() });
  const { rows } = await database().query("insert into public.omi_sync_runs(user_id,status,correlation_id) values($1,'RUNNING',$2) returning *", [userId, correlationId]);
  return rows[0];
}

export async function finishOmiSyncRun(runId, patch = {}) {
  if (!usingPostgres) return localUpdate(localTables.syncRuns, runId, { ...patch, completedAt: new Date().toISOString() });
  await database().query(`update public.omi_sync_runs set status=$2,imported_count=$3,duplicate_count=$4,error_code=$5,error_message=$6,completed_at=now() where id=$1`, [runId, String(patch.status || 'failed').toUpperCase(), patch.importedCount || 0, patch.duplicateCount || 0, patch.errorCode || null, patch.errorMessage || null]);
}

export async function touchOmiConnectionSync(actor) {
  const userId = actorUserId(actor);
  const timestamp = new Date().toISOString();
  if (!usingPostgres) {
    const current = localOne(localTables.connections, [{ column: 'userId', value: userId }, { column: 'provider', value: 'omi' }]);
    if (current) localUpdate(localTables.connections, current.id, { lastSyncedAt: timestamp, updatedAt: timestamp });
    return;
  }
  await database().query("update public.omi_connections set last_synced_at=now(),updated_at=now() where user_id=$1 and provider='omi'", [userId]);
}

async function saveLocalMeeting(actor, conversation, extraction, matches) {
  const userId = actorUserId(actor);
  const current = localOne(localTables.meetings, [{ column: 'ownerUserId', value: userId }, { column: 'providerConversationId', value: conversation.providerConversationId }]);
  if (current) return { meeting: meetingDto(current), duplicate: true };
  const now = new Date().toISOString();
  const meeting = localInsert(localTables.meetings, {
    providerConversationId: conversation.providerConversationId, ownerUserId: userId,
    clientId: matches.client?.id || null, eventId: matches.event?.id || null, title: conversation.title,
    language: conversation.language, startedAt: conversation.startedAt, endedAt: conversation.endedAt,
    status: 'ready_for_review', processingStatus: 'ready_for_review', reviewStatus: 'pending',
    rawProviderMetadata: conversation.rawMetadata, createdAt: now, updatedAt: now
  });
  const segmentBySequence = new Map(conversation.segments.map((segment) => {
    const row = localInsert(localTables.segments, { meetingId: meeting.id, ...segment, createdAt: now });
    return [segment.sequenceNumber, row];
  }));
  localInsert(localTables.summaries, { meetingId: meeting.id, summary: extraction.summary, extraction, schemaVersion: 1, language: conversation.language, generationStatus: 'completed', createdAt: now, updatedAt: now });
  const requirements = extraction.requirements.map((item) => localInsert(localTables.requirements, { meetingId: meeting.id, ...item, sourceSegmentId: segmentBySequence.get(item.sourceSequenceNumber)?.id || null, status: 'pending', createdAt: now, updatedAt: now }));
  const actions = extraction.actionItems.map((item) => localInsert(localTables.actions, { meetingId: meeting.id, ...item, dueDate: item.suggestedDate, sourceSegmentId: segmentBySequence.get(item.sourceSequenceNumber)?.id || null, approvalStatus: 'pending', createdTaskId: null, createdAt: now, updatedAt: now }));
  for (const action of actions) {
    const source = extraction.actionItems.find((item) => item.title === action.title) || {};
    localInsert(localTables.proposals, { meetingId: meeting.id, extractedActionItemId: action.id, title: action.title, description: action.description, originalDateText: action.originalDateText, proposedStartAt: action.dueDate, proposedEndAt: null, allDay: true, dueAt: action.dueDate, department: action.department, proposedAssigneeId: null, clientId: meeting.clientId, eventId: meeting.eventId, priority: action.priority, confidence: action.confidence, dateConfidence: source.dateConfidence, requiresConfirmation: source.requiresConfirmation, approvalStatus: 'pending_approval', createdAt: now, updatedAt: now });
  }
  localInsert(localTables.reports, { meetingId: meeting.id, summary: extraction.summary, importantPoints: requirements, decisions: extraction.decisions, risks: requirements.filter((item) => item.category === 'risk'), missingInformation: extraction.unresolvedQuestions, generationStatus: 'completed', generatedAt: now, createdAt: now, updatedAt: now });
  if (conversation.audioReference) localInsert(localTables.recordings, { meetingId: meeting.id, storageProvider: 'omi', secureUrl: conversation.audioReference, fileName: null, mimeType: null, uploadStatus: 'referenced', retentionUntil: new Date(Date.now() + env.omi.transcriptRetentionDays * 86400000).toISOString(), createdAt: now, updatedAt: now });
  return { meeting: meetingDto(meeting), duplicate: false };
}

async function savePostgresMeeting(actor, conversation, extraction, matches) {
  const client = await database().connect();
  try {
    await client.query('begin');
    const existing = await client.query('select * from public.meeting_sessions where user_id=$1 and omi_conversation_id=$2 limit 1 for update', [actorUserId(actor), conversation.providerConversationId]);
    if (existing.rows[0]) {
      await client.query('commit');
      return { meeting: meetingDto(existing.rows[0]), duplicate: true };
    }
    const inserted = await client.query(`insert into public.meeting_sessions(omi_conversation_id,user_id,client_id,event_id,title,language,started_at,ended_at,status,processing_status,review_status,raw_provider_metadata) values($1,$2,$3,$4,$5,$6,$7,$8,'READY_FOR_REVIEW','READY_FOR_REVIEW','PENDING',$9::jsonb) returning *`, [conversation.providerConversationId, actorUserId(actor), matches.client?.id || null, matches.event?.id || null, conversation.title, conversation.language || null, conversation.startedAt, conversation.endedAt, JSON.stringify(conversation.rawMetadata)]);
    const meeting = inserted.rows[0];
    const segmentIds = new Map();
    for (const segment of conversation.segments) {
      const result = await client.query(`insert into public.meeting_transcript_segments(meeting_id,provider_segment_id,speaker,text,started_at,ended_at,sequence_number) values($1,$2,$3,$4,$5,$6,$7) returning id`, [meeting.id, segment.providerSegmentId, segment.speaker, segment.text, segment.start, segment.end, segment.sequenceNumber]);
      segmentIds.set(segment.sequenceNumber, result.rows[0].id);
    }
    await client.query(`insert into public.meeting_summaries(meeting_id,summary,extraction,schema_version,language) values($1,$2,$3::jsonb,1,$4)`, [meeting.id, extraction.summary, JSON.stringify(extraction), conversation.language || null]);
    const actionRows = [];
    for (const item of extraction.requirements) await client.query(`insert into public.extracted_requirements(meeting_id,category,value,confidence,source_segment_id,source_reference) values($1,$2,$3,$4,$5,$6)`, [meeting.id, item.category, item.value, item.confidence, segmentIds.get(item.sourceSequenceNumber) || null, item.sourceReference]);
    for (const item of extraction.actionItems) {
      const result = await client.query(`insert into public.extracted_action_items(meeting_id,title,description,department,due_date,original_date_text,priority,confidence,source_segment_id,source_reference) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning *`, [meeting.id, item.title, item.description, item.department, item.suggestedDate, item.originalDateText, item.priority, item.confidence, segmentIds.get(item.sourceSequenceNumber) || null, item.sourceReference]);
      actionRows.push({ row: result.rows[0], source: item });
    }
    for (const { row, source } of actionRows) await client.query(`insert into public.proposed_calendar_items(meeting_id,extracted_action_item_id,title,description,original_date_text,proposed_start_at,all_day,due_at,department,client_id,event_id,priority,confidence,date_confidence,requires_confirmation) values($1,$2,$3,$4,$5,$6,true,$6,$7,$8,$9,$10,$11,$12,$13)`, [meeting.id, row.id, row.title, row.description, row.original_date_text, row.due_date, row.department, meeting.client_id, meeting.event_id, row.priority, row.confidence, source.dateConfidence, source.requiresConfirmation]);
    await client.query(`insert into public.meeting_reports(meeting_id,summary,important_points,decisions,risks,missing_information) values($1,$2,$3::jsonb,$4::jsonb,$5::jsonb,$6::jsonb)`, [meeting.id, extraction.summary, JSON.stringify(extraction.requirements), JSON.stringify(extraction.decisions), JSON.stringify(extraction.requirements.filter((item) => item.category === 'risk')), JSON.stringify(extraction.unresolvedQuestions)]);
    if (conversation.audioReference) await client.query(`insert into public.meeting_recordings(meeting_id,storage_provider,secure_url,upload_status,retention_until) values($1,'omi',$2,'REFERENCED',now()+($3::int * interval '1 day'))`, [meeting.id, conversation.audioReference, env.omi.transcriptRetentionDays]);
    await client.query('commit');
    return { meeting: meetingDto(meeting), duplicate: false };
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
  }
}

export async function saveProcessedMeeting(actor, conversation, extraction, matches = {}) {
  return usingPostgres ? savePostgresMeeting(actor, conversation, extraction, matches) : saveLocalMeeting(actor, conversation, extraction, matches);
}

export async function listMeetingSessions(actor, query = {}) {
  const elevated = ['account_manager_admin', 'super_admin'].includes(actor?.role);
  if (!usingPostgres) {
    let rows = listRows(localTables.meetings).data.filter((row) => elevated || String(row.ownerUserId) === String(actorUserId(actor)));
    if (query.reviewStatus) rows = rows.filter((row) => String(row.reviewStatus).toLowerCase() === String(query.reviewStatus).toLowerCase());
    return rows.sort((a, b) => String(b.startedAt || b.createdAt).localeCompare(String(a.startedAt || a.createdAt))).map(meetingDto);
  }
  const values = elevated ? [] : [actorUserId(actor)];
  const where = elevated ? 'true' : 'user_id=$1';
  const { rows } = await database().query(`select * from public.meeting_sessions where ${where} order by started_at desc nulls last,created_at desc limit 200`, values);
  return rows.map(meetingDto).filter((row) => !query.reviewStatus || row.reviewStatus === String(query.reviewStatus).toLowerCase());
}

async function localBundle(id) {
  const meeting = localOne(localTables.meetings, [{ column: 'id', value: id }]);
  if (!meeting) return null;
  const byMeeting = (table) => listRows(table).data.filter((row) => String(row.meetingId) === String(id));
  const summary = byMeeting(localTables.summaries)[0] || null;
  return {
    meeting: meetingDto(meeting), segments: byMeeting(localTables.segments).sort((a, b) => a.sequenceNumber - b.sequenceNumber).map(segmentDto),
    summary: summary && { summary: summary.summary, extraction: summary.extraction, language: summary.language, generationStatus: summary.generationStatus },
    requirements: byMeeting(localTables.requirements).map(requirementDto), actions: byMeeting(localTables.actions).map(actionDto),
    review: byMeeting(localTables.reviews)[0] || null, recording: byMeeting(localTables.recordings)[0] || null,
    report: byMeeting(localTables.reports)[0] || null, calendarProposals: byMeeting(localTables.proposals).map(proposalDto)
  };
}

export async function getMeetingBundle(id) {
  if (!usingPostgres) return localBundle(id);
  const db = database();
  const [meeting, segments, summary, requirements, actions, review, recording, report, proposals] = await Promise.all([
    db.query('select * from public.meeting_sessions where id=$1', [id]), db.query('select * from public.meeting_transcript_segments where meeting_id=$1 order by sequence_number', [id]),
    db.query('select * from public.meeting_summaries where meeting_id=$1', [id]), db.query('select * from public.extracted_requirements where meeting_id=$1 order by created_at', [id]),
    db.query('select * from public.extracted_action_items where meeting_id=$1 order by created_at', [id]), db.query('select * from public.meeting_reviews where meeting_id=$1', [id]),
    db.query('select * from public.meeting_recordings where meeting_id=$1', [id]), db.query('select * from public.meeting_reports where meeting_id=$1', [id]),
    db.query('select * from public.proposed_calendar_items where meeting_id=$1 order by created_at', [id])
  ]);
  if (!meeting.rows[0]) return null;
  const summaryRow = summary.rows[0];
  return {
    meeting: meetingDto(meeting.rows[0]), segments: segments.rows.map(segmentDto),
    summary: summaryRow && { summary: summaryRow.summary, extraction: summaryRow.extraction, language: summaryRow.language, generationStatus: String(summaryRow.generation_status).toLowerCase() },
    requirements: requirements.rows.map(requirementDto), actions: actions.rows.map(actionDto), review: review.rows[0] || null,
    recording: recording.rows[0] || null, report: report.rows[0] || null, calendarProposals: proposals.rows.map(proposalDto)
  };
}

export async function updateMeetingLinks(meetingId, patch) {
  if (!usingPostgres) return localUpdate(localTables.meetings, meetingId, { clientId: patch.clientId ?? null, eventId: patch.eventId ?? null, updatedAt: new Date().toISOString() });
  await database().query('update public.meeting_sessions set client_id=$2,event_id=$3,updated_at=now() where id=$1', [meetingId, patch.clientId || null, patch.eventId || null]);
  await database().query('update public.proposed_calendar_items set client_id=$2,event_id=$3,updated_at=now() where meeting_id=$1 and approval_status=$4', [meetingId, patch.clientId || null, patch.eventId || null, 'PENDING_APPROVAL']);
}

export async function updateExtractedRequirement(id, patch) {
  if (!usingPostgres) return requirementDto(localUpdate(localTables.requirements, id, { ...(patch.value !== undefined ? { reviewedValue: patch.value } : {}), ...(patch.status ? { status: patch.status } : {}), updatedAt: new Date().toISOString() }));
  const { rows } = await database().query('update public.extracted_requirements set reviewed_value=case when $2 then $3 else reviewed_value end,status=coalesce($4,status),updated_at=now() where id=$1 returning *', [id, patch.value !== undefined, patch.value ?? null, patch.status ? String(patch.status).toUpperCase() : null]);
  return requirementDto(rows[0]);
}

export async function updateExtractedAction(id, patch) {
  const values = { ...(patch.title !== undefined ? { title: patch.title } : {}), ...(patch.description !== undefined ? { description: patch.description } : {}), ...(patch.department !== undefined ? { department: patch.department } : {}), ...(patch.priority !== undefined ? { priority: patch.priority } : {}), ...(patch.dueDate !== undefined ? { dueDate: patch.dueDate } : {}), ...(patch.approvalStatus ? { approvalStatus: patch.approvalStatus } : {}), ...(patch.createdTaskId !== undefined ? { createdTaskId: patch.createdTaskId } : {}) };
  if (!usingPostgres) return actionDto(localUpdate(localTables.actions, id, { ...values, updatedAt: new Date().toISOString() }));
  const { rows } = await database().query(`update public.extracted_action_items set title=coalesce($2,title),description=coalesce($3,description),department=coalesce($4,department),priority=coalesce($5,priority),due_date=case when $6 then $7 else due_date end,approval_status=coalesce($8,approval_status),created_task_id=case when $9 then $10 else created_task_id end,updated_at=now() where id=$1 returning *`, [id, patch.title ?? null, patch.description ?? null, patch.department ?? null, patch.priority ? String(patch.priority).toUpperCase() : null, patch.dueDate !== undefined, patch.dueDate ?? null, patch.approvalStatus ? String(patch.approvalStatus).toUpperCase() : null, patch.createdTaskId !== undefined, patch.createdTaskId ?? null]);
  return actionDto(rows[0]);
}

export async function saveMeetingReview(meetingId, actor, { status = 'draft', notes = '' } = {}) {
  const now = new Date().toISOString();
  if (!usingPostgres) {
    const current = localOne(localTables.reviews, [{ column: 'meetingId', value: meetingId }]);
    const review = current ? localUpdate(localTables.reviews, current.id, { reviewerId: actorUserId(actor), status, notes, reviewedAt: status === 'reviewed' ? now : null, updatedAt: now }) : localInsert(localTables.reviews, { meetingId, reviewerId: actorUserId(actor), status, notes, reviewedAt: status === 'reviewed' ? now : null, createdAt: now, updatedAt: now });
    localUpdate(localTables.meetings, meetingId, { reviewStatus: status, status: status === 'reviewed' ? 'reviewed' : 'ready_for_review', updatedAt: now });
    return review;
  }
  const state = String(status).toUpperCase();
  const { rows } = await database().query(`insert into public.meeting_reviews(meeting_id,reviewer_id,status,notes,reviewed_at) values($1,$2,$3,$4,case when $3='REVIEWED' then now() end) on conflict(meeting_id) do update set reviewer_id=excluded.reviewer_id,status=excluded.status,notes=excluded.notes,reviewed_at=excluded.reviewed_at,updated_at=now() returning *`, [meetingId, actorUserId(actor), state, notes]);
  await database().query(`update public.meeting_sessions set review_status=$2,status=case when $2='REVIEWED' then 'REVIEWED' else 'READY_FOR_REVIEW' end,updated_at=now() where id=$1`, [meetingId, state]);
  return rows[0];
}

export async function updateCalendarProposal(id, patch) {
  if (!usingPostgres) return proposalDto(localUpdate(localTables.proposals, id, { ...patch, updatedAt: new Date().toISOString() }));
  const { rows } = await database().query(`update public.proposed_calendar_items set title=coalesce($2,title),description=coalesce($3,description),proposed_start_at=case when $4 then $5 else proposed_start_at end,proposed_end_at=case when $6 then $7 else proposed_end_at end,all_day=coalesce($8,all_day),department=coalesce($9,department),proposed_assignee_id=case when $10 then $11 else proposed_assignee_id end,priority=coalesce($12,priority),reminder_minutes=case when $13 then $14 else reminder_minutes end,destination_calendar=coalesce($15,destination_calendar),approval_status=coalesce($16,approval_status),reviewer_id=case when $17 then $18 else reviewer_id end,reviewed_at=case when $17 then now() else reviewed_at end,rejection_reason=case when $19 then $20 else rejection_reason end,created_calendar_event_id=case when $21 then $22 else created_calendar_event_id end,created_task_id=case when $23 then $24 else created_task_id end,updated_at=now() where id=$1 returning *`, [id, patch.title ?? null, patch.description ?? null, patch.proposedStartAt !== undefined, patch.proposedStartAt ?? null, patch.proposedEndAt !== undefined, patch.proposedEndAt ?? null, patch.allDay === undefined ? null : Boolean(patch.allDay), patch.department ?? null, patch.proposedAssigneeId !== undefined, patch.proposedAssigneeId ?? null, patch.priority ? String(patch.priority).toUpperCase() : null, patch.reminderMinutes !== undefined, patch.reminderMinutes ?? null, patch.destinationCalendar ?? null, patch.approvalStatus ? String(patch.approvalStatus).toUpperCase() : null, patch.reviewerId !== undefined, patch.reviewerId ?? null, patch.rejectionReason !== undefined, patch.rejectionReason ?? null, patch.createdCalendarEventId !== undefined, patch.createdCalendarEventId ?? null, patch.createdTaskId !== undefined, patch.createdTaskId ?? null]);
  return proposalDto(rows[0]);
}

export async function findCalendarProposal(id) {
  if (!usingPostgres) return proposalDto(localOne(localTables.proposals, [{ column: 'id', value: id }]));
  const { rows } = await database().query('select * from public.proposed_calendar_items where id=$1', [id]);
  return rows[0] ? proposalDto(rows[0]) : null;
}

export async function listClientKnowledge(clientId) {
  if (!usingPostgres) return listRows(localTables.knowledge).data.filter((row) => String(row.clientId) === String(clientId));
  const { rows } = await database().query('select id,client_id as "clientId",content,source_meeting_id as "sourceMeetingId",created_by as "createdBy",approved_by as "approvedBy",status,created_at as "createdAt",updated_at as "updatedAt" from public.client_knowledge where client_id=$1 and status<>$2 order by updated_at desc', [clientId, 'ARCHIVED']);
  return rows;
}

export async function createClientKnowledge(actor, input) {
  if (!usingPostgres) return localInsert(localTables.knowledge, { clientId: input.clientId, content: input.content, sourceMeetingId: input.sourceMeetingId, createdBy: actorUserId(actor), approvedBy: actorUserId(actor), status: 'approved', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
  const { rows } = await database().query(`insert into public.client_knowledge(client_id,content,source_meeting_id,created_by,approved_by,status) values($1,$2,$3,$4,$4,'APPROVED') returning id,client_id as "clientId",content,source_meeting_id as "sourceMeetingId",created_by as "createdBy",approved_by as "approvedBy",status,created_at as "createdAt",updated_at as "updatedAt"`, [input.clientId, input.content, input.sourceMeetingId, actorUserId(actor)]);
  return rows[0];
}

export async function recordOmiAudit(actor, action, meetingId = null, metadata = {}, correlationId = null) {
  const safeMetadata = { ...metadata };
  for (const key of Object.keys(safeMetadata)) if (/token|secret|transcript/i.test(key)) delete safeMetadata[key];
  if (!usingPostgres) return localInsert(localTables.audits, { userId: actorUserId(actor), meetingId, action, metadata: safeMetadata, correlationId, createdAt: new Date().toISOString() });
  await database().query('insert into public.integration_audit_logs(user_id,meeting_id,action,metadata,correlation_id) values($1,$2,$3,$4::jsonb,$5)', [actorUserId(actor), meetingId, action, JSON.stringify(safeMetadata), correlationId]);
}
