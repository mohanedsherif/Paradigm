#!/usr/bin/env bash
set -euo pipefail
: "${DATABASE_URL:?DATABASE_URL must be set}"
backup_file="${1:?Usage: restore-db.sh /path/to/paradigm.dump}"
test -r "$backup_file"
pg_restore --clean --if-exists --no-owner --no-privileges --dbname="$DATABASE_URL" "$backup_file"
