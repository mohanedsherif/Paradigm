import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@shared/auth/AuthProvider.jsx';
import { getPortalResource, patchPortalResource } from '@shared/services/api.js';
import {
  allPermissionOptions,
  describePermission,
  permissionModule,
  permissionModuleTranslationKey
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
  if (permission.startsWith('system.') || permission.startsWith('security.') || permission === '*') return 'critical';
  if (permission.startsWith('users.') || permission.startsWith('roles.') || permission.startsWith('permissions.') || permission.startsWith('integrations.') || permission.startsWith('logs.')) {
    return 'elevated';
  }
  return 'standard';
}

function roleLabel(role, t) {
  return role.isSystem
    ? t(`admin.enums.roles.${role.key}`, { defaultValue: role.label })
    : role.label;
}

function portalLabel(portal, t) {
  return t(`admin.enums.portals.${portal}`, { defaultValue: portal });
}

function buildPermissionInventory(roles, t, collator) {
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

      const moduleKey = permissionModule(permission);
      return {
        key: permission,
        moduleKey,
        module: t(permissionModuleTranslationKey(moduleKey)),
        description: describePermission(permission, t),
        sensitivity: classifyPermission(permission),
        directRoles,
        inheritedRoles,
        wildcardRoles,
        assignedCount: directRoles.length + inheritedRoles.length + wildcardRoles.length
      };
    })
    .sort((a, b) => collator.compare(a.module, b.module) || collator.compare(a.key, b.key));
}

function PermissionStats({ permissions, roles, t, numberFormatter }) {
  const stats = [
    [t('admin.permissions.stats.rules'), permissions.length],
    [t('admin.permissions.stats.modules'), new Set(permissions.map((item) => item.moduleKey)).size],
    [t('admin.permissions.stats.fullAccessRoles'), roles.filter((role) => role.directPermissions.includes('*')).length],
    [t('admin.permissions.stats.unassigned'), permissions.filter((item) => item.assignedCount === 0).length],
    [t('admin.permissions.stats.critical'), permissions.filter((item) => item.sensitivity === 'critical').length]
  ];

  return (
    <section className="role-stats-grid" aria-label={t('admin.permissions.stats.summary')}>
      {stats.map(([label, value]) => (
        <article className="role-stat-card" key={label}>
          <span>{label}</span>
          <strong>{numberFormatter.format(value)}</strong>
        </article>
      ))}
    </section>
  );
}

