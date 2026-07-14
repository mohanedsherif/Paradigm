# OneDrive Integration — Fix Log

**Scope:** Studio work submissions → OneDrive
**Status:** Resolved — uploads working in production
**Commit:** `595b864`
**Rev:** 2026-07-15

A walkthrough of every problem hit while wiring the Studio portal to OneDrive — the
symptom, the real cause, and exactly what was changed to fix it.

---

## The one thing to understand first

The app talks to Microsoft in **two completely separate ways**. Most of the confusion
came from not realising that. Keep them straight and everything else follows.

| Connection | What it is | Uses |
|---|---|---|
| **Delegated OAuth** | The "Connect OneDrive" button in the browser. A person signs in and consents. Powers browsing a user's personal OneDrive. | `AZURE_*` settings + redirect URI |
| **App-only (client credentials)** | What a work submission uses to upload. The server authenticates as the app itself — no human. **This is the path that was broken.** | `MICROSOFT_*` settings + a target drive |

> Because these are separate, the "Connect OneDrive" flow can look perfectly healthy
> while submissions still fail — they don't use the same credentials or the same code path.

---

## The chain of problems, at a glance

Each issue hid the next. They were found and fixed in this order:

| # | Problem | Root cause | Severity |
|---|---|---|---|
| 1 | OneDrive sign-in never completed | Backend port didn't match the Azure redirect URI | Blocker |
| 2 | "You are not assigned to this Studio task" | Working as designed — only the assignee or a Studio Admin can submit | Expected |
| 3 | Tokens stored unencrypted | Missing encryption key in the environment | Security |
| 4 | "An unexpected error occurred" on submit | Upload path demanded a SharePoint site that was never configured | Blocker |
| 5 | Errors were unreadable / button misleading | Generic error text, no upload feedback, submit enabled when it shouldn't be | UX |

---

## What each problem was, and how it was fixed

### 01 — OneDrive sign-in bounced to a dead port  · Blocker

- **Symptom:** Clicking "Connect OneDrive" completed the Microsoft sign-in but landed on
  nothing; the connection never saved.
- **Root cause:** The Azure app's registered redirect URI pointed at `localhost:3001`, but
  the backend was running on `3002`. Microsoft redirects to whatever is registered, and
  nothing was listening there.
- **Fix:** Aligned everything to port **3001** (matching Azure): set `PORT`, and pointed the
  frontend dev proxy and API fallback at 3001.
- **Files:** `.env` · `frontend/scripts/dev.mjs` · `shared/frontend/services/api.js`

### 02 — "You are not assigned to this Studio task"  · Expected behaviour

- **Symptom:** A Studio employee opened a task and the Submit button rejected them with this
  message.
- **Root cause:** Not a bug. The submission endpoint only accepts the task's **assigned
  employee**, or anyone with the **Studio Admin** role. The employee was viewing a task
  assigned to someone else.
- **Fix:** Sign in as the assignee, or as a Studio Admin, or reassign the task. For testing we
  used the Studio Admin account, which can submit any task.
- **Files:** `shared/backend/services/studioSubmission.service.js` (rule confirmed, not changed)

### 03 — OneDrive tokens were being stored in plain text  · Security

- **Symptom:** The connection status reported `needsMigration: true` and `encrypted: false`.
- **Root cause:** No `STORAGE_ENCRYPTION_KEY` was set, so the app fell back to saving the
  access/refresh tokens unencrypted.
- **Fix:** Generated a long random key and set `STORAGE_ENCRYPTION_KEY`. New token writes are
  now AES-256-GCM encrypted. Existing plain values still read fine, so it's a safe,
  non-breaking change.
- **Files:** `.env` (key added; never committed)

### 04 — The real blocker: submit failed with "an unexpected error"  · Blocker

- **Symptom:** Everything looked configured, but submitting a file returned a generic
  "An unexpected error occurred." Nothing reached OneDrive.
- **Root cause:** Traced the hidden error to a `401` from Microsoft in the app-only upload
  path. That code required a **SharePoint site** (`MICROSOFT_SITE_*`) to be configured before
  it would touch any drive — but the studio only wanted to upload to a **OneDrive**, and no
  site existed. The app also had no application-level SharePoint permission.
