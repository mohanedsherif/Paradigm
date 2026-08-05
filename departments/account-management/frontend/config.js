const item = (id, label, route, permission, options = {}) => ({
  id,
  label,
  labelKey: `accountManager.navigation.${id}`,
  icon: options.icon || id,
  route,
  routeMatcher: (pathname) => pathname === route || pathname.startsWith(`${route}/`),
  permission,
  badge: options.badge || null,
  priority: options.priority || 0,
  hidden: Boolean(options.hidden),
});

const omiNavigationEnabled = import.meta.env?.VITE_OMI_ENABLED === 'true';

export const accountManagerNavigation = [
  ...(omiNavigationEnabled ? [{
    id: 'aiAssistant', label: 'AI Assistant', labelKey: 'accountManager.groups.aiAssistant', items: [
      item('aiMeetings', 'Meetings', '/account-manager/ai-assistant/meetings', 'account_manager.meetings.view', { icon: 'spark' }),
      item('aiReview', 'Meeting Review', '/account-manager/ai-assistant/review', 'account_manager.meetings.review', { icon: 'eye' }),
      item('clientKnowledge', 'Client Knowledge', '/account-manager/ai-assistant/client-knowledge', 'account_manager.meetings.view', { icon: 'note' }),
      item('omiConnection', 'Omi Connection', '/account-manager/ai-assistant/connection', 'account_manager.omi.connect', { icon: 'plug' }),
    ]
  }] : []),
  {
    id: 'overview', label: 'Overview', labelKey: 'accountManager.groups.overview', items: [
      item('dashboard', 'Dashboard', '/account-manager/dashboard', 'account_manager.dashboard.view', { icon: 'dashboard' }),
      item('tasks', 'My Tasks', '/account-manager/tasks', 'account_manager.tasks.view', { icon: 'tasks', badge: { keys: ['activeTasks'], urgentKeys: ['overdueTasks'], labelKey: 'accountManager.badges.tasks' } }),
      item('calendar', 'Calendar', '/account-manager/calendar', 'calendar.read', { icon: 'calendar' }),
    ]
  },
  {
    id: 'clientsEvents', label: 'Clients & Events', labelKey: 'accountManager.groups.clientsEvents', items: [
      item('clientsEvents', 'Clients & Events', '/account-manager/clients', 'account_manager.clients.view_assigned', { icon: 'clients' }),
      item('eventMedia', 'Event Media', '/account-manager/media', 'account_manager.media.view_published', { icon: 'media' }),
    ]
  },
  {
    id: 'studioDelivery', label: 'Studio Delivery', labelKey: 'accountManager.groups.studioDelivery', items: [
      item('packages', 'Published Packages', '/account-manager/packages', 'account_manager.packages.view', { icon: 'packages', badge: { keys: ['packagesWaitingReview'], labelKey: 'accountManager.badges.packages' } }),
      item('studioRequests', 'Studio Requests', '/account-manager/studio-requests', 'account_manager.studio_requests.view_own', { icon: 'requests', badge: { keys: ['studioRequestsNeedInfo'], urgentKeys: ['studioRequestsNeedInfo'], labelKey: 'accountManager.badges.studioRequests' } }),
      item('photoUpdates', 'Photo Update Requests', '/account-manager/photo-updates', 'account_manager.photo_updates.view_own', { icon: 'updates', badge: { keys: ['openPhotoUpdates'], urgentKeys: ['photoUpdatesWaitingConfirmation'], labelKey: 'accountManager.badges.photoUpdates' } }),
      item('feedback', 'Feedback', '/account-manager/feedback', 'account_manager.feedback.create', { icon: 'feedback' }),
    ]
  },
  {
    id: 'photography', label: 'Photography', labelKey: 'accountManager.groups.photography', items: [
      item('photographerUploads', 'Upload Images', '/account-manager/photography/upload-activity', 'account_manager.photographer_tasks.manage', { icon: 'upload' }),
      item('photographerTasks', 'Photographer Tasks', '/account-manager/photography/tasks', 'account_manager.photographer_tasks.manage', { icon: 'camera' }),
    ]
  },
  {
    id: 'commercial', label: 'Commercial', labelKey: 'accountManager.groups.commercial', items: [
      item('proposals', 'Studies & Proposals', '/account-manager/proposals', 'account_manager.proposals.manage', { icon: 'proposals' }),
    ]
  },
  {
    id: 'tracking', label: 'Tracking', labelKey: 'accountManager.groups.tracking', items: [
      item('requests', 'My Requests', '/account-manager/requests', 'account_manager.studio_requests.view_own', { icon: 'requests', badge: { keys: ['unreadRequestActivity'], labelKey: 'accountManager.badges.requests' } }),
      item('notifications', 'Notifications', '/account-manager/notifications', null, { icon: 'notifications', badge: { keys: ['unreadNotifications'], labelKey: 'accountManager.badges.notifications' } }),
    ]
  },
  {
    id: 'management', label: 'Management', labelKey: 'accountManager.groups.management', items: [
      item('team', 'Account Manager Team', '/account-manager/team', 'account_manager.team.view', { icon: 'team' }),
    ]
  },
];

