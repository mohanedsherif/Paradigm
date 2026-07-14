# Paradigm KMS Production Publishing Guide

This guide publishes the complete Paradigm KMS system as one production service:

- shared login and user preferences
- Super Admin and administration APIs
- Studio Admin and Studio Employee portals
- Account Manager portal
- Manager and Marketing portals
- public photographer upload links
- notifications, media, package, request, and OneDrive workflows

The frontend is built into `frontend/dist`. The Node.js backend serves that
directory and all `/api/*` routes, so one deployment and one public HTTPS domain
publish the entire system.

## 1. Production architecture

```text
Browser
  -> HTTPS application domain
     -> Node.js / Express
        -> /api/* backend routes
        -> frontend/dist React application
        -> persistent database.json volume
        -> Microsoft Graph / SharePoint / OneDrive
```

Use a single application instance while the system uses the JSON database. The
file store does not support safe concurrent writes from multiple replicas. Move
the data layer to a managed transactional database before enabling horizontal
scaling.

## 2. Prerequisites

- Node.js 20 or newer
- npm and the committed root `package-lock.json`
- an HTTPS domain
- persistent storage mounted outside the application source tree
- a Microsoft Entra application and SharePoint/OneDrive drive when storage is enabled
- a protected backup of the current production database before every release

Never publish `node_modules`, `.env`, `.env.local`, local logs, or development
credentials. Never enable demo seed behavior in production.

## 3. Release validation

Run from the repository root before publishing:

```bash
npm ci
npm run test:i18n
npm run test:account-manager
npm run test:storage
npm run build
```

Microsoft Graph integration tests are opt-in and require a safe test tenant:

```bash
npm run test:storage:integration
```

The production artifact is `frontend/dist`. Do not deploy a development Vite
server.

## 4. Required environment variables

Set secrets in the hosting provider's secret manager, not in Git.

```dotenv
NODE_ENV=production
HOST=0.0.0.0
PORT=3002

# Use the same HTTPS origin for the recommended single-service deployment.
FRONTEND_URL=https://kms.example.com
PUBLIC_API_URL=https://kms.example.com

# Mount this directory as persistent storage.
PARADIGM_DATABASE_FILE=/data/paradigm/database.json

# Generate a long random production-only secret. Never rotate it without a plan
# for values already encrypted with the previous key.
STORAGE_ENCRYPTION_KEY=replace-with-a-long-random-production-secret

AUTH_COOKIE_SECURE=true
AUTH_COOKIE_SAME_SITE=lax
AUTH_SESSION_TTL_MS=28800000
AUTH_REMEMBER_SESSION_TTL_MS=2592000000
AUTH_LOGIN_MAX_ATTEMPTS=5
AUTH_LOGIN_WINDOW_MS=900000
AUTH_LOGIN_BLOCK_MS=900000
JSON_BODY_LIMIT=20mb
PARADIGM_ENABLE_DEMO_SEED=false
```

The platform normally supplies `PORT`; keep that supplied value. `SameSite=lax`
is appropriate when the frontend and API use the same origin. If they are hosted
on different sites, use `AUTH_COOKIE_SAME_SITE=none`, keep
`AUTH_COOKIE_SECURE=true`, set `FRONTEND_URL` to the exact frontend origin, and
set `VITE_API_BASE_URL` during the frontend build.

## 5. Persistent database preparation

The current data store is a JSON file. Production must point
`PARADIGM_DATABASE_FILE` at a persistent mounted volume. Do not point it into the
Git checkout or `frontend/dist`.

For an existing environment:

1. Stop writes to the old service.
2. Back up the current database file.
3. Copy it to the mounted path configured by `PARADIGM_DATABASE_FILE`.
4. Confirm that the runtime user can read and write the file and its directory.
5. Start exactly one application replica.

If the configured file does not exist, the application creates a starter
database containing development accounts. Do not expose that deployment to the
internet. Sign in through a trusted network, replace every starter password,
disable unused accounts, and verify role assignments before opening access.

Back up the database before every deployment and before changing permissions,
storage configuration, or workflow data. A code rollback does not restore data;
database restoration is a separate, deliberate operation.

## 6. Microsoft storage configuration

Account Managers cannot change OneDrive configuration. Configure it through
deployment secrets and the authorized administrative workflow.

```dotenv
MICROSOFT_TENANT_ID=your-directory-tenant-id
MICROSOFT_CLIENT_ID=your-application-client-id
MICROSOFT_CLIENT_SECRET=your-application-client-secret
MICROSOFT_AUTH_MODE=client_secret

MICROSOFT_SITE_HOSTNAME=yourtenant.sharepoint.com
MICROSOFT_SITE_PATH=/sites/YourStudioSite
MICROSOFT_DRIVE_ID=your-stable-drive-id
MICROSOFT_LIBRARY_NAME=Documents
MICROSOFT_ROOT_FOLDER_NAME=Paradigm-Studio
MICROSOFT_GRAPH_BASE_URL=https://graph.microsoft.com/v1.0

ONEDRIVE_UPLOAD_MODE=direct_upload_session
ONEDRIVE_UPLOAD_CHUNK_SIZE_BYTES=10485760
ONEDRIVE_MAX_CONCURRENT_UPLOADS=3
ONEDRIVE_REQUEST_TIMEOUT_MS=60000
ONEDRIVE_MAX_RETRIES=5
ONEDRIVE_DRY_RUN=true
```

