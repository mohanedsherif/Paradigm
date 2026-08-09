import { getPhotographerCategories } from './storageTaxonomy.js';

const CATEGORY_CODES = Object.freeze({
  people: 'PEOPLE',
  podiums: 'PODIUM',
  stage_setups: 'STAGE_SETUPS',
  backdrops: 'BACKDROP',
  signage: 'SIGNAGE',
  logos: 'LOGOS',
  gates: 'GATES',
  registration_counters: 'REGISTRATION_COUNTER',
  ballroom_layouts: 'BALLROOM_LAYOUTS',
  chairs_and_side_tables: 'CHAIRS_SIDE_TABLES',
  lighting_systems: 'LIGHTING_SYSTEM',
  exhibition_booths: 'EXHIBITION_BOOTHS',
  mockups: 'MOCKUPS',
  giveaways: 'GIVEAWAYS',
  other: 'OTHER',
});

// config/storage-taxonomy.yaml is the single category source for both storage
// folders and application category records.
export const EVENT_CATEGORIES = Object.freeze(getPhotographerCategories()
  .filter((category) => !['setup', 'general'].includes(category.key))
  .map((category) => Object.freeze({
    id: `category-${category.key}`,
    code: CATEGORY_CODES[category.key] || category.key.toUpperCase(),
    nameKey: `category.${CATEGORY_CODES[category.key] || category.key.toUpperCase()}`,
    displayName: category.displayName,
    displayNameAr: category.displayName,
    folderName: category.folderName,
    mediaGroup: category.key === 'people' || category.key === 'other' ? 'general' : 'setup',
    sortOrder: category.order,
    isActive: true,
  })));

export const CATEGORY_REQUIREMENT_STATUSES = Object.freeze(['REQUIRED', 'OPTIONAL', 'NOT_NEEDED']);

export const CATEGORY_WORKFLOW_FOLDERS = Object.freeze([
  { key: 'raw', name: '01_Raw', folderType: 'CATEGORY_RAW' },
  { key: 'working', name: '02_Working', folderType: 'CATEGORY_WORKING' },
  { key: 'submitted', name: '03_Submitted', folderType: 'CATEGORY_SUBMITTED' },
  { key: 'approved', name: '04_Approved', folderType: 'CATEGORY_APPROVED' },
]);

export const EVENT_OPERATIONAL_FOLDERS = Object.freeze([
  { key: 'eventBrief', name: '00_Event-Brief', folderType: 'EVENT_BRIEF' },
  { key: 'submissions', name: '90_Submissions', folderType: 'SUBMISSIONS' },
  { key: 'approvedRoot', name: '91_Approved', folderType: 'APPROVED_ROOT' },
  { key: 'finalDelivery', name: '92_Final-Delivery', folderType: 'FINAL_DELIVERY' },
  { key: 'archive', name: '99_Archive', folderType: 'ARCHIVE' },
]);

export const FINAL_DELIVERY_FOLDERS = Object.freeze(['High-Resolution', 'Web', 'Social-Media', 'Contact-Sheets']);
export const EVENT_STORAGE_STATUSES = Object.freeze(['NOT_STARTED', 'CREATING', 'READY', 'PARTIALLY_CREATED', 'FAILED', 'VERIFYING', 'REPAIR_REQUIRED']);
export const FOLDER_SYNC_STATUSES = Object.freeze(['PENDING', 'SYNCED', 'FAILED', 'MISSING', 'MOVED', 'RENAMED', 'CONFLICT', 'DELETED']);

export function getEventCategoryByCode(code) {
  return EVENT_CATEGORIES.find((category) => category.code === String(code || '').toUpperCase()) || null;
}
