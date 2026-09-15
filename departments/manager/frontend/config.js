export const managerDepartmentConfigs = {
  manager: {
    prefix: 'manager',
    role: 'manager',
    departmentKey: 'management',
    allowedDepartments: ['management'],
    allowedRoles: ['manager'],
    title: 'Manager Portal',
    titleKey: 'portals.manager.title',
    accent: '#fbbf24',
    nav: [
      ['Dashboard', '/manager/dashboard', 'Navigation', null, 'portals.manager.nav.dashboard', 'navigation.sections.Navigation'],
      ['Calendar', '/manager/calendar', 'Navigation', null, 'portals.manager.nav.calendar', 'navigation.sections.Navigation'],
      ['Departments Overview', '/manager/departments', 'Navigation', null, 'portals.manager.nav.departments', 'navigation.sections.Navigation'],
      ['All Tasks', '/manager/tasks', 'Navigation', null, 'portals.manager.nav.tasks', 'navigation.sections.Navigation'],
      ['Assign Task', '/manager/assign-task', 'Navigation', null, 'portals.manager.nav.assign_task', 'navigation.sections.Navigation'],
      ['Task Progress', '/manager/progress', 'Navigation', null, 'portals.manager.nav.progress', 'navigation.sections.Navigation'],
      ['Media Overview', '/manager/media', 'Navigation', null, 'portals.manager.nav.media', 'navigation.sections.Navigation'],
      ['Reports', '/manager/reports', 'Navigation', null, 'portals.manager.nav.reports', 'navigation.sections.Navigation'],
      ['Department Activity', '/manager/activity', 'Navigation', null, 'portals.manager.nav.activity', 'navigation.sections.Navigation'],
      ['Notifications', '/manager/notifications', 'Navigation', null, 'portals.manager.nav.notifications', 'navigation.sections.Navigation']
    ],
    pages: {
      dashboard: 'Manager Dashboard',
      calendar: 'Calendar',
      departments: 'Departments Overview',
      tasks: 'All Tasks',
      'assign-task': 'Assign Task',
      progress: 'Task Progress',
      media: 'Media Overview',
      reports: 'Reports',
      activity: 'Department Activity',
      notifications: 'Notifications'
    }
  }
};

export const managerResourceEndpoints = {
  'manager:departments': 'manager/departments',
  'manager:tasks': 'manager/tasks',
  'manager:reports': 'manager/reports',
  'manager:media': 'manager/media-overview'
};

export const managerPagePermissions = {
  'manager:assign-task': 'tasks.create',
  reports: 'reports.view'
};
