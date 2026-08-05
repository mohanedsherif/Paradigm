import assert from 'node:assert/strict';
import test from 'node:test';

process.env.DATABASE_URL = '';
process.env.NODE_ENV = 'test';

const { searchAuthorizedMediaByEmbedding } = await import('../db/repositories/mediaEmbeddings.repository.js');
const { actorCanAccessMedia, createMediaAccessLinks } = await import('../services/mediaAccess.service.js');
const { searchMediaSemantically } = await import('../services/mediaSemanticSearch.service.js');
const { searchAuthorizedOneDriveMedia } = await import('../services/oneDriveMediaSearch.service.js');

const forbiddenActors = [
  {
    id: '00000000-0000-4000-8000-000000000010',
    role: 'account_manager',
    permissions: ['account_manager.media.view_published', 'account_manager.media.download']
  },
  {
    id: '00000000-0000-4000-8000-000000000011',
    role: 'account_manager_admin',
    permissions: ['account_manager_admin.media.view_department', 'account_manager.media.view_published', 'account_manager.media.download']
  }
];

test('Account Management roles are rejected before shared semantic, repository, OneDrive, or link work', async () => {
  for (const actor of forbiddenActors) {
    await assert.rejects(
      searchMediaSemantically({ query: 'private draft media' }, actor),
      (error) => error.status === 403 && error.code === 'SEMANTIC_MEDIA_SEARCH_ROLE_DISABLED'
    );
    await assert.rejects(
      searchAuthorizedMediaByEmbedding({ actor, embedding: [], limit: 1 }),
      (error) => error.status === 403 && error.code === 'SEMANTIC_MEDIA_SEARCH_ROLE_DISABLED'
    );
    await assert.rejects(
      searchAuthorizedOneDriveMedia({}, actor),
      (error) => error.status === 403 && error.code === 'ONEDRIVE_MEDIA_BROWSE_DENIED'
    );
    await assert.rejects(
      createMediaAccessLinks('00000000-0000-4000-8000-000000000001', actor),
      (error) => error.status === 403 && error.code === 'MEDIA_ACCESS_ROLE_DISABLED'
    );
  }
});

test('generic media access policy contains only internal role scopes', () => {
  const media = {
    status: 'ACTIVE',
    uploaded_by: '00000000-0000-4000-8000-000000000020',
    client_account_manager_id: forbiddenActors[0].id
  };

  assert.equal(actorCanAccessMedia(media, forbiddenActors[0]), false);
  assert.equal(actorCanAccessMedia(media, forbiddenActors[1]), false);
  assert.equal(actorCanAccessMedia(media, {
    id: media.uploaded_by,
    role: 'studio',
    permissions: ['media.view_studio']
  }), true);
  assert.equal(actorCanAccessMedia(media, {
    id: '00000000-0000-4000-8000-000000000021',
    role: 'studio',
    permissions: ['media.view_studio']
  }), false);
  assert.equal(actorCanAccessMedia(media, {
    id: '00000000-0000-4000-8000-000000000022',
    role: 'manager',
    permissions: ['media.view_all_departments']
  }), true);
});
