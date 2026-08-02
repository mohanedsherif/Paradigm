# Omi Meeting Intelligence

## Architecture

Paradigm remains authoritative for users, clients, events, tasks, calendars, permissions, notifications, media, and audits. Omi is a transcript and conversation provider only. The integration is mounted in the existing Express app, uses the existing Account Manager portal, creates official tasks through `portalData.service.js`, creates official calendar entries through `phase2Persistence.service.js`, and delegates visual search to the existing CLIP/media embedding service.

Phase 1 supports the official Omi Developer API and a mock provider. It imports completed conversations with `GET /v1/dev/user/conversations`, `Authorization: Bearer <developer-key>`, `limit`, `offset`, and `include_transcript=true`, following the [official Omi Developer API](https://docs.omi.me/doc/developer/api/overview) and [conversation reference](https://docs.omi.me/api-reference/endpoint/conversations/list).

The sync path normalizes provider payloads, validates extraction output, prevents duplicates with `(user_id, omi_conversation_id)`, stores source references and confidence, suggests client/event matches, and creates only pending task/calendar proposals. A reviewer must explicitly approve information and confirm task/calendar creation.

## Local setup

1. Copy `.env.example` values into a local `.env`.
2. Set `OMI_ENABLED=true` and `VITE_OMI_ENABLED=true`.
3. For credential-free development set `OMI_PROVIDER=mock`.
4. Run `npm install`, `npm run dev:backend`, and `npm run dev:frontend`.
5. Sign in as an Account Manager, open **AI Assistant → Omi Connection**, enable the development connection, then synchronize conversations.

For a real personal Omi developer key, set `OMI_PROVIDER=developer_api` and set `OMI_DEV_API_KEY` on the backend. The UI never accepts or returns this key.

## Environment variables

| Variable | Purpose |
| --- | --- |
| `OMI_ENABLED` | Server-side feature flag. Defaults to disabled. |
| `VITE_OMI_ENABLED` | Build-time navigation flag. Must match the server flag. |
| `OMI_PROVIDER` | `mock` or `developer_api`. |
| `OMI_API_BASE_URL` | Defaults to `https://api.omi.me`. |
| `OMI_DEV_API_KEY` | Local/server-only Developer API key. |
| `OMI_CLIENT_ID`, `OMI_CLIENT_SECRET`, `OMI_REDIRECT_URI` | Reserved for a registered production Omi app. |
| `OMI_WEBHOOK_SECRET` | Reserved until Omi publishes an official webhook verification contract. |
| `OMI_TOKEN_ENCRYPTION_KEY` | 32-byte hex/base64 key for AES-256-GCM token envelopes. |
| `OMI_TRANSCRIPT_RETENTION_DAYS` | Transcript/audio retention metadata, default 365 days. |
| `OMI_REQUEST_TIMEOUT_MS` | Omi request timeout, default 30 seconds. |

## Database and tests

Run `npm run db:migrate` to apply `202608020002_omi_meeting_intelligence.sql`. All new tables have RLS enabled and no browser policies; only the backend database role may access them.

Run the focused suite:

```text
node --test shared/backend/tests/omi-meeting-intelligence.test.js
```

Run the whole repository suite and build:

```text
npm test
npm run build
```

Automated tests always mock Omi and never call live services. Fixtures cover English, Arabic, mixed Arabic-English, uncertain dates, malformed payloads, duplicate imports, and unrelated-user access.

## API routes

- `GET /api/integrations/omi/status`
- `POST /api/integrations/omi/connect-development`
- `POST /api/integrations/omi/disconnect`
- `POST /api/integrations/omi/sync`
- `GET /api/meetings`
- `GET /api/meetings/:meetingId`
- `PATCH /api/meetings/:meetingId/review`
- `POST /api/meetings/:meetingId/approve`
- `POST /api/meetings/:meetingId/create-tasks`
- `POST /api/meetings/:meetingId/create-studio-brief`
- `POST /api/meetings/:meetingId/search-media`
- `GET /api/meetings/:meetingId/report` (`?download=1` downloads a printable HTML report)
- `GET /api/meetings/:meetingId/audio`
- `GET /api/meetings/:meetingId/calendar-proposals`
- `PATCH /api/calendar-proposals/:proposalId`
- `POST /api/calendar-proposals/:proposalId/accept`
- `POST /api/calendar-proposals/:proposalId/reject`
- `POST /api/calendar-proposals/accept-bulk`
- `POST /api/calendar-proposals/reject-bulk`
- `GET /api/clients/:clientId/knowledge`
- `POST /api/clients/:clientId/knowledge`

## Security and privacy

- Provider credentials never enter frontend responses or production logs.
- Future stored tokens use AES-256-GCM with a server-held key.
- Account Manager meeting access is owner/event scoped; Account Manager Admin and System Admin are elevated reviewers.
- Transcript/report/audio views and all review decisions are written to both the integration audit and existing audit service.
- Raw transcript content is never logged.
- Reports contain no prompts, credentials, or raw provider metadata.
- Disconnecting removes stored credentials but retains imported Paradigm records.
- Audio uses an authenticated backend redirect only when Omi actually supplies an official reference; no public link is synthesized.
- Feature-disabled action routes return a non-enumerating error and navigation is excluded at build time.

## Production checklist and Phase 2

- Register a production Omi app and configure its HTTPS home/callback URL.
- Confirm the exact tenant/app user identity mapping for Omi’s OAuth-style flow.
- Obtain an official, documented webhook authentication/signature and replay-prevention contract from Omi before mounting a production webhook receiver. Current Omi docs describe payloads and quick responses but no signature verification method; Paradigm intentionally does not invent one.
- Obtain a documented completed-recording download/reference endpoint before enabling automatic OneDrive audio ingestion.
- Run migrations, configure a 32-byte encryption key, use a secrets manager, and verify retention policy with legal/privacy stakeholders.
- Run the automation worker for existing calendar reminder delivery.
- Add a shared queue/rate-limit store before horizontally scaling the current application.
- Add a PDF adapter only when Paradigm adopts a supported document-generation service; Phase 1 provides a secure printable/downloadable HTML report.

No Omi source code was copied, so no Omi source-code license attribution is required beyond links to its public documentation.

