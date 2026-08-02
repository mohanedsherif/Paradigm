# Paradigm KMS — Production Readiness Review

**Date:** 2026-08-02
**Scope:** Full-codebase audit (backend auth/security, API/business logic, data layer/migrations, frontend, Microsoft Graph/OneDrive storage, infra/deploy/tests) ahead of a Railway production go-live.
**Method:** Six focused code audits across the areas above, each reading actual source (not just grepping), cross-referenced and deduplicated below.

> This file is a living checklist. As items are fixed, check them off and note the fix commit/PR instead of deleting the entry — it's the audit trail for the go-live sign-off.

---

## 1. Executive Summary

The codebase is in noticeably better shape than a typical pre-launch audit turns up: parameterized SQL everywhere, solid password hashing (scrypt + timing-safe compare), HttpOnly session cookies (no XSS-stealable token), a real CI pipeline with Postgres + full test suite, working health/readiness checks wired into Railway, and clean route-level authorization coverage. There is no SQL injection, no XSS sink, no tracked secrets in git, and no `TODO`/`console.log` debug litter.

The risk is concentrated in **one architectural gap that shows up three separate times**: the app decides whether to use the durable Postgres path or the ephemeral local-JSON/in-memory path based on `NODE_ENV`, not on whether `DATABASE_URL` is actually configured — and this branch point is **not enforced at boot and not visible to the readiness probe**. Combined with an in-memory, load-once-at-boot data cache that never re-syncs across processes, this is the one thread that, if pulled, unravels into silent data loss the moment the app scales past one instance or `NODE_ENV` is ever wrong. Fixing that one architectural issue (Blockers #1–#3 below) removes most of the real go-live risk.

The remaining findings are the normal pre-launch punch list: a few auth-throttling gaps, one overly-powerful debug endpoint, some dead/stub code, missing error boundaries, i18n gaps, and observability gaps (no error tracking, no CI-gated smoke test).

**Bottom line: not yet ready to go live in a scaled/multi-instance form.** Ready for a **single-instance, closely-monitored soft launch** once the Stage 0 blockers are fixed.

---

## 2. Critical Blockers — fix before any production traffic

### B1 — Persistence-mode selection is keyed on `NODE_ENV`, not `DATABASE_URL`, and the readiness probe can't see it
- `shared/backend/services/dataStore.service.js:4-8` picks the JSON-file adapter unless `NODE_ENV === 'production'` — completely independent of whether `DATABASE_URL` is actually set.
- `shared/backend/controllers/health.controller.js:10-17` (`/api/ready`) only checks Postgres reachability, not which adapter is actually active.
- `README.md`'s own Railway env-var checklist **omits `NODE_ENV` entirely** (only `docs/production-publishing.md` lists it correctly) — a real path for an operator to misconfigure this exact variable.
- Same root cause independently gates auth: `shared/backend/services/auth.service.js:22-23` (`localAuthFallbackAllowed`) also branches on `NODE_ENV==='production'` to decide whether login can silently fall back to the legacy JSON store seeded with well-known default credentials (`admin@paradigm.local`/`admin123`, etc. — see `CODEX.md`).
- **Failure scenario:** `NODE_ENV` unset/misconfigured on Railway → app silently persists all "generic collection" workflow data (notifications, tickets, tasks, storage events) to the ephemeral, git-ignored `database.json` **while `/api/ready` still reports healthy**, because Postgres itself is reachable even though it isn't being used. A redeploy then wipes that data with zero warning anywhere.
- **Fix:** Assert the intended runtime mode explicitly at boot (fail fast if `NODE_ENV !== 'production'` in the real deploy, or better — key the adapter choice directly off `DATABASE_URL` presence, not `NODE_ENV`), and add an adapter-identity check to `/api/ready` so a misrouted persistence layer fails the healthcheck instead of passing it.

### B2 — Cross-process data divergence: the "Postgres" row cache is actually a boot-time, in-memory snapshot
- `shared/backend/services/postgresRows.service.js:26-131` loads every row of ~80 workflow tables into a process-local `Map` **once at boot** and never re-syncs. Reads are served from that snapshot; there is no `LISTEN/NOTIFY`, polling, or pub/sub anywhere.
- Production topology already runs 3+ separate processes against the same DB: the web service, `automation.worker.js`, and `mediaEmbeddingScheduler.worker.js` (confirmed in `docs/production-publishing.md`).
- **Failure scenario:** A photographer's upload writes a `storage_events` row from the web process. The already-running media worker's snapshot never sees it — the upload silently never gets ingested. Same class of bug hits any Railway rolling deploy (old + new instance briefly overlapping) and any horizontal scale-out (a one-click Railway setting). Writes are also full-row overwrites (last-writer-wins), so concurrent edits from two processes can silently clobber each other.
- **Fix (interim):** Explicitly pin the deployment to a single web instance and document why, until this is re-architected. **Fix (real):** make `listRows`/writes read/write through to Postgres rather than a static in-memory snapshot, or add a change-notification mechanism between processes.

### B3 — Disabling a user account does not revoke their active session
- `shared/backend/services/adminPostgres.service.js:270-307` only revokes `security_sessions` rows when a password is changed — setting `disabled: true` alone never touches sessions.
- `shared/backend/middleware/auth.middleware.js` (`requireAuth`) never checks `user.disabled`/`status`; `auth.service.js:250-260` (`getUserForToken`) doesn't filter on active status either.
- **Failure scenario:** A terminated employee/contractor with an active "remember me" session (TTL up to 30 days) keeps full role-gated access for up to 30 days after being disabled — the only things that actually stop them are natural session expiry, a password change, or outright account deletion.
- **Fix:** Revoke all sessions for a user whenever `disabled`/`status` transitions to inactive, mirroring the existing password-change revocation.

### B4 — Generic `/api/db/:table` endpoint bypasses all business-rule validation and returns raw rows including password hashes
- `shared/backend/routes/database.routes.js:1-84`, gated only by `requireAuth` + `super_admin`. Lets a super_admin session `PATCH`/`DELETE`/`POST` **any** table with arbitrary filters, bypassing uniqueness checks, "can't disable the last super admin," and audit logging that the real admin service enforces. `GET /api/db/users` returns password hashes and salts verbatim.
- **Failure scenario:** A single compromised super_admin session (XSS, token theft, phished credential) becomes a full unrestricted read/write over the entire dataset, with zero audit trail — this looks like a development/debug convenience that shipped unremoved.
- **Fix:** Remove this route from the production build, or at minimum strip sensitive columns and route all writes through the same validated service layer the rest of the admin UI uses.

### B5 — Worker processes have no graceful shutdown; queued writes can be lost on redeploy/crash
- `postgresRows.service.js`'s write queue (`enqueue`) is only guaranteed-flushed on the **web** process via `dataStoreWriteBarrier.middleware.js`. `automation.worker.js` and `mediaEmbeddingScheduler.worker.js` never call `flushDataStoreWrites()` and register no `SIGTERM` handler.
- **Failure scenario:** A Railway redeploy or crash mid-cycle silently drops any queued `storage_events`/`photographer_tasks` writes with no error surfaced anywhere.
- **Fix:** Add `SIGTERM`/`SIGINT` handlers to both workers (and the main server) that flush pending writes and close DB pools before exit.

---

## 3. High Severity — fix before opening to real/external users

| # | Area | Finding | File(s) |
|---|------|---------|---------|
| H1 | Security | Login brute-force lockout is keyed by `ip:identifier` — attacker rotating the target email from one IP is never throttled. No rate limiter on `/api/auth/login` at all. | `shared/backend/services/auth.service.js:58-68`, `shared/backend/routes/auth.routes.js:14` |
| H2 | Security | No real CSRF protection — relies solely on an Origin allowlist that lets requests with no `Origin` header through unconditionally (typical of top-level form/img-based CSRF). Cookie is `SameSite=None` in prod (required for cross-subdomain frontend/backend), which offers zero CSRF protection on its own. | `app/backend/app.js:34-63`, `shared/backend/controllers/auth.controller.js:4-14` |
| H3 | API | 2FA brute-forcing isn't rate-limited across challenges — a correct password just mints a fresh 5-guess challenge indefinitely, with no IP/identifier cap on this specific loop (and it emails the victim a new code every iteration). | `shared/backend/services/auth.service.js:59-68, 209-248` |
| H4 | Data | **[DONE]** `scripts/migrate-json-to-postgres.js`'s generic-collection/storage-object import now defaults to `on conflict ... do nothing` (INSERT-only), so re-running it against a live database can no longer clobber rows the app has since changed. Blind overwrite is still available behind an explicit `--overwrite-existing` / `MIGRATION_OVERWRITE_EXISTING=true` opt-in for genuine first-time migrations. Also picked up a real per-row `SAVEPOINT` fix in `importRows` (a mid-transaction row error previously poisoned the whole transaction for every subsequent row). | `scripts/migrate-json-to-postgres.js` |
| H5 | Frontend | No top-level React error boundary anywhere in the codebase. Any single bad render (malformed API payload, null-pointer on a dashboard field) blanks the entire app with no recovery path and no client error reporting. | `app/frontend/main.jsx:10-14` |
| H6 | Frontend | ~330+ hardcoded English JSX strings bypass i18n despite the app being fully bilingual (EN/AR + RTL) elsewhere — the automated `test:i18n` check only validates *existing* keys, not that all UI text uses `t()`. Heaviest in `StudioAdminPages.jsx` (215), Account Manager Admin pages (~110 combined), and the shared `PortalPage.jsx` dashboard shell. | `shared/frontend/portals/StudioAdminPages.jsx`, `departments/account-management/frontend/pages/*`, `shared/frontend/portals/PortalPage.jsx` |
| H7 | Storage | The project's own setup doc recommends `MICROSOFT_AUTH_MODE=certificate`/managed-identity for production, but both are unimplemented stubs that throw 501 — and `npm run storage:validate` reports `{ok:true}` for this config anyway, since it never attempts an actual token round-trip. Looks validated, fails on first real request. | `shared/backend/services/microsoftGraph.service.js:60-77`, `shared/backend/scripts/storage-cli.js:25-29`, `docs/onedrive/ENTRA_SETUP.md:7` |
| H8 | Infra | `STORAGE_ENCRYPTION_KEY` (required before any integration secret — e.g. OneDrive tokens — can be persisted) is completely absent from `.env.example`. A fresh environment deploys and passes health checks fine, then 500s opaquely the first time anyone connects OneDrive or saves an integration secret. | `.env.example`, `shared/backend/services/secureValue.service.js:7-10` |

---

## 4. Medium Severity — should fix soon after launch

| # | Area | Finding | File(s) |
|---|------|---------|---------|
| M1 | Security | Signed media-URL HMAC secret falls back to a hardcoded literal (`'development-media-access-signing-key'`) whenever `STORAGE_ENCRYPTION_KEY` is unset outside strict `NODE_ENV==='production'` — currently masked because the key is populated, but the fallback string is readable in source. | `shared/backend/services/mediaAccessToken.service.js:6-15` |
| M2 | Security | Admin-created users without an explicit password get a hardcoded default (`'ChangeMe123!'`); the password-policy schema has a `temporaryPasswordExpiryDays` field but **no code anywhere enforces it** — dead config. | `shared/backend/services/adminPostgres.service.js:205`, `adminSettings.service.js:18` |
| M3 | Security | Login-attempt tracking, 2FA challenge store, and the generic rate limiter are all in-memory `Map`s — self-documented as not multi-instance safe. Resets on every restart/redeploy and is bypassable by hitting a different replica once scaled out. | `auth.service.js:8-9`, `rateLimit.middleware.js:1,28-30` |
| M4 | Security | 2FA is **off by default**, including for `super_admin` — the highest-privilege role only gets it if an admin manually enables it post-launch. | `adminSettings.service.js:3-8` |
| M5 | Security | No Content-Security-Policy or HSTS header anywhere, despite other hardening headers being present. | `app/backend/app.js:50-53` |
| M6 | API | ~280 lines of dead/duplicate admin user-management logic in `portalData.service.js` (talks to a disconnected KV data model) sit alongside the real, live implementation in `adminPostgres.service.js`. Risk: an accidental future re-wire silently creates unloginable users. | `shared/backend/services/portalData.service.js:490-773` |
| M7 | API | `/admin/departments` create/edit/delete are no-op stubs — return the submitted payload as if saved, but `listDepartments` returns a hardcoded array. A shipped-but-fake feature. | `departments/admin/backend/routes.js:98-114`, `adminPostgres.service.js:413-420` |
| M8 | API | No rate limiting on `/api/auth/login`, `/api/auth/2fa/verify`, or `/api/media/search/semantic` (which fans out to a paid external embedding call per request). | Routes-wide grep for `createRateLimiter` |
| M9 | API | `loginAttempts` map has no expiry/cleanup (unlike the general rate limiter, which prunes at 10k entries) — unbounded growth under a sustained distributed credential-stuffing run. | `auth.service.js:8, 58-68` |
| M10 | Data | Migration tracking (`schema_migrations`) is filename-only with no content hash — already caused one real silent schema-drift bug (a migration file was edited in place post-deploy; see the `202607300005_repair_task_checklist_items.sql` fix-up migration). Nothing prevents this from recurring for any other migration. | `scripts/apply-supabase-migrations.js:38-47` |
| M11 | Data | `PARADIGM_ENABLE_DEMO_SEED` is a raw env-string check, not gated by `NODE_ENV` — if the flag leaks into Railway prod vars it pollutes real workflow data with demo records (idempotent/non-destructive, but still wrong data in prod). | `shared/backend/services/studioPortal.service.js:232-266` |
| M12 | Data | `audit.repository.js` and `tasks.repository.js` skip the null-pool guard every other repository uses — with `DATABASE_URL` unset they throw an opaque `TypeError` instead of a clear config error, notably including the audit-log write path. | `shared/backend/db/repositories/audit.repository.js:3-4`, `tasks.repository.js:3-11` |
| M13 | Frontend | No client-side retry/backoff for transient network failures — a single dropped connection surfaces immediately as an error requiring manual retry. | `shared/frontend/services/api.js:42-83` |
| M14 | Frontend | `CODEX.md` is stale and actively misleading (cites files/patterns — e.g. `localStorage` token storage, `frontend/src/auth/portalConfig.js` — that no longer match reality). It's clearly used as the team's own working notes, so it should be refreshed before go-live sign-off. | `CODEX.md` |
| M15 | Storage | `ONEDRIVE_DRY_RUN` env var is dead code — read in one orphaned, never-imported file. Every real write path takes its own per-call `dryRun` flag from the request, not this global. An operator setting this expecting a global safety switch gets **false confidence**, not protection. | `shared/backend/config/env.js:114`, `studioStorageOperations.service.js:24` |
| M16 | Storage | Legacy delegated "Connect OneDrive" OAuth flow is hard-disabled in production (fails closed, which is good) but with a generic error message that gives no hint it's disabled by design — wastes admin debugging time on a feature that can never work in prod. | `shared/backend/services/oneDrive.service.js:70-94, 642-686` |
| M17 | Infra | `scripts/production-role-workflow-smoke.js` (a genuinely thorough 6-role, ~80-route smoke test) is not wired into CI or any deploy hook — it's a manual, easy-to-forget step. | `.github/workflows/ci.yml`, `railway.json` |
| M18 | Infra | Playwright E2E coverage is a thin 3-test smoke (health check, login page renders, RTL redirect) — no test actually logs in and exercises a portal or completes a workflow end-to-end in a browser. | `tests/browser/production-smoke.spec.js` |
| M19 | Infra | No dedicated backend test coverage for the `manager` role or `super_admin`/admin-portal logic (user management, roles, 2FA, password policy, integrations config) — Studio/Account-Manager/Photographer all have multiple dedicated suites; these don't. | `shared/backend/tests/*.test.js` |

---

## 5. Low Severity / Hygiene

- **Security:** legacy plaintext-password comparison fallback still exists in `password.service.js` (correctly guarded off in real prod, but live if `NODE_ENV` is ever wrong — same root cause as B1); no persisted audit trail for denied auth attempts (`console.warn` only); `.env` on disk has real-looking secrets (not git-tracked, just workstation hygiene); no global rate limiting on authenticated mutation endpoints beyond auth itself.
- **API:** signed media preview/download endpoints have no rate limit (well-mitigated by HMAC + short TTL); duplicate copy-pasted "not implemented" stub handlers in `departments/studio/backend/routes.js`; admin role/department creation lacks enum validation (super_admin-only, low blast radius).
- **Data:** `backup-db.sh`/`restore-db.sh` cover Postgres only, no JSON-file backup path (fine by design, just document it explicitly); `README.md`'s Railway section is stale (still frames Postgres as a "next step" and omits `NODE_ENV`/`DATABASE_URL` from its checklist — feeds directly into B1).
- **Frontend:** stale root-level `dist/` build directory is local clutter (not git-tracked, not deploy-relevant); main JS bundle is a single unsplit 516 KB chunk despite otherwise-good route-level code splitting.
- **Storage:** two parallel Graph credential systems exist (env-based, prod-relevant vs. DB-backed override, inert in prod but undocumented as such) — a future contributor could burn time wondering why a saved secret has no effect; resumable-upload session URLs are technically a scoped bearer credential handed to the browser (well-mitigated — never persisted, redacted from logs, re-verified server-side on completion — just a documentation-precision nuance); no independent per-file size cap (only an aggregate 200GB/request budget); no independent malware scan on resumable (large) uploads — relies entirely on OneDrive/Defender's own scanning (explicit, reasonable architectural trade-off, not an oversight).
- **Infra:** no structured logging/error tracking (console-only); no graceful shutdown handler on the main server either (same fix as B5, extend to `app/backend/server.js`); four stray `.tmp-*.log` dev-server files are tracked in git (harmless content, missing `.gitignore` rule); `.dockerignore` exists with no `Dockerfile` (Nixpacks is actually used) — dead weight; several real production tuning env vars (`AUTH_COOKIE_SECURE`, `AUTH_SESSION_TTL_MS`, `DATABASE_POOL_SIZE`, etc.) are used in code but undocumented in `.env.example` beyond the Blocker/H8 item.

---

## 6. What's Already Solid

Worth stating explicitly so fixes don't accidentally regress these:

- **No SQL injection surface** — every query across all repositories and services uses parameterized placeholders; the one dynamic-fragment builder (`taskSelect`) only composes fixed internal strings.
- **Password storage**: per-password-salted `scrypt` + `timingSafeEqual` comparison; server-side password-policy enforcement, not just client-side.
- **Session design**: opaque random tokens, only SHA-256 digests persisted (a DB read leaks nothing usable), `HttpOnly`+`Secure` cookies — **no XSS-stealable auth token** (confirmed: auth token is never stored in `localStorage`, contrary to what stale `CODEX.md` notes implied).
- **Authorization coverage** is consistently thorough across every route file — no missing `requireAuth`/`requireAnyRole`/`requirePermission` gaps found; the few intentionally-public endpoints are all token/signature-gated, not accidentally open.
- **Path traversal / filename injection** is correctly defended in both general file handling and the OneDrive storage-naming utility.
- **Photographer upload flow** is well hardened end-to-end: hashed timing-safe upload tokens, expiry/revocation, allowlisted extensions, and completion is always re-verified against Graph rather than trusting the client.
- **Encryption at rest** for integration secrets (AES-256-GCM, random IV/tag per value) fails closed if the encryption key is missing rather than silently using a default.
- **Retry/backoff/timeout** for Microsoft Graph calls is genuinely solid, with secret redaction built into error messages and audit logs.
- **CI is substantive**: real Postgres service, `npm audit`, i18n parity check, full Node test suite (28 files), frontend build, migrations, and Playwright smoke — all run per push (verify branch protection actually requires it).
- **Build/start/healthcheck/migration wiring for Railway is correct end-to-end** today — a deploy right now would succeed and serve traffic; the gap is durability/consistency under scale, not deployability.
- **Zero debug litter**: no `console.log`/`debugger`/`TODO`/`FIXME` found across the entire frontend and backend source trees.
- **No secrets tracked in git** — confirmed via `git ls-files`; `.env` correctly ignored.

---

## 7. Staged Go-Live Plan

### Stage 0 — Pre-flight (blockers only; do not deploy to real users before this stage is done)
1. **[DONE]** Fix B1: persistence-mode selection now keyed on `DATABASE_URL` (`shared/backend/config/env.js` exports `usingPostgres`), with a boot-time assertion (refuses to start if `NODE_ENV=production` has no `DATABASE_URL`) and `/api/ready` now reports `persistenceMode` and fails if it's misrouted. Also propagated the same `usingPostgres` fix to `notification.service.js`, `preferences.service.js`, `adminSettings.service.js`, and `dataStoreWriteBarrier.middleware.js`, which had the identical `NODE_ENV`-only anti-pattern. Verified live: `NODE_ENV=production` + no `DATABASE_URL` → boot refusal; `DATABASE_URL` set + `NODE_ENV` unset → correctly selects the Postgres adapter.
2. **[DONE]** Fix B3: `adminPostgres.service.js` now revokes all active sessions when `disabled: true` is set, not just on password change. Added defense-in-depth in `auth.middleware.js`'s `requireAuth` to reject any request from a `disabled` user regardless of which code path changed their status.
3. **[DONE]** Fix B4: `/api/db/:table` is no longer mounted whenever `usingPostgres` is true (`app/backend/app.js`) — confirmed zero application/script/test callers before gating it to local-dev-only.
4. **[DONE]** Fix B5: added `shared/backend/utils/gracefulShutdown.js` (SIGTERM/SIGINT → flush pending dataStore writes → close the Postgres pool → exit), wired into `app/backend/server.js`, `automation.worker.js`, and `mediaEmbeddingScheduler.worker.js`.
5. **[DONE, interim]** Fix/scope B2: documented single-instance-only requirement in `docs/production-publishing.md` and `README.md`, plus a prominent warning comment at `postgresRows.service.js`'s cache-init point. The underlying re-architecture (read/write through Postgres instead of a boot-time snapshot) is still open — this is a documentation/process mitigation, not a code fix.
6. **[DONE]** Added `STORAGE_ENCRYPTION_KEY` and `NODE_ENV` to `.env.example` with generation instructions; updated `README.md`'s Railway checklist (`NODE_ENV`, `DATABASE_URL`, `STORAGE_ENCRYPTION_KEY` now called out as required) and corrected the stale "Postgres is a future step" framing in the database section.

All Stage 0 items are closed. B2's real architectural fix (removing the single-instance constraint) remains for Stage 4. Stages 1-4 below are unchanged and still open.

### Stage 1 — Security hardening (High items)
7. Add real rate limiting to `/api/auth/login` and `/api/auth/2fa/verify` (IP-based and global, not just identifier-keyed).
8. Add CSRF defense-in-depth (double-submit token or synchronizer token) rather than relying solely on the Origin allowlist.
9. Guard or disable `MICROSOFT_AUTH_MODE=certificate`/`managed_identity` until actually implemented, and make `storage:validate` perform a real token round-trip rather than a config-shape check.
10. Add a top-level React error boundary with a graceful fallback UI and client-side error reporting hook.
11. Fix `scripts/migrate-json-to-postgres.js` to be safely re-runnable (timestamp/"only if newer" check or an explicit one-shot guard) before it's needed for any real cutover.
12. Close the highest-traffic i18n gaps (dashboard shell, Studio Admin, Account Manager Admin pages) — doesn't need to be 100% before launch, but the biggest surfaces should be translated.

### Stage 2 — Reliability & observability (Medium items)
13. Wire `production-role-workflow-smoke.js` into CI as a post-deploy gate (or a scheduled job hitting the live environment).
14. Add real E2E tests that log in and complete at least one workflow per major role, beyond the current 3-test smoke.
15. Add backend test coverage for the `manager` role and `super_admin`/admin-portal logic (2FA, password policy, role assignment, integrations config).
16. Add structured logging / error tracking (e.g. Sentry or Pino + a log aggregator) — console-only logging is not viable for production triage.
17. Add CSP and HSTS headers.
18. Decide and act on 2FA-for-`super_admin`: either enforce by default before launch, or explicitly turn it on as a go-live step (not left as a "someone should remember to enable this" item).
19. Either implement `/admin/departments` for real or remove the UI entry point so it doesn't silently no-op; same treatment for the dead code in `portalData.service.js`.
20. Fix the `ONEDRIVE_DRY_RUN` dead flag (wire it through globally or remove/relabel it as informational) and surface a clear "unavailable in production" message on the legacy Connect-OneDrive UI path.

### Stage 3 — Soft launch (single instance, limited/internal users)
21. Deploy with `NODE_ENV=production` + `DATABASE_URL` set, **single Railway instance, no autoscale**, per Stage 0 item 5.
22. Rotate every seeded/default credential (`admin123`, `studio123`, etc.) before any real account uses the environment.
23. Run `production-role-workflow-smoke.js` manually against the live environment as an explicit go/no-go gate.
24. Verify the Microsoft Graph app-only auth path end-to-end with `storage:test-connection` and a real photographer upload, not just `storage:validate`.
25. Monitor logs closely for the soft-launch window; treat any datastore-divergence symptom (a change one user made not appearing to another) as a Stage-0-regression, not a UX bug.

### Stage 4 — Full launch / scale-out
26. Only enable multi-instance/autoscale once B2's in-memory row-cache architecture has been genuinely fixed (read/write-through to Postgres) and verified under a rolling-deploy test.
27. Clean up remaining Low-severity hygiene items (stray log files, stale `dist/`, `.dockerignore` cleanup, `CODEX.md`/`README.md` refresh).
28. Revisit Medium items not yet closed (bundle-size, retry/backoff on the frontend API client, remaining i18n gaps, per-file upload size cap).

---

## 8. Suggested Ownership / Next Action

The single highest-leverage fix is **Stage 0, item 1** (NODE_ENV vs DATABASE_URL) — it's the root cause behind B1, B2's blast radius, and the README staleness (L: README stale) all at once. Recommend tackling that first, in isolation, with a test that boots the app with `NODE_ENV` unset/wrong and asserts it refuses to serve traffic against ephemeral storage.
