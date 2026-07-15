export default {
  meta: { title: 'Paradigm Workspace' },
  common: {
    notAvailable: '—',
    loadingWorkspace: 'Loading workspace…',
    yes: 'Yes', no: 'No'
  },
  access: {
    checking: 'Checking access…', loadingPortal: 'Loading portal…',
    unauthorized: 'Unauthorized',
    unauthorizedMessage: 'You do not have permission to access this page.',
    goToDashboard: 'Go to my dashboard',
    sessionExpired: 'Session expired',
    sessionExpiredMessage: 'Your session has ended. Please sign in again.',
    goToSignIn: 'Go to sign in',
    permissionRequired: 'Permission required',
    permissionMessage: 'This page requires <technical>{{permission}}</technical>.'
  },
  empty: {
    defaultTitle: 'Nothing here yet',
    defaultMessage: 'New activity will appear here when it is available.'
  },
  apiErrors: {
    generic: 'Something went wrong. Please try again.'
  },
  auth: {
    errors: {
      required: 'Email and password are required.',
      invalidCredentials: 'Invalid email or password.',
      tooManyAttempts: 'Too many sign-in attempts. Please try again later.',
      disabled: 'This account is disabled. Contact your administrator.',
      inactiveRole: 'This account does not have an active role. Contact your administrator.'
    }
  },
  portalActions: {
    uploadMedia: 'Upload media',
    viewUploadActivity: 'View upload activity',
    openCurrentTask: 'Open current task',
    createPackage: 'Create package',
    createTicket: 'Create ticket'
  },
  navigation: {
    sections: {
      Navigation: 'Navigation',
      Workspace: 'Workspace',
      Media_workflow: 'Media workflow',
      Activity: 'Activity',
      Storage: 'Storage',
      Overview: 'Overview',
      Team: 'Team',
      Media_Workflow: 'Media workflow',
      Communication: 'Communication',
      Operations: 'Operations'
    }
  },
  portals: {
    studio: {
      title: 'Studio Portal', breadcrumb: 'Studio',
      nav: { dashboard: 'Dashboard', tasks: 'My Tasks', media: 'Media Library', publish: 'Publish', uploads: 'Upload Activity', notifications: 'Notifications', archive: 'Archive', trash: 'Trash' },
      pages: { dashboard: 'Studio Dashboard', tasks: 'My Tasks', media: 'Media Library', publish: 'Publish to Account Manager', uploads: 'Upload Activity', notifications: 'Notifications', archive: 'Archive', trash: 'Trash' }
    },
    studioAdmin: {
      title: 'Studio Manager Portal', breadcrumb: 'Studio management',
      nav: { dashboard: 'Dashboard', progress: 'Studio Progress', events: 'Events', tasks: 'Team Tasks', team: 'Team Management', tasks_assign: 'Assign Task', media: 'Media Library', reviews: 'Review Queue', pr_approvals: 'PR Approvals', publications: 'Publish Packages', tickets: 'Tickets', announcements: 'Announcements', uploads: 'Upload Activity', onedrive_status: 'OneDrive Status', activity: 'Activity Logs' },
      pages: { dashboard: 'Studio Manager Dashboard', events: 'Studio Event Management', tasks: 'Studio Team Tasks', team: 'Studio Team Management', tickets: 'Tickets', tasks_assign: 'Assign Studio Task', media: 'Studio Media Library', progress: 'Studio Progress', reviews: 'Media and Package Review Queue', pr_approvals: 'PR Package Approvals', publications: 'Publish Studio Packages', announcements: 'Studio Announcements', uploads: 'Studio Upload Activity', storage: 'OneDrive Storage and Synchronization', onedrive_status: 'OneDrive Storage and Synchronization', activity: 'Studio Activity Logs' }
    },
    manager: {
      title: 'Manager Portal', breadcrumb: 'Management',
      nav: { dashboard: 'Dashboard', departments: 'Departments Overview', tasks: 'All Tasks', assign_task: 'Assign Task', progress: 'Task Progress', media: 'Media Overview', reports: 'Reports', activity: 'Department Activity' },
      pages: { dashboard: 'Manager Dashboard', departments: 'Departments Overview', tasks: 'All Tasks', assign_task: 'Assign Task', progress: 'Task Progress', media: 'Media Overview', reports: 'Reports', activity: 'Department Activity' }
    },
    marketing: {
      title: 'Marketing Portal', breadcrumb: 'Marketing',
      nav: { dashboard: 'Dashboard', media: 'Marketing Media Library', upload: 'Upload Marketing Media', metadata: 'Edit Metadata', pr_material: 'PR Material', studio_requests: 'Studio Requests', tasks: 'My Tasks', comments: 'Comments', published: 'Published Assets' },
      pages: { dashboard: 'Marketing Dashboard', media: 'Marketing Media Library', upload: 'Upload Marketing Media', metadata: 'Edit Metadata', pr_material: 'PR Material', studio_requests: 'Studio Requests', tasks: 'My Tasks', comments: 'Comments', published: 'Published Assets' }
    },
    accountManager: {
      title: 'Account Manager Portal', breadcrumb: 'Account management',
      nav: { dashboard: 'Dashboard', tasks: 'My Tasks', team: 'Account Manager Team', packages: 'Published Packages', clients_events: 'My Clients / Events', event_media: 'Event Media', studies: 'Studies / Proposals', comments: 'Comments', studio_requests: 'Request from Studio', photographer_uploads: 'Upload Photographer Images', photographer_tasks: 'Photographer Tasks', requests: 'My Requests', photo_updates: 'Photo Update Requests' },
      pages: { dashboard: 'Account Manager Dashboard', tasks: 'My Tasks', team: 'Account Manager Team', packages: 'Published Packages', clients_events: 'My Clients / Events', event_media: 'Event Media', studies: 'Studies / Proposals', comments: 'Comments', studio_requests: 'Request from Studio', photographer_uploads: 'Upload Photographer Images', photographer_tasks: 'Photographer Tasks', requests: 'My Requests', photo_updates: 'Photo Update Requests' }
    },
    accountManagerAdmin: {
      title: 'Account Manager Admin Portal', breadcrumb: 'Account management administration',
      nav: { dashboard: 'Dashboard', team: 'Account Manager Team', tasks: 'Team Tasks', assign_task: 'Assign Account Manager Task', photographer_tasks: 'Photographer Tasks', clients_events: 'Client / Event Overview', pending_photo_updates: 'Pending Photo Updates', approval_history: 'Approval History', logs: 'Team Activity Logs' },
      pages: { dashboard: 'Account Manager Admin Dashboard', team: 'Account Manager Team', tasks: 'Team Tasks', assign_task: 'Assign Account Manager Task', photographer_tasks: 'Photographer Tasks', clients_events: 'Client / Event Overview', pending_photo_updates: 'Pending Photo Updates', approval_history: 'Approval History', logs: 'Team Activity Logs' }
    },
    admin: {
      title: 'Super Admin / IT Portal', breadcrumb: 'Administration',
      nav: { dashboard: 'Dashboard', users: 'User Management', tasks: 'Task Management', roles: 'Role Management', permissions: 'Permission Management', departments: 'Department Management', security: 'Security Settings', '2fa': '2FA Settings', password_policy: 'Password Policy', notifications: 'Notification Settings', email_templates: 'Email Templates', microsoft: 'Microsoft Integration', system_logs: 'System Logs', configuration: 'System Configuration' },
      pages: { dashboard: 'Admin Dashboard', users: 'User Management', tasks: 'Task Management', roles: 'Role Management', permissions: 'Permission Management', departments: 'Department Management', security: 'Security Settings', '2fa': '2FA Settings', password_policy: 'Password Policy', notifications: 'Notification Settings', email_templates: 'Email Templates', microsoft: 'Microsoft Integration', system_logs: 'System Logs', configuration: 'System Configuration' }
    }
  },
  dashboard: {
    centralizedData: 'Centralized data view',
    goToPage: 'Go straight to {{page}} and continue work.',
    studioMediaDescription: 'Go straight to the Studio media library and continue work.',
    studioAdminTitles: { teamTasks: 'Team Tasks', assignTask: 'Assign Task', reassignTasks: 'Reassign Tasks', mediaLibrary: 'Media Library' }
  },
  oneDrive: {
    microsoftGraph: 'Microsoft Graph', label: 'OneDrive', connection: 'OneDrive Connection',
    connectedSuccess: 'OneDrive connected successfully.', connectionFailed: 'OneDrive connection failed. Please try again.', disconnected: 'OneDrive disconnected.',
    readyToSync: 'Connected and ready to sync', notConnected: 'Not connected yet', microsoftAccount: 'Microsoft account',
    linkedAccount: '{{account}} is linked to {{drive}}.', connectDescription: 'Connect OneDrive from this dashboard so the server can securely store the authorization and start file synchronization.',
    account: 'Account', connectedAccount: 'Connected account', drive: 'Drive', adminOnly: 'Only a Super Admin account can connect or disconnect OneDrive from this app.',
    disconnecting: 'Disconnecting…', disconnect: 'Disconnect OneDrive', connecting: 'Connecting…', connect: 'Connect OneDrive'
  },
  resource: {
    loading: 'Loading {{title}}…', dataError: 'Access or data error', noRecords: 'No records yet',
    populateFrom: '{{title}} will populate from <technical>{{endpoint}}</technical>.',
    workspaceDescription: 'This role-specific workspace is isolated under <technical>{{path}}</technical>. Its action API is protected on the server and ready for the next workflow form.'
  },
  fields: {
    value: 'Value', id: 'ID', key: 'Key', title: 'Title', name: 'Name', email: 'Email', username: 'Username', firstName: 'First name', lastName: 'Last name', phone: 'Phone', status: 'Status', priority: 'Priority', role: 'Role', department: 'Department', departments: 'Departments', tasks: 'Tasks', media: 'Media', description: 'Description', dueDate: 'Due date', deadline: 'Deadline', createdAt: 'Created at', updatedAt: 'Updated at', occurredAt: 'Occurred at', type: 'Type', count: 'Count', label: 'Label', project: 'Project', folderId: 'Folder ID', clientId: 'Client ID', eventId: 'Event ID', clientName: 'Client', eventName: 'Event', lead: 'Lead', location: 'Location', date: 'Date', assigneeRole: 'Assignee role', assigneeUserId: 'Assignee ID', createdByUserId: 'Created by', actorUserId: 'Actor ID', assignedClients: 'Assigned clients', assignedEvents: 'Assigned events', disabled: 'Disabled', category: 'Category', tags: 'Tags', featured: 'Featured', action: 'Action', resource: 'Resource', detail: 'Details', version: 'Version', items: 'Items', totalAssets: 'Total assets'
  },
  statusBadge: { apiConnection: 'API connection' },
  connectionStatus: { ONLINE: 'Online', OFFLINE: 'Offline', CHECKING: 'Checking…', CONNECTED: 'Connected', DISCONNECTED: 'Disconnected' },
  status: { OPEN: 'Open', IN_PROGRESS: 'In progress', COMPLETED: 'Completed', CLOSED: 'Closed', PENDING: 'Pending', ACTIVE: 'Active', INACTIVE: 'Inactive', ONLINE: 'Online', OFFLINE: 'Offline' },
  priority: { LOW: 'Low', NORMAL: 'Normal', MEDIUM: 'Medium', HIGH: 'High', IMPORTANT: 'Important', URGENT: 'Urgent', CRITICAL: 'Critical' },
  role: { STUDIO: 'Studio', STUDIO_ADMIN: 'Studio Admin', MANAGER: 'Manager', MARKETING: 'Marketing', ACCOUNT_MANAGER: 'Account Manager', ACCOUNT_MANAGER_ADMIN: 'Account Manager Admin', SUPER_ADMIN: 'Super Admin / IT' },
  roles: { studio: 'Studio', studio_admin: 'Studio Admin', manager: 'Manager', marketing: 'Marketing', account_manager: 'Account Manager', account_manager_admin: 'Account Manager Admin', super_admin: 'Super Admin / IT', unknown: 'Unknown role' },
  department: { STUDIO: 'Studio', MANAGEMENT: 'Management', MARKETING: 'Marketing', ACCOUNT_MANAGEMENT: 'Account Management', IT: 'IT' },
  notifications: { openPanel: 'Open notifications' }
};
