#!/usr/bin/env node
import pg from 'pg';

const connectionString = process.env.DATABASE_PUBLIC_URL || process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error('DATABASE_URL or DATABASE_PUBLIC_URL is required.');
}

const database = new pg.Client({ connectionString });

try {
  await database.connect();
  const result = await database.query(`
    select
      current_setting('server_version') as version,
      exists(
        select 1 from pg_available_extensions where name = 'vector'
      ) as vector_available,
      exists(
        select 1
        from information_schema.tables
        where table_schema = 'auth' and table_name = 'users'
      ) as auth_users
  `);

  console.log(JSON.stringify(result.rows[0]));
} finally {
  await database.end();
}
