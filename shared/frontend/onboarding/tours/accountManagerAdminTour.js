import { navSelector } from '../config/navSelector.js';

// Account Manager Admin product tour, targeting the sidebar rendered from
// departments/account-management/frontend/config.js (accountManagerAdminNavigation).
export const accountManagerAdminTour = {
  key: 'account-manager-admin-tour',
  version: 1,
  category: 'product_tour',
  roles: ['account_manager_admin'],
  route: '/account-manager-admin',
  estimatedMinutes: 3,
  titleKey: 'onboarding.tours.accountManagerAdmin.title',
  title: 'Account Manager Admin Tour',
  descriptionKey: 'onboarding.tours.accountManagerAdmin.description',
  description: 'Learn how to oversee your team, clients, events and Studio work as an admin.',
  steps: [
    {
      element: '[data-tour="sidebar"]',
      titleKey: 'onboarding.tours.accountManagerAdmin.steps.sidebar.title', title: 'Your Workspace',
      descriptionKey: 'onboarding.tours.accountManagerAdmin.steps.sidebar.description',
      description: 'Everything you manage for your account management team lives in this menu.'
    },
    {
      element: navSelector('/account-manager-admin/dashboard'),
      titleKey: 'onboarding.tours.accountManagerAdmin.steps.dashboard.title', title: 'Team Dashboard',
      descriptionKey: 'onboarding.tours.accountManagerAdmin.steps.dashboard.description',
      description: 'See team performance, active work and items that need your attention.'
    },
    {
      element: navSelector('/account-manager-admin/team'),
      titleKey: 'onboarding.tours.accountManagerAdmin.steps.team.title', title: 'Team Management',
      descriptionKey: 'onboarding.tours.accountManagerAdmin.steps.team.description',
      description: 'Manage your account managers, workload and assignments.'
    },
    {
      element: navSelector('/account-manager-admin/assignments'),
      titleKey: 'onboarding.tours.accountManagerAdmin.steps.assignments.title', title: 'Clients & Events',
      descriptionKey: 'onboarding.tours.accountManagerAdmin.steps.assignments.description',
      description: 'Create clients and events, then assign or reassign ownership.'
    },
    {
      element: navSelector('/account-manager-admin/studio-requests'),
      titleKey: 'onboarding.tours.accountManagerAdmin.steps.studioRequests.title', title: 'Studio Requests Oversight',
      descriptionKey: 'onboarding.tours.accountManagerAdmin.steps.studioRequests.description',
      description: 'Monitor every Studio request across your team and escalate when needed.'
    },
    {
      element: navSelector('/account-manager-admin/photographer-tasks'),
      titleKey: 'onboarding.tours.accountManagerAdmin.steps.photography.title', title: 'Photography Oversight',
      descriptionKey: 'onboarding.tours.accountManagerAdmin.steps.photography.description',
      description: 'Track photographer tasks and uploads across all of your team’s events.'
    },
    {
      element: navSelector('/account-manager-admin/activity'),
      titleKey: 'onboarding.tours.accountManagerAdmin.steps.activity.title', title: 'Activity Logs',
      descriptionKey: 'onboarding.tours.accountManagerAdmin.steps.activity.description',
      description: 'Review a full audit trail of activity across your team.'
    },
    {
      element: '[data-tour="notifications-bell"]',
      titleKey: 'onboarding.tours.accountManagerAdmin.steps.notifications.title', title: 'Stay Updated',
      descriptionKey: 'onboarding.tours.accountManagerAdmin.steps.notifications.description',
      description: 'Escalations, approvals and team activity appear here.'
    },
    {
      element: null,
      titleKey: 'onboarding.tours.accountManagerAdmin.steps.finish.title', title: "You're Ready",
      descriptionKey: 'onboarding.tours.accountManagerAdmin.steps.finish.description',
      description: 'You now know the main parts of your admin workspace. Replay tours anytime from Help.'
    }
  ]
};
