# Paradigm Production Scope

Scope freeze date: 2026-07-26. `HIDE FOR NOW` is deliberate: the route may render, but its business workflow still depends on legacy JSON or lacks a verified end-to-end PostgreSQL path. The production shell and direct-route guard enforce this matrix.

## Authentication foundation

Login, current-user resolution, session refresh, logout, roles, and role permissions are PostgreSQL-backed. This enables the production shell to authenticate securely, but does not make any hidden business route eligible for activation.

## Studio Employee

| Page | Route | Main Action | Backend Ready | Status | Notes |
|---|---|---|---|---|---|
| Dashboard | `/studio/dashboard` | View work summary | No | HIDE FOR NOW | JSON dashboard data. |
| My Tasks | `/studio/tasks` | Update assigned work | No | HIDE FOR NOW | JSON tasks/comments. |
| Calendar | `/studio/calendar` | Plan work | Partial | HIDE FOR NOW | Personal calendar/to-dos are PostgreSQL; auth/tasks are not. |
| Media Library / Publish / Upload Activity | `/studio/media`, `/studio/publish`, `/studio/uploads` | Media workflow | No | HIDE FOR NOW | JSON metadata/workflow. |
| Notifications / Archive / Trash | `/studio/notifications`, `/studio/archive`, `/studio/trash` | View/manage records | No | HIDE FOR NOW | JSON notification/media state. |

## Studio Admin

| Page | Route | Main Action | Backend Ready | Status | Notes |
|---|---|---|---|---|---|
| Dashboard / Progress / Calendar | `/studio-admin/dashboard`, `/studio-admin/progress`, `/studio-admin/calendar` | Manage work | No/Partial | HIDE FOR NOW | Calendar service exists; portal/auth data is legacy. |
| Events / Team Tasks / Team Management / Assign Task | `/studio-admin/events`, `/studio-admin/tasks`, `/studio-admin/team`, `/studio-admin/tasks/assign` | Create/assign work | No | HIDE FOR NOW | JSON workflow. |
| Media / Review Queue / Publish Packages | `/studio-admin/media`, `/studio-admin/reviews`, `/studio-admin/publications` | Review/publish media | No | HIDE FOR NOW | JSON records; package schema is not wired. |
| Announcements / Upload Activity / Activity Logs | `/studio-admin/announcements`, `/studio-admin/uploads`, `/studio-admin/activity` | Operations | No | HIDE FOR NOW | JSON records. |

## Manager

| Page | Route | Main Action | Backend Ready | Status | Notes |
|---|---|---|---|---|---|
| Dashboard / Calendar | `/manager/dashboard`, `/manager/calendar` | View operations | No/Partial | HIDE FOR NOW | Manager is a separate role; calendar API exists but core data/auth is legacy. |
| Departments / All Tasks / Assign Task / Progress | `/manager/departments`, `/manager/tasks`, `/manager/assign-task`, `/manager/progress` | Cross-department management | No | HIDE FOR NOW | JSON services. |
| Media Overview / Reports / Department Activity | `/manager/media`, `/manager/reports`, `/manager/activity` | Monitor operations | No | HIDE FOR NOW | JSON services. |

## Account Manager

| Page | Route | Main Action | Backend Ready | Status | Notes |
|---|---|---|---|---|---|
| Dashboard / My Tasks / Calendar | `/account-manager/dashboard`, `/account-manager/tasks`, `/account-manager/calendar` | Manage own work | No/Partial | HIDE FOR NOW | Core services and auth are JSON. |
| Clients & Events / Event Media | `/account-manager/clients`, `/account-manager/media` | Manage assigned entities | No | HIDE FOR NOW | Shared PostgreSQL entity reads/writes not wired. |
| Packages / Studio Requests / Photo Updates / Feedback | `/account-manager/packages`, `/account-manager/studio-requests`, `/account-manager/photo-updates`, `/account-manager/feedback` | Delivery/review | No | HIDE FOR NOW | Legacy workflow; public package service alone is insufficient. |
| Photographer Tasks / Upload Activity | `/account-manager/photography/tasks`, `/account-manager/photography/upload-activity` | Photography workflow | No | HIDE FOR NOW | JSON authorization/workflow state. |
| Studies & Proposals / My Requests / Notifications / Team | `/account-manager/proposals`, `/account-manager/requests`, `/account-manager/notifications`, `/account-manager/team` | Commercial/tracking | No | HIDE FOR NOW | JSON services and notification links. |

## Account Manager Admin

| Page | Route | Main Action | Backend Ready | Status | Notes |
|---|---|---|---|---|---|
| Dashboard / Progress / Calendar | `/account-manager-admin/dashboard`, `/account-manager-admin/progress`, `/account-manager-admin/calendar` | Department oversight | No/Partial | HIDE FOR NOW | Core data/auth remains legacy. |
| Events / Tasks / Team / Assign Task / Assignments / Clients | `/account-manager-admin/events`, `/account-manager-admin/tasks`, `/account-manager-admin/team`, `/account-manager-admin/tasks/assign`, `/account-manager-admin/assignments`, `/account-manager-admin/clients` | Create/assign shared work | No | HIDE FOR NOW | JSON services. |
| Studio Requests / Packages / Photo Updates | `/account-manager-admin/studio-requests`, `/account-manager-admin/packages`, `/account-manager-admin/photo-updates` | Delivery monitoring | No | HIDE FOR NOW | Runtime is not PostgreSQL. |
| Photographer Tasks / Uploads / Proposals | `/account-manager-admin/photographer-tasks`, `/account-manager-admin/uploads`, `/account-manager-admin/proposals` | Oversight | No | HIDE FOR NOW | JSON workflow. |
| Announcements / Reports / Activity / Notifications | `/account-manager-admin/announcements`, `/account-manager-admin/reports`, `/account-manager-admin/activity`, `/account-manager-admin/notifications` | Operations | No | HIDE FOR NOW | JSON services. |

## Super Admin

| Page | Route | Main Action | Backend Ready | Status | Notes |
|---|---|---|---|---|---|
| Dashboard / Calendar | `/admin/dashboard`, `/admin/calendar` | System overview | No/Partial | HIDE FOR NOW | Calendar service exists; admin/auth runtime is legacy. |
| Users / Tasks / Roles / Permissions / Departments | `/admin/users`, `/admin/tasks`, `/admin/roles`, `/admin/permissions`, `/admin/departments` | RBAC administration | No | HIDE FOR NOW | JSON persistence; do not expose. |
| Security / 2FA / Password Policy | `/admin/security`, `/admin/2fa`, `/admin/password-policy` | Security configuration | No | HIDE FOR NOW | Incomplete/legacy settings. |
| Notifications / Email Templates / Microsoft / Logs / Configuration | `/admin/notifications`, `/admin/email-templates`, `/admin/microsoft`, `/admin/system-logs`, `/admin/configuration` | System operation | No | HIDE FOR NOW | JSON settings/logs; OneDrive configuration is not production-verified. |

## Removed

The legacy Marketing department route/configuration has already been removed from the repository. No currently mounted production route is classified `REMOVE`; incomplete routes are retained behind `HIDE FOR NOW` to avoid destructive loss of work.

## Navigation and deep-link rule

`shared/frontend/config/productionNavigation.js` contains every visible portal destination and assigns a production status. `AppShell` renders only `ACTIVE` entries. `PortalPage` rejects direct hidden routes with a feature-unavailable state. The top-bar notification bell is hidden unless that portal's notification feature is `ACTIVE`.
