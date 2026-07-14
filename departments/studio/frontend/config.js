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
      ['Media Library', '/studio/media', 'Media workflow'],
      ['Publish', '/studio/publish', 'Media workflow'],
      ['Upload Activity', '/studio/uploads', 'Activity'],
      ['Notifications', '/studio/notifications', 'Activity'],
      ['Archive', '/studio/archive', 'Storage'],
      ['Trash', '/studio/trash', 'Storage']
    ],
    pages: {
      dashboard: 'Studio Dashboard',
      tasks: 'My Tasks',
      media: 'Media Library',
      publish: 'Publish to Account Manager',
      uploads: 'Upload Activity',
      notifications: 'Notifications',
      archive: 'Archive',
      trash: 'Trash'
    }
  },
  studioAdmin: {
    prefix: 'studio-admin',
    role: 'studio_admin',
    departmentKey: 'studio',
    allowedDepartments: ['studio'],
    allowedRoles: ['studio_admin'],
    title: 'Studio Admin Portal',
    accent: '#38bdf8',
    nav: [
      ['Dashboard', '/studio-admin/dashboard', 'Overview'],
      ['Studio Progress', '/studio-admin/progress', 'Overview'],
      ['Events', '/studio-admin/events', 'Team'],
      ['Team Tasks', '/studio-admin/tasks', 'Team'],
      ['Team Management', '/studio-admin/team', 'Team'],
      ['Assign Task', '/studio-admin/tasks/assign', 'Team'],
      ['Media Library', '/studio-admin/media', 'Media Workflow'],
      ['Review Queue', '/studio-admin/reviews', 'Media Workflow'],
      ['PR Approvals', '/studio-admin/pr-approvals', 'Media Workflow'],
      ['Publish Packages', '/studio-admin/publications', 'Media Workflow'],
      ['Tickets', '/studio-admin/tickets', 'Communication'],
      ['Announcements', '/studio-admin/announcements', 'Communication'],
      ['Upload Activity', '/studio-admin/uploads', 'Operations'],
      ['OneDrive Status', '/studio-admin/onedrive-status', 'Operations'],
      ['Activity Logs', '/studio-admin/activity', 'Operations']
    ],
    pages: {
      dashboard: 'Studio Admin Dashboard',
      events: 'Studio Event Management',
      tasks: 'Studio Team Tasks',
      team: 'Studio Team Management',
      tickets: 'Tickets',
      'tasks/assign': 'Assign Studio Task',
      media: 'Studio Media Library',
      progress: 'Studio Progress',
      reviews: 'Media and Package Review Queue',
      'pr-approvals': 'PR Package Approvals',
      publications: 'Publish Studio Packages',
      announcements: 'Studio Announcements',
      uploads: 'Studio Upload Activity',
      storage: 'OneDrive Storage and Synchronization',
      'onedrive-status': 'OneDrive Storage and Synchronization',
      activity: 'Studio Activity Logs'
    }
  }
};

export const studioResourceEndpoints = {
  'studio:tasks': 'studio/tasks',
  'studio:media': 'studio/media',
  'studio:publish': 'studio/pr-packages',
  'studio:uploads': 'studio/uploads',
  'studio:notifications': 'studio/notifications',
  'studio:archive': 'studio/archive',
  'studio:trash': 'studio/trash',
  'studioAdmin:tasks': 'studio-admin/tasks',
  'studioAdmin:events': 'studio-admin/events',
  'studioAdmin:team': 'studio-admin/team',
  'studioAdmin:tickets': 'studio-admin/tickets',
  'studioAdmin:media': 'studio-admin/media-library',
  'studioAdmin:activity': 'studio-admin/activity-logs'
};

export const studioPagePermissions = {
  publish: 'media.publish_to_account_manager',
  'studio:publish': 'media.publish_to_account_manager',
  'studio:uploads': 'studio.uploads.view',
  'studio:notifications': 'studio.notifications.manage',
  'studio:archive': 'studio.archive.view',
  'studio:trash': 'studio.trash.view',
  'studioAdmin:tasks/assign': 'tasks.assign_studio',
  'studioAdmin:events': 'studio.events.view_all',
  'studioAdmin:reviews': 'media.review_ready',
  'studioAdmin:pr-approvals': 'studio.packages.review',
  'studioAdmin:publications': 'studio.packages.publish',
  'studioAdmin:uploads': 'studio.uploads.view',
  'studioAdmin:storage': 'studio.storage.status',
  'studioAdmin:activity': 'logs.view_studio'
};
