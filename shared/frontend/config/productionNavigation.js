// Production navigation is deliberately separate from the department UI
// configuration.  A route must be explicitly ACTIVE here before it can be
// discovered in the production shell.  This prevents an unfinished feature
// from becoming visible merely because somebody adds it to a portal config.
export const PRODUCTION_FEATURE_STATUS = Object.freeze({
  ACTIVE: 'ACTIVE',
  HIDDEN: 'HIDDEN',
  DISABLED: 'DISABLED',
});

const hidden = (id, label, route, roles) => ({
  id,
  label,
  route,
  roles,
  productionStatus: PRODUCTION_FEATURE_STATUS.HIDDEN,
});

// This is the scope freeze as implemented on 2026-07-26.  The legacy JSON
// runtime still backs authentication and most domain services, so no portal
// workflow is promoted to ACTIVE until its complete read/write path is on
// PostgreSQL and its API authorization has been verified.
export const productionNavigation = Object.freeze({
  studio: [
    hidden('studio-dashboard', 'Dashboard', '/studio/dashboard', ['studio']),
    hidden('studio-tasks', 'My Tasks', '/studio/tasks', ['studio']),
    hidden('studio-calendar', 'Calendar', '/studio/calendar', ['studio']),
    hidden('studio-media', 'Media Library', '/studio/media', ['studio']),
    hidden('studio-publish', 'Publish', '/studio/publish', ['studio']),
    hidden('studio-uploads', 'Upload Activity', '/studio/uploads', ['studio']),
    hidden('studio-notifications', 'Notifications', '/studio/notifications', ['studio']),
    hidden('studio-archive', 'Archive', '/studio/archive', ['studio']),
    hidden('studio-trash', 'Trash', '/studio/trash', ['studio']),
  ],
  studioAdmin: [
    hidden('studio-admin-dashboard', 'Dashboard', '/studio-admin/dashboard', ['studio_admin']),
    hidden('studio-admin-progress', 'Studio Progress', '/studio-admin/progress', ['studio_admin']),
    hidden('studio-admin-calendar', 'Calendar', '/studio-admin/calendar', ['studio_admin']),
    hidden('studio-admin-events', 'Events', '/studio-admin/events', ['studio_admin']),
    hidden('studio-admin-tasks', 'Team Tasks', '/studio-admin/tasks', ['studio_admin']),
    hidden('studio-admin-team', 'Team Management', '/studio-admin/team', ['studio_admin']),
    hidden('studio-admin-assign-task', 'Assign Task', '/studio-admin/tasks/assign', ['studio_admin']),
    hidden('studio-admin-media', 'Media Library', '/studio-admin/media', ['studio_admin']),
    hidden('studio-admin-reviews', 'Review Queue', '/studio-admin/reviews', ['studio_admin']),
    hidden('studio-admin-publications', 'Publish Packages', '/studio-admin/publications', ['studio_admin']),
    hidden('studio-admin-announcements', 'Announcements', '/studio-admin/announcements', ['studio_admin']),
    hidden('studio-admin-uploads', 'Upload Activity', '/studio-admin/uploads', ['studio_admin']),
    hidden('studio-admin-activity', 'Activity Logs', '/studio-admin/activity', ['studio_admin']),
  ],
  manager: [
    hidden('manager-dashboard', 'Dashboard', '/manager/dashboard', ['manager']),
    hidden('manager-calendar', 'Calendar', '/manager/calendar', ['manager']),
    hidden('manager-departments', 'Departments Overview', '/manager/departments', ['manager']),
    hidden('manager-tasks', 'All Tasks', '/manager/tasks', ['manager']),
    hidden('manager-assign-task', 'Assign Task', '/manager/assign-task', ['manager']),
    hidden('manager-progress', 'Task Progress', '/manager/progress', ['manager']),
    hidden('manager-media', 'Media Overview', '/manager/media', ['manager']),
    hidden('manager-reports', 'Reports', '/manager/reports', ['manager']),
    hidden('manager-activity', 'Department Activity', '/manager/activity', ['manager']),
  ],
  accountManager: [
    hidden('am-dashboard', 'Dashboard', '/account-manager/dashboard', ['account_manager']),
    hidden('am-tasks', 'My Tasks', '/account-manager/tasks', ['account_manager']),
    hidden('am-calendar', 'Calendar', '/account-manager/calendar', ['account_manager']),
    hidden('am-clients', 'Clients & Events', '/account-manager/clients', ['account_manager']),
    hidden('am-media', 'Event Media', '/account-manager/media', ['account_manager']),
    hidden('am-packages', 'Published Packages', '/account-manager/packages', ['account_manager']),
    hidden('am-studio-requests', 'Studio Requests', '/account-manager/studio-requests', ['account_manager']),
    hidden('am-photo-updates', 'Photo Update Requests', '/account-manager/photo-updates', ['account_manager']),
    hidden('am-feedback', 'Feedback', '/account-manager/feedback', ['account_manager']),
    hidden('am-photographer-tasks', 'Photographer Tasks', '/account-manager/photography/tasks', ['account_manager']),
    hidden('am-photographer-uploads', 'Upload Activity', '/account-manager/photography/upload-activity', ['account_manager']),
    hidden('am-proposals', 'Studies & Proposals', '/account-manager/proposals', ['account_manager']),
    hidden('am-requests', 'My Requests', '/account-manager/requests', ['account_manager']),
    hidden('am-notifications', 'Notifications', '/account-manager/notifications', ['account_manager']),
    hidden('am-team', 'Account Manager Team', '/account-manager/team', ['account_manager']),
  ],
  accountManagerAdmin: [
    hidden('ama-dashboard', 'Dashboard', '/account-manager-admin/dashboard', ['account_manager_admin']),
    hidden('ama-progress', 'Department Progress', '/account-manager-admin/progress', ['account_manager_admin']),
    hidden('ama-calendar', 'Calendar', '/account-manager-admin/calendar', ['account_manager_admin']),
    hidden('ama-events', 'Events', '/account-manager-admin/events', ['account_manager_admin']),
    hidden('ama-tasks', 'Team Tasks', '/account-manager-admin/tasks', ['account_manager_admin']),
    hidden('ama-team', 'Team Management', '/account-manager-admin/team', ['account_manager_admin']),
    hidden('ama-assign-task', 'Assign Task', '/account-manager-admin/tasks/assign', ['account_manager_admin']),
    hidden('ama-assignments', 'Client & Event Assignments', '/account-manager-admin/assignments', ['account_manager_admin']),
    hidden('ama-clients', 'All Clients', '/account-manager-admin/clients', ['account_manager_admin']),
    hidden('ama-studio-requests', 'Studio Requests', '/account-manager-admin/studio-requests', ['account_manager_admin']),
    hidden('ama-packages', 'Published Packages', '/account-manager-admin/packages', ['account_manager_admin']),
    hidden('ama-photo-updates', 'Photo Update Requests', '/account-manager-admin/photo-updates', ['account_manager_admin']),
    hidden('ama-photographer-tasks', 'Photographer Tasks', '/account-manager-admin/photographer-tasks', ['account_manager_admin']),
    hidden('ama-uploads', 'Upload Activity', '/account-manager-admin/uploads', ['account_manager_admin']),
    hidden('ama-proposals', 'Studies & Proposals', '/account-manager-admin/proposals', ['account_manager_admin']),
    hidden('ama-announcements', 'Announcements', '/account-manager-admin/announcements', ['account_manager_admin']),
    hidden('ama-reports', 'Reports', '/account-manager-admin/reports', ['account_manager_admin']),
    hidden('ama-activity', 'Activity Logs', '/account-manager-admin/activity', ['account_manager_admin']),
    hidden('ama-notifications', 'Notifications', '/account-manager-admin/notifications', ['account_manager_admin']),
  ],
  admin: [
    hidden('admin-dashboard', 'Dashboard', '/admin/dashboard', ['super_admin']),
    hidden('admin-calendar', 'Calendar', '/admin/calendar', ['super_admin']),
    hidden('admin-users', 'User Management', '/admin/users', ['super_admin']),
    hidden('admin-tasks', 'Task Management', '/admin/tasks', ['super_admin']),
    hidden('admin-roles', 'Role Management', '/admin/roles', ['super_admin']),
    hidden('admin-permissions', 'Permission Management', '/admin/permissions', ['super_admin']),
    hidden('admin-departments', 'Department Management', '/admin/departments', ['super_admin']),
    hidden('admin-security', 'Security Settings', '/admin/security', ['super_admin']),
    hidden('admin-2fa', '2FA Settings', '/admin/2fa', ['super_admin']),
    hidden('admin-password-policy', 'Password Policy', '/admin/password-policy', ['super_admin']),
    hidden('admin-notifications', 'Notification Settings', '/admin/notifications', ['super_admin']),
    hidden('admin-email-templates', 'Email Templates', '/admin/email-templates', ['super_admin']),
    hidden('admin-microsoft', 'Microsoft Integration', '/admin/microsoft', ['super_admin']),
    hidden('admin-system-logs', 'System Logs', '/admin/system-logs', ['super_admin']),
    hidden('admin-configuration', 'System Configuration', '/admin/configuration', ['super_admin']),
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
