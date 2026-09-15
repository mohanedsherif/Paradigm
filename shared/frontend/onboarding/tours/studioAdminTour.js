import { navSelector } from '../config/navSelector.js';

// Studio Admin product tour, targeting the sidebar rendered from
// departments/studio/frontend/config.js (studioAdmin nav). Walks the AM
// request -> assign -> V1/V2/V3 -> approval -> closed workflow.
export const studioAdminTour = {
  key: 'studio-admin-tour',
  version: 1,
  category: 'product_tour',
  roles: ['studio_admin'],
  route: '/studio-admin',
  estimatedMinutes: 3,
  titleKey: 'onboarding.tours.studioAdmin.title',
  title: 'Studio Admin Tour',
  descriptionKey: 'onboarding.tours.studioAdmin.description',
  description: 'Learn how to receive, assign and approve Studio work for your team.',
  steps: [
    {
      element: '[data-tour="sidebar"]',
      titleKey: 'onboarding.tours.studioAdmin.steps.sidebar.title', title: 'Your Workspace',
      descriptionKey: 'onboarding.tours.studioAdmin.steps.sidebar.description',
      description: 'Everything you manage for the Studio team lives in this menu.'
    },
    {
      element: navSelector('/studio-admin/dashboard'),
      titleKey: 'onboarding.tours.studioAdmin.steps.dashboard.title', title: 'Studio Dashboard',
      descriptionKey: 'onboarding.tours.studioAdmin.steps.dashboard.description',
      description: 'See everything happening across your Studio team at a glance.'
    },
    {
      element: navSelector('/studio-admin/requests'),
      titleKey: 'onboarding.tours.studioAdmin.steps.requests.title', title: 'Incoming Requests',
      descriptionKey: 'onboarding.tours.studioAdmin.steps.requests.description',
      description: 'Account Manager requests arrive here first. Review requirements, references and deadlines before assigning work.'
    },
    {
      element: navSelector('/studio-admin/tasks/assign'),
      titleKey: 'onboarding.tours.studioAdmin.steps.assign.title', title: 'Assign Employees',
      descriptionKey: 'onboarding.tours.studioAdmin.steps.assign.description',
      description: 'Turn a request into a task and assign it to a Studio employee.'
    },
    {
      element: navSelector('/studio-admin/tasks'),
      titleKey: 'onboarding.tours.studioAdmin.steps.tasks.title', title: 'Team Tasks',
      descriptionKey: 'onboarding.tours.studioAdmin.steps.tasks.description',
      description: 'Follow every task your team is working on, and their deadlines.'
    },
    {
      element: navSelector('/studio-admin/team'),
      titleKey: 'onboarding.tours.studioAdmin.steps.team.title', title: 'Team Management',
      descriptionKey: 'onboarding.tours.studioAdmin.steps.team.description',
      description: 'Manage your Studio employees and their workload.'
    },
    {
      element: navSelector('/studio-admin/media'),
      titleKey: 'onboarding.tours.studioAdmin.steps.media.title', title: 'Review Versions',
      descriptionKey: 'onboarding.tours.studioAdmin.steps.media.description',
      description: 'Review uploaded versions before they are sent to the Account Manager. If changes come back, expect V2 or V3 before final approval.'
    },
    {
      element: navSelector('/studio-admin/progress'),
      titleKey: 'onboarding.tours.studioAdmin.steps.progress.title', title: 'Approval Status',
      descriptionKey: 'onboarding.tours.studioAdmin.steps.progress.description',
      description: 'Track approval status across requests, from submitted to closed.'
    },
    {
      element: navSelector('/studio-admin/activity'),
      titleKey: 'onboarding.tours.studioAdmin.steps.activity.title', title: 'Activity Logs',
      descriptionKey: 'onboarding.tours.studioAdmin.steps.activity.description',
      description: 'A full audit trail of Studio team activity.'
    },
    {
      element: '[data-tour="notifications-bell"]',
      titleKey: 'onboarding.tours.studioAdmin.steps.notifications.title', title: 'Stay Updated',
      descriptionKey: 'onboarding.tours.studioAdmin.steps.notifications.description',
      description: 'New requests, submissions and approvals appear here.'
    },
    {
      element: null,
      titleKey: 'onboarding.tours.studioAdmin.steps.finish.title', title: "You're Ready",
      descriptionKey: 'onboarding.tours.studioAdmin.steps.finish.description',
      description: 'You now know how to run the Studio request-to-close workflow. Replay this tour anytime from Help.'
    }
  ]
};
