# Image and text embedding search

The `202607270001_media_embeddings.sql` migration adds a private Supabase Storage
bucket named `media` and a `public.media_embeddings` table. Upload image bytes to
the bucket, create a `public.media` record that has `storage_bucket = 'media'`
and a `storage_object_path`, then save its embedding through
`upsertMediaEmbedding`.

Text-to-image search requires a *multimodal* model: the text query and every
image must use the same vector space. This project defaults to the 768-dimension
`clip-vit-large-patch14` space. Generate the image vector when an upload is
complete; generate the text vector at search time; pass each resulting number
array to the repository.

```js
import {
  searchMediaByEmbedding,
  upsertMediaEmbedding,
} from '../shared/backend/db/repositories/mediaEmbeddings.repository.js';

await upsertMediaEmbedding({ mediaId, embedding: imageVector });
const matches = await searchMediaByEmbedding({ embedding: textVector, limit: 20 });
```

The database deliberately does not generate embeddings itself. Run the model in
a separate trusted worker (for example, a server-side CLIP service) and never
put its credentials in browser code. Do not store image binaries in a normal
PostgreSQL row: Supabase Storage handles files, while PostgreSQL holds metadata
and vectors. The HNSW cosine index provides fast approximate nearest-neighbour
search; no general vector similarity index can truthfully guarantee O(1) exact
search.
