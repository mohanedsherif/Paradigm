import { env } from '../config/env.js';
import { createOmiMockProvider } from './omiMockProvider.service.js';

const OFFICIAL_CONVERSATIONS_PATH = '/v1/dev/user/conversations';

function failure(code, message, status = 502) {
  const error = new Error(message);
  error.code = code;
  error.status = status;
  return error;
}

export function normalizeOmiConversation(input) {
  if (!input || typeof input !== 'object' || !String(input.id || '').trim()) {
    throw failure('OMI_CONVERSATION_INVALID', 'Omi returned a conversation without an ID.');
  }
  if (input.transcript_segments !== undefined && !Array.isArray(input.transcript_segments)) {
    throw failure('OMI_CONVERSATION_INVALID', 'Omi returned malformed transcript segments.');
  }
  const segments = (input.transcript_segments || []).map((segment, index) => {
    const text = String(segment?.text || '').trim();
    if (!text) throw failure('OMI_CONVERSATION_INVALID', `Omi transcript segment ${index + 1} has no text.`);
    return {
      providerSegmentId: segment.id ? String(segment.id) : null,
      speaker: String(segment.speaker_name || segment.speaker || `Speaker ${Number(segment.speaker_id ?? index) + 1}`),
      text,
      start: Number.isFinite(Number(segment.start)) ? Number(segment.start) : null,
      end: Number.isFinite(Number(segment.end)) ? Number(segment.end) : null,
      sequenceNumber: index + 1
    };
  });
  return {
    providerConversationId: String(input.id),
    title: String(input.structured?.title || 'Omi meeting').trim(),
    overview: String(input.structured?.overview || '').trim(),
    actionItems: Array.isArray(input.structured?.action_items) ? input.structured.action_items : [],
    events: Array.isArray(input.structured?.events) ? input.structured.events : [],
    language: String(input.language || ''),
    source: String(input.source || 'omi'),
    createdAt: input.created_at || null,
    startedAt: input.started_at || input.created_at || null,
    endedAt: input.finished_at || null,
    segments,
    audioReference: input.audio_url || input.recording_url || null,
    rawMetadata: {
      source: input.source || 'omi',
      folderId: input.folder_id || null,
      folderName: input.folder_name || null,
      discarded: Boolean(input.discarded)
    }
  };
}

export function createOmiDeveloperApiProvider({ fetchImpl = fetch } = {}) {
  return {
    name: 'developer_api',
    async listConversations({ limit = 25, offset = 0, startDate } = {}) {
      if (!env.omi.devApiKey) throw failure('OMI_DEV_API_KEY_REQUIRED', 'OMI_DEV_API_KEY is not configured.', 503);
      const endpoint = new URL(OFFICIAL_CONVERSATIONS_PATH, `${env.omi.apiBaseUrl.replace(/\/+$/, '')}/`);
      endpoint.searchParams.set('limit', String(Math.min(100, Math.max(1, Number(limit) || 25))));
      endpoint.searchParams.set('offset', String(Math.max(0, Number(offset) || 0)));
      endpoint.searchParams.set('include_transcript', 'true');
      if (startDate) endpoint.searchParams.set('start_date', new Date(startDate).toISOString());
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), env.omi.requestTimeoutMs);
      try {
        const response = await fetchImpl(endpoint, {
          signal: controller.signal,
          headers: { Authorization: `Bearer ${env.omi.devApiKey}`, Accept: 'application/json' }
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw failure('OMI_UPSTREAM_ERROR', `Omi returned HTTP ${response.status}.`, response.status === 401 ? 502 : response.status);
        if (!Array.isArray(payload)) throw failure('OMI_UPSTREAM_INVALID', 'Omi returned an unexpected conversation-list payload.');
        return payload;
      } catch (error) {
        if (error.name === 'AbortError') throw failure('OMI_UPSTREAM_TIMEOUT', 'The Omi request timed out.', 504);
        throw error;
      } finally {
        clearTimeout(timeout);
      }
    }
  };
}

export function getOmiProvider(options = {}) {
  return env.omi.provider === 'mock' ? createOmiMockProvider(options) : createOmiDeveloperApiProvider(options);
}

export async function fetchNormalizedOmiConversations(options = {}, provider = getOmiProvider()) {
  const raw = await provider.listConversations(options);
  return raw.map(normalizeOmiConversation);
}

