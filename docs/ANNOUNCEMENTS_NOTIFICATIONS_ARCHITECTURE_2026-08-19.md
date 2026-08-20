# Paradigm announcements and notifications architecture

Date: 2026-08-19

## Outcome

Paradigm has two deliberately separate communication surfaces:

- Announcements are durable company or department communications. Publication snapshots the recipient set, supports pinning, expiration, explicit acknowledgment, analytics, scheduling, revision, and archival.
- Notifications are per-user, actionable workflow signals. They have categories, priority, unread state, dismissal, pagination, deep links, idempotency keys, and optional delivery records.

The Express API is the sole authorization boundary. React never determines recipient eligibility or trusts client-provided counts. PostgreSQL is the production source of truth; the JSON adapter remains a local-development/test compatibility path.

## End-to-end flow

```text
Business action / announcement composer
            |
            v
Express service validates actor, scope, resource, and recipient status
            |
            +--> PostgreSQL transaction: domain state + notification/outbox rows
            |                              |
            |                              v
            |                     automation_jobs worker
            |                              |
            |                              v
            |                     Microsoft Graph email
            |
            v
GET /api/notifications or /api/announcements
            |
            v
Bell, history center, dashboard summary, urgent banner, detail page
```

## Data model

| Table | Responsibility |
| --- | --- |
| `announcements` | Content, lifecycle, priority/category, schedule/expiry, pin/ack flags, related resource, immutable revision chain, publisher department. |
| `announcement_audiences` | Normalized company, department, role, or individual targeting rules. |
| `announcement_recipients` | Publication-time recipient snapshot plus delivered, viewed, acknowledged, and banner-dismissed timestamps. |
| `notifications` | Per-user actionable record with actor, category, priority, entity/deep link, metadata, expiry, read and dismissal state. |
| `notification_deliveries` | Per-channel status and attempts for in-app/email delivery. |
| `automation_jobs` / `automation_logs` | Durable scheduled publication, email, due-soon, overdue, retries, errors, locks and operations visibility. |
| `audit_logs` | Announcement create/update/publish/archive actions and recipient counts. |

Migration: `supabase/migrations/202608190001_announcements_notification_platform.sql`.

## Announcement lifecycle and safety

`DRAFT -> SCHEDULED -> PUBLISHED -> ARCHIVED`

- Expiration is derived for display without destroying the published record.
- Only active users are previewed or snapshotted. Disabled/invited users are suppressed at send time too.
- Department publishers can target only their own department, including selected-user and role audiences. Company-wide or cross-department targeting is Super Admin only.
- The backend calculates the exact preview count and recipient list.
- Publication is idempotent. `(announcement_id, user_id)` and `(user_id, event_key)` uniqueness prevent duplicate recipients/notifications.
- Published content and recipient snapshots are immutable. Content changes require a new revision; archival preserves history and analytics.
- Viewing and explicit acknowledgment are separate idempotent writes.
- Urgent publication creates in-app delivery and an email outbox job in the same PostgreSQL transaction.
- Plain text is rendered through React escaping. Related URLs allow only same-app paths or credential-free HTTP(S) URLs.

## Authorization matrix

| Role | Read addressed announcements | Publish department | Publish company/cross-department | Analytics |
| --- | ---: | ---: | ---: | ---: |
| Studio Employee | Yes | No | No | No |
| Studio Admin | Yes | Studio only | No | Own department |
| Account Manager | Yes | No | No | No |
| Account Manager Admin | Yes | Account Management only | No | Own department |
| Manager | Yes | No | No | No |
| Super Admin / IT | Yes | Yes | Yes | Yes |

Route authorization is enforced in `announcement.service.js`; permission keys are also registered in the centralized permission configuration and migration. Unauthorized resources are returned as not found where disclosure would leak existence.

## API surface

| Method and route | Purpose |
| --- | --- |
| `GET /api/announcements` | Recipient inbox with active/history, unread, priority, category, acknowledgment and pagination filters. |
| `GET /api/announcements/:id` | Authorized detail; records first view. |
| `POST /api/announcements/:id/acknowledge` | Explicit acknowledgment. |
| `POST /api/announcements/:id/dismiss-banner` | Per-user urgent-banner dismissal. |
| `GET /api/announcements/audience-options` | Server-scoped departments, roles and active employees. |
| `POST /api/announcements/preview` | Exact authorized recipient preview. |
| `POST /api/announcements` | Draft, schedule or publish. |
| `PATCH /api/announcements/:id` | Safe metadata/draft edits, audience replacement, rescheduling, or revision creation. |
| `POST /api/announcements/:id/publish` | Idempotent manual publication. |
| `POST /api/announcements/:id/archive` | Safe archival. |
| `GET /api/announcements/manage` | Publisher-scoped lifecycle list. |
| `GET /api/announcements/:id/analytics` | Delivery/view/ack totals and authorized pending names. |
| `GET /api/notifications` | Filtered/paginated notification history. |
| `PATCH /api/notifications/:id/read` | Ownership-checked mark read. |
| `PATCH /api/notifications/read-all` | Mark current user's notifications read. |
| `DELETE /api/notifications/:id` | Ownership-checked soft dismissal. |
| `GET /api/notifications/:id/open` | Re-authorize target, mark read, return role-aware destination. |

