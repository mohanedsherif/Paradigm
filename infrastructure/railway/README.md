# Railway background services

Deploy these as three services in the same Railway project as the API. The two
workers are private processes and must not receive public domains. The CLIP API
should use Railway private networking; a public domain is not required.

| Service | Root directory | Config file | Start |
|---|---|---|---|
| `automation-worker` | `/` | `/infrastructure/railway/automation-worker.railway.json` | `npm run worker:automation` |
| `media-worker` | `/` | `/infrastructure/railway/media-worker.railway.json` | Dockerfile `CMD` |
| `clip-embedding-api` | `/AI_models/embedding-service` | `/AI_models/embedding-service/railway.json` | Dockerfile `CMD` |

Required service variables:

- `automation-worker`: `NODE_ENV=production`, the same `DATABASE_URL` used by
  the API, and mail provider variables needed by reminder delivery.
- `media-worker`: `NODE_ENV=production`, the API's `DATABASE_URL`, Microsoft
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

## YOLO model artifacts

The media worker uses `infrastructure/railway/media-worker.Dockerfile`. It pins
and installs the Python inference dependencies and downloads model artifacts at
image-build time. `AI_models/yolo/model-artifacts.json` is the reviewed manifest:
the YOLO release asset is accepted only when its SHA-256 matches, and the
Grounding DINO fallback is pinned to an immutable Hugging Face commit. Runtime
network access is disabled for both Hugging Face and Transformers, so a worker
cannot silently replace either model.

The default build installs PyTorch's CPU wheels and leaves `YOLO_DEVICE=auto`.
For a GPU worker, rebuild with an approved CUDA wheel index in the
`PYTORCH_INDEX_URL` build variable and set `YOLO_DEVICE` to the allocated CUDA
device (for example, `0`).

Large weights stay excluded from Git and the Docker build context. To use an
approved private registry mirror, set the Docker build variable
`YOLO_MODEL_ARTIFACT_URL`; the mirrored file must have the manifest's checksum.
The build URL must be anonymously readable (or a short-lived signed URL). Do
not store registry credentials in Railway JSON, the manifest, or `.env` files.
