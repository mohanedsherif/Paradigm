# Account Manager Portal

The Account Manager portal is a department-owned React module backed by the
central Express application. It reuses Paradigm's shared shell, authentication,
notifications, storage service, and Studio publishing workflow.

## Architecture

```text
/account-manager/*
  AccountManagerPortalPage
    department pages and reusable UI
    accountManagerApi service
      /api/account-manager/*
        authentication + role + permission middleware
        resource policy checks
        workflow transition service
        activity/audit + notification services
        local database adapter
        centralized OneDrive storage service
```

The browser is never an authorization boundary. Navigation and action guards
improve the interface, while every private API repeats the role, permission,
assignment, ownership, participant, or package-recipient check that applies to
the resource.

The portal does not provide public chat. Studio-request and photographer-task
messages are scoped to their parent resource. Account Manager responses never
include Studio-internal messages, internal notes, unpublished package media, or
Microsoft credentials.

## Navigation and layout

The pinned desktop sidebar is driven by grouped object metadata in
`departments/account-management/frontend/config.js`: Overview, Clients &
Events, Studio Delivery, Photography, Commercial, Tracking, and Management.
Section labels are semantic, muted headings rather than links. Management is
omitted entirely unless at least one item remains visible, and Account Manager
Team requires `account_manager.team.view`. Item-level route matchers keep one
item active for both its root route and nested detail routes.

A single navigation-summary request supplies recipient-scoped actionable
counts. Zero values render no badge, values above 99 render as `99+`, and urgent
states include translated screen-reader text in addition to semantic color.
Badge failures do not block navigation.

English uses a left-side desktop sidebar and drawer; Arabic uses the mirrored
right-side layout. The shared shell provides collapse persistence, independent
sidebar scrolling, focus trapping, Escape handling, focus restoration, and
body-scroll locking. Light, Dark, and System appearance modes continue to use
the shared semantic design tokens and Paradigm's navy/purple identity.
Collapsed state is saved per user. The expanded account card shows the complete
name and role, an ellipsized email with its full value in a tooltip, availability,
and an integrated profile/preferences/logout menu; collapsed mode keeps the
avatar and exposes the complete identity through its tooltip.

The dashboard follows an operational desktop grid: authenticated portfolio and
profile summary at the upper left, a real workflow combination chart at the
upper right, contextual responsibility and quick-action cards beneath them, a
wide active-events/deliveries table, and a workflow-status donut. Tablet and
mobile breakpoints stack the regions and replace the wide table with semantic
work cards. Arabic mirrors the surrounding shell while chart geometry retains
a readable numeric direction.

`GET /api/account-manager/dashboard` is the single summary request. It returns
only scoped, sanitized fields for:

- the authenticated profile and global portfolio metrics;
- urgency-sorted attention items with authorized deep links;
- event/request/package activity used by the range-filtered trend chart;
- the two highest-priority responsible people and their aggregate item counts;
- milestone-derived event work rows, separated into active, needs-attention,
  completed, cancelled, and archived categories;
- workflow-distribution counts and assigned client/event filter options.

Progress is the number of verified workflow milestones completed, not an
arbitrary percentage. Dashboard filters are retained in browser session
storage and update both charts and the work table locally without creating a
network request for every card. Profile metrics remain global and clearly sit
outside those filtered views. Attention items retain the documented business
priority order and every row action opens its relevant event, package, Studio
request, photographer upload/task, or photo-update workflow.

## Authorization model

Account Manager capabilities use granular permission codes under the
`account_manager.*` namespace. The principal groups are:

- dashboard, navigation summary, tasks, assigned clients, and assigned events;
- published media, published packages, feedback, and photo updates;
- Studio requests and shared request messages;
- photographer tasks and upload-request creation;
- proposals, aggregate request tracking, notifications, and own activity;
- supervisor-only team visibility, assignment, reassignment, and availability.

Normal Account Managers are restricted to their assigned client/event sets,
their own requests/tasks/proposals, and packages explicitly published to them.
Supervisor access is explicit; membership in the Account Management department
does not by itself reveal other Account Managers' workload.

## Workflow rules

Backend services own status normalization and valid transitions. Database
records store stable status codes, never translated labels.

- Event business fields can be edited while the event is in an early state.
  Once Studio processing starts, protected fields are locked.
- Opening a package records its view state explicitly. A read-only `GET` does
  not approve it or mutate its immutable package-version contents.
- When individual review is enabled, approval and rejection are recorded as
  separate Account Manager decisions. Rejection requires contextual feedback
  for Studio; neither decision changes the package item or media version.
- Requesting changes preserves the published version and creates a new editable
  Studio revision workflow. A later publish produces a new version.
