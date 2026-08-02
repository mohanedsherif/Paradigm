# JSON Data Audit

| File | Current purpose | Classification | Production action |
|---|---|---|---|
| `shared/backend/data/database.json` | Legacy runtime users, sessions, clients, events, tasks, media and workflow records | PRODUCTION DATA — MUST MIGRATE | Retain only as migration input; blocked at production runtime. |
| `template/contacts.json` | Template/demo asset | OBSOLETE | Do not serve as application data. |
| `template/eu.topo.json` | Static map asset | STATIC CONFIG | Keep if the template map is retained. |
| `package.json`, `backend/package.json`, `frontend/package.json`, `package-lock.json` | Build/package metadata | STATIC CONFIG | Keep. |
| `railway.json` | Deployment configuration | STATIC CONFIG | Keep; secrets remain environment variables. |

There are no frontend imports of a domain JSON file. JSON runtime access is confined to the development/test adapter and is prohibited in production. Production workflow records are stored in PostgreSQL by `postgresRows.service.js`; `dataStore.service.js` never imports the filesystem adapter in production.
