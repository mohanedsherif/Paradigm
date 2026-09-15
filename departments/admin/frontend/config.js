export const adminDepartmentConfigs = {
  admin: {
    prefix: 'admin',
    role: 'super_admin',
    departmentKey: 'it',
    allowedDepartments: ['it'],
    allowedRoles: ['super_admin'],
    title: 'Super Admin / IT Portal',
    titleKey: 'portals.admin.title',
    accent: '#22d3ee',
    nav: [
      ['Dashboard', '/admin/dashboard', 'Navigation', null, 'portals.admin.nav.dashboard', 'navigation.sections.Navigation'],
      ['Calendar', '/admin/calendar', 'Navigation', null, 'portals.admin.nav.calendar', 'navigation.sections.Navigation'],
      ['User Management', '/admin/users', 'Navigation', null, 'portals.admin.nav.users', 'navigation.sections.Navigation'],
      ['Task Management', '/admin/tasks', 'Navigation', null, 'portals.admin.nav.tasks', 'navigation.sections.Navigation'],
      ['Role Management', '/admin/roles', 'Navigation', null, 'portals.admin.nav.roles', 'navigation.sections.Navigation'],
      ['Permission Management', '/admin/permissions', 'Navigation', null, 'portals.admin.nav.permissions', 'navigation.sections.Navigation'],
      ['Department Management', '/admin/departments', 'Navigation', null, 'portals.admin.nav.departments', 'navigation.sections.Navigation'],
      ['Media Library', '/admin/media', 'Navigation', null, 'portals.admin.nav.media', 'navigation.sections.Navigation'],
      ['Security Settings', '/admin/security', 'Navigation', null, 'portals.admin.nav.security', 'navigation.sections.Navigation'],
      ['2FA Settings', '/admin/2fa', 'Navigation', null, 'portals.admin.nav.2fa', 'navigation.sections.Navigation'],
      ['Password Policy', '/admin/password-policy', 'Navigation', null, 'portals.admin.nav.password_policy', 'navigation.sections.Navigation'],
      ['Notification Settings', '/admin/notifications', 'Navigation', null, 'portals.admin.nav.notifications', 'navigation.sections.Navigation'],
      ['Email Templates', '/admin/email-templates', 'Navigation', null, 'portals.admin.nav.email_templates', 'navigation.sections.Navigation'],
      ['Microsoft Integration', '/admin/microsoft', 'Navigation', null, 'portals.admin.nav.microsoft', 'navigation.sections.Navigation'],
      ['System Logs', '/super-admin/system/logs', 'Navigation', null, 'portals.admin.nav.super_admin_system_logs', 'navigation.sections.Navigation'],
      ['Processing Queue', '/super-admin/system/queue', 'Navigation', null, 'portals.admin.nav.super_admin_system_queue', 'navigation.sections.Navigation'],
      ['System Configuration', '/admin/configuration', 'Navigation', null, 'portals.admin.nav.configuration', 'navigation.sections.Navigation']
    ],
    pages: {
      dashboard: 'Admin Dashboard',
      calendar: 'Calendar',
      users: 'User Management',
      tasks: 'Task Management',
      roles: 'Role Management',
      permissions: 'Permission Management',
      departments: 'Department Management',
      media: 'Media Library',
      security: 'Security Settings',
      '2fa': '2FA Settings',
      'password-policy': 'Password Policy',
      notifications: 'Notification Settings',
      'email-templates': 'Email Templates',
      microsoft: 'Microsoft Integration',
      configuration: 'System Configuration'
    }
  }
};

export const adminResourceEndpoints = {
  'admin:users': 'admin/users',
  'admin:tasks': 'admin/tasks',
  'admin:roles': 'admin/roles',
  'admin:departments': 'admin/departments',
  'admin:security': 'admin/security',
  'admin:microsoft': 'admin/integrations',
};

export const adminPagePermissions = {
  users: 'users.create',
  tasks: 'tasks.create',
  roles: 'roles.manage',
  permissions: 'permissions.manage',
  departments: 'departments.manage',
  security: 'security.manage',
  '2fa': 'security.manage',
  'password-policy': 'security.manage',
  notifications: 'notifications.manage',
  'email-templates': 'email_templates.manage',
  microsoft: 'integrations.manage',
  configuration: 'system.configure'
};
