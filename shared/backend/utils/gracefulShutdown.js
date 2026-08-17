import { flushDataStoreWrites } from '../services/dataStore.service.js';
import { closeDatabasePool } from '../db/client.js';

// Shared SIGTERM/SIGINT handling for the web server and background workers.
// Railway sends SIGTERM on every redeploy/restart/crash-recovery; without
// this, queued dataStore writes (see postgresRows.service.js's write queue)
// and in-flight Postgres connections can be dropped mid-request.
export function registerGracefulShutdown({ name, onShutdown, timeoutMs = 10_000 } = {}) {
  let shuttingDown = false;

  async function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[${name}] received ${signal}, shutting down gracefully...`);

    const forceExitTimer = setTimeout(() => {
      console.error(`[${name}] graceful shutdown exceeded ${timeoutMs}ms, forcing exit.`);
      process.exit(1);
    }, timeoutMs);
    forceExitTimer.unref();

    try {
      if (onShutdown) await onShutdown();
      await flushDataStoreWrites();
      await closeDatabasePool();
      clearTimeout(forceExitTimer);
      process.exit(0);
    } catch (error) {
      console.error(`[${name}] error during graceful shutdown`, error);
      clearTimeout(forceExitTimer);
      process.exit(1);
    }
  }

  process.on('SIGTERM', () => { shutdown('SIGTERM'); });
  process.on('SIGINT', () => { shutdown('SIGINT'); });
  process.on('message', (message) => {
    if (message?.type === 'shutdown') shutdown('supervisor');
  });

  return () => shuttingDown;
}
