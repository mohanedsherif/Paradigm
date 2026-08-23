import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ignoredDirectoryNames = new Set(['.git', 'node_modules', 'data', 'tests', 'frontend']);
const sourceExtensions = new Set(['.cjs', '.js', '.json', '.mjs', '.ts']);
const restartDebounceMs = 75;
const shutdownTimeoutMs = 10_000;

let child;
let stopping = false;
let restarting = false;
let queuedRestart = false;
let restartTimer;
const watchers = [];

function isIgnoredDirectory(directory) {
  return directory.split(path.sep).some((part) => ignoredDirectoryNames.has(part.toLowerCase()));
}

function collectDirectories(root) {
  const directories = [];
  const pending = [root];
  while (pending.length) {
    const directory = pending.pop();
    if (!directory || isIgnoredDirectory(directory)) continue;
    let entries;
    try {
      entries = fs.readdirSync(directory, { withFileTypes: true });
    } catch {
      continue;
    }
    directories.push(directory);
    for (const entry of entries) {
      if (entry.isDirectory() && !entry.isSymbolicLink()) {
        pending.push(path.join(directory, entry.name));
      }
    }
  }
  return directories;
}

function shouldWatch(filePath) {
  if (!filePath || isIgnoredDirectory(filePath)) return false;
  return sourceExtensions.has(path.extname(filePath).toLowerCase());
}

function scheduleRestart(changedPath) {
  if (stopping || !shouldWatch(changedPath)) return;
  clearTimeout(restartTimer);
  restartTimer = setTimeout(() => {
    restartTimer = undefined;
    restart(changedPath);
  }, restartDebounceMs);
}

function isRenamedIntoDirectory(changedPath) {
  // TOCTOU: changedPath can be deleted by another process between these two
  // calls (e.g. an editor's atomic save, a git checkout). Treat that as "not
  // a directory" instead of letting statSync's ENOENT crash the supervisor
  // and orphan the already-running backend child.
  try {
    return fs.existsSync(changedPath) && fs.statSync(changedPath).isDirectory();
  } catch {
    return false;
  }
}

function watchDirectory(directory) {
  try {
    const watcher = fs.watch(directory, (eventType, filename) => {
      try {
        const changedPath = path.resolve(directory, filename?.toString() || '');
        if (eventType === 'rename' && isRenamedIntoDirectory(changedPath)) {
          installWatchers();
        }
        scheduleRestart(changedPath);
      } catch {
        // Never let a watcher callback throw: an uncaught exception here
        // would kill the supervisor without stopping its backend child,
        // orphaning it on the port for every future dev startup.
      }
    });
    watcher.on('error', () => {});
    watchers.push(watcher);
  } catch {
    // A source directory can disappear during a branch switch. The next
    // supervisor start will rescan it.
  }
}

function installWatchers() {
  while (watchers.length) watchers.pop().close();
  const roots = [
    path.join(projectRoot, 'backend', 'src'),
    path.join(projectRoot, 'app', 'backend'),
    path.join(projectRoot, 'shared', 'backend'),
    path.join(projectRoot, 'departments')
  ];
  for (const directory of roots.flatMap((root) => collectDirectories(root))) {
    if (path.basename(directory).toLowerCase() !== 'frontend') watchDirectory(directory);
  }
  watchDirectory(projectRoot);
}

function waitForChildExit(processToStop, timeoutMs = shutdownTimeoutMs) {
  if (!processToStop || processToStop.exitCode !== null || processToStop.signalCode !== null) return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      resolve();
    };
    const timeout = setTimeout(() => {
      if (processToStop.exitCode === null && processToStop.signalCode === null) processToStop.kill();
      finish();
    }, timeoutMs);
    processToStop.once('exit', finish);
  });
}

async function stopChild() {
  const processToStop = child;
  child = undefined;
  if (!processToStop || processToStop.exitCode !== null || processToStop.signalCode !== null) return;
  if (processToStop.connected) {
    try {
      processToStop.send({ type: 'shutdown' });
    } catch {
      processToStop.kill();
    }
  } else {
    processToStop.kill();
  }
  await waitForChildExit(processToStop);
}

function startChild() {
  const nextChild = spawn(process.execPath, [path.join(projectRoot, 'app', 'backend', 'server.js')], {
    cwd: projectRoot,
    env: process.env,
    stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
    windowsHide: true
  });
  child = nextChild;
  console.log(`[dev] backend child started (pid ${nextChild.pid})`);
  nextChild.once('error', (error) => {
    // A spawn failure (e.g. ENOENT/EACCES) emits 'error' instead of 'exit'.
    // Without this handler it becomes an uncaught exception that kills the
    // supervisor while leaving no child behind to worry about here, but also
    // skips the normal shutdown path — handle it explicitly instead.
    console.error(`[dev] failed to start backend child: ${error.message}`);
    if (child === nextChild) child = undefined;
    if (!stopping && !restarting) shutdown(1);
  });
  nextChild.once('exit', (code, signal) => {
    if (child === nextChild) child = undefined;
    if (!stopping && !restarting && code !== 0) {
      console.error(`[dev] backend child exited with code ${code ?? 'null'}${signal ? ` (${signal})` : ''}.`);
      shutdown(code || 1);
    }
  });
  return nextChild;
}

async function restart(changedPath) {
  if (stopping) return;
  if (restarting) {
    queuedRestart = true;
    return;
  }
  restarting = true;
  console.log(`[dev] restarting after ${path.relative(projectRoot, changedPath)}`);
  await stopChild();
  if (!stopping) startChild();
  restarting = false;
  if (queuedRestart) {
    queuedRestart = false;
    scheduleRestart(path.join(projectRoot, 'backend', 'src'));
  }
}

async function shutdown(exitCode = 0) {
  if (stopping) return;
  stopping = true;
  clearTimeout(restartTimer);
  while (watchers.length) watchers.pop().close();
  await stopChild();
  process.exit(exitCode);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('message', (message) => {
  if (message?.type === 'shutdown') shutdown();
});

// Defense-in-depth: any bug in the supervisor itself (watcher callback,
// restart scheduling, etc.) must not silently orphan the backend child on
// the port. Route unexpected crashes through the same graceful shutdown so
// the child is asked to exit before this process does.
process.on('uncaughtException', (error) => {
  console.error('[dev] uncaught exception in supervisor:', error);
  shutdown(1);
});
process.on('unhandledRejection', (reason) => {
  console.error('[dev] unhandled rejection in supervisor:', reason);
  shutdown(1);
});
// Last-resort synchronous safety net: if the process is exiting for any
// reason (including a path that skipped shutdown()) and the child is still
// alive, force-kill it rather than leaving it bound to the port.
process.on('exit', () => {
  if (child && child.exitCode === null && child.signalCode === null) {
    try { child.kill(); } catch { /* already gone */ }
  }
});

export { isRenamedIntoDirectory };

// Guard so this module can be imported by a unit test (to exercise
// isRenamedIntoDirectory in isolation) without spawning a real watcher tree
// and backend child as a side effect of import.
if (process.env.PARADIGM_DEV_SUPERVISOR_AUTOSTART !== 'false') {
  installWatchers();
  startChild();
}
