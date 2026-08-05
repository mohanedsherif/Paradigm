const DAY = 24 * 60 * 60 * 1000;

function iso(base, dayOffset, hour = 10, minute = 0) {
  const value = new Date(base.getTime() + dayOffset * DAY);
  value.setUTCHours(hour, minute, 0, 0);
  return value.toISOString();
}

function day(base, dayOffset) {
  return iso(base, dayOffset).slice(0, 10);
}

export const testProfiles = [
  { legacyId: 1, username: 'admin', email: 'admin@paradigm.it', firstName: 'Youssef', lastName: 'Nassar', role: 'super_admin', department: 'it', password: 'admin123', phone: '+20 100 100 0101' },
  { legacyId: 2, username: 'studio', email: 'studio@paradigm.studio', firstName: 'Mariam', lastName: 'Adel', role: 'studio', department: 'studio', password: 'studio123', phone: '+20 100 200 0102' },
  { legacyId: 3, username: 'studio.admin', email: 'studio.admin@paradigm.studio', firstName: 'Salma', lastName: 'Hassan', role: 'studio_admin', department: 'studio', password: 'studioadmin123', phone: '+20 100 200 0103' },
  { legacyId: 4, username: 'manager', email: 'manager@paradigm.management', firstName: 'Omar', lastName: 'Fathy', role: 'manager', department: 'management', password: 'manager123', phone: '+20 100 300 0104' },
  { legacyId: 6, username: 'account.manager', email: 'account.manager@paradigm.accounts', firstName: 'Nour', lastName: 'El Din', role: 'account_manager', department: 'account_management', password: 'account123', phone: '+20 100 400 0106' },
  { legacyId: 7, username: 'account.admin', email: 'account.admin@paradigm.accounts', firstName: 'Dalia', lastName: 'Mostafa', role: 'account_manager_admin', department: 'account_management', password: 'accountadmin123', phone: '+20 100 400 0107' },
  { legacyId: 8, username: 'kareem.sayed', email: 'kareamsayed@paradigm.studio', firstName: 'Kareem', lastName: 'Sayed', role: 'studio', department: 'studio', password: 'Test123!', phone: '+20 100 200 0108' },
  { legacyId: 9, username: 'lina.farouk', email: 'lina.farouk@paradigm.studio', firstName: 'Lina', lastName: 'Farouk', role: 'studio', department: 'studio', password: 'Test123!', phone: '+20 100 200 0109' },
  { legacyId: 10, username: 'ahmed.samir', email: 'ahmed.samir@paradigm.studio', firstName: 'Ahmed', lastName: 'Samir', role: 'studio', department: 'studio', password: 'Test123!', phone: '+20 100 200 0110' },
  { legacyId: 11, username: 'rana.khalil', email: 'rana.khalil@paradigm.studio', firstName: 'Rana', lastName: 'Khalil', role: 'studio', department: 'studio', password: 'Test123!', phone: '+20 100 200 0111' },
  { legacyId: 12, username: 'farah.younis', email: 'farah.younis@paradigm.accounts', firstName: 'Farah', lastName: 'Younis', role: 'account_manager', department: 'account_management', password: 'Test123!', phone: '+20 100 400 0112' },
  { legacyId: 13, username: 'tarek.amin', email: 'tarek.amin@paradigm.accounts', firstName: 'Tarek', lastName: 'Amin', role: 'account_manager', department: 'account_management', password: 'Test123!', phone: '+20 100 400 0113' },
  { legacyId: 14, username: 'hala.nabil', email: 'hala.nabil@paradigm.accounts', firstName: 'Hala', lastName: 'Nabil', role: 'account_manager', department: 'account_management', password: 'Test123!', phone: '+20 100 400 0114' },
  { legacyId: 15, username: 'mahmoud.riad', email: 'mahmoud.riad@paradigm.management', firstName: 'Mahmoud', lastName: 'Riad', role: 'manager', department: 'management', password: 'Test123!', phone: '+20 100 300 0115' },
  { legacyId: 16, username: 'nader.ali', email: 'nader.ali@paradigm.it', firstName: 'Nader', lastName: 'Ali', role: 'super_admin', department: 'it', password: 'Test123!', phone: '+20 100 100 0116' }
];

