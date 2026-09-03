import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@shared/auth/AuthProvider.jsx';
import { deletePortalResource, getPortalResource, patchPortalResource, postPortalResource } from '@shared/services/api.js';
import { readStoredImageFile } from '@shared/utils/imageUpload.js';

const systemRoleKeys = ['studio', 'studio_admin', 'manager', 'account_manager', 'account_manager_admin', 'super_admin'];

const departments = ['studio', 'management', 'account_management', 'it'];

const departmentEmailDomains = {
  studio: 'paradigm.studio',
  management: 'paradigm.management',
  account_management: 'paradigm.accounts',
  it: 'paradigm.it'
};

function createEmptyForm() {
  return {
    firstName: '',
    lastName: '',
    email: '',
    username: '',
    password: '',
    role: 'account_manager',
    department: 'account_management',
    disabled: false,
    initials: '',
    avatarUrl: '',
    assignedClientIds: [],
    assignedEventIds: []
  };
}

function splitName(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  return {
    firstName: parts[0] || '',
    lastName: parts.slice(1).join(' ')
  };
}

function PasswordVisibilityIcon({ visible }) {
  return visible ? (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3 3l18 18" />
      <path d="M10.58 10.58a2 2 0 0 0 2.83 2.83" />
      <path d="M9.88 4.24A10.94 10.94 0 0 1 12 4c5 0 8.5 4.5 10 8a16.33 16.33 0 0 1-2.13 3.31" />
      <path d="M6.61 6.61A15.5 15.5 0 0 0 2 12c1.5 3.5 5 8 10 8a10.94 10.94 0 0 0 5.39-1.39" />
    </svg>
  ) : (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M2 12s3.5-8 10-8 10 8 10 8-3.5 8-10 8S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function initialsFromName(name) {
  return String(name || '')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase() || 'U';
}

function usernameFromEmail(email) {
  const localPart = String(email || '').split('@')[0];
  return asciiIdentity(localPart);
}

const arabicTransliteration = {
  ا: 'a', أ: 'a', إ: 'i', آ: 'a', ب: 'b', ت: 't', ث: 'th', ج: 'j', ح: 'h', خ: 'kh',
  د: 'd', ذ: 'dh', ر: 'r', ز: 'z', س: 's', ش: 'sh', ص: 's', ض: 'd', ط: 't', ظ: 'z',
  ع: 'a', غ: 'gh', ف: 'f', ق: 'q', ك: 'k', ل: 'l', م: 'm', ن: 'n', ه: 'h', و: 'w',
  ي: 'y', ى: 'a', ة: 'a', ء: '', ؤ: 'w', ئ: 'y', پ: 'p', چ: 'ch', ڤ: 'v', گ: 'g'
};

function stableIdentitySuffix(value) {
  let hash = 2166136261;
  for (const character of String(value || '')) {
    hash ^= character.codePointAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function asciiIdentity(value) {
  const source = String(value || '').trim().toLowerCase();
  if (!source) return '';
  const transliterated = Array.from(source.normalize('NFKD'))
    .map((character) => arabicTransliteration[character] ?? character)
    .join('')
    .replace(/[\u0300-\u036f\u064b-\u065f\u0670]/g, '')
    .replace(/[^a-z0-9._-]+/g, '.')
    .replace(/^[._-]+|[._-]+$/g, '')
    .replace(/[._-]{2,}/g, '.');
  return transliterated || `user-${stableIdentitySuffix(source)}`;
}

function slugFromNameParts(firstName, lastName) {
  const source = [firstName, lastName].map((part) => String(part || '').trim()).filter(Boolean).join(' ');
  if (!source) return '';
  return [firstName, lastName].map(asciiIdentity).filter(Boolean).join('.') || `user-${stableIdentitySuffix(source)}`;
}

function buildDepartmentEmail(firstName, lastName, department) {
  const localPart = slugFromNameParts(firstName, lastName);
  const domain = departmentEmailDomains[department] || 'paradigm.local';
  return localPart ? `${localPart}@${domain}` : '';
}

function normalizeLegacyEmail(email, department) {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  if (!normalizedEmail.endsWith('@paradigm.local')) return normalizedEmail;
  const localPart = normalizedEmail.split('@')[0];
  const domain = departmentEmailDomains[department] || 'paradigm.local';
  return localPart ? `${localPart}@${domain}` : normalizedEmail;
}

function roleLabel(roleKey, roles, t) {
  if (systemRoleKeys.includes(roleKey)) return t(`admin.enums.roles.${roleKey}`);
  return roles?.[roleKey]?.label || roleKey;
}

function departmentLabel(department, t) {
  return t(`admin.enums.departments.${department}`, { defaultValue: department });
}

const userErrorKeys = {
  'Email is required.': 'admin.users.errors.emailRequired',
  'A user with this email already exists.': 'admin.users.errors.duplicateEmail',
  'A user with this username already exists.': 'admin.users.errors.duplicateUsername',
  'User not found.': 'admin.users.errors.notFound',
  'Cannot disable the last active Super Admin.': 'admin.users.errors.lastAdminDisable',
  'Cannot delete the last active Super Admin.': 'admin.users.errors.lastAdminDelete'
};

function userErrorKey(error, fallbackKey) {
  return userErrorKeys[error?.message] || fallbackKey;
}

function UserStats({ users, t, numberFormatter }) {
  const stats = [
    [t('admin.users.stats.total'), users.length],
    [t('admin.users.stats.active'), users.filter((user) => !user.disabled).length],
    [t('admin.users.stats.disabled'), users.filter((user) => user.disabled).length],
    [t('admin.users.stats.superAdmins'), users.filter((user) => user.role === 'super_admin').length],
    [t('admin.users.stats.clientScoped'), users.filter((user) => user.assignedClientIds?.length).length]
  ];

  return (
    <section className="role-stats-grid" aria-label={t('admin.users.stats.summary')}>
      {stats.map(([label, value]) => (
        <article className="role-stat-card" key={label}>
          <span>{label}</span>
          <strong>{numberFormatter.format(value)}</strong>
        </article>
      ))}
    </section>
  );
}

function UserFilters({ filters, setFilters, roles, t }) {
  return (
    <section className="role-toolbar user-toolbar">
      <label className="role-search">
        <span>{t('admin.users.filters.search')}</span>
        <input
          type="search"
          value={filters.search}
          onChange={(event) => setFilters((current) => ({ ...current, search: event.target.value }))}
          placeholder={t('admin.users.filters.searchPlaceholder')}
        />
      </label>
      <label>
        <span>{t('admin.users.filters.role')}</span>
        <select value={filters.role} onChange={(event) => setFilters((current) => ({ ...current, role: event.target.value }))}>
          <option value="all">{t('admin.users.filters.allRoles')}</option>
          {[...new Set([...systemRoleKeys, ...Object.keys(roles)])].map((key) => <option key={key} value={key}>{roleLabel(key, roles, t)}</option>)}
        </select>
      </label>
      <label>
        <span>{t('admin.users.filters.department')}</span>
        <select value={filters.department} onChange={(event) => setFilters((current) => ({ ...current, department: event.target.value }))}>
          <option value="all">{t('admin.users.filters.allDepartments')}</option>
          {departments.map((key) => <option key={key} value={key}>{departmentLabel(key, t)}</option>)}
        </select>
      </label>
      <label>
        <span>{t('admin.users.filters.status')}</span>
        <select value={filters.status} onChange={(event) => setFilters((current) => ({ ...current, status: event.target.value }))}>
          <option value="all">{t('admin.users.filters.allStatuses')}</option>
          <option value="active">{t('admin.enums.statuses.active')}</option>
          <option value="disabled">{t('admin.enums.statuses.disabled')}</option>
        </select>
      </label>
    </section>
  );
}

function UserTable({ users, roles, loading, error, onRetry, onEdit, onDisable, onDelete, t, numberFormatter, formatDate }) {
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
        <strong>{t('admin.users.table.loadError')}</strong>
        <p>{t(error)}</p>
        <button className="secondary-button" type="button" onClick={onRetry}>{t('admin.common.retry')}</button>
      </div>
    );
  }

  if (!users.length) {
    return (
      <div className="role-empty-state">
        <strong>{t('admin.users.table.emptyTitle')}</strong>
        <p>{t('admin.users.table.emptyMessage')}</p>
      </div>
    );
  }

  return (
    <div className="role-table-shell">
      <table className="role-table user-table">
        <colgroup>
          <col className="user-col" />
          <col className="email-col" />
          <col className="role-col" />
          <col className="department-col" />
          <col className="access-col" />
          <col className="status-col" />
          <col className="created-col" />
          <col className="actions-col" />
        </colgroup>
        <thead>
          <tr>
            <th>{t('admin.users.table.user')}</th>
            <th>{t('admin.users.table.email')}</th>
            <th>{t('admin.users.table.role')}</th>
            <th>{t('admin.users.table.department')}</th>
            <th>{t('admin.users.table.clientAccess')}</th>
            <th>{t('admin.users.table.status')}</th>
            <th>{t('admin.users.table.created')}</th>
            <th>{t('admin.users.table.actions')}</th>
          </tr>
        </thead>
        <tbody>
          {users.map((user) => (
            <tr key={user.id}>
              <td>
                <div className="user-cell">
                  <span className="user-avatar">{user.avatarUrl ? <img src={user.avatarUrl} alt="" /> : user.initials || initialsFromName(user.name)}</span>
                  <div>
                    <strong><bdi dir="auto">{user.name}</bdi></strong>
                    <code dir="ltr">{user.username}</code>
                  </div>
                </div>
              </td>
              <td><span className="table-ellipsis" dir="ltr">{user.email}</span></td>
              <td><span className="table-wrap"><bdi dir="auto">{roleLabel(user.role, roles, t)}</bdi></span></td>
              <td><span className="table-wrap">{departmentLabel(user.department, t)}</span></td>
              <td><span className="table-wrap">{t('admin.users.table.access', {
                clients: t('admin.users.table.clients', { count: user.assignedClientIds?.length || 0, formattedCount: numberFormatter.format(user.assignedClientIds?.length || 0) }),
                events: t('admin.users.table.events', { count: user.assignedEventIds?.length || 0, formattedCount: numberFormatter.format(user.assignedEventIds?.length || 0) })
              })}</span></td>
              <td><span className={`role-status ${user.disabled ? 'role-status--disabled' : ''}`}>{t(`admin.enums.statuses.${user.disabled ? 'disabled' : 'active'}`)}</span></td>
              <td><bdi dir="auto">{formatDate(user.created_at)}</bdi></td>
              <td>
                <div className="role-actions">
                  <button type="button" onClick={() => onEdit(user)}>{t('admin.users.actions.edit')}</button>
                  <button type="button" onClick={() => onDisable(user)}>{t(user.disabled ? 'admin.users.actions.enable' : 'admin.users.actions.disable')}</button>
                  <button type="button" disabled={user.role === 'super_admin'} onClick={() => onDelete(user)}>
                    {t(user.role === 'super_admin' ? 'admin.users.actions.protected' : 'admin.users.actions.delete')}
                  </button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AccountFormModal({ user, roles, clients, events, error, onClearError, onClose, onSave, t }) {
  const editing = Boolean(user);
  const [form, setForm] = useState(user ? { ...createEmptyForm(), ...user, ...splitName(user.name), password: '' } : createEmptyForm());
  const [emailTouched, setEmailTouched] = useState(editing);
  const [usernameTouched, setUsernameTouched] = useState(editing);
  const [showPassword, setShowPassword] = useState(false);
  const [imageError, setImageError] = useState('');
  const roleOptions = useMemo(() => [...new Set([...systemRoleKeys, ...Object.keys(roles)])], [roles]);
  const needsClientScope = ['account_manager', 'account_manager_admin'].includes(form.role);
  const fullName = [form.firstName, form.lastName].map((part) => part.trim()).filter(Boolean).join(' ');

  function updateField(field, value) {
    if (field === 'email') setEmailTouched(true);
    if (field === 'username') setUsernameTouched(true);

    setForm((current) => {
      const next = { ...current, [field]: value };
      if (field === 'email') {
        if (!editing && !usernameTouched) next.username = usernameFromEmail(value);
      }
      if ((field === 'firstName' || field === 'lastName') && !editing) {
        const nextName = [
          field === 'firstName' ? value : current.firstName,
          field === 'lastName' ? value : current.lastName
        ].map((part) => part.trim()).filter(Boolean).join(' ');
        next.initials = initialsFromName(nextName);
      }
      if (field === 'role') {
        if (value === 'super_admin') next.department = 'it';
        if (value === 'studio' || value === 'studio_admin') next.department = 'studio';
        if (value === 'manager') next.department = 'management';
        if (value.includes('account_manager')) next.department = 'account_management';
      }
      if (!editing && ['firstName', 'lastName', 'department', 'role'].includes(field)) {
        const nextFirstName = field === 'firstName' ? value : current.firstName;
        const nextLastName = field === 'lastName' ? value : current.lastName;
        const nextDepartment = field === 'department'
          ? value
          : field === 'role'
            ? next.department
            : current.department;
        const generatedEmail = buildDepartmentEmail(nextFirstName, nextLastName, nextDepartment);

        if (!emailTouched) next.email = generatedEmail;
        if (!usernameTouched) next.username = usernameFromEmail(generatedEmail);
      }
      return next;
    });
  }

  function toggleArray(field, value) {
    setForm((current) => ({
      ...current,
      [field]: current[field].includes(value)
        ? current[field].filter((item) => item !== value)
        : [...current[field], value]
    }));
  }

  async function updateImage(file) {
    setImageError('');
    try {
      updateField('avatarUrl', await readStoredImageFile(file, t('admin.users.form.profileImage')));
    } catch (fileError) {
      setImageError(fileError.message);
    }
  }

  return (
    <div className="role-modal-backdrop">
      <form
        className="role-modal account-modal"
        onSubmit={async (event) => {
          event.preventDefault();
          const name = [form.firstName, form.lastName].map((part) => part.trim()).filter(Boolean).join(' ');
          const payload = {
            ...form,
            name,
            initials: form.initials || initialsFromName(name),
            username: form.username || usernameFromEmail(form.email)
          };
          delete payload.firstName;
          delete payload.lastName;
          if (editing && !payload.password) delete payload.password;
          await onSave(payload);
        }}
      >
        <header>
          <div>
            <p className="eyebrow">{t(editing ? 'admin.users.form.edit' : 'admin.users.form.create')}</p>
            <h2><bdi dir="auto">{editing ? fullName || user.name : t('admin.users.form.newAccount')}</bdi></h2>
          </div>
          <button className="icon-button" type="button" aria-label={t('admin.users.form.close')} onClick={onClose}>×</button>
        </header>

        <div className="role-form-grid">
          <label><span>{t('admin.users.form.firstName')}</span><input value={form.firstName} onChange={(event) => updateField('firstName', event.target.value)} required dir="auto" /></label>
          <label><span>{t('admin.users.form.lastName')}</span><input value={form.lastName} onChange={(event) => updateField('lastName', event.target.value)} required dir="auto" /></label>
          <label>
            <span>{t('admin.users.form.email')}</span>
            <input type="email" value={form.email} onChange={(event) => updateField('email', event.target.value)} required dir="ltr" />
          </label>
          <label>
            <span>{t('admin.users.form.username')}</span>
            <input value={form.username} onChange={(event) => updateField('username', event.target.value)} required dir="ltr" />
          </label>
          <label>
            <span>{t(editing ? 'admin.users.form.newPassword' : 'admin.users.form.temporaryPassword')}</span>
            <div className="password-field admin-password-field">
              <input type={showPassword ? 'text' : 'password'} autoComplete="new-password" value={form.password} onChange={(event) => updateField('password', event.target.value)} placeholder={editing ? t('admin.users.form.keepPasswordPlaceholder') : 'ChangeMe123!'} dir="ltr" />
              <button className="password-toggle" type="button" aria-label={t(showPassword ? 'auth.hidePassword' : 'auth.showPassword')} title={t(showPassword ? 'auth.hidePassword' : 'auth.showPassword')} onClick={() => setShowPassword((visible) => !visible)}>
                <PasswordVisibilityIcon visible={showPassword} />
              </button>
            </div>
          </label>
          <label>
            <span>{t('admin.users.form.role')}</span>
            <select value={form.role} onChange={(event) => updateField('role', event.target.value)}>
              {roleOptions.map((role) => <option key={role} value={role}>{roleLabel(role, roles, t)}</option>)}
            </select>
          </label>
          <label>
            <span>{t('admin.users.form.department')}</span>
            <select value={form.department} onChange={(event) => updateField('department', event.target.value)}>
              {departments.map((key) => <option key={key} value={key}>{departmentLabel(key, t)}</option>)}
            </select>
          </label>
          <label><span>{t('admin.users.form.initials')}</span><input value={form.initials} onChange={(event) => updateField('initials', event.target.value.toUpperCase())} maxLength={3} dir="auto" /></label>
          <label className="role-toggle"><input type="checkbox" checked={form.disabled} onChange={(event) => updateField('disabled', event.target.checked)} /><span>{t('admin.users.form.disabled')}</span></label>
          <div className="image-upload-field role-form-grid__wide">
            <span>{t('admin.users.form.profileImage')}</span>
            <div className="image-upload-field__row">
              <div className="image-upload-field__preview image-upload-field__preview--avatar">
                {form.avatarUrl ? <img src={form.avatarUrl} alt="" /> : <span>{form.initials || initialsFromName(fullName)}</span>}
              </div>
              <div>
                <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={(event) => updateImage(event.target.files?.[0])} />
                {form.avatarUrl ? <button type="button" className="text-button" onClick={() => updateField('avatarUrl', '')}>{t('admin.users.form.removeImage')}</button> : null}
                {imageError ? <small className="message--warning">{imageError}</small> : <small>{t('admin.users.form.imageHint')}</small>}
              </div>
            </div>
          </div>
        </div>

        {needsClientScope ? (
          <section className="account-scope-grid">
            <div>
              <h3>{t('admin.users.form.clientAccess')}</h3>
              {clients.length ? clients.map((client) => (
                <label key={client.id}>
                  <input type="checkbox" checked={form.assignedClientIds.includes(client.id)} onChange={() => toggleArray('assignedClientIds', client.id)} />
                  <span><bdi dir="auto">{client.name}</bdi></span>
                </label>
              )) : <p className="scope-empty-copy">{t('admin.users.form.noClients')}</p>}
            </div>
            <div>
              <h3>{t('admin.users.form.eventAccess')}</h3>
              {events.length ? events.map((event) => (
                <label key={event.id}>
                  <input type="checkbox" checked={form.assignedEventIds.includes(event.id)} onChange={() => toggleArray('assignedEventIds', event.id)} />
                  <span><bdi dir="auto">{event.name}</bdi></span>
                </label>
              )) : <p className="scope-empty-copy">{t('admin.users.form.noEvents')}</p>}
            </div>
          </section>
        ) : null}

        <div className="security-note">
          <strong>{t('admin.users.form.securityTitle')}</strong>
          <p>{t('admin.users.form.securityMessage')}</p>
        </div>

        {error ? (
          <div className="role-action-error" role="alert">
            <strong>{t('admin.common.actionFailed')}</strong>
            <span>{error}</span>
            <button type="button" onClick={onClearError}>{t('admin.common.dismiss')}</button>
          </div>
        ) : null}

        <footer>
          <button className="secondary-button" type="button" onClick={onClose}>{t('admin.common.cancel')}</button>
          <button className="primary-button" type="submit">{t(editing ? 'admin.users.form.save' : 'admin.users.form.createAction')}</button>
        </footer>
      </form>
    </div>
  );
}

export function UserManagementPage() {
  const { t, i18n } = useTranslation();
  const { user: currentUser, logout } = useAuth();
  const [users, setUsers] = useState([]);
  const [roles, setRoles] = useState({});
  const [clients, setClients] = useState([]);
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [formError, setFormError] = useState('');
  const [editingUser, setEditingUser] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [filters, setFilters] = useState({
    search: '',
    role: 'all',
    department: 'all',
    status: 'all'
  });
  const numberFormatter = useMemo(() => new Intl.NumberFormat(i18n.resolvedLanguage || i18n.language), [i18n.language, i18n.resolvedLanguage]);
  const dateFormatter = useMemo(() => new Intl.DateTimeFormat(i18n.resolvedLanguage || i18n.language, {
    dateStyle: 'medium'
  }), [i18n.language, i18n.resolvedLanguage]);

  function formatDate(value) {
    if (!value) return t('admin.common.notAvailable');
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? value : dateFormatter.format(date);
  }

  async function loadData() {
    setLoading(true);
    setError('');
    try {
      const [usersResponse, rolesResponse, clientsResponse, eventsResponse] = await Promise.allSettled([
        getPortalResource('admin/users'),
        getPortalResource('admin/roles'),
        getPortalResource('admin/clients'),
        getPortalResource('admin/events')
      ]);
      if (usersResponse.status === 'rejected') throw usersResponse.reason;
      setUsers((usersResponse.value.data || []).map((user) => ({
        ...user,
        email: normalizeLegacyEmail(user.email, user.department)
      })));
      setRoles(rolesResponse.status === 'fulfilled' ? rolesResponse.value.data || {} : {});
      setClients(clientsResponse.status === 'fulfilled' && Array.isArray(clientsResponse.value.data) ? clientsResponse.value.data : []);
      setEvents(eventsResponse.status === 'fulfilled' && Array.isArray(eventsResponse.value.data) ? eventsResponse.value.data : []);
    } catch (_requestError) {
      setError('admin.users.errors.load');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  const filteredUsers = useMemo(() => {
    const search = filters.search.trim().toLowerCase();
    return users.filter((user) => {
      const matchesSearch = !search || [
        user.name,
        user.email,
        user.username,
        user.role,
        roleLabel(user.role, roles, t),
        departmentLabel(user.department, t)
      ].join(' ').toLowerCase().includes(search);
      const matchesRole = filters.role === 'all' || user.role === filters.role;
      const matchesDepartment = filters.department === 'all' || user.department === filters.department;
      const status = user.disabled ? 'disabled' : 'active';
      const matchesStatus = filters.status === 'all' || filters.status === status;
      return matchesSearch && matchesRole && matchesDepartment && matchesStatus;
    });
  }, [filters, roles, t, users]);

  async function saveUser(payload) {
    setActionError('');
    setFormError('');
    try {
      if (payload.id) {
        await patchPortalResource(`admin/users/${encodeURIComponent(payload.id)}`, payload);
      } else {
        await postPortalResource('admin/users', payload);
      }

      const changedOwnPassword = Boolean(
        payload.id
        && payload.password
        && [currentUser?.profileId, currentUser?.id]
          .filter((id) => id !== undefined && id !== null)
          .some((id) => String(id) === String(payload.id))
      );
      if (changedOwnPassword) {
        setShowForm(false);
        setEditingUser(null);
        await logout();
        return;
      }

      await loadData();
      setShowForm(false);
      setEditingUser(null);
    } catch (requestError) {
      const errorKey = userErrorKey(requestError, 'admin.users.errors.save');
      setFormError(errorKey === 'admin.users.errors.save' && requestError?.message
        ? requestError.message
        : t(errorKey));
    }
  }

  async function toggleDisabled(user) {
    setActionError('');
    try {
      await patchPortalResource(`admin/users/${encodeURIComponent(user.id)}`, { disabled: !user.disabled });
      await loadData();
    } catch (requestError) {
      setActionError(userErrorKey(requestError, 'admin.users.errors.update'));
    }
  }

  async function deleteUser(user) {
    setActionError('');
    try {
      await deletePortalResource(`admin/users/${encodeURIComponent(user.id)}`);
      await loadData();
    } catch (requestError) {
      setActionError(userErrorKey(requestError, 'admin.users.errors.delete'));
    }
  }

  return (
    <section className="role-management-page">
      <div className="role-hero">
        <div>
          <p className="eyebrow">{t('admin.users.eyebrow')}</p>
          <h2>{t('admin.users.title')}</h2>
          <p>{t('admin.users.description')}</p>
        </div>
        <button className="primary-button" type="button" onClick={() => { setEditingUser(null); setShowForm(true); }}>
          <span aria-hidden="true">＋</span> {t('admin.users.create')}
        </button>
      </div>

      <UserStats users={users} t={t} numberFormatter={numberFormatter} />

      <div className="security-strip">
        <span>{t('admin.users.security.createdByAdmin')}</span>
        <span>{t('admin.users.security.disabledCannotLogin')}</span>
        <span>{t('admin.users.security.passwordsHidden')}</span>
        <span>{t('admin.users.security.lastAdminProtected')}</span>
      </div>

      <UserFilters filters={filters} setFilters={setFilters} roles={roles} t={t} />

      {actionError ? (
        <div className="role-action-error">
          <strong>{t('admin.common.actionFailed')}</strong>
          <span>{t(actionError)}</span>
          <button type="button" onClick={() => setActionError('')}>{t('admin.common.dismiss')}</button>
        </div>
      ) : null}

      <UserTable
        users={filteredUsers}
        roles={roles}
        loading={loading}
        error={error}
        onRetry={loadData}
        onEdit={(user) => { setFormError(''); setEditingUser(user); setShowForm(true); }}
        onDisable={toggleDisabled}
        onDelete={deleteUser}
        t={t}
        numberFormatter={numberFormatter}
        formatDate={formatDate}
      />

      {showForm ? (
        <AccountFormModal
          user={editingUser}
          roles={roles}
          clients={clients}
          events={events}
          error={formError}
          onClearError={() => setFormError('')}
          onClose={() => { setFormError(''); setShowForm(false); setEditingUser(null); }}
          onSave={saveUser}
          t={t}
        />
      ) : null}
    </section>
  );
}
