import pg from 'pg';

let pool;

export function getDatabasePool() {
  if (!process.env.DATABASE_URL) return null;
  if (!pool) {
    pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: Number(process.env.DATABASE_POOL_SIZE) || 10 });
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

export async function withTransaction(work) {
  const database = getDatabasePool();
  if (!database) throw new Error('DATABASE_URL is required for PostgreSQL persistence.');
  const client = await database.connect();
  try { await client.query('begin'); const result = await work(client); await client.query('commit'); return result; }
  catch (error) { await client.query('rollback'); throw error; }
  finally { client.release(); }
}
