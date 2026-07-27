import crypto from 'node:crypto';

const base64Url = (value) => Buffer.from(value).toString('base64url');
const jwtSecret = crypto.randomBytes(48).toString('base64url');
const now = Math.floor(Date.now() / 1000);
const expiresAt = now + (10 * 365 * 24 * 60 * 60);

function sign(role) {
  const header = base64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64Url(JSON.stringify({ role, iss: 'supabase', iat: now, exp: expiresAt }));
  const signature = crypto.createHmac('sha256', jwtSecret).update(`${header}.${payload}`).digest('base64url');
  return `${header}.${payload}.${signature}`;
}

const anonKey = sign('anon');
const serviceRoleKey = sign('service_role');

console.log(`JWT_SECRET=${jwtSecret}`);
console.log(`ANON_KEY=${anonKey}`);
console.log(`SERVICE_ROLE_KEY=${serviceRoleKey}`);
console.log(`SUPABASE_PUBLISHABLE_KEY=${anonKey}`);
console.log(`SUPABASE_SECRET_KEY=${serviceRoleKey}`);
console.log('\nKeep this output secret. Save it in infrastructure/supabase/.env and the root .env; never commit either file.');
