export const studioDepartmentConfigs = {
  studio: {
    prefix: 'studio',
    role: 'studio',
    departmentKey: 'studio',
    allowedDepartments: ['studio'],
    allowedRoles: ['studio'],
    title: 'Studio Portal',
    accent: '#00e5a3',
    nav: [
      ['Dashboard', '/studio/dashboard'],
      ['My Tasks', '/studio/tasks'],
      ['Team Chat', '/studio/chat'],
      ['Media Library', '/studio/media'],
      ['Upload Media', '/studio/upload'],
      ['Edit Metadata', '/studio/metadata'],
      ['PR Preparation', '/studio/pr'],
      ['Publish to Account Manager', '/studio/publish'],
      ['Internal Notes', '/studio/notes']
    ],
    pages: {
      dashboard: 'Studio Dashboard',
      tasks: 'My Tasks',
      chat: 'Team Chat',
      media: 'Media Library',
      upload: 'Upload Media',
      metadata: 'Edit Metadata',
      pr: 'PR Preparation',
      publish: 'Publish to Account Manager',
      notes: 'Internal Notes'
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
      ['Team Chat', '/studio-admin/team-chat'],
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
      'team-chat': 'Team Chat',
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
  'studio:chat': 'studio/chat',
  'studio:media': 'studio/media',
  'studioAdmin:team-tasks': 'studio-admin/team/tasks',
  'studioAdmin:team-management': 'studio-admin/team',
  'studioAdmin:team-chat': 'studio-admin/chat',
  'studioAdmin:media': 'studio-admin/media-library',
  'studioAdmin:logs': 'studio-admin/activity-logs'
};

export const studioPagePermissions = {
  'studio:upload': 'media.upload',
  'studio:metadata': 'media.edit',
  pr: 'media.prepare_pr',
  publish: 'media.publish_to_account_manager',
  'studioAdmin:assign-task': 'tasks.assign_studio',
  reassign: 'tasks.reassign_studio',
  'review-ready': 'media.review_ready'
};
