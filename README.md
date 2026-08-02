# Paradigm KMS

This project contains the Paradigm KMS frontend and a Node.js backend with a local JSON database.

> **Project documentation:** Start with the [Project Handbook](docs/PROJECT_HANDBOOK.md).
> It is the maintained map of the architecture, code ownership, commands,
> configuration, data migration, security conventions, and detailed feature guides.

The source is now organized by ownership:

- `app/` contains application entrypoints
- `shared/` contains cross-department frontend and backend code
- `departments/` contains isolated department-specific code
- `frontend/` and `backend/` remain as package/tooling wrappers

## Project Structure

```text
app/
  frontend/
    App.jsx
    main.jsx
    pages/
  backend/
    app.js
    server.js

shared/
  frontend/
    auth/
    components/
    hooks/
    services/
    portals/
    data/
  backend/
    config/
    controllers/
    middleware/
    routes/
    services/
    data/

departments/
  studio/
    frontend/
    backend/
    frontend/
    backend/
  manager/
    frontend/
    backend/
  account-management/
    frontend/
    backend/
  admin/
    frontend/
    backend/
  registry.js

frontend/
  index.html
  src/
    main.jsx
  package.json

backend/
  src/
    app.js
    server.js
  package.json
```

The app still runs as separate frontend and backend workspaces, but the actual source now lives in department-first folders so each department can evolve in isolation.

## What It Does

- The frontend renders the Paradigm KMS login and dashboard
- The backend exposes `/api/health`, `/api/message`, `/api/db/*`, and portal/media APIs
- Local data is stored in `shared/backend/data/database.json`
- In production, the backend can also serve the built frontend from `frontend/dist`

## Access

Use a local employee account from your development database to sign in. Rotate any seeded passwords before using the app outside local development.

## Run It

### 1. Install dependencies

```bash
cd /Users/mohab/Desktop/dev/paradigm
npm install
```

### 2. Start the backend

```bash
PORT=3002 npm run dev:backend
```

### 3. Start the frontend

```bash
npm run dev:frontend
```

Open the frontend URL printed by Vite, usually `http://localhost:5173`.

## Connect OneDrive

To enable the OneDrive OAuth flow, set these backend environment variables before starting `dev:backend`:

```bash
export PORT=3002
export FRONTEND_URL=http://localhost:5173
export PUBLIC_API_URL=http://localhost:3002
export ONEDRIVE_CLIENT_ID=your-microsoft-app-client-id
export ONEDRIVE_CLIENT_SECRET=your-microsoft-app-client-secret
export ONEDRIVE_TENANT_ID=common
export ONEDRIVE_REDIRECT_URI=http://localhost:3002/api/integrations/onedrive/callback
```

Then register the same redirect URI in your Microsoft Entra app. Once those values are present, the dashboard `Connect OneDrive` button will launch the sign-in flow.

## Studio Department Portal

The Studio portal is available under `/studio/*` and uses the existing dark Paradigm shell. It now includes:

- Dashboard, My Tasks, Media Library, Upload Media, Edit Metadata, PR Preparation, Publish, Reviews, Notes, Upload Activity, Notifications, Archive, and Trash
- Backend-enforced Studio Employee scoping for assigned work
- Studio Manager access through the existing `studio_admin` role
- Immutable media-version records for originals and edited versions
- Separate archive and soft-trash states
- PR package review and publish status transitions
- Private Studio notes that are not exposed through Account Manager APIs

Development/demo workflow seeding is opt-in through
`PARADIGM_ENABLE_DEMO_SEED=true`; normal read requests do not publish or mutate
Studio data. The OneDrive integration remains behind the existing Microsoft
Graph connection; without credentials, Studio uploads are registered as
workflow/storage metadata so the portal can be developed locally without
returning provider tokens to the browser.

## Account Manager Portal

The Account Manager portal is available under `/account-manager/*`. It includes
the pinned workflow-grouped navigation, assigned Clients & Events, event
workspaces, published package review, resource-scoped feedback and Studio
requests, photographer upload links/tasks, photo updates, proposals, request
tracking, notifications, and permission-controlled team management.

