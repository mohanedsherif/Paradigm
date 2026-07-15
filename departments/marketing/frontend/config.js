export const marketingDepartmentConfigs = {
  marketing: {
    prefix: 'marketing',
    role: 'marketing',
    departmentKey: 'marketing',
    allowedDepartments: ['marketing'],
    allowedRoles: ['marketing'],
    title: 'Marketing Portal',
    accent: '#f472b6',
    nav: [
      ['Dashboard', '/marketing/dashboard'],
      ['Calendar', '/marketing/calendar'],
      ['Marketing Media Library', '/marketing/media'],
      ['Upload Marketing Media', '/marketing/upload'],
      ['Edit Metadata', '/marketing/metadata'],
      ['PR Material', '/marketing/pr-material'],
      ['Studio Requests', '/marketing/studio-requests'],
      ['My Tasks', '/marketing/tasks'],
      ['Comments', '/marketing/comments'],
      ['Published Assets', '/marketing/published']
    ],
    pages: {
      dashboard: 'Marketing Dashboard',
      calendar: 'Calendar',
      media: 'Marketing Media Library',
      upload: 'Upload Marketing Media',
      metadata: 'Edit Metadata',
      'pr-material': 'PR Material',
      'studio-requests': 'Studio Requests',
      tasks: 'My Tasks',
      comments: 'Comments',
      published: 'Published Assets'
    }
  }
};

export const marketingResourceEndpoints = {
  'marketing:media': 'marketing/media',
  'marketing:tasks': 'marketing/tasks',
  'marketing:published': 'marketing/published-assets'
};

export const marketingPagePermissions = {
  'marketing:tasks': 'tasks.view_assigned',
  'marketing:upload': 'media.upload_marketing',
  'marketing:metadata': 'media.edit_marketing',
  'studio-requests': 'requests.create_studio'
};
