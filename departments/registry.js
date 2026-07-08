import { accountManagementDepartmentConfigs, accountManagementPagePermissions, accountManagementResourceEndpoints } from './account-management/frontend/config.js';
import { adminDepartmentConfigs, adminPagePermissions, adminResourceEndpoints } from './admin/frontend/config.js';
import { managerDepartmentConfigs, managerPagePermissions, managerResourceEndpoints } from './manager/frontend/config.js';
import { marketingDepartmentConfigs, marketingPagePermissions, marketingResourceEndpoints } from './marketing/frontend/config.js';
import { studioDepartmentConfigs, studioPagePermissions, studioResourceEndpoints } from './studio/frontend/config.js';

export const roleRedirects = {
  studio: '/studio/dashboard',
  studio_admin: '/studio-admin/dashboard',
  manager: '/manager/dashboard',
  marketing: '/marketing/dashboard',
  account_manager: '/account-manager/dashboard',
  account_manager_admin: '/account-manager-admin/dashboard',
  super_admin: '/admin/dashboard'
};

export const departmentRedirects = {
  studio: '/studio/dashboard',
  management: '/manager/dashboard',
  marketing: '/marketing/dashboard',
  account_management: '/account-manager/dashboard',
  it: '/admin/dashboard'
};

export const roleLabels = {
  studio: 'Studio',
  studio_admin: 'Studio Admin',
  manager: 'Manager',
  marketing: 'Marketing',
  account_manager: 'Account Manager',
  account_manager_admin: 'Account Manager Admin',
  super_admin: 'Super Admin / IT'
};

export const departmentPortalConfigs = {
  ...studioDepartmentConfigs,
  ...managerDepartmentConfigs,
  ...marketingDepartmentConfigs,
  ...accountManagementDepartmentConfigs,
  ...adminDepartmentConfigs
};

export const departmentResourceEndpoints = {
  ...studioResourceEndpoints,
  ...managerResourceEndpoints,
  ...marketingResourceEndpoints,
  ...accountManagementResourceEndpoints,
  ...adminResourceEndpoints
};

export const departmentPagePermissions = {
  ...studioPagePermissions,
  ...managerPagePermissions,
  ...marketingPagePermissions,
  ...accountManagementPagePermissions,
  ...adminPagePermissions
};

export function getDashboardPath(user) {
  return roleRedirects[user?.role] || departmentRedirects[user?.department] || '/unauthorized';
}

export function canAccessPortal(user, config) {
  if (!user || !config) return false;
  if (user.role === 'super_admin') return true;

  const allowedDepartments = config.allowedDepartments || (config.departmentKey ? [config.departmentKey] : []);
  const allowedRoles = config.allowedRoles || (config.role ? [config.role] : []);

  const departmentAllowed = !allowedDepartments.length || allowedDepartments.includes(user.department);
  const roleAllowed = !allowedRoles.length || allowedRoles.includes(user.role);

  return departmentAllowed && roleAllowed;
}

export function canAccessPath(user, path) {
  if (!user || !path) return false;
  if (path === '/' || path === '/login') return true;
  if (path === '/unauthorized') return true;

  const config = Object.values(departmentPortalConfigs)
    .find((portalConfig) => path === `/${portalConfig.prefix}` || path.startsWith(`/${portalConfig.prefix}/`));

  if (!config) return false;
  return canAccessPortal(user, config);
}

export function getPagePermission(config, slug) {
  return departmentPagePermissions[`${config.key}:${slug}`] || departmentPagePermissions[slug] || null;
}
