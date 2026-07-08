import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '@shared/auth/AuthProvider.jsx';
import {
  deletePortalResource,
  getPortalResource,
  patchPortalResource,
  postPortalResource
} from '@shared/services/api.js';
import { EmptyState } from '@shared/components/shared/EmptyState.jsx';
import { LoadingState } from '@shared/components/shared/LoadingState.jsx';
import { allPermissionOptions, permissionModule as basePermissionModule, permissionModules as basePermissionModules } from '../permissionCatalog.js';

const permissionModules = {
  ...basePermissionModules,
  security: 'System Settings',
  integrations: 'System Settings',
  notifications: 'System Settings',
  email_templates: 'System Settings',
  system: 'System Settings',
  photo_updates: 'Approvals',
  '*': 'System Settings'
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
  'All modules',
  'Media',
  'Users',
  'Tasks',
  'Departments',
  'Clients',
  'Events',
  'System Settings'
];

function permissionModule(permission) {
  if (permission === '*') return 'System Settings';
  return permissionModules[permission.split('.')[0]] || basePermissionModule(permission);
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
    updatedAt: role.updatedAt || '2026-07-07',
    updatedBy: role.updatedBy || 'admin@paradigm.it'
  }));
}

function RoleStatsCards({ roles }) {
  const totalPermissions = new Set(roles.flatMap((role) => role.permissions)).size;
  const activePortals = new Set(roles.map((role) => role.portal)).size;
  const stats = [
    ['Total Roles', roles.length],
    ['System Roles', roles.filter((role) => role.isSystem).length],
    ['Custom Roles', roles.filter((role) => !role.isSystem).length],
    ['Total Permissions', totalPermissions],
    ['Active Portals', activePortals]
  ];

  return (
    <section className="role-stats-grid" aria-label="Role management summary">
      {stats.map(([label, value]) => (
        <article className="role-stat-card" key={label}>
          <span>{label}</span>
          <strong>{value}</strong>
        </article>
      ))}
    </section>
  );
}

function RoleFilters({ filters, setFilters, roles }) {
  const portals = ['All portals', ...new Set(roles.map((role) => role.portal))];

  return (
    <section className="role-toolbar">
      <label className="role-search">
        <span>Search roles</span>
        <input
          type="search"
          value={filters.search}
          onChange={(event) => setFilters((current) => ({ ...current, search: event.target.value }))}
          placeholder="Search by role name, key, or portal"
        />
      </label>
      <label>
        <span>Portal</span>
        <select value={filters.portal} onChange={(event) => setFilters((current) => ({ ...current, portal: event.target.value }))}>
          {portals.map((portal) => <option key={portal}>{portal}</option>)}
        </select>
      </label>
      <label>
        <span>Type</span>
        <select value={filters.type} onChange={(event) => setFilters((current) => ({ ...current, type: event.target.value }))}>
          <option>All roles</option>
          <option>System roles</option>
          <option>Custom roles</option>
        </select>
      </label>
      <label>
        <span>Status</span>
        <select value={filters.status} onChange={(event) => setFilters((current) => ({ ...current, status: event.target.value }))}>
          <option>All statuses</option>
          <option>active</option>
          <option>disabled</option>
        </select>
      </label>
      <label>
        <span>Permission module</span>
        <select value={filters.module} onChange={(event) => setFilters((current) => ({ ...current, module: event.target.value }))}>
          {moduleOptions.map((module) => <option key={module}>{module}</option>)}
        </select>
      </label>
    </section>
  );
}

