import { insertRows, listRows, updateRows } from './dataStore.service.js';

const TABLE = 'user_onboarding_progress';
const STATUSES = new Set(['not_started', 'in_progress', 'completed', 'dismissed']);
const GUIDE_KEY_PATTERN = /^[a-z0-9][a-z0-9:_-]{0,119}$/;

function failure(code, message, status = 400) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

// Mirrors preferences.service.js: dataStore rows are keyed by the same local
// user id on both the Postgres (generic application_records) and JSON-mock
// adapters, so callers never need to branch on usingPostgres themselves here.
function localUserId(user) {
  return user?.legacyUserId || user?.id || user;
}

function assertGuideKey(guideKey) {
  if (!GUIDE_KEY_PATTERN.test(String(guideKey || ''))) {
    throw failure('INVALID_GUIDE_KEY', 'Invalid guide key.');
  }
}

function assertGuideVersion(guideVersion) {
  const version = Number(guideVersion);
  if (!Number.isInteger(version) || version < 1 || version > 9999) {
    throw failure('INVALID_GUIDE_VERSION', 'Invalid guide version.');
  }
  return version;
}

function assertStep(currentStep) {
  if (currentStep === undefined || currentStep === null) return 0;
  const step = Number(currentStep);
  if (!Number.isInteger(step) || step < 0 || step > 500) {
    throw failure('INVALID_GUIDE_STEP', 'Invalid guide step.');
  }
  return step;
}

function toPublicRow(row) {
  if (!row) return null;
  return {
    guideKey: row.guideKey,
    guideVersion: row.guideVersion,
    status: row.status,
    currentStep: row.currentStep,
    startedAt: row.startedAt || null,
    completedAt: row.completedAt || null,
    dismissedAt: row.dismissedAt || null,
    updatedAt: row.updatedAt || row.updated_at || null
  };
}

function findRow(userId, guideKey) {
  return listRows(TABLE, {
    filters: [{ column: 'userId', value: userId }, { column: 'guideKey', value: guideKey }],
    single: true
  }).data;
}

export function listOnboardingProgress(user) {
  const userId = localUserId(user);
  const rows = listRows(TABLE, { filters: [{ column: 'userId', value: userId }] }).data || [];
  return rows.map(toPublicRow);
}

function upsert(user, guideKey, guideVersion, patch) {
  const userId = localUserId(user);
  assertGuideKey(guideKey);
  const version = assertGuideVersion(guideVersion);
  const now = new Date().toISOString();
  const existing = findRow(userId, guideKey);

  // A version bump restarts progress for that guide rather than merging with
  // stale state from a retired version of the same tour.
  if (existing && existing.guideVersion !== version) {
    const replaced = updateRows(TABLE, [{ column: 'id', value: existing.id }], {
      guideVersion: version,
      status: 'not_started',
      currentStep: 0,
      startedAt: null,
      completedAt: null,
      dismissedAt: null,
      updatedAt: now,
      ...patch
    }).data[0];
    return toPublicRow(replaced);
  }

  if (existing) {
    const updated = updateRows(TABLE, [{ column: 'id', value: existing.id }], { updatedAt: now, ...patch }).data[0];
    return toPublicRow(updated);
  }

  const created = insertRows(TABLE, {
    userId,
    guideKey,
    guideVersion: version,
    status: 'not_started',
    currentStep: 0,
    startedAt: null,
    completedAt: null,
    dismissedAt: null,
    createdAt: now,
    updatedAt: now,
    ...patch
  }).data[0];
  return toPublicRow(created);
}

export function startOnboardingGuide(user, guideKey, { guideVersion = 1 } = {}) {
  return upsert(user, guideKey, guideVersion, { status: 'in_progress', startedAt: new Date().toISOString() });
}

export function updateOnboardingProgress(user, guideKey, { guideVersion = 1, currentStep } = {}) {
  return upsert(user, guideKey, guideVersion, { status: 'in_progress', currentStep: assertStep(currentStep) });
}

export function completeOnboardingGuide(user, guideKey, { guideVersion = 1 } = {}) {
  return upsert(user, guideKey, guideVersion, { status: 'completed', completedAt: new Date().toISOString() });
}

export function dismissOnboardingGuide(user, guideKey, { guideVersion = 1 } = {}) {
  return upsert(user, guideKey, guideVersion, { status: 'dismissed', dismissedAt: new Date().toISOString() });
}

export { STATUSES as ONBOARDING_STATUSES };
