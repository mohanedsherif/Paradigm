import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const tempDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'paradigm-auth-test-'));
const legacyFile = path.join(tempDirectory, 'database.json');
fs.writeFileSync(legacyFile, JSON.stringify({ users: [{ email: 'legacy@example.test' }], sessions: [] }));
process.env.PARADIGM_DATABASE_FILE = legacyFile;
const originalDatabaseUrl = process.env.DATABASE_URL;
const originalFallback = process.env.AUTH_LEGACY_JSON_FALLBACK;
process.env.AUTH_LEGACY_JSON_FALLBACK = 'false';
process.env.DATABASE_URL = '';

const auth = await import('../services/auth.service.js');

test.after(() => {
  if (originalDatabaseUrl === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = originalDatabaseUrl;
  if (originalFallback === undefined) delete process.env.AUTH_LEGACY_JSON_FALLBACK;
  else process.env.AUTH_LEGACY_JSON_FALLBACK = originalFallback;
  fs.rmSync(tempDirectory, { recursive: true, force: true });
});

test('authentication fails closed when PostgreSQL is unavailable and never reads legacy JSON', async () => {
  await assert.rejects(
    auth.login('legacy@example.test', 'not-a-password', '127.0.0.1'),
    (error) => error.code === 'AUTH_DATABASE_UNAVAILABLE' && error.status === 503
  );
  await assert.rejects(
    auth.getUserForToken('legacy-session-token'),
    (error) => error.code === 'AUTH_DATABASE_UNAVAILABLE' && error.status === 503
  );
  assert.equal(fs.readFileSync(legacyFile, 'utf8'), JSON.stringify({ users: [{ email: 'legacy@example.test' }], sessions: [] }));
});
