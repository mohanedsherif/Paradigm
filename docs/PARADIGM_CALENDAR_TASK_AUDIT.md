# Paradigm Calendar & Task System Audit

Date: 2026-08-09

## Overall

⚠️ PARTIALLY WORKING

The repository contains a shared calendar UI and shared PostgreSQL entities (`tasks`, `calendar_events`, and `todos`), but the company-wide workflow is not production-ready. Several role portals still use legacy/local workflow adapters, the live database/browser acceptance test could not run in this environment, and the full automated suite has unrelated existing failures.

## Departments Found

| Department / scope | Roles | Main routes | Task/calendar APIs | Main storage |
| --- | --- | --- | --- | --- |
| Studio | `studio`, `studio_admin` | `/studio/*`, `/studio-admin/*` | `/api/studio/tasks`, `/api/studio-admin/tasks`, `/api/studio-admin/calendar` | shared `tasks`, Studio workflow tables, `events`, `calendar_events` |
| Account Management | `account_manager`, `account_manager_admin` | `/account-manager/*`, `/account-manager-admin/*` | `/api/account-manager/tasks`, `/api/account-manager-admin/tasks`, shared calendar/todo routes | shared `tasks`, clients/events, request and photographer workflow tables |
| Management | `manager` | `/manager/*` | `/api/manager/tasks`, `/api/manager/calendar` | shared `tasks`, dashboard/report services |
| IT / company administration | `super_admin` | `/admin/*` | `/api/admin/tasks`, `/api/admin/calendar` | shared PostgreSQL schema plus admin services |
| External photography | unauthenticated photographer upload link | public upload routes only | photographer task/upload APIs | `photographer_tasks`, upload/media tables |

No Marketing department is currently mounted; the repository documentation confirms it was removed. No separate unrestricted company-calendar role beyond `super_admin` was found.

## Per-department findings

### Studio

- Calendar: ⚠️ PARTIALLY WORKING — shared calendar UI and Studio task adapter exist; live PostgreSQL end-to-end persistence was not verified.
- Task assignment: ✅ VERIFIED WORKING in local workflow tests — Studio Admin validates active Studio employees and reassignments notify the new assignee.
- Employee visibility: ✅ VERIFIED WORKING — tests deny unrelated Studio task access.
- Permissions/isolation: ✅ VERIFIED WORKING in tested local routes; live RLS/runtime acceptance remains unverified.
- Dashboard synchronization: ⚠️ PARTIALLY WORKING — dashboard and task services use shared task records, but multiple adapters remain.
- Notifications: ✅ VERIFIED WORKING for tested assignment/reassignment paths.

### Account Management

- Calendar: ⚠️ PARTIALLY WORKING — shared CalendarPage and task routes exist; prior implementation created duplicate calendar rows for Account Manager tasks, which has now been removed for new assignments.
- Task assignment: ✅ VERIFIED WORKING in local tests — assignee validation is department-scoped and workload/notification/history updates are covered.
- Employee visibility: ✅ VERIFIED WORKING for tested Account Manager ownership and event scoping.
- Cross-department requests: ✅ VERIFIED WORKING for the tested request/ticket bridge; Studio internal messages remain private unless explicitly shared.
- Photography: ✅ VERIFIED WORKING for secure-link/media authorization tests; external photographers do not receive internal calendar permissions.
- Dashboard synchronization: ⚠️ PARTIALLY WORKING — services expose current counts, but the full calendar/task/dashboard refresh flow needs live runtime verification.

### Management

- Calendar: ⚠️ PARTIALLY WORKING — routes/configuration exist, but the generic manager task service is cross-department by design and was not acceptance-tested against the requested filter matrix.
- Task assignment: ⚠️ PARTIALLY WORKING — generic manager permissions include cross-department task assignment; this is broader than ordinary department-manager behavior in the specification.
- Company-wide view: ✅ VERIFIED CONFIGURED for `super_admin`; ordinary `manager` is not equivalent to `super_admin` in the role model.

### IT / Super Admin

- Calendar/task access: ⚠️ PARTIALLY WORKING — routes and permissions exist, but live PostgreSQL persistence and browser acceptance could not be verified.
- Company-wide visibility: ✅ VERIFIED CONFIGURED — `super_admin` has explicit wildcard permissions and an admin portal.

### External photography

- Internal calendar access: ✅ VERIFIED WORKING — the public photographer workflow is link-scoped and separate from authenticated internal portals.
- OneDrive/AI workflow: ⚠️ PARTIALLY WORKING — authorization and upload lifecycle tests pass; external integration tests are environment-dependent.

