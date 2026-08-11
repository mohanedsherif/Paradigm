import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { validateRuntimeEnvironment } from '../config/env.js';

const validProduction = {
  NODE_ENV: 'production',
  PARADIGM_ENV: 'staging',
  DATABASE_URL: 'postgresql://paradigm:password@staging-db.example.test:5432/paradigm_staging',
  STORAGE_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef',
  FRONTEND_URL: 'https://staging.paradigm.example.test/',
  PUBLIC_API_URL: 'https://staging.paradigm.example.test/api/',
  PARADIGM_ENABLE_DEMO_SEED: 'false'
};

test('production deployment validation requires a non-empty PostgreSQL DATABASE_URL', () => {
  assert.throws(() => validateRuntimeEnvironment({ ...validProduction, DATABASE_URL: '' }), /DATABASE_URL is required/);
  assert.throws(() => validateRuntimeEnvironment({ ...validProduction, DATABASE_URL: 'sqlite://local.db' }), /valid PostgreSQL/);
  assert.doesNotThrow(() => validateRuntimeEnvironment(validProduction));
});

test('production deployment validation requires a strong storage encryption key', () => {
  assert.throws(() => validateRuntimeEnvironment({ ...validProduction, STORAGE_ENCRYPTION_KEY: '' }), /STORAGE_ENCRYPTION_KEY is missing or invalid/);
  assert.throws(() => validateRuntimeEnvironment({ ...validProduction, STORAGE_ENCRYPTION_KEY: 'too-short' }), /STORAGE_ENCRYPTION_KEY is missing or invalid/);
  assert.doesNotThrow(() => validateRuntimeEnvironment(validProduction));
});

test('production deployment validation requires explicit HTTPS frontend and API URLs', () => {
  assert.throws(() => validateRuntimeEnvironment({ ...validProduction, FRONTEND_URL: '' }), /FRONTEND_URL is required/);
  assert.throws(() => validateRuntimeEnvironment({ ...validProduction, FRONTEND_URL: 'not a url' }), /FRONTEND_URL must be a valid/);
  assert.throws(() => validateRuntimeEnvironment({ ...validProduction, PUBLIC_API_URL: '' }), /PUBLIC_API_URL is required/);
  assert.throws(() => validateRuntimeEnvironment({ ...validProduction, PUBLIC_API_URL: 'https://api.example.test/v1' }), /include the \/api path/);
  assert.deepEqual(validateRuntimeEnvironment(validProduction).frontendUrl, 'https://staging.paradigm.example.test');
  assert.deepEqual(validateRuntimeEnvironment(validProduction).publicApiUrl, 'https://staging.paradigm.example.test/api');
});

test('demo seeding and known production database hosts are blocked in real deployments', () => {
  assert.throws(() => validateRuntimeEnvironment({ ...validProduction, PARADIGM_ENABLE_DEMO_SEED: 'true' }), /PARADIGM_ENABLE_DEMO_SEED cannot be enabled/);
  assert.throws(() => validateRuntimeEnvironment({
    ...validProduction,
    PARADIGM_PRODUCTION_DATABASE_HOSTS: 'staging-db.example.test'
  }), /points at a host listed/);
});

test('web and worker entrypoints fail before work when production DATABASE_URL is missing', () => {
  const entrypoints = [
    'app/backend/server.js',
    'shared/backend/workers/automation.worker.js',
    'shared/backend/workers/mediaEmbeddingScheduler.worker.js'
  ];
  for (const entrypoint of entrypoints) {
    const childEnv = { ...process.env, NODE_ENV: 'production', PARADIGM_ENV: 'staging' };
    delete childEnv.DATABASE_URL;
    const result = spawnSync(process.execPath, [entrypoint], {
      cwd: process.cwd(),
      env: childEnv,
      encoding: 'utf8',
      timeout: 10_000
    });
    assert.notEqual(result.status, 0, `${entrypoint} unexpectedly started`);
    assert.match(`${result.stderr}\n${result.stdout}`, /FATAL: DATABASE_URL is required/);
  }
});