The Account Manager dashboard uses one scoped aggregate endpoint for the
authenticated profile, portfolio metrics, urgency-sorted attention items,
operational trend data, current responsibility, milestone-based active work,
and workflow distribution. Its responsive grid uses accessible SVG charts,
active/attention/completed work views, session-preserved filters, and direct
links into the authorized event, package, request, upload, or update workflow.

Backend resource policies restrict ordinary Account Managers to assigned
clients/events, owned requests, and packages explicitly published to them.
Published package versions and photographer originals are preserved; revisions
create new workflow/version records. Studio-internal messages, notes, drafts,
OneDrive credentials, and configuration are never part of Account Manager
responses. See [the Account Manager architecture and security guide](docs/account-manager-portal.md).

Run `npm run test:account-manager` for the isolated authorization, assignment,
publishing, media-access, Studio-ticket privacy, photo-version, proposal, upload,
session, and workflow policy regression suite.

The separate Account Manager Admin portal at `/account-manager-admin/*` adds
department-wide workload, task lifecycle, assignments, safe workflow monitoring,
one-way announcements, reports, notifications, and scoped activity logs. See
[the Account Manager Admin guide](docs/account-manager-admin-portal.md).

## Appearance, language, and notifications

Users can select Light, Dark, or System appearance and English or Arabic. Before sign-in, safe display choices are kept locally; after sign-in, `/api/me/preferences` is the source of truth. Arabic changes the document `lang` and `dir` attributes to provide RTL layout.

Notifications are stored as recipient-scoped events and are rendered in the recipient's current language. The API supports list, unread count, read/unread, read-all, dismiss, and an authorization-checked open action. Run `npm run test:i18n` to verify that English and Arabic translation keys match.

## Paradigm OneDrive Storage

The Microsoft 365 storage workflow uses app-only Microsoft Graph access to a Paradigm-owned SharePoint document library or OneDrive for Business drive. Photographers receive an application upload link, not a OneDrive share link or Microsoft token.

Required production-oriented configuration:

```bash
MICROSOFT_TENANT_ID=
MICROSOFT_CLIENT_ID=
MICROSOFT_CLIENT_SECRET=
MICROSOFT_CLIENT_CERTIFICATE_PATH=
MICROSOFT_CLIENT_CERTIFICATE_THUMBPRINT=
MICROSOFT_SITE_HOSTNAME=
MICROSOFT_SITE_PATH=
MICROSOFT_SITE_ID=
MICROSOFT_DRIVE_ID=
MICROSOFT_LIBRARY_NAME=
MICROSOFT_ROOT_FOLDER_NAME="Paradigm Image Library"
MICROSOFT_GRAPH_BASE_URL=https://graph.microsoft.com/v1.0
MICROSOFT_AUTH_MODE=client_secret
ONEDRIVE_UPLOAD_MODE=direct_upload_session
ONEDRIVE_UPLOAD_CHUNK_SIZE_BYTES=10485760
ONEDRIVE_MAX_CONCURRENT_UPLOADS=3
ONEDRIVE_REQUEST_TIMEOUT_MS=60000
ONEDRIVE_MAX_RETRIES=5
ONEDRIVE_DRY_RUN=true
```

Storage commands:

```bash
npm run storage:validate
npm run storage:inspect
npm run storage:bootstrap -- --dry-run
npm run storage:bootstrap -- --apply
npm run storage:test-connection
npm run storage:sync
npm run storage:sync:status
npm run storage:reconcile
npm run test:storage
npm run test:storage:integration
```

Commands that contact Microsoft Graph require real Microsoft credentials. `storage:bootstrap -- --apply` is the first command that writes to the configured drive root; event folder trees are created only when explicitly provisioning an event or creating a photographer upload request. Full setup notes live in `docs/onedrive/`.

## Build for Production

