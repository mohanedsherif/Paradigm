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

if (usingPostgres) {
  try {
    await adapter.initializePostgresRows();
  } catch (error) {
    // This runs as a top-level await during module import, before server.js's
    // verifyServiceStartup() gets a chance to run its own DB check — so an
    // unhandled rejection here would otherwise crash the process with a raw
    // stack trace instead of the same clear FATAL message every other startup
    // failure produces. Fail the same way, on purpose, with context.
    console.error(`FATAL: PostgreSQL row-snapshot initialization failed (${error.message || error}). Application startup aborted.`);
    process.exit(1);
  }
}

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

