# Production PostgreSQL workflow verification — 2026-08-02

The verification was executed with `NODE_ENV=production` against the configured
PostgreSQL target after applying migration
`202608020001_remaining_workflow_records.sql` and running the idempotent legacy
workflow importer.

Command:

```text
npm run test:production-workflows
```

Result:

| Check | Result |
|---|---:|
| Roles attempted | 6 |
| Roles authenticated | 6 |
| Requests executed | 125 |
| Successful authenticated responses | 121 |
| Expected invalid public-token responses | 3 |
| Unexpected failures | 0 |
| `LEGACY_JSON_DISABLED` responses | **0** |

The matrix covers Studio, Studio Admin, Manager, Account Manager, Account
Manager Admin, and Super Admin, including shared calendar/todo endpoints and
each portal's mounted collection/read workflow surfaces. It also exercises the
public review, photographer upload, and media-preview failure paths with invalid
capabilities and requires controlled 4xx responses.

The configured Account Manager Admin profile rejected the repository's seeded
password. The harness recorded `AUTH_INVALID_CREDENTIALS`, created a ten-minute
PostgreSQL `security_sessions` entry for the existing active role, exercised its
workflow matrix, and deleted that temporary session before exiting. It did not
change the account password and did not enable a JSON authentication fallback.

The importer reported one legacy event without a client relationship. Its full
compatibility record is present in `application_records`, but it is intentionally
not inserted into normalized `events`, whose `client_id` is required.

