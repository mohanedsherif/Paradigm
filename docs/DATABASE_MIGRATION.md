# Database Migration

## Current state

Supabase forward migrations exist in `supabase/migrations/202607260001_initial_schema.sql` through `202607260004_client_packages.sql`. They create PostgreSQL structures for roles, profiles, clients, events, tasks, task messages/attachments, media, calendar events, todos, notifications, settings, audit logs, automation, and package delivery/review records.

`scripts/migrate-json-to-postgres.js` is an idempotent import for normalized users/profiles, clients, events, and tasks, plus every remaining workflow collection and legacy storage object. It does not delete `database.json` and reports imported, duplicate, and failed records.

## Authentication (P0)

Migration `202607260005_auth_postgres.sql` adds `profiles.username`, `profiles.password_hash`, `profiles.last_login_at`, case-insensitive unique identity indexes, and PostgreSQL session indexes. The custom opaque-token implementation now reads profiles, roles, role permissions, and `security_sessions` only from PostgreSQL.

The importer synchronizes the six supported application roles and their current permission strings into `roles`, `permissions`, and `role_permissions`, then imports only users with a valid email, recognized role, and existing scrypt password hash. Unknown roles and malformed users are reported and skipped; they are never promoted.

## Source mapping

| Legacy collection | PostgreSQL target | Status |
|---|---|---|
| `users` | `profiles`, `roles`, `permissions`, `role_permissions` | PostgreSQL importer and runtime authentication complete. |
| `sessions` | `security_sessions` | PostgreSQL runtime authentication complete; legacy sessions are intentionally not imported. |
| `clients` | `clients` | Importer available. |
| `events` | `events` | Importer available. |
| `tasks` | `tasks` | Importer available. |
| Browser calendar events / to-dos | `calendar_events` / `todos` | UI migrated to `/api/calendar/events` and `/api/todos`. |
| Media, studio packages/reviews, notifications, photographer data, settings and portal workflow records | `application_records` / `application_storage_objects` compatibility store | PostgreSQL runtime and full importer complete; records can be normalized per domain without a JSON runtime dependency. |

## Safe execution order

1. Back up PostgreSQL and the legacy JSON file.
2. Apply all forward migrations; do not reset or drop application tables.
3. Run `npm run db:migrate-legacy` with `DATABASE_URL` set.
4. Validate counts and client/event/task relationships.
5. Migrate authentication and every remaining service read/write path.
6. Enable each feature in the production navigation only after its role/API tests pass.

## Production persistence rule

Authentication and all mounted business services require PostgreSQL in production. `dataStore.service.js` conditionally loads the filesystem adapter only outside production; production loads and hydrates `postgresRows.service.js` and waits for queued writes before sending API responses. There is no JSON fallback when PostgreSQL is missing or unavailable.
