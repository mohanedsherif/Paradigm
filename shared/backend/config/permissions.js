import { listRows } from '../services/localDatabase.service.js';

const departmentEmailDomains = {
  studio: 'paradigm.studio',
  marketing: 'paradigm.marketing',
  management: 'paradigm.management',
  account_management: 'paradigm.accounts',
  it: 'paradigm.it'
};

function normalizeUserEmail(email, department) {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  if (!normalizedEmail.endsWith('@paradigm.local')) return normalizedEmail;

  const localPart = normalizedEmail.split('@')[0];
  const domain = departmentEmailDomains[department] || 'paradigm.local';
  return localPart ? `${localPart}@${domain}` : normalizedEmail;
}

export const roles = {
  studio: {
    label: 'Studio',
    portal: 'studio',
    dashboardPath: '/studio/dashboard',
    permissions: [
      'media.upload',
      'media.view_studio',
      'media.edit',
      'media.prepare_pr',
      'media.publish_to_account_manager',
      'tasks.view_assigned',
      'tasks.update_status',
      'notes.create_internal',
      'studio.dashboard.view',
      'studio.events.view_assigned',
      'studio.tasks.comment',
      'studio.media.version_create',
      'studio.metadata.bulk_edit',
      'studio.packages.create',
      'studio.packages.submit_review',
      'studio.reviews.view',
      'studio.uploads.view',
      'studio.notifications.manage',
      'studio.archive.view',
      'studio.trash.view',
      'studio_employee.task.view',
      'studio_employee.media.upload',
      'studio_employee.storage.destination_view'
    ]
  },
  studio_admin: {
    label: 'Studio Admin',
    portal: 'studio-admin',
    dashboardPath: '/studio-admin/dashboard',
    inherits: ['studio'],
    permissions: [
      'tasks.assign_studio',
      'tasks.reassign_studio',
      'tasks.view_studio_team',
      'media.review_ready',
      'logs.view_studio',
      'studio.dashboard.view_all',
      'studio.events.view_all',
      'studio.tasks.bulk_update',
      'studio.packages.review',
      'studio.packages.publish',
      'studio.archive.restore',
      'studio.trash.restore',
      'studio.templates.manage',
      'studio.audit.view',
      'studio.progress.view',
      'studio.tasks.view_all',
      'studio.tasks.assign',
      'studio.tasks.reassign',
      'studio.team.view',
      'studio.team.manage',
      'studio.media.view_all',
      'studio.media.review',
      'studio.package.review',
      'studio.package.approve',
      'studio.package.publish',
      'studio.tickets.view_all',
      'studio.tickets.manage',
      'studio.announcements.create',
      'studio.uploads.manage',
      'studio.storage.status',
      'studio.activity.view',
      'studio_admin.event.view',
      'studio_admin.event.assign_employee',
      'studio_admin.storage.view',
      'studio_admin.storage.retry',
      'studio_admin.storage.reconcile'
    ]
  },
  manager: {
    label: 'Manager',
    portal: 'manager',
    dashboardPath: '/manager/dashboard',
    permissions: [
      'departments.view_all',
      'tasks.create',
      'tasks.assign_any_department',
      'tasks.view_all',
      'media.view_all_departments',
      'comments.create',
      'reports.view',
      'logs.view_high_level'
    ]
  },
  marketing: {
    label: 'Marketing',
    portal: 'marketing',
    dashboardPath: '/marketing/dashboard',
    permissions: [
      'media.upload_marketing',
      'media.view_marketing',
      'media.edit_marketing',
      'media.prepare_pr',
      'tasks.view_assigned',
      'requests.create_studio',
      'comments.create',
      'media.publish_marketing'
    ]
  },
  account_manager: {
    label: 'Account Manager',
    portal: 'account-manager',
    dashboardPath: '/account-manager/dashboard',
    permissions: [
      'clients.view_assigned',
      'events.view_assigned',
      'media.view_assigned',
      'studies.view',
      'studies.comment',
      'requests.create_studio',
      'media.upload_photographer',
      'tasks.assign_photographer',
      'tasks.view_assigned',
      'photo_updates.request',
      'account_manager.event.create',
      'account_manager.event.assign_studio',
      'account_manager.event.view_storage'
    ]
  },
  account_manager_admin: {
    label: 'Account Manager Admin',
    portal: 'account-manager-admin',
    dashboardPath: '/account-manager-admin/dashboard',
    inherits: ['account_manager'],
    permissions: [
      'tasks.assign_account_manager',
      'tasks.assign_photographer',
      'tasks.view_account_team',
      'photo_updates.approve',
      'photo_updates.reject',
      'approvals.view_history',
      'logs.view_account_management',
      'account_manager_credentials.disable_if_allowed'
    ]
  },
  super_admin: {
    label: 'Super Admin / IT',
    portal: 'admin',
    dashboardPath: '/admin/dashboard',
    permissions: ['*']
  }
};

const CUSTOM_ROLES_KEY = 'custom_roles';
const SYSTEM_ROLE_OVERRIDES_KEY = 'system_role_overrides';

function readStoredRoles(settingKey) {
  try {
    const setting = listRows('app_settings', {
      filters: [{ column: 'key', value: settingKey }],
      single: true
    }).data;

    if (!setting?.value) return {};
    const parsed = JSON.parse(setting.value);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (_error) {
    return {};
  }
}

export function getManagedRoles() {
  const customRoles = readStoredRoles(CUSTOM_ROLES_KEY);
  const systemRoleOverrides = readStoredRoles(SYSTEM_ROLE_OVERRIDES_KEY);

  const systemRoles = Object.fromEntries(
    Object.entries(roles).map(([key, role]) => [
      key,
      {
        ...role,
        ...(systemRoleOverrides[key] || {}),
        id: key,
        key,
        isSystem: true
      }
    ])
  );

  return {
    ...systemRoles,
    ...customRoles
  };
}

export function getRoleConfig(role) {
  return getManagedRoles()[role] || null;
}

export function getRolePermissions(role, seen = new Set()) {
  const config = getRoleConfig(role);
  if (!config || seen.has(role)) return [];
  if (config.permissions.includes('*')) return ['*'];

  seen.add(role);
  const inherited = (config.inherits || []).flatMap((parentRole) => getRolePermissions(parentRole, seen));
  return [...new Set([...inherited, ...config.permissions])];
}

export function hasPermission(role, permission) {
  const permissions = getRolePermissions(role);
  return permissions.includes('*') || permissions.includes(permission);
}

export function toSafeUser(user) {
  if (!user) return null;
  const { password, passwordHash, ...safeUser } = user;
  const roleConfig = getRoleConfig(safeUser.role);
  return {
    ...safeUser,
    email: normalizeUserEmail(safeUser.email, safeUser.department),
    roleLabel: roleConfig?.label || safeUser.role,
    portal: roleConfig?.portal || null,
    dashboardPath: roleConfig?.dashboardPath || '/unauthorized',
    permissions: getRolePermissions(safeUser.role)
  };
}
