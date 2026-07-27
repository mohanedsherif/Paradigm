# Self-hosted Supabase

This deployment is based on the official [Supabase Docker configuration](https://github.com/supabase/supabase/tree/master/docker). It runs only on the server; Paradigm communicates through its backend using `DATABASE_URL` or the server-only Supabase secret key. PostgreSQL is not published to the network and OneDrive remains the media-binary provider.

## Start locally

1. Install Docker Engine and Docker Compose v2.
2. Run `npm run supabase:keys` once and save its output securely. Copy `.env.example` to `.env`, use the generated JWT values, generate the remaining passwords, and set `SUPABASE_PUBLIC_URL`, `SITE_URL`, and redirects. `SUPABASE_PUBLISHABLE_KEY` must equal `ANON_KEY`; `SUPABASE_SECRET_KEY` must equal `SERVICE_ROLE_KEY`.
3. From this directory run `docker compose up -d`.
4. Apply the SQL migrations with the project migration command or `psql "$DATABASE_URL" -f ../../supabase/migrations/202607260001_initial_schema.sql`.
5. Set the root `.env` `DATABASE_URL`, then start the backend and frontend normally.

The named `db-data` and `storage-data` volumes persist across restarts and container recreation. Never run `docker compose down -v` on production.

## Production

Place Kong behind the existing HTTPS reverse proxy at `supabase.our-domain.com`; proxy only port 8000 on localhost. Restrict Studio to VPN/admin IPs and require the dashboard credentials. Do not publish port 5432. Review image versions against the official Docker repository before upgrades, take and verify a backup, then use `docker compose pull && docker compose up -d`.

Example Nginx location: `proxy_pass http://127.0.0.1:8000;` with websocket upgrade headers for `/realtime/v1/`.

## Backup and recovery

Set `DATABASE_URL` and optionally `PARADIGM_BACKUP_DIR=/backups/paradigm`, then run `scripts/backup-db.sh`. A cron example is `0 2 * * * /opt/paradigm/scripts/backup-db.sh`. It keeps seven daily dumps by default; store them outside Docker volumes.

List backups with `ls -lh /backups/paradigm`. Restore to a **test database first** using `DATABASE_URL=... scripts/restore-db.sh /backups/paradigm/paradigm_*.dump`; then run `psql "$DATABASE_URL" -c '\\dt public.*'` and compare critical counts such as profiles, clients, events, tasks, and media. Only then restore production during an approved maintenance window.

## Legacy import

After migrations are applied, run `DATABASE_URL=... node scripts/migrate-json-to-postgres.js`. It preserves the legacy JSON file, skips the removed Marketing records, avoids duplicate core records, and emits a JSON report. Validate the report and row counts before changing application traffic to PostgreSQL.
