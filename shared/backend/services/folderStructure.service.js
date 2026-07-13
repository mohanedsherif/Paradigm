import { sanitizeOneDriveName } from '../utils/storageNaming.js';

export function sanitizeFolderSegment(value, fallback = 'Folder') {
  return sanitizeOneDriveName(String(value || fallback), { fallbackPrefix: fallback })
    .replace(/_+/g, '-')
    .replace(/\s+/g, '')
    .replace(/-+/g, '-')
    .replace(/[. -]+$/g, '')
    .slice(0, 120);
}

export function generateEventFolderName({ eventName, submissionDate, location }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(submissionDate || ''))) {
    const error = new Error('Submission date must use YYYY-MM-DD.');
    error.status = 400;
    throw error;
  }
  return `${sanitizeFolderSegment(eventName, 'Event')}_${submissionDate}_${sanitizeFolderSegment(location, 'Location')}`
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

export function buildSubmissionFolderPath({ eventName, submissionDate, location, versionNumber, category, rootFolderName = 'Paradigm-Studio', final = false }) {
  const eventRoot = sanitizeFolderSegment(eventName, 'Event');
  const eventFolder = generateEventFolderName({ eventName, submissionDate, location });
  const versionFolder = generateVersionFolderName(versionNumber, { final });
  const categoryFolder = generateCategoryFolderName(category);
  return [rootFolderName, 'Events', eventRoot, submissionDate.slice(0, 4), eventFolder, versionFolder, categoryFolder].join('/');
}

export function previewSubmissionDestinations({ eventName, submissionDate, location, versionNumber, categories, rootFolderName = 'Paradigm-Studio' }) {
  return (categories || []).map((category) => ({
    categoryId: category.id,
    category: category.name,
    path: buildSubmissionFolderPath({ eventName, submissionDate, location, versionNumber, category, rootFolderName })
  }));
}

export async function ensureSubmissionFolderStructure(storageService, { driveId, rootItemId, eventName, submissionDate, location, versionNumber, categories, rootFolderName = 'Paradigm-Studio', dryRun = false }) {
  const eventRoot = sanitizeFolderSegment(eventName, 'Event');
  const eventFolder = generateEventFolderName({ eventName, submissionDate, location });
  const baseSegments = [rootFolderName, 'Events', eventRoot, submissionDate.slice(0, 4), eventFolder, generateVersionFolderName(versionNumber)];
  const baseFolders = await storageService.ensureFolderPath(driveId, rootItemId, baseSegments, { dryRun });
  const versionFolder = baseFolders.at(-1);
  const categoryFolders = {};

  // Only categories used by this submission are materialized.
  for (const category of categories || []) {
    categoryFolders[String(category.id)] = await storageService.ensureFolder(driveId, versionFolder.id, generateCategoryFolderName(category), { dryRun });
  }

  return { baseFolders, versionFolder, categoryFolders };
}
