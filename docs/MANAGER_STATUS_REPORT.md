# Paradigm KMS — Manager Status Report

**Report date:** 27 July 2026  
**Overall release status:** **Foundation complete; business portals not yet released**

## Executive summary

The application shell, authentication foundation, role model, database
migrations, and selected personal productivity features are complete. The
application is intentionally in a **production scope freeze**: unfinished
business workflows remain in the repository but are hidden from production
navigation and blocked on direct access. This prevents staff from using a
workflow that still relies on legacy JSON data.

This is the current, safe status:

| Area | Current status | Manager interpretation |
| --- | --- | --- |
| Login, sessions, roles, and permissions | Complete | Safe PostgreSQL-backed access foundation is in place. |
| Personal calendar and to-dos | Complete at API level | Authorized users can manage their own calendar and to-do records through PostgreSQL. |
| Portal navigation and route protection | Complete | Only approved features can be shown; hidden routes are rejected. |
| PostgreSQL schema and legacy-data importer | Complete foundation | The schema and migration tool exist; data/service migration is still required per feature. |
| Account, Studio, Manager, and Admin workflows | Preserved, not production-ready | These screens and services exist but are hidden while they depend on legacy JSON. |
| Microsoft 365 / OneDrive integration | Implemented, awaiting production setup and verification | No production storage operation should run until credentials and environment validation are complete. |

## Completed and available foundations

### Access, security, and platform

- PostgreSQL-backed login, current-user lookup, session refresh, and logout.
- Opaque, server-managed security sessions stored in PostgreSQL.
- Role and permission model for Studio, Studio Admin, Manager, Account
  Manager, Account Manager Admin, and Super Admin.
- Server-side authentication and authorization middleware; frontend route
  guards are supplemented by backend enforcement.
- Login throttling, secure configuration support, request context, CORS,
  security headers, and centralized API error handling.
- Light, dark, and system display modes; English and Arabic language support,
  including right-to-left layout handling.

### Data and operations foundation

- Versioned Supabase/PostgreSQL migrations for users, roles, permissions,
  clients, events, tasks, media, calendar items, notifications, settings,
  audit records, automation, and package/review structures.
- Idempotent legacy JSON import utility for users, clients, events, and tasks.
- Backup and restore commands for the database.
- PostgreSQL-backed calendar event and personal to-do APIs, including create,
  read, update, completion, and delete actions with permission checks.
- Automation queue worker foundation.

### Storage and media foundation

- Microsoft Graph/OneDrive server-side storage abstraction, with mock and
  OneDrive providers.
- Secure photographer-upload flow design: photographers use application upload
  links rather than receiving Microsoft access tokens or drive shares.
- Storage validation, inspection, bootstrap, connection-test, synchronization,
  and reconciliation commands.
- Storage taxonomy and OneDrive operational, security, and troubleshooting
  documentation.

### Quality and release controls

- Targeted authorization, workflow, storage, photographer-upload, and
  Account Manager regression tests are included in the repository.
- Arabic/English translation parity check is included.
- Production build and Railway deployment workflow are documented.
- Production navigation matrix is fail-closed: unfinished pages do not become
  accessible simply because a user knows their URL.

## Portal-by-portal status

### Studio Employee

| Feature group | Status now | What is complete | What remains before release |
| --- | --- | --- | --- |
| Dashboard and tasks | Hidden | Pages, portal structure, and employee-scoping design exist. | Move dashboard, tasks, comments, and attachments from JSON services to PostgreSQL; add end-to-end role tests. |
| Calendar | Partially ready, hidden | PostgreSQL calendar and to-do APIs are available. | Connect/verify the Studio portal's full task and calendar experience against the production data source. |
| Media, uploads, and publishing | Hidden | UI/workflow structure, version concepts, archive/trash states, and storage foundation exist. | Migrate media metadata, review, upload, publish, archive, and trash operations to PostgreSQL and production OneDrive. |
| Notifications | Hidden | Notification framework and interface are implemented. | Migrate notification records and actions from legacy JSON; verify links and recipient scoping. |

### Studio Admin

