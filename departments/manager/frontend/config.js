export const managerDepartmentConfigs = {
  manager: {
    prefix: 'manager',
    role: 'manager',
    departmentKey: 'management',
    allowedDepartments: ['management'],
    allowedRoles: ['manager'],
    title: 'Manager Portal',
    accent: '#fbbf24',
    nav: [
      ['Dashboard', '/manager/dashboard'],
      ['Calendar', '/manager/calendar'],
      ['Departments Overview', '/manager/departments'],
      ['All Tasks', '/manager/tasks'],
      ['Assign Task', '/manager/assign-task'],
      ['Task Progress', '/manager/progress'],
      ['Media Overview', '/manager/media'],
      ['Reports', '/manager/reports'],
      ['Department Activity', '/manager/activity'],
      ['Notifications', '/manager/notifications']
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
