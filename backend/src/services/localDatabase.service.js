import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  mediaAssetsSeed,
  mediaFoldersSeed,
  mediaSyncJobsSeed,
  mediaTagsSeed
} from '../data/mediaWorkspaceSeed.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const dataDir = path.resolve(__dirname, '../../data');
const databaseFile = path.join(dataDir, 'database.json');

const tableNames = [
  'users',
  'event_references',
  'record_history',
  'documents',
  'catering_services',
  'app_settings',
  'notifications',
  'audit_log',
  'folders',
  'assets',
  'tags',
  'sync_jobs'
];

function defaultDatabase() {
  const now = new Date().toISOString();

  return {
    users: [
      {
        id: 1,
        username: 'admin',
        name: 'Admin',
        password: 'admin123',
        role: 'admin',
        created_at: now
      }
    ],
    event_references: [],
    record_history: [],
    documents: [],
    catering_services: [],
    app_settings: [],
    notifications: [],
    audit_log: [],
    folders: mediaFoldersSeed,
    assets: mediaAssetsSeed,
    tags: mediaTagsSeed,
    sync_jobs: mediaSyncJobsSeed,
    storage: {},
    _meta: {
      nextIds: Object.fromEntries(tableNames.map((table) => [table, table === 'users' ? 2 : 1]))
    }
  };
}

function ensureDatabase() {
  fs.mkdirSync(dataDir, { recursive: true });

  if (!fs.existsSync(databaseFile)) {
    writeDatabase(defaultDatabase());
    return;
  }

  const db = readDatabase();
  let changed = false;

  for (const table of tableNames) {
    if (!Array.isArray(db[table])) {
      db[table] = [];
      changed = true;
    }
  }

  if (!db.storage || typeof db.storage !== 'object') {
    db.storage = {};
    changed = true;
  }

  if (!db._meta) {
    db._meta = { nextIds: {} };
    changed = true;
  }

  for (const table of tableNames) {
    if (!db._meta.nextIds[table]) {
      const maxId = db[table].reduce((max, row) => Math.max(max, Number(row.id) || 0), 0);
      db._meta.nextIds[table] = maxId + 1;
      changed = true;
    }
  }

  if (!db.users.some((user) => user.username === 'admin')) {
    db.users.unshift(defaultDatabase().users[0]);
    db._meta.nextIds.users = Math.max(db._meta.nextIds.users, 2);
    changed = true;
  }

  if (!db._meta.bootstrap) {
    db._meta.bootstrap = {};
    changed = true;
  }

  if (!db._meta.bootstrap.mediaWorkspaceV1) {
    const hasMediaData = ['folders', 'assets', 'tags', 'sync_jobs'].some((table) => db[table].length > 0);

    if (!hasMediaData) {
      db.folders = mediaFoldersSeed.map((row) => ({ ...row }));
      db.assets = mediaAssetsSeed.map((row) => ({ ...row }));
      db.tags = mediaTagsSeed.map((row) => ({ ...row }));
      db.sync_jobs = mediaSyncJobsSeed.map((row) => ({ ...row }));
      changed = true;
    }

    db._meta.bootstrap.mediaWorkspaceV1 = true;
    changed = true;
  }

  if (changed) writeDatabase(db);
}

function readDatabase() {
  ensureDataDirOnly();
  return JSON.parse(fs.readFileSync(databaseFile, 'utf8'));
}

function writeDatabase(db) {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(databaseFile, JSON.stringify(db, null, 2));
}

function ensureDataDirOnly() {
  fs.mkdirSync(dataDir, { recursive: true });
  if (!fs.existsSync(databaseFile)) {
    fs.writeFileSync(databaseFile, JSON.stringify(defaultDatabase(), null, 2));
  }
}

function assertTable(table) {
  if (!tableNames.includes(table)) {
    const error = new Error(`Unknown table: ${table}`);
    error.status = 404;
    throw error;
  }
}

function normalizeValue(value) {
  if (value === 'true') return true;
  if (value === 'false') return false;
  if (value === 'null') return null;
  if (value !== '' && !Number.isNaN(Number(value))) return Number(value);
  return value;
}

