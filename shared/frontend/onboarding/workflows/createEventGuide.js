import { navSelector } from '../config/navSelector.js';

// Task-oriented guide: how to create an event. Targets the real Account
// Manager Admin assignments page and its EventFormDrawer
// (departments/account-management/frontend/pages/AccountManagerAdminAssignmentsPage.jsx,
// departments/account-management/frontend/components/EventFormDrawer.jsx).
export const createEventGuide = {
  key: 'create-event-guide',
  version: 1,
  category: 'workflow',
  roles: ['account_manager_admin'],
  route: '/account-manager-admin/assignments',
  estimatedMinutes: 1,
  titleKey: 'onboarding.workflows.createEvent.title',
  title: 'How to Create an Event',
  descriptionKey: 'onboarding.workflows.createEvent.description',
  description: 'Create a new client event and set up delivery details.',
  steps: [
    {
      element: navSelector('/account-manager-admin/assignments'),
      route: '/account-manager-admin/assignments',
      titleKey: 'onboarding.workflows.createEvent.steps.open.title', title: 'Open Client & Event Assignments',
      descriptionKey: 'onboarding.workflows.createEvent.steps.open.description',
      description: 'Start here to create clients and events.'
    },
    {
      element: '[data-tour="create-event"]',
      route: '/account-manager-admin/assignments',
      titleKey: 'onboarding.workflows.createEvent.steps.create.title', title: 'Create Event',
      descriptionKey: 'onboarding.workflows.createEvent.steps.create.description',
      description: 'Open the new event form.'
    },
    {
      element: '[data-tour="event-name"]',
      route: '/account-manager-admin/assignments',
      titleKey: 'onboarding.workflows.createEvent.steps.name.title', title: 'Name the Event',
      descriptionKey: 'onboarding.workflows.createEvent.steps.name.description',
      description: 'Give the event a clear, recognizable name.'
    },
    {
      element: '[data-tour="event-client"]',
      route: '/account-manager-admin/assignments',
      titleKey: 'onboarding.workflows.createEvent.steps.client.title', title: 'Choose the Client',
      descriptionKey: 'onboarding.workflows.createEvent.steps.client.description',
      description: 'Connect the event to the right client.'
    },
    {
      element: '[data-tour="event-start-date"]',
      route: '/account-manager-admin/assignments',
      titleKey: 'onboarding.workflows.createEvent.steps.date.title', title: 'Set the Date',
      descriptionKey: 'onboarding.workflows.createEvent.steps.date.description',
      description: 'Set when the event takes place.'
    },
    {
      element: '[data-tour="event-venue"]',
      route: '/account-manager-admin/assignments',
      titleKey: 'onboarding.workflows.createEvent.steps.venue.title', title: 'Set the Venue',
      descriptionKey: 'onboarding.workflows.createEvent.steps.venue.description',
      description: 'Add the event location.'
    },
    {
      element: '[data-tour="event-submit"]',
      route: '/account-manager-admin/assignments',
      titleKey: 'onboarding.workflows.createEvent.steps.submit.title', title: 'Create the Event',
      descriptionKey: 'onboarding.workflows.createEvent.steps.submit.description',
      description: 'Saving creates the event and its media folders automatically. This guide will not submit the form for you.'
    }
  ]
};
