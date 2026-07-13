# OneDrive Architecture

Paradigm stores event photography in a Paradigm-owned SharePoint document library or OneDrive for Business drive. The backend uses Microsoft Graph application permissions; photographers never receive Microsoft access tokens and never authenticate with Microsoft.

Core modules:

- `shared/backend/services/microsoftGraph.service.js`: app-only token acquisition, in-memory token cache, safe Graph retries, secret redaction.
- `shared/backend/services/graphDrive.service.js`: site/drive discovery, id-based folder operations, upload-session creation, thumbnail/download references.
- `shared/backend/services/storageProvisioning.service.js`: Paradigm event and submission folder provisioning.
- `shared/backend/services/photographerUpload.service.js`: manager upload links, public token validation, media-file records, progress, manifests, embedding handoff events.
- `config/storage-taxonomy.yaml`: single source of truth for photographer upload categories.

The JSON local database is extended with storage tables. Remote OneDrive item IDs are canonical; paths are diagnostic only.
