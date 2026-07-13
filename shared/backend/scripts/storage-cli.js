import { getMicrosoftStorageConfig } from '../config/env.js';
import { storageTaxonomy } from '../config/storageTaxonomy.js';
import { bootstrapStorageRoot } from '../services/storageProvisioning.service.js';
import { inspectStorage } from '../services/graphDrive.service.js';
import { storageConfigSummary } from '../services/microsoftGraph.service.js';
import { listRows } from '../services/localDatabase.service.js';
import { continueDeltaSync } from '../services/storageSync.service.js';

function printJson(payload) {
  console.log(JSON.stringify(payload, null, 2));
}

function hasFlag(name) {
  return process.argv.includes(name);
}

async function main() {
  const command = process.argv[2] || 'help';

  if (command === 'help') {
    console.log('Commands: inspect, validate, bootstrap, dry-run, test-connection, sync, sync:status, reconcile');
    return;
  }

  if (command === 'validate') {
    getMicrosoftStorageConfig();
    printJson({ ok: true, config: storageConfigSummary(), taxonomyCategories: Object.keys(storageTaxonomy.categories).length });
    return;
  }

  if (command === 'inspect' || command === 'test-connection') {
    printJson({ config: storageConfigSummary(), storage: await inspectStorage({ dryRun: true }) });
    return;
  }

  if (command === 'bootstrap' || command === 'dry-run') {
    const apply = hasFlag('--apply') && command === 'bootstrap';
    if (!apply && command === 'bootstrap' && !hasFlag('--dry-run')) {
      throw new Error('Refusing to bootstrap without --dry-run or --apply.');
    }
    printJson(await bootstrapStorageRoot({ dryRun: !apply }));
    return;
  }

  if (command === 'sync') {
    const config = getMicrosoftStorageConfig();
    if (!config.driveId) throw new Error('MICROSOFT_DRIVE_ID is required for storage sync.');
    printJson(await continueDeltaSync(config.driveId, 'root'));
    return;
  }

  if (command === 'sync:status') {
    printJson({ states: listRows('storage_sync_state').data });
    return;
  }

  if (command === 'reconcile') {
    printJson({ status: 'ready', message: 'Run npm run storage:sync to process Microsoft Graph delta changes by drive item ID.' });
    return;
  }

  throw new Error(`Unknown storage command: ${command}`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
