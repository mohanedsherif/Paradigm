import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '@shared/auth/AuthProvider.jsx';
import { getPortalResource, patchPortalResource } from '@shared/services/api.js';
import {
  allPermissionOptions,
  describePermission,
  permissionModule
} from '../permissionCatalog.js';

const systemRoleKeys = new Set([
  'studio',
  'studio_admin',
  'manager',
  'marketing',
  'account_manager',
  'account_manager_admin',
  'super_admin'
]);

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
    permissions: expandPermissions(role, roleMap),
    directPermissions: role.permissions || [],
    inherits: role.inherits || [],
    isSystem: systemRoleKeys.has(key),
    status: role.status || 'active'
  }));
}

function classifyPermission(permission) {
  if (permission.startsWith('system.') || permission.startsWith('security.') || permission === '*') return 'Critical';
  if (permission.startsWith('users.') || permission.startsWith('roles.') || permission.startsWith('permissions.') || permission.startsWith('integrations.') || permission.startsWith('logs.')) {
    return 'Elevated';
  }
  return 'Standard';
}

function buildPermissionInventory(roles) {
  const discovered = new Set(allPermissionOptions);
  roles.forEach((role) => role.permissions.forEach((permission) => discovered.add(permission)));
  discovered.delete('*');

  return [...discovered]
    .map((permission) => {
      const directRoles = [];
      const inheritedRoles = [];
      const wildcardRoles = [];

      roles.forEach((role) => {
        if (role.directPermissions.includes(permission)) {
          directRoles.push(role);
        } else if (role.directPermissions.includes('*')) {
          wildcardRoles.push(role);
        } else if (role.permissions.includes(permission)) {
          inheritedRoles.push(role);
        }
      });

      return {
        key: permission,
        module: permissionModule(permission),
        description: describePermission(permission),
        sensitivity: classifyPermission(permission),
        directRoles,
        inheritedRoles,
        wildcardRoles,
        assignedCount: directRoles.length + inheritedRoles.length + wildcardRoles.length
      };
    })
    .sort((a, b) => a.module.localeCompare(b.module) || a.key.localeCompare(b.key));
}

function PermissionStats({ permissions, roles }) {
  const stats = [
    ['Permission Rules', permissions.length],
    ['Modules', new Set(permissions.map((item) => item.module)).size],
    ['Roles With Full Access', roles.filter((role) => role.directPermissions.includes('*')).length],
    ['Unassigned Rules', permissions.filter((item) => item.assignedCount === 0).length],
    ['Critical Rules', permissions.filter((item) => item.sensitivity === 'Critical').length]
  ];

  return (
    <section className="role-stats-grid" aria-label="Permission management summary">
      {stats.map(([label, value]) => (
        <article className="role-stat-card" key={label}>
          <span>{label}</span>
          <strong>{value}</strong>
        </article>
      ))}
    </section>
  );
}

function PermissionFilters({ filters, setFilters, permissions }) {
  const modules = ['All modules', ...new Set(permissions.map((item) => item.module))];

  return (
    <section className="role-toolbar permission-toolbar">
      <label className="role-search">
        <span>Search permissions</span>
        <input
          type="search"
          value={filters.search}
          onChange={(event) => setFilters((current) => ({ ...current, search: event.target.value }))}
          placeholder="Search by key, description, or module"
        />
      </label>
      <label>
        <span>Module</span>
        <select value={filters.module} onChange={(event) => setFilters((current) => ({ ...current, module: event.target.value }))}>
          {modules.map((module) => <option key={module}>{module}</option>)}
        </select>
      </label>
      <label>
        <span>Coverage</span>
        <select value={filters.coverage} onChange={(event) => setFilters((current) => ({ ...current, coverage: event.target.value }))}>
          <option>All coverage</option>
          <option>Assigned</option>
          <option>Unassigned</option>
          <option>Inherited only</option>
        </select>
      </label>
      <label>
        <span>Sensitivity</span>
        <select value={filters.sensitivity} onChange={(event) => setFilters((current) => ({ ...current, sensitivity: event.target.value }))}>
          <option>All sensitivities</option>
          <option>Critical</option>
          <option>Elevated</option>
          <option>Standard</option>
        </select>
      </label>
      <label>
        <span>Role scope</span>
        <select value={filters.roleType} onChange={(event) => setFilters((current) => ({ ...current, roleType: event.target.value }))}>
          <option>All roles</option>
          <option>System roles</option>
          <option>Custom roles</option>
        </select>
      </label>
    </section>
  );
}

function PermissionCoverage({ permission }) {
  const roles = [
    ...permission.directRoles.map((role) => ({ role, state: 'direct' })),
    ...permission.inheritedRoles.map((role) => ({ role, state: 'inherited' })),
    ...permission.wildcardRoles.map((role) => ({ role, state: 'full' }))
  ];

  if (!roles.length) return <span className="permission-empty-inline">No roles assigned</span>;

  return (
    <div className="permission-role-list">
      {roles.map(({ role, state }) => (
        <span className={`permission-role-chip permission-role-chip--${state}`} key={`${permission.key}-${role.key}`}>
          {role.label}
        </span>
      ))}
    </div>
  );
}

