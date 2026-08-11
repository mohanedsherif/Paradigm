import { checkDatabase } from '../db/client.js';
import { env, getMicrosoftStorageConfig, logStartupConfiguration } from './env.js';

/**
 * Performs checks that require I/O after the shared environment module has
 * validated configuration. Call this before a listener is opened or a worker
 * claims its first job.
 */
export async function verifyServiceStartup({ service, requireMicrosoftStorage = false } = {}) {
  logStartupConfiguration(service);

  if (env.realDeployment) {
    if (!env.databaseUrl) {
      throw new Error('FATAL: DATABASE_URL is required. Application startup aborted.');
    }
    const database = await checkDatabase();
    if (!database.connected) {
      throw new Error(`FATAL: PostgreSQL connection verification failed${database.reason ? ` (${database.reason})` : ''}. Application startup aborted.`);
    }
  }

  if (env.realDeployment && requireMicrosoftStorage) {
    getMicrosoftStorageConfig({ requireWriteTarget: true });
  }
}
