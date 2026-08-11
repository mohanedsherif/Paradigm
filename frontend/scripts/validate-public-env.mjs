import { loadEnv } from 'vite';
import path from 'node:path';

const frontendDir = path.resolve(import.meta.dirname, '..');
const repoRoot = path.resolve(frontendDir, '..');
const values = { ...loadEnv(process.env.NODE_ENV || 'production', repoRoot, ''), ...process.env };
const publicPrefixes = /^(VITE_|NEXT_PUBLIC_|PUBLIC_|REACT_APP_)/;
const forbiddenNames = /(SECRET|SERVICE_ROLE|SERVICE_KEY|DATABASE_URL|ENCRYPTION|CLIP_API_KEY|MICROSOFT.*SECRET|JWT_SECRET)/i;

for (const [name, value] of Object.entries(values)) {
  if (publicPrefixes.test(name) && forbiddenNames.test(name) && String(value || '').trim()) {
    throw new Error(`Unsafe browser-exposed environment variable: ${name}.`);
  }
}

const supabaseUrl = String(values.VITE_SUPABASE_URL || '').trim();
const publishableKey = String(values.VITE_SUPABASE_PUBLISHABLE_KEY || '').trim();
if (Boolean(supabaseUrl) !== Boolean(publishableKey)) {
  throw new Error('VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY must be configured together.');
}
if (supabaseUrl) {
  try {
    const url = new URL(supabaseUrl);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('invalid protocol');
  } catch {
    throw new Error('VITE_SUPABASE_URL must be a valid absolute HTTP(S) URL.');
  }
}
