import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  mediaAssetsSeed,
  mediaFoldersSeed,
  mediaSyncJobsSeed,
  mediaTagsSeed
} from '../data/mediaWorkspaceSeed.js';
import { EVENT_CATEGORIES } from '../config/eventCategories.js';
import { hashPassword, isPasswordHashed } from './password.service.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const dataDir = path.resolve(__dirname, '../data');
const databaseFile = process.env.PARADIGM_DATABASE_FILE
  ? path.resolve(process.env.PARADIGM_DATABASE_FILE)
  : path.join(dataDir, 'database.json');
let databaseCache = null;
let databaseCacheMtimeMs = 0;
let databaseCacheSize = 0;
let databaseInitialized = false;

function assertLegacyJsonAllowed() {
  if (process.env.NODE_ENV === 'production' || String(process.env.DATABASE_URL || '').trim()) {
    const error = new Error('Legacy JSON persistence is disabled whenever DATABASE_URL is configured or NODE_ENV=production. Use PostgreSQL/Supabase for this workflow.');
    error.code = 'LEGACY_JSON_DISABLED';
    error.status = 503;
    throw error;
  }
}

const tableNames = [
  'users',
  'sessions',
  'departments',
  'tasks',
  'task_messages',
  'comments',
  'requests',
  'studies',
  'clients',
  'events',
  'categories',
  'event_categories',
  'event_assignments',
  'event_brief_attachments',
  'storage_operations',
  'photo_update_requests',
  'approval_history',
  'event_references',
  'record_history',
  'documents',
  'catering_services',
  'app_settings',
  'notifications',
  'user_preferences',
  'notification_preferences',
  'announcements',
  'announcement_audiences',
  'announcement_recipients',
  'audit_log',
  'folders',
  'assets',
  'tags',
  'sync_jobs',
  'studio_task_versions',
  'studio_media_files',
  'studio_activity_logs',
  'studio_tickets',
  'studio_ticket_messages',
  'studio_event_assignments',
  'studio_task_categories',
  'studio_upload_batches',
  'studio_media_assets',
  'studio_media_versions',
  'studio_media_metadata',
  'studio_pr_packages',
  'studio_pr_package_versions',
  'studio_pr_package_items',
  'studio_review_requests',
  'studio_review_comments',
  'studio_internal_notes',
  'event_area_categories',
  'work_submissions',
  'work_submission_categories',
  'work_submission_files',
  'submission_reviews',
  'submission_review_comments',
  'storage_connections',
  'storage_folders',
  'storage_items',
  'event_storage_folders',
  'photographer_upload_requests',
  'photographer_submissions',
  'media_files',
  'graph_upload_sessions',
  'storage_sync_state',
  'storage_audit_logs',
  'storage_events',
  'account_manager_assignments',
  'account_manager_task_status_history',
  'account_manager_announcements',
  'account_manager_announcement_recipients',
  'studio_announcements',
  'studio_announcement_recipients',
  'studio_announcement_reads',
  'studio_requests',
  'studio_request_categories',
  'shared_request_messages',
  'request_conversations',
  'request_conversation_members',
  'request_messages',
  'request_message_attachments',
  'request_status_history',
  'package_feedback',
  'photo_update_items',
  'photographer_tasks',
  'photographer_task_messages',
  'photography_categories',
  'photography_deliveries',
  'photography_change_requests',
  'photography_change_items',
  'proposals',
  'proposal_media_items',
  'task_attachments'
  ,'omi_connections','omi_sync_runs','meeting_sessions','meeting_transcript_segments','meeting_summaries'
  ,'extracted_requirements','extracted_action_items','meeting_reviews','meeting_recordings','meeting_reports'
  ,'proposed_calendar_items','client_knowledge','integration_audit_logs','omi_webhook_events'
  ,'account_manager_admin_dashboard_snapshots','account_manager_team_performance_snapshots'
  ,'user_onboarding_progress'
];

