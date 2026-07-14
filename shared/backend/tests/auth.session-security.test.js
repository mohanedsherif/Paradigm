import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const tempDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'paradigm-auth-test-'));
const databaseFile = path.join(tempDirectory, 'database.json');
process.env.PARADIGM_DATABASE_FILE = databaseFile;

const auth = await import('../services/auth.service.js');
const database = await import('../services/localDatabase.service.js');

test.after(() => {
  fs.rmSync(tempDirectory, { recursive: true, force: true });
});

test('legacy plaintext sessions are invalidated and new sessions are hashed at rest', () => {
  database.insertRows('sessions', {
    token: 'legacy-plaintext-session',
    userId: 6,
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 60_000).toISOString()
  });

  assert.equal(auth.getUserForToken('legacy-plaintext-session'), null);
  assert.equal(database.listRows('sessions').data.some((session) => session.token), false);

  const result = auth.login('account.manager@paradigm.accounts', 'account123', '127.0.0.1');
  const storedSession = database.listRows('sessions').data.find((session) => session.userId === 6);

  assert.equal(typeof result.token, 'string');
  assert.equal(result.token.length, 64);
  assert.equal(storedSession.token, undefined);
  assert.match(storedSession.tokenHash, /^[a-f0-9]{64}$/);
  assert.notEqual(storedSession.tokenHash, result.token);
  assert.equal(auth.getUserForToken(result.token)?.id, 6);

  auth.logout(result.token, 6);
  assert.equal(auth.getUserForToken(result.token), null);
});

