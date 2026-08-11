import assert from 'node:assert/strict';
import test from 'node:test';

process.env.DATABASE_URL = '';
process.env.NODE_ENV = 'test';

const { searchAccountManagerAdminMediaSemantically } = await import('../services/accountManagerAdmin.service.js');
const { searchMediaByEmbeddingForEventScope } = await import('../db/repositories/mediaEmbeddings.repository.js');

test('department-scoped semantic media search rejects non-admin roles before any lookup', async () => {
  const actors = [
    { id: 'am-1', role: 'account_manager' },
    { id: 'studio-1', role: 'studio' },
    { id: 'guest-1', role: 'guest' },
  ];
  for (const actor of actors) {
    await assert.rejects(
      searchAccountManagerAdminMediaSemantically(actor, { query: 'podium' }),
      (error) => error.status === 403 && error.code === 'ACCOUNT_MANAGER_ADMIN_REQUIRED',
    );
  }
});

test('department-scoped semantic media search requires a non-empty query', async () => {
  const admin = { id: 'am-admin-1', role: 'account_manager_admin' };
  await assert.rejects(
    searchAccountManagerAdminMediaSemantically(admin, { query: '   ' }),
    (error) => error.status === 400 && error.code === 'SEMANTIC_QUERY_REQUIRED',
  );
});

test('event-scoped embedding search never queries the database for an empty event allowlist', async () => {
  const rows = await searchMediaByEmbeddingForEventScope({ eventIds: [], embedding: [], limit: 10 });
  assert.deepEqual(rows, []);
});