| Feature group | Status now | What is complete | What remains before release |
| --- | --- | --- | --- |
| Dashboard, progress, and calendar | Hidden | Portal pages and calendar foundation exist. | Migrate dashboard/progress sources and validate calendar integration with production tasks. |
| Events, team, tasks, and assignment | Hidden | Management pages, service structure, task lists, and assignment concepts exist. | Replace JSON reads/writes with PostgreSQL repositories; test cross-team assignment and permissions. |
| Media review and package publishing | Hidden | Review queue, package workflow, media versions, and Studio request bridge are implemented in the application. | Persist the entire workflow in PostgreSQL and verify access boundaries with production storage. |
| Announcements, uploads, and activity | Hidden | UI and focused workflow tests are present. | Migrate operational records and validate recipient/audit behavior in PostgreSQL. |

### Manager

| Feature group | Status now | What is complete | What remains before release |
| --- | --- | --- | --- |
| Dashboard and calendar | Hidden | Manager role, portal configuration, and shared calendar API foundation exist. | Create PostgreSQL-backed manager aggregates and confirm authorized cross-department views. |
| Departments, tasks, assignment, and progress | Hidden | Screens and JSON workflow services are present. | Migrate cross-department entities, assignments, progress metrics, and permissions to PostgreSQL. |
| Media overview, reports, and activity | Hidden | Navigation and presentation structure exist. | Build production reporting/activity queries and migrate media/audit data paths. |

### Account Manager

| Feature group | Status now | What is complete | What remains before release |
| --- | --- | --- | --- |
| Dashboard, tasks, and calendar | Hidden | Responsive dashboard, work views, filters, charts, accessibility work, and calendar foundation exist. | Move dashboard/task aggregates and workflow records to PostgreSQL; verify the portal against migrated data. |
| Clients, events, and media | Hidden | Assigned-client/event views and resource-scoping policies are implemented. | Wire client/event/media reads and writes to PostgreSQL repositories. |
| Packages, Studio requests, photo updates, and feedback | Hidden | Package review, request, feedback, photo-version, and privacy policies are implemented and covered by focused tests. | Migrate workflow state and all supporting records to PostgreSQL; validate published-package access end-to-end. |
| Photographer tasks and upload activity | Hidden | Public upload flow, task structure, and verification tests exist. | Migrate authorization/workflow records; complete production OneDrive validation. |
| Proposals, requests, notifications, and team | Hidden | Commercial/request page structure and scoped policies exist. | Migrate commercial, request, notification, and team data/services to PostgreSQL. |

### Account Manager Admin

| Feature group | Status now | What is complete | What remains before release |
| --- | --- | --- | --- |
| Oversight dashboard, progress, and calendar | Hidden | Department admin portal, workload/task lifecycle concepts, and calendar foundation exist. | Migrate operational dashboard data and confirm role-based aggregation rules. |
| Events, tasks, teams, assignments, and clients | Hidden | Administration pages and safe workflow-monitoring structure exist. | Replace JSON persistence with PostgreSQL repositories and test management permissions. |
| Delivery, photography, and proposals | Hidden | Packages, updates, uploads, photographer task, and proposal screens exist. | Migrate all workflow state and validate relation/scoping rules on PostgreSQL. |
| Announcements, reports, activity, notifications | Hidden | One-way announcement, report, notification, and activity concepts exist. | Migrate records/actions, add reporting queries, and complete audit verification. |

### Super Admin

| Feature group | Status now | What is complete | What remains before release |
| --- | --- | --- | --- |
| Users, roles, and permissions | Hidden | PostgreSQL authentication schema, role model, and permission catalog are complete. | Complete PostgreSQL-backed administration screens and management actions. |
| Tasks, departments, and calendar | Hidden | Administrative route structure and shared calendar foundation exist. | Migrate management workflow sources and verify access control. |
| Security, 2FA, and password policy | Hidden | Authentication/session security foundation is implemented. | Finish and verify production settings, 2FA, and password-policy workflows. |
| Notifications, email, Microsoft, logs, configuration | Hidden | Integration/settings page structure and Microsoft storage services exist. | Migrate settings/logs, provision production secrets, and complete operational verification. |