Validate the target before enabling writes:

```bash
npm run storage:validate
npm run storage:inspect
npm run storage:test-connection
npm run storage:bootstrap -- --dry-run
```

After the dry run has been reviewed by an authorized administrator:

```bash
npm run storage:bootstrap -- --apply
```

Set `ONEDRIVE_DRY_RUN=false` only after validation. The application stores stable
`driveId` and `itemId` values; paths are display and organization metadata, not
the only identifiers.

If delegated OAuth is also used, register this exact callback in Microsoft Entra:

```text
https://kms.example.com/api/integrations/onedrive/callback
```

and set:

```dotenv
ONEDRIVE_REDIRECT_URI=https://kms.example.com/api/integrations/onedrive/callback
```

## 7. Build and start on a Linux server

```bash
npm ci
npm run build
npm start
```

The backend serves the compiled React application automatically when
`frontend/dist` exists. Terminate TLS at a trusted reverse proxy or hosting
platform and forward requests to the application port. Preserve the original
host and HTTPS forwarding headers; Express trusts the first proxy.

Check the service locally from the host:

```bash
curl --fail http://127.0.0.1:3002/api/health
```

Use a process supervisor such as systemd, a container orchestrator, or the
hosting platform's service manager. Do not use `npm run dev:backend` in
production.

## 8. Publish the complete system on Railway

The committed `railway.json` defines the health check and runtime command.

1. Push the reviewed release commit to the production branch.
2. In Railway, create one service from this GitHub repository.
3. Set the build command to `npm ci && npm run build`.
4. Set the start command to `npm start`.
5. Add a Railway Volume and mount it at `/data/paradigm`.
6. Add all variables from the required environment section, using
   `PARADIGM_DATABASE_FILE=/data/paradigm/database.json`.
7. Add Microsoft variables only after the Entra and SharePoint configuration is ready.
8. Configure the custom HTTPS domain and update `FRONTEND_URL`, `PUBLIC_API_URL`,
   and the Microsoft redirect URI to that final domain.
9. Keep the service replica count at one while using the JSON database.
10. Deploy and wait for `/api/health` to pass.

The Railway watch path must include the whole repository. Use `/` or remove the
custom watch pattern so edits under `app/`, `shared/`, `departments/`, and
`frontend/` all trigger deployment.

## 9. Post-deployment verification

Verify the public health endpoint first:

```bash
curl --fail https://kms.example.com/api/health
```

Then verify the system in a private browser session:

- login, logout, session expiry, and blocked invalid logins
- Light, Dark, and System themes
- English and Arabic, including the complete RTL layout
- Super Admin permissions and user/role administration
- Studio Admin and Studio Employee workflows
- Account Manager assigned-client and assigned-event scoping
- event creation and contextual Studio requests
- photographer upload link creation and a small test upload
- preservation of the photographer original after an edited version is created
- package publishing, immutable version review, approval, and change requests
- image-level feedback and photo-update version creation
- proposal creation using only authorized media
- notification deep links and permission revalidation
- confirmation that Studio private notes and internal messages are absent from
  Account Manager responses
- confirmation that Account Managers cannot access OneDrive administration

Review application logs during these checks without logging cookies, tokens,
passwords, Microsoft secrets, upload URLs, or private message content.

## 10. Publishing an update

For each update:

1. Put the release through the validation commands in section 3.
2. Back up the production database and verify the backup can be read.
3. Record the current release commit for rollback.
4. Deploy the new commit without deleting or replacing the persistent volume.
5. Wait for the health check.
6. Run the post-deployment smoke checks for the changed workflows.
7. Monitor errors, failed uploads, authentication failures, and storage jobs.

Frontend changes, backend changes, shared code, and every department portal are
published together by the same build. No separate Account Manager deployment is
required.

## 11. Rollback

If the release is unhealthy:

1. Stop incoming writes when data compatibility may be affected.
2. Redeploy the previously recorded release commit.
3. Keep the persistent volume attached.
4. Restore the database backup only when the failed release changed data in an
   incompatible or corrupting way.
5. Re-run the health and role-based smoke checks.

Never roll back by replacing `database.json` with the repository copy. Never
delete the storage volume as part of an application rollback.

## 12. Production readiness limitation

The persistent JSON database is suitable only for a controlled single-instance
deployment. Before higher traffic, multiple replicas, zero-downtime rolling
deployments, or stronger disaster-recovery requirements, migrate the database
to PostgreSQL or another managed transactional database and add a tested schema
migration and backup strategy.
