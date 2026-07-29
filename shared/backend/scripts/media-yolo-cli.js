#!/usr/bin/env node
import { pathToFileURL } from 'url';
import { runYoloBackfill } from '../services/yoloProcessing.service.js';

function parseArgs(argv) {
  const options = { limit: 16, failedOnly: false, maxRetries: 3 };
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === '--limit') options.limit = Number(argv[++index]);
    else if (argv[index] === '--failed-only') options.failedOnly = true;
    else if (argv[index] === '--max-retries') options.maxRetries = Number(argv[++index]);
  }
  return options;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await runYoloBackfill(parseArgs(process.argv.slice(2)));
  console.log(JSON.stringify(result, null, 2));
  if (result.failed) process.exitCode = 1;
}
