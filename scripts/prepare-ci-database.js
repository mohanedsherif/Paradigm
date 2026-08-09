#!/usr/bin/env node
import pg from 'pg';

if (process.env.CI !== 'true') {
  throw new Error('The Supabase auth stub may only be created in CI.');
}

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL is required.');
}

const database = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 });

try {
  await database.query('create schema if not exists auth');
  await database.query(`
    create table if not exists auth.users (
      id uuid primary key
    )
  `);
  await database.query('create schema if not exists extensions');

  await database.query('create schema if not exists storage');
  await database.query(`
    create table if not exists storage.buckets (
      id text primary key,
      name text not null,
      public boolean not null default false,
      file_size_limit bigint,
      allowed_mime_types text[]
    )
  `);

  await database.query(`
    do $$
    begin
      if not exists (select 1 from pg_roles where rolname = 'anon') then
        create role anon nologin;
      end if;
      if not exists (select 1 from pg_roles where rolname = 'authenticated') then
        create role authenticated nologin;
      end if;
      if not exists (select 1 from pg_roles where rolname = 'service_role') then
        create role service_role nologin;
      end if;
    end
    $$;
  `);
} finally {
  await database.end();
}
