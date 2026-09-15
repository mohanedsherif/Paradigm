import { navSelector } from '../config/navSelector.js';

// Studio Employee product tour, targeting the sidebar rendered from
// departments/studio/frontend/config.js (studio nav).
export const studioTour = {
  key: 'studio-tour',
  version: 1,
  category: 'product_tour',
  roles: ['studio'],
  route: '/studio',
  estimatedMinutes: 3,
  titleKey: 'onboarding.tours.studio.title',
  title: 'Studio Tour',
  descriptionKey: 'onboarding.tours.studio.description',
  description: 'Learn how to work a task from brief to delivery.',
  steps: [
    {
      element: '[data-tour="sidebar"]',
      titleKey: 'onboarding.tours.studio.steps.sidebar.title', title: 'Your Workspace',
      descriptionKey: 'onboarding.tours.studio.steps.sidebar.description',
      description: 'Everything you need for your Studio work is in this menu.'
    },
    {
      element: navSelector('/studio/dashboard'),
      titleKey: 'onboarding.tours.studio.steps.dashboard.title', title: 'Your Dashboard',
      descriptionKey: 'onboarding.tours.studio.steps.dashboard.description',
      description: 'See your active tasks and what needs attention today.'
    },
    {
      element: navSelector('/studio/tasks'),
      titleKey: 'onboarding.tours.studio.steps.tasks.title', title: 'My Tasks',
      descriptionKey: 'onboarding.tours.studio.steps.tasks.description',
      description: 'Open a task to see its brief, attached files and internal chat.'
    },
    {
      element: navSelector('/studio/requests'),
      titleKey: 'onboarding.tours.studio.steps.requests.title', title: 'Requests',
      descriptionKey: 'onboarding.tours.studio.steps.requests.description',
      description: 'Account Manager requests land here before they become tasks.'
    },
    {
      element: navSelector('/studio/upload-data'),
      titleKey: 'onboarding.tours.studio.steps.upload.title', title: 'Upload Your Work',
      descriptionKey: 'onboarding.tours.studio.steps.upload.description',
      description: 'Upload a version of your work here once it is ready for review.'
    },
    {
      element: navSelector('/studio/publish'),
      titleKey: 'onboarding.tours.studio.steps.publish.title', title: 'Submit for Review',
      descriptionKey: 'onboarding.tours.studio.steps.publish.description',
      description: 'Send a completed version to the Account Manager for approval. If changes are requested, upload a new version (V2, V3...) the same way.'
    },
    {
      element: navSelector('/studio/uploads'),
      titleKey: 'onboarding.tours.studio.steps.uploads.title', title: 'Upload Activity',
      descriptionKey: 'onboarding.tours.studio.steps.uploads.description',
      description: 'Check the status and progress of everything you have uploaded.'
    },
    {
      element: '[data-tour="notifications-bell"]',
      titleKey: 'onboarding.tours.studio.steps.notifications.title', title: 'Stay Updated',
      descriptionKey: 'onboarding.tours.studio.steps.notifications.description',
      description: 'Assignments, feedback and approvals appear here.'
    },
    {
      element: null,
      titleKey: 'onboarding.tours.studio.steps.finish.title', title: "You're Ready",
      descriptionKey: 'onboarding.tours.studio.steps.finish.description',
      description: 'You now know how to move a task from brief to delivery. Replay this tour anytime from Help.'
    }
  ]
};