For the full release procedure—including every portal, persistent data,
authentication, OneDrive, Railway, verification, updates, and rollback—use the
[Paradigm KMS Production Publishing Guide](docs/production-publishing.md).

```bash
npm run build
```

Then start the backend with:

```bash
npm start
```

If `frontend/dist` exists, the backend serves it automatically.
Apply Supabase schema migrations separately with `npm run db:migrate` when
`DATABASE_URL` is configured.

## Deploy To Railway

This repo can run on Railway as a single service:

- Railway builds the frontend with `npm run build`
- Railway starts the backend with `npm start`
- The backend serves `frontend/dist` in production
- Railway should deploy only the main app files, not local `node_modules` or the unrelated `product managment/` tree
- The repo should use `npm` for Railway deploys, so keep the root `package-lock.json` and do not add a root `pnpm-lock.yaml`

### 1. Push the repo to GitHub

Railway works best when this project is in a GitHub repository.

### 2. Create a Railway project

- Open Railway
- Create a new project
- Choose `Deploy from GitHub repo`
- Select this repository

### 3. Railway will use these commands

This repo includes [railway.json](railway.json), so Railway will use:

```bash
npm ci && npm run build
```

for build, and:

```bash
npm start
```

for runtime.

Run Supabase schema migrations separately with:

```bash
npm run db:migrate
```

If Railway previously detected `pnpm`, redeploy after this commit so Nixpacks re-evaluates the repo with the root `pnpm-lock.yaml` removed.

### 3.1. Check the Railway watch pattern

If Railway still skips deploys after pushes, open the Railway service settings and make sure the watch path is not limited to only `/backend/**`.

Use either:

```text
/
```

or remove the custom watch pattern entirely so frontend and shared file changes also trigger deploys.

### 4. Add environment variables in Railway

Set these in the Railway service variables panel. `NODE_ENV`, `DATABASE_URL`,
and `STORAGE_ENCRYPTION_KEY` are not optional: the backend refuses to boot if
`NODE_ENV=production` has no `DATABASE_URL` configured, and persistence-mode
selection is keyed on `DATABASE_URL` presence (not on `NODE_ENV` alone) to
prevent silently falling back to ephemeral, per-instance storage — see
`shared/backend/config/env.js` and `PRODUCTION_READINESS_REVIEW.md`.

```bash
NODE_ENV=production
DATABASE_URL=postgresql://...  # required; see docs/production-publishing.md
STORAGE_ENCRYPTION_KEY=your-long-random-secret  # required before any integration secret can be saved
HOST=0.0.0.0
FRONTEND_URL=https://your-app-name.up.railway.app
PUBLIC_API_URL=https://your-app-name.up.railway.app
```

If you use OneDrive in production, also add:

```bash
ONEDRIVE_CLIENT_ID=your-microsoft-app-client-id
ONEDRIVE_CLIENT_SECRET=your-microsoft-app-client-secret
ONEDRIVE_TENANT_ID=common
ONEDRIVE_REDIRECT_URI=https://your-app-name.up.railway.app/api/integrations/onedrive/callback
```

### 5. Important note about the database

Production business data is PostgreSQL-only, driven by `DATABASE_URL` (see
step 4). The legacy local JSON file at `shared/backend/data/database.json` is
a development/test convenience only — it is git-ignored, refuses to load
whenever `DATABASE_URL` is configured or `NODE_ENV=production`, and is not
durable across container restarts. Do not configure `PARADIGM_DATABASE_FILE`
or a JSON database volume in production. Apply schema migrations with
`npm run db:migrate` (Railway runs this automatically as the
`preDeployCommand` in `railway.json`).

**Keep the web service and every worker at a single replica for now.** The
generic workflow-data cache (`shared/backend/services/postgresRows.service.js`)
is loaded into memory once at process boot and does not sync across processes,
so horizontal scaling can silently diverge or drop data until that cache is
re-architected — see finding B2 in `PRODUCTION_READINESS_REVIEW.md`.

For the full staged release procedure, follow
[`docs/production-publishing.md`](docs/production-publishing.md).
