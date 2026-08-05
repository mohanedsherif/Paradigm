export const studioDepartmentConfigs = {
  studio: {
    prefix: 'studio',
    role: 'studio',
    departmentKey: 'studio',
    allowedDepartments: ['studio'],
    allowedRoles: ['studio', 'studio_admin'],
    title: 'Studio Portal',
    accent: '#00e5a3',
    nav: [
      ['Dashboard', '/studio/dashboard', 'Workspace'],
      ['My Tasks', '/studio/tasks', 'Workspace'],
      ['Requests', '/studio/requests', 'Workspace'],
      ['Calendar', '/studio/calendar', 'Workspace'],
      ['Media Library', '/studio/media', 'Media workflow'],
      ['Upload Data', '/studio/upload-data', 'Media workflow'],
      ['Publish', '/studio/publish', 'Media workflow'],
      ['Upload Activity', '/studio/uploads', 'Activity'],
      ['Notifications', '/studio/notifications', 'Activity'],
      ['Archive', '/studio/archive', 'Storage']
    ],
    pages: {
      dashboard: 'Studio Dashboard',
      tasks: 'My Tasks',
      requests: 'Requests',
      calendar: 'Calendar',
      media: 'Media Library',
      'upload-data': 'Upload Data',
      publish: 'Publish to Account Manager',
      uploads: 'Upload Activity',
      notifications: 'Notifications',
      archive: 'Archive'
    }
  },
  studioAdmin: {
    prefix: 'studio-admin',
    role: 'studio_admin',
    departmentKey: 'studio',
    allowedDepartments: ['studio'],
    allowedRoles: ['studio_admin'],
    title: 'Studio Manager Portal',
    accent: '#38bdf8',
    nav: [
      ['Dashboard', '/studio-admin/dashboard', 'Overview'],
      ['Studio Progress', '/studio-admin/progress', 'Overview'],
      ['Calendar', '/studio-admin/calendar', 'Overview'],
      ['Events', '/studio-admin/events', 'Team'],
      ['Team Tasks', '/studio-admin/tasks', 'Team'],
      ['Team Management', '/studio-admin/team', 'Team'],
      ['Assign Task', '/studio-admin/tasks/assign', 'Team'],
      ['Media Library', '/studio-admin/media', 'Media Workflow'],
      ['Review Queue', '/studio-admin/reviews', 'Media Workflow'],
      ['Publish Packages', '/studio-admin/publications', 'Media Workflow'],
      ['Requests', '/studio-admin/requests', 'Communication'],
      ['Announcements', '/studio-admin/announcements', 'Communication'],
      ['Upload Activity', '/studio-admin/uploads', 'Operations'],
      ['Activity Logs', '/studio-admin/activity', 'Operations']
    ],
    pages: {
      dashboard: 'Studio Manager Dashboard',
      calendar: 'Calendar',
      events: 'Studio Event Management',
      tasks: 'Studio Team Tasks',
      team: 'Studio Team Management',
      tickets: 'Tickets',
      requests: 'Account Manager Requests',
      'tasks/assign': 'Assign Studio Task',
      media: 'Studio Media Library',
      progress: 'Studio Progress',
      reviews: 'Media and Package Review Queue',
      publications: 'Publish Studio Packages',
      announcements: 'Studio Announcements',
      uploads: 'Studio Upload Activity',
      activity: 'Studio Activity Logs'
    }
  }
};

export const studioResourceEndpoints = {
  'studio:tasks': 'studio/tasks',
  'studio:requests': 'studio/tickets',
  'studio:media': 'studio/media',
  'studio:upload-data': 'studio/event-uploads',
  'studio:publish': 'studio/pr-packages',
  'studio:uploads': 'studio/uploads',
  'studio:notifications': 'studio/notifications',
  'studio:archive': 'studio/archive',
  'studioAdmin:tasks': 'studio-admin/tasks',
  'studioAdmin:requests': 'studio-admin/tickets',
  'studioAdmin:events': 'studio-admin/events',
  'studioAdmin:team': 'studio-admin/team',
  'studioAdmin:media': 'studio-admin/media-library',
  'studioAdmin:activity': 'studio-admin/activity-logs'
};

export const studioPagePermissions = {
  publish: 'media.publish_to_account_manager',
  'studio:publish': 'media.publish_to_account_manager',
  'studio:requests': 'tasks.view_assigned',
  'studio:uploads': 'studio.uploads.view',
  'studio:notifications': 'studio.notifications.manage',
  'studio:upload-data': 'media.upload',
  'studio:archive': 'studio.archive.view',
  'studioAdmin:tasks/assign': 'tasks.assign_studio',
  'studioAdmin:requests': 'tasks.view_studio_team',
  'studioAdmin:events': 'studio.events.view_all',
  'studioAdmin:reviews': 'media.review_ready',
  'studioAdmin:publications': 'studio.packages.publish',
  'studioAdmin:announcements': 'studio.announcements.create',
  'studioAdmin:uploads': 'studio.uploads.view',
  'studioAdmin:storage': 'studio.storage.status',
  'studioAdmin:activity': 'logs.view_studio'
};
