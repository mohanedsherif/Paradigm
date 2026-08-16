import assert from 'node:assert/strict';
import test from 'node:test';

process.env.DATABASE_URL = '';
process.env.NODE_ENV = 'test';

const { searchAccountManagerMediaSemantically } = await import('../services/accountManagerCore.service.js');

const unassignedActor = { id: 'am-semantic-search-test-actor-no-assignments', role: 'account_manager' };

test('semantic media search requires a non-empty query', async () => {
  await assert.rejects(
    searchAccountManagerMediaSemantically(unassignedActor, { query: '   ' }),
    (error) => error.status === 400 && error.code === 'SEMANTIC_QUERY_REQUIRED',
  );
});

test('semantic media search rejects an overly long query before embedding', async () => {
  await assert.rejects(
    searchAccountManagerMediaSemantically(unassignedActor, { query: 'a'.repeat(501) }),
    (error) => error.status === 400 && error.code === 'SEMANTIC_QUERY_TOO_LONG',
  );
});

test('semantic media search only supports the Photos media type', async () => {
  await assert.rejects(
    searchAccountManagerMediaSemantically(unassignedActor, { query: 'blue podium', filters: { mediaType: 'VIDEO' } }),
    (error) => error.status === 400 && error.code === 'SEMANTIC_MEDIA_TYPE_UNSUPPORTED',
  );
});

test('semantic media search rejects a minimum similarity outside 0..1', async () => {
  await assert.rejects(
    searchAccountManagerMediaSemantically(unassignedActor, { query: 'blue podium', minimumSimilarity: 1.5 }),
    (error) => error.status === 400 && error.code === 'SEMANTIC_FILTER_INVALID',
  );
});

test('semantic media search rejects a date range where dateFrom is after dateTo', async () => {
  await assert.rejects(
    searchAccountManagerMediaSemantically(unassignedActor, {
      query: 'blue podium',
      filters: { dateFrom: '2026-06-01', dateTo: '2026-01-01' },
    }),
    (error) => error.status === 400 && error.code === 'SEMANTIC_FILTER_INVALID',
  );
});

test('an Account Manager with no assigned events gets an empty result without calling the embedding service', async () => {
  const result = await searchAccountManagerMediaSemantically(unassignedActor, { query: 'blue podium with a large LED screen' });
  assert.deepEqual(result.results, []);
  assert.equal(result.pagination.hasMore, false);
  assert.equal(result.query, 'blue podium with a large LED screen');
});
