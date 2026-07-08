# Paradigm KMS

This project contains the Paradigm KMS frontend and a Node.js backend with a local JSON database.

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
  marketing/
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

## Build for Production

```bash
npm run build
```

Then start the backend with:

```bash
npm start
```

If `frontend/dist` exists, the backend serves it automatically.
