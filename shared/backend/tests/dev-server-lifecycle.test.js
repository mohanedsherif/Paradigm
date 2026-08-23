import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';

const repositoryRoot = process.cwd();
const backendRoot = path.join(repositoryRoot, 'backend');
const forbiddenNormalOutput = /reusing the existing server|Failed running 'src\/dev\.js'|Port 3001 is already in use/i;

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

async function waitForHealth(port, attempts = 80) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(500) });
      if (response.ok) return response.json();
    } catch {
      // The child is still starting or is between supervisor-managed restarts.
    }
    // eslint-disable-next-line no-await-in-loop
    await delay(100);
  }
  throw new Error(`backend did not become healthy on port ${port}`);
}

async function waitForOutput(state, pattern, attempts = 80) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (pattern.test(state.output)) return;
    // eslint-disable-next-line no-await-in-loop
    await delay(100);
  }
  throw new Error(`timed out waiting for ${pattern}:\n${state.output}`);
}

function listenOwnerPids(port) {
  if (process.platform !== 'win32') return null;
  const output = execFileSync('netstat.exe', ['-ano'], { encoding: 'utf8' });
  return [...new Set([...output.matchAll(new RegExp(`TCP\\s+\\S+:${port}\\s+\\S+\\s+LISTENING\\s+(\\d+)`, 'g'))].map((match) => match[1]))];
}

function terminateProcessTree(processToStop) {
  if (processToStop.exitCode !== null || processToStop.signalCode !== null) return;
  if (process.platform === 'win32') {
    try {
      execFileSync('taskkill.exe', ['/PID', String(processToStop.pid), '/T', '/F'], { stdio: 'ignore' });
    } catch {
      // npm/cmd can exit just before taskkill observes its PID; the tree is
      // already gone in that case.
    }
  } else {
    try {
      // The test starts npm as a dedicated process-group leader on POSIX so
      // cleanup mirrors Ctrl+C in a terminal and reaches npm, the dev
      // supervisor, and its backend child. Signalling only npm leaves the
      // backend child listening on the scratch port.
      process.kill(-processToStop.pid, 'SIGINT');
    } catch {
      processToStop.kill('SIGINT');
    }
  }
}