## Notification event matrix

| Producer event | Recipient | Category / priority | Deep-linked resource | Email |
| --- | --- | --- | --- | --- |
| Task assigned or reassigned | Current assignee | Task / Important or Urgent | Task | Always queued |
| Task due within 24 hours | Current assignee | Task / Important | Task | No |
| Task becomes overdue | Current assignee | Task / Urgent | Task | No |
| Important event assignment/update | Assigned Account Manager | Event / Important or Urgent | Event | No |
| Studio request submitted/message | Studio ticket participants | Studio / Important or Urgent | Ticket | No |
| Studio version ready | Request owner/participants | Studio / Important | Ticket | No |
| Studio changes requested/approved | Request participants | Studio / Important or Urgent | Ticket | No |
| Photographer task assigned | Photographer | Photography / Important or Urgent | Photographer task | No |
| Photographer upload completed | Assigning owner | Photography / Important | Photographer task | No |
| Photographer upload/processing issue | Assigning owner | Photography / Important | Photographer task | No |
| Package published/revision ready | Assigned Account Manager | Studio / Important | Package | No |
| Package feedback created | Studio owner/publisher | Feedback / Important or Urgent | Feedback | No |
| Proposal ready for review | Active Account Manager Admin reviewers | Proposal / Important | Proposal | No |
| Proposal approved/delivered | Proposal owner, excluding actor | Proposal / Important | Proposal | No |
| Calendar reminder | Creator/assignee | Calendar / Normal | Calendar event | No |
| Announcement published | Snapshotted audience | Announcement / selected priority | Announcement | Urgent only |

All central notification creation suppresses inactive recipients, normalizes legacy Low/High priorities, infers category, and uses a deterministic event key. Actor IDs are supplied for the new flows so self-notification can be suppressed where the business action has an authenticated actor.

## Frontend behavior

- All employee portals expose the shared Announcements page; publisher roles additionally see the composer and management/analytics surfaces.
- Composer includes content validation, company/department/role/employee targeting, employee search, recipient preview, appearance preview, priority/category, schedule/expiry, pin, acknowledgment, and urgent confirmation.
- Dashboards show recent/pinned addressed announcements and AppShell shows a dismissible urgent banner.
- The notification bell shows a numeric unread badge and latest eight items. It polls while visible, refreshes on tab focus, and synchronizes read state between tabs with `BroadcastChannel`.
- The full notification center provides All, Unread, Tasks, Events, Studio, Photography, Media, Proposals, Feedback, Announcements and System views plus priority/date filters and server pagination.
- Deep links are resolved by the backend and re-authorized at open time.

## Email and queue design

- Microsoft Graph remains the configured provider behind the mail service.
- Task assignment email and urgent announcement email use escaped, branded templates and environment-derived Paradigm links.
- Business requests do not wait on provider delivery. They enqueue durable `automation_jobs` records.
- Worker claims use `FOR UPDATE SKIP LOCKED`, exponential retry/backoff, maximum attempts, heartbeats, correlation/idempotency keys, and stale-lock recovery.
- Terminal delivery rows are checked before a retry sends again. Delivery attempts and errors remain visible to Super Admin through the existing system queue/automation monitoring.

## Retention and operations

- `NOTIFICATION_RETENTION_DAYS` defaults to 180 for read-notification cleanup. Unread records are retained.
- `AUTOMATION_POLL_MS` controls worker polling.
- Existing Super Admin queue screens expose failed/retrying jobs and worker health; announcement email and schedule jobs use the same infrastructure.

## Deliberate limitations and next recommendations

1. Web push is not enabled. The application has a PWA shell but no production subscription/permission/endpoint lifecycle. Adding push now would create a misleading best-effort channel; implement it only with VAPID key management, subscription revocation, delivery receipts and opt-in UX.
2. Announcement attachments are not enabled. A safe implementation should reuse the authenticated storage pipeline, malware/type/size checks, immutable object references and recipient authorization rather than accepting client URLs.
3. Microsoft Graph does not provide a transactional exactly-once send primitive. Database idempotency and terminal delivery checks prevent ordinary retry duplicates, but a process crash after Graph accepts a message and before the database records `SENT` leaves a narrow at-least-once window. Provider message correlation/reconciliation is the next hardening step.
4. Older Studio Admin and Account Manager Admin announcement endpoints remain for backward compatibility. Their Studio audience leak is fixed, while the new shared pages use the unified tables/API. A later data migration can retire those legacy JSON records after production validation.
5. Notification copy falls back safely to English when a translation key is missing. Product localization should add the new announcement/category/filter strings to every supported locale.
6. Apply the migration and run a staging worker/Graph integration exercise before production rollout; local automated tests do not send real email or validate a live Supabase schema.