function PermissionBadges({ permissions }) {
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
          <h4>{module}</h4>
          <div className="permission-badges">
            {modulePermissions.map((permission) => (
              <span className="permission-badge" key={permission}>{permission}</span>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function RoleActionMenu({ role, onView, onEdit, onDuplicate, onManage, onDelete, onCopy }) {
  return (
    <div className="role-actions">
      <button type="button" onClick={() => onView(role)}>View</button>
      <button type="button" onClick={() => onEdit(role)}>Edit</button>
      <button type="button" onClick={() => onDuplicate(role)}>Duplicate</button>
      <button type="button" onClick={() => onManage(role)}>Permissions</button>
      <button type="button" onClick={() => onCopy(role.key)}>Copy key</button>
      <button type="button" disabled={role.isSystem} title={role.isSystem ? 'System roles are protected' : 'Delete role'} onClick={() => onDelete(role)}>
        {role.isSystem ? 'Locked' : 'Delete'}
      </button>
    </div>
  );
}

function RoleTable({ roles, loading, error, onRetry, actions }) {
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
        <strong>Unable to load roles</strong>
        <p>{error}</p>
        <button className="secondary-button" type="button" onClick={onRetry}>Retry</button>
      </div>
    );
  }

  if (!roles.length) {
    return (
      <div className="role-empty-state">
        <strong>No roles found</strong>
        <p>Try clearing filters or create a custom role for a new portal workflow.</p>
        <button className="secondary-button" type="button" onClick={onRetry}>Retry</button>
      </div>
    );
  }

  return (
    <div className="role-table-shell">
      <table className="role-table">
        <thead>
          <tr>
            <th>Role Name</th>
            <th>Role Key</th>
            <th>Portal</th>
            <th>Dashboard Path</th>
            <th>Permissions Count</th>
            <th>System Role</th>
            <th>Status</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {roles.map((role) => (
            <tr key={role.key}>
              <td><strong>{role.label}</strong></td>
              <td><code>{role.key}</code></td>
              <td>{role.portal}</td>
              <td><code>{role.dashboardPath}</code></td>
              <td>{role.permissions.includes('*') ? 'Full access' : `${role.permissions.length} permissions`}</td>
              <td>{role.isSystem ? <span className="role-lock">Core role</span> : 'No'}</td>
              <td><span className={`role-status role-status--${role.status}`}>{role.status}</span></td>
              <td><RoleActionMenu role={role} {...actions} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function RoleDetailsDrawer({ role, mode, onClose }) {
  if (!role) return null;

  return (
    <div className="role-drawer-backdrop" onClick={onClose}>
      <aside className="role-drawer" aria-label="Role details" onClick={(event) => event.stopPropagation()}>
        <header>
          <div>
            <p className="eyebrow">{mode === 'permissions' ? 'Manage Permissions' : 'Role Details'}</p>
            <h2>{role.label}</h2>
          </div>
          <button className="icon-button" type="button" aria-label="Close role details" onClick={onClose}>x</button>
        </header>
        <dl className="role-detail-list">
          <div><dt>Role key</dt><dd><code>{role.key}</code></dd></div>
          <div><dt>Portal</dt><dd>{role.portal}</dd></div>
          <div><dt>Dashboard path</dt><dd><code>{role.dashboardPath}</code></dd></div>
          <div><dt>Last updated</dt><dd>{role.updatedAt}</dd></div>
          <div><dt>Updated by</dt><dd>{role.updatedBy}</dd></div>
        </dl>
        <PermissionBadges permissions={role.permissions} />
        <div className="security-note">
          <strong>Security note</strong>
          <p>Permission changes may affect user access immediately. Core roles can be edited by Super Admin, but not deleted.</p>
        </div>
      </aside>
    </div>
  );
}

function RoleFormModal({ role, onClose, onSave }) {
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
            <p className="eyebrow">{isEditing ? 'Edit Role' : 'Create Role'}</p>
            <h2>{isEditing ? form.label : 'New role'}</h2>
          </div>
          <button className="icon-button" type="button" aria-label="Close role form" onClick={onClose}>x</button>
        </header>
        <div className="role-form-grid">
          <label><span>Role Name</span><input value={form.label} onChange={(event) => setForm((current) => ({ ...current, label: event.target.value }))} required /></label>
          <label><span>Role Key</span><input value={form.key} onChange={(event) => setForm((current) => ({ ...current, key: event.target.value }))} required disabled={isEditing && form.isSystem} /></label>
          <label><span>Portal</span><input value={form.portal} onChange={(event) => setForm((current) => ({ ...current, portal: event.target.value }))} required /></label>
          <label><span>Dashboard Path</span><input value={form.dashboardPath} onChange={(event) => setForm((current) => ({ ...current, dashboardPath: event.target.value }))} required /></label>
          <label><span>Status</span><select value={form.status} onChange={(event) => setForm((current) => ({ ...current, status: event.target.value }))}><option>active</option><option>disabled</option></select></label>
          <label className="role-toggle"><input type="checkbox" checked={form.isSystem} disabled onChange={() => {}} /><span>System role</span></label>
        </div>
        <section className="role-permission-checklist">
          <h3>Permissions checklist</h3>
          {allPermissionOptions.map((permission) => (
            <label key={permission}>
              <input type="checkbox" checked={form.permissions.includes(permission)} onChange={() => togglePermission(permission)} />
              <span>{permission}</span>
            </label>
          ))}
        </section>
        <footer>
          <button className="secondary-button" type="button" onClick={onClose}>Cancel</button>
          <button className="primary-button" type="submit">{isEditing ? 'Save role' : 'Create role'}</button>
        </footer>
      </form>
    </div>
  );
}

export function RoleManagementPage() {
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
    portal: 'All portals',
    type: 'All roles',
    status: 'All statuses',
    module: 'All modules'
  });

  async function loadRoles() {
    setLoading(true);
    setError('');
    try {
      const response = await getPortalResource('admin/roles');
      setRoles(normalizeRoles(response.data));
    } catch (requestError) {
      setError(requestError.message);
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
      const matchesPortal = filters.portal === 'All portals' || role.portal === filters.portal;
      const matchesType = filters.type === 'All roles'
        || (filters.type === 'System roles' && role.isSystem)
        || (filters.type === 'Custom roles' && !role.isSystem);
      const matchesStatus = filters.status === 'All statuses' || role.status === filters.status;
      const matchesModule = filters.module === 'All modules' || role.permissions.some((permission) => permissionModule(permission) === filters.module);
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
      setActionError(requestError.message);
    }
  }

  const actions = {
    onView: (role) => openDrawer(role),
    onEdit: (role) => {
      setFormRole(role);
      setShowForm(true);
    },
    onDuplicate: (role) => {
      setFormRole({ ...role, key: `${role.key}_copy`, label: `${role.label} Copy`, isSystem: false });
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
        setActionError(requestError.message);
      }
    },
    onCopy: (key) => navigator.clipboard?.writeText(key)
  };

  return (
    <section className="role-management-page">
      <div className="role-hero">
        <div>
          <p className="eyebrow">Super Admin Controls</p>
          <h2>Role Management</h2>
          <p>Review system roles, audit permission coverage, and prepare custom access profiles for new workflows.</p>
        </div>
        <button className="primary-button" type="button" onClick={() => { setFormRole(null); setShowForm(true); }}>
          + Create Role
        </button>
      </div>

      <RoleStatsCards roles={roles} />

      <div className="security-strip">
        <span>Last updated: 2026-07-07</span>
        <span>Updated by: {user?.email || 'admin@paradigm.it'}</span>
        <span>Core roles cannot be deleted</span>
        <span>Permission changes may affect access immediately</span>
      </div>

      <RoleFilters filters={filters} setFilters={setFilters} roles={roles} />

      {actionError ? (
        <div className="role-action-error">
          <strong>Action failed</strong>
          <span>{actionError}</span>
          <button type="button" onClick={() => setActionError('')}>Dismiss</button>
        </div>
      ) : null}

      <RoleTable roles={filteredRoles} loading={loading} error={error} onRetry={loadRoles} actions={actions} />

      <RoleDetailsDrawer role={drawerRole} mode={drawerMode} onClose={() => setDrawerRole(null)} />
      {showForm ? <RoleFormModal role={formRole} onClose={() => { setShowForm(false); setFormRole(null); }} onSave={saveRole} /> : null}
    </section>
  );
}
