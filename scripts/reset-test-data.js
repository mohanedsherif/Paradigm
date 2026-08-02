import pg from 'pg';
import '../shared/backend/config/env.js';
import { hashPassword } from '../shared/backend/services/password.service.js';
import { buildApplicationRecords, testProfiles } from './test-data.fixture.js';

const APPLY_FLAG = '--apply';
const apply = process.argv.includes(APPLY_FLAG);
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 });

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL is required. This reset targets the configured PostgreSQL test database.');
}

function dateAt(dayOffset, hour = 10) {
  const value = new Date(Date.now() + dayOffset * 24 * 60 * 60 * 1000);
  value.setUTCHours(hour, 0, 0, 0);
  return value.toISOString();
}

function dateOnly(dayOffset) {
  return dateAt(dayOffset).slice(0, 10);
}

async function currentSummary(client) {
  const core = await client.query(`
    select
      (select count(*)::int from public.profiles) as profiles,
      (select count(*)::int from public.clients) as clients,
      (select count(*)::int from public.events) as events,
      (select count(*)::int from public.tasks) as tasks,
      (select count(*)::int from public.application_records) as application_records
  `);
  const collections = await client.query(`
    select collection, count(*)::int as count
    from public.application_records
    group by collection
    order by collection
  `);
  return { ...core.rows[0], collections: Object.fromEntries(collections.rows.map((row) => [row.collection, row.count])) };
}

async function resetOperationalTables(client) {
  await client.query(`
    truncate table
      public.clients,
      public.events,
      public.tasks,
      public.calendar_events,
      public.todos,
      public.notifications,
      public.notification_preferences,
      public.announcements,
      public.audit_logs,
      public.security_sessions
    restart identity cascade
  `);
  await client.query(`delete from public.application_records where collection <> 'app_settings'`);
  await client.query(`delete from public.application_storage_objects`);
  await client.query(`select setval('public.task_number_seq', 1, false)`);
}

async function upsertProfiles(client) {
  const roles = await client.query('select id, key from public.roles');
  const roleIds = new Map(roles.rows.map((role) => [role.key, role.id]));
  const ids = new Map();

  for (const profile of testProfiles) {
    const roleId = roleIds.get(profile.role);
    if (!roleId) throw new Error(`Missing role ${profile.role}. Apply database migrations first.`);
    const result = await client.query(`
      insert into public.profiles (
        legacy_user_id, username, password_hash, first_name, last_name, email,
        phone, role_id, department, status, updated_at
      ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,'ACTIVE',now())
      on conflict (email) do update set
        legacy_user_id = excluded.legacy_user_id,
        username = excluded.username,
        password_hash = excluded.password_hash,
        first_name = excluded.first_name,
        last_name = excluded.last_name,
        phone = excluded.phone,
        role_id = excluded.role_id,
        department = excluded.department,
        status = 'ACTIVE',
        updated_at = now()
      returning id
    `, [
      String(profile.legacyId), profile.username, hashPassword(profile.password),
      profile.firstName, profile.lastName, profile.email, profile.phone, roleId,
      profile.department
    ]);
    ids.set(profile.legacyId, result.rows[0].id);
  }

  return ids;
}