function defaultDatabase() {
  const now = new Date().toISOString();
  const seedEmails = {
    admin: 'admin@paradigm.it',
    studio: 'studio@paradigm.studio',
    'studio.admin': 'studio.admin@paradigm.studio',
    manager: 'manager@paradigm.management',
    'account.manager': 'account.manager@paradigm.accounts',
    'account.admin': 'account.admin@paradigm.accounts'
  };

  return {
    users: [
      {
        id: 1,
        username: 'admin',
        email: seedEmails.admin,
        name: 'Admin',
        password: hashPassword('admin123'),
        role: 'super_admin',
        department: 'it',
        disabled: false,
        initials: 'AD',
        assignedClientIds: [],
        assignedEventIds: [],
        created_at: now
      },
      {
        id: 2,
        username: 'studio',
        email: seedEmails.studio,
        name: 'Studio User',
        password: hashPassword('studio123'),
        role: 'studio',
        department: 'studio',
        disabled: false,
        initials: 'SU',
        assignedClientIds: [],
        assignedEventIds: [],
        created_at: now
      },
      {
        id: 3,
        username: 'studio.admin',
        email: seedEmails['studio.admin'],
        name: 'Studio Admin',
        password: hashPassword('studioadmin123'),
        role: 'studio_admin',
        department: 'studio',
        disabled: false,
        initials: 'SA',
        assignedClientIds: [],
        assignedEventIds: [],
        created_at: now
      },
      {
        id: 4,
        username: 'manager',
        email: seedEmails.manager,
        name: 'Operations Manager',
        password: hashPassword('manager123'),
        role: 'manager',
        department: 'management',
        disabled: false,
        initials: 'OM',
        assignedClientIds: [],
        assignedEventIds: [],
        created_at: now
      },
      {
        id: 6,
        username: 'account.manager',
        email: seedEmails['account.manager'],
        name: 'Account Manager',
        password: hashPassword('account123'),
        role: 'account_manager',
        department: 'account_management',
        disabled: false,
        initials: 'AM',
        assignedClientIds: ['client-001'],
        assignedEventIds: ['event-001'],
        created_at: now
      },
      {
        id: 7,
        username: 'account.admin',
        email: seedEmails['account.admin'],
        name: 'Account Manager Admin',
        password: hashPassword('accountadmin123'),
        role: 'account_manager_admin',
        department: 'account_management',
        disabled: false,
        initials: 'AA',
        assignedClientIds: [],
        assignedEventIds: [],
        created_at: now
      }
    ],
    sessions: [],
    departments: [
      { id: 'dept-studio', name: 'Studio', key: 'studio', lead: 'Studio Admin', status: 'active' },
      { id: 'dept-account', name: 'Account Management', key: 'account_management', lead: 'Account Manager Admin', status: 'active' },
      { id: 'dept-it', name: 'IT', key: 'it', lead: 'Super Admin', status: 'active' }
    ],
    tasks: [
      { id: 'task-001', title: 'Prepare Desert Ceremony PR set', department: 'studio', assigneeRole: 'studio', assigneeUserId: 2, status: 'in_progress', priority: 'high', dueDate: '2026-07-15' },
      { id: 'task-002', title: 'Assign winter campaign metadata pass', department: 'studio', assigneeRole: 'studio_admin', assigneeUserId: 3, status: 'open', priority: 'medium', dueDate: '2026-07-12' },
      { id: 'task-003', title: 'Review photographer uploads', department: 'account_management', assigneeRole: 'account_manager', assigneeUserId: 6, status: 'open', priority: 'high', dueDate: '2026-07-10' },
    ],
    task_messages: [],
    comments: [],
    requests: [
      { id: 'req-001', title: 'Need final desert ceremony selects', type: 'studio_request', department: 'account_management', requestedByUserId: 6, status: 'pending', detail: 'Account manager requested final selects from studio.' }
    ],
    studies: [
      { id: 'study-001', title: 'Desert Ceremony Proposal', clientId: 'client-001', eventId: 'event-001', status: 'review', ownerUserId: 6 }
    ],
    clients: [
      { id: 'client-001', name: 'Aster Events', accountManagerUserId: 6, status: 'active' },
      { id: 'client-002', name: 'Harbor Group', accountManagerUserId: 7, status: 'active' }
    ],
    events: [
      { id: 'event-001', clientId: 'client-001', name: 'Desert Ceremony', date: '2026-05-14', accountManagerUserId: 6 },
      { id: 'event-002', clientId: 'client-002', name: 'Harbor Launch', date: '2026-03-09', accountManagerUserId: 7 }
    ],
    categories: EVENT_CATEGORIES.map((category) => ({
      ...category,
      createdAt: now,
      updatedAt: now
    })),
    event_categories: [],
    event_assignments: [],
    event_brief_attachments: [],
    storage_operations: [],
    photo_update_requests: [
      { id: 'photo-update-001', assetId: 'asset-002', eventId: 'event-001', requestedByUserId: 6, status: 'submitted', reason: 'Client requested a portrait replacement.' }
    ],
    approval_history: [],
    event_references: [],
    record_history: [],
    documents: [],
    catering_services: [],
    app_settings: [],
    notifications: [],
    user_preferences: [],
    notification_preferences: [],
    announcements: [],
    announcement_audiences: [],
    announcement_recipients: [],
    audit_log: [],
    folders: mediaFoldersSeed,
    assets: mediaAssetsSeed,
    tags: mediaTagsSeed,
    sync_jobs: mediaSyncJobsSeed,
    studio_task_versions: [],
    studio_media_files: [],
    studio_activity_logs: [],
    studio_tickets: [
      {
        id: 'ticket-001',
        ticketNumber: 'ST-1001',
        title: 'Missing final selects for Desert Ceremony',
        description: 'Final ceremony selects need confirmation before PR preparation can continue.',
        category: 'Missing Files',
        priority: 'High',
        status: 'Open',
        createdByUserId: 3,
        assignedEmployeeId: 2,
        assignedTeam: 'Studio',
        participants: [2, 3],
        relatedResourceType: 'Studio task',
        relatedResourceId: 'task-001',
        sharedWithAccountManager: false,
        dueDate: '2026-07-15',
        createdAt: now,
        updatedAt: now,
        resolvedAt: null,
        closedAt: null
      },
      {
        id: 'ticket-002',
        ticketNumber: 'ST-1002',
        title: 'OneDrive upload batch needs retry',
        description: 'A studio upload batch stalled during sync and needs an internal check.',
        category: 'OneDrive Issue',
        priority: 'Normal',
        status: 'Assigned',
        createdByUserId: 2,
        assignedEmployeeId: 3,
        assignedTeam: 'Studio Admin',
        participants: [2, 3],
        relatedResourceType: 'Upload batch',
        relatedResourceId: 'batch-001',
        sharedWithAccountManager: false,
        dueDate: '',
        createdAt: now,
        updatedAt: now,
        resolvedAt: null,
        closedAt: null
      }
    ],
    studio_ticket_messages: [
      {
        id: 1,
        ticketId: 'ticket-001',
        senderUserId: 3,
        body: 'Studio Admin created this ticket.',
        messageType: 'system',
        attachments: [],
        replyToMessageId: null,
        editedAt: null,
        readBy: [3],
        createdAt: now
      }
    ],
    studio_event_assignments: [],
    studio_task_categories: [],
    studio_upload_batches: [],
    studio_media_assets: [],
    studio_media_versions: [],
    studio_media_metadata: [],
    studio_pr_packages: [],
    studio_pr_package_versions: [],
    studio_pr_package_items: [],
    studio_review_requests: [],
    studio_review_comments: [],
    studio_internal_notes: [],
    event_area_categories: [],
    work_submissions: [],
    work_submission_categories: [],
    work_submission_files: [],
    submission_reviews: [],
    submission_review_comments: [],
    storage_connections: [],
    storage_folders: [],
    storage_items: [],
    event_storage_folders: [],
    photographer_upload_requests: [],
    photographer_submissions: [],
    media_files: [],
    graph_upload_sessions: [],
    storage_sync_state: [],
    storage_audit_logs: [],
    storage_events: [],
    account_manager_assignments: [],
    account_manager_task_status_history: [],
    account_manager_announcements: [],
    account_manager_announcement_recipients: [],
    studio_announcements: [],
    studio_announcement_recipients: [],
    studio_announcement_reads: [],
    studio_requests: [],
    studio_request_categories: [],
    shared_request_messages: [],
    request_conversations: [],
    request_conversation_members: [],
    request_messages: [],
    request_message_attachments: [],
    request_status_history: [],
    package_feedback: [],
    photo_update_items: [],
    photographer_tasks: [],
    photographer_task_messages: [],
    photography_categories: [],
    photography_deliveries: [],
    photography_change_requests: [],
    photography_change_items: [],
    proposals: [],
    proposal_media_items: [],
    task_attachments: [],
    omi_connections: [],
    omi_sync_runs: [],
    meeting_sessions: [],
    meeting_transcript_segments: [],
    meeting_summaries: [],
    extracted_requirements: [],
    extracted_action_items: [],
    meeting_reviews: [],
    meeting_recordings: [],
    meeting_reports: [],
    proposed_calendar_items: [],
    client_knowledge: [],
    integration_audit_logs: [],
    omi_webhook_events: [],
    storage: {},
    _meta: {
      nextIds: {
        users: 8,
        sessions: 1,
        departments: 1,
        tasks: 1,
        task_messages: 1,
        comments: 1,
        requests: 1,
        studies: 1,
        clients: 1,
        events: 1,
        categories: 1,
        event_categories: 1,
        event_assignments: 1,
        event_brief_attachments: 1,
        storage_operations: 1,
        photo_update_requests: 1,
        approval_history: 1,
        event_references: 1,
        record_history: 1,
        documents: 1,
        catering_services: 1,
        app_settings: 1,
        notifications: 1,
        user_preferences: 1,
        notification_preferences: 1,
        announcements: 1,
        announcement_audiences: 1,
        announcement_recipients: 1,
        audit_log: 1,
        folders: 1,
        assets: 1,
        tags: 1,
        sync_jobs: 1,
        studio_task_versions: 1,
        studio_media_files: 1,
        studio_activity_logs: 1,
        studio_tickets: 1,
        studio_ticket_messages: 2,
        studio_event_assignments: 1,
        studio_task_categories: 1,
        studio_upload_batches: 1,
        studio_media_assets: 1,
        studio_media_versions: 1,
        studio_media_metadata: 1,
        studio_pr_packages: 1,
        studio_pr_package_versions: 1,
        studio_pr_package_items: 1,
        studio_review_requests: 1,
        studio_review_comments: 1,
        studio_internal_notes: 1,
        event_area_categories: 1,
        work_submissions: 1,
        work_submission_categories: 1,
        work_submission_files: 1,
        submission_reviews: 1,
        submission_review_comments: 1,
        storage_connections: 1,
        storage_folders: 1,
        storage_items: 1,
        event_storage_folders: 1,
        photographer_upload_requests: 1,
        photographer_submissions: 1,
        media_files: 1,
        graph_upload_sessions: 1,
        storage_sync_state: 1,
        storage_audit_logs: 1,
        storage_events: 1,
        account_manager_assignments: 1,
        account_manager_task_status_history: 1,
        account_manager_announcements: 1,
        account_manager_announcement_recipients: 1,
        studio_announcements: 1,
        studio_announcement_recipients: 1,
        studio_announcement_reads: 1,
        studio_requests: 1,
        studio_request_categories: 1,
        shared_request_messages: 1,
        request_conversations: 1,
        request_conversation_members: 1,
        request_messages: 1,
        request_message_attachments: 1,
        request_status_history: 1,
        package_feedback: 1,
        photo_update_items: 1,
        photographer_tasks: 1,
        photographer_task_messages: 1,
        photography_categories: 1,
        photography_deliveries: 1,
        photography_change_requests: 1,
        photography_change_items: 1,
        proposals: 1,
        proposal_media_items: 1,
        task_attachments: 1
      }
    }
  };
}

