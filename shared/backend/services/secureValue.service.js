import crypto from 'crypto';
import { env } from '../config/env.js';

const PREFIX = 'enc:v1:';

function encryptionKey() {
  const secret = String(env.secureStorageKey || '');
  if (!secret) {
    const error = new Error('STORAGE_ENCRYPTION_KEY is required before sensitive values can be saved.');
    error.code = 'STORAGE_ENCRYPTION_KEY_REQUIRED';
    error.status = 500;
    throw error;
  }
  return crypto.createHash('sha256').update(secret, 'utf8').digest();
}

export function isEncryptedValue(value) {
  return String(value || '').startsWith(PREFIX);
}

export function encryptSensitiveValue(value) {
  const plaintext = String(value ?? '');
  if (!plaintext || isEncryptedValue(plaintext)) return plaintext;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${PREFIX}${iv.toString('base64url')}:${tag.toString('base64url')}:${ciphertext.toString('base64url')}`;
}

export function decryptSensitiveValue(value) {
  const stored = String(value ?? '');
  if (!isEncryptedValue(stored)) return stored;
  const parts = stored.slice(PREFIX.length).split(':');
  if (parts.length !== 3) throw new Error('Sensitive value has an invalid encryption envelope.');
  const [iv, tag, ciphertext] = parts.map((part) => Buffer.from(part, 'base64url'));
  const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

export function getSensitiveStorageStatus(value) {
  return {
    encryptionConfigured: Boolean(env.secureStorageKey),
    stored: Boolean(value),
    encrypted: isEncryptedValue(value),
    needsMigration: Boolean(value) && !isEncryptedValue(value)
  };
}
