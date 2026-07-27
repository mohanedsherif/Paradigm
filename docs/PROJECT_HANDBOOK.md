# Paradigm KMS Project Handbook

This is the starting point for anyone maintaining Paradigm KMS. It describes
the current code layout, how the application runs, and where to make common
changes. It is intentionally an index rather than a duplicate of the source:
follow the linked feature guides for detailed workflows.

## Purpose

Paradigm KMS is an internal workflow and media-management system. It provides
role-specific portals for Studio, Studio Admin, Managers, Account Managers,
Account Manager Admins, and Super Admins. The application supports event and
client work, media packages, Studio requests, photographer uploads,
notifications, calendars/tasks, account-management operations, and optional
Microsoft 365/OneDrive storage.

## Architecture at a glance

```text
React/Vite browser app
  └─ app/frontend + departments/*/frontend + shared/frontend
       └─ JSON API (/api)
            └─ Express app (app/backend/app.js)
                 ├─ shared backend routes, services, policies, middleware
                 ├─ department-owned routes
                 ├─ PostgreSQL/Supabase when DATABASE_URL is configured
                 ├─ local JSON data for development/legacy workflows
                 └─ Microsoft Graph/OneDrive for optional media storage
```

The backend is the authorization source of truth. Frontend route gates are a
usability measure only; every protected API route must remain protected by
server middleware and permissions.

## Repository map

| Location | Responsibility |
| --- | --- |
| `app/frontend/` | Application composition: router, pages, global styles, preferences, notifications, and i18n. |
| `app/backend/` | Express application and server entry points. |
| `departments/` | Department-owned frontend portal pages/configuration and protected backend routes. |
| `departments/registry.js` | Role redirects, portal registration, resource endpoints, and frontend page-permission lookup. |
| `shared/frontend/` | Reusable auth, components, portal views, hooks, API client, and visual components. |
| `shared/backend/` | Shared configuration, routes, controllers, middleware, policies, services, data access, tests, and workers. |
| `frontend/` and `backend/` | Workspace wrappers and build/dev scripts; they re-export or start the code under `app/`. |
| `supabase/migrations/` | Versioned PostgreSQL schema migrations. |
| `infrastructure/supabase/` | Local Supabase stack configuration. |
| `config/storage-taxonomy.yaml` | Canonical media/storage category taxonomy. |
| `scripts/` | Database backup, restore, and JSON-to-PostgreSQL migration tools. |
| `docs/` | Operational and feature-specific documentation. |
| `template/` | Third-party/dashboard template assets; not application source. |

Generated output is `frontend/dist/`. Never edit it directly.

## Roles and portal locations

| Role | Default portal |
| --- | --- |
| `studio` | `/studio/dashboard` |
| `studio_admin` | `/studio-admin/dashboard` |
| `manager` | `/manager/dashboard` |
| `account_manager` | `/account-manager/dashboard` |
| `account_manager_admin` | `/account-manager-admin/dashboard` |
| `super_admin` | `/admin/dashboard` |

Role redirects are defined in `departments/registry.js`. The permission model
and role inheritance are defined in `shared/backend/config/permissions.js`.
Keep the registry, department configuration, and backend route policy aligned
when adding a page or role.

## Local development

Requirements: a current Node.js LTS release and npm.

```bash
npm install
PORT=3001 npm run dev:backend
npm run dev:frontend
```

Vite prints the browser URL (normally `http://localhost:5173`). The frontend
proxies API requests to the backend; use the same backend port in your local
environment configuration if you override it.

Useful commands:

```bash
npm run build                     # production frontend build
npm start                         # production-style backend server
npm run test:i18n                 # verify translation key parity
npm run test:account-manager      # account-management policy regression suite
npm run test:storage              # storage unit tests
npm run test:storage:integration  # integration tests (requires valid configuration)
npm run storage:validate          # validate Microsoft storage configuration
npm run storage:inspect           # inspect configured storage state
npm run db:migrate-legacy         # migrate legacy JSON data to PostgreSQL
npm run db:backup                 # backup database
npm run db:restore                # restore database
npm run worker:automation         # run automation queue worker
```

## Configuration and secrets

The backend loads `.env` and `.env.local`; neither is committed. Use
`.env.example` as the safe starting template. `shared/backend/config/env.js`
is the definitive list of supported variables and defaults.

Important groups:

- Runtime: `PORT`, `HOST`, `FRONTEND_URL`, `PUBLIC_API_URL`, `NODE_ENV`.
- Persistence: `DATABASE_URL`, `DATABASE_POOL_SIZE`, `SUPABASE_URL`,
  `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`.
- Authentication: `AUTH_*` session, cookie, and login-throttling variables.
- Encryption: `STORAGE_ENCRYPTION_KEY` or `APP_ENCRYPTION_KEY`.
- Microsoft/OneDrive: `MICROSOFT_*`, `AZURE_*`, `ONEDRIVE_*`.

