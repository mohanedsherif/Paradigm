import { sanitizeOneDriveName } from '../utils/storageNaming.js';

export function sanitizeFolderSegment(value, fallback = 'Folder') {
  return sanitizeOneDriveName(String(value || fallback), { fallbackPrefix: fallback })
    .replace(/_+/g, '-')
    .replace(/\s+/g, '')
    .replace(/-+/g, '-')
    .replace(/[. -]+$/g, '')
    .slice(0, 120);
}

export function generateEventFolderName({ eventName, eventDate, location }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(eventDate || ''))) {
    const error = new Error('Event date must use YYYY-MM-DD.');
    error.status = 400;
    throw error;
  }
  return `${sanitizeFolderSegment(eventName, 'Event')}_${eventDate}_${sanitizeFolderSegment(location, 'Location')}`
    .replace(/_+/g, '_')
    .slice(0, 220)
    .replace(/[. ]+$/g, '');
}

export function generateVersionFolderName(versionNumber, { final = false } = {}) {
  if (final) return 'Final';
  const numericVersion = Number(versionNumber);
  if (!Number.isInteger(numericVersion) || numericVersion < 1) {
    const error = new Error('Version number must be a positive integer.');
    error.status = 400;
    throw error;
  }
  return `V${String(numericVersion).padStart(2, '0')}`;
}

export function generateCategoryFolderName(category) {
  return sanitizeFolderSegment(category?.folderName || category?.oneDriveFolderName || category?.name || 'Other', 'Other');
}

// This is the event workspace created by Studio Admin at intake.  It is kept
// separate from versioned delivery folders so every event starts with the same
// easy-to-browse set of areas before the first submission is uploaded.
export function buildEventWorkspaceFolderPath({ eventName, eventDate, rootFolderName = 'Paradigm-Studio' }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(eventDate || ''))) {
    const error = new Error('Event date must use YYYY-MM-DD.');
    error.status = 400;
    throw error;
  }
  return [rootFolderName, 'Events', `${sanitizeFolderSegment(eventName, 'Event')}_${eventDate}`];
}

export async function ensureEventWorkspaceFolderStructure(storageService, {
  driveId,
  rootItemId,
  eventName,
  eventDate,
  categories,
  rootFolderName = 'Paradigm-Studio',
  dryRun = false
}) {
  const baseSegments = buildEventWorkspaceFolderPath({ eventName, eventDate, rootFolderName });
  const baseFolders = await storageService.ensureFolderPath(driveId, rootItemId, baseSegments, { dryRun });
  const eventFolder = baseFolders.at(-1);
  const categoryFolders = {};

  for (const category of categories || []) {
    categoryFolders[String(category.id)] = await storageService.ensureFolder(
      driveId,
      eventFolder.id,
      generateCategoryFolderName(category),
      { dryRun }
    );
  }

  return { path: baseSegments.join('/'), baseFolders, eventFolder, categoryFolders };
}

export function buildSubmissionFolderPath({ eventName, eventDate, location, versionNumber, category, rootFolderName = 'Paradigm-Studio', final = false }) {
  const eventRoot = sanitizeFolderSegment(eventName, 'Event');
  const eventFolder = generateEventFolderName({ eventName, eventDate, location });
  const versionFolder = generateVersionFolderName(versionNumber, { final });
  const categoryFolder = generateCategoryFolderName(category);
  return [rootFolderName, 'Events', eventRoot, eventDate.slice(0, 4), eventFolder, versionFolder, categoryFolder].join('/');
}

export function previewSubmissionDestinations({ eventName, eventDate, location, versionNumber, categories, rootFolderName = 'Paradigm-Studio' }) {
  return (categories || []).map((category) => ({
    categoryId: category.id,
    category: category.name,
    path: buildSubmissionFolderPath({ eventName, eventDate, location, versionNumber, category, rootFolderName })
  }));
}

// Approved deliverables land in a version-agnostic "Final" folder, separate from
// the per-version staging folders createWorkSubmission writes to. This is what
// lets an Account Manager approval publish (copy) a specific version's files
// into one stable, client-facing location without disturbing submission history.
export async function ensureFinalDeliveryFolder(storageService, { driveId, rootItemId, eventName, eventDate, location, category, rootFolderName = 'Paradigm-Studio', dryRun = false }) {
  const eventRoot = sanitizeFolderSegment(eventName, 'Event');
  const eventFolder = generateEventFolderName({ eventName, eventDate, location });
  const baseSegments = [rootFolderName, 'Events', eventRoot, eventDate.slice(0, 4), eventFolder, generateVersionFolderName(null, { final: true })];
  const baseFolders = await storageService.ensureFolderPath(driveId, rootItemId, baseSegments, { dryRun });
  const finalFolder = baseFolders.at(-1);
  const categoryFolder = await storageService.ensureFolder(driveId, finalFolder.id, generateCategoryFolderName(category), { dryRun });
  return { baseFolders, finalFolder, categoryFolder };
}

export async function ensureSubmissionFolderStructure(storageService, { driveId, rootItemId, eventName, eventDate, location, versionNumber, categories, rootFolderName = 'Paradigm-Studio', dryRun = false }) {
  const eventRoot = sanitizeFolderSegment(eventName, 'Event');
  const eventFolder = generateEventFolderName({ eventName, eventDate, location });
  const baseSegments = [rootFolderName, 'Events', eventRoot, eventDate.slice(0, 4), eventFolder, generateVersionFolderName(versionNumber)];
  const baseFolders = await storageService.ensureFolderPath(driveId, rootItemId, baseSegments, { dryRun });
  const versionFolder = baseFolders.at(-1);
  const categoryFolders = {};

  // Only categories used by this submission are materialized.
  for (const category of categories || []) {
    categoryFolders[String(category.id)] = await storageService.ensureFolder(driveId, versionFolder.id, generateCategoryFolderName(category), { dryRun });
  }

  return { baseFolders, versionFolder, categoryFolders };
}
