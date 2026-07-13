# Upload Flow

1. Manager creates an upload request with `POST /api/events/:eventId/photographer-upload-requests`.
2. Backend provisions event and submission folders idempotently.
3. Backend returns an application upload URL, not a OneDrive share URL.
4. Photographer loads `GET /api/public/photographer-upload/:publicToken`.
5. Browser initializes each file with `POST /api/public/photographer-upload/:publicToken/files`.
6. Large files use Microsoft Graph resumable upload sessions. The Graph bearer token never leaves the backend.
7. Browser reports progress and completion to the backend.
8. Backend verifies the final drive item by ID and size.
9. Photographer finalizes with `POST /api/public/photographer-upload/:publicToken/submit`.
10. Backend creates manifest data and emits `SUBMISSION_READY_FOR_EMBEDDING`.
