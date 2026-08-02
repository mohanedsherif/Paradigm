// Adapter selection is keyed on DATABASE_URL presence, not NODE_ENV: a
// misconfigured/missing NODE_ENV must never cause a real, DATABASE_URL-backed
// deployment to silently fall back to ephemeral, per-instance JSON storage.
// (config/env.js separately refuses to boot at all when NODE_ENV=production
// has no DATABASE_URL.) The conditional dynamic import still keeps local
// fixtures out of the production import graph.
import { usingPostgres } from '../config/env.js';

const adapter = usingPostgres
  ? await import('./postgresRows.service.js')
  : await import('./localDatabase.service.js');

if (usingPostgres) await adapter.initializePostgresRows();

export const mode = usingPostgres ? 'postgres' : 'local-json';

export const listRows = adapter.listRows;
export const insertRows = adapter.insertRows;
export const updateRows = adapter.updateRows;
export const deleteRows = adapter.deleteRows;
export const upsertRow = adapter.upsertRow;
export const saveStorageObject = adapter.saveStorageObject;
export const getStorageObject = adapter.getStorageObject;
export const removeStorageObjects = adapter.removeStorageObjects;

export async function flushDataStoreWrites() {
  if (adapter.flushDataStoreWrites) await adapter.flushDataStoreWrites();
}

