import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

const ENV_KEYS = ['YOLO_PYTHON_EXECUTABLE', 'YOLO_SCRIPT_PATH', 'YOLO_WEIGHTS_PATH'];

function withEnv(overrides, fn) {
  const previous = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
  for (const key of ENV_KEYS) {
    if (overrides[key] === undefined) delete process.env[key];
    else process.env[key] = overrides[key];
  }
  try {
    return fn();
  } finally {
    for (const key of ENV_KEYS) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
}

const { resolveYoloConfig } = await import('../services/yoloProcessing.service.js');

test('YOLO paths from .env are resolved relative to the repository root, not process.cwd()', () => {
  withEnv({
    YOLO_PYTHON_EXECUTABLE: 'AI_models/yolo/.venv/Scripts/python.exe',
    YOLO_SCRIPT_PATH: 'AI_models/yolo/model.py',
    YOLO_WEIGHTS_PATH: 'AI_models/yolo/models/yoloe-26s-seg.pt',
  }, () => {
    const settings = resolveYoloConfig();
    assert.equal(settings.python, path.resolve(repoRoot, 'AI_models/yolo/.venv/Scripts/python.exe'));
    assert.equal(settings.script, path.resolve(repoRoot, 'AI_models/yolo/model.py'));
    assert.equal(settings.weights, path.resolve(repoRoot, 'AI_models/yolo/models/yoloe-26s-seg.pt'));
  });
});

test('YOLO falls back to the bare "python" executable when no executable is configured', () => {
  withEnv({}, () => {
    const settings = resolveYoloConfig();
    assert.equal(settings.python, 'python');
    assert.equal(settings.script, path.resolve(repoRoot, 'AI_models/yolo/model.py'));
    assert.equal(settings.weights, path.resolve(repoRoot, 'AI_models/yolo/models/yoloe-26s-seg.pt'));
  });
});

test('absolute YOLO paths from .env are used as-is', () => {
  const absolutePython = process.platform === 'win32' ? 'C:\\tools\\python.exe' : '/usr/bin/python3';
  withEnv({ YOLO_PYTHON_EXECUTABLE: absolutePython }, () => {
    const settings = resolveYoloConfig();
    assert.equal(settings.python, absolutePython);
  });
});
