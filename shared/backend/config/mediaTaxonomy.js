import { getPhotographerCategories, resolveCategoryFromFolderName } from './storageTaxonomy.js';

// The YAML storage taxonomy is the source of truth. This adapter exposes the
// stable, API-friendly slugs used by media records without maintaining a
// second list of categories in application code.
function mediaGroupForCategory(category) {
  return category?.mediaGroup || 'general';
}

export const MEDIA_PROCESSING_STATUSES = Object.freeze([
  'uploaded',
  'queued',
  'categorizing',
  'generating_embedding',
  'organizing',
  'searchable',
  'needs_review',
  'failed',
]);

export const MEDIA_PHASES = Object.freeze(['pre_event', 'post_event']);
export const MEDIA_GROUPS = Object.freeze(['setup', 'general']);
const DEFAULT_CLASSIFICATION_THRESHOLDS = Object.freeze({ podium: 0.94 });

export function getMediaTaxonomy() {
  return getPhotographerCategories()
    .filter((category) => !['setup', 'general'].includes(category.key))
    .map((category) => ({
      key: category.canonicalKey,
      sourceKey: category.key,
      displayName: category.displayName,
      folderName: category.folderName,
      mediaGroup: mediaGroupForCategory(category),
      synonyms: category.synonyms || [],
    }));
}

export function normalizeMediaCategory(value) {
  const normalized = String(value || '').trim().toLowerCase().replace(/[-\s]+/g, '_');
  if (!normalized) return 'other';
  const categories = getMediaTaxonomy();
  const match = categories.find((category) => (
    category.key === normalized
    || category.sourceKey === normalized
    || category.displayName.toLowerCase() === normalized.replaceAll('_', ' ')
    || category.synonyms.some((synonym) => String(synonym).toLowerCase().replace(/[-\s]+/g, '_') === normalized)
  ));
  return match?.key || 'other';
}

export function getMediaGroupForCategory(category) {
  return getMediaTaxonomy().find((item) => item.key === normalizeMediaCategory(category))?.mediaGroup || 'general';
}

export function getCategoriesForMediaGroup(mediaGroup) {
  const group = MEDIA_GROUPS.includes(String(mediaGroup || '').toLowerCase())
    ? String(mediaGroup).toLowerCase()
    : 'general';
  return getMediaTaxonomy().filter((category) => category.mediaGroup === group);
}

export function resolveMediaCategoryFromFolder(folderName) {
  const category = resolveCategoryFromFolderName(folderName);
  return category ? normalizeMediaCategory(category.key) : null;
}

export function normalizeClassification({ category, confidence, mediaGroup } = {}) {
  const normalizedCategory = normalizeMediaCategory(category);
  const numericConfidence = Number(confidence);
  return {
    category: normalizedCategory,
    mediaGroup: MEDIA_GROUPS.includes(String(mediaGroup || '').toLowerCase())
      ? String(mediaGroup).toLowerCase()
      : getMediaGroupForCategory(normalizedCategory),
    confidence: Number.isFinite(numericConfidence) ? Math.max(0, Math.min(1, numericConfidence)) : 0,
  };
}

export function getClassificationThreshold(category) {
  const normalized = normalizeMediaCategory(category);
  const defaultThreshold = Number(process.env.MEDIA_CLASSIFICATION_MIN_CONFIDENCE) || DEFAULT_CLASSIFICATION_THRESHOLDS[normalized] || 0.75;
  try {
    const configured = JSON.parse(process.env.MEDIA_CLASSIFICATION_THRESHOLDS || '{}');
    const threshold = Number(configured?.[normalized]);
    if (Number.isFinite(threshold)) return Math.max(0, Math.min(1, threshold));
  } catch (_error) {
    // Invalid optional configuration falls back to the safe global threshold.
  }
  return defaultThreshold;
}
