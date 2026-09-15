export default {
  admin: {
    common: {
      superAdminControls: 'Super Admin Controls',
      actions: 'Actions',
      actionFailed: 'Action failed',
      cancel: 'Cancel',
      close: 'Close',
      dismiss: 'Dismiss',
      retry: 'Retry',
      saving: 'Saving…',
      updatedBy: 'Updated by: {{name}}',
      updatedByLabel: 'Updated by',
      notAvailable: '—'
    },
    enums: {
      priorities: { low: 'Low', medium: 'Medium', high: 'High' },
      statuses: {
        open: 'Open',
        in_progress: 'In progress',
        completed: 'Completed',
        active: 'Active',
        disabled: 'Disabled'
      },
      roles: {
        studio: 'Studio',
        studio_admin: 'Studio Admin',
        manager: 'Manager',
        account_manager: 'Account Manager',
        account_manager_admin: 'Account Manager Admin',
        super_admin: 'Super Admin / IT'
      },
      departments: {
        studio: 'Studio',
        management: 'Management',
        account_management: 'Account Management',
        it: 'IT'
      },
      portals: {
        admin: 'Admin',
        studio: 'Studio',
        studio_admin: 'Studio Admin',
        manager: 'Manager',
        account_manager: 'Account Manager',
        account_manager_admin: 'Account Manager Admin'
      }
    },
    tasks: {
      title: 'Task Management',
      eyebrow: 'Admin Workflow',
      loading: 'Loading task management',
      loadError: 'Unable to load task management',
      errors: {
        load: 'Task management could not be loaded. Please try again.',
        save: 'The task could not be saved. Please review the form and try again.',
        employeeNotFound: 'The selected employee could not be found.',
        employeeDisabled: 'The selected employee is disabled and cannot receive tasks.',
        assigneeRequired: 'Choose an employee for this task.',
        taskNotFound: 'The selected task could not be found.'
      },
      noEmployees: {
        title: 'No employees available',
        message: 'Create an active employee account first, then you can assign tasks here.'
      },
      stats: {
        total: 'Total tasks',
        open: 'Open',
        inProgress: 'In progress',
        completed: 'Completed',
        summary: 'Task management summary'
      },
      form: {
        createEyebrow: 'Create New Task',
        editEyebrow: 'Edit Existing Task',
        assignHeading: 'Assign task to employee',
        updateHeading: 'Update or reassign task',
        cancelEdit: 'Cancel Edit',
        title: 'Task title',
        assignee: 'Assign to',
        selectEmployee: 'Select employee',
        employeeOption: '{{name}} ({{role}})',
        priority: 'Priority',
        status: 'Status',
        dueDate: 'Due date',
        departmentRole: 'Department / role',
        departmentRoleValue: '{{department}} / {{role}}',
        description: 'Task description',
        descriptionPlaceholder: 'Describe what the employee needs to do, deliver, or review.',
        saveTask: 'Save Task',
        assignTask: 'Assign Task'
      },
      messages: {
        updated: 'Task updated and reassigned successfully.',
        assigned: 'Task assigned successfully.'
      },
      list: {
        eyebrow: 'Assigned Tasks',
        title: 'All employee tasks',
        emptyTitle: 'No tasks assigned yet',
        emptyMessage: 'Use the form above to create the first employee task.',
        noDescription: 'No description provided.',
        unassigned: 'Unassigned',
        system: 'System',
        editReassign: 'Edit / Reassign',
        columns: {
          task: 'Task',
          employee: 'Employee',
          department: 'Department',
          status: 'Status',
          priority: 'Priority',
          due: 'Due',
          createdBy: 'Created By',
          actions: 'Actions'
        }
      }
    },
    microsoft: {
      title: 'Microsoft Integration',
      eyebrow: 'Microsoft Graph',
      loading: 'Loading Microsoft integration',
      loadError: 'Unable to load Microsoft integration',
      summary: 'Microsoft integration summary',
      saved: 'Microsoft settings saved successfully.',
      errors: {
        load: 'Microsoft integration settings could not be loaded. Please try again.',
        save: 'Microsoft integration settings could not be saved. Check the values and try again.'
      },
      status: { ready: 'Ready', needsSetup: 'Needs setup', saved: 'Saved', missing: 'Missing' },
      checks: {
        oneDrive: 'OneDrive config',
        taskEmail: 'Task email config',
        clientSecret: 'Stored client secret'
      },
      guidance: {
        website: 'Store Azure values from the website instead of editing the environment file.',
        database: 'These settings are saved in the local app database under app_settings.',
        email: 'New task assignments use this configuration for Microsoft email delivery.'
      },
      missingFields: 'Missing setup fields',
      missingFieldNames: {
        clientId: 'Azure Client ID',
        tenantId: 'Azure Tenant ID',
        clientSecret: 'Client Secret',
        redirectUri: 'Redirect URI',
        graphBaseUrl: 'Graph Base URL',
        scopes: 'Delegated Scopes',
        mailSender: 'Mail Sender'
      },
      form: {
        eyebrow: 'Azure App Settings',
        title: 'Configure Microsoft Graph from the website',
        clientId: 'Azure Client ID',
        tenantId: 'Azure Tenant ID',
        clientSecret: 'Client Secret',
        mailSender: 'Mail Sender',
        redirectUri: 'Redirect URI',
        graphBaseUrl: 'Graph Base URL',
        scopes: 'Delegated Scopes',
        secretSavedPlaceholder: 'Saved. Enter a new value only to replace it.',
        secretPlaceholder: 'Paste the Azure client secret',
        save: 'Save Microsoft Settings'
      }
    },
    permissionCatalog: {
      modules: {
        media: 'Media', tasks: 'Tasks', users: 'Users', roles: 'Roles', permissions: 'Permissions',
        departments: 'Departments', clients: 'Clients', events: 'Events', studies: 'Studies',
        requests: 'Requests', reports: 'Reports', logs: 'Logs', security: 'Security',
        integrations: 'Integrations', notifications: 'Notifications', emailTemplates: 'Email Templates',
        approvals: 'Approvals', photoUpdates: 'Photo Updates', accountManagement: 'Account Management',
        comments: 'Comments', notes: 'Notes', system: 'System', systemSettings: 'System Settings', other: 'Other'
      },
      descriptions: {
        media: {
          upload: 'Upload source files into the studio workspace.',
          upload_photographer: 'Upload photographer-delivered assets for assigned accounts.',
          view_studio: 'Browse studio-owned media items.',
          view_assigned: 'Browse media linked to assigned clients and events.',
          view_all_departments: 'Browse media across every department workspace.',
          edit: 'Edit studio asset metadata and organization.',
          prepare_pr: 'Prepare polished media packages for publishing or review.',
          publish_to_account_manager: 'Release approved media to account managers.',
          review_ready: 'Review ready-for-approval media batches.'
        },
        tasks: {
          create: 'Create new operational tasks.', view_all: 'View task queues across the organization.',
          view_assigned: 'View tasks assigned to the current user or role.', view_studio_team: 'View the studio team task board.',
          view_account_team: 'View the account management team task board.', assign_any_department: 'Assign work into any department queue.',
          assign_studio: 'Assign tasks specifically to the studio team.', assign_account_manager: 'Assign tasks to account management users.',
          assign_photographer: 'Assign work to photographers.', reassign_studio: 'Reassign existing studio tasks.',
          update_status: 'Change task progress and completion state.'
        },
        users: { create: 'Create new user accounts.', edit: 'Edit user account details and access.', delete: 'Delete user accounts from the system.' },
        roles: { manage: 'Create, edit, duplicate, and remove roles.' },
        permissions: { manage: 'Review and change permission assignments.' },
        departments: { manage: 'Manage departments and ownership metadata.' },
        clients: { view_assigned: 'View assigned client records.' },
        events: { view_assigned: 'View assigned event records.' },
        studies: { view: 'Open study/project records.', comment: 'Comment on study/project records.' },
        requests: { create_studio: 'Submit work requests to the studio.' },
        reports: { view: 'View management reporting.' },
        logs: {
          view_all: 'View organization-wide audit and system logs.', view_studio: 'View studio audit activity.',
          view_high_level: 'View executive/high-level operational logs.', view_account_management: 'View account management audit activity.'
        },
        security: { manage: 'Manage authentication and security policies.' },
        integrations: { manage: 'Configure third-party integrations and secrets.' },
        notifications: { manage: 'Manage notification settings and delivery rules.' },
        email_templates: { manage: 'Manage outbound email templates.' },
        system: { configure: 'Change global application configuration.' },
        approvals: { view_history: 'Review historical approval decisions.' },
        photo_updates: {
          request: 'Request media/photo updates.', approve: 'Approve media/photo update requests.', reject: 'Reject media/photo update requests.'
        },
        account_manager_credentials: { disable_if_allowed: 'Disable account manager credentials when policy permits.' },
        comments: { create: 'Create cross-team comments.' },
        notes: { create_internal: 'Create internal notes that are not client-facing.' },
        wildcard: 'Unrestricted access to every current and future permission.',
        fallback: 'Allows access through this permission.'
      }
    },
    permissions: {
      title: 'Permission Management',
      eyebrow: 'Super Admin Controls',
      description: 'Audit every permission rule, see which roles receive it directly or through inheritance, and adjust direct access without leaving the portal.',
      stats: {
        summary: 'Permission management summary', rules: 'Permission Rules', modules: 'Modules',
        fullAccessRoles: 'Roles With Full Access', unassigned: 'Unassigned Rules', critical: 'Critical Rules'
      },
      filters: {
        search: 'Search permissions', searchPlaceholder: 'Search by key, description, or module', module: 'Module',
        coverage: 'Coverage', sensitivity: 'Sensitivity', roleScope: 'Role scope',
        allModules: 'All modules', allCoverage: 'All coverage', assigned: 'Assigned', unassigned: 'Unassigned', inheritedOnly: 'Inherited only',
        allSensitivities: 'All sensitivities', critical: 'Critical', elevated: 'Elevated', standard: 'Standard',
        allRoles: 'All roles', systemRoles: 'System roles', customRoles: 'Custom roles'
      },
      sensitivity: { critical: 'Critical', elevated: 'Elevated', standard: 'Standard' },
      coverage: { noRoles: 'No roles assigned' },
      roleCount_zero: 'No roles',
      roleCount_one: '{{formattedCount}} role',
      roleCount_two: '{{formattedCount}} roles',
      roleCount_few: '{{formattedCount}} roles',
      roleCount_many: '{{formattedCount}} roles',
      roleCount_other: '{{formattedCount}} roles',
      selection: {
        title: 'Select a permission to assign', message: 'Choose any row below to review its roles and change direct access.', clear: 'Clear selection'
      },
      table: {
        loadError: 'Unable to load permission inventory', loadErrorMessage: 'The permission inventory could not be loaded. Please try again.',
        emptyTitle: 'No permissions found', emptyMessage: 'Try clearing filters or add permission assignments to a role.',
        permission: 'Permission', module: 'Module', description: 'Description', sensitivity: 'Sensitivity',
        coverage: 'Role Coverage', actions: 'Actions', assignRoles: 'Assign roles'
      },
      editor: {
        eyebrow: 'Manage Permission Access', close: 'Close permission editor',
        currentAccess_zero: 'No roles currently have access', currentAccess_one: '{{formattedCount}} role currently has access',
        currentAccess_two: '{{formattedCount}} roles currently have access', currentAccess_few: '{{formattedCount}} roles currently have access',
        currentAccess_many: '{{formattedCount}} roles currently have access', currentAccess_other: '{{formattedCount}} roles currently have access',
        full: 'Full access', inherited: 'Inherited', direct: 'Direct', none: 'Not assigned',
        securityTitle: 'Security note',
        securityMessage: 'Inherited permissions and wildcard access are locked here because they are controlled by the parent role chain or full-access policies.',
        save: 'Save access'
      },
      security: {
        lastReviewed: 'Last reviewed: {{date}}', inheritedLocked: 'Inherited access is locked from this view',
        wildcardBypass: 'Wildcard roles automatically bypass individual toggles'
      },
      errors: { load: 'Permission data could not be loaded. Please try again.', save: 'Permission access could not be saved. Please try again.' }
    },
    roles: {
      title: 'Role Management', eyebrow: 'Super Admin Controls',
      description: 'Review system roles, audit permission coverage, and prepare custom access profiles for new workflows.',
      create: 'Create Role', copySuffix: '{{name}} Copy',
      stats: {
        summary: 'Role management summary', total: 'Total Roles', system: 'System Roles', custom: 'Custom Roles',
        permissions: 'Total Permissions', portals: 'Active Portals'
      },
      filters: {
        search: 'Search roles', searchPlaceholder: 'Search by role name, key, or portal', portal: 'Portal', type: 'Type',
        status: 'Status', module: 'Permission module', allPortals: 'All portals', allRoles: 'All roles',
        systemRoles: 'System roles', customRoles: 'Custom roles', allStatuses: 'All statuses', allModules: 'All modules'
      },
      table: {
        loadError: 'Unable to load roles', loadErrorMessage: 'Roles could not be loaded. Please try again.',
        emptyTitle: 'No roles found', emptyMessage: 'Try clearing filters or create a custom role for a new portal workflow.',
        roleName: 'Role Name', roleKey: 'Role Key', portal: 'Portal', dashboardPath: 'Dashboard Path',
        permissionCount: 'Permissions Count', systemRole: 'System Role', status: 'Status', actions: 'Actions',
        fullAccess: 'Full access', permissionCount_zero: 'No permissions', permissionCount_one: '{{formattedCount}} permission',
        permissionCount_two: '{{formattedCount}} permissions', permissionCount_few: '{{formattedCount}} permissions',
        permissionCount_many: '{{formattedCount}} permissions', permissionCount_other: '{{formattedCount}} permissions',
        coreRole: 'Core role', no: 'No'
      },
      actions: {
        view: 'View', edit: 'Edit', duplicate: 'Duplicate', permissions: 'Permissions', copyKey: 'Copy key',
        protectedTitle: 'System roles are protected', deleteTitle: 'Delete role', locked: 'Locked', delete: 'Delete'
      },
      drawer: {
        details: 'Role Details', managePermissions: 'Manage Permissions', close: 'Close role details', roleKey: 'Role key',
        portal: 'Portal', dashboardPath: 'Dashboard path', lastUpdated: 'Last updated', updatedBy: 'Updated by',
        securityTitle: 'Security note', securityMessage: 'Permission changes may affect user access immediately. Core roles can be edited by Super Admin, but not deleted.'
      },
      form: {
        edit: 'Edit Role', create: 'Create Role', newRole: 'New role', close: 'Close role form', roleName: 'Role Name',
        roleKey: 'Role Key', portal: 'Portal', dashboardPath: 'Dashboard Path', status: 'Status', systemRole: 'System role',
        checklist: 'Permissions checklist', save: 'Save role'
      },
      security: {
        lastUpdated: 'Last updated: {{date}}', coreProtected: 'Core roles cannot be deleted',
        immediate: 'Permission changes may affect access immediately'
      },
      errors: {
        load: 'Roles could not be loaded. Please try again.', save: 'The role could not be saved. Please review the form and try again.',
        delete: 'The role could not be deleted. Please try again.', keyRequired: 'Role key is required.',
        keyInvalid: 'Role keys may contain only lowercase letters, numbers, and underscores.', keyExists: 'That role key already exists.',
        notFound: 'The custom role could not be found.', protected: 'System roles are protected and cannot be deleted.'
      }
    },
    users: {
      title: 'User Management', eyebrow: 'Super Admin Controls',
      description: 'Create client, department, and IT accounts with role-based portal access.', create: 'Create Account',
      stats: {
        summary: 'User account summary', total: 'Total Accounts', active: 'Active Users', disabled: 'Disabled Users',
        superAdmins: 'Super Admins', clientScoped: 'Client-Scoped'
      },
      filters: {
        search: 'Search accounts', searchPlaceholder: 'Search name, email, username, or role', role: 'Role',
        department: 'Department', status: 'Status', allRoles: 'All roles', allDepartments: 'All departments', allStatuses: 'All statuses'
      },
      table: {
        loadError: 'Unable to load accounts', loadErrorMessage: 'Accounts could not be loaded. Please try again.',
        emptyTitle: 'No accounts found', emptyMessage: 'Try clearing filters or create a new client or team account.',
        user: 'User', email: 'Email', role: 'Role', department: 'Department', clientAccess: 'Client Access',
        status: 'Status', created: 'Created', actions: 'Actions',
        access: '{{clients}} / {{events}}', clients_zero: 'No clients', clients_one: '{{formattedCount}} client',
        clients_two: '{{formattedCount}} clients', clients_few: '{{formattedCount}} clients', clients_many: '{{formattedCount}} clients', clients_other: '{{formattedCount}} clients',
        events_zero: 'No events', events_one: '{{formattedCount}} event', events_two: '{{formattedCount}} events',
        events_few: '{{formattedCount}} events', events_many: '{{formattedCount}} events', events_other: '{{formattedCount}} events'
      },
      actions: { edit: 'Edit', enable: 'Enable', disable: 'Disable', protected: 'Protected', delete: 'Delete' },
      form: {
        edit: 'Edit Account', create: 'Create Account', newAccount: 'New client or team account', close: 'Close account form',
        firstName: 'First Name', lastName: 'Last Name', email: 'Email', username: 'Username', newPassword: 'New Password',
        temporaryPassword: 'Temporary Password', keepPasswordPlaceholder: 'Leave blank to keep the current password', role: 'Role',
        department: 'Department', initials: 'Initials', disabled: 'Account disabled', clientAccess: 'Client access', eventAccess: 'Event access',
        profileImage: 'Profile image', removeImage: 'Remove image', imageHint: 'PNG, JPG, WEBP, or GIF under 1 MB.',
        noClients: 'Client options are unavailable. You can save the account without scoped clients.',
        noEvents: 'Event options are unavailable. You can save the account without scoped events.',
        securityTitle: 'Security note', securityMessage: 'Created accounts can sign in immediately. Disable an account to block login without deleting audit history.',
        save: 'Save account', createAction: 'Create account'
      },
      security: {
        createdByAdmin: 'Super Admin creates all accounts', disabledCannotLogin: 'Disabled users cannot log in',
        passwordsHidden: 'Passwords are never shown in tables', lastAdminProtected: 'Last Super Admin is protected'
      },
      errors: {
        load: 'Accounts could not be loaded. Please try again.', save: 'The account could not be saved. Please review the form and try again.',
        update: 'The account status could not be changed. Please try again.', delete: 'The account could not be deleted. Please try again.',
        emailRequired: 'Email is required.', duplicateEmail: 'An account with this email already exists.',
        duplicateUsername: 'An account with this username already exists.', notFound: 'The user could not be found.',
        lastAdminDisable: 'The last active Super Admin cannot be disabled.', lastAdminDelete: 'The last active Super Admin cannot be deleted.'
      }
    },
    security: {
      common: { saved: 'Saved successfully.', requiredRoles: 'Required roles' },
      twoFactor: {
        title: '2FA Settings',
        eyebrow: 'Email verification',
        loading: 'Loading 2FA settings',
        loadErrorTitle: 'Unable to load 2FA settings',
        strip: { emailDelivery: 'Email code delivery', sender: 'Microsoft Graph sender', roleEnforcement: 'Role-based enforcement' },
        requireLabel: 'Require two-factor verification',
        issuerName: 'Issuer name',
        codeExpiry: 'Code expiry minutes',
        save: 'Save 2FA settings'
      },
      passwordPolicy: {
        title: 'Password Policy',
        eyebrow: 'Account security',
        loading: 'Loading password policy',
        minLength: 'Minimum length',
        tempExpiry: 'Temporary password expiry days',
        historyCount: 'Password history count',
        requireUppercase: 'Require uppercase letter',
        requireLowercase: 'Require lowercase letter',
        requireNumber: 'Require number',
        requireSymbol: 'Require symbol',
        preventEmailParts: 'Block email username in password',
        save: 'Save password policy'
      },
      notifications: {
        title: 'Notification Settings',
        eyebrow: 'Delivery rules',
        loading: 'Loading notification settings',
        fields: {
          inAppEnabled: 'In-app notifications enabled',
          emailEnabled: 'Email notifications enabled',
          taskAssignments: 'Task assignments',
          announcements: 'Announcements',
          securityAlerts: 'Security alerts',
          dailyDigest: 'Daily digest'
        },
        digestHour: 'Digest hour',
        save: 'Save notification settings'
      },
      emailTemplates: {
        title: 'Email Templates',
        eyebrow: 'Microsoft email',
        loading: 'Loading email templates',
        emptyTitle: 'No email templates',
        emptyMessage: 'Create a template from the backend defaults first.',
        template: 'Template',
        name: 'Name',
        subject: 'Subject',
        testRecipient: 'Test recipient',
        testRecipientPlaceholder: 'Leave blank to send to yourself',
        htmlBody: 'HTML body',
        textBody: 'Text body',
        variables: 'Variables',
        save: 'Save template',
        saving: 'Saving...',
        sendTest: 'Send test email',
        sending: 'Sending...',
        saved: 'Template saved.',
        testQueued: 'Test email queued.'
      }
    },
    logs: {
      eyebrow: 'Super Admin / IT',
      title: 'System Logs',
      description: 'UTC operational telemetry. Sensitive technical details are restricted to Super Admin IT.',
      metrics: {
        errorsToday: 'Errors today',
        warningsToday: 'Warnings today',
        criticalErrors: 'Critical errors',
        failedIntegrations: 'Failed integrations',
        failedBackgroundJobs: 'Failed background jobs'
      },
      security: {
        heading: 'Recent authentication & security issues',
        entry: '{{action}} · {{timestamp}}',
        none: 'No recent issues.'
      },
      filters: {
        search: 'Search logs',
        searchPlaceholder: 'Search ID, request, job, user, event, message',
        fromDate: 'From date (UTC)',
        toDate: 'To date (UTC)',
        level: 'Level',
        allLevels: 'All Levels',
        service: 'Service',
        allServices: 'All Services',
        category: 'Category',
        allCategories: 'All Categories',
        integration: 'Integration',
        allIntegrations: 'All Integrations',
        user: 'User',
        eventId: 'Event ID',
        jobId: 'Job ID',
        requestId: 'Request ID',
        statusCode: 'HTTP status',
        reset: 'Reset',
        exportJson: 'Export filtered JSON'
      },
      loading: 'Loading paginated system logs',
      loadErrorTitle: 'Unable to load logs',
      emptyTitle: 'No matching log entries',
      emptyMessage: 'Try widening the date range or removing a filter.',
      table: {
        timestamp: 'Timestamp', level: 'Level', service: 'Service', category: 'Category', action: 'Action',
        user: 'User', event: 'Event', message: 'Message', requestId: 'Request ID', status: 'Status'
      },
      userSystem: 'System',
      pagination: {
        summary: '{{total}} matching logs · page {{page}} of {{totalPages}}',
        previous: 'Previous',
        next: 'Next'
      },
      details: {
        ariaLabel: 'System log details',
        loading: 'Loading sensitive details',
        heading: '{{level}} · {{logId}}',
        timestamp: 'Timestamp', category: 'Category', service: 'Service', action: 'Action',
        user: 'User',
        userWithRole: '{{user}} ({{role}})',
        event: 'Event', task: 'Task', job: 'Job',
        requestCorrelation: 'Request / correlation',
        requestCorrelationValue: '{{requestId}} / {{correlationId}}',
        http: 'HTTP',
        worker: 'Worker', integration: 'Integration', environment: 'Environment', message: 'Message',
        sanitizedError: 'Sanitized error',
        stackTraceTitle: 'Sanitized stack trace',
        metadataTitle: 'Metadata'
      }
    },
    queue: {
      eyebrow: 'Super Admin / IT',
      title: 'Central Processing Queue',
      description: 'Cross-platform background processing health. Times shown in UTC.',
      metrics: {
        processingNow: 'Processing now',
        queued: 'Queued',
        completedToday: 'Completed today',
        failedToday: 'Failed today',
        retrying: 'Retrying',
        avgProcessing: 'Avg processing',
        activeWorkers: 'Active workers',
        unhealthyWorkers: 'Unhealthy workers'
      },
      workers: {
        heading: 'Worker health',
        none: 'No worker heartbeat has been received.',
        summary: '{{workerName}} · {{currentJobs}} active · {{completedJobs}} completed · {{failedJobs}} failed · last heartbeat {{heartbeat}}'
      },
      filters: {
        searchPlaceholder: 'Search job, event, user, task, file, correlation ID',
        allStatuses: 'All statuses',
        allQueues: 'All queues',
        jobType: 'Job type',
        createdDate: 'Created date',
        eventId: 'Event ID',
        userId: 'User ID',
        worker: 'Worker',
        failedOnly: 'Failed only',
        retryingOnly: 'Retrying only',
        reset: 'Reset'
      },
      loading: 'Loading paginated processing queue',
      loadErrorTitle: 'Unable to load processing queue',
      emptyTitle: 'No matching jobs',
      emptyMessage: 'No queue jobs match these filters.',
      table: {
        jobId: 'Job ID', jobType: 'Job Type', queue: 'Queue', relatedEvent: 'Related Event',
        requestedBy: 'Requested By', status: 'Status', progress: 'Progress', worker: 'Worker',
        attempts: 'Attempts', created: 'Created', duration: 'Duration', actions: 'Actions'
      },
      requestedBySystem: 'System',
      statusStuck: '{{status}} · STUCK',
      retry: 'Retry',
      cancel: 'Cancel',
      confirmRetry: 'Confirm: retry this failed job?',
      confirmCancel: 'Confirm: cancel this queued job?',
      pagination: {
        summary: '{{total}} jobs · page {{page}} of {{totalPages}}',
        loadingMore: 'Loading queue…',
        previous: 'Previous',
        next: 'Next',
        loadingEllipsis: 'Loading…'
      },
      details: {
        loading: 'Loading job details',
        status: 'Status', queue: 'Queue', type: 'Type', created: 'Created', scheduled: 'Scheduled',
        started: 'Started', completed: 'Completed',
        worker: 'Worker',
        workerValue: '{{workerName}} / {{workerId}}',
        progress: 'Progress',
        progressValue: '{{progress}}%',
        attempts: 'Attempts',
        attemptsValue: '{{attempts}}/{{maxAttempts}}',
        nextRetry: 'Next retry', correlationId: 'Correlation ID', sanitizedError: 'Sanitized error',
        lifecycleTitle: 'Lifecycle',
        relatedLogsTitle: 'Related System Logs',
        openFilteredLogs: 'Open filtered System Logs',
        noRelatedLogs: 'No related system logs.',
        metadataTitle: 'Metadata'
      }
    }
  }
};
