# OneDrive Media Search

The Studio Admin media page at `/studio-admin/media` searches and browses the configured Microsoft OneDrive or SharePoint drive through the backend only.

## Flow

Studio Admin -> Media page -> `/api/onedrive/search` -> Microsoft Graph -> configured drive.

The React frontend never receives Microsoft tenant secrets, client secrets, or access tokens.

## Endpoint

`GET /api/onedrive/search`

Query parameters:

- `q`: search text for filenames, folder names, events, clients, locations, dates, categories, or extensions.
- `folderId`: browse a specific OneDrive folder.
- `category`: category/folder filter text.
- `date`: ISO date filter text.
- `page` or `cursor`: opaque pagination cursor returned by the previous response.
- `limit`: page size from 1 to 100, default 50.

Response:

```json
{
  "items": [
    {
      "id": "drive-item-id",
      "name": "podium_001.jpg",
      "type": "image",
      "mimeType": "image/jpeg",
      "size": 12456000,
      "createdAt": "2026-07-20T10:00:00Z",
      "modifiedAt": "2026-07-20T10:30:00Z",
      "folderId": "parent-folder-id",
      "folderPath": "/CairoICT_2026-07-20_NewCairo_Event/Podium",
      "webUrl": "https://...",
      "thumbnailUrl": "https://...",
      "downloadUrl": "https://...",
      "event": "Cairo ICT",
      "category": "Podium",
      "location": "New Cairo",
      "date": "2026-07-20",
      "oneDriveStatus": "available"
    }
  ],
  "nextCursor": "opaque-cursor",
  "total": 50
}
```

## Supported Media

Only image files are returned from search results:

- `.jpg`
- `.jpeg`
- `.png`
- `.webp`
- `.heic`

Folders are also returned so admins can browse the configured drive without opening OneDrive manually.

## Metadata Extraction

When folders follow the pattern `EventName_Date_Location_Label/Category/FileName`, the backend derives:

- `event` from the event folder name before the date.
- `date` from the first `YYYY-MM-DD` segment.
- `location` from the segments between date and label.
- `category` from the parent folder containing the image.

Example:

`CairoICT_2026-07-20_NewCairo_Event/Podium/IMG_2024.jpg`

Becomes:

- Event: `Cairo ICT`
- Date: `2026-07-20`
- Location: `New Cairo`
- Category: `Podium`

## Configuration

The endpoint uses the existing Microsoft storage configuration:

- `MICROSOFT_TENANT_ID`
- `MICROSOFT_CLIENT_ID`
- `MICROSOFT_CLIENT_SECRET` when `MICROSOFT_AUTH_MODE=client_secret`
- `MICROSOFT_DRIVE_ID` or SharePoint site/library settings
- `MICROSOFT_ROOT_FOLDER_NAME` for default folder browsing

Search uses Microsoft Graph search and pagination. The browser only receives a single page of results at a time.