function ensureDatabase() {
  if (databaseInitialized) return;
  databaseInitialized = true;
  assertLegacyJsonAllowed();
  fs.mkdirSync(path.dirname(databaseFile), { recursive: true });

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

  if (!db._meta.nextIds || typeof db._meta.nextIds !== 'object') {
    db._meta.nextIds = {};
    changed = true;
  }

  const categorySeededAt = new Date().toISOString();
  for (const category of EVENT_CATEGORIES) {
    const exists = db.categories.some((current) => (
      current.id === category.id || current.code === category.code
    ));

    if (!exists) {
      db.categories.push({
        ...category,
        createdAt: categorySeededAt,
        updatedAt: categorySeededAt
      });
      changed = true;
    }
  }

  for (const table of tableNames) {
    const maxId = db[table].reduce((max, row) => Math.max(max, Number(row.id) || 0), 0);
    const nextId = Number(db._meta.nextIds[table] || 0);
    if (nextId < maxId + 1) {
      db._meta.nextIds[table] = maxId + 1;
      changed = true;
    }
  }

  if (!db.users.some((user) => user.username === 'admin')) {
    db.users.unshift(defaultDatabase().users[0]);
    db._meta.nextIds.users = Math.max(db._meta.nextIds.users, 8);
    changed = true;
  }

  const defaults = defaultDatabase();
  const legacyEmailMap = {
    'admin@paradigm.local': 'admin@paradigm.it',
    'studio@paradigm.local': 'studio@paradigm.studio',
    'studio.admin@paradigm.local': 'studio.admin@paradigm.studio',
    'manager@paradigm.local': 'manager@paradigm.management',
    'account.manager@paradigm.local': 'account.manager@paradigm.accounts',
    'account.admin@paradigm.local': 'account.admin@paradigm.accounts'
  };
  const defaultUsersByUsername = new Map(defaults.users.map((user) => [user.username, user]));

  db.users = db.users.map((user) => {
    const { passwordHash, ...rest } = user;
    const fallback = defaultUsersByUsername.get(user.username);
    const normalizedPassword = isPasswordHashed(rest.password)
      ? rest.password
      : hashPassword(rest.password || passwordHash || fallback?.password || 'changeme123');

    const normalized = {
      ...rest,
      email: legacyEmailMap[String(rest.email || '').toLowerCase()] || rest.email || fallback?.email || `${rest.username}@paradigm.local`,
      password: normalizedPassword,
      role: rest.role === 'admin' ? 'super_admin' : rest.role,
      disabled: Boolean(rest.disabled),
      department: rest.department || fallback?.department || 'studio',
      initials: rest.initials || fallback?.initials || String(rest.name || rest.username).slice(0, 2).toUpperCase(),
      assignedClientIds: Array.isArray(rest.assignedClientIds) ? rest.assignedClientIds : fallback?.assignedClientIds || [],
      assignedEventIds: Array.isArray(rest.assignedEventIds) ? rest.assignedEventIds : fallback?.assignedEventIds || []
    };

    if (JSON.stringify(normalized) !== JSON.stringify(user)) changed = true;
    return normalized;
  });

  for (const user of defaults.users) {
    if (!db.users.some((currentUser) => currentUser.username === user.username || currentUser.email === user.email)) {
      db.users.push(user);
      changed = true;
    }
  }

  for (const table of ['departments', 'tasks', 'requests', 'studies', 'clients', 'events', 'photo_update_requests', 'studio_tickets', 'studio_ticket_messages']) {
    if (db[table].length === 0 && defaults[table]?.length) {
      db[table] = defaults[table].map((row) => ({ ...row }));
      changed = true;
    }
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
  assertLegacyJsonAllowed();
  ensureDataDirOnly();
  ensureDatabase();
  const stats = fs.statSync(databaseFile);

  // Most portal requests read several tables. Re-parsing the full local JSON
  // database for every table made a single screen load repeatedly parse MBs of
  // data. Reuse it until an external edit changes the file.
  if (
    databaseCache
    && databaseCacheMtimeMs === stats.mtimeMs
    && databaseCacheSize === stats.size
  ) {
    return databaseCache;
  }

  databaseCache = JSON.parse(fs.readFileSync(databaseFile, 'utf8'));
  databaseCacheMtimeMs = stats.mtimeMs;
  databaseCacheSize = stats.size;
  return databaseCache;
}

function writeDatabase(db) {
  assertLegacyJsonAllowed();
  fs.mkdirSync(path.dirname(databaseFile), { recursive: true });
  fs.writeFileSync(databaseFile, JSON.stringify(db, null, 2));
  const stats = fs.statSync(databaseFile);
  databaseCache = db;
  databaseCacheMtimeMs = stats.mtimeMs;
  databaseCacheSize = stats.size;
}

function ensureDataDirOnly() {
  fs.mkdirSync(path.dirname(databaseFile), { recursive: true });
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
    if (filter.op === 'ilike') {
      const needle = String(filter.value || '').replaceAll('%', '').toLowerCase();
      return filtered.filter((row) => String(row[filter.column] || '').toLowerCase().includes(needle));
    }

    if (filter.op === 'in') {
      const expectedSet = new Set((filter.value || []).map(normalizeValue));
      return filtered.filter((row) => expectedSet.has(row[filter.column]));
    }

    const expected = normalizeValue(filter.value);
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

// Legacy data is initialized on the first local request. This avoids parsing
// and normalizing the multi-megabyte JSON fixture before the HTTP listener is
// ready, while keeping the existing validation and seeding behavior intact.
