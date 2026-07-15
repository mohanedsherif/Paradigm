import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@shared/auth/AuthProvider.jsx';
import {
  deletePortalResource,
  getPortalResource,
  patchPortalResource,
  postPortalResource
} from '@shared/services/api.js';
import { EmptyState } from '@shared/components/shared/EmptyState.jsx';
import { LoadingState } from '@shared/components/shared/LoadingState.jsx';
import {
  allPermissionOptions,
  permissionModule as basePermissionModule,
  permissionModules as basePermissionModules,
  permissionModuleTranslationKey
} from '../permissionCatalog.js';

const permissionModules = {
  ...basePermissionModules,
  security: 'systemSettings',
  integrations: 'systemSettings',
  notifications: 'systemSettings',
  email_templates: 'systemSettings',
  system: 'systemSettings',
  photo_updates: 'approvals',
  '*': 'systemSettings'
};

const systemRoleKeys = new Set([
  'studio',
  'studio_admin',
  'manager',
  'marketing',
  'account_manager',
  'account_manager_admin',
  'super_admin'
]);

const moduleOptions = [
  'media',
  'users',
  'tasks',
  'departments',
  'clients',
  'events',
  'systemSettings'
];

function permissionModule(permission) {
  if (permission === '*') return 'systemSettings';
  return permissionModules[permission.split('.')[0]] || basePermissionModule(permission);
}

function roleLabel(role, t) {
  return role.isSystem
    ? t(`admin.enums.roles.${role.key}`, { defaultValue: role.label })
    : role.label;
}

function portalLabel(portal, t) {
  return t(`admin.enums.portals.${portal}`, { defaultValue: portal });
}

const roleErrorKeys = {
  'Role key is required.': 'admin.roles.errors.keyRequired',
  'Role key can only contain lowercase letters, numbers, and underscores.': 'admin.roles.errors.keyInvalid',
  'Role key already exists.': 'admin.roles.errors.keyExists',
  'Custom role not found.': 'admin.roles.errors.notFound',
  'System roles are protected and cannot be deleted.': 'admin.roles.errors.protected'
};

function roleErrorKey(error, fallbackKey) {
  return roleErrorKeys[error?.message] || fallbackKey;
}

function expandPermissions(role, roleMap, seen = new Set()) {
  if (!role || seen.has(role.key)) return [];
  if (role.permissions?.includes('*')) return ['*'];
  seen.add(role.key);
  const inherited = (role.inherits || []).flatMap((key) => expandPermissions(roleMap[key], roleMap, seen));
  return [...new Set([...inherited, ...(role.permissions || [])])];
}

function normalizeRoles(payload = {}) {
  const roleMap = Object.fromEntries(Object.entries(payload).map(([key, role]) => [key, { ...role, key }]));

  return Object.entries(roleMap).map(([key, role]) => ({
    id: key,
    key,
    label: role.label || key,
    portal: role.portal || 'admin',
    dashboardPath: role.dashboardPath || `/${role.portal || key}/dashboard`,
    permissions: expandPermissions(role, roleMap),
    directPermissions: role.permissions || [],
    inherits: role.inherits || [],
    isSystem: systemRoleKeys.has(key),
    status: role.status || 'active',
    updatedAt: role.updatedAt || '',
    updatedBy: role.updatedBy || 'admin@paradigm.it'
  }));
}

function RoleStatsCards({ roles, t, numberFormatter }) {
  const totalPermissions = new Set(roles.flatMap((role) => role.permissions)).size;
  const activePortals = new Set(roles.map((role) => role.portal)).size;
  const stats = [
    [t('admin.roles.stats.total'), roles.length],
    [t('admin.roles.stats.system'), roles.filter((role) => role.isSystem).length],
    [t('admin.roles.stats.custom'), roles.filter((role) => !role.isSystem).length],
    [t('admin.roles.stats.permissions'), totalPermissions],
    [t('admin.roles.stats.portals'), activePortals]
  ];

  return (
    <section className="role-stats-grid" aria-label={t('admin.roles.stats.summary')}>
      {stats.map(([label, value]) => (
        <article className="role-stat-card" key={label}>
          <span>{label}</span>
          <strong>{numberFormatter.format(value)}</strong>
        </article>
      ))}
    </section>
  );
}

