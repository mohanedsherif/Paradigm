import { navSelector } from '../config/navSelector.js';

// Account Manager product tour. Steps target the real sidebar nav items
// rendered from departments/account-management/frontend/config.js
// (accountManagerNavigation) — only routes that actually appear there (and
// are ACTIVE in shared/frontend/config/productionNavigation.js) are used.
export const accountManagerTour = {
  key: 'account-manager-tour',
  version: 1,
  category: 'product_tour',
  roles: ['account_manager'],
  route: '/account-manager',
  estimatedMinutes: 3,
  titleKey: 'onboarding.tours.accountManager.title',
  title: 'Account Manager Tour',
  descriptionKey: 'onboarding.tours.accountManager.description',
  description: 'Learn your way around clients, events, media, Studio requests and photography.',
  steps: [
    {
      element: '[data-tour="sidebar"]',
      titleKey: 'onboarding.tours.accountManager.steps.sidebar.title', title: 'Your Workspace',
      descriptionKey: 'onboarding.tours.accountManager.steps.sidebar.description',
      description: 'Use the navigation menu to reach clients, events, media, Studio requests, photography and tracking.'
    },
    {
      element: navSelector('/account-manager/dashboard'),
      titleKey: 'onboarding.tours.accountManager.steps.dashboard.title', title: 'Your Dashboard',
      descriptionKey: 'onboarding.tours.accountManager.steps.dashboard.description',
      description: 'Get a quick overview of active work, upcoming deadlines, requests and approvals.'
    },
    {
      element: navSelector('/account-manager/tasks'),
      titleKey: 'onboarding.tours.accountManager.steps.tasks.title', title: 'Your Tasks',
      descriptionKey: 'onboarding.tours.accountManager.steps.tasks.description',
      description: 'View assigned work, priorities, deadlines and task status.'
    },
    {
      element: navSelector('/account-manager/clients'),
      titleKey: 'onboarding.tours.accountManager.steps.clients.title', title: 'Clients & Events',
      descriptionKey: 'onboarding.tours.accountManager.steps.clients.description',
      description: 'Manage clients and follow events from planning through final delivery.'
    },
    {
      element: navSelector('/account-manager/media'),
      titleKey: 'onboarding.tours.accountManager.steps.media.title', title: 'Event Media',
      descriptionKey: 'onboarding.tours.accountManager.steps.media.description',
      description: 'Access event photos and videos, review media and find approved assets.'
    },
    {
      element: navSelector('/account-manager/studio-requests'),
      titleKey: 'onboarding.tours.accountManager.steps.studioRequests.title', title: 'Work with Studio',
      descriptionKey: 'onboarding.tours.accountManager.steps.studioRequests.description',
      description: 'Submit design requests to the Studio team, follow progress, review versions and approve final work.'
    },
    {
      element: navSelector('/account-manager/photography/tasks'),
      titleKey: 'onboarding.tours.accountManager.steps.photography.title', title: 'Photography Workflow',
      descriptionKey: 'onboarding.tours.accountManager.steps.photography.description',
      description: 'Create photography assignments and follow uploaded event images through review.'
    },
    {
      element: navSelector('/account-manager/requests'),
      titleKey: 'onboarding.tours.accountManager.steps.tracking.title', title: 'Track Your Requests',
      descriptionKey: 'onboarding.tours.accountManager.steps.tracking.description',
      description: 'Follow requests across departments and quickly see what is pending, in progress or completed.'
    },
    {
      element: '[data-tour="notifications-bell"]',
      titleKey: 'onboarding.tours.accountManager.steps.notifications.title', title: 'Stay Updated',
      descriptionKey: 'onboarding.tours.accountManager.steps.notifications.description',
      description: 'Assignments, approvals, deliveries and comments appear here.'
    },
    {
      element: null,
      titleKey: 'onboarding.tours.accountManager.steps.finish.title', title: "You're Ready",
      descriptionKey: 'onboarding.tours.accountManager.steps.finish.description',
      description: 'You now know the main parts of your Paradigm workspace. Replay tours or learn individual workflows anytime from Help.'
    }
  ]
};
