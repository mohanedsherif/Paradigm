# Codex Notes

## Project

Paradigm KMS is a React frontend with a Node/Express backend and a local JSON database.

- Frontend app: `frontend/`
- Backend API: `backend/`
- Local database: `backend/data/database.json`
- Built frontend output: `frontend/dist/`

## Run Commands

Install dependencies from the repo root:

```bash
npm install
```

Start the backend:

```bash
PORT=3002 npm run dev:backend
```

Start the frontend:

```bash
npm run dev:frontend
```

Build the frontend:

```bash
npm run build
```

## React Bits SideRays

The SideRays component is integrated from React Bits using the JavaScript + CSS variant.

- Dependency: `ogl` in `frontend/package.json`.
- Component: `frontend/src/components/SideRays.jsx`.
- Component CSS: `frontend/src/components/SideRays.css`.
- Global app usage: `frontend/src/App.jsx` renders one fixed `.app-background-rays` layer behind all routes.

The global app wrapper uses `.app-frame` and `.app-content` in `frontend/src/styles.css`. The portal shell intentionally uses a translucent page-level gradient so the global background remains visible in open page areas, while cards and panels stay solid above it.

## React Bits Magic Bento

The Studio Admin dashboard is being reshaped to follow the React Bits `MagicBento` look more closely.

- Local component: `frontend/src/components/MagicBento.jsx`
- Component CSS: `frontend/src/components/MagicBento.css`
- Current portal usage: `frontend/src/portals/PortalPage.jsx`

Important implementation notes:

- This repo does not currently include `gsap`, so the local `MagicBento` implementation uses lightweight pointer-driven CSS variable updates instead of the full React Bits dependency path.
- The dashboard should use the six-card uneven Bento layout, not a uniform card grid.
- For `studioAdmin`, the dashboard cards are intentionally mapped to a fixed prompt-style set instead of raw nav order so the visual layout stays stable:
  - `Insights` -> `Analytics`
  - `Overview` -> `Dashboard`
  - `Teamwork` -> `Team Tasks`
  - `Efficiency` -> `Assign Task`
  - `Connectivity` -> `Reassign Tasks`
  - `Protection` -> `Media Library`
- The user specifically asked to remove the rounded square icon block that appeared under labels such as `Teamwork`, so the current Magic Bento card body should render title/description without that extra icon tile.
- The large teamwork/overview-style card is the one that should carry the floating purple particle effect.

## App Structure

Important frontend files:

- `frontend/src/App.jsx` wires auth, routing, portal routes, and unauthorized handling.
- `frontend/src/auth/portalConfig.js` defines role redirects, labels, portal navigation, and frontend access rules.
- `frontend/src/auth/ProtectedRoute.jsx` protects portal routes by role.
- `frontend/src/auth/AuthProvider.jsx` stores the current user and login/logout flow.
- `frontend/src/components/shared/AppShell.jsx` renders the portal shell, sidebar, topbar, and mobile menu.
- `frontend/src/components/SideRays.jsx` is the React Bits WebGL side-ray effect. It imports `SideRays.css` and depends on `ogl`.
- `frontend/src/components/MagicBento.jsx` is the local Magic Bento-style dashboard component for portal landing pages.
- `frontend/src/styles.css` contains most app styling, including mobile breakpoints.
- `frontend/src/portals/PortalPage.jsx` maps portal pages to dashboard/resource/admin views.

Important backend files:

- `backend/src/config/permissions.js` defines system roles, inherited permissions, and safe user output.
- `backend/src/middleware/auth.middleware.js` handles auth, role checks, and permission checks.
- `backend/src/routes/portal.routes.js` defines protected portal API routes.
- `backend/src/services/auth.service.js` handles login sessions.
- `backend/src/services/portalData.service.js` handles portal data, users, roles, and admin actions.
- `backend/src/services/localDatabase.service.js` seeds and maintains the local JSON database.

## Roles

System roles are:

- `studio`
- `studio_admin`
- `manager`
- `marketing`
- `account_manager`
- `account_manager_admin`
- `super_admin`

Seeded logins in the local database are usually:

- `admin@paradigm.local` / `admin123`
- `studio@paradigm.local` / `studio123`
- `studio.admin@paradigm.local` / `studioadmin123`
- `manager@paradigm.local` / `manager123`
- `marketing@paradigm.local` / `marketing123`
- `account.manager@paradigm.local` / `account123`
- `account.admin@paradigm.local` / check `backend/data/database.json`

The live JSON database can drift from the seed defaults after user edits, so verify credentials and role data in `backend/data/database.json` when debugging login or access issues.

## Access Rules

Backend role and permission checks are the source of truth. Keep frontend route access in `portalConfig.js` aligned with backend route access in `portal.routes.js`.

Admin-style inherited access currently includes:

- `studio_admin` can access `studio` routes.
- `account_manager_admin` can access `account-manager` routes.
- `super_admin` can access all portal routes.

If the browser shows the Unauthorized page:

- A logged-in user tried to open a portal their role cannot access, such as a studio user opening `/admin/dashboard`.
- The fallback route should use `RoleRedirect`, so unknown paths send logged-out users to `/login` and logged-in users to their role dashboard.
- The Unauthorized page should redirect logged-out users to `/login`; it is only meant for authenticated users with the wrong role.
- Clear `localStorage` key `paradigm.authToken` or use Log out if the browser is stuck with an old session token.

Default landing flow:

- `/` checks auth with `RoleRedirect`.
- Logged-out users go to `/login`.
- Logged-in users go to their role dashboard from `roleRedirects`.
- Unknown paths also pass through `RoleRedirect` instead of directly rendering Unauthorized.

## Mobile Layout

Portal shell mobile/tablet behavior lives in:

- `frontend/src/components/shared/AppShell.jsx`
- `frontend/src/styles.css`

At narrower widths, portal navigation moves into the upper-right menu. If the nav appears as a large grid, check the `@media (max-width: 1040px)` portal rules in `styles.css`.

## Working Notes

- This repo often has many uncommitted files. Do not reset or revert unrelated changes.
- Prefer focused edits in the relevant frontend/backend files.
- Run `npm run build` after frontend changes.
- If `frontend/dist` is checked in or served by the backend, a build will regenerate hashed bundle filenames.
- Use `rg` for code searches.

## Design Tokens and Theming

- Keep visual tokens centralized in `app/frontend/styles.css`. Use existing semantic variables such as `--bg`, `--surface`, `--border`, `--text`, `--muted`, `--primary`, and the status tokens instead of adding per-component color literals.
- Both `:root[data-theme="dark"]` and `:root[data-theme="light"]` must be considered for every visual change. Do not introduce a color that only works in one theme.
- Prefer semantic CSS and logical properties (`padding-inline`, `margin-inline`, `inset-inline-start`, `text-align: start`) so English/LTR and Arabic/RTL remain equivalent.
- If a new repeated visual value is necessary, add it as a semantic token first and document its intended use in `docs/design-tokens.md`.
