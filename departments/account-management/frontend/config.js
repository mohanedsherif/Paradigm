export const accountManagementDepartmentConfigs = {
  accountManager: {
    prefix: 'account-manager',
    role: 'account_manager',
    departmentKey: 'account_management',
    allowedDepartments: ['account_management'],
    allowedRoles: ['account_manager'],
    title: 'Account Manager Portal',
    accent: '#a78bfa',
    nav: [
      ['Dashboard', '/account-manager/dashboard'],
      ['My Tasks', '/account-manager/tasks'],
      ['Account Manager Team', '/account-manager/team'],
      ['Published Packages', '/account-manager/packages'],
      ['My Clients / Events', '/account-manager/clients-events'],
      ['Event Media', '/account-manager/event-media'],
      ['Studies / Proposals', '/account-manager/studies'],
      ['Comments', '/account-manager/comments'],
      ['Request from Studio', '/account-manager/studio-requests'],
      ['Upload Photographer Images', '/account-manager/photographer-uploads'],
      ['Photographer Tasks', '/account-manager/photographer-tasks'],
      ['My Requests', '/account-manager/requests'],
      ['Photo Update Requests', '/account-manager/photo-updates']
    ],
    pages: {
      dashboard: 'Account Manager Dashboard',
      tasks: 'My Tasks',
      team: 'Account Manager Team',
      packages: 'Published Packages',
      'clients-events': 'My Clients / Events',
      'event-media': 'Event Media',
      studies: 'Studies / Proposals',
      comments: 'Comments',
      'studio-requests': 'Request from Studio',
      'photographer-uploads': 'Upload Photographer Images',
      'photographer-tasks': 'Photographer Tasks',
      requests: 'My Requests',
      'photo-updates': 'Photo Update Requests'
    }
  },
  accountManagerAdmin: {
    prefix: 'account-manager-admin',
    role: 'account_manager_admin',
    departmentKey: 'account_management',
    allowedDepartments: ['account_management'],
    allowedRoles: ['account_manager_admin'],
    title: 'Account Manager Admin Portal',
    accent: '#fb7185',
    nav: [
      ['Dashboard', '/account-manager-admin/dashboard'],
      ['Account Manager Team', '/account-manager-admin/team'],
      ['Team Tasks', '/account-manager-admin/tasks'],
      ['Assign Account Manager Task', '/account-manager-admin/assign-task'],
      ['Photographer Tasks', '/account-manager-admin/photographer-tasks'],
      ['Client / Event Overview', '/account-manager-admin/clients-events'],
      ['Pending Photo Updates', '/account-manager-admin/pending-photo-updates'],
      ['Approval History', '/account-manager-admin/approval-history'],
      ['Team Activity Logs', '/account-manager-admin/logs']
    ],
    pages: {
      dashboard: 'Account Manager Admin Dashboard',
      team: 'Account Manager Team',
      tasks: 'Team Tasks',
      'assign-task': 'Assign Account Manager Task',
      'photographer-tasks': 'Photographer Tasks',
      'clients-events': 'Client / Event Overview',
      'pending-photo-updates': 'Pending Photo Updates',
      'approval-history': 'Approval History',
      logs: 'Team Activity Logs'
    }
  }
};

export const accountManagementResourceEndpoints = {
  'accountManager:tasks': 'account-manager/tasks',
  'accountManager:team': 'account-manager/team',
  'accountManager:packages': 'account-manager/packages',
  'accountManager:clients-events': 'account-manager/events',
  'accountManager:event-media': 'account-manager/events/event-001/media',
  'accountManager:studies': 'account-manager/studies',
  'accountManagerAdmin:team': 'account-manager-admin/team',
  'accountManagerAdmin:tasks': 'account-manager-admin/tasks',
  'accountManagerAdmin:pending-photo-updates': 'account-manager-admin/photo-update-requests',
  'accountManagerAdmin:approval-history': 'account-manager-admin/approval-history',
  'accountManagerAdmin:logs': 'account-manager-admin/activity-logs'
};

export const accountManagementPagePermissions = {
  'accountManager:tasks': 'tasks.view_assigned',
  'accountManager:team': 'tasks.view_assigned',
  'accountManager:packages': 'media.view_assigned',
  'accountManagerAdmin:assign-task': 'tasks.assign_account_manager',
  'photographer-tasks': 'tasks.assign_photographer',
  'photo-updates': 'photo_updates.request',
  'pending-photo-updates': 'photo_updates.approve',
  'studio-requests': 'requests.create_studio',
  'photographer-uploads': 'media.upload_photographer'
};