async function seedCoreRecords(client, profileIds) {
  const clientSpecs = [
    ['Nile Horizon Developments', 'Nile Horizon Developments', 'layla@nilehorizon.example', '+20 2 5550 1101', 6],
    ['Atlas Mobility Egypt', 'Atlas Mobility Egypt', 'karim@atlasmobility.example', '+20 2 5550 1102', 12],
    ['Palm & Pearl Hospitality', 'Palm & Pearl Hospitality', 'mona@palmandpearl.example', '+20 2 5550 1103', 13],
    ['Crescent Bank', 'Crescent Bank', 'amr@crescentbank.example', '+20 2 5550 1104', 14],
    ['Aurora Health Network', 'Aurora Health Network', 'dina@aurorahealth.example', '+20 2 5550 1105', 6]
  ];
  const clientIds = new Map();
  for (const [name, company, email, phone, managerLegacyId] of clientSpecs) {
    const result = await client.query(`
      insert into public.clients (name, company_name, email, phone, status, account_manager_id)
      values ($1,$2,$3,$4,'ACTIVE',$5) returning id
    `, [name, company, email, phone, profileIds.get(managerLegacyId)]);
    clientIds.set(name, result.rows[0].id);
  }

  const eventSpecs = [
    ['Nile Horizon Developments', 'Nile Heights Phase II Launch', 'New Cairo', 8, '18:00', '22:00', 'CONFIRMED', 6],
    ['Atlas Mobility Egypt', 'Atlas Dealer Summit', 'Royal Maxim Palace Kempinski', 15, '09:00', '17:00', 'CONFIRMED', 12],
    ['Palm & Pearl Hospitality', 'Palm Summer Menu Campaign', 'North Coast', -5, '14:00', '20:00', 'IN_PROGRESS', 13],
    ['Crescent Bank', 'Crescent SME Forum', 'The St. Regis Cairo', 24, '10:00', '16:00', 'PLANNING', 14],
    ['Aurora Health Network', 'Aurora Clinic Opening', 'Sheikh Zayed', 4, '11:00', '15:00', 'CONFIRMED', 6],
    ['Nile Horizon Developments', 'Nile Horizon Town Hall', 'Cairo Festival City', -18, '12:00', '17:00', 'COMPLETED', 6],
    ['Atlas Mobility Egypt', 'Atlas EV Roadshow', 'District 5', 36, '16:00', '23:00', 'PLANNING', 12],
    ['Palm & Pearl Hospitality', 'Palm & Pearl Annual Gala', 'Soma Bay', 48, '19:00', '23:30', 'DRAFT', 13]
  ];
  const eventIds = new Map();
  for (const [clientName, name, location, dateOffset, start, end, status, managerLegacyId] of eventSpecs) {
    const result = await client.query(`
      insert into public.events (client_id, name, location, event_date, start_time, end_time, status, created_by)
      values ($1,$2,$3,$4,$5,$6,$7,$8) returning id
    `, [clientIds.get(clientName), name, location, dateOnly(dateOffset), start, end, status, profileIds.get(managerLegacyId)]);
    eventIds.set(name, result.rows[0].id);
  }

  const taskSpecs = [
    ['TSK-2026-01001', 'Nile Heights Phase II Launch', 'Edit Nile Heights launch teaser', 2, 6, 'IN_PROGRESS', 'URGENT', -1, 65],
    ['TSK-2026-01002', 'Atlas Dealer Summit', 'Color grade Atlas keynote selects', 8, 12, 'ASSIGNED', 'HIGH', 3, 10],
    ['TSK-2026-01003', 'Palm Summer Menu Campaign', 'Retouch Palm menu hero images', 9, 13, 'SUBMITTED', 'HIGH', 1, 90],
    ['TSK-2026-01004', 'Crescent SME Forum', 'Build Crescent forum media folders', 10, 14, 'DONE', 'MEDIUM', -3, 100],
    ['TSK-2026-01005', 'Aurora Clinic Opening', 'Prepare Aurora opening shot list', 11, 6, 'WAITING_FOR_INFO', 'HIGH', 2, 55],
    ['TSK-2026-01006', 'Nile Horizon Town Hall', 'Archive Nile Town Hall masters', 2, 6, 'DONE', 'LOW', -8, 100],
    ['TSK-2026-01007', 'Atlas EV Roadshow', 'Create Atlas roadshow social crops', 8, 12, 'PENDING', 'MEDIUM', 9, 0],
    ['TSK-2026-01008', 'Palm & Pearl Annual Gala', 'Design Palm gala press contact sheet', 9, 13, 'ASSIGNED', 'MEDIUM', 12, 5],
    ['TSK-2026-01009', 'Nile Heights Phase II Launch', 'Review metadata across August deliveries', 10, 6, 'IN_PROGRESS', 'MEDIUM', 5, 40],
    ['TSK-2026-01010', 'Aurora Clinic Opening', 'Export Aurora sponsor logo variants', 11, 6, 'SUBMITTED', 'URGENT', 0, 85],
    ['TSK-2026-01011', 'Atlas Dealer Summit', 'Prepare Atlas backstage selects', 8, 12, 'IN_PROGRESS', 'HIGH', 4, 45],
    ['TSK-2026-01012', 'Crescent SME Forum', 'Create Crescent speaker lower-thirds', 11, 14, 'ASSIGNED', 'MEDIUM', 11, 15]
  ];
  const taskIds = new Map();
  for (const [taskNumber, eventName, title, assigneeLegacyId, managerLegacyId, status, priority, dueOffset, progress] of taskSpecs) {
    const completedAt = status === 'DONE' ? dateAt(dueOffset - 1, 16) : null;
    const startedAt = progress > 0 ? dateAt(-4, 9) : null;
    const submittedAt = status === 'SUBMITTED' ? dateAt(-1, 15) : null;
    const result = await client.query(`
      insert into public.tasks (
        task_number, event_id, title, description, instructions, assigned_by, assigned_to,
        created_by_user_id, account_manager_id, studio_admin_id, status, priority,
        due_at, started_at, completed_at, submitted_at, progress_percentage
      ) values ($1,$2,$3,$4,$5,$6,$7,$6,$8,$6,$9,$10,$11,$12,$13,$14,$15)
      returning id
    `, [
      taskNumber, eventIds.get(eventName), title,
      `${title}. Use the approved brief and preserve the original media.`,
      'Upload a clearly named review version, complete the checklist, and record any blocker in the task conversation.',
      profileIds.get(3), profileIds.get(assigneeLegacyId), profileIds.get(managerLegacyId),
      status, priority, dateAt(dueOffset, 17), startedAt, completedAt, submittedAt, progress
    ]);
    taskIds.set(taskNumber, result.rows[0].id);
  }

  for (const [index, [taskNumber, , title, assigneeLegacyId, , status]] of taskSpecs.entries()) {
    const labels = ['Review the approved brief', 'Prepare and verify the deliverable', 'Upload the review version'];
    for (const [position, label] of labels.entries()) {
      const complete = status === 'DONE' || position === 0 && !['PENDING', 'ASSIGNED'].includes(status);
      await client.query(`
        insert into public.task_checklist_items (
          task_id, label, position, is_completed, completed_by, completed_at
        ) values ($1,$2,$3,$4,$5,$6)
      `, [taskIds.get(taskNumber), label, position, complete, complete ? profileIds.get(assigneeLegacyId) : null, complete ? dateAt(-2, 14) : null]);
    }
    await client.query(`
      insert into public.task_messages (task_id, sender_id, message, message_type, created_at)
      values ($1,$2,$3,$4,$5),($1,$6,$7,'TEXT',$8)
    `, [
      taskIds.get(taskNumber), profileIds.get(3), `Task assigned: ${title}`, 'SYSTEM', dateAt(-7 + (index % 4), 9),
      profileIds.get(assigneeLegacyId), index % 3 === 0 ? 'Work is progressing. I added the latest status for review.' : 'Brief received. I will flag any missing reference files here.',
      dateAt(-2 + (index % 2), 13)
    ]);
  }

  const calendarSpecs = [
    ['Weekly operations review', 'MEETING', 1, 10, 11, 4, null, null, 'ORGANIZATION', 'Paradigm meeting room'],
    ['Nile launch final briefing', 'CLIENT_MEETING', 3, 14, 15, 6, 'Nile Heights Phase II Launch', 'Nile Horizon Developments', 'TEAM', 'New Cairo'],
    ['Aurora opening site check', 'SITE_VISIT', 2, 11, 13, 6, 'Aurora Clinic Opening', 'Aurora Health Network', 'TEAM', 'Sheikh Zayed'],
    ['Atlas edit review', 'REVIEW', 4, 12, 13, 12, 'Atlas Dealer Summit', 'Atlas Mobility Egypt', 'TEAM', 'Online'],
    ['Studio delivery planning', 'PLANNING', 6, 9, 10, 3, null, null, 'TEAM', 'Studio workspace']
  ];
  for (const [title, type, offset, startHour, endHour, owner, eventName, clientName, visibility, location] of calendarSpecs) {
    await client.query(`
      insert into public.calendar_events (
        title, description, event_type, starts_at, ends_at, created_by, assigned_to,
        related_event_id, related_client_id, visibility, reminder_at, location, color
      ) values ($1,$2,$3,$4,$5,$6,$6,$7,$8,$9,$10,$11,$12)
    `, [
      title, `Fixture calendar item for ${title}.`, type, dateAt(offset, startHour), dateAt(offset, endHour), profileIds.get(owner),
      eventName ? eventIds.get(eventName) : null, clientName ? clientIds.get(clientName) : null, visibility,
      dateAt(offset, startHour - 1), location, owner === 3 ? '#7c5cff' : '#2f80ed'
    ]);
  }

  const todoSpecs = [
    ['Check Nile speaker name spellings', 6, 7, 'IN_PROGRESS', 'HIGH', 1, 'Nile Heights Phase II Launch'],
    ['Confirm Atlas sponsor logo pack', 12, 7, 'ASSIGNED', 'URGENT', 0, 'Atlas Dealer Summit'],
    ['Review Palm retouch submission', 3, 4, 'PENDING', 'HIGH', 1, 'Palm Summer Menu Campaign'],
    ['Verify Aurora export profiles', 11, 3, 'IN_PROGRESS', 'HIGH', 0, 'Aurora Clinic Opening'],
    ['Prepare weekly capacity notes', 15, 4, 'PENDING', 'MEDIUM', 3, null],
    ['Validate backup report', 16, 1, 'ASSIGNED', 'MEDIUM', 5, null]
  ];
  for (const [title, owner, assignedBy, status, priority, dueOffset, eventName] of todoSpecs) {
    await client.query(`
      insert into public.todos (title, description, owner_id, assigned_to, assigned_by, status, priority, due_at, related_event_id)
      values ($1,$2,$3,$3,$4,$5,$6,$7,$8)
    `, [title, `${title} and record the result in the related workspace.`, profileIds.get(owner), profileIds.get(assignedBy), status, priority, dateAt(dueOffset, 17), eventName ? eventIds.get(eventName) : null]);
  }

  for (const profile of testProfiles.filter((item) => !['super_admin'].includes(item.role))) {
    await client.query(`
      insert into public.notification_preferences (user_id) values ($1)
      on conflict (user_id) do nothing
    `, [profileIds.get(profile.legacyId)]);
    await client.query(`
      insert into public.notifications (user_id, type, title, message, entity_type, entity_id, read_at)
      values ($1,'TEST_DATA_READY','Your test workspace is ready',$2,'task',$3,$4)
    `, [
      profileIds.get(profile.legacyId),
      'Employees, tasks, clients, events, checklists, and conversations are ready for end-to-end testing.',
      taskIds.get(taskSpecs[(profile.legacyId + taskSpecs.length) % taskSpecs.length][0]),
      profile.legacyId % 3 === 0 ? new Date().toISOString() : null
    ]);
  }

  await client.query(`
    insert into public.announcements (title, message, created_by, starts_at, expires_at)
    values
      ('August operations test cycle','Use the seeded workspaces to test assignments, reviews, approvals, calendar items, and notifications.',$1,now(),now() + interval '30 days'),
      ('Studio export standard','Client preview exports must use sRGB while master files retain their approved working profile.',$2,now(),now() + interval '14 days')
  `, [profileIds.get(4), profileIds.get(3)]);

  return { clientIds, eventIds, taskIds };
}