function applyFilters(rows, filters = []) {
  return filters.reduce((filtered, filter) => {
    const expected = normalizeValue(filter.value);

    if (filter.op === 'ilike') {
      const needle = String(filter.value || '').replaceAll('%', '').toLowerCase();
      return filtered.filter((row) => String(row[filter.column] || '').toLowerCase().includes(needle));
    }

    return filtered.filter((row) => row[filter.column] === expected);
  }, rows);
}

function selectColumns(rows, columns) {
  if (!columns || columns === '*') return rows;

  const wanted = columns.split(',').map((column) => column.trim()).filter(Boolean);
  return rows.map((row) => Object.fromEntries(wanted.map((column) => [column, row[column]])));
}

function queryRows(rows, query) {
  let result = applyFilters([...rows], query.filters);

  if (query.order?.column) {
    const { column, ascending = true } = query.order;
    result.sort((a, b) => {
      const left = a[column] ?? '';
      const right = b[column] ?? '';
      if (left === right) return 0;
      return (left > right ? 1 : -1) * (ascending ? 1 : -1);
    });
  }

  if (Number.isInteger(query.from) && Number.isInteger(query.to)) {
    result = result.slice(query.from, query.to + 1);
  } else if (Number.isInteger(query.limit)) {
    result = result.slice(0, query.limit);
  }

  return selectColumns(result, query.columns);
}

export function listRows(table, query = {}) {
  assertTable(table);
  const db = readDatabase();
  const rows = queryRows(db[table], query);
  return {
    data: query.single ? rows[0] || null : rows,
    count: query.count ? applyFilters(db[table], query.filters).length : undefined
  };
}

export function insertRows(table, rows) {
  assertTable(table);
  const db = readDatabase();
  const now = new Date().toISOString();
  const inputRows = Array.isArray(rows) ? rows : [rows];

  const createdRows = inputRows.map((row) => {
    const id = db._meta.nextIds[table]++;
    return {
      id,
      created_at: row.created_at || now,
      ...row,
      id: row.id || id
    };
  });

  db[table].push(...createdRows);
  writeDatabase(db);
  return { data: createdRows };
}

export function updateRows(table, filters, patch) {
  assertTable(table);
  const db = readDatabase();
  const now = new Date().toISOString();
  const updated = [];

  db[table] = db[table].map((row) => {
    const match = applyFilters([row], filters).length === 1;
    if (!match) return row;
    const next = { ...row, ...patch, updated_at: patch.updated_at || now };
    updated.push(next);
    return next;
  });

  writeDatabase(db);
  return { data: updated };
}

export function deleteRows(table, filters) {
  assertTable(table);
  const db = readDatabase();
  const removed = [];

  db[table] = db[table].filter((row) => {
    const match = applyFilters([row], filters).length === 1;
    if (match) removed.push(row);
    return !match;
  });

  writeDatabase(db);
  return { data: removed };
}

export function upsertRow(table, row, key = 'key') {
  assertTable(table);
  const db = readDatabase();
  const now = new Date().toISOString();
  const index = db[table].findIndex((item) => item[key] === row[key]);

  if (index >= 0) {
    db[table][index] = { ...db[table][index], ...row, updated_at: row.updated_at || now };
    writeDatabase(db);
    return { data: [db[table][index]] };
  }

  const id = db._meta.nextIds[table]++;
  const created = { id, created_at: now, ...row, id: row.id || id };
  db[table].push(created);
  writeDatabase(db);
  return { data: [created] };
}

export function saveStorageObject(bucket, objectPath, payload) {
  const db = readDatabase();
  const storageKey = `${bucket}/${objectPath}`;
  db.storage[storageKey] = {
    bucket,
    path: objectPath,
    dataUrl: payload.dataUrl,
    contentType: payload.contentType,
    name: payload.name,
    updated_at: new Date().toISOString()
  };
  writeDatabase(db);
  return { path: objectPath, publicUrl: `/api/storage/${encodeURIComponent(bucket)}/${encodeURIComponent(objectPath)}` };
}

export function getStorageObject(bucket, objectPath) {
  const db = readDatabase();
  return db.storage[`${bucket}/${objectPath}`] || null;
}

export function removeStorageObjects(bucket, paths) {
  const db = readDatabase();
  for (const objectPath of paths) {
    delete db.storage[`${bucket}/${objectPath}`];
  }
  writeDatabase(db);
  return { data: paths };
}

ensureDatabase();
