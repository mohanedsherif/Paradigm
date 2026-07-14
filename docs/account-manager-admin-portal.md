# Account Manager Admin Portal

The Account Manager Admin portal is the protected department-supervision
workspace at `/account-manager-admin/*`. It is separate from the normal Account
Manager, Studio Admin, and System Admin portals. It preserves the Account
Management purple identity and uses the shared pinned shell, authentication,
preferences, notification system, and responsive RTL behavior.

## Architecture

- React routing entry: `AccountManagerAdminPortalPage.jsx`
- Navigation and page permissions: `departments/account-management/frontend/config.js`
- Frontend API adapter: `accountManagerAdminApi.js`
- Express routes: `departments/account-management/backend/routes.js`
- Domain and authorization service: `accountManagerAdmin.service.js`
- Role permissions: `shared/backend/config/permissions.js`
- JSON persistence: `shared/backend/services/localDatabase.service.js`

Every API route requires authentication, the Account Manager Admin role (or
the existing Super Admin bypass), and a granular `account_manager_admin.*`
permission. The service repeats role, department, and resource checks so the
frontend is never the authorization boundary.

## Navigation

The grouped sidebar contains:

- Overview: Dashboard, Department Progress
- Team: Team Tasks, Team Management, Assign Task, Client & Event Assignments
- Clients & Events: All Clients, All Events, Event Media
- Studio Delivery: Studio Requests, Published Packages, Photo Update Requests, Feedback
- Photography: Photographer Tasks, Upload Activity
- Commercial: Studies & Proposals
- Management: Announcements, Reports, Activity Logs, Notifications

One `GET /api/account-manager-admin/navigation-summary` request supplies all
authorized badge counts. Zero values are hidden, counts above 99 are compacted,
and urgent states have text labels in addition to color.

## Workload and task lifecycle

Workload is calculated in the Admin domain service from weighted task priority,
estimated effort, overdue and blocked tasks, active clients and events, package
reviews, Studio requests, photographer tasks, and proposal work. Capacity is a
per-user value. Results use `available`, `normal`, `high`, and `at_capacity`
states and include a plain-language score explanation.

Tasks are returned in separate active, completed, cancelled, and archived views.
Completion timestamps and actors are set on the server. Every status transition
is appended to `account_manager_task_status_history`; reopening is Admin-only
and requires a reason.

## Assignments and monitoring

Client and event ownership reuses `account_manager_assignments`. Reassignment
closes active rows rather than overwriting history, updates user access, requires
a reason, notifies the new owner, and records an audit event.

Admin monitoring uses safe Account Manager DTOs and explicit department scope.
It never returns Studio internal messages, private notes, Microsoft credentials,
OAuth tokens, raw upload URLs, unpublished Studio media, password fields, or
records explicitly owned by another department. Published-package actions are
limited to monitoring, reminders, and reviewer ownership; published files are
immutable.

Announcements are one-way. They have no reply, comment, or chat model. A
company-wide audience fails closed unless a separate permission is introduced.

## Persistence additions

- `account_manager_task_status_history`
- `account_manager_announcements`
- `account_manager_announcement_recipients`

All other resources continue using their shared models.

## Verification

```bash
npm run build
npm run test:i18n
npm run test:account-manager
```