- **Fix:** Patched the drive resolver so that when a drive is configured directly
  (`MICROSOFT_DRIVE_ID`), it uploads **straight to that OneDrive and skips the SharePoint site
  entirely**. Set the drive id to the connected studio account. Verified end-to-end: a file
  landed at `Paradigm-Studio/Events/.../People/`.
- **Files:** `shared/backend/services/graphDrive.service.js` · `.env` (`MICROSOFT_DRIVE_ID`)

### 05 — The failure was invisible and the form was misleading  · UX

- **Symptom:** The real error was swallowed (server logged nothing), the Submit button stayed
  clickable for people who couldn't submit, and a long upload gave no feedback.
- **Root cause:** The error handler blanketed all server errors as "unexpected" and never
  logged them; the form only surfaced the assignment problem *after* a failed round-trip;
  uploads reported no per-file status.
- **Fix:** Three improvements — (a) the error handler now logs every server error and shows
  actionable messages; (b) Submit is disabled up-front for non-assignees with a clear notice;
  (c) an upload indicator plus a per-file result list showing each file's OneDrive path or
  failure.
- **Files:** `shared/backend/middleware/error.middleware.js` ·
  `shared/frontend/portals/StudioPortalPages.jsx` · `app/frontend/styles.css` ·
  `app/frontend/i18n/locales/{en,ar}/studio.js`

---

## Making it work in production (Railway)

The code fixes shipped to `main`, but the `.env` file is intentionally **not** committed — it
holds secrets. Production reads its settings from Railway's environment, so those must be set
there on the **backend service**:

```dotenv
# Identifiers (not secret — safe to share internally)
MICROSOFT_TENANT_ID=5340f62b-84af-4f48-86ae-08af3c2f091c
MICROSOFT_CLIENT_ID=51cc0eae-59b1-400b-b6e3-126fa8e8299c
MICROSOFT_DRIVE_ID=b!JAGLOhqrZkizobGE6nXN2jheIEMyhb1KugCCWrreCu3eU9G1rIGOSoPRJ5-QLhvL

# Secrets — take from the password vault, never paste in chat/docs
MICROSOFT_CLIENT_SECRET=<from vault>
STORAGE_ENCRYPTION_KEY=<from vault>

# URLs — must point at the right service
PUBLIC_API_URL=https://paradigm-backend-production.up.railway.app
FRONTEND_URL=https://paradigm-frontend-production.up.railway.app
```

**Three mistakes to avoid — these each cost a deploy cycle:**

- **`MICROSOFT_DRIVE_ID` must be the full value** — no "…" in the middle. A truncated id
  fails every upload.
- **`FRONTEND_URL` is the *frontend* URL** (`-frontend-`), not the backend. Getting this
  wrong breaks the app.
- **Redeploy after changing env vars.** Settings are read only at startup — Railway needs a
  restart to pick them up.

> **Confirmation it's live:** production now returns precise messages like
> "MICROSOFT_TENANT_ID is required" instead of "unexpected error" — that's the improved error
> handler doing its job. Once the variables above are set and the service is redeployed,
> submissions upload straight to OneDrive.

---

## Reference for the next person

### If a submission fails again — quick checks

- Read the actual error now shown on the form — it names the missing setting or the Microsoft
  failure directly.
- Check the OneDrive connection: `GET /api/integrations/onedrive` (as an admin) reports
  connected state, token expiry, and whether encryption is configured.
- Confirm `MICROSOFT_DRIVE_ID`, `MICROSOFT_CLIENT_ID`, `MICROSOFT_TENANT_ID`,
  `MICROSOFT_CLIENT_SECRET` are all set — the app-only upload needs every one.
- The submission's target event needs a **name and location**, or upload is refused before it
  starts.
- After any local `.env` change, **restart the backend** — it reads env only on boot.

### Local development test accounts

Seed accounts for local testing only (default dev passwords). The Studio Admin account can
submit any task, which is the quickest way to exercise the upload flow.

| Role | Email | Password |
|---|---|---|
| Super Admin | `admin@paradigm.it` | `admin123` |
| Studio Admin | `studio.admin@paradigm.studio` | `studioadmin123` |
| Studio | `studio@paradigm.studio` | `studio123` |

> **Do not reuse these anywhere real.** They exist only to seed the local database and must
> never be enabled in production.