export const accountManagerNavigationItems = accountManagerNavigation.flatMap((section) => section.items);

export function findActiveAccountManagerNavigation(pathname, items = accountManagerNavigationItems) {
  return [...items]
    .sort((left, right) => right.route.length - left.route.length)
    .find((navItem) => navItem.routeMatcher(pathname)) || null;
}

export const accountManagerNavigationBadges = {
  '/account-manager/tasks': ['activeTasks', 'overdueTasks'],
  '/account-manager/packages': ['newPublishedPackages', 'packagesWaitingReview'],
  '/account-manager/studio-requests': ['activeStudioRequests', 'studioRequestsNeedInfo'],
  '/account-manager/photo-updates': ['openPhotoUpdates', 'photoUpdatesWaitingConfirmation'],
  '/account-manager/feedback': ['unresolvedFeedback', 'newStudioResponses'],
  '/account-manager/photography/tasks': ['activePhotographerTasks', 'overduePhotographerTasks'],
  '/account-manager/requests': ['unreadRequestActivity'],
  '/account-manager/notifications': ['unreadNotifications'],
};

export const accountManagerSupervisorOnlyPaths = ['/account-manager/team'];

const adminItem = (id, label, route, permission, options = {}) => ({
  id,
  label,
  labelKey: `accountManagerAdmin.navigation.${id}`,
  icon: options.icon || id,
  route,
  routeMatcher: (pathname) => pathname === route || pathname.startsWith(`${route}/`),
  permission,
  badge: options.badge || null,
  priority: options.priority || 0,
  hidden: false,
});

