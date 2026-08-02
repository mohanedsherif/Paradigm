import { omiConversationFixtures } from '../fixtures/omiConversations.js';

export function createOmiMockProvider({ scenario = process.env.OMI_MOCK_SCENARIO || 'success' } = {}) {
  return {
    name: 'mock',
    async listConversations({ limit = 25, offset = 0 } = {}) {
      if (scenario === 'api-failure') {
        const error = new Error('The mock Omi provider simulated an API failure.');
        error.code = 'OMI_UPSTREAM_UNAVAILABLE';
        error.status = 502;
        throw error;
      }
      if (scenario === 'malformed') return [{ id: '', transcript_segments: 'invalid' }];
      return omiConversationFixtures.slice(offset, offset + limit);
    }
  };
}

