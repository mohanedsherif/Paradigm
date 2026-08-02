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

const child = spawn(process.execPath, ['--test', ...testFiles], {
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
