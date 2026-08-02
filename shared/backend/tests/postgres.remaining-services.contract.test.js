import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), 'utf8');

test('remaining workflow services use the environment-selected data store', () => {
  const runtimeRoots = [
    'shared/backend/services',
    'shared/backend/routes',
    'shared/backend/workers',
    'shared/backend/scripts',
    'departments/manager/backend',
    'departments/studio/backend'
  ];
  const directLegacyImports = [];

  function inspect(directory) {
    for (const entry of fs.readdirSync(path.join(root, directory), { withFileTypes: true })) {
      const relativePath = path.join(directory, entry.name);
      if (entry.isDirectory()) inspect(relativePath);
      else if (entry.name.endsWith('.js') && entry.name !== 'dataStore.service.js' && entry.name !== 'localDatabase.service.js') {
        if (read(relativePath).includes('localDatabase.service.js')) directLegacyImports.push(relativePath);
      }
    }
  }

  runtimeRoots.forEach(inspect);
  assert.deepEqual(directLegacyImports, []);
});

test('production adapter is PostgreSQL-only and schema is backend-only', () => {
  const selector = read('shared/backend/services/dataStore.service.js');
  const migration = read('supabase/migrations/202608020001_remaining_workflow_records.sql');
  assert.match(selector, /NODE_ENV === 'production'[\s\S]*postgresRows\.service\.js/);
  assert.match(selector, /NODE_ENV === 'production'[\s\S]*initializePostgresRows/);
  assert.match(migration, /create table if not exists public\.application_records/i);
  assert.match(migration, /create table if not exists public\.application_storage_objects/i);
  assert.match(migration, /enable row level security/i);
  assert.doesNotMatch(migration, /create policy|grant\s+(select|insert|update|delete)/i);
});

test('full importer excludes legacy sessions and imports workflow collections', () => {
  const importer = read('scripts/migrate-json-to-postgres.js');
  assert.match(importer, /collection === 'sessions'/);
  assert.match(importer, /insert into public\.application_records/);
  assert.match(importer, /insert into public\.application_storage_objects/);
});

