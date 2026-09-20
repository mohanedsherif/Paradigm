# Railway background services

Deploy these as three services in the same Railway project as the API. The two
workers are private processes and must not receive public domains. The CLIP API
should use Railway private networking; a public domain is not required.

| Service | Root directory | Config file | Start |
|---|---|---|---|
| `automation-worker` | `/` | `/infrastructure/railway/automation-worker.railway.json` | `npm run worker:automation` |
| `media-worker` | `/` | `/infrastructure/railway/media-worker.railway.json` | Dockerfile `CMD` |
| `clip-embedding-api` | `/AI_models/embedding-service` | `/AI_models/embedding-service/railway.json` | Dockerfile `CMD` |

Required variables for every real service (`web`, `automation-worker`, and
`media-worker`): `NODE_ENV=production`, `PARADIGM_ENV` (`staging` or
`production`), `DATABASE_URL`, `STORAGE_ENCRYPTION_KEY`, `FRONTEND_URL`,
`PUBLIC_API_URL` (including `/api`), and `PARADIGM_ENABLE_DEMO_SEED=false`.
Staging must use an isolated PostgreSQL database. Set
`PARADIGM_PRODUCTION_DATABASE_HOSTS` on staging to a comma-separated list of
known production database hosts for an additional startup guard.

Service-specific variables:

- `web`: `CLIP_EMBEDDING_ENDPOINT` and `CLIP_EMBEDDING_API_KEY`. The semantic
  media search endpoint (`POST /api/media/search/semantic`) runs in the API
  process and calls the CLIP service directly to embed the query text — it is
  not proxied through `media-worker`. Without these two variables set on
  `web` itself, search requests fail with `CLIP_EMBEDDING_NOT_CONFIGURED`
  even though ingestion/embedding backfill on `media-worker` works normally.
- `automation-worker`: the same isolated `DATABASE_URL` used by the API, and
  mail provider variables needed by reminder delivery.
- `media-worker`: the API's isolated `DATABASE_URL`, Microsoft
  Graph/OneDrive variables, `STORAGE_ENCRYPTION_KEY`,
  `CLIP_EMBEDDING_ENDPOINT`, and `CLIP_EMBEDDING_API_KEY`.
- `clip-embedding-api`: `EMBEDDING_API_KEY`,
  `CLIP_MODEL=TinyCLIP-ViT-8M-16-Text-3M-YFCC15M`,
  `CLIP_PRETRAINED=wkcn`, `CLIP_MODEL_PROVIDER=tinyclip`,
  `CLIP_EMBEDDING_SPACE=TinyCLIP-ViT-8M-16-Text-3M-YFCC15M:wkcn`,
  `CLIP_EMBEDDING_DIMENSIONS=768`, and `CLIP_PRECISION=bf16`.

Use one generated secret for both `clip-embedding-api.EMBEDDING_API_KEY` and
`media-worker.CLIP_EMBEDDING_API_KEY`. Point the media worker at the private
service URL `http://clip-embedding-api.railway.internal` and set
`CLIP_EMBEDDING_PORT=8080`.
Do not set `ALLOW_UNAUTHENTICATED_EMBEDDING=true`.

The CLIP image downloads and validates its pinned model weights during the
image build, so production starts without a runtime model download. Its unauthenticated
`/health` endpoint exposes only model readiness metadata; embedding endpoints
remain API-key protected.