async function seedApplicationRecords(client) {
  const collections = buildApplicationRecords(new Date());
  const rows = [];
  for (const [collection, records] of Object.entries(collections)) {
    for (const record of records) {
      const data = collection === 'users'
        ? { ...record, password: hashPassword(record.password) }
        : record;
      rows.push({ collection, key: String(data.id), data });
    }
  }
  await client.query(`
    insert into public.application_records (collection, record_key, data)
    select item->>'collection', item->>'key', item->'data'
    from jsonb_array_elements($1::jsonb) item
  `, [JSON.stringify(rows)]);
  return { collections: Object.keys(collections).length, records: rows.length };
}

async function verifySeed(client) {
  const summary = await currentSummary(client);
  const departments = await client.query(`
    select department, count(*)::int as employees
    from public.profiles
    where status = 'ACTIVE'
    group by department
    order by department
  `);
  const coreTasks = await client.query(`
    select status::text, count(*)::int as count
    from public.tasks
    group by status
    order by status
  `);
  const application = await client.query(`
    select collection, count(*)::int as count
    from public.application_records
    where collection = any($1::text[])
    group by collection
    order by collection
  `, [['users', 'tasks', 'clients', 'events', 'studio_tickets', 'studio_media_assets', 'studio_pr_packages', 'photographer_tasks', 'proposals']]);
  const requiredDepartments = new Set(['it', 'management', 'studio', 'account_management']);
  for (const row of departments.rows) requiredDepartments.delete(row.department);
  if (requiredDepartments.size) throw new Error(`Missing seeded departments: ${[...requiredDepartments].join(', ')}`);
  if (Number(summary.tasks) < 10 || Number(summary.application_records) < 100) {
    throw new Error('Seed verification failed: the generated dataset is incomplete.');
  }
  return { summary, departments: departments.rows, taskStatuses: coreTasks.rows, applicationCollections: application.rows };
}

async function main() {
  const client = await pool.connect();
  try {
    const before = await currentSummary(client);
    if (!apply) {
      console.log(JSON.stringify({
        mode: 'dry-run',
        message: `No data changed. Re-run with ${APPLY_FLAG} to remove old operational records and install the fixture.`,
        before,
        planned: {
          profiles: testProfiles.length,
          departments: 4,
          clients: 5,
          events: 8,
          coreTasks: 12,
          operationalReset: true,
          preserved: ['roles', 'permissions', 'media_categories', 'schema_migrations', 'app_settings']
        }
      }, null, 2));
      return;
    }

    await client.query('begin');
    try {
      await resetOperationalTables(client);
      const profileIds = await upsertProfiles(client);
      await seedCoreRecords(client, profileIds);
      const applicationSeed = await seedApplicationRecords(client);
      const after = await verifySeed(client);
      await client.query('commit');
      console.log(JSON.stringify({ mode: 'applied', before, applicationSeed, after }, null, 2));
    } catch (error) {
      await client.query('rollback');
      throw error;
    }
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((error) => {
  console.error('Test data reset failed. No partial reset was committed.');
  console.error(error);
  process.exit(1);
});