function RoleFilters({ filters, setFilters, roles, t }) {
  const portals = [...new Set(roles.map((role) => role.portal))];

  return (
    <section className="role-toolbar">
      <label className="role-search">
        <span>{t('admin.roles.filters.search')}</span>
        <input
          type="search"
          value={filters.search}
          onChange={(event) => setFilters((current) => ({ ...current, search: event.target.value }))}
          placeholder={t('admin.roles.filters.searchPlaceholder')}
        />
      </label>
      <label>
        <span>{t('admin.roles.filters.portal')}</span>
        <select value={filters.portal} onChange={(event) => setFilters((current) => ({ ...current, portal: event.target.value }))}>
          <option value="all">{t('admin.roles.filters.allPortals')}</option>
          {portals.map((portal) => <option key={portal} value={portal}>{portalLabel(portal, t)}</option>)}
        </select>
      </label>
      <label>
        <span>{t('admin.roles.filters.type')}</span>
        <select value={filters.type} onChange={(event) => setFilters((current) => ({ ...current, type: event.target.value }))}>
          <option value="all">{t('admin.roles.filters.allRoles')}</option>
          <option value="system">{t('admin.roles.filters.systemRoles')}</option>
          <option value="custom">{t('admin.roles.filters.customRoles')}</option>
        </select>
      </label>
      <label>
        <span>{t('admin.roles.filters.status')}</span>
        <select value={filters.status} onChange={(event) => setFilters((current) => ({ ...current, status: event.target.value }))}>
          <option value="all">{t('admin.roles.filters.allStatuses')}</option>
          <option value="active">{t('admin.enums.statuses.active')}</option>
          <option value="disabled">{t('admin.enums.statuses.disabled')}</option>
        </select>
      </label>
      <label>
        <span>{t('admin.roles.filters.module')}</span>
        <select value={filters.module} onChange={(event) => setFilters((current) => ({ ...current, module: event.target.value }))}>
          <option value="all">{t('admin.roles.filters.allModules')}</option>
          {moduleOptions.map((module) => <option key={module} value={module}>{t(permissionModuleTranslationKey(module))}</option>)}
        </select>
      </label>
    </section>
  );
}

