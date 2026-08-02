import pg from 'pg';

let pool;

function assertPostgresUrl(connectionString) {
  try {
    const parsed = new URL(connectionString);
    if (!['postgres:', 'postgresql:'].includes(parsed.protocol)) {
      const error = new Error('DATABASE_URL must use the postgres:// or postgresql:// protocol.');
      error.code = 'DATABASE_URL_INVALID';
      throw error;
    }
  } catch (error) {
    if (error.code === 'DATABASE_URL_INVALID') throw error;
    const invalidUrlError = new Error('DATABASE_URL must be a valid Postgres connection string.');
    invalidUrlError.code = 'DATABASE_URL_INVALID';
    throw invalidUrlError;
  }
}

export function getDatabasePool() {
  if (!process.env.DATABASE_URL) return null;
  assertPostgresUrl(process.env.DATABASE_URL);
  if (!pool) {
    pool = new pg.Pool({
      connectionString: process.env.DATABASE_URL,
      max: Number(process.env.DATABASE_POOL_SIZE) || 10,
      connectionTimeoutMillis: Number(process.env.DATABASE_CONNECTION_TIMEOUT_MS) || 5_000
    });
    pool.on('error', (error) => console.error('PostgreSQL pool error', error));
  }
  return pool;
}

export async function checkDatabase() {
  const database = getDatabasePool();
  if (!database) return { connected: false, reason: 'DATABASE_URL is not configured' };
  try {
    await database.query('select 1');
    return { connected: true };
  } catch (error) {
    console.error('PostgreSQL health check failed', error);
    return { connected: false, reason: 'Database query failed' };
  }
}

export async function closeDatabasePool() {
  if (!pool) return;
  const closing = pool;
  pool = undefined;
  await closing.end();
}

export async function withTransaction(work) {
  const database = getDatabasePool();
  if (!database) throw new Error('DATABASE_URL is required for PostgreSQL persistence.');
  const client = await database.connect();
  try { await client.query('begin'); const result = await work(client); await client.query('commit'); return result; }
  catch (error) { await client.query('rollback'); throw error; }
  finally { client.release(); }
}