export function buildApplicationRecords(baseDate = new Date()) {
  const timestamp = iso(baseDate, -2, 9);
  const users = testProfiles.map((profile, index) => ({
    id: profile.legacyId,
    username: profile.username,
    email: profile.email,
    name: `${profile.firstName} ${profile.lastName}`,
    password: profile.password,
    role: profile.role,
    department: profile.department,
    disabled: false,
    initials: `${profile.firstName[0]}${profile.lastName[0]}`.toUpperCase(),
    availability: index % 4 === 0 ? 'busy' : 'available',
    capacity: profile.department === 'account_management' ? 85 : 100,
    assignmentEligible: true,
    lastActivityAt: iso(baseDate, index % 2 ? -1 : 0, 8 + (index % 8)),
    assignedClientIds: [],
    assignedEventIds: [],
    created_at: iso(baseDate, -120 - index)
  }));

  const clients = [
    { id: 'client-nile', clientCode: 'CLI-1001', name: 'Nile Horizon Developments', companyName: 'Nile Horizon Developments', industry: 'Real Estate', contactName: 'Layla Kamal', email: 'layla@nilehorizon.example', phone: '+20 2 5550 1101', status: 'active', accountManagerUserId: 6, department: 'account_management', notes: 'Quarterly launches and executive events.', createdAt: iso(baseDate, -150) },
    { id: 'client-atlas', clientCode: 'CLI-1002', name: 'Atlas Mobility Egypt', companyName: 'Atlas Mobility Egypt', industry: 'Automotive', contactName: 'Karim Wahba', email: 'karim@atlasmobility.example', phone: '+20 2 5550 1102', status: 'active', accountManagerUserId: 12, department: 'account_management', notes: 'Product launches and dealer conferences.', createdAt: iso(baseDate, -130) },
    { id: 'client-palm', clientCode: 'CLI-1003', name: 'Palm & Pearl Hospitality', companyName: 'Palm & Pearl Hospitality', industry: 'Hospitality', contactName: 'Mona Rashed', email: 'mona@palmandpearl.example', phone: '+20 2 5550 1103', status: 'active', accountManagerUserId: 13, department: 'account_management', notes: 'Hotels, dining campaigns, and seasonal content.', createdAt: iso(baseDate, -110) },
    { id: 'client-crescent', clientCode: 'CLI-1004', name: 'Crescent Bank', companyName: 'Crescent Bank', industry: 'Financial Services', contactName: 'Amr Shalaby', email: 'amr@crescentbank.example', phone: '+20 2 5550 1104', status: 'active', accountManagerUserId: 14, department: 'account_management', notes: 'Internal communications and annual forums.', createdAt: iso(baseDate, -90) },
    { id: 'client-aurora', clientCode: 'CLI-1005', name: 'Aurora Health Network', companyName: 'Aurora Health Network', industry: 'Healthcare', contactName: 'Dina Helmy', email: 'dina@aurorahealth.example', phone: '+20 2 5550 1105', status: 'active', accountManagerUserId: 6, department: 'account_management', notes: 'Hospital openings and health awareness campaigns.', createdAt: iso(baseDate, -75) }
  ];

  const events = [
    { id: 'event-nile-launch', eventCode: 'EVT-2601', clientId: 'client-nile', name: 'Nile Heights Phase II Launch', location: 'New Cairo', eventDate: day(baseDate, 8), date: day(baseDate, 8), startTime: '18:00', endTime: '22:00', status: 'confirmed', accountManagerUserId: 6, department: 'account_management', createdAt: iso(baseDate, -45) },
    { id: 'event-atlas-summit', eventCode: 'EVT-2602', clientId: 'client-atlas', name: 'Atlas Dealer Summit', location: 'Royal Maxim Palace Kempinski', eventDate: day(baseDate, 15), date: day(baseDate, 15), startTime: '09:00', endTime: '17:00', status: 'confirmed', accountManagerUserId: 12, department: 'account_management', createdAt: iso(baseDate, -35) },
    { id: 'event-palm-menu', eventCode: 'EVT-2603', clientId: 'client-palm', name: 'Palm Summer Menu Campaign', location: 'North Coast', eventDate: day(baseDate, -5), date: day(baseDate, -5), startTime: '14:00', endTime: '20:00', status: 'in_progress', accountManagerUserId: 13, department: 'account_management', createdAt: iso(baseDate, -42) },
    { id: 'event-crescent-forum', eventCode: 'EVT-2604', clientId: 'client-crescent', name: 'Crescent SME Forum', location: 'The St. Regis Cairo', eventDate: day(baseDate, 24), date: day(baseDate, 24), startTime: '10:00', endTime: '16:00', status: 'planning', accountManagerUserId: 14, department: 'account_management', createdAt: iso(baseDate, -24) },
    { id: 'event-aurora-opening', eventCode: 'EVT-2605', clientId: 'client-aurora', name: 'Aurora Clinic Opening', location: 'Sheikh Zayed', eventDate: day(baseDate, 4), date: day(baseDate, 4), startTime: '11:00', endTime: '15:00', status: 'confirmed', accountManagerUserId: 6, department: 'account_management', createdAt: iso(baseDate, -28) },
    { id: 'event-nile-townhall', eventCode: 'EVT-2606', clientId: 'client-nile', name: 'Nile Horizon Town Hall', location: 'Cairo Festival City', eventDate: day(baseDate, -18), date: day(baseDate, -18), startTime: '12:00', endTime: '17:00', status: 'completed', accountManagerUserId: 6, department: 'account_management', createdAt: iso(baseDate, -60) },
    { id: 'event-atlas-roadshow', eventCode: 'EVT-2607', clientId: 'client-atlas', name: 'Atlas EV Roadshow', location: 'District 5', eventDate: day(baseDate, 36), date: day(baseDate, 36), startTime: '16:00', endTime: '23:00', status: 'planning', accountManagerUserId: 12, department: 'account_management', createdAt: iso(baseDate, -12) },
    { id: 'event-palm-gala', eventCode: 'EVT-2608', clientId: 'client-palm', name: 'Palm & Pearl Annual Gala', location: 'Soma Bay', eventDate: day(baseDate, 48), date: day(baseDate, 48), startTime: '19:00', endTime: '23:30', status: 'draft', accountManagerUserId: 13, department: 'account_management', createdAt: iso(baseDate, -8) }
  ];

  const studioTaskSpecs = [
    ['ST-26001', 'Edit Nile Heights launch teaser', 'event-nile-launch', 2, 'in_progress', 'urgent', -1, 65, 14400],
    ['ST-26002', 'Color grade Atlas keynote selects', 'event-atlas-summit', 8, 'assigned', 'high', 3, 10, 1800],
    ['ST-26003', 'Retouch Palm menu hero images', 'event-palm-menu', 9, 'ready_for_review', 'high', 1, 90, 21600],
    ['ST-26004', 'Build Crescent forum media folders', 'event-crescent-forum', 10, 'completed', 'medium', -3, 100, 7200],
    ['ST-26005', 'Prepare Aurora opening shot list', 'event-aurora-opening', 11, 'changes_requested', 'high', 2, 55, 10800],
    ['ST-26006', 'Archive Nile Town Hall masters', 'event-nile-townhall', 2, 'approved', 'low', -8, 100, 5400],
    ['ST-26007', 'Create Atlas roadshow social crops', 'event-atlas-roadshow', 8, 'pending', 'medium', 9, 0, 0],
    ['ST-26008', 'Design Palm gala press contact sheet', 'event-palm-gala', 9, 'assigned', 'medium', 12, 5, 900],
    ['ST-26009', 'Review metadata across August deliveries', 'event-nile-launch', 10, 'in_progress', 'medium', 5, 40, 6300],
    ['ST-26010', 'Export Aurora sponsor logo variants', 'event-aurora-opening', 11, 'ready_for_review', 'urgent', 0, 85, 12600]
  ];

  const tasks = studioTaskSpecs.map(([taskNumber, title, eventId, assignedTo, status, priority, dueOffset, progressPercentage, trackedSeconds], index) => {
    const event = events.find((item) => item.id === eventId);
    const client = clients.find((item) => item.id === event.clientId);
    return {
      id: `studio-task-${index + 1}`,
      taskNumber,
      title,
      description: `${title}. Follow the approved event brief and delivery naming standard.`,
      instructions: 'Use the client-approved references, keep originals untouched, and upload the review version to the event workspace.',
      eventId,
      eventName: event.name,
      eventLocation: event.location,
      clientId: client.id,
      clientName: client.name,
      assignedTo,
      assigneeUserId: assignedTo,
      assigneeUserIds: [assignedTo],
      assignedBy: 3,
      assigneeRole: 'studio',
      department: 'studio',
      priority,
      status,
      deadline: day(baseDate, dueOffset),
      dueDate: day(baseDate, dueOffset),
      progressPercentage,
      progress: progressPercentage,
      trackedSeconds,
      requiredOutputType: index % 3 === 0 ? 'video' : 'photos',
      requiredCategoryIds: index % 2 ? ['people', 'branding'] : ['stage-setups', 'signage'],
      taskCategoryMode: 'multiple_categories',
      referenceFiles: [],
      notes: index === 4 ? 'Revision: include a wider exterior establishing frame.' : '',
      startedAt: progressPercentage ? iso(baseDate, -4 + (index % 3), 9) : null,
      completedAt: ['completed', 'approved'].includes(status) ? iso(baseDate, dueOffset - 1, 16) : null,
      createdAt: iso(baseDate, -18 + index),
      updatedAt: iso(baseDate, -2 + (index % 3), 11)
    };
  });

  const accountTaskSpecs = [
    ['AMT-26001', 'Confirm Nile launch guest list', 'client-nile', 'event-nile-launch', [6], 'in_progress', 'high', 2, 55],
    ['AMT-26002', 'Approve Atlas photographer brief', 'client-atlas', 'event-atlas-summit', [12], 'waiting_for_review', 'urgent', -1, 80],
    ['AMT-26003', 'Send Palm campaign selection to client', 'client-palm', 'event-palm-menu', [13], 'waiting_for_client', 'high', 1, 70],
    ['AMT-26004', 'Collect Crescent speaker headshots', 'client-crescent', 'event-crescent-forum', [14], 'assigned', 'medium', 7, 10],
    ['AMT-26005', 'Finalize Aurora opening run sheet', 'client-aurora', 'event-aurora-opening', [6], 'in_progress', 'urgent', 0, 60],
    ['AMT-26006', 'Close Nile Town Hall delivery', 'client-nile', 'event-nile-townhall', [6, 12], 'completed', 'medium', -12, 100],
    ['AMT-26007', 'Schedule Atlas EV media review', 'client-atlas', 'event-atlas-roadshow', [12], 'open', 'medium', 14, 0],
    ['AMT-26008', 'Draft Palm gala proposal', 'client-palm', 'event-palm-gala', [13], 'draft', 'normal', 18, 15]
  ];

  accountTaskSpecs.forEach(([taskNumber, title, clientId, eventId, assigneeUserIds, status, priority, dueOffset, progress], index) => {
    tasks.push({
      id: `account-task-${index + 1}`,
      taskNumber,
      title,
      description: `${title}. Record client decisions and attach the latest approved brief.`,
      instructions: 'Keep the event workspace updated and notify the Account Manager Admin about blockers.',
      taskType: index % 2 ? 'client_follow_up' : 'event_coordination',
      clientId,
      eventId,
      assigneeUserId: assigneeUserIds[0],
      assigneeUserIds,
      assignedTo: assigneeUserIds[0],
      assignedBy: 7,
      assigneeRole: 'account_manager',
      department: 'account_management',
      status,
      priority,
      progress,
      progressPercentage: progress,
      dueDate: day(baseDate, dueOffset),
      deadline: day(baseDate, dueOffset),
      estimatedEffort: 4 + (index % 4) * 2,
      checklist: [
        { id: `${taskNumber}-1`, label: 'Review current brief', completed: progress >= 40 },
        { id: `${taskNumber}-2`, label: 'Confirm owners and deadline', completed: progress >= 70 },
        { id: `${taskNumber}-3`, label: 'Record final client response', completed: progress === 100 }
      ],
      unreadActivityCount: index % 3,
      completedAt: status === 'completed' ? iso(baseDate, dueOffset - 1, 15) : null,
      createdAt: iso(baseDate, -15 + index),
      updatedAt: iso(baseDate, -2 + (index % 2), 13)
    });
  });

  tasks.push(
    { id: 'manager-task-1', taskNumber: 'MGT-26001', title: 'Review August delivery capacity', description: 'Balance event load across Studio and Account Management.', department: 'management', assigneeRole: 'manager', assigneeUserId: 4, assigneeUserIds: [4, 15], status: 'in_progress', priority: 'high', progress: 50, dueDate: day(baseDate, 3), createdAt: iso(baseDate, -6), updatedAt: timestamp },
    { id: 'manager-task-2', taskNumber: 'MGT-26002', title: 'Approve Q3 supplier scorecard', description: 'Review photographer turnaround and quality results.', department: 'management', assigneeRole: 'manager', assigneeUserId: 15, assigneeUserIds: [15], status: 'open', priority: 'medium', progress: 10, dueDate: day(baseDate, 10), createdAt: iso(baseDate, -4), updatedAt: timestamp },
    { id: 'it-task-1', taskNumber: 'IT-26001', title: 'Verify OneDrive permission audit', description: 'Review service access and expired sharing links.', department: 'it', assigneeRole: 'super_admin', assigneeUserId: 1, assigneeUserIds: [1], status: 'in_progress', priority: 'urgent', progress: 75, dueDate: day(baseDate, 1), createdAt: iso(baseDate, -7), updatedAt: timestamp },
    { id: 'it-task-2', taskNumber: 'IT-26002', title: 'Test backup restore procedure', description: 'Validate database and media metadata recovery steps.', department: 'it', assigneeRole: 'super_admin', assigneeUserId: 16, assigneeUserIds: [16], status: 'assigned', priority: 'high', progress: 20, dueDate: day(baseDate, 6), createdAt: iso(baseDate, -3), updatedAt: timestamp }
  );

  const assignments = [
    ['assignment-1', 6, 'client-nile', null], ['assignment-2', 6, 'client-aurora', null],
    ['assignment-3', 12, 'client-atlas', null], ['assignment-4', 13, 'client-palm', null],
    ['assignment-5', 14, 'client-crescent', null], ['assignment-6', 6, 'client-nile', 'event-nile-launch'],
    ['assignment-7', 12, 'client-atlas', 'event-atlas-summit'], ['assignment-8', 13, 'client-palm', 'event-palm-menu']
  ].map(([id, accountManagerId, clientId, eventId], index) => ({ id, accountManagerId, clientId, eventId, assignedBy: 7, assignedAt: iso(baseDate, -30 + index), removedAt: null }));

  for (const user of users) {
    const owned = assignments.filter((item) => item.accountManagerId === user.id);
    user.assignedClientIds = [...new Set(owned.map((item) => item.clientId).filter(Boolean))];
    user.assignedEventIds = [...new Set(owned.map((item) => item.eventId).filter(Boolean))];
  }

  const folders = [
    { id: 'all', parentId: null, name: 'All Media', kind: 'root' },
    { id: 'photographers', parentId: 'all', name: 'Photographers', kind: 'section' },
    { id: 'lensline', parentId: 'photographers', name: 'Lensline Cairo', kind: 'photographer' },
    { id: 'lensline-2026', parentId: 'lensline', name: '2026', kind: 'year' },
    { id: 'nile-launch', parentId: 'lensline-2026', name: 'Nile Heights Launch', kind: 'event' },
    { id: 'nile-selected', parentId: 'nile-launch', name: 'Selected', kind: 'stage' },
    { id: 'framehouse', parentId: 'photographers', name: 'Framehouse Egypt', kind: 'photographer' },
    { id: 'framehouse-2026', parentId: 'framehouse', name: '2026', kind: 'year' },
    { id: 'palm-menu', parentId: 'framehouse-2026', name: 'Palm Summer Menu', kind: 'event' },
    { id: 'palm-final', parentId: 'palm-menu', name: 'Final', kind: 'stage' },
    { id: 'projects', parentId: 'all', name: 'Projects', kind: 'section' },
    { id: 'atlas-summit', parentId: 'projects', name: 'Atlas Dealer Summit', kind: 'project' }
  ];

  const assets = [
    ['asset-1', 'nile-selected', 'nile-stage-wide.jpg', 'Nile Launch Stage Wide', 'Stage Setup', 'Nile Heights Phase II Launch', 'Lensline Cairo', 'Ready', true, 'Landscape', '#315b74'],
    ['asset-2', 'nile-selected', 'nile-speaker-portrait.jpg', 'Keynote Speaker Portrait', 'People', 'Nile Heights Phase II Launch', 'Lensline Cairo', 'Review', false, 'Portrait', '#795d6f'],
    ['asset-3', 'palm-final', 'summer-menu-hero.jpg', 'Summer Menu Hero', 'Food', 'Palm Summer Menu Campaign', 'Framehouse Egypt', 'Ready', true, 'Landscape', '#9a6b3f'],
    ['asset-4', 'palm-final', 'chef-action.jpg', 'Chef Action Frame', 'People', 'Palm Summer Menu Campaign', 'Framehouse Egypt', 'Needs Tags', false, 'Landscape', '#636b57'],
    ['asset-5', 'atlas-summit', 'atlas-podium-reference.png', 'Atlas Podium Reference', 'Podium', 'Atlas Dealer Summit', 'Internal Team', 'Review', false, 'Landscape', '#365b67'],
    ['asset-6', 'atlas-summit', 'atlas-led-layout.png', 'Atlas LED Layout', 'Stage Setup', 'Atlas Dealer Summit', 'Internal Team', 'Ready', true, 'Landscape', '#4f5677']
  ].map(([id, folderId, name, title, category, project, photographer, status, featured, orientation, color], index) => ({
    id, folderId, name, title, category, project, photographer, shootDate: day(baseDate, -10 + index), status, featured,
    sizeLabel: `${4 + index}.2 MB`, orientation, description: `${title} prepared for the ${project} workspace.`, accent: `linear-gradient(135deg, ${color}, #d8c8b4)`
  }));

  const tags = assets.flatMap((asset, index) => [
    { id: `tag-${index + 1}-a`, assetId: asset.id, label: asset.category.toLowerCase() },
    { id: `tag-${index + 1}-b`, assetId: asset.id, label: index % 2 ? 'client review' : 'approved select' }
  ]);

  const studioVersions = [
    { id: 'studio-version-1', taskId: 'studio-task-1', versionNumber: 1, versionLabel: 'Rough cut', status: 'changes_requested', isLatest: false, submittedBy: 2, notes: 'First pacing pass.', createdAt: iso(baseDate, -4) },
    { id: 'studio-version-2', taskId: 'studio-task-1', versionNumber: 2, versionLabel: 'Client review cut', status: 'ready_for_review', isLatest: true, submittedBy: 2, notes: 'Updated pacing and sponsor end card.', createdAt: iso(baseDate, -1) },
    { id: 'studio-version-3', taskId: 'studio-task-3', versionNumber: 1, versionLabel: 'Retouch set v1', status: 'ready_for_review', isLatest: true, submittedBy: 9, notes: '18 hero images ready.', createdAt: iso(baseDate, -1, 14) },
    { id: 'studio-version-4', taskId: 'studio-task-6', versionNumber: 1, versionLabel: 'Archive master', status: 'approved', isLatest: true, submittedBy: 2, notes: 'Checksums and folder map included.', createdAt: iso(baseDate, -9) }
  ];

  const mediaFiles = studioVersions.flatMap((version, index) => [
    { id: `studio-file-${index + 1}`, taskId: version.taskId, versionId: version.id, fileName: index === 0 ? 'nile-launch-rough-v1.mp4' : `delivery-${index + 1}.zip`, mimeType: index === 0 ? 'video/mp4' : 'application/zip', fileSize: 12_500_000 + index * 3_400_000, categoryId: index % 2 ? 'people' : 'stage-setups', uploadedBy: version.submittedBy, createdAt: version.createdAt }
  ]);

  const activity = tasks.filter((task) => task.department === 'studio').flatMap((task, index) => [
    { id: `activity-${index + 1}-a`, taskId: task.id, userId: task.assigneeUserId, action: 'task_updated', description: `Progress updated to ${task.progressPercentage}%.`, createdAt: task.updatedAt },
    { id: `activity-${index + 1}-b`, taskId: task.id, userId: 3, action: 'task_reviewed', description: `${task.title} reviewed by Studio Admin.`, createdAt: iso(baseDate, -1 - (index % 4), 16) }
  ]);

  const tickets = [
    { id: 'ticket-1', ticketNumber: 'ST-2001', title: 'Atlas reference logos are incomplete', description: 'The latest sponsor pack is missing two vector logos.', category: 'Missing Files', priority: 'High', status: 'Waiting for Account Manager', createdByUserId: 8, assignedEmployeeId: 3, assignedTeam: 'Studio Admin', participants: [3, 8], relatedResourceType: 'Studio task', relatedResourceId: 'studio-task-2', sharedWithAccountManager: true, dueDate: day(baseDate, 1), createdAt: iso(baseDate, -3), updatedAt: iso(baseDate, -1), resolvedAt: null, closedAt: null },
    { id: 'ticket-2', ticketNumber: 'ST-2002', title: 'Aurora export color profile mismatch', description: 'Review exports show a visible shift on mobile devices.', category: 'Quality Issue', priority: 'Urgent', status: 'In Progress', createdByUserId: 11, assignedEmployeeId: 10, assignedTeam: 'Studio', participants: [3, 10, 11], relatedResourceType: 'Studio task', relatedResourceId: 'studio-task-10', sharedWithAccountManager: false, dueDate: day(baseDate, 0), createdAt: iso(baseDate, -2), updatedAt: iso(baseDate, 0, 9), resolvedAt: null, closedAt: null },
    { id: 'ticket-3', ticketNumber: 'ST-2003', title: 'Nile archive checksum confirmed', description: 'Archive validation is complete and ready to close.', category: 'Internal Request', priority: 'Normal', status: 'Resolved', createdByUserId: 2, assignedEmployeeId: 3, assignedTeam: 'Studio Admin', participants: [2, 3], relatedResourceType: 'Studio task', relatedResourceId: 'studio-task-6', sharedWithAccountManager: false, dueDate: day(baseDate, -7), createdAt: iso(baseDate, -10), updatedAt: iso(baseDate, -8), resolvedAt: iso(baseDate, -8), closedAt: null }
  ];

  const ticketMessages = [
    { id: 'ticket-message-1', ticketId: 'ticket-1', senderUserId: 8, body: 'The shared folder contains PNG files only. We need the two vector originals.', messageType: 'text', visibility: 'shared_with_account_manager', attachments: [], replyToMessageId: null, editedAt: null, readBy: [3, 8], createdAt: iso(baseDate, -3, 12) },
    { id: 'ticket-message-2', ticketId: 'ticket-1', senderUserId: 3, body: 'Account Management has been notified. Continue with the available brand files.', messageType: 'text', visibility: 'shared_with_account_manager', attachments: [], replyToMessageId: null, editedAt: null, readBy: [3], createdAt: iso(baseDate, -1, 10) },
    { id: 'ticket-message-3', ticketId: 'ticket-2', senderUserId: 10, body: 'I am testing an sRGB export against the approved master now.', messageType: 'text', visibility: 'studio_internal', attachments: [], replyToMessageId: null, editedAt: null, readBy: [3, 10], createdAt: iso(baseDate, 0, 9) }
  ];

  const uploadBatches = [
    { id: 'batch-1', eventId: 'event-palm-menu', clientId: 'client-palm', name: 'Palm menu raw intake', uploadedBy: 9, assignedTo: 9, totalFiles: 186, completedFiles: 186, failedFiles: 0, duplicateFiles: 4, status: 'completed', oneDriveSyncStatus: 'synced', thumbnailStatus: 'completed', aiProcessingStatus: 'completed', ocrStatus: 'completed', startedAt: iso(baseDate, -6, 16), completedAt: iso(baseDate, -6, 17), createdAt: iso(baseDate, -6, 16) },
    { id: 'batch-2', eventId: 'event-nile-launch', clientId: 'client-nile', name: 'Nile location scout', uploadedBy: 2, assignedTo: 2, totalFiles: 42, completedFiles: 38, failedFiles: 4, duplicateFiles: 0, status: 'completed_with_errors', oneDriveSyncStatus: 'warning', thumbnailStatus: 'completed', aiProcessingStatus: 'processing', ocrStatus: 'queued', startedAt: iso(baseDate, -2, 11), completedAt: iso(baseDate, -2, 12), createdAt: iso(baseDate, -2, 11) },
    { id: 'batch-3', eventId: 'event-aurora-opening', clientId: 'client-aurora', name: 'Aurora brand references', uploadedBy: 11, assignedTo: 11, totalFiles: 28, completedFiles: 28, failedFiles: 0, duplicateFiles: 1, status: 'processing', oneDriveSyncStatus: 'synced', thumbnailStatus: 'processing', aiProcessingStatus: 'queued', ocrStatus: 'queued', startedAt: iso(baseDate, 0, 8), completedAt: null, createdAt: iso(baseDate, 0, 8) }
  ];

  const mediaAssets = assets.map((asset, index) => ({
    id: `studio-${asset.id}`, eventId: index < 2 ? 'event-nile-launch' : index < 4 ? 'event-palm-menu' : 'event-atlas-summit',
    clientId: index < 2 ? 'client-nile' : index < 4 ? 'client-palm' : 'client-atlas', uploadBatchId: index < 2 ? 'batch-2' : index < 4 ? 'batch-1' : null,
    originalFileName: asset.name, mediaType: 'image', mimeType: 'image/jpeg', width: 6000, height: 4000, fileSize: 8_400_000 + index * 500_000,
    checksum: `${String(index + 1).padStart(64, 'a')}`.slice(-64), captureDate: iso(baseDate, -10 + index, 17), photographer: asset.photographer,
    orientation: asset.orientation.toLowerCase(), status: 'active', processingStatus: index === 3 ? 'waiting_for_review' : 'selected',
    approvalStatus: asset.status === 'Ready' ? 'approved' : 'pending', publishingStatus: index === 0 ? 'published' : 'not_published', selected: index !== 3,
    favorite: asset.featured, assignedTo: [2, 8, 9, 9, 10, 10][index], createdBy: [2, 8, 9, 9, 10, 10][index], oneDriveSyncStatus: 'synced',
    originalVersionId: `media-version-${index + 1}`, currentVersionId: `media-version-${index + 1}`, createdAt: iso(baseDate, -9 + index), updatedAt: timestamp
  }));

  const mediaVersions = mediaAssets.map((asset, index) => ({
    id: `media-version-${index + 1}`, mediaAssetId: asset.id, versionNumber: 1, versionType: 'original', parentVersionId: null,
    oneDriveDriveId: 'test-drive', oneDriveItemId: `test-item-${index + 1}`, oneDrivePath: `Clients/${asset.clientId}/${asset.eventId}/02_Selected/${asset.originalFileName}`,
    fileName: asset.originalFileName, fileSize: asset.fileSize, checksum: asset.checksum, width: asset.width, height: asset.height, duration: null,
    changeDescription: 'Test fixture original', createdBy: asset.createdBy, createdAt: asset.createdAt, isCurrent: true, isFinal: index % 2 === 0,
    approvalStatus: asset.approvalStatus, publishedStatus: asset.publishingStatus
  }));

  const mediaMetadata = mediaAssets.flatMap((asset, index) => [
    { id: `metadata-${index + 1}-caption`, mediaAssetId: asset.id, fieldKey: 'caption', fieldValue: assets[index].title, source: 'human', confidence: 1, confirmedBy: asset.assignedTo, confirmedAt: timestamp, createdAt: timestamp, updatedAt: timestamp },
    { id: `metadata-${index + 1}-tags`, mediaAssetId: asset.id, fieldKey: 'aiTags', fieldValue: tags.filter((tag) => tag.assetId === assets[index].id).map((tag) => tag.label).join(', '), source: 'ai_suggestion', confidence: 0.88, confirmedBy: index % 2 ? null : asset.assignedTo, confirmedAt: index % 2 ? null : timestamp, createdAt: timestamp, updatedAt: timestamp }
  ]);

  const packages = [
    { id: 'package-1', eventId: 'event-nile-launch', clientId: 'client-nile', name: 'Nile Launch Press Preview', accountManagerId: 6, studioOwnerId: 2, currentVersionId: 'package-version-1', status: 'published_to_account_manager', priority: 'high', deadline: day(baseDate, 2), description: 'Stage, executive, and sponsor-ready press selects.', internalNotes: 'Keep the development masterplan visible in hero frames.', secureToken: 'test-package-token-nile', allowDownload: true, allowPreview: true, publishedAt: iso(baseDate, -1), createdBy: 2, createdAt: iso(baseDate, -5), updatedAt: iso(baseDate, -1) },
    { id: 'package-2', eventId: 'event-palm-menu', clientId: 'client-palm', name: 'Palm Menu Hero Selection', accountManagerId: 13, studioOwnerId: 9, currentVersionId: 'package-version-2', status: 'ready_for_studio_review', priority: 'urgent', deadline: day(baseDate, 1), description: 'Final food and chef action selection.', internalNotes: 'Check garnish continuity across the carousel.', createdBy: 9, createdAt: iso(baseDate, -3), updatedAt: timestamp },
    { id: 'package-3', eventId: 'event-atlas-summit', clientId: 'client-atlas', name: 'Atlas Summit Reference Pack', accountManagerId: 12, studioOwnerId: 8, currentVersionId: 'package-version-3', status: 'changes_requested_by_account_manager', priority: 'medium', deadline: day(baseDate, 5), description: 'Stage and podium reference pack.', internalNotes: 'Waiting for final sponsor logo files.', createdBy: 8, createdAt: iso(baseDate, -4), updatedAt: iso(baseDate, -1) }
  ];

  const packageVersions = packages.map((item, index) => ({
    id: `package-version-${index + 1}`, packageId: item.id, versionNumber: 1, status: item.status, description: `${item.name} version 1`,
    studioMessage: index === 0 ? 'Press preview is ready for Account Management.' : 'Review order, captions, and sponsor visibility.',
    exportConfiguration: { preset: 'press_release', watermark: false }, immutable: index === 0, createdBy: item.studioOwnerId,
    createdAt: item.createdAt, submittedAt: item.updatedAt, approvedAt: index === 0 ? item.publishedAt : null, publishedAt: index === 0 ? item.publishedAt : null
  }));

  const packageItems = [
    { id: 'package-item-1', packageVersionId: 'package-version-1', mediaVersionId: 'media-version-1', position: 1, selectionType: 'hero', caption: 'Nile Heights launch stage reveal.', altText: 'Wide stage view with Nile Heights branding.', deliveryNote: '', approvalStatus: 'approved' },
    { id: 'package-item-2', packageVersionId: 'package-version-1', mediaVersionId: 'media-version-2', position: 2, selectionType: 'secondary', caption: 'Executive keynote portrait.', altText: 'Speaker at the branded podium.', deliveryNote: '', approvalStatus: 'approved' },
    { id: 'package-item-3', packageVersionId: 'package-version-2', mediaVersionId: 'media-version-3', position: 1, selectionType: 'hero', caption: 'Palm summer menu hero.', altText: 'Summer menu presentation on a coastal table.', deliveryNote: '', approvalStatus: 'pending' },
    { id: 'package-item-4', packageVersionId: 'package-version-3', mediaVersionId: 'media-version-5', position: 1, selectionType: 'reference', caption: 'Atlas podium reference.', altText: 'Podium and LED reference layout.', deliveryNote: 'Replace placeholder sponsor marks.', approvalStatus: 'changes_requested' }
  ];

  const reviews = [
    { id: 'review-1', packageVersionId: 'package-version-2', packageId: 'package-2', requestedBy: 9, assignedTo: 3, status: 'open', deadline: day(baseDate, 1), generalComment: 'Check food color consistency and final order.', createdAt: iso(baseDate, -1), completedAt: null },
    { id: 'review-2', packageVersionId: 'package-version-1', packageId: 'package-1', requestedBy: 2, assignedTo: 3, status: 'approved', deadline: day(baseDate, -1), generalComment: 'Approved for account review.', createdAt: iso(baseDate, -3), completedAt: iso(baseDate, -1) }
  ];

  const records = {
    users,
    departments: [
      { id: 'dept-studio', name: 'Studio', key: 'studio', lead: 'Salma Hassan', leadUserId: 3, employeeCount: 6, status: 'active' },
      { id: 'dept-account', name: 'Account Management', key: 'account_management', lead: 'Dalia Mostafa', leadUserId: 7, employeeCount: 5, status: 'active' },
      { id: 'dept-management', name: 'Management', key: 'management', lead: 'Omar Fathy', leadUserId: 4, employeeCount: 2, status: 'active' },
      { id: 'dept-it', name: 'IT', key: 'it', lead: 'Youssef Nassar', leadUserId: 1, employeeCount: 2, status: 'active' }
    ],
    clients,
    events,
    tasks,
    account_manager_assignments: assignments,
    account_manager_task_status_history: tasks.filter((task) => task.department === 'account_management').map((task, index) => ({ id: `am-history-${index + 1}`, taskId: task.id, previousStatus: 'assigned', newStatus: task.status, changedBy: task.assignedBy, reason: 'Fixture workflow progression', createdAt: task.updatedAt })),
    requests: [
      { id: 'request-1', title: 'Prepare Nile launch press preview', type: 'studio_request', department: 'account_management', requestedByUserId: 6, status: 'in_progress', detail: 'Account Management needs 20 press-ready images within 24 hours.', createdAt: iso(baseDate, -2) },
      { id: 'request-2', title: 'Correct Aurora sponsor exports', type: 'quality_request', department: 'studio', requestedByUserId: 3, status: 'urgent', detail: 'Re-export sponsor logo variants in sRGB.', createdAt: iso(baseDate, -1) }
    ],
    studies: [
      { id: 'study-1', title: 'Atlas Dealer Summit Coverage Plan', clientId: 'client-atlas', eventId: 'event-atlas-summit', status: 'review', ownerUserId: 12, createdAt: iso(baseDate, -9) },
      { id: 'study-2', title: 'Crescent SME Forum Content Map', clientId: 'client-crescent', eventId: 'event-crescent-forum', status: 'draft', ownerUserId: 14, createdAt: iso(baseDate, -5) }
    ],
    folders,
    assets,
    tags,
    sync_jobs: [
      { id: 'sync-1', source: 'OneDrive', status: 'completed', tone: 'green', title: 'Palm raw intake synchronized', detail: '186 files indexed and ready for Studio.', processedCount: 186, startedAt: iso(baseDate, -6, 16), completedAt: iso(baseDate, -6, 17) },
      { id: 'sync-2', source: 'Metadata Review', status: 'pending', tone: 'amber', title: '14 assets need metadata review', detail: 'Nile and Atlas records are waiting for confirmed tags.', processedCount: 14, startedAt: iso(baseDate, -1, 9), completedAt: null }
    ],
    studio_event_assignments: [
      { id: 'studio-assignment-1', eventId: 'event-nile-launch', userId: 2, role: 'video_editor', assignedBy: 3, assignedAt: iso(baseDate, -10) },
      { id: 'studio-assignment-2', eventId: 'event-atlas-summit', userId: 8, role: 'photo_editor', assignedBy: 3, assignedAt: iso(baseDate, -9) },
      { id: 'studio-assignment-3', eventId: 'event-palm-menu', userId: 9, role: 'retoucher', assignedBy: 3, assignedAt: iso(baseDate, -8) },
      { id: 'studio-assignment-4', eventId: 'event-crescent-forum', userId: 10, role: 'asset_manager', assignedBy: 3, assignedAt: iso(baseDate, -7) },
      { id: 'studio-assignment-5', eventId: 'event-aurora-opening', userId: 11, role: 'designer', assignedBy: 3, assignedAt: iso(baseDate, -6) }
    ],
    studio_task_categories: [
      { id: 'people', name: 'People', code: 'people', active: true },
      { id: 'branding', name: 'Branding', code: 'branding', active: true },
      { id: 'stage-setups', name: 'Stage Setups', code: 'stage-setups', active: true },
      { id: 'signage', name: 'Signage', code: 'signage', active: true }
    ],
    studio_task_versions: studioVersions,
    studio_media_files: mediaFiles,
    studio_activity_logs: activity,
    studio_tickets: tickets,
    studio_ticket_messages: ticketMessages,
    studio_upload_batches: uploadBatches,
    studio_media_assets: mediaAssets,
    studio_media_versions: mediaVersions,
    studio_media_metadata: mediaMetadata,
    studio_pr_packages: packages,
    studio_pr_package_versions: packageVersions,
    studio_pr_package_items: packageItems,
    studio_review_requests: reviews,
    studio_review_comments: [
      { id: 'review-comment-1', reviewId: 'review-1', authorId: 3, comment: 'Replace image 4 with a wider chef action frame.', decision: 'changes_requested', createdAt: timestamp }
    ],
    studio_internal_notes: [
      { id: 'note-1', entityType: 'pr_package', entityId: 'package-2', authorId: 9, content: 'Client prefers warm natural tones and minimal tabletop props.', visibility: 'studio_private', priority: 'normal', pinned: true, resolved: false, createdAt: iso(baseDate, -2), updatedAt: timestamp }
    ],
    work_submissions: [
      { id: 'submission-1', taskId: 'studio-task-3', submittedBy: 9, versionLabel: 'Retouch set v1', status: 'pending_review', notes: '18 final food images plus two alternates.', files: [], submittedAt: iso(baseDate, -1, 14), createdAt: iso(baseDate, -1, 14) },
      { id: 'submission-2', taskId: 'studio-task-6', submittedBy: 2, versionLabel: 'Archive master', status: 'approved', notes: 'Master archive and checksum manifest.', files: [], submittedAt: iso(baseDate, -9), reviewedAt: iso(baseDate, -8), createdAt: iso(baseDate, -9) }
    ],
    studio_requests: [
      { id: 'studio-request-1', requestNumber: 'REQ-26001', eventId: 'event-nile-launch', clientId: 'client-nile', title: 'Nile press preview', description: 'Deliver 20 press selects and one 20-second teaser.', priority: 'urgent', status: 'in_progress', createdBy: 6, accountManagerId: 6, assignedTo: 3, deadline: day(baseDate, 2), createdAt: iso(baseDate, -3), updatedAt: timestamp },
      { id: 'studio-request-2', requestNumber: 'REQ-26002', eventId: 'event-atlas-summit', clientId: 'client-atlas', title: 'Atlas sponsor reference check', description: 'Validate sponsor marks before production.', priority: 'high', status: 'waiting_for_info', createdBy: 12, accountManagerId: 12, assignedTo: 3, deadline: day(baseDate, 3), createdAt: iso(baseDate, -2), updatedAt: timestamp }
    ],
    studio_request_categories: [
      { id: 'request-category-1', requestId: 'studio-request-1', categoryId: 'people' },
      { id: 'request-category-2', requestId: 'studio-request-1', categoryId: 'stage-setups' },
      { id: 'request-category-3', requestId: 'studio-request-2', categoryId: 'branding' }
    ],
    shared_request_messages: [
      { id: 'shared-message-1', requestId: 'studio-request-1', senderUserId: 6, message: 'Please prioritize the stage reveal and leadership portraits.', createdAt: iso(baseDate, -2, 10) },
      { id: 'shared-message-2', requestId: 'studio-request-2', senderUserId: 3, message: 'We still need the two vector sponsor logos.', createdAt: iso(baseDate, -1, 15) }
    ],
    photo_update_requests: [
      { id: 'photo-update-1', requestNumber: 'PUR-26001', eventId: 'event-palm-menu', clientId: 'client-palm', packageId: 'package-2', requestedByUserId: 13, createdBy: 13, accountManagerId: 13, status: 'submitted', priority: 'high', reason: 'Replace the tight chef portrait with the wider action frame.', dueDate: day(baseDate, 2), createdAt: iso(baseDate, -1), updatedAt: timestamp }
    ],
    photo_update_items: [
      { id: 'photo-update-item-1', requestId: 'photo-update-1', mediaVersionId: 'media-version-4', action: 'replace', note: 'Use the approved wide chef frame.', status: 'pending', createdAt: iso(baseDate, -1) }
    ],
    photographer_tasks: [
      { id: 'photographer-task-1', taskNumber: 'PHT-26001', eventId: 'event-nile-launch', clientId: 'client-nile', assignedBy: 6, accountManagerId: 6, photographerName: 'Mahmoud Kamel', photographerEmail: 'mahmoud.kamel@lensline.example', photographerPhone: '+20 100 555 0101', photographerAgency: 'Lensline Cairo', instructions: 'Upload RAW and high-resolution JPEG files in Setup and General folders.', uploadDeadline: iso(baseDate, 1, 20), status: 'link_active', createdAt: iso(baseDate, -4), updatedAt: timestamp },
      { id: 'photographer-task-2', taskNumber: 'PHT-26002', eventId: 'event-palm-menu', clientId: 'client-palm', assignedBy: 13, accountManagerId: 13, photographerName: 'Yara Tohamy', photographerEmail: 'yara@framehouse.example', photographerPhone: '+20 100 555 0102', photographerAgency: 'Framehouse Egypt', instructions: 'Upload food hero, detail, and chef action folders.', uploadDeadline: iso(baseDate, -4, 22), status: 'ready', createdAt: iso(baseDate, -10), updatedAt: iso(baseDate, -4) }
    ],
    photographer_upload_requests: [
      { id: 'upload-request-1', photographer_task_id: 'photographer-task-1', eventId: 'event-nile-launch', status: 'active', expiresAt: iso(baseDate, 1, 20), createdBy: 6, createdAt: iso(baseDate, -4) },
      { id: 'upload-request-2', photographer_task_id: 'photographer-task-2', eventId: 'event-palm-menu', status: 'submitted', expiresAt: iso(baseDate, -4, 22), createdBy: 13, submittedAt: iso(baseDate, -5), createdAt: iso(baseDate, -10) }
    ],
    proposals: [
      { id: 'proposal-1', proposalNumber: 'PRP-26001', clientId: 'client-crescent', eventId: 'event-crescent-forum', title: 'Crescent SME Forum Coverage', ownerUserId: 14, createdBy: 14, status: 'draft', totalAmount: 185000, currency: 'EGP', validUntil: day(baseDate, 10), createdAt: iso(baseDate, -3), updatedAt: timestamp },
      { id: 'proposal-2', proposalNumber: 'PRP-26002', clientId: 'client-atlas', eventId: 'event-atlas-roadshow', title: 'Atlas EV Roadshow Content Package', ownerUserId: 12, createdBy: 12, status: 'sent', totalAmount: 245000, currency: 'EGP', validUntil: day(baseDate, 14), createdAt: iso(baseDate, -5), updatedAt: iso(baseDate, -1) }
    ],
    proposal_media_items: [
      { id: 'proposal-media-1', proposalId: 'proposal-1', assetId: 'asset-6', position: 1, note: 'Sample stage coverage.' },
      { id: 'proposal-media-2', proposalId: 'proposal-2', assetId: 'asset-5', position: 1, note: 'Approved podium direction.' }
    ],
    package_feedback: [
      { id: 'feedback-1', packageId: 'package-1', eventId: 'event-nile-launch', authorId: 6, accountManagerId: 6, type: 'comment', message: 'Strong selection. Please keep both leadership portraits.', status: 'open', createdAt: timestamp }
    ],
    account_manager_announcements: [
      { id: 'am-announcement-1', title: 'August delivery planning', message: 'Update all event risks before Monday workload review.', priority: 'important', audienceType: 'department', department: 'account_management', status: 'published', createdBy: 7, publishedAt: iso(baseDate, -1, 9), createdAt: iso(baseDate, -2) }
    ],
    account_manager_announcement_recipients: [6, 12, 13, 14].map((userId) => ({ id: `am-recipient-${userId}`, announcementId: 'am-announcement-1', userId, createdAt: iso(baseDate, -1, 9) })),
    studio_announcements: [
      { id: 'studio-announcement-1', title: 'Color-managed exports', message: 'Use sRGB for client previews and retain Adobe RGB masters.', priority: 'important', audienceType: 'department', department: 'studio', status: 'published', createdBy: 3, publishedAt: iso(baseDate, -1, 8), createdAt: iso(baseDate, -2) }
    ],
    studio_announcement_recipients: [2, 8, 9, 10, 11].map((userId) => ({ id: `studio-recipient-${userId}`, announcementId: 'studio-announcement-1', userId, createdAt: iso(baseDate, -1, 8) })),
    notifications: users.filter((user) => !['super_admin'].includes(user.role)).map((user, index) => ({ id: `notification-${index + 1}`, userId: user.id, type: 'TEST_DATA_READY', title: 'Your test workspace is ready', message: 'Realistic employees, tasks, clients, and event workflows are available for testing.', resourceType: 'dashboard', resourceId: null, priority: 'NORMAL', readAt: index % 3 === 0 ? timestamp : null, createdAt: iso(baseDate, -1, 8 + (index % 6)) })),
    user_preferences: users.map((user) => ({ id: `preference-${user.id}`, userId: user.id, theme: 'dark', language: 'en', compactMode: false, updatedAt: timestamp }))
  };

  return records;
}

