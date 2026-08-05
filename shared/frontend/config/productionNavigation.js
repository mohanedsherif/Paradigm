// Production navigation is deliberately separate from the department UI
// configuration.  A route must be explicitly ACTIVE here before it can be
// discovered in the production shell.  This prevents an unfinished feature
// from becoming visible merely because somebody adds it to a portal config.
export const PRODUCTION_FEATURE_STATUS = Object.freeze({
  ACTIVE: 'ACTIVE',
  HIDDEN: 'HIDDEN',
  DISABLED: 'DISABLED',
});

const active = (id, label, route, roles) => ({
  id,
  label,
  route,
  roles,
  productionStatus: PRODUCTION_FEATURE_STATUS.ACTIVE,
});

const omiNavigationEnabled = import.meta.env?.VITE_OMI_ENABLED === 'true';

// Production submission mode: portal routes are visible after authentication,
// while backend permissions still enforce the allowed role/API boundary.
export const productionNavigation = Object.freeze({
  studio: [
    active('studio-dashboard', 'Dashboard', '/studio/dashboard', ['studio']),
    active('studio-tasks', 'My Tasks', '/studio/tasks', ['studio']),
    active('studio-requests', 'Requests', '/studio/requests', ['studio']),
    active('studio-calendar', 'Calendar', '/studio/calendar', ['studio']),
    active('studio-media', 'Media Library', '/studio/media', ['studio']),
    active('studio-upload-data', 'Upload Data', '/studio/upload-data', ['studio']),
    active('studio-publish', 'Publish', '/studio/publish', ['studio']),
    active('studio-uploads', 'Upload Activity', '/studio/uploads', ['studio']),
    active('studio-notifications', 'Notifications', '/studio/notifications', ['studio']),
    active('studio-archive', 'Archive', '/studio/archive', ['studio']),
  ],
  studioAdmin: [
    active('studio-admin-dashboard', 'Dashboard', '/studio-admin/dashboard', ['studio_admin']),
    active('studio-admin-progress', 'Studio Progress', '/studio-admin/progress', ['studio_admin']),
    active('studio-admin-calendar', 'Calendar', '/studio-admin/calendar', ['studio_admin']),
    active('studio-admin-events', 'Events', '/studio-admin/events', ['studio_admin']),
    active('studio-admin-tasks', 'Team Tasks', '/studio-admin/tasks', ['studio_admin']),
    active('studio-admin-team', 'Team Management', '/studio-admin/team', ['studio_admin']),
    active('studio-admin-assign-task', 'Assign Task', '/studio-admin/tasks/assign', ['studio_admin']),
    active('studio-admin-media', 'Media Library', '/studio-admin/media', ['studio_admin']),
    active('studio-admin-reviews', 'Review Queue', '/studio-admin/reviews', ['studio_admin']),
    active('studio-admin-publications', 'Publish Packages', '/studio-admin/publications', ['studio_admin']),
    active('studio-admin-requests', 'Requests', '/studio-admin/requests', ['studio_admin']),
    active('studio-admin-announcements', 'Announcements', '/studio-admin/announcements', ['studio_admin']),
    active('studio-admin-uploads', 'Upload Activity', '/studio-admin/uploads', ['studio_admin']),
    active('studio-admin-activity', 'Activity Logs', '/studio-admin/activity', ['studio_admin']),
  ],
  manager: [
    active('manager-dashboard', 'Dashboard', '/manager/dashboard', ['manager']),
    active('manager-calendar', 'Calendar', '/manager/calendar', ['manager']),
    active('manager-departments', 'Departments Overview', '/manager/departments', ['manager']),
    active('manager-tasks', 'All Tasks', '/manager/tasks', ['manager']),
    active('manager-assign-task', 'Assign Task', '/manager/assign-task', ['manager']),
    active('manager-progress', 'Task Progress', '/manager/progress', ['manager']),
    active('manager-media', 'Media Overview', '/manager/media', ['manager']),
    active('manager-reports', 'Reports', '/manager/reports', ['manager']),
    active('manager-activity', 'Department Activity', '/manager/activity', ['manager']),
  ],
  accountManager: [
    active('am-dashboard', 'Dashboard', '/account-manager/dashboard', ['account_manager']),
    active('am-tasks', 'My Tasks', '/account-manager/tasks', ['account_manager']),
    active('am-calendar', 'Calendar', '/account-manager/calendar', ['account_manager']),
    active('am-clients', 'Clients & Events', '/account-manager/clients', ['account_manager']),
    active('am-media', 'Event Media', '/account-manager/media', ['account_manager']),
    active('am-packages', 'Published Packages', '/account-manager/packages', ['account_manager']),
    active('am-studio-requests', 'Studio Requests', '/account-manager/studio-requests', ['account_manager']),
    active('am-photo-updates', 'Photo Update Requests', '/account-manager/photo-updates', ['account_manager']),
    active('am-feedback', 'Feedback', '/account-manager/feedback', ['account_manager']),
    active('am-photographer-tasks', 'Photographer Tasks', '/account-manager/photography/tasks', ['account_manager']),
    active('am-photographer-uploads', 'Upload Activity', '/account-manager/photography/upload-activity', ['account_manager']),
    active('am-proposals', 'Studies & Proposals', '/account-manager/proposals', ['account_manager']),
    active('am-requests', 'My Requests', '/account-manager/requests', ['account_manager']),
    active('am-notifications', 'Notifications', '/account-manager/notifications', ['account_manager']),
    active('am-team', 'Account Manager Team', '/account-manager/team', ['account_manager']),
    ...(omiNavigationEnabled ? [
      active('am-ai-assistant', 'AI Assistant', '/account-manager/ai-assistant', ['account_manager', 'account_manager_admin'])
    ] : []),
  ],
  accountManagerAdmin: [
    active('ama-dashboard', 'Dashboard', '/account-manager-admin/dashboard', ['account_manager_admin']),
    active('ama-progress', 'Department Progress', '/account-manager-admin/progress', ['account_manager_admin']),
    active('ama-calendar', 'Calendar', '/account-manager-admin/calendar', ['account_manager_admin']),
    active('ama-events', 'Events', '/account-manager-admin/events', ['account_manager_admin']),
    active('ama-tasks', 'Team Tasks', '/account-manager-admin/tasks', ['account_manager_admin']),
    active('ama-team', 'Team Management', '/account-manager-admin/team', ['account_manager_admin']),
    active('ama-assign-task', 'Assign Task', '/account-manager-admin/tasks/assign', ['account_manager_admin']),
    active('ama-assignments', 'Client & Event Assignments', '/account-manager-admin/assignments', ['account_manager_admin']),
    active('ama-clients', 'All Clients', '/account-manager-admin/clients', ['account_manager_admin']),
    active('ama-media', 'Event Media', '/account-manager-admin/media', ['account_manager_admin']),
    active('ama-studio-requests', 'Studio Requests', '/account-manager-admin/studio-requests', ['account_manager_admin']),
    active('ama-packages', 'Published Packages', '/account-manager-admin/packages', ['account_manager_admin']),
    active('ama-photo-updates', 'Photo Update Requests', '/account-manager-admin/photo-updates', ['account_manager_admin']),
    active('ama-photographer-tasks', 'Photographer Tasks', '/account-manager-admin/photographer-tasks', ['account_manager_admin']),
    active('ama-uploads', 'Upload Activity', '/account-manager-admin/uploads', ['account_manager_admin']),
    active('ama-proposals', 'Studies & Proposals', '/account-manager-admin/proposals', ['account_manager_admin']),
    active('ama-announcements', 'Announcements', '/account-manager-admin/announcements', ['account_manager_admin']),
    active('ama-reports', 'Reports', '/account-manager-admin/reports', ['account_manager_admin']),
    active('ama-activity', 'Activity Logs', '/account-manager-admin/activity', ['account_manager_admin']),
    active('ama-notifications', 'Notifications', '/account-manager-admin/notifications', ['account_manager_admin']),
  ],
  admin: [
    active('admin-dashboard', 'Dashboard', '/admin/dashboard', ['super_admin']),
    active('admin-calendar', 'Calendar', '/admin/calendar', ['super_admin']),
    active('admin-users', 'User Management', '/admin/users', ['super_admin']),
    active('admin-tasks', 'Task Management', '/admin/tasks', ['super_admin']),
    active('admin-roles', 'Role Management', '/admin/roles', ['super_admin']),
    active('admin-permissions', 'Permission Management', '/admin/permissions', ['super_admin']),
    active('admin-departments', 'Department Management', '/admin/departments', ['super_admin']),
    active('admin-media', 'Media Library', '/admin/media', ['super_admin']),
    active('admin-security', 'Security Settings', '/admin/security', ['super_admin']),
    active('admin-2fa', '2FA Settings', '/admin/2fa', ['super_admin']),
    active('admin-password-policy', 'Password Policy', '/admin/password-policy', ['super_admin']),
    active('admin-notifications', 'Notification Settings', '/admin/notifications', ['super_admin']),
    active('admin-email-templates', 'Email Templates', '/admin/email-templates', ['super_admin']),
    active('admin-microsoft', 'Microsoft Integration', '/admin/microsoft', ['super_admin']),
    active('admin-system-logs', 'System Logs', '/admin/system-logs', ['super_admin']),
    active('admin-configuration', 'System Configuration', '/admin/configuration', ['super_admin']),
  ],
});

export function productionFeatureForPath(configKey, pathname) {
  return (productionNavigation[configKey] || [])
    .sort((left, right) => right.route.length - left.route.length)
    .find((feature) => pathname === feature.route || pathname.startsWith(`${feature.route}/`)) || null;
}

export function isProductionFeatureActive(configKey, pathname) {
  return productionFeatureForPath(configKey, pathname)?.productionStatus === PRODUCTION_FEATURE_STATUS.ACTIVE;
}
