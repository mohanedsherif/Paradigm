# Final Production Matrix

| Role | Features in current navigation | Status |
|---|---|---|
| Studio Employee | Dashboard, Tasks, Calendar, Media, Publish, Uploads, Notifications, Archive, Trash | HIDE FOR NOW |
| Studio Admin | Dashboard, Progress, Calendar, Events, Tasks, Team, Assign Task, Media, Reviews, Publications, Announcements, Uploads, Activity | HIDE FOR NOW |
| Manager | Dashboard, Calendar, Departments, Tasks, Assign Task, Progress, Media, Reports, Activity | HIDE FOR NOW |
| Account Manager | Dashboard, Tasks, Calendar, Clients, Media, Packages, Studio Requests, Photo Updates, Feedback, Photographer Tasks, Upload Activity, Proposals, Requests, Notifications, Team | HIDE FOR NOW |
| Account Manager Admin | Dashboard, Progress, Calendar, Events, Tasks, Team, Assign Task, Assignments, Clients, Studio Requests, Packages, Photo Updates, Photographer Tasks, Uploads, Proposals, Announcements, Reports, Activity, Notifications | HIDE FOR NOW |
| Super Admin | Dashboard, Calendar, Users, Tasks, Roles, Permissions, Departments, Security, 2FA, Password Policy, Notifications, Email Templates, Microsoft, System Logs, Configuration | HIDE FOR NOW |

Build Now: 0. Hidden: 80 route entries. Removed: Marketing department (pre-existing removal). This is a fail-closed production freeze, not a claim that the application is ready to ship.

Authentication foundation: PostgreSQL-backed users, roles, permissions, and opaque sessions are complete. No portal feature is reactivated by this milestone.
