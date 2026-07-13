import assert from 'node:assert/strict';
import test from 'node:test';
import { env } from '../config/env.js';
import { decryptSensitiveValue, encryptSensitiveValue, getSensitiveStorageStatus, isEncryptedValue } from '../services/secureValue.service.js';

test('sensitive storage uses an authenticated versioned envelope', () => {
  const original = env.secureStorageKey;
  env.secureStorageKey = 'test-only-storage-key-with-at-least-32-characters';
  try {
    const encrypted = encryptSensitiveValue('https://graph.example/upload/secret');
    assert.equal(isEncryptedValue(encrypted), true);
    assert.equal(encrypted.includes('graph.example'), false);
    assert.equal(decryptSensitiveValue(encrypted), 'https://graph.example/upload/secret');
    assert.deepEqual(getSensitiveStorageStatus(encrypted), {
      encryptionConfigured: true, stored: true, encrypted: true, needsMigration: false
    });
  } finally {
    env.secureStorageKey = original;
  }
});

test('legacy plaintext remains readable and is marked for migration', () => {
  assert.equal(decryptSensitiveValue('legacy-value'), 'legacy-value');
  assert.equal(getSensitiveStorageStatus('legacy-value').needsMigration, true);
});

test('new sensitive writes fail closed when no encryption key is configured', () => {
  const original = env.secureStorageKey;
  env.secureStorageKey = '';
  try {
    assert.throws(() => encryptSensitiveValue('secret'), { code: 'STORAGE_ENCRYPTION_KEY_REQUIRED' });
  } finally {
    env.secureStorageKey = original;
  }
});
