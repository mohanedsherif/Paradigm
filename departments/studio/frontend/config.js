export const studioDepartmentConfigs = {
  studio: {
    prefix: 'studio',
    role: 'studio',
    departmentKey: 'studio',
    allowedDepartments: ['studio'],
    allowedRoles: ['studio', 'studio_admin'],
    title: 'Studio Portal',
    titleKey: 'portals.studio.title',
    accent: '#00e5a3',
    nav: [
      ['Dashboard', '/studio/dashboard', 'Workspace', null, 'portals.studio.nav.dashboard', 'navigation.sections.Workspace'],
      ['My Tasks', '/studio/tasks', 'Workspace', null, 'portals.studio.nav.tasks', 'navigation.sections.Workspace'],
      ['Requests', '/studio/requests', 'Workspace', null, 'portals.studio.nav.requests', 'navigation.sections.Workspace'],
      ['Calendar', '/studio/calendar', 'Workspace', null, 'portals.studio.nav.calendar', 'navigation.sections.Workspace'],
      ['Media Library', '/studio/media', 'Media workflow', null, 'portals.studio.nav.media', 'navigation.sections.Media_workflow'],
      ['Upload Data', '/studio/upload-data', 'Media workflow', null, 'portals.studio.nav.upload_data', 'navigation.sections.Media_workflow'],
      ['Publish', '/studio/publish', 'Media workflow', null, 'portals.studio.nav.publish', 'navigation.sections.Media_workflow'],
      ['Upload Activity', '/studio/uploads', 'Activity', null, 'portals.studio.nav.uploads', 'navigation.sections.Activity'],
      ['Notifications', '/studio/notifications', 'Activity', null, 'portals.studio.nav.notifications', 'navigation.sections.Activity']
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
    titleKey: 'portals.studioAdmin.title',
    accent: '#38bdf8',
    nav: [
      ['Dashboard', '/studio-admin/dashboard', 'Overview', null, 'portals.studioAdmin.nav.dashboard', 'navigation.sections.Overview'],
      ['Studio Progress', '/studio-admin/progress', 'Overview', null, 'portals.studioAdmin.nav.progress', 'navigation.sections.Overview'],
      ['Calendar', '/studio-admin/calendar', 'Overview', null, 'portals.studioAdmin.nav.calendar', 'navigation.sections.Overview'],
      ['Team Tasks', '/studio-admin/tasks', 'Team', null, 'portals.studioAdmin.nav.tasks', 'navigation.sections.Team'],
      ['Team Management', '/studio-admin/team', 'Team', null, 'portals.studioAdmin.nav.team', 'navigation.sections.Team'],
      ['Assign Task', '/studio-admin/tasks/assign', 'Team', null, 'portals.studioAdmin.nav.tasks_assign', 'navigation.sections.Team'],
      ['Media Library', '/studio-admin/media', 'Media Workflow', null, 'portals.studioAdmin.nav.media', 'navigation.sections.Media_Workflow'],
      ['Requests', '/studio-admin/requests', 'Communication', null, 'portals.studioAdmin.nav.requests', 'navigation.sections.Communication'],
      ['Upload Activity', '/studio-admin/uploads', 'Operations', null, 'portals.studioAdmin.nav.uploads', 'navigation.sections.Operations'],
      ['Activity Logs', '/studio-admin/activity', 'Operations', null, 'portals.studioAdmin.nav.activity', 'navigation.sections.Operations'],
      ['Notifications', '/studio-admin/notifications', 'Operations', null, 'portals.studioAdmin.nav.notifications', 'navigation.sections.Operations']
    ],
    pages: {
      dashboard: 'Studio Manager Dashboard',
      calendar: 'Calendar',
      tasks: 'Studio Team Tasks',
      team: 'Studio Team Management',
      tickets: 'Tickets',
      requests: 'Account Manager Requests',
      'tasks/assign': 'Assign Studio Task',
      media: 'Studio Media Library',
      progress: 'Studio Progress',
      announcements: 'Studio Announcements',
      uploads: 'Studio Upload Activity',
      activity: 'Studio Activity Logs',
      notifications: 'Studio Manager Notifications'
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
