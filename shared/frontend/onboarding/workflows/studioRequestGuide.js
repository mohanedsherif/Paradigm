import { navSelector } from '../config/navSelector.js';

// Task-oriented guide: how to send a Studio request. Targets the real
// Account Manager Studio Requests list/create pages
// (departments/account-management/frontend/pages/RequestPhotographyPages.jsx).
export const studioRequestGuide = {
  key: 'studio-request-guide',
  version: 1,
  category: 'workflow',
  roles: ['account_manager'],
  route: '/account-manager/studio-requests',
  estimatedMinutes: 1,
  titleKey: 'onboarding.workflows.studioRequest.title',
  title: 'How to Send a Studio Request',
  descriptionKey: 'onboarding.workflows.studioRequest.description',
  description: 'Send design or editing work to the Studio team.',
  steps: [
    {
      element: navSelector('/account-manager/studio-requests'),
      route: '/account-manager/studio-requests',
      titleKey: 'onboarding.workflows.studioRequest.steps.open.title', title: 'Open Studio Requests',
      descriptionKey: 'onboarding.workflows.studioRequest.steps.open.description',
      description: 'Start here to see and create Studio requests.'
    },
    {
      element: '[data-tour="create-studio-request"]',
      route: '/account-manager/studio-requests',
      titleKey: 'onboarding.workflows.studioRequest.steps.create.title', title: 'Create a New Request',
      descriptionKey: 'onboarding.workflows.studioRequest.steps.create.description',
      description: 'Create a new request for the Studio team.'
    },
    {
      element: '[data-tour="studio-request-client"]',
      route: '/account-manager/studio-requests/new',
      titleKey: 'onboarding.workflows.studioRequest.steps.client.title', title: 'Connect a Client and Event',
      descriptionKey: 'onboarding.workflows.studioRequest.steps.client.description',
      description: 'Connect the request to the appropriate client and event.'
    },
    {
      element: '[data-tour="studio-request-type"]',
      route: '/account-manager/studio-requests/new',
      titleKey: 'onboarding.workflows.studioRequest.steps.type.title', title: 'Choose the Request Type',
      descriptionKey: 'onboarding.workflows.studioRequest.steps.type.description',
      description: 'Choose the type of work required.'
    },
    {
      element: '[data-tour="studio-request-brief"]',
      route: '/account-manager/studio-requests/new',
      titleKey: 'onboarding.workflows.studioRequest.steps.brief.title', title: 'Describe the Work',
      descriptionKey: 'onboarding.workflows.studioRequest.steps.brief.description',
      description: 'Provide clear requirements for the Studio team.'
    },
    {
      element: '[data-tour="studio-request-deadline"]',
      route: '/account-manager/studio-requests/new',
      titleKey: 'onboarding.workflows.studioRequest.steps.deadline.title', title: 'Set a Deadline',
      descriptionKey: 'onboarding.workflows.studioRequest.steps.deadline.description',
      description: 'Set the required delivery date.'
    },
    {
      element: '[data-tour="studio-request-submit"]',
      route: '/account-manager/studio-requests/new',
      titleKey: 'onboarding.workflows.studioRequest.steps.submit.title', title: 'Send the Request',
      descriptionKey: 'onboarding.workflows.studioRequest.steps.submit.description',
      description: 'This sends the request to Studio. This guide will not submit the form for you.'
    }
  ]
};
