import crypto from 'crypto';

const PASSWORD_PREFIX = 'scrypt';

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password || ''), salt, 64).toString('hex');
  return `${PASSWORD_PREFIX}$${salt}$${hash}`;
}

export function isPasswordHashed(value) {
  return String(value || '').startsWith(`${PASSWORD_PREFIX}$`);
}

export function verifyPassword(password, storedPassword) {
  if (!storedPassword) return false;

  if (!isPasswordHashed(storedPassword)) {
    return String(password || '') === String(storedPassword);
  }

  const [, salt, storedHash] = String(storedPassword).split('$');
  if (!salt || !storedHash) return false;

  const candidateHash = crypto.scryptSync(String(password || ''), salt, 64).toString('hex');
  const left = Buffer.from(storedHash, 'hex');
  const right = Buffer.from(candidateHash, 'hex');

  if (left.length != right.length) return false;
  return crypto.timingSafeEqual(left, right);
}
