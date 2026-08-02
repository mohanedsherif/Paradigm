import crypto from 'node:crypto';

function encryptionKey(rawKey) {
  const value = String(rawKey || '').trim();
  if (!value) {
    const error = new Error('OMI_TOKEN_ENCRYPTION_KEY is required before provider tokens can be stored.');
    error.code = 'OMI_ENCRYPTION_KEY_REQUIRED';
    error.status = 503;
    throw error;
  }
  if (/^[a-f0-9]{64}$/i.test(value)) return Buffer.from(value, 'hex');
  const decoded = Buffer.from(value, 'base64');
  if (decoded.length === 32) return decoded;
  const error = new Error('OMI_TOKEN_ENCRYPTION_KEY must be 32 bytes encoded as 64 hex characters or base64.');
  error.code = 'OMI_ENCRYPTION_KEY_INVALID';
  error.status = 503;
  throw error;
}

export function encryptOmiSecret(plaintext, rawKey = process.env.OMI_TOKEN_ENCRYPTION_KEY) {
  if (!plaintext) return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(rawKey), iv);
  const ciphertext = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), ciphertext.toString('base64url')].join('.');
}

export function decryptOmiSecret(envelope, rawKey = process.env.OMI_TOKEN_ENCRYPTION_KEY) {
  if (!envelope) return null;
  const [version, encodedIv, encodedTag, encodedCiphertext] = String(envelope).split('.');
  if (version !== 'v1' || !encodedIv || !encodedTag || !encodedCiphertext) {
    const error = new Error('Encrypted Omi credential has an unsupported format.');
    error.code = 'OMI_ENCRYPTED_SECRET_INVALID';
    throw error;
  }
  const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(rawKey), Buffer.from(encodedIv, 'base64url'));
  decipher.setAuthTag(Buffer.from(encodedTag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(encodedCiphertext, 'base64url')), decipher.final()]).toString('utf8');
}

export function createOAuthState() {
  return crypto.randomBytes(32).toString('base64url');
}

export function oauthStateMatches(expected, received) {
  const left = Buffer.from(String(expected || ''));
  const right = Buffer.from(String(received || ''));
  return left.length > 0 && left.length === right.length && crypto.timingSafeEqual(left, right);
}

