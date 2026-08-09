export default {
  common: {
    errorTitle: 'Something went wrong',
    errorMessage: 'The workspace hit an unexpected error. Reload the page to try again.',
    retry: 'Try again'
  },
  studioDashboard: {
    admin: { deadlines: { empty: 'No deadlines in the next 7 days.' } },
    requests: {
      loading: 'Loading requests...', loadingWorkspace: 'Loading request workspace...', backToRequests: 'Back to requests',
      title: 'Account Manager Requests', subtitle: 'Review, assign, and deliver Studio work requested by Account Managers.',
      kpi: { new: 'New', awaitingAssignment: 'Awaiting assignment', inProgress: 'In progress', waitingForAccountManager: 'Waiting for Account Manager', changesRequested: 'Changes requested', approvedClosed: 'Approved / closed', overdue: 'Overdue' },
      searchPlaceholder: 'Search requests, clients, or events', allStatuses: 'All statuses', allPriorities: 'All priorities', clearFilters: 'Clear filters',
      columns: { id: 'ID', title: 'Title', type: 'Type', client: 'Client', event: 'Event', accountManager: 'Account Manager', priority: 'Priority', deadline: 'Deadline', progress: 'Progress', version: 'Version', status: 'Status', actions: 'Actions' },
      overdueTag: 'Overdue', tasksComplete: '{{done}} / {{total}} tasks complete', noTasksYet: 'No tasks yet', open: 'Open request', emptyTitle: 'No requests found', emptyMessage: 'Try changing the filters or wait for a new Account Manager request.',
      overview: { details: 'Request details', client: 'Client', event: 'Event', type: 'Request type', accountManager: 'Account Manager', submitted: 'Submitted', deadline: 'Deadline', status: 'Status', version: 'Version', progress: 'Progress', tasksComplete: 'Tasks complete', assignedEmployees: 'Assigned employees', noEmployees: 'No employees assigned' },
      brief: { title: 'Brief', empty: 'No brief was provided.', references: 'Reference files', noReferences: 'No reference files attached.' },
      tasks: { title: 'Production tasks', task: 'Task', assignee: 'Assignee', priority: 'Priority', deadline: 'Deadline', status: 'Status', empty: 'No production tasks have been created.', createTitle: 'Create production task', form: { title: 'Task title', assignee: 'Assign to', selectEmployee: 'Select employee', priority: 'Priority', deadline: 'Deadline', instructions: 'Instructions', submit: 'Create task' } },
      files: { title: 'Files', fromAccountManager: 'From Account Manager', none: 'No files attached.', delivered: 'Delivered files', noDeliveries: 'No delivered files yet.' },
      versions: { title: 'Delivery versions', version: 'Version', status: 'Status', created: 'Created', published: 'Published', actions: 'Actions', send: 'Send to Account Manager', empty: 'No delivery versions yet.', createTitle: 'Create delivery version', needCompletedTask: 'Complete at least one task before creating a delivery version.', notes: 'Delivery notes', create: 'Create version' },
      conversation: { shared: 'Shared conversation', emptyShared: 'No shared messages yet.', internal: 'Internal Studio notes', emptyInternal: 'No internal notes yet.', notePlaceholder: 'Write a note...' },
      activity: { title: 'Activity', empty: 'No activity yet.' }
    }
  },
  accountManager: {
    messages: { studioRequestApproved: 'Studio delivery approved.', studioRequestChangesRequested: 'Changes requested from Studio.' },
    studioRequests: {
      versions: 'Delivery versions', versionNumber: 'Version {{number}}', reviewDelivery: 'Review delivery', reviewDeliveryNotice: 'Review this Studio delivery before approving it.', approveConfirm: 'Approve this delivery and close the request?', approveAndClose: 'Approve and close', approve: 'Approve delivery', changeInstructions: 'Tell Studio what needs to change', requestChanges: 'Request changes', tabs: { all: 'All requests', waitingForApproval: 'Waiting for approval' }
    }
  }
};