## Shared system report

- One task source of truth: ⚠️ PARTIALLY WORKING. PostgreSQL has shared `tasks`; portal adapters also maintain department-specific DTOs and local fallback records.
- Shared calendar engine: ✅ VERIFIED CONFIGURED. `CalendarPage` is reused across portals and supports month/week/day/agenda, URL state, categories, drag/drop, and optimistic rollback code paths.
- Department isolation: ✅ VERIFIED IMPROVED. Added department scoping to shared calendar/todo records, same-department assignment checks, manager update/delete checks, and indexes in migration `202608090001_calendar_department_scope.sql`.
- Duplicate task calendar records: ✅ FIXED FOR NEW ACCOUNT MANAGER ADMIN TASKS. Task calendars now derive from the task endpoint rather than creating a second `calendar_events` record during assignment/reassignment.
- Authentication: ✅ VERIFIED WORKING by existing session-security tests; fail-closed behavior is covered when PostgreSQL is unavailable.
- Authorization: ⚠️ PARTIALLY WORKING. Tested route boundaries are strong, but the requested complete live ID-tampering matrix could not run.
- Notifications: ✅ PARTIALLY WORKING. Assignment/reassignment and workflow notifications are covered in local tests; all requested deadline/reschedule cases need live verification.
- Timezone: ⚠️ PARTIALLY WORKING. ISO timestamps and Cairo deployment configuration exist, but boundary acceptance tests were not run against the live database/browser.
- Search/filters: ⚠️ PARTIALLY WORKING. Calendar search and several task filters exist; the full department/employee/client/status/priority matrix is not demonstrated.
- Responsive/dark mode/RTL: ✅ VERIFIED CONFIGURED by frontend contract tests and successful production build; visual browser coverage remains pending.
- Audit history: ✅ VERIFIED CONFIGURED for tested task workflows; complete company-wide audit event coverage is not proven.
- Performance/indexing: ⚠️ PARTIALLY WORKING. Range and assignment indexes exist, but 100/500/1000-task measurements were not run.

## Permission matrix

| Action | `super_admin` | `studio_admin` | `account_manager_admin` | `manager` | employee |
| --- | --- | --- | --- | --- | --- |
| View own tasks/calendar | ✅ | ✅ | ✅ | ✅ | ✅ |
| View department team work | ✅ | ✅ Studio | ✅ Account Management | ⚠️ broad management scope | ❌ |
| Assign department task | ✅ | ✅ Studio | ✅ Account Management | ✅ configured | ❌ |
| View another department | ✅ | ❌ | ❌ | ✅ configured | ❌ |
| Reassign | ✅ | ✅ Studio | ✅ Account Management | ✅ configured | ❌ |
| External photographer internal calendar | ❌ | ❌ | ❌ | ❌ | ❌ |

## Verification evidence

- ✅ `npm.cmd run test:calendar` — 4/4 passed.
- ✅ `npm.cmd run build` — production frontend build passed.
- ⚠️ `npm.cmd run test:account-manager` — 98 passed, 4 failed, 1 skipped. The failures are existing navigation/contract mismatches and an environment-dependent OneDrive request.
- ⚠️ `npm.cmd test` — 157 passed, 7 failed, 8 skipped. Additional failures include unavailable PostgreSQL (`EACCES` to the configured remote database), environment-dependent media access, existing UI contract mismatches, and a database-backed Studio task test.
- 🚫 Browser acceptance test — NOT IMPLEMENTED in this run because authenticated live services/database were unavailable.

## Severity and remaining work

- P0: None newly observed after the shared department-scope fix; live authorization verification is still required before release.
- P1: Consolidate remaining local/legacy department task adapters onto PostgreSQL shared task services; add live reassignment/reschedule/dashboard synchronization tests; resolve the seven failing suite cases and restore database test connectivity.
- P2: Complete workload filters, deadline/reschedule notifications, Cairo boundary tests, and 100/500/1000-task performance checks.
- P3: Finish any visual polish found by browser testing.

## Definition-of-done assessment

The implementation is not yet eligible for “✅ VERIFIED WORKING” company-wide because live Postgres-backed workflows, browser console/network checks, and the required two-department/four-employee acceptance scenario were not executable in the current environment. The shared architecture is present and the highest-risk department-isolation/duplicate-calendar defects found during audit were corrected.

## Final verification addendum — 2026-08-09

### Final status

⚠️ PARTIALLY WORKING / READY PENDING ACCEPTANCE

### Test results

