# Account Manager Admin Events Studio

## What changed

- Replaced the generic `/account-manager-admin/events` monitoring table with a Studio-style Account Manager Admin event command center.
- Added event KPI cards for visible events, active events, upcoming events, and events that need an owner.
- Added filters for search, owner, priority, and event status.
- Added quick focus controls for upcoming events, delivery deadline risk, unassigned events, and client count.
- Added a central event queue with event code, client, location, event date, delivery deadline, storage state, status, priority, and owner.
- Added a right-side event properties panel with full owner, client, status, date, deadline, location, storage, and description details.
- Added an owner assignment panel so an admin can assign or reassign an event to an Account Manager directly from the event page.
- Added a Studio-style detail workspace for `/account-manager-admin/events/:eventId` with event properties and related media, Studio requests, packages, photographer tasks, feedback, proposals, and activity counts.

## Files changed

- `departments/account-management/frontend/pages/AccountManagerAdminEventsPage.jsx`
- `departments/account-management/frontend/AccountManagerAdminPortalPage.jsx`
- `app/frontend/styles.css`

## Verification

- Run `npm.cmd run build` from the project root after the change.
