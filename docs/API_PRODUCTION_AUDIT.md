# API Production Audit

The following endpoints have PostgreSQL-backed implementations. They require authenticated users and server-side permissions.

| Method | Route | Purpose | Role / permission | Table | Status |
|---|---|---|---|---|---|
| POST | `/api/auth/login` | Verify credentials and create opaque session | Recognized active role | `profiles`, `roles`, `role_permissions`, `security_sessions` | READY SERVICE |
| GET | `/api/auth/me` | Return safe current user | Authenticated session | Same | READY SERVICE |
| POST | `/api/auth/refresh` | Extend valid session | Authenticated session | `security_sessions` | READY SERVICE |
| POST | `/api/auth/logout` | Revoke current session | Authenticated session | `security_sessions` | READY SERVICE |

| Method | Route | Purpose | Role / permission | Table | Status |
|---|---|---|---|---|---|
| GET | `/api/calendar/events` | List authorized calendar events | `calendar.read` | `calendar_events` | READY SERVICE |
| POST | `/api/calendar/events` | Create calendar event | `calendar.create` | `calendar_events` | READY SERVICE |
| PATCH | `/api/calendar/events/:id` | Update authorized calendar event | `calendar.update` | `calendar_events` | READY SERVICE |
| DELETE | `/api/calendar/events/:id` | Delete authorized calendar event | `calendar.delete` | `calendar_events` | READY SERVICE |
| GET | `/api/todos` | List authorized to-dos | `todos.read` | `todos` | READY SERVICE |
| POST | `/api/todos` | Create to-do | `todos.create` | `todos` | READY SERVICE |
| PATCH | `/api/todos/:id` | Update/to complete a to-do | `todos.update` | `todos` | READY SERVICE |
| DELETE | `/api/todos/:id` | Delete to-do | `todos.update` | `todos` | READY SERVICE |

All other mounted portal/notification/media endpoints are **not production-ready**: their current service chain reaches `localDatabase.service.js` or otherwise lacks a verified PostgreSQL implementation. They are hidden by the production scope freeze and must not be treated as production APIs.