function PermissionFilters({ filters, setFilters, permissions, t }) {
  const modules = [...new Map(permissions.map((item) => [item.moduleKey, item.module])).entries()];

  return (
    <section className="role-toolbar permission-toolbar">
      <label className="role-search">
        <span>{t('admin.permissions.filters.search')}</span>
        <input
          type="search"
          value={filters.search}
          onChange={(event) => setFilters((current) => ({ ...current, search: event.target.value }))}
          placeholder={t('admin.permissions.filters.searchPlaceholder')}
        />
      </label>
      <label>
        <span>{t('admin.permissions.filters.module')}</span>
        <select value={filters.module} onChange={(event) => setFilters((current) => ({ ...current, module: event.target.value }))}>
          <option value="all">{t('admin.permissions.filters.allModules')}</option>
          {modules.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </label>
      <label>
        <span>{t('admin.permissions.filters.coverage')}</span>
        <select value={filters.coverage} onChange={(event) => setFilters((current) => ({ ...current, coverage: event.target.value }))}>
          <option value="all">{t('admin.permissions.filters.allCoverage')}</option>
          <option value="assigned">{t('admin.permissions.filters.assigned')}</option>
          <option value="unassigned">{t('admin.permissions.filters.unassigned')}</option>
          <option value="inherited">{t('admin.permissions.filters.inheritedOnly')}</option>
        </select>
      </label>
      <label>
        <span>{t('admin.permissions.filters.sensitivity')}</span>
        <select value={filters.sensitivity} onChange={(event) => setFilters((current) => ({ ...current, sensitivity: event.target.value }))}>
          <option value="all">{t('admin.permissions.filters.allSensitivities')}</option>
          <option value="critical">{t('admin.permissions.filters.critical')}</option>
          <option value="elevated">{t('admin.permissions.filters.elevated')}</option>
          <option value="standard">{t('admin.permissions.filters.standard')}</option>
        </select>
      </label>
      <label>
        <span>{t('admin.permissions.filters.roleScope')}</span>
        <select value={filters.roleType} onChange={(event) => setFilters((current) => ({ ...current, roleType: event.target.value }))}>
          <option value="all">{t('admin.permissions.filters.allRoles')}</option>
          <option value="system">{t('admin.permissions.filters.systemRoles')}</option>
          <option value="custom">{t('admin.permissions.filters.customRoles')}</option>
        </select>
      </label>
    </section>
  );
}

function PermissionCoverage({ permission, t }) {
  const roles = [
    ...permission.directRoles.map((role) => ({ role, state: 'direct' })),
    ...permission.inheritedRoles.map((role) => ({ role, state: 'inherited' })),
    ...permission.wildcardRoles.map((role) => ({ role, state: 'full' }))
  ];

  if (!roles.length) return <span className="permission-empty-inline">{t('admin.permissions.coverage.noRoles')}</span>;

  return (
    <div className="permission-role-list">
      {roles.map(({ role, state }) => (
        <span className={`permission-role-chip permission-role-chip--${state}`} key={`${permission.key}-${role.key}`}>
          <bdi dir="auto">{roleLabel(role, t)}</bdi>
        </span>
      ))}
    </div>
  );
}

function PermissionSelectionBanner({ permission, onClear, t, numberFormatter }) {
  if (!permission) {
    return (
      <div className="permission-selection-banner">
        <div>
          <strong>{t('admin.permissions.selection.title')}</strong>
          <p>{t('admin.permissions.selection.message')}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="permission-selection-banner permission-selection-banner--active">
      <div>
        <strong><bdi dir="ltr">{permission.key}</bdi></strong>
        <p>{permission.description}</p>
      </div>
      <div className="permission-selection-meta">
        <span>{permission.module}</span>
        <span>{t(`admin.permissions.sensitivity.${permission.sensitivity}`)}</span>
        <span>{t('admin.permissions.roleCount', { count: permission.assignedCount, formattedCount: numberFormatter.format(permission.assignedCount) })}</span>
      </div>
      <button className="secondary-button" type="button" onClick={onClear}>
        {t('admin.permissions.selection.clear')}
      </button>
    </div>
  );
}

function PermissionTable({ permissions, activePermissionKey, loading, error, onRetry, onManage, t, numberFormatter }) {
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
        <strong>{t('admin.permissions.table.loadError')}</strong>
        <p>{t(error)}</p>
        <button className="secondary-button" type="button" onClick={onRetry}>{t('admin.common.retry')}</button>
      </div>
    );
  }

  if (!permissions.length) {
    return (
      <div className="role-empty-state">
        <strong>{t('admin.permissions.table.emptyTitle')}</strong>
        <p>{t('admin.permissions.table.emptyMessage')}</p>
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
            <th>{t('admin.permissions.table.permission')}</th>
            <th>{t('admin.permissions.table.module')}</th>
            <th>{t('admin.permissions.table.description')}</th>
            <th>{t('admin.permissions.table.sensitivity')}</th>
            <th>{t('admin.permissions.table.coverage')}</th>
            <th>{t('admin.permissions.table.actions')}</th>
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
                  <strong><bdi dir="ltr">{permission.key}</bdi></strong>
                  <span>{t('admin.permissions.roleCount', { count: permission.assignedCount, formattedCount: numberFormatter.format(permission.assignedCount) })}</span>
                </div>
              </td>
              <td>{permission.module}</td>
              <td><span className="table-wrap">{permission.description}</span></td>
              <td><span className={`permission-sensitivity permission-sensitivity--${permission.sensitivity}`}>{t(`admin.permissions.sensitivity.${permission.sensitivity}`)}</span></td>
              <td><PermissionCoverage permission={permission} t={t} /></td>
              <td>
                <button className="secondary-button" type="button" onClick={() => onManage(permission)}>
                  {t('admin.permissions.table.assignRoles')}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PermissionEditorModal({ permission, roles, saving, onClose, onSave, t, numberFormatter }) {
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
            <p className="eyebrow">{t('admin.permissions.editor.eyebrow')}</p>
            <h2><bdi dir="ltr">{permission.key}</bdi></h2>
            <p className="permission-editor-copy">{permission.description}</p>
          </div>
          <button className="icon-button" type="button" aria-label={t('admin.permissions.editor.close')} onClick={onClose} disabled={saving}>×</button>
        </header>

        <div className="permission-editor-summary">
          <span>{permission.module}</span>
          <span>{t(`admin.permissions.sensitivity.${permission.sensitivity}`)}</span>
          <span>{t('admin.permissions.editor.currentAccess', { count: permission.assignedCount, formattedCount: numberFormatter.format(permission.assignedCount) })}</span>
        </div>

        <section className="permission-editor-grid">
          {roles.map((role) => {
            const hasWildcard = role.directPermissions.includes('*');
            const isInherited = !hasWildcard && !role.directPermissions.includes(permission.key) && role.permissions.includes(permission.key);
            const checked = hasWildcard || selectedRoleKeys.includes(role.key);
            const disabled = hasWildcard || isInherited;
            const state = hasWildcard ? 'full' : isInherited ? 'inherited' : checked ? 'direct' : 'none';

            return (
              <label className={`permission-editor-card ${disabled ? 'permission-editor-card--locked' : ''}`} key={role.key}>
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={disabled || saving}
                  onChange={() => toggleRole(role.key)}
                />
                <div>
                  <strong><bdi dir="auto">{roleLabel(role, t)}</bdi></strong>
                  <span>{portalLabel(role.portal, t)}</span>
                </div>
                <b className={`permission-role-chip permission-role-chip--${hasWildcard ? 'full' : isInherited ? 'inherited' : checked ? 'direct' : 'none'}`}>
                  {t(`admin.permissions.editor.${state}`)}
                </b>
              </label>
            );
          })}
        </section>

        <div className="security-note">
          <strong>{t('admin.permissions.editor.securityTitle')}</strong>
          <p>{t('admin.permissions.editor.securityMessage')}</p>
        </div>

        <footer>
          <button className="secondary-button" type="button" onClick={onClose} disabled={saving}>{t('admin.common.cancel')}</button>
          <button className="primary-button" type="button" onClick={() => onSave(selectedRoleKeys)} disabled={saving}>
            {saving ? t('admin.common.saving') : t('admin.permissions.editor.save')}
          </button>
        </footer>
      </div>
    </div>
  );
}

export function PermissionManagementPage() {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const [roles, setRoles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [saving, setSaving] = useState(false);
  const [activePermission, setActivePermission] = useState(null);
  const [filters, setFilters] = useState({
    search: '',
    module: 'all',
    coverage: 'all',
    sensitivity: 'all',
    roleType: 'all'
  });
  const collator = useMemo(() => new Intl.Collator(i18n.resolvedLanguage || i18n.language), [i18n.language, i18n.resolvedLanguage]);
  const numberFormatter = useMemo(() => new Intl.NumberFormat(i18n.resolvedLanguage || i18n.language), [i18n.language, i18n.resolvedLanguage]);
  const dateFormatter = useMemo(() => new Intl.DateTimeFormat(i18n.resolvedLanguage || i18n.language, {
    dateStyle: 'medium',
    timeZone: 'UTC'
  }), [i18n.language, i18n.resolvedLanguage]);

  async function loadRoles() {
    setLoading(true);
    setError('');
    try {
      const response = await getPortalResource('admin/roles');
      setRoles(normalizeRoles(response.data));
    } catch (requestError) {
      setError('admin.permissions.errors.load');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadRoles();
  }, []);

  const permissions = useMemo(() => buildPermissionInventory(roles, t, collator), [collator, roles, t]);

  const filteredPermissions = useMemo(() => {
    const search = filters.search.trim().toLowerCase();

    return permissions.filter((permission) => {
      const scopedRoles = [...permission.directRoles, ...permission.inheritedRoles, ...permission.wildcardRoles]
        .filter((role) => (
          filters.roleType === 'all'
            || (filters.roleType === 'system' && role.isSystem)
            || (filters.roleType === 'custom' && !role.isSystem)
        ));
      const hasScopedCoverage = scopedRoles.length > 0;
      const inheritedOnly = !permission.directRoles.length && !permission.wildcardRoles.length && permission.inheritedRoles.length > 0;

      const matchesSearch = !search || [
        permission.key,
        permission.module,
        permission.description
      ].join(' ').toLowerCase().includes(search);
      const matchesModule = filters.module === 'all' || permission.moduleKey === filters.module;
      const matchesSensitivity = filters.sensitivity === 'all' || permission.sensitivity === filters.sensitivity;
      const matchesCoverage = filters.coverage === 'all'
        || (filters.coverage === 'assigned' && hasScopedCoverage)
        || (filters.coverage === 'unassigned' && !hasScopedCoverage)
        || (filters.coverage === 'inherited' && inheritedOnly);
      const matchesRoleType = filters.roleType === 'all'
        || hasScopedCoverage
        || (filters.coverage === 'unassigned' && !hasScopedCoverage);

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
      setActionError('admin.permissions.errors.save');
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="role-management-page permission-management-page">
      <div className="role-hero">
        <div>
          <p className="eyebrow">{t('admin.permissions.eyebrow')}</p>
          <h2>{t('admin.permissions.title')}</h2>
          <p>{t('admin.permissions.description')}</p>
        </div>
      </div>

      <PermissionStats permissions={permissions} roles={roles} t={t} numberFormatter={numberFormatter} />

      <div className="security-strip">
        <span>{t('admin.permissions.security.lastReviewed', { date: dateFormatter.format(new Date('2026-07-08T00:00:00Z')) })}</span>
        <span>{t('admin.common.updatedByLabel')}: <bdi dir="ltr">{user?.email || 'admin@paradigm.it'}</bdi></span>
        <span>{t('admin.permissions.security.inheritedLocked')}</span>
        <span>{t('admin.permissions.security.wildcardBypass')}</span>
      </div>

      <PermissionFilters filters={filters} setFilters={setFilters} permissions={permissions} t={t} />

      <PermissionSelectionBanner permission={activePermission} onClear={() => setActivePermission(null)} t={t} numberFormatter={numberFormatter} />

      {actionError ? (
        <div className="role-action-error">
          <strong>{t('admin.common.actionFailed')}</strong>
          <span>{t(actionError)}</span>
          <button type="button" onClick={() => setActionError('')}>{t('admin.common.dismiss')}</button>
        </div>
      ) : null}

      <PermissionTable
        permissions={filteredPermissions}
        activePermissionKey={activePermission?.key || ''}
        loading={loading}
        error={error}
        onRetry={loadRoles}
        onManage={setActivePermission}
        t={t}
        numberFormatter={numberFormatter}
      />

      <PermissionEditorModal
        permission={activePermission}
        roles={roles}
        saving={saving}
        onClose={() => !saving && setActivePermission(null)}
        onSave={savePermissionAssignments}
        t={t}
        numberFormatter={numberFormatter}
      />
    </section>
  );
}