export const accountManagerAdminNavigation = [
  { id: 'overview', label: 'Overview', labelKey: 'accountManagerAdmin.groups.overview', items: [
    adminItem('dashboard', 'Dashboard', '/account-manager-admin/dashboard', 'account_manager_admin.dashboard.view', { icon: 'dashboard' }),
    adminItem('progress', 'Department Progress', '/account-manager-admin/progress', 'account_manager_admin.progress.view', { icon: 'trend' }),
  ] },
  { id: 'team', label: 'Team', labelKey: 'accountManagerAdmin.groups.team', items: [
    adminItem('tasks', 'Team Tasks', '/account-manager-admin/tasks', 'account_manager_admin.tasks.view_all', { icon: 'tasks', badge: { keys: ['activeTeamTasks'], urgentKeys: ['overdueTeamTasks'], labelKey: 'accountManagerAdmin.badges.teamTasks' } }),
    adminItem('team', 'Team Management', '/account-manager-admin/team', 'account_manager_admin.team.view', { icon: 'users' }),
    adminItem('assignTask', 'Assign Task', '/account-manager-admin/tasks/assign', 'account_manager_admin.tasks.create', { icon: 'user-plus' }),
    adminItem('assignments', 'Client & Event Assignments', '/account-manager-admin/assignments', 'account_manager_admin.clients.assign', { icon: 'briefcase' }),
  ] },
  { id: 'clientsEvents', label: 'Clients & Events', labelKey: 'accountManagerAdmin.groups.clientsEvents', items: [
    adminItem('clients', 'All Clients', '/account-manager-admin/clients', 'account_manager_admin.clients.view_all', { icon: 'building' }),
    adminItem('events', 'All Events', '/account-manager-admin/events', 'account_manager_admin.events.view_all', { icon: 'bolt' }),
    adminItem('eventMedia', 'Event Media', '/account-manager-admin/media', 'account_manager_admin.media.view_department', { icon: 'media' }),
  ] },
  { id: 'studioDelivery', label: 'Studio Delivery', labelKey: 'accountManagerAdmin.groups.studioDelivery', items: [
    adminItem('studioRequests', 'Studio Requests', '/account-manager-admin/studio-requests', 'account_manager_admin.studio_requests.view_all', { icon: 'inbox', badge: { keys: ['studioRequestsNeedResponse', 'urgentStudioRequests'], urgentKeys: ['urgentStudioRequests'], labelKey: 'accountManagerAdmin.badges.studioRequests' } }),
    adminItem('packages', 'Published Packages', '/account-manager-admin/packages', 'account_manager_admin.packages.view_all', { icon: 'cube', badge: { keys: ['packagesWaitingReview'], urgentKeys: ['overduePackageReviews'], labelKey: 'accountManagerAdmin.badges.packages' } }),
    adminItem('photoUpdates', 'Photo Update Requests', '/account-manager-admin/photo-updates', 'account_manager_admin.photo_updates.view_all', { icon: 'image', badge: { keys: ['openPhotoUpdates'], urgentKeys: ['photoUpdatesReadyReview'], labelKey: 'accountManagerAdmin.badges.photoUpdates' } }),
    adminItem('feedback', 'Feedback', '/account-manager-admin/feedback', 'account_manager_admin.feedback.view_all', { icon: 'feedback' }),
  ] },
  { id: 'photography', label: 'Photography', labelKey: 'accountManagerAdmin.groups.photography', items: [
    adminItem('photographerTasks', 'Photographer Tasks', '/account-manager-admin/photographer-tasks', 'account_manager_admin.photographer_tasks.view_all', { icon: 'camera', badge: { keys: ['overduePhotographerTasks', 'failedPhotographerSubmissions'], urgentKeys: ['failedPhotographerSubmissions'], labelKey: 'accountManagerAdmin.badges.photographerTasks' } }),
    adminItem('uploads', 'Upload Activity', '/account-manager-admin/uploads', 'account_manager_admin.uploads.manage', { icon: 'upload', badge: { keys: ['failedUploads'], urgentKeys: ['failedUploads'], labelKey: 'accountManagerAdmin.badges.uploads' } }),
  ] },
  { id: 'commercial', label: 'Commercial', labelKey: 'accountManagerAdmin.groups.commercial', items: [
    adminItem('proposals', 'Studies & Proposals', '/account-manager-admin/proposals', 'account_manager_admin.proposals.view_all', { icon: 'clipboard' }),
  ] },
  { id: 'management', label: 'Management', labelKey: 'accountManagerAdmin.groups.management', items: [
    adminItem('announcements', 'Announcements', '/account-manager-admin/announcements', 'account_manager_admin.announcements.create', { icon: 'megaphone', badge: { keys: ['scheduledAnnouncements'], labelKey: 'accountManagerAdmin.badges.announcements' } }),
    adminItem('reports', 'Reports', '/account-manager-admin/reports', 'account_manager_admin.reports.view', { icon: 'bars' }),
    adminItem('activity', 'Activity Logs', '/account-manager-admin/activity', 'account_manager_admin.activity.view', { icon: 'pulse' }),
    adminItem('notifications', 'Notifications', '/account-manager-admin/notifications', 'account_manager_admin.notifications.view', { icon: 'bell', badge: { keys: ['unreadNotifications'], labelKey: 'accountManagerAdmin.badges.notifications' } }),
  ] },
];

