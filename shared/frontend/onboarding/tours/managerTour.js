import { navSelector } from '../config/navSelector.js';

// Manager product tour, targeting the sidebar rendered from
// departments/manager/frontend/config.js (manager nav).
export const managerTour = {
  key: 'manager-tour',
  version: 1,
  category: 'product_tour',
  roles: ['manager'],
  route: '/manager',
  estimatedMinutes: 2,
  titleKey: 'onboarding.tours.manager.title',
  title: 'Manager Tour',
  descriptionKey: 'onboarding.tours.manager.description',
  description: 'Learn how to oversee work across every department.',
  steps: [
    {
      element: '[data-tour="sidebar"]',
      titleKey: 'onboarding.tours.manager.steps.sidebar.title', title: 'Your Workspace',
      descriptionKey: 'onboarding.tours.manager.steps.sidebar.description',
      description: 'Cross-department oversight tools live in this menu.'
    },
    {
      element: navSelector('/manager/dashboard'),
      titleKey: 'onboarding.tours.manager.steps.dashboard.title', title: 'Your Dashboard',
      descriptionKey: 'onboarding.tours.manager.steps.dashboard.description',
      description: 'A high-level view of activity across every department.'
    },
    {
      element: navSelector('/manager/departments'),
      titleKey: 'onboarding.tours.manager.steps.departments.title', title: 'Departments Overview',
      descriptionKey: 'onboarding.tours.manager.steps.departments.description',
      description: 'See how each department is performing.'
    },
    {
      element: navSelector('/manager/tasks'),
      titleKey: 'onboarding.tours.manager.steps.tasks.title', title: 'All Tasks',
      descriptionKey: 'onboarding.tours.manager.steps.tasks.description',
      description: 'Review tasks across every department in one place.'
    },
    {
      element: navSelector('/manager/assign-task'),
      titleKey: 'onboarding.tours.manager.steps.assign.title', title: 'Assign Work',
      descriptionKey: 'onboarding.tours.manager.steps.assign.description',
      description: 'Create and assign a task to any department.'
    },
    {
      element: navSelector('/manager/reports'),
      titleKey: 'onboarding.tours.manager.steps.reports.title', title: 'Reports',
      descriptionKey: 'onboarding.tours.manager.steps.reports.description',
      description: 'Review performance and delivery reports.'
    },
    {
      element: '[data-tour="notifications-bell"]',
      titleKey: 'onboarding.tours.manager.steps.notifications.title', title: 'Stay Updated',
      descriptionKey: 'onboarding.tours.manager.steps.notifications.description',
      description: 'Important updates across every department appear here.'
    },
    {
      element: null,
      titleKey: 'onboarding.tours.manager.steps.finish.title', title: "You're Ready",
      descriptionKey: 'onboarding.tours.manager.steps.finish.description',
      description: 'You now know the main parts of your workspace. Replay this tour anytime from Help.'
    }
  ]
};
