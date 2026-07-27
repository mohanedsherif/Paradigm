# Paradigm Data Source Policy

## Production authority

PostgreSQL/Supabase is the only authority for production business data. The browser must use authenticated APIs (or deliberately reviewed Supabase RLS operations); it must never read a domain JSON file.

OneDrive stores file binaries only. PostgreSQL stores the corresponding media metadata, ownership, workflow state, OneDrive IDs/paths/URLs, and audit history.

## Allowed non-database storage

| Store | Allowed use |
|---|---|
| JSON | Static package metadata, static template assets, development seed input, and test fixtures only. Never runtime production records. |
| `localStorage` | Theme, language, and sidebar state only. |
| `sessionStorage` | Ephemeral, non-sensitive UI filters only. |
| PostgreSQL/Supabase | Users/profiles, role mappings, sessions, clients, events, tasks, calendar items, to-dos, media metadata, packages, reviews, notifications, settings, and audit logs. |

## Runtime rule

`shared/backend/services/localDatabase.service.js` rejects use when `NODE_ENV=production`. This is intentionally fail-closed: an unavailable database must produce an error, never a JSON/mock fallback.

## Migration gate

A feature may be marked `ACTIVE` in `shared/frontend/config/productionNavigation.js` only after its reads, writes, authorization, loading/error/empty states, and deep links have been verified against PostgreSQL/Supabase.
