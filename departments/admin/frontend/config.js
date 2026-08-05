export const adminDepartmentConfigs = {
  admin: {
    prefix: 'admin',
    role: 'super_admin',
    departmentKey: 'it',
    allowedDepartments: ['it'],
    allowedRoles: ['super_admin'],
    title: 'Super Admin / IT Portal',
    accent: '#22d3ee',
    nav: [
      ['Dashboard', '/admin/dashboard'],
      ['Calendar', '/admin/calendar'],
      ['User Management', '/admin/users'],
      ['Task Management', '/admin/tasks'],
      ['Role Management', '/admin/roles'],
      ['Permission Management', '/admin/permissions'],
      ['Department Management', '/admin/departments'],
      ['Media Library', '/admin/media'],
      ['Security Settings', '/admin/security'],
      ['2FA Settings', '/admin/2fa'],
      ['Password Policy', '/admin/password-policy'],
      ['Notification Settings', '/admin/notifications'],
      ['Email Templates', '/admin/email-templates'],
      ['Microsoft Integration', '/admin/microsoft'],
      ['System Logs', '/admin/system-logs'],
      ['System Configuration', '/admin/configuration']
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
      'system-logs': 'System Logs',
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
  'admin:system-logs': 'admin/logs'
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
  'system-logs': 'logs.view_all',
  configuration: 'system.configure'
};
