export const EVENT_CATEGORIES = Object.freeze([
  { id: 'category-people', code: 'PEOPLE', nameKey: 'category.PEOPLE', displayName: 'People', displayNameAr: 'الأشخاص', folderName: '01_People', sortOrder: 1 },
  { id: 'category-podium', code: 'PODIUM', nameKey: 'category.PODIUM', displayName: 'Podium', displayNameAr: 'المنصة', folderName: '02_Podium', sortOrder: 2 },
  { id: 'category-stage-setups', code: 'STAGE_SETUPS', nameKey: 'category.STAGE_SETUPS', displayName: 'Stage Setups', displayNameAr: 'تجهيزات المسرح', folderName: '03_Stage-Setups', sortOrder: 3 },
  { id: 'category-backdrop', code: 'BACKDROP', nameKey: 'category.BACKDROP', displayName: 'Backdrop', displayNameAr: 'الخلفيات الإعلانية', folderName: '04_Backdrop', sortOrder: 4 },
  { id: 'category-signage', code: 'SIGNAGE', nameKey: 'category.SIGNAGE', displayName: 'Signage', displayNameAr: 'اللافتات', folderName: '05_Signage', sortOrder: 5 },
  { id: 'category-logos', code: 'LOGOS', nameKey: 'category.LOGOS', displayName: 'Logos', displayNameAr: 'الشعارات', folderName: '06_Logos', sortOrder: 6 },
  { id: 'category-gates', code: 'GATES', nameKey: 'category.GATES', displayName: 'Gates', displayNameAr: 'البوابات', folderName: '07_Gates', sortOrder: 7 },
  { id: 'category-registration-counter', code: 'REGISTRATION_COUNTER', nameKey: 'category.REGISTRATION_COUNTER', displayName: 'Registration Counter', displayNameAr: 'منطقة التسجيل', folderName: '08_Registration-Counter', sortOrder: 8 },
  { id: 'category-ballroom-layouts', code: 'BALLROOM_LAYOUTS', nameKey: 'category.BALLROOM_LAYOUTS', displayName: 'Ballroom Layouts', displayNameAr: 'تجهيزات قاعة الحفل', folderName: '09_Ballroom-Layouts', sortOrder: 9 },
  { id: 'category-chairs-side-tables', code: 'CHAIRS_SIDE_TABLES', nameKey: 'category.CHAIRS_SIDE_TABLES', displayName: 'Chairs & Side Tables', displayNameAr: 'الكراسي والطاولات الجانبية', folderName: '10_Chairs-Side-Tables', sortOrder: 10 },
  { id: 'category-footer-stage-mask', code: 'FOOTER_STAGE_MASK', nameKey: 'category.FOOTER_STAGE_MASK', displayName: 'Footer & Stage Mask', displayNameAr: 'واجهة وقاعدة المسرح', folderName: '11_Footer-Stage-Mask', sortOrder: 11 },
  { id: 'category-lighting-system', code: 'LIGHTING_SYSTEM', nameKey: 'category.LIGHTING_SYSTEM', displayName: 'Lighting System', displayNameAr: 'نظام الإضاءة', folderName: '12_Lighting-System', sortOrder: 12 },
  { id: 'category-exhibition-booths', code: 'EXHIBITION_BOOTHS', nameKey: 'category.EXHIBITION_BOOTHS', displayName: 'Exhibition Booths', displayNameAr: 'أجنحة المعرض', folderName: '13_Exhibition-Booths', sortOrder: 13 },
  { id: 'category-mockups', code: 'MOCKUPS', nameKey: 'category.MOCKUPS', displayName: 'Mockups', displayNameAr: 'النماذج التجريبية', folderName: '14_Mockups', sortOrder: 14 },
  { id: 'category-giveaways', code: 'GIVEAWAYS', nameKey: 'category.GIVEAWAYS', displayName: 'Giveaways', displayNameAr: 'الهدايا الترويجية', folderName: '15_Giveaways', sortOrder: 15 },
  { id: 'category-other', code: 'OTHER', nameKey: 'category.OTHER', displayName: 'Other', displayNameAr: 'أخرى', folderName: '16_Other', sortOrder: 16 }
].map((category) => Object.freeze({ ...category, isActive: true })));

export const CATEGORY_REQUIREMENT_STATUSES = Object.freeze(['REQUIRED', 'OPTIONAL', 'NOT_NEEDED']);

export const CATEGORY_WORKFLOW_FOLDERS = Object.freeze([
  { key: 'raw', name: '01_Raw', folderType: 'CATEGORY_RAW' },
  { key: 'working', name: '02_Working', folderType: 'CATEGORY_WORKING' },
  { key: 'submitted', name: '03_Submitted', folderType: 'CATEGORY_SUBMITTED' },
  { key: 'approved', name: '04_Approved', folderType: 'CATEGORY_APPROVED' }
]);

export const EVENT_OPERATIONAL_FOLDERS = Object.freeze([
  { key: 'eventBrief', name: '00_Event-Brief', folderType: 'EVENT_BRIEF' },
  { key: 'submissions', name: '90_Submissions', folderType: 'SUBMISSIONS' },
  { key: 'approvedRoot', name: '91_Approved', folderType: 'APPROVED_ROOT' },
  { key: 'finalDelivery', name: '92_Final-Delivery', folderType: 'FINAL_DELIVERY' },
  { key: 'archive', name: '99_Archive', folderType: 'ARCHIVE' }
]);

export const FINAL_DELIVERY_FOLDERS = Object.freeze([
  'High-Resolution',
  'Web',
  'Social-Media',
  'Contact-Sheets'
]);

export const EVENT_STORAGE_STATUSES = Object.freeze([
  'NOT_STARTED',
  'CREATING',
  'READY',
  'PARTIALLY_CREATED',
  'FAILED',
  'VERIFYING',
  'REPAIR_REQUIRED'
]);

export const FOLDER_SYNC_STATUSES = Object.freeze([
  'PENDING',
  'SYNCED',
  'FAILED',
  'MISSING',
  'MOVED',
  'RENAMED',
  'CONFLICT',
  'DELETED'
]);

export function getEventCategoryByCode(code) {
  return EVENT_CATEGORIES.find((category) => category.code === String(code || '').toUpperCase()) || null;
}

