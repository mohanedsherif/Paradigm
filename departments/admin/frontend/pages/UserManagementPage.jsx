import { useEffect, useMemo, useState } from 'react';
import { deletePortalResource, getPortalResource, patchPortalResource, postPortalResource } from '@shared/services/api.js';

const roleLabels = {
  studio: 'Studio',
  studio_admin: 'Studio Admin',
  manager: 'Manager',
  marketing: 'Marketing',
  account_manager: 'Account Manager',
  account_manager_admin: 'Account Manager Admin',
  super_admin: 'Super Admin / IT'
};

const departments = [
  ['studio', 'Studio'],
  ['marketing', 'Marketing'],
  ['management', 'Management'],
  ['account_management', 'Account Management'],
  ['it', 'IT']
];

const departmentEmailDomains = {
  studio: 'paradigm.studio',
  marketing: 'paradigm.marketing',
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

function initialsFromName(name) {
  return String(name || 'User')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase() || 'U';
}

function usernameFromEmail(email) {
  return String(email || '').split('@')[0].toLowerCase().replace(/[^a-z0-9._-]/g, '.');
}

function slugFromNameParts(firstName, lastName) {
  return [firstName, lastName]
    .map((part) => String(part || '').trim().toLowerCase().replace(/[^a-z]/g, ''))
    .join('');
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

function UserStats({ users }) {
  const stats = [
    ['Total Accounts', users.length],
    ['Active Users', users.filter((user) => !user.disabled).length],
    ['Disabled Users', users.filter((user) => user.disabled).length],
    ['Super Admins', users.filter((user) => user.role === 'super_admin').length],
    ['Client-Scoped', users.filter((user) => user.assignedClientIds?.length).length]
  ];

  return (
    <section className="role-stats-grid" aria-label="User account summary">
      {stats.map(([label, value]) => (
        <article className="role-stat-card" key={label}>
          <span>{label}</span>
          <strong>{value}</strong>
        </article>
      ))}
    </section>
  );
}

function UserFilters({ filters, setFilters }) {
  return (
    <section className="role-toolbar user-toolbar">
      <label className="role-search">
        <span>Search accounts</span>
        <input
          type="search"
          value={filters.search}
          onChange={(event) => setFilters((current) => ({ ...current, search: event.target.value }))}
          placeholder="Search name, email, username, or role"
        />
      </label>
      <label>
        <span>Role</span>
        <select value={filters.role} onChange={(event) => setFilters((current) => ({ ...current, role: event.target.value }))}>
          <option>All roles</option>
          {Object.entries(roleLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </label>
      <label>
        <span>Department</span>
        <select value={filters.department} onChange={(event) => setFilters((current) => ({ ...current, department: event.target.value }))}>
          <option>All departments</option>
          {departments.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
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
    </section>
  );
}

function UserTable({ users, loading, error, onRetry, onEdit, onDisable, onDelete }) {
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
        <strong>Unable to load accounts</strong>
        <p>{error}</p>
        <button className="secondary-button" type="button" onClick={onRetry}>Retry</button>
      </div>
    );
  }

  if (!users.length) {
    return (
      <div className="role-empty-state">
        <strong>No accounts found</strong>
        <p>Try clearing filters or create a new client/team account.</p>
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
            <th>User</th>
            <th>Email</th>
            <th>Role</th>
            <th>Department</th>
            <th>Client Access</th>
            <th>Status</th>
            <th>Created</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {users.map((user) => (
            <tr key={user.id}>
              <td>
                <div className="user-cell">
                  <span>{user.initials || initialsFromName(user.name)}</span>
                  <div>
                    <strong>{user.name}</strong>
                    <code>{user.username}</code>
                  </div>
                </div>
              </td>
              <td><span className="table-ellipsis">{user.email}</span></td>
              <td><span className="table-wrap">{roleLabels[user.role] || user.role}</span></td>
              <td><span className="table-wrap">{departments.find(([key]) => key === user.department)?.[1] || user.department}</span></td>
              <td><span className="table-wrap">{user.assignedClientIds?.length || 0} clients / {user.assignedEventIds?.length || 0} events</span></td>
              <td><span className={`role-status ${user.disabled ? 'role-status--disabled' : ''}`}>{user.disabled ? 'disabled' : 'active'}</span></td>
              <td>{String(user.created_at || '').slice(0, 10)}</td>
              <td>
                <div className="role-actions">
                  <button type="button" onClick={() => onEdit(user)}>Edit</button>
                  <button type="button" onClick={() => onDisable(user)}>{user.disabled ? 'Enable' : 'Disable'}</button>
                  <button type="button" disabled={user.role === 'super_admin'} onClick={() => onDelete(user)}>
                    {user.role === 'super_admin' ? 'Protected' : 'Delete'}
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

function AccountFormModal({ user, roles, clients, events, onClose, onSave }) {
  const editing = Boolean(user);
  const [form, setForm] = useState(user ? { ...createEmptyForm(), ...user, ...splitName(user.name), password: '' } : createEmptyForm());
  const [emailTouched, setEmailTouched] = useState(editing);
  const [usernameTouched, setUsernameTouched] = useState(editing);
  const roleOptions = useMemo(() => Object.keys(roles).length ? Object.keys(roles) : Object.keys(roleLabels), [roles]);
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
        if (value === 'marketing') next.department = 'marketing';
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

  return (
    <div className="role-modal-backdrop" onClick={onClose}>
      <form
        className="role-modal account-modal"
        onClick={(event) => event.stopPropagation()}
        onSubmit={(event) => {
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
          onSave(payload);
        }}
      >
        <header>
          <div>
            <p className="eyebrow">{editing ? 'Edit Account' : 'Create Account'}</p>
            <h2>{editing ? fullName || user.name : 'New client or team account'}</h2>
          </div>
          <button className="icon-button" type="button" aria-label="Close account form" onClick={onClose}>x</button>
        </header>

        <div className="role-form-grid">
          <label><span>First Name</span><input value={form.firstName} onChange={(event) => updateField('firstName', event.target.value)} required /></label>
          <label><span>Last Name</span><input value={form.lastName} onChange={(event) => updateField('lastName', event.target.value)} required /></label>
          <label>
            <span>Email</span>
            <input type="email" value={form.email} onChange={(event) => updateField('email', event.target.value)} required />
          </label>
          <label>
            <span>Username</span>
            <input value={form.username} onChange={(event) => updateField('username', event.target.value)} required />
          </label>
          <label><span>{editing ? 'New Password' : 'Temporary Password'}</span><input type="text" value={form.password} onChange={(event) => updateField('password', event.target.value)} placeholder={editing ? 'Leave blank to keep current password' : 'changeme123'} /></label>
          <label>
            <span>Role</span>
            <select value={form.role} onChange={(event) => updateField('role', event.target.value)}>
              {roleOptions.map((role) => <option key={role} value={role}>{roleLabels[role] || roles[role]?.label || role}</option>)}
            </select>
          </label>
          <label>
            <span>Department</span>
            <select value={form.department} onChange={(event) => updateField('department', event.target.value)}>
              {departments.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>
          <label><span>Initials</span><input value={form.initials} onChange={(event) => updateField('initials', event.target.value.toUpperCase())} maxLength={3} /></label>
          <label className="role-toggle"><input type="checkbox" checked={form.disabled} onChange={(event) => updateField('disabled', event.target.checked)} /><span>Account disabled</span></label>
        </div>

        {needsClientScope ? (
          <section className="account-scope-grid">
            <div>
              <h3>Client access</h3>
              {clients.length ? clients.map((client) => (
                <label key={client.id}>
                  <input type="checkbox" checked={form.assignedClientIds.includes(client.id)} onChange={() => toggleArray('assignedClientIds', client.id)} />
                  <span>{client.name}</span>
                </label>
              )) : <p className="scope-empty-copy">Restart backend to load client options, or save without scoped clients.</p>}
            </div>
            <div>
              <h3>Event access</h3>
              {events.length ? events.map((event) => (
                <label key={event.id}>
                  <input type="checkbox" checked={form.assignedEventIds.includes(event.id)} onChange={() => toggleArray('assignedEventIds', event.id)} />
                  <span>{event.name}</span>
                </label>
              )) : <p className="scope-empty-copy">Restart backend to load event options, or save without scoped events.</p>}
            </div>
          </section>
        ) : null}

        <div className="security-note">
          <strong>Security note</strong>
          <p>Created accounts can sign in immediately. Disable an account to block login without deleting audit history.</p>
        </div>

        <footer>
          <button className="secondary-button" type="button" onClick={onClose}>Cancel</button>
          <button className="primary-button" type="submit">{editing ? 'Save account' : 'Create account'}</button>
        </footer>
      </form>
    </div>
  );
}

export function UserManagementPage() {
  const [users, setUsers] = useState([]);
  const [roles, setRoles] = useState({});
  const [clients, setClients] = useState([]);
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [editingUser, setEditingUser] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [filters, setFilters] = useState({
    search: '',
    role: 'All roles',
    department: 'All departments',
    status: 'All statuses'
  });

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
    } catch (requestError) {
      setError(requestError.message);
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
      const matchesSearch = !search || [user.name, user.email, user.username, user.role].join(' ').toLowerCase().includes(search);
      const matchesRole = filters.role === 'All roles' || user.role === filters.role;
      const matchesDepartment = filters.department === 'All departments' || user.department === filters.department;
      const status = user.disabled ? 'disabled' : 'active';
      const matchesStatus = filters.status === 'All statuses' || filters.status === status;
      return matchesSearch && matchesRole && matchesDepartment && matchesStatus;
    });
  }, [filters, users]);

  async function saveUser(payload) {
    setActionError('');
    try {
      if (payload.id) {
        await patchPortalResource(`admin/users/${encodeURIComponent(payload.id)}`, payload);
      } else {
        await postPortalResource('admin/users', payload);
      }
      await loadData();
      setShowForm(false);
      setEditingUser(null);
    } catch (requestError) {
      setActionError(requestError.message);
    }
  }

  async function toggleDisabled(user) {
    setActionError('');
    try {
      await patchPortalResource(`admin/users/${encodeURIComponent(user.id)}`, { disabled: !user.disabled });
      await loadData();
    } catch (requestError) {
      setActionError(requestError.message);
    }
  }

  async function deleteUser(user) {
    setActionError('');
    try {
      await deletePortalResource(`admin/users/${encodeURIComponent(user.id)}`);
      await loadData();
    } catch (requestError) {
      setActionError(requestError.message);
    }
  }

  return (
    <section className="role-management-page">
      <div className="role-hero">
        <div>
          <p className="eyebrow">Super Admin Controls</p>
          <h2>User Management</h2>
          <p>Create client, department, and IT accounts with role-based portal access.</p>
        </div>
        <button className="primary-button" type="button" onClick={() => { setEditingUser(null); setShowForm(true); }}>
          + Create Account
        </button>
      </div>

      <UserStats users={users} />

      <div className="security-strip">
        <span>Super Admin creates all accounts</span>
        <span>Disabled users cannot log in</span>
        <span>Passwords are never shown in tables</span>
        <span>Last Super Admin is protected</span>
      </div>

      <UserFilters filters={filters} setFilters={setFilters} />

      {actionError ? (
        <div className="role-action-error">
          <strong>Action failed</strong>
          <span>{actionError}</span>
          <button type="button" onClick={() => setActionError('')}>Dismiss</button>
        </div>
      ) : null}

      <UserTable
        users={filteredUsers}
        loading={loading}
        error={error}
        onRetry={loadData}
        onEdit={(user) => { setEditingUser(user); setShowForm(true); }}
        onDisable={toggleDisabled}
        onDelete={deleteUser}
      />

      {showForm ? (
        <AccountFormModal
          user={editingUser}
          roles={roles}
          clients={clients}
          events={events}
          onClose={() => { setShowForm(false); setEditingUser(null); }}
          onSave={saveUser}
        />
      ) : null}
    </section>
  );
}