Never put database URLs, Supabase secret keys, Microsoft client secrets,
tokens, or encryption keys in frontend code, docs, fixtures, or git history.

## Backend request flow

`app/backend/app.js` composes the API. It sets CORS and security headers,
attaches a request context, parses JSON, registers routes, and finishes with
the not-found and error middleware.

Route groups:

| Group | Location | Notes |
| --- | --- | --- |
| Health and messages | `shared/backend/routes/health.routes.js`, `message.routes.js` | Basic system/API endpoints. |
| Authentication | `auth.routes.js` | Login/session lifecycle and current-user access. |
| Preferences | `preferences.routes.js` | Theme and language preference persistence. |
| Workflow/public review | `workflow.routes.js`, `publicReview.routes.js` | Cross-portal workflow operations and public review access. |
| Media/storage | `media.routes.js`, `storage.routes.js` | Workspace media operations and storage integration. |
| Department portals | `portal.routes.js` → `departments/*/backend/routes.js` | Authenticated, permission-scoped portal APIs. |
| Administration | `database.routes.js`, `integrations.routes.js` | Restricted to `super_admin`. |

Use `requireAuth`, `requireAnyRole`, and `requirePermission` from
`shared/backend/middleware/auth.middleware.js` for any new protected API.
Services belong in `shared/backend/services/`; routes should remain thin and
delegate business rules to services/policies.

## Data and migrations

The project is transitioning from legacy JSON data to PostgreSQL/Supabase:

- `shared/backend/data/database.json` is local/legacy development data and is
  ignored by git.
- `shared/backend/db/` contains PostgreSQL client/repositories.
- `supabase/migrations/` is the append-only schema migration history.
- `scripts/migrate-json-to-postgres.js` performs the legacy migration.

Do not hand-edit production data. Add a new ordered SQL migration for schema
changes, and update repositories/services together. See
[Database migration](DATABASE_MIGRATION.md) and
[Data source policy](DATA_SOURCE_POLICY.md).

## Frontend conventions

`app/frontend/App.jsx` owns application-level routing and providers.
Department portal configuration supplies navigation and pages; reusable views
live in `shared/frontend/`.

- Make reusable UI changes under `shared/frontend/`; keep department-specific
  behavior under its department.
- Use `shared/frontend/services/api.js` for authenticated API calls.
- Protect portal routes with the existing auth/role mechanisms, but always add
  the equivalent backend protection.
- Add both English and Arabic translations. Run `npm run test:i18n` after
  changing visible copy.
- Use semantic CSS variables in `app/frontend/styles.css`, support light/dark
  themes, and use logical CSS properties so Arabic RTL remains correct.
- Do not modify `frontend/dist/`; rebuild it with `npm run build`.

## OneDrive and storage

Storage is accessed server-side through Microsoft Graph. Browser users receive
application upload flows rather than Microsoft access tokens. Storage services
implement a provider abstraction in `shared/backend/services/storage/` with
mock and OneDrive implementations.

Start with [OneDrive architecture](onedrive/ARCHITECTURE.md), then follow
[Entra setup](onedrive/ENTRA_SETUP.md), [permissions](onedrive/PERMISSIONS.md),
and [operations](onedrive/OPERATIONS.md). Validate configuration before any
write operation; `storage:bootstrap -- --apply` writes to the configured drive.

## Test and change checklist

For a typical feature change:

1. Locate the owning department and the shared service/policy involved.
2. Implement server-side authorization before frontend access.
3. Update portal navigation/permissions only when the user should see a new page.
4. Add or update a focused Node test in `shared/backend/tests/` for security,
   workflow, or storage behavior.
5. Run the narrow test plus `npm run build` for frontend work; also run
   `npm run test:i18n` when translations changed.
6. Update the relevant document in `docs/` and this handbook if the architecture,
   setup, or ownership changed.

## Documentation index

- [Production publishing](production-publishing.md) — deployment, verification, rollback.
- [API production audit](API_PRODUCTION_AUDIT.md) — API deployment/security review.
- [Database migration](DATABASE_MIGRATION.md) — migration process and persistence details.
- [JSON data audit](JSON_DATA_AUDIT.md) — legacy data findings.
- [Data source policy](DATA_SOURCE_POLICY.md) — authoritative data-source rules.
- [Design tokens](design-tokens.md) — visual design variables.
- [Account Manager portal](account-manager-portal.md) — account manager architecture and security.
- [Account Manager Admin portal](account-manager-admin-portal.md) — department administration.
- [OneDrive documentation](onedrive/) — storage architecture, security, setup, and operations.

## Maintenance note

Keep this file factual and concise. When paths, commands, integrations, roles,
or architectural boundaries change, update this handbook in the same pull
request so the next maintainer has an accurate map of the project.
