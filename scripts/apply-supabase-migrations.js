import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import pg from 'pg';
import '../shared/backend/config/env.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const migrationsDir = path.join(rootDir, 'supabase', 'migrations');

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL is required to apply database migrations.');
}

const database = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  max: 1
});

async function listMigrationFiles() {
  const entries = await fs.readdir(migrationsDir, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.sql'))
    .map((entry) => entry.name)
    .sort();
}

async function ensureMigrationTable(client) {
  await client.query(`
    create table if not exists public.schema_migrations (
      version text primary key,
      applied_at timestamptz not null default now()
    )
  `);
}

async function applyMigration(client, filename) {
  const existing = await client.query(
    'select 1 from public.schema_migrations where version = $1',
    [filename]
  );

  if (existing.rowCount > 0) {
    console.log(`Skipping ${filename}`);
    return;
  }

  const sql = await fs.readFile(path.join(migrationsDir, filename), 'utf8');
  console.log(`Applying ${filename}`);
  await client.query('begin');
  try {
    await client.query(sql);
    await client.query(
      'insert into public.schema_migrations (version) values ($1)',
      [filename]
    );
    await client.query('commit');
  } catch (error) {
    await client.query('rollback');
    throw error;
  }
}

async function main() {
  const client = await database.connect();
  try {
    await ensureMigrationTable(client);
    const files = await listMigrationFiles();
    for (const filename of files) {
      await applyMigration(client, filename);
    }
    console.log('Database migrations complete.');
  } finally {
    client.release();
    await database.end();
  }
}

main().catch((error) => {
  console.error('Database migrations failed.');
  console.error(error);
  process.exit(1);
});
