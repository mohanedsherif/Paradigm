# Paradigm KMS

This project contains the Paradigm KMS frontend and a Node.js backend with a local JSON database:

- `frontend/` contains the React app
- `backend/` contains the Node.js/Express API
- `backend/data/database.json` is created automatically when the backend starts
- the default admin user is created automatically

## Project Structure

```text
frontend/
  index.html
  src/
    App.jsx
    main.jsx
    components/
    hooks/
    pages/
    services/
    styles.css
  package.json
  vite.config.js

backend/
  src/
    app.js
    server.js
    config/
    controllers/
    middleware/
    routes/
    services/
    data/
  package.json
```

## What It Does

- The frontend renders the Paradigm KMS login and dashboard
- The backend exposes `/api/health`, `/api/message`, `/api/db/*`, and `/api/storage/*`
- Local data is stored in `backend/data/database.json`
- In production, the backend can also serve the built frontend from `frontend/dist`

## Default Admin

```text
Username: admin
Password: admin123
```

Change this password from the Admin area after first login.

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

## Build for Production

```bash
npm run build
```

Then start the backend with:

```bash
npm start
```

If `frontend/dist` exists, the backend serves it automatically.