function runNpmDev(port, databaseFile) {
  const npmCommand = process.platform === 'win32' ? (process.env.ComSpec || 'cmd.exe') : 'npm';
  const npmArguments = process.platform === 'win32'
    ? ['/d', '/s', '/c', 'npm.cmd run dev']
    : ['run', 'dev'];
  const child = spawn(npmCommand, npmArguments, {
    cwd: backendRoot,
    detached: process.platform !== 'win32',
    env: {
      ...process.env,
      NODE_ENV: 'test',
      // A whitespace value prevents the repository .env loader from filling
      // in the real remote database URL while still selecting local JSON.
      DATABASE_URL: ' ',
      PARADIGM_DATABASE_FILE: databaseFile,
      PORT: String(port)
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  const state = { stdout: '', stderr: '', output: '' };
  child.stdout.on('data', (chunk) => { state.stdout += chunk; state.output = state.stdout + state.stderr; });
  child.stderr.on('data', (chunk) => { state.stderr += chunk; state.output = state.stdout + state.stderr; });
  state.exited = new Promise((resolve) => child.once('exit', (code, signal) => resolve({ code, signal })));
  return { child, state };
}

test('npm run dev owns one child, restarts cleanly, ignores runtime state, and releases its port', async () => {
  const port = await freePort();
  const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'paradigm-dev-'));
  const databaseFile = path.join(temporaryDirectory, 'database.json');
  const fixture = path.join(backendRoot, 'src', `.dev-watch-fixture-${process.pid}.js`);
  fs.writeFileSync(fixture, 'export const devWatchFixture = 1;\n');
  const { child, state } = runNpmDev(port, databaseFile);

  try {
    await waitForHealth(port);
    await waitForOutput(state, /backend child started \(pid \d+\)/);
    const initialOwners = listenOwnerPids(port);
    if (initialOwners) assert.equal(initialOwners.length, 1, 'expected exactly one process to own the scratch port');
    const initialStartCount = (state.output.match(/backend child started/g) || []).length;
    const initialPid = state.output.match(/backend child started \(pid (\d+)\)/)?.[1];

    fs.writeFileSync(fixture, `export const devWatchFixture = ${Date.now()};\n`);
    await waitForOutput(state, /backend child started \(pid \d+\)[\s\S]*backend child started \(pid \d+\)/);
    await waitForHealth(port);
    const afterEditStartCount = (state.output.match(/backend child started/g) || []).length;
    assert.ok(afterEditStartCount > initialStartCount, 'expected the source edit to restart the backend');
    const pids = [...state.output.matchAll(/backend child started \(pid (\d+)\)/g)].map((match) => match[1]);
    assert.notEqual(pids.at(-1), initialPid, 'expected a new backend child after the edit');
    const restartOwners = listenOwnerPids(port);
    if (restartOwners) assert.equal(restartOwners.length, 1, 'expected exactly one process after restart');

    for (let edit = 0; edit < 5; edit += 1) {
      fs.writeFileSync(fixture, `export const devWatchFixture = ${edit};\n`);
    }
    await waitForHealth(port, 120);
    await delay(500);
    const rapidEditOwners = listenOwnerPids(port);
    if (rapidEditOwners) assert.equal(rapidEditOwners.length, 1, 'rapid edits must not create multiple port owners');

    const startsBeforeRuntimeWrite = (state.output.match(/backend child started/g) || []).length;
    fs.writeFileSync(databaseFile, '{"runtimeState":"changed"}\n');
    await delay(1_000);
    assert.equal((state.output.match(/backend child started/g) || []).length, startsBeforeRuntimeWrite, 'runtime-state writes must not restart the backend');
    assert.doesNotMatch(state.output, forbiddenNormalOutput);
  } finally {
    terminateProcessTree(child);
    await delay(500);
    child.stdout?.destroy();
    child.stderr?.destroy();
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
    fs.rmSync(fixture, { force: true });
  }

  const probe = net.createServer();
  await new Promise((resolve, reject) => {
    probe.once('error', reject);
    probe.listen(port, '127.0.0.1', resolve);
  });
  await new Promise((resolve) => probe.close(resolve));
});

test('isRenamedIntoDirectory does not throw when the path is deleted before stat (TOCTOU)', async () => {
  // Scoped to this process's env only for the duration of the dynamic
  // import; must not leak into child processes spawned by other tests in
  // this file (e.g. runNpmDev inherits process.env).
  const previousAutostart = process.env.PARADIGM_DEV_SUPERVISOR_AUTOSTART;
  process.env.PARADIGM_DEV_SUPERVISOR_AUTOSTART = 'false';
  let isRenamedIntoDirectory;
  try {
    ({ isRenamedIntoDirectory } = await import(
      `${pathToFileURL(path.join(backendRoot, 'src', 'dev.js')).href}?bust=${Date.now()}`
    ));
  } finally {
    if (previousAutostart === undefined) delete process.env.PARADIGM_DEV_SUPERVISOR_AUTOSTART;
    else process.env.PARADIGM_DEV_SUPERVISOR_AUTOSTART = previousAutostart;
  }

  const missingPath = path.join(os.tmpdir(), `paradigm-dev-toctou-${process.pid}-${Date.now()}`);
  assert.doesNotThrow(() => isRenamedIntoDirectory(missingPath));
  assert.equal(isRenamedIntoDirectory(missingPath), false);

  const realDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'paradigm-dev-real-'));
  try {
    assert.equal(isRenamedIntoDirectory(realDirectory), true);
  } finally {
    fs.rmSync(realDirectory, { recursive: true, force: true });
  }
});

test('npm run dev fails clearly with Windows diagnostics for a foreign port owner', async () => {
  const port = await freePort();
  const foreign = net.createServer((socket) => socket.destroy());
  await new Promise((resolve, reject) => {
    foreign.once('error', reject);
    foreign.listen(port, '0.0.0.0', resolve);
  });
  const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'paradigm-dev-'));
  const { child, state } = runNpmDev(port, path.join(temporaryDirectory, 'database.json'));

  try {
    const result = await Promise.race([state.exited, delay(10_000).then(() => ({ code: 'TIMEOUT' }))]);
    assert.equal(result.code, 1, `expected startup failure, got ${result.code}:\n${state.output}`);
    assert.match(state.output, /Cannot start the Paradigm backend: port \d+ is occupied/);
    assert.match(state.output, /netstat -ano \| findstr/);
    assert.match(state.output, /taskkill \/PID/);
    assert.doesNotMatch(state.output, /reusing the existing server|lsof -nP|Failed running 'src\/dev\.js'/i);
  } finally {
    terminateProcessTree(child);
    await delay(100);
    child.stdout?.destroy();
    child.stderr?.destroy();
    await new Promise((resolve) => foreign.close(resolve));
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
  }
});
