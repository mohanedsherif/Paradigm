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
      ['Upload Media', '/studio/upload', 'Media workflow'],
      ['Metadata', '/studio/metadata', 'Media workflow'],
      ['PR Preparation', '/studio/pr', 'Media workflow'],
      ['Review Requests', '/studio/reviews', 'Media workflow'],
      ['Publish', '/studio/publish', 'Media workflow'],
      ['Tickets', '/studio/tickets', 'Collaboration'],
      ['Internal Notes', '/studio/notes', 'Collaboration'],
      ['Upload Activity', '/studio/uploads', 'Activity'],
      ['Notifications', '/studio/notifications', 'Activity'],
      ['Archive', '/studio/archive', 'Storage'],
      ['Trash', '/studio/trash', 'Storage']
    ],
    pages: {
      dashboard: 'Studio Dashboard',
      tasks: 'My Tasks',
      media: 'Media Library',
      upload: 'Upload Media',
      metadata: 'Edit Metadata',
      pr: 'PR Preparation',
      publish: 'Publish to Account Manager',
      tickets: 'Tickets',
      reviews: 'Review Requests',
      notes: 'Internal Notes',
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
      ['Dashboard', '/studio-admin/dashboard'],
      ['Studio Team Tasks', '/studio-admin/team-tasks'],
      ['Team Management', '/studio-admin/team-management'],
      ['Tickets', '/studio-admin/tickets'],
      ['Assign Studio Task', '/studio-admin/assign-task'],
      ['Studio Media Library', '/studio-admin/media'],
      ['Studio Progress', '/studio-admin/progress'],
      ['Review Ready Media', '/studio-admin/review-ready'],
      ['Studio Activity Logs', '/studio-admin/logs']
    ],
    pages: {
      dashboard: 'Studio Admin Dashboard',
      'team-tasks': 'Studio Team Tasks',
      'team-management': 'Team Management',
      tickets: 'Tickets',
      'assign-task': 'Assign Studio Task',
      reassign: 'Reassign Tasks',
      media: 'Studio Media Library',
      progress: 'Studio Progress',
      'review-ready': 'Review Ready Media',
      logs: 'Studio Activity Logs'
    }
  }
};

export const studioResourceEndpoints = {
  'studio:tasks': 'studio/tasks',
  'studio:tickets': 'studio/tickets',
  'studio:media': 'studio/media',
  'studio:upload': 'studio/uploads',
  'studio:metadata': 'studio/media',
  'studio:pr': 'studio/pr-packages',
  'studio:publish': 'studio/pr-packages',
  'studio:reviews': 'studio/reviews',
  'studio:notes': 'studio/notes',
  'studio:uploads': 'studio/uploads',
  'studio:notifications': 'studio/notifications',
  'studio:archive': 'studio/archive',
  'studio:trash': 'studio/trash',
  'studioAdmin:team-tasks': 'studio-admin/team/tasks',
  'studioAdmin:team-management': 'studio-admin/team',
  'studioAdmin:tickets': 'studio-admin/tickets',
  'studioAdmin:media': 'studio-admin/media-library',
  'studioAdmin:logs': 'studio-admin/activity-logs'
};

export const studioPagePermissions = {
  'studio:upload': 'media.upload',
  'studio:metadata': 'media.edit',
  pr: 'media.prepare_pr',
  'studio:pr': 'media.prepare_pr',
  publish: 'media.publish_to_account_manager',
  'studio:publish': 'media.publish_to_account_manager',
  'studio:reviews': 'studio.reviews.view',
  'studio:notes': 'notes.create_internal',
  'studio:uploads': 'studio.uploads.view',
  'studio:notifications': 'studio.notifications.manage',
  'studio:archive': 'studio.archive.view',
  'studio:trash': 'studio.trash.view',
  'studioAdmin:assign-task': 'tasks.assign_studio',
  reassign: 'tasks.reassign_studio',
  'review-ready': 'media.review_ready'
};