function PermissionSelectionBanner({ permission, onClear }) {
  if (!permission) {
    return (
      <div className="permission-selection-banner">
        <div>
          <strong>Select a permission to assign</strong>
          <p>Choose any row below to review its roles and change direct access.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="permission-selection-banner permission-selection-banner--active">
      <div>
        <strong>{permission.key}</strong>
        <p>{permission.description}</p>
      </div>
      <div className="permission-selection-meta">
        <span>{permission.module}</span>
        <span>{permission.sensitivity}</span>
        <span>{permission.assignedCount} roles</span>
      </div>
      <button className="secondary-button" type="button" onClick={onClear}>
        Clear selection
      </button>
    </div>
  );
}

function PermissionTable({ permissions, activePermissionKey, loading, error, onRetry, onManage }) {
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
        <strong>Unable to load permission inventory</strong>
        <p>{error}</p>
        <button className="secondary-button" type="button" onClick={onRetry}>Retry</button>
      </div>
    );
  }

  if (!permissions.length) {
    return (
      <div className="role-empty-state">
        <strong>No permissions found</strong>
        <p>Try clearing filters or add permission assignments to a role.</p>
      </div>
    );
  }

  return (
    <div className="role-table-shell">
      <table className="role-table permission-table">
        <colgroup>
          <col className="permission-key-col" />
          <col className="permission-module-col" />
          <col className="permission-description-col" />
          <col className="permission-risk-col" />
          <col className="permission-roles-col" />
          <col className="permission-actions-col" />
        </colgroup>
        <thead>
          <tr>
            <th>Permission</th>
            <th>Module</th>
            <th>Description</th>
            <th>Sensitivity</th>
            <th>Role Coverage</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {permissions.map((permission) => (
            <tr
              key={permission.key}
              className={activePermissionKey === permission.key ? 'permission-row-active' : ''}
            >
              <td>
                <div className="permission-key-cell">
                  <strong>{permission.key}</strong>
                  <span>{permission.assignedCount} roles</span>
                </div>
              </td>
              <td>{permission.module}</td>
              <td><span className="table-wrap">{permission.description}</span></td>
              <td><span className={`permission-sensitivity permission-sensitivity--${permission.sensitivity.toLowerCase()}`}>{permission.sensitivity}</span></td>
              <td><PermissionCoverage permission={permission} /></td>
              <td>
                <button className="secondary-button" type="button" onClick={() => onManage(permission)}>
                  Assign roles
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PermissionEditorModal({ permission, roles, saving, onClose, onSave }) {
  const [selectedRoleKeys, setSelectedRoleKeys] = useState([]);

  useEffect(() => {
    if (!permission) return;
    setSelectedRoleKeys(permission.directRoles.map((role) => role.key));
  }, [permission]);

  if (!permission) return null;

  function toggleRole(roleKey) {
    setSelectedRoleKeys((current) => (
      current.includes(roleKey)
        ? current.filter((item) => item !== roleKey)
        : [...current, roleKey]
    ));
  }

  return (
    <div className="role-modal-backdrop" onClick={saving ? undefined : onClose}>
      <div className="role-modal permission-editor-modal" onClick={(event) => event.stopPropagation()}>
        <header>
          <div>
            <p className="eyebrow">Manage Permission Access</p>
            <h2>{permission.key}</h2>
            <p className="permission-editor-copy">{permission.description}</p>
          </div>
          <button className="icon-button" type="button" aria-label="Close permission editor" onClick={onClose} disabled={saving}>x</button>
        </header>

        <div className="permission-editor-summary">
          <span>{permission.module}</span>
          <span>{permission.sensitivity}</span>
          <span>{permission.assignedCount} roles currently have access</span>
        </div>

        <section className="permission-editor-grid">
          {roles.map((role) => {
            const hasWildcard = role.directPermissions.includes('*');
            const isInherited = !hasWildcard && !role.directPermissions.includes(permission.key) && role.permissions.includes(permission.key);
            const checked = hasWildcard || selectedRoleKeys.includes(role.key);
            const disabled = hasWildcard || isInherited;
            const state = hasWildcard ? 'full access' : isInherited ? 'inherited' : checked ? 'direct' : 'not assigned';

            return (
              <label className={`permission-editor-card ${disabled ? 'permission-editor-card--locked' : ''}`} key={role.key}>
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={disabled || saving}
                  onChange={() => toggleRole(role.key)}
                />
                <div>
                  <strong>{role.label}</strong>
                  <span>{role.portal}</span>
                </div>
                <b className={`permission-role-chip permission-role-chip--${hasWildcard ? 'full' : isInherited ? 'inherited' : checked ? 'direct' : 'none'}`}>
                  {state}
                </b>
              </label>
            );
          })}
        </section>

        <div className="security-note">
          <strong>Security note</strong>
          <p>Inherited permissions and wildcard access are locked here because they are controlled by the parent role chain or full-access policies.</p>
        </div>

        <footer>
          <button className="secondary-button" type="button" onClick={onClose} disabled={saving}>Cancel</button>
          <button className="primary-button" type="button" onClick={() => onSave(selectedRoleKeys)} disabled={saving}>
            {saving ? 'Saving...' : 'Save access'}
          </button>
        </footer>
      </div>
    </div>
  );
}

export function PermissionManagementPage() {
  const { user } = useAuth();
  const [roles, setRoles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [saving, setSaving] = useState(false);
  const [activePermission, setActivePermission] = useState(null);
  const [filters, setFilters] = useState({
    search: '',
    module: 'All modules',
    coverage: 'All coverage',
    sensitivity: 'All sensitivities',
    roleType: 'All roles'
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

  const permissions = useMemo(() => buildPermissionInventory(roles), [roles]);

  const filteredPermissions = useMemo(() => {
    const search = filters.search.trim().toLowerCase();

    return permissions.filter((permission) => {
      const scopedRoles = [...permission.directRoles, ...permission.inheritedRoles, ...permission.wildcardRoles]
        .filter((role) => (
          filters.roleType === 'All roles'
            || (filters.roleType === 'System roles' && role.isSystem)
            || (filters.roleType === 'Custom roles' && !role.isSystem)
        ));
      const hasScopedCoverage = scopedRoles.length > 0;
      const inheritedOnly = !permission.directRoles.length && !permission.wildcardRoles.length && permission.inheritedRoles.length > 0;

      const matchesSearch = !search || [
        permission.key,
        permission.module,
        permission.description
      ].join(' ').toLowerCase().includes(search);
      const matchesModule = filters.module === 'All modules' || permission.module === filters.module;
      const matchesSensitivity = filters.sensitivity === 'All sensitivities' || permission.sensitivity === filters.sensitivity;
      const matchesCoverage = filters.coverage === 'All coverage'
        || (filters.coverage === 'Assigned' && hasScopedCoverage)
        || (filters.coverage === 'Unassigned' && !hasScopedCoverage)
        || (filters.coverage === 'Inherited only' && inheritedOnly);
      const matchesRoleType = filters.roleType === 'All roles'
        || hasScopedCoverage
        || (filters.coverage === 'Unassigned' && !hasScopedCoverage);

      return matchesSearch && matchesModule && matchesSensitivity && matchesCoverage && matchesRoleType;
    });
  }, [filters, permissions]);

  async function savePermissionAssignments(selectedRoleKeys) {
    if (!activePermission) return;

    setSaving(true);
    setActionError('');

    try {
      const editableRoles = roles.filter((role) => (
        !role.directPermissions.includes('*')
        && !(!role.directPermissions.includes(activePermission.key) && role.permissions.includes(activePermission.key))
      ));

      const currentSelected = new Set(activePermission.directRoles.map((role) => role.key));
      const nextSelected = new Set(selectedRoleKeys);

      const changedRoles = editableRoles.filter((role) => currentSelected.has(role.key) !== nextSelected.has(role.key));

      await Promise.all(changedRoles.map((role) => {
        const nextPermissions = nextSelected.has(role.key)
          ? [...new Set([...role.directPermissions, activePermission.key])]
          : role.directPermissions.filter((permission) => permission !== activePermission.key);

        return patchPortalResource(`admin/roles/${encodeURIComponent(role.key)}`, {
          permissions: nextPermissions,
          updatedBy: user?.email || 'admin@paradigm.it'
        });
      }));

      await loadRoles();
      setActivePermission(null);
    } catch (requestError) {
      setActionError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="role-management-page permission-management-page">
      <div className="role-hero">
        <div>
          <p className="eyebrow">Super Admin Controls</p>
          <h2>Permission Management</h2>
          <p>Audit every permission rule, see which roles receive it directly or through inheritance, and adjust direct access without leaving the portal.</p>
        </div>
      </div>

      <PermissionStats permissions={permissions} roles={roles} />

      <div className="security-strip">
        <span>Last reviewed: 2026-07-08</span>
        <span>Updated by: {user?.email || 'admin@paradigm.it'}</span>
        <span>Inherited access is locked from this view</span>
        <span>Wildcard roles automatically bypass individual toggles</span>
      </div>

      <PermissionFilters filters={filters} setFilters={setFilters} permissions={permissions} />

      <PermissionSelectionBanner permission={activePermission} onClear={() => setActivePermission(null)} />

      {actionError ? (
        <div className="role-action-error">
          <strong>Action failed</strong>
          <span>{actionError}</span>
          <button type="button" onClick={() => setActionError('')}>Dismiss</button>
        </div>
      ) : null}

      <PermissionTable
        permissions={filteredPermissions}
        activePermissionKey={activePermission?.key || ''}
        loading={loading}
        error={error}
        onRetry={loadRoles}
        onManage={setActivePermission}
      />

      <PermissionEditorModal
        permission={activePermission}
        roles={roles}
        saving={saving}
        onClose={() => !saving && setActivePermission(null)}
        onSave={savePermissionAssignments}
      />
    </section>
  );
}