function PermissionBadges({ permissions, t }) {
  const grouped = permissions.reduce((groups, permission) => {
    const module = permissionModule(permission);
    groups[module] = groups[module] || [];
    groups[module].push(permission);
    return groups;
  }, {});

  return (
    <div className="permission-groups">
      {Object.entries(grouped).map(([module, modulePermissions]) => (
        <section className="permission-group" key={module}>
          <h4>{t(permissionModuleTranslationKey(module))}</h4>
          <div className="permission-badges">
            {modulePermissions.map((permission) => (
              <span className="permission-badge" key={permission}><bdi dir="ltr">{permission}</bdi></span>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function RoleActionMenu({ role, onView, onEdit, onDuplicate, onManage, onDelete, onCopy, t }) {
  return (
    <div className="role-actions">
      <button type="button" onClick={() => onView(role)}>{t('admin.roles.actions.view')}</button>
      <button type="button" onClick={() => onEdit(role)}>{t('admin.roles.actions.edit')}</button>
      <button type="button" onClick={() => onDuplicate(role)}>{t('admin.roles.actions.duplicate')}</button>
      <button type="button" onClick={() => onManage(role)}>{t('admin.roles.actions.permissions')}</button>
      <button type="button" onClick={() => onCopy(role.key)}>{t('admin.roles.actions.copyKey')}</button>
      <button type="button" disabled={role.isSystem} title={t(role.isSystem ? 'admin.roles.actions.protectedTitle' : 'admin.roles.actions.deleteTitle')} onClick={() => onDelete(role)}>
        {t(role.isSystem ? 'admin.roles.actions.locked' : 'admin.roles.actions.delete')}
      </button>
    </div>
  );
}

function RoleTable({ roles, loading, error, onRetry, actions, t, numberFormatter }) {
  if (loading) {
    return (
      <div className="role-table-shell">
        {Array.from({ length: 6 }).map((_, index) => <div className="role-skeleton-row" key={index} />)}
      </div>
    );
  }

  if (error) {
    return (
      <div className="role-empty-state role-empty-state--error">
        <strong>{t('admin.roles.table.loadError')}</strong>
        <p>{t(error)}</p>
        <button className="secondary-button" type="button" onClick={onRetry}>{t('admin.common.retry')}</button>
      </div>
    );
  }

  if (!roles.length) {
    return (
      <div className="role-empty-state">
        <strong>{t('admin.roles.table.emptyTitle')}</strong>
        <p>{t('admin.roles.table.emptyMessage')}</p>
        <button className="secondary-button" type="button" onClick={onRetry}>{t('admin.common.retry')}</button>
      </div>
    );
  }

  return (
    <div className="role-table-shell">
      <table className="role-table">
        <thead>
          <tr>
            <th>{t('admin.roles.table.roleName')}</th>
            <th>{t('admin.roles.table.roleKey')}</th>
            <th>{t('admin.roles.table.portal')}</th>
            <th>{t('admin.roles.table.dashboardPath')}</th>
            <th>{t('admin.roles.table.permissionCount')}</th>
            <th>{t('admin.roles.table.systemRole')}</th>
            <th>{t('admin.roles.table.status')}</th>
            <th>{t('admin.roles.table.actions')}</th>
          </tr>
        </thead>
        <tbody>
          {roles.map((role) => (
            <tr key={role.key}>
              <td><strong><bdi dir="auto">{roleLabel(role, t)}</bdi></strong></td>
              <td><code dir="ltr">{role.key}</code></td>
              <td>{portalLabel(role.portal, t)}</td>
              <td><code dir="ltr">{role.dashboardPath}</code></td>
              <td>{role.permissions.includes('*')
                ? t('admin.roles.table.fullAccess')
                : t('admin.roles.table.permissionCount', { count: role.permissions.length, formattedCount: numberFormatter.format(role.permissions.length) })}</td>
              <td>{role.isSystem ? <span className="role-lock">{t('admin.roles.table.coreRole')}</span> : t('admin.roles.table.no')}</td>
              <td><span className={`role-status role-status--${role.status}`}>{t(`admin.enums.statuses.${role.status}`, { defaultValue: role.status })}</span></td>
              <td><RoleActionMenu role={role} {...actions} t={t} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function RoleDetailsDrawer({ role, mode, onClose, t, formatDate }) {
  if (!role) return null;

  return (
    <div className="role-drawer-backdrop" onClick={onClose}>
      <aside className="role-drawer" aria-label={t('admin.roles.drawer.details')} onClick={(event) => event.stopPropagation()}>
        <header>
          <div>
            <p className="eyebrow">{t(mode === 'permissions' ? 'admin.roles.drawer.managePermissions' : 'admin.roles.drawer.details')}</p>
            <h2><bdi dir="auto">{roleLabel(role, t)}</bdi></h2>
          </div>
          <button className="icon-button" type="button" aria-label={t('admin.roles.drawer.close')} onClick={onClose}>×</button>
        </header>
        <dl className="role-detail-list">
          <div><dt>{t('admin.roles.drawer.roleKey')}</dt><dd><code dir="ltr">{role.key}</code></dd></div>
          <div><dt>{t('admin.roles.drawer.portal')}</dt><dd>{portalLabel(role.portal, t)}</dd></div>
          <div><dt>{t('admin.roles.drawer.dashboardPath')}</dt><dd><code dir="ltr">{role.dashboardPath}</code></dd></div>
          <div><dt>{t('admin.roles.drawer.lastUpdated')}</dt><dd>{formatDate(role.updatedAt)}</dd></div>
          <div><dt>{t('admin.roles.drawer.updatedBy')}</dt><dd><bdi dir="ltr">{role.updatedBy}</bdi></dd></div>
        </dl>
        <PermissionBadges permissions={role.permissions} t={t} />
        <div className="security-note">
          <strong>{t('admin.roles.drawer.securityTitle')}</strong>
          <p>{t('admin.roles.drawer.securityMessage')}</p>
        </div>
      </aside>
    </div>
  );
}

function RoleFormModal({ role, onClose, onSave, t }) {
  const isEditing = Boolean(role);
  const [form, setForm] = useState(role || {
    label: '',
    key: '',
    portal: 'admin',
    dashboardPath: '/admin/dashboard',
    permissions: [],
    status: 'active',
    isSystem: false
  });

  function togglePermission(permission) {
    setForm((current) => ({
      ...current,
      permissions: current.permissions.includes(permission)
        ? current.permissions.filter((item) => item !== permission)
        : [...current.permissions, permission]
    }));
  }

  return (
    <div className="role-modal-backdrop" onClick={onClose}>
      <form
        className="role-modal"
        onClick={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault();
          onSave({
            ...form,
            id: form.key,
            updatedAt: new Date().toISOString().slice(0, 10),
            updatedBy: 'admin@paradigm.it'
          });
        }}
      >
        <header>
          <div>
            <p className="eyebrow">{t(isEditing ? 'admin.roles.form.edit' : 'admin.roles.form.create')}</p>
            <h2><bdi dir="auto">{isEditing ? roleLabel(form, t) : t('admin.roles.form.newRole')}</bdi></h2>
          </div>
          <button className="icon-button" type="button" aria-label={t('admin.roles.form.close')} onClick={onClose}>×</button>
        </header>
        <div className="role-form-grid">
          <label><span>{t('admin.roles.form.roleName')}</span><input value={form.label} onChange={(event) => setForm((current) => ({ ...current, label: event.target.value }))} required dir="auto" /></label>
          <label><span>{t('admin.roles.form.roleKey')}</span><input value={form.key} onChange={(event) => setForm((current) => ({ ...current, key: event.target.value }))} required disabled={isEditing && form.isSystem} dir="ltr" /></label>
          <label><span>{t('admin.roles.form.portal')}</span><input value={form.portal} onChange={(event) => setForm((current) => ({ ...current, portal: event.target.value }))} required dir="ltr" /></label>
          <label><span>{t('admin.roles.form.dashboardPath')}</span><input value={form.dashboardPath} onChange={(event) => setForm((current) => ({ ...current, dashboardPath: event.target.value }))} required dir="ltr" /></label>
          <label><span>{t('admin.roles.form.status')}</span><select value={form.status} onChange={(event) => setForm((current) => ({ ...current, status: event.target.value }))}><option value="active">{t('admin.enums.statuses.active')}</option><option value="disabled">{t('admin.enums.statuses.disabled')}</option></select></label>
          <label className="role-toggle"><input type="checkbox" checked={form.isSystem} disabled onChange={() => {}} /><span>{t('admin.roles.form.systemRole')}</span></label>
        </div>
        <section className="role-permission-checklist">
          <h3>{t('admin.roles.form.checklist')}</h3>
          {allPermissionOptions.map((permission) => (
            <label key={permission}>
              <input type="checkbox" checked={form.permissions.includes(permission)} onChange={() => togglePermission(permission)} />
              <span><bdi dir="ltr">{permission}</bdi></span>
            </label>
          ))}
        </section>
        <footer>
          <button className="secondary-button" type="button" onClick={onClose}>{t('admin.common.cancel')}</button>
          <button className="primary-button" type="submit">{t(isEditing ? 'admin.roles.form.save' : 'admin.roles.form.create')}</button>
        </footer>
      </form>
    </div>
  );
}

export function RoleManagementPage() {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const [roles, setRoles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [drawerRole, setDrawerRole] = useState(null);
  const [drawerMode, setDrawerMode] = useState('details');
  const [formRole, setFormRole] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [actionError, setActionError] = useState('');
  const [filters, setFilters] = useState({
    search: '',
    portal: 'all',
    type: 'all',
    status: 'all',
    module: 'all'
  });
  const numberFormatter = useMemo(() => new Intl.NumberFormat(i18n.resolvedLanguage || i18n.language), [i18n.language, i18n.resolvedLanguage]);
  const dateFormatter = useMemo(() => new Intl.DateTimeFormat(i18n.resolvedLanguage || i18n.language, {
    dateStyle: 'medium'
  }), [i18n.language, i18n.resolvedLanguage]);

  function formatDate(value) {
    if (!value) return t('admin.common.notAvailable');
    const date = new Date(value.length === 10 ? `${value}T00:00:00` : value);
    return Number.isNaN(date.getTime()) ? value : dateFormatter.format(date);
  }

  async function loadRoles() {
    setLoading(true);
    setError('');
    try {
      const response = await getPortalResource('admin/roles');
      setRoles(normalizeRoles(response.data));
    } catch (_requestError) {
      setError('admin.roles.errors.load');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadRoles();
  }, []);

  const filteredRoles = useMemo(() => {
    const search = filters.search.trim().toLowerCase();
    return roles.filter((role) => {
      const matchesSearch = !search || [role.label, role.key, role.portal].join(' ').toLowerCase().includes(search);
      const matchesPortal = filters.portal === 'all' || role.portal === filters.portal;
      const matchesType = filters.type === 'all'
        || (filters.type === 'system' && role.isSystem)
        || (filters.type === 'custom' && !role.isSystem);
      const matchesStatus = filters.status === 'all' || role.status === filters.status;
      const matchesModule = filters.module === 'all' || role.permissions.some((permission) => permissionModule(permission) === filters.module);
      return matchesSearch && matchesPortal && matchesType && matchesStatus && matchesModule;
    });
  }, [filters, roles]);

  function openDrawer(role, mode = 'details') {
    setDrawerRole(role);
    setDrawerMode(mode);
  }

  async function saveRole(role) {
    setActionError('');
    try {
      if (roles.some((item) => item.key === role.key)) {
        await patchPortalResource(`admin/roles/${encodeURIComponent(role.key)}`, role);
      } else {
        await postPortalResource('admin/roles', role);
      }
      await loadRoles();
      setShowForm(false);
      setFormRole(null);
    } catch (requestError) {
      setActionError(roleErrorKey(requestError, 'admin.roles.errors.save'));
    }
  }

  const actions = {
    onView: (role) => openDrawer(role),
    onEdit: (role) => {
      setFormRole(role);
      setShowForm(true);
    },
    onDuplicate: (role) => {
      setFormRole({ ...role, key: `${role.key}_copy`, label: t('admin.roles.copySuffix', { name: roleLabel(role, t) }), isSystem: false });
      setShowForm(true);
    },
    onManage: (role) => openDrawer(role, 'permissions'),
    onDelete: async (role) => {
      if (role.isSystem) return;
      setActionError('');
      try {
        await deletePortalResource(`admin/roles/${encodeURIComponent(role.key)}`);
        await loadRoles();
      } catch (requestError) {
        setActionError(roleErrorKey(requestError, 'admin.roles.errors.delete'));
      }
    },
    onCopy: (key) => navigator.clipboard?.writeText(key)
  };

  return (
    <section className="role-management-page">
      <div className="role-hero">
        <div>
          <p className="eyebrow">{t('admin.roles.eyebrow')}</p>
          <h2>{t('admin.roles.title')}</h2>
          <p>{t('admin.roles.description')}</p>
        </div>
        <button className="primary-button" type="button" onClick={() => { setFormRole(null); setShowForm(true); }}>
          <span aria-hidden="true">＋</span> {t('admin.roles.create')}
        </button>
      </div>

      <RoleStatsCards roles={roles} t={t} numberFormatter={numberFormatter} />

      <div className="security-strip">
        <span>{t('admin.roles.security.lastUpdated', { date: formatDate(roles.map((role) => role.updatedAt).filter(Boolean).sort().at(-1)) })}</span>
        <span>{t('admin.common.updatedByLabel')}: <bdi dir="ltr">{user?.email || 'admin@paradigm.it'}</bdi></span>
        <span>{t('admin.roles.security.coreProtected')}</span>
        <span>{t('admin.roles.security.immediate')}</span>
      </div>

      <RoleFilters filters={filters} setFilters={setFilters} roles={roles} t={t} />

      {actionError ? (
        <div className="role-action-error">
          <strong>{t('admin.common.actionFailed')}</strong>
          <span>{t(actionError)}</span>
          <button type="button" onClick={() => setActionError('')}>{t('admin.common.dismiss')}</button>
        </div>
      ) : null}

      <RoleTable roles={filteredRoles} loading={loading} error={error} onRetry={loadRoles} actions={actions} t={t} numberFormatter={numberFormatter} />

      <RoleDetailsDrawer role={drawerRole} mode={drawerMode} onClose={() => setDrawerRole(null)} t={t} formatDate={formatDate} />
      {showForm ? <RoleFormModal role={formRole} onClose={() => { setShowForm(false); setFormRole(null); }} onSave={saveRole} t={t} /> : null}
    </section>
  );
}
