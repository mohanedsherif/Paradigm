# Account Manager Media OneDrive Search

This note documents the media-gallery update for:

- `/account-manager/media`

## What Changed

- Added a OneDrive image search panel to the Account Manager media page.
- Users can type a file name or subject name, then search the connected OneDrive from the website.
- Users can optionally limit the search to a folder path.
- Search results are filtered to images only.
- Search result cards show:
  - image thumbnail when OneDrive returns one
  - file name
  - file size
  - last modified date
  - `Open in OneDrive` action
- Existing authorized media remains below the OneDrive search panel.

## Backend/API

- `listOneDriveFiles` now accepts a `search` parameter.
- `/api/integrations/onedrive/files` now passes `search` through to the OneDrive service.
- The OneDrive service now supports Microsoft Graph drive search by typed query.
- OneDrive folder listing now requests thumbnails as well.

## Files Changed

- `departments/account-management/frontend/pages/MediaDeliveryPages.jsx`
- `shared/frontend/services/api.js`
- `shared/backend/controllers/oneDrive.controller.js`
- `shared/backend/services/oneDrive.service.js`
- `app/frontend/styles.css`
- `app/frontend/i18n/locales/accountManager.en.js`
- `app/frontend/i18n/locales/accountManager.ar.js`

## Verification

Run:

```bash
npm.cmd run build
```

Manual check:

- Open `/account-manager/media`.
- Type a search term in `OneDrive image search`.
- Confirm image results appear when OneDrive is connected and matching files exist.
