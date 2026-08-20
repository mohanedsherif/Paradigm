export const ANNOUNCEMENT_STATUSES = Object.freeze(['DRAFT', 'SCHEDULED', 'PUBLISHED', 'ARCHIVED']);
export const ANNOUNCEMENT_PRIORITIES = Object.freeze(['NORMAL', 'IMPORTANT', 'URGENT']);
export const ANNOUNCEMENT_CATEGORIES = Object.freeze([
  'GENERAL',
  'COMPANY',
  'DEPARTMENT',
  'OPERATIONS',
  'EVENT',
  'POLICY',
  'HR_ADMINISTRATION',
  'MAINTENANCE',
  'EMERGENCY',
  'OTHER'
]);
export const ANNOUNCEMENT_AUDIENCE_TYPES = Object.freeze(['COMPANY', 'DEPARTMENT', 'ROLE', 'USER']);

export const DEPARTMENT_ADMIN_ROLES = Object.freeze({
  studio_admin: 'studio',
  account_manager_admin: 'account_management'
});

export function isAnnouncementPublisher(user) {
  return user?.role === 'super_admin' || Object.hasOwn(DEPARTMENT_ADMIN_ROLES, user?.role);
}

export function publisherDepartment(user) {
  return user?.role === 'super_admin' ? null : DEPARTMENT_ADMIN_ROLES[user?.role] || null;
}