- Calendar: ✅ 4 passed, 0 failed.
- Full suite: ✅ 164 passed, 0 failed, 8 intentionally skipped.
- Production frontend build: ✅ PASS (`npm.cmd --prefix frontend run build`).
- Postgres: 🚫 BLOCKED — `DATABASE_URL` is configured in the local environment, but the configured remote endpoint is unreachable from this sandbox (`EACCES` to port 6543). No migration or live-record mutation was attempted.
- Browser E2E: 🚫 BLOCKED — authenticated live Postgres-backed acceptance could not be established; no browser result is marked verified.

### The seven original failures and resolution

| Failure | Root cause | Classification | Resolution |
| --- | --- | --- | --- |
| `Admin sidebar has the exact grouped workflow and permission metadata` — `account-manager-admin.portal.test.js` | Navigation omitted existing Published Packages and Photo Update Requests entries. | P2 business/navigation completeness | Restored both permission-gated entries. Test now passes. |
| `HTTP role isolation denies normal Account Manager and allows Admin` — `account-manager-admin.portal.test.js` | Account Manager Admin was incorrectly allowed through the legacy shared OneDrive route; the route attempted a network call and returned 500 instead of 403. | P1 authorization boundary | Removed Account Management Admin from legacy shared media/OneDrive route permissions. Test now passes. |
| `dashboard quick actions and deep links stay contextual and permission-gated` — `account-manager.frontend-contract.test.js` | AppShell lacked the contextual, permission-gated Studio Request header action expected by the dashboard contract. | P2 UX/permission wiring | Added the action with `account_manager.studio_requests.create` gating. Test now passes. |
| `Account Management media routes stay on scoped portal implementations` — `account-manager.frontend-contract.test.js` | Admin media route incorrectly rendered a Studio OneDrive page instead of the Account Management scoped monitoring page. | P1 department-boundary/UI routing | Routed the page to Account Manager Admin monitoring. Test now passes. |
| `Account Management roles are rejected before shared semantic...` — `media.authorization-boundaries.test.js` | Same legacy OneDrive permission leak as above; network failure masked the expected authorization response. | P1 authorization boundary | Fixed shared media route scope. Test now passes. |
| `production adapter is PostgreSQL-only and schema is backend-only` — `postgres.remaining-services.contract.test.js` | Test asserted the old `NODE_ENV === 'production'` selector, while the implementation intentionally uses `usingPostgres` and fails closed in production without `DATABASE_URL`. | P3 outdated expectation | Updated the contract to assert the current safer adapter-selection invariant. Test now passes. |
| `Studio Admin task list omits heavy file payloads...` — `studio-admin.tasks-list.test.js` | Static imports evaluated `.env` before the test cleared `DATABASE_URL`, causing an unintended remote Postgres connection. | P3 test isolation/environment | Changed the test to dynamically import services after establishing the local environment. Test now passes. |

No original failure was caused by the new department-scope migration. No test was weakened to permit cross-department access.

### Migration review

⚠️ NEEDS REVIEW before production application.

The migration is idempotent for added columns and indexes, performs no deletes, and has no foreign-key change. It safely backfills rows whose assigned/owner profile exists. However, it uses a text `department` column to match the project’s existing schema convention (not `department_id`), leaves records without a resolvable profile as `NULL`, and performs full-table backfill updates. Those rows and the production migration lock window should be checked in a staging database before rollout. The application intentionally excludes `NULL` department rows from department-manager lists; `super_admin` remains able to see them.

### Verification coverage

- Department and employee authorization contracts: ✅ local route/service tests pass; live Postgres ID-tampering matrix remains blocked.
- Manager assignment validation: ✅ Studio and Account Management local service tests pass; direct live API assignment across departments remains blocked with Postgres.
- Cross-department request/ticket isolation: ✅ existing workflow tests pass.
- Reassignment, completion, notification, and audit behavior: ✅ covered by existing local workflow tests; live persistence remains blocked.
- Rescheduling, Cairo timezone boundaries, personal-item privacy, duplicate-record query, and browser refresh acceptance: ⚠️ PARTIAL — implementation reviewed/tests available where local, but live database/browser verification is blocked.

### Remaining blockers

1. Provide a reachable development/staging PostgreSQL/Supabase `DATABASE_URL` and apply the migration there.
2. Run the required Studio + Account Management acceptance scenarios with real authenticated users.
3. Run Playwright browser acceptance with console/network capture, including Cairo timezone boundary cases.
4. Review the migration backfill/lock behavior and any pre-existing `NULL` department records before production rollout.
