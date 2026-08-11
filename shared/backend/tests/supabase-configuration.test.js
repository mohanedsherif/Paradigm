import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { validateSupabaseConfiguration } from '../config/env.js';

const validSupabase = {
  NODE_ENV: 'production',
  PARADIGM_ENV: 'staging',
  SUPABASE_URL: 'https://staging-ref.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'publishable-key-with-enough-length',
  SUPABASE_SECRET_KEY: 'server-secret-key-with-enough-length',
  SUPABASE_JWKS_URL: 'https://staging-ref.supabase.co/auth/v1/.well-known/jwks.json',
  PARADIGM_SUPABASE_PROJECT_REF: 'staging-ref'
};

test('Supabase API configuration requires a complete valid credential set', () => {
  assert.throws(() => validateSupabaseConfiguration({ ...validSupabase, SUPABASE_URL: '' }), /must be configured together/);
  assert.throws(() => validateSupabaseConfiguration({ ...validSupabase, SUPABASE_URL: 'not a url' }), /SUPABASE_URL must be a valid/);
  assert.doesNotThrow(() => validateSupabaseConfiguration(validSupabase));
});

test('Supabase JWKS must belong to the configured project', () => {
  assert.throws(() => validateSupabaseConfiguration({
    ...validSupabase,
    SUPABASE_JWKS_URL: 'https://production-ref.supabase.co/auth/v1/.well-known/jwks.json'
  }), /must be the .* endpoint for SUPABASE_URL/);
});

test('Supabase staging project isolation guard rejects forbidden project references', () => {
  assert.throws(() => validateSupabaseConfiguration({
    ...validSupabase,
    PARADIGM_FORBIDDEN_SUPABASE_PROJECT_REFS: 'production-ref,staging-ref'
  }), /project forbidden/);
});

test('standard Supabase database URLs must match the configured API project', () => {
  assert.throws(() => validateSupabaseConfiguration({
    ...validSupabase,
    DATABASE_URL: 'postgresql://paradigm:password@db.production-ref.supabase.co:5432/paradigm'
  }), /identify different Supabase projects/);
});

test('frontend source does not reference browser-exposed privileged configuration', () => {
  const sourceRoots = [
    'frontend',
    'app/frontend',
    'shared/frontend',
    'departments/account-management/frontend',
    'utils/supabase/client.js'
  ];
  const forbidden = /import\.meta\.env\.(?:VITE_|NEXT_PUBLIC_|PUBLIC_|REACT_APP_)[A-Z0-9_]*(?:SECRET|SERVICE_ROLE|SERVICE_KEY|DATABASE_URL|ENCRYPTION|CLIP_API_KEY|JWT_SECRET)[A-Z0-9_]*/i;
  const walk = (target) => {
    const absolute = path.resolve(target);
    if (fs.statSync(absolute).isFile()) return [absolute];
    return fs.readdirSync(absolute, { withFileTypes: true }).flatMap((entry) => (
      entry.name === 'node_modules' || entry.name === 'dist' ? [] : walk(path.join(absolute, entry.name))
    ));
  };
  for (const file of sourceRoots.flatMap(walk).filter((file) => /\.(?:[cm]?js|jsx|ts|tsx)$/.test(file))) {
    assert.doesNotMatch(fs.readFileSync(file, 'utf8'), forbidden, file);
  }
});

test('every application table created by migrations has row level security enabled', () => {
  const migrationsDir = path.resolve('supabase/migrations');
  const migrations = fs.readdirSync(migrationsDir).filter((file) => file.endsWith('.sql'));
  const sql = migrations.map((file) => fs.readFileSync(path.join(migrationsDir, file), 'utf8')).join('\n');
  const tables = [...sql.matchAll(/create table(?: if not exists)? public\.([a-z_]+)/gi)].map((match) => match[1]);
  for (const table of new Set(tables)) {
    assert.match(sql, new RegExp(`alter table public\\.${table} enable row level security`, 'i'), `${table} is missing RLS`);
  }
});
