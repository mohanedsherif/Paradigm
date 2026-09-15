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

function isTransientConnectionError(error) {
  return error?.message === 'timeout expired'
    || error?.message === 'Connection terminated unexpectedly'
    || error?.message === 'Connection terminated due to connection timeout'
    || error?.message === 'timeout exceeded when trying to connect';
}

// This project's local dev network intermittently stalls the initial TCP/TLS
// handshake to the Supabase pooler (observed: ~40% of fresh connection attempts
// hang until connectionTimeoutMillis, with no pattern tied to a specific resolved
// IP), while a retry immediately after succeeds in well under a second. Retrying
// transient connection timeouts here masks that flakiness for every caller
// instead of requiring each query site to implement its own retry.
async function withConnectionRetry(fn, attempts = 3, delayMs = 250) {
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await fn();
    } catch (error) {
      if (attempt === attempts || !isTransientConnectionError(error)) throw error;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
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
    const rawQuery = pool.query.bind(pool);
    const rawConnect = pool.connect.bind(pool);
    pool.query = (...args) => withConnectionRetry(() => rawQuery(...args));
    pool.connect = (...args) => withConnectionRetry(() => rawConnect(...args));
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
