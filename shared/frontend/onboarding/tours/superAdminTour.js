import { navSelector } from '../config/navSelector.js';

// Super Admin / IT product tour, targeting the sidebar rendered from
// departments/admin/frontend/config.js (admin nav). Only offered to
// `super_admin` — none of these steps are ever registered for, or
// reachable by, another role.
export const superAdminTour = {
  key: 'super-admin-tour',
  version: 1,
  category: 'product_tour',
  roles: ['super_admin'],
  route: '/admin',
  estimatedMinutes: 3,
  titleKey: 'onboarding.tours.superAdmin.title',
  title: 'Super Admin Tour',
  descriptionKey: 'onboarding.tours.superAdmin.description',
  description: 'Learn how to manage users, roles, permissions and system health.',
  steps: [
    {
      element: '[data-tour="sidebar"]',
      titleKey: 'onboarding.tours.superAdmin.steps.sidebar.title', title: 'System Overview',
      descriptionKey: 'onboarding.tours.superAdmin.steps.sidebar.description',
      description: 'Every administrative tool lives in this menu.'
    },
    {
      element: navSelector('/admin/dashboard'),
      titleKey: 'onboarding.tours.superAdmin.steps.dashboard.title', title: 'Your Dashboard',
      descriptionKey: 'onboarding.tours.superAdmin.steps.dashboard.description',
      description: 'A system-wide view of activity and health.'
    },
    {
      element: navSelector('/admin/users'),
      titleKey: 'onboarding.tours.superAdmin.steps.users.title', title: 'User Management',
      descriptionKey: 'onboarding.tours.superAdmin.steps.users.description',
      description: 'Create, disable and manage every user account.'
    },
    {
      element: navSelector('/admin/roles'),
      titleKey: 'onboarding.tours.superAdmin.steps.roles.title', title: 'Roles & Permissions',
      descriptionKey: 'onboarding.tours.superAdmin.steps.roles.description',
      description: 'Review roles and the permissions each one grants.'
    },
    {
      element: navSelector('/admin/departments'),
      titleKey: 'onboarding.tours.superAdmin.steps.departments.title', title: 'Departments',
      descriptionKey: 'onboarding.tours.superAdmin.steps.departments.description',
      description: 'Manage department configuration across the platform.'
    },
    {
      element: navSelector('/admin/security'),
      titleKey: 'onboarding.tours.superAdmin.steps.security.title', title: 'Security Settings',
      descriptionKey: 'onboarding.tours.superAdmin.steps.security.description',
      description: 'Manage 2FA, password policy and other security settings.'
    },
    {
      element: navSelector('/super-admin/system/logs'),
      titleKey: 'onboarding.tours.superAdmin.steps.logs.title', title: 'System Logs',
      descriptionKey: 'onboarding.tours.superAdmin.steps.logs.description',
      description: 'Investigate system activity and errors.'
    },
    {
      element: navSelector('/super-admin/system/queue'),
      titleKey: 'onboarding.tours.superAdmin.steps.queue.title', title: 'Processing Queue',
      descriptionKey: 'onboarding.tours.superAdmin.steps.queue.description',
      description: 'Monitor and manage background processing jobs.'
    },
    {
      element: '[data-tour="notifications-bell"]',
      titleKey: 'onboarding.tours.superAdmin.steps.notifications.title', title: 'Stay Updated',
      descriptionKey: 'onboarding.tours.superAdmin.steps.notifications.description',
      description: 'System-level alerts and notifications appear here.'
    },
    {
      element: null,
      titleKey: 'onboarding.tours.superAdmin.steps.finish.title', title: "You're Ready",
      descriptionKey: 'onboarding.tours.superAdmin.steps.finish.description',
      description: 'You now know the main administrative areas of Paradigm. Replay this tour anytime from Help.'
    }
  ]
};