## Coming soon: release sequence

Features should be activated only after their complete data path is
PostgreSQL-backed, permissions are tested, and the user journey is verified.
The recommended order is:

1. **Complete legacy-data migration and validation** — back up data, apply all
   migrations, run the importer, and reconcile clients, events, tasks, and user
   relationships.
2. **Migrate core shared workflows** — tasks, clients, events, notifications,
   media metadata, audit records, and settings must stop using JSON at runtime.
3. **Finish Studio and Account Manager delivery flows** — media upload,
   review, package publishing, feedback, requests, photographer workflow, and
   version history.
4. **Finish management reporting and assignment flows** — Manager, Studio
   Admin, Account Manager Admin, and Super Admin aggregates must use
   PostgreSQL-backed, permission-filtered queries.
5. **Configure and verify Microsoft 365 / OneDrive in production** — validate
   Entra credentials, target library, encryption, retention, uploads, sync, and
   recovery procedures.
6. **Release in controlled increments** — enable one feature group at a time
   in production navigation after tests, role checks, and real-user acceptance
   testing pass.

## Release gates for every feature

A page may move from **Hidden** to **Available** only when all of the following
are true:

- Its read and write paths use PostgreSQL or another approved production data
  source; no runtime call depends on `localDatabase.service.js`.
- Authentication, role, and resource-level permissions are enforced on the
  server and covered by focused tests.
- Existing data has been migrated and reconciled without missing relationships.
- The complete user journey has passed functional and acceptance testing.
- Arabic/English text, light/dark appearance, and responsive layouts are
  checked when the feature has a user interface.
- For storage features, Microsoft Graph configuration and failure/recovery
  behavior are verified in the production environment.
- The production navigation entry is explicitly changed from `HIDE FOR NOW` to
  `ACTIVE`; direct-route protection remains in place for all other entries.

## Current risks and decisions needed

| Item | Status / impact | Decision or action needed |
| --- | --- | --- |
| Legacy JSON business workflows | Main release blocker | Prioritize the PostgreSQL migration by workflow group; do not expose these routes early. |
| Data migration | Tooling exists; data validation remains | Approve a migration window with backups and record reconciliation. |
| Microsoft 365 / OneDrive production setup | Not production-verified | Provide/approve production Entra app, storage location, secrets, retention, and operational owner. |
| Portal release order | No business portal is currently approved for production | Confirm which department/workflow should be the first controlled release after migration. |
| Existing working tree | Contains active, uncommitted work | Review, test, and commit the related changes before deployment. |

## Verification snapshot

Checked on 27 July 2026:

| Check | Result | Follow-up |
| --- | --- | --- |
| Production frontend build (`npm run build`) | Passed | No build-blocking error. The bundler reports large JavaScript chunks; this is an optimization item, not a failed build. |
| Translation parity (`npm run test:i18n`) | Needs attention | Add the missing calendar navigation/page keys for Studio, Studio Admin, Manager, Account Manager, Account Manager Admin, and Super Admin; add the missing Studio Admin task/operations and Account Manager Admin team-state keys. |

The feature-specific authorization and storage tests are present in the
repository. They should be run as part of each workflow's release gate after
the relevant PostgreSQL migration work is complete.

## Manager-facing conclusion

The team has completed the secure platform needed to release the product in a
controlled way. The next milestone is not adding more screens; it is moving
the existing business workflows from legacy JSON storage to verified
PostgreSQL-backed services, then enabling each portal feature only after its
full workflow passes the release gates above.

## Related technical references

- [Project Handbook](PROJECT_HANDBOOK.md)
- [Production Scope](PRODUCTION_SCOPE.md)
- [Final Production Matrix](FINAL_PRODUCTION_MATRIX.md)
- [Database Migration](DATABASE_MIGRATION.md)
- [API Production Audit](API_PRODUCTION_AUDIT.md)
- [Production Publishing Guide](production-publishing.md)
- [OneDrive Operations](onedrive/OPERATIONS.md)
