import { checkDatabase } from '../db/client.js';
import * as dataStore from '../services/dataStore.service.js';

export async function getHealth(_req, res) {
  res.status(200).json({
    status: 'ok',
    uptimeSeconds: Math.round(process.uptime())
  });
}

export async function getReadiness(_req, res) {
  const database = await checkDatabase();
  // Belt-and-suspenders: config/env.js already refuses to boot in this state,
  // but if that ever drifts, the readiness probe itself must fail rather than
  // silently report healthy while writing to ephemeral, per-instance storage.
  const persistenceMisconfigured = process.env.NODE_ENV === 'production' && dataStore.mode !== 'postgres';
  const ready = database.connected && !persistenceMisconfigured;
  res.status(ready ? 200 : 503).json({
    status: ready ? 'ready' : 'not_ready',
    database: database.connected ? 'connected' : 'disconnected',
    reason: persistenceMisconfigured ? 'NODE_ENV=production but persistence adapter is not postgres' : database.reason,
    persistenceMode: dataStore.mode
  });
}
