# Security

Secrets are read from environment variables and must never be committed. Public upload tokens are 256-bit random values stored only as SHA-256 hashes. Token comparisons use timing-safe equality.

The public photographer flow does not expose Microsoft access tokens, cannot browse the drive, and is scoped to one upload request. Upload session URLs are treated as temporary secrets and are not stored in persistent database fields.

Audit metadata is scrubbed for sensitive keys. Original photographer files are immutable after submission; default destructive behavior should archive rather than permanently delete.
