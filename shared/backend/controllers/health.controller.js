import { checkDatabase } from '../db/client.js';

export async function getHealth(_req, res) {
  const database = await checkDatabase();
  res.status(database.connected ? 200 : 503).json({ status: database.connected ? 'ok' : 'degraded', database: database.connected ? 'connected' : 'disconnected' });
}
