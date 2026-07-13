# Troubleshooting

- `STORAGE_AUTH_FAILED`: verify tenant ID, client ID, secret/certificate, admin consent, and token authority.
- `STORAGE_PERMISSION_DENIED`: verify `Sites.Selected` assignment to the exact target site.
- `STORAGE_SITE_NOT_FOUND`: verify `MICROSOFT_SITE_ID` or hostname/path.
- `STORAGE_DRIVE_NOT_FOUND`: configure `MICROSOFT_DRIVE_ID` or exact `MICROSOFT_LIBRARY_NAME`; the app will not choose the first drive silently.
- `UPLOAD_THROTTLED`: Graph returned 429; retries honor `Retry-After`.
- `UPLOAD_VERIFICATION_FAILED`: the completed drive item did not match expected ID, parent, name, or size.

Never paste secrets, access tokens, upload URLs, or temporary download URLs into tickets or logs.