export const accountManagementDepartmentConfigs = {
  accountManager: {
    prefix: 'account-manager',
    role: 'account_manager',
    departmentKey: 'account_management',
    allowedDepartments: ['account_management'],
    allowedRoles: ['account_manager', 'account_manager_admin'],
    title: 'Account Manager Portal',
    titleKey: 'accountManager.portalTitle',
    accent: '#a78bfa',
    navigationSummaryEndpoint: 'account-manager/navigation-summary',
    nav: accountManagerNavigation,
    pages: {
      dashboard: 'Account Manager Dashboard',
      calendar: 'Calendar',
      tasks: 'My Account Manager Tasks',
      clients: 'My Clients and Events',
      events: 'Event Workspace',
      media: 'Authorized Event Media',
      packages: 'Published Packages',
      'studio-requests': 'Requests to the Studio Department',
      'photo-updates': 'Photo Update Requests',
      feedback: 'Published Media Feedback',
      'photography/upload-activity': 'Photography Upload Studio',
      'photographer-tasks': 'Photographer Tasks',
      'photography/tasks': 'Photographer Tasks',
      proposals: 'Studies and Proposals',
      requests: 'My Requests',
      notifications: 'Notifications',
      team: 'Account Manager Team',
      'ai-assistant': 'AI Assistant',
    },
  },
  accountManagerAdmin: {
    prefix: 'account-manager-admin',
    role: 'account_manager_admin',
    departmentKey: 'account_management',
    allowedDepartments: ['account_management'],
    allowedRoles: ['account_manager_admin'],
    title: 'Account Manager Admin Portal',
    titleKey: 'accountManagerAdmin.portalTitle',
    accent: '#8b5cf6',
    navigationSummaryEndpoint: 'account-manager-admin/navigation-summary',
    nav: accountManagerAdminNavigation,
    pages: {
      dashboard: 'Account Manager Admin Dashboard',
      progress: 'Account Management Department Progress',
      calendar: 'Calendar',
      team: 'Team Management',
      tasks: 'Team Tasks',
      'tasks/assign': 'Assign Account Manager Task',
      assignments: 'Assign Clients and Events to Account Managers',
      clients: 'All Account Management Clients',
      events: 'All Account Management Events',
      media: 'Department Event Media',
      'studio-requests': 'Department Studio Request Monitoring',
      packages: 'Published Package Review Monitoring',
      'photo-updates': 'Department Photo Update Requests',
      'photographer-tasks': 'Photographer Tasks',
      uploads: 'Department Upload Activity',
      proposals: 'Department Studies and Proposals',
      announcements: 'Department Announcements',
      reports: 'Account Management Reports',
      activity: 'Department Activity Logs',
      notifications: 'Notifications',
    },
  },
};

export const accountManagementResourceEndpoints = {
  'accountManager:tasks': 'account-manager/tasks',
  'accountManager:calendar': 'account-manager/tasks',
  'accountManager:clients': 'account-manager/clients',
  'accountManager:events': 'account-manager/events',
  'accountManager:media': 'account-manager/media',
  'accountManager:packages': 'account-manager/packages',
  'accountManager:studio-requests': 'account-manager/studio-requests',
  'accountManager:feedback': 'account-manager/feedback',
  'accountManager:photo-updates': 'account-manager/photo-updates',
  'accountManager:photography/upload-activity': 'account-manager/photography/upload-activity',
  'accountManager:photography/tasks': 'account-manager/photography/tasks',
  'accountManager:photographer-tasks': 'account-manager/photographer-tasks',
  'accountManager:proposals': 'account-manager/proposals',
  'accountManager:requests': 'account-manager/requests',
  'accountManager:notifications': 'account-manager/notifications',
  'accountManager:team': 'account-manager/team',
  'accountManager:ai-assistant': 'meetings',
  'accountManagerAdmin:team': 'account-manager-admin/team',
  'accountManagerAdmin:tasks': 'account-manager-admin/tasks',
  'accountManagerAdmin:calendar': 'account-manager-admin/tasks',
  'accountManagerAdmin:progress': 'account-manager-admin/progress',
  'accountManagerAdmin:assignments': 'account-manager-admin/assignments',
  'accountManagerAdmin:clients': 'account-manager-admin/clients',
  'accountManagerAdmin:events': 'account-manager-admin/events',
  'accountManagerAdmin:media': 'account-manager-admin/media',
  'accountManagerAdmin:studio-requests': 'account-manager-admin/studio-requests',
  'accountManagerAdmin:packages': 'account-manager-admin/packages',
  'accountManagerAdmin:photo-updates': 'account-manager-admin/photo-updates',
  'accountManagerAdmin:photographer-tasks': 'account-manager-admin/photographer-tasks',
  'accountManagerAdmin:uploads': 'account-manager-admin/uploads',
  'accountManagerAdmin:proposals': 'account-manager-admin/proposals',
  'accountManagerAdmin:announcements': 'account-manager-admin/announcements',
  'accountManagerAdmin:reports': 'account-manager-admin/reports',
  'accountManagerAdmin:activity': 'account-manager-admin/activity',
  'accountManagerAdmin:pending-photo-updates': 'account-manager-admin/photo-update-requests',
  'accountManagerAdmin:approval-history': 'account-manager-admin/approval-history',
  'accountManagerAdmin:logs': 'account-manager-admin/activity-logs',
};

