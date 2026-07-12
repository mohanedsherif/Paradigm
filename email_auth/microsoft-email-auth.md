# Microsoft Graph OneDrive Setup

Use Microsoft Graph with:

`https://graph.microsoft.com/v1.0`

Do not use `https://microsoft.com` for Graph API calls.

## App registration mode

The current app can stay on **My organization only** if this integration is only for the Paradigm company OneDrive account.

If you later need personal Microsoft OneDrive accounts, switch the app registration to:

- Multitenant
- Personal Microsoft accounts

## Permission model

For the image management system, start with **Delegated permissions** because a user or admin signs in and connects OneDrive interactively.

For automatic task-assignment emails from the backend, also add **Application permissions** so the server can send mail without an interactive sign-in during each task assignment.

In Azure:

1. Open **API permissions**
2. Click **Add a permission**
3. Choose **Microsoft Graph**
4. Choose **Delegated permissions**
5. Add:
   `Files.ReadWrite.All`
   `offline_access`
   `User.Read`
6. Click **Grant admin consent**

For automatic email delivery:

1. Open **API permissions**
2. Click **Add a permission**
3. Choose **Microsoft Graph**
4. Choose **Application permissions**
5. Add:
   `Mail.Send`
6. Click **Grant admin consent**

Set a mailbox account that will send task emails, for example:

- `admin@paradigm.it`
- or another Microsoft 365 mailbox in the same tenant

## OAuth and backend env

You can now save these values from the admin website at:

- `Super Admin / IT Portal`
- `Microsoft Integration`

Those website values are stored in the app database and are used by the backend at runtime.

Next in Azure:

1. Open **Certificates & secrets**
2. Click **New client secret**
3. Copy the **Value** immediately

Save these in the backend `.env`:

```env
AZURE_CLIENT_ID=51cc0eae-59b1-400b-b6e3-126fa8e8299c
AZURE_TENANT_ID=5340f62b-84af-4f48-86ae-08af3c2f091c
AZURE_CLIENT_SECRET=PASTE_SECRET_VALUE_HERE
AZURE_REDIRECT_URI=http://localhost:3000/callback
GRAPH_BASE_URL=https://graph.microsoft.com/v1.0
AZURE_MAIL_SENDER=admin@paradigm.it
```

The backend also still accepts the older `ONEDRIVE_*` variables for compatibility, but `AZURE_*` is now the preferred config.

## Correct Microsoft Graph endpoints

List root folder contents:

`GET https://graph.microsoft.com/v1.0/me/drive/root/children`

Upload a small file up to 250 MB:

`PUT https://graph.microsoft.com/v1.0/me/drive/root:/Paradigm/test.jpg:/content`

To list a folder's contents, use the DriveItem children endpoint for that folder.

For 8K images or other large files, use an **upload session** because direct Graph upload only supports files up to **250 MB**.

## Backend notes

The backend is now configured to:

- Prefer `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_CLIENT_SECRET`, `AZURE_REDIRECT_URI`, and `GRAPH_BASE_URL`
- Default delegated scopes to `Files.ReadWrite.All offline_access User.Read`
- Use `https://graph.microsoft.com/v1.0` as the Graph base URL unless overridden

## Next implementation step

The backend now supports automatic Microsoft email notifications for assigned tasks.

When a `super_admin` or `manager` assigns a task to a user with an email address, the backend will attempt to send that employee an email through Microsoft Graph using:

- `POST /users/{AZURE_MAIL_SENDER}/sendMail`

This uses the same Azure app registration and client secret, but it requires:

- `Mail.Send` application permission
- admin consent
- a valid `AZURE_MAIL_SENDER` mailbox in the tenant

The backend now includes OneDrive file-operation endpoints on top of the connection flow:

- `GET /api/integrations/onedrive/files?path=Paradigm`
- `POST /api/integrations/onedrive/files/upload`
- `POST /api/integrations/onedrive/files/upload-session`
- `PUT /api/integrations/onedrive/files/upload-session`

Request shapes:

```json
{
  "fileName": "test.jpg",
  "parentPath": "Paradigm",
  "contentType": "image/jpeg",
  "contentBase64": "..."
}
```

Small direct upload uses:

- `PUT /me/drive/root:/...:/content`

Large file flow uses:

1. Create an upload session
2. Upload chunks with `uploadUrl`, `start`, `end`, `total`, and `contentBase64`
3. Finish when Graph returns the final DriveItem

The upload-session chunk route is backend-mediated, but the client still needs to split large files into chunks before sending them.
