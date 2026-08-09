#!/usr/bin/env node
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';

const testsDirectory = path.resolve('shared/backend/tests');
const testFiles = (await readdir(testsDirectory))
  .filter((filename) => filename.endsWith('.test.js'))
  .sort()
  .map((filename) => path.join(testsDirectory, filename));

if (!testFiles.length) {
  throw new Error(`No test files found in ${testsDirectory}.`);
}

// Several local-persistence contract tests intentionally exercise the same
// JSON fallback. Run files serially so one test cannot read the fixture while
// another test is rewriting it.
const child = spawn(process.execPath, ['--test', '--test-concurrency=1', ...testFiles], {
  stdio: 'inherit',
  env: process.env
});

child.once('error', (error) => {
  console.error(error);
  process.exitCode = 1;
});

child.once('exit', (code, signal) => {
  if (signal) {
    console.error(`Test runner stopped by ${signal}.`);
    process.exitCode = 1;
    return;
  }

  process.exitCode = code ?? 1;
});