- Image feedback targets a package item/media version. Photo updates also retain
  the source version and create provider-bound replacement-version records.
  Studio supplies the replacement OneDrive identifiers, the backend re-reads
  and verifies that exact item and folder, and Account Manager review happens
  only after the replacement reaches `ready_for_review`.
- Submitted Studio requests are bridged into Studio-owned tickets. Studio
  messages remain internal unless an employee deliberately marks the individual
  message `shared_with_account_manager`; internal notes and raw Studio ticket
  records are never returned through Account Manager endpoints.
- Proposal media is accepted only after the backend confirms that the media is
  the current immutable version of a non-expired published package, is approved,
  provider-verified, and accessible to the proposal owner. All proposal media is
  prevalidated before the proposal or its media rows are inserted.
- Photographer originals use collision-safe storage names while preserving the
supplied original filename and checksum. Completion is accepted only after
the storage provider confirms that the item belongs to the expected drive and
upload folder.

## Storage and uploads

All Microsoft Graph and OneDrive behavior remains inside the shared storage
services. Account Managers can create an event-scoped photographer upload
request, but cannot read or change the OneDrive connection or configuration.

Storage records retain provider identifiers (`driveId`, `itemId`, and
`parentItemId`) alongside the display path, checksum, version, and sync status.
Paths are organizational metadata, not the resource identity or authorization
mechanism. The public photographer endpoint uses a hashed, expiring, revocable
application token; it does not expose a Microsoft access token or permanent
share link. Public endpoints are rate limited, validate MIME type, file size and
filenames, send `no-store` response headers, and use the centralized storage
service's provider upload session for large files. Browser-reported failures are
persisted without accepting forged completion; a reselected file creates a new
attempt and supersedes the failed/abandoned attempt without changing either
provider destination. Finalization requires an exact drive/item/parent/name/size
binding plus MIME, malware, content-version, and checksum evidence.

The public uploader supports multi-file and folder selection, chunk progress,
and pause/resume/cancel while the browser session remains open. Provider upload
URLs remain only in browser memory and are not persisted; after a reload, the
photographer reselects the original and the backend creates a collision-safe
replacement attempt while retaining the abandoned attempt for audit history.

Published previews and downloads are served through authenticated, audited API
endpoints. The backend rechecks package-recipient and assignment authorization,
binds the request to the exact published media version, and returns only a
short-lived provider reference. OneDrive access tokens and permanent sharing
links are never exposed.

## API surface

The department router exposes the Account Manager resources under
`/api/account-manager`:

- `navigation-summary`, `dashboard`, and `tasks`;
- `clients`, `events`, event workspaces, and `media`;
- `packages`, item approval/rejection, item feedback, and package review actions;
- `studio-requests` and their shared messages;
- `feedback` and `photo-updates`;
- `photographer-tasks`, task messages, and `photographer-uploads`;
- `proposals`, aggregate `requests`, and permission-controlled `team` data.

Notification open actions derive their destination on the server after
revalidating the recipient's authorization. Client-provided notification URLs
are not trusted.

## Data model

The JSON database adapter initializes the Account Manager workflow collections
without changing the existing Studio collections. Assignments, shared request
messages, package feedback, photo-update items, photographer tasks/messages,
proposals, and proposal media are stored separately. Existing generic tasks,
notifications, Studio package versions/items, photographer upload requests,
storage items, and audit records remain the system-of-record where applicable.

`PARADIGM_DATABASE_FILE` can point tests or local tooling at an isolated JSON
database. Never run mutation tests against a production or shared development
database. The JSON adapter is suitable for local development, not concurrent or
durable production storage; migrate these tables to a transactional managed
database before production scale.

## Security operations

Session bearer values are stored only as SHA-256 digests. Legacy plaintext
sessions are invalidated when the upgraded authentication service is first
used. Legacy plaintext delegated OneDrive tokens fail closed unless the storage
encryption key is configured, in which case the service migrates them to the
encrypted representation before use.

For any environment or repository history that previously contained plaintext
session or OneDrive tokens:

1. Revoke the Microsoft delegated grant and rotate the Microsoft application
   secret/certificate as applicable.
2. Invalidate all application sessions and require users to sign in again.
3. Configure the production storage-encryption key through the secret manager.
4. Remove the live JSON database from version control and purge sensitive file
   history using the organization's approved incident process.
5. Review audit logs for unexpected access before restoring the integration.

Code changes cannot perform those external revocations automatically.

## Verification

Run the frontend build and localization parity check:

```bash
npm run build
npm run test:i18n
```

Run the Account Manager security and workflow suite:

```bash
npm run test:account-manager
```

Every test in that suite sets an isolated temporary `PARADIGM_DATABASE_FILE`.
Storage integration tests contact Microsoft only when explicitly enabled and
configured; the normal suite does not validate a live Microsoft tenant or an
external malware-scanning service.
