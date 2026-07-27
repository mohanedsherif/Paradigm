#!/usr/bin/env bash
set -euo pipefail
: "${DATABASE_URL:?DATABASE_URL must be set}"
backup_dir="${PARADIGM_BACKUP_DIR:-/backups/paradigm}"
mkdir -p "$backup_dir"
stamp="$(date -u +%F_%H%M%S)"
target="$backup_dir/paradigm_${stamp}.dump"
pg_dump --format=custom --no-owner --no-privileges --file="$target" "$DATABASE_URL"
find "$backup_dir" -type f -name 'paradigm_*.dump' -mtime +"${PARADIGM_BACKUP_RETENTION_DAYS:-7}" -delete
printf 'Created %s\n' "$target"