export const accountManagementPagePermissions = {
  'accountManager:dashboard': 'account_manager.dashboard.view',
  'accountManager:tasks': 'account_manager.tasks.view',
  'accountManager:calendar': 'account_manager.tasks.view',
  'accountManager:clients': 'account_manager.clients.view_assigned',
  'accountManager:events': 'account_manager.events.view_assigned',
  'accountManager:media': 'account_manager.media.view_published',
  'accountManagerAdmin:media': 'account_manager_admin.media.view_department',
  'accountManager:packages': 'account_manager.packages.view',
  'accountManager:studio-requests': 'account_manager.studio_requests.view_own',
  'accountManager:feedback': 'account_manager.feedback.create',
  'accountManager:photo-updates': 'account_manager.photo_updates.view_own',
  'accountManager:photographer-uploads': 'account_manager.photographer_uploads.create',
  'accountManager:photography/upload-activity': 'account_manager.photographer_tasks.manage',
  'accountManager:photography/tasks': 'account_manager.photographer_tasks.manage',
  'accountManager:photographer-tasks': 'account_manager.photographer_tasks.manage',
  'accountManager:proposals': 'account_manager.proposals.manage',
  'accountManager:requests': 'account_manager.requests.view_own',
  'accountManager:notifications': 'account_manager.notifications.view',
  'accountManager:team': 'account_manager.team.view',
  'accountManager:ai-assistant': 'account_manager.meetings.view',
  'accountManagerAdmin:assign-task': 'tasks.assign_account_manager',
  'accountManagerAdmin:dashboard': 'account_manager_admin.dashboard.view',
  'accountManagerAdmin:progress': 'account_manager_admin.progress.view',
  'accountManagerAdmin:tasks': 'account_manager_admin.tasks.view_all',
  'accountManagerAdmin:calendar': 'account_manager_admin.tasks.view_all',
  'accountManagerAdmin:tasks/assign': 'account_manager_admin.tasks.create',
  'accountManagerAdmin:team': 'account_manager_admin.team.view',
  'accountManagerAdmin:assignments': 'account_manager_admin.clients.assign',
  'accountManagerAdmin:clients': 'account_manager_admin.clients.view_all',
  'accountManagerAdmin:events': 'account_manager_admin.events.view_all',
  'accountManagerAdmin:studio-requests': 'account_manager_admin.studio_requests.view_all',
  'accountManagerAdmin:packages': 'account_manager_admin.packages.view_all',
  'accountManagerAdmin:photo-updates': 'account_manager_admin.photo_updates.view_all',
  'accountManagerAdmin:photographer-tasks': 'account_manager_admin.photographer_tasks.view_all',
  'accountManagerAdmin:uploads': 'account_manager_admin.uploads.manage',
  'accountManagerAdmin:proposals': 'account_manager_admin.proposals.view_all',
  'accountManagerAdmin:announcements': 'account_manager_admin.announcements.create',
  'accountManagerAdmin:reports': 'account_manager_admin.reports.view',
  'accountManagerAdmin:activity': 'account_manager_admin.activity.view',
  'accountManagerAdmin:notifications': 'account_manager_admin.notifications.view',
  'pending-photo-updates': 'photo_updates.approve',
};
