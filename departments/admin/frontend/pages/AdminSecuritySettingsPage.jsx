import { useEffect, useMemo, useState } from 'react';
import { getPortalResource, patchPortalResource, postPortalResource } from '@shared/services/api.js';
import { EmptyState } from '@shared/components/shared/EmptyState.jsx';
import { LoadingState } from '@shared/components/shared/LoadingState.jsx';

const roles = ['super_admin', 'studio_admin', 'manager', 'account_manager_admin', 'studio', 'account_manager'];

function Field({ label, children }) {
  return <label><span>{label}</span>{children}</label>;
}

function Toggle({ label, checked, onChange }) {
  return <label className="role-toggle"><input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} /><span>{label}</span></label>;
}

function SettingsPage({ title, eyebrow, children }) {
  return (
    <section className="role-management-page admin-settings-page">
      <div className="role-hero">
        <div>
          <p className="eyebrow">{eyebrow}</p>
          <h2>{title}</h2>
        </div>
      </div>
      {children}
    </section>
  );
}

function useSetting(endpoint, emptyValue) {
  const [value, setValue] = useState(emptyValue);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  async function load() {
    setLoading(true);
    setError('');
    try {
      const response = await getPortalResource(endpoint, { forceRefresh: true });
      setValue(response.data || emptyValue);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }

  async function save(nextValue) {
    setMessage('');
    setError('');
    try {
      const response = await patchPortalResource(endpoint, nextValue);
      setValue(response.data || nextValue);
      setMessage('Saved successfully.');
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  useEffect(() => { load(); }, [endpoint]);
  return { value, setValue, loading, error, setError, message, setMessage, save };
}

export function TwoFactorSettingsPage() {
  const setting = useSetting('admin/2fa', { enabled: false, mode: 'email', requiredRoles: ['super_admin'], codeTtlMinutes: 10, issuerName: 'Paradigm' });
  const form = setting.value;
  if (setting.loading) return <LoadingState label="Loading 2FA settings" />;
  if (setting.error && !form) return <EmptyState title="Unable to load 2FA settings" message={setting.error} />;

  function toggleRole(role) {
    const nextRoles = form.requiredRoles?.includes(role)
      ? form.requiredRoles.filter((item) => item !== role)
      : [...(form.requiredRoles || []), role];
    setting.setValue({ ...form, requiredRoles: nextRoles });
  }

  return (
    <SettingsPage title="2FA Settings" eyebrow="Email verification">
      <form className="portal-panel admin-task-form" onSubmit={(event) => { event.preventDefault(); setting.save(form); }}>
        <div className="security-strip"><span>Email code delivery</span><span>Microsoft Graph sender</span><span>Role-based enforcement</span></div>
        <div className="role-form-grid">
          <Toggle label="Require two-factor verification" checked={Boolean(form.enabled)} onChange={(enabled) => setting.setValue({ ...form, enabled })} />
          <Field label="Issuer name"><input value={form.issuerName || ''} onChange={(event) => setting.setValue({ ...form, issuerName: event.target.value })} /></Field>
          <Field label="Code expiry minutes"><input type="number" min="1" max="60" value={form.codeTtlMinutes || 10} onChange={(event) => setting.setValue({ ...form, codeTtlMinutes: Number(event.target.value) })} /></Field>
        </div>
        <section className="security-note">
          <strong>Required roles</strong>
          <div className="admin-settings-check-grid">
            {roles.map((role) => <Toggle key={role} label={role.replaceAll('_', ' ')} checked={form.requiredRoles?.includes(role)} onChange={() => toggleRole(role)} />)}
          </div>
        </section>
        <div className="admin-task-form__footer"><button className="primary-button" type="submit">Save 2FA settings</button>{setting.message ? <p className="admin-task-feedback admin-task-feedback--success">{setting.message}</p> : null}{setting.error ? <p className="admin-task-feedback admin-task-feedback--error">{setting.error}</p> : null}</div>
      </form>
    </SettingsPage>
  );
}

export function PasswordPolicyPage() {
  const setting = useSetting('admin/password-policy', {});
  const form = setting.value;
  if (setting.loading) return <LoadingState label="Loading password policy" />;

  return (
    <SettingsPage title="Password Policy" eyebrow="Account security">
      <form className="portal-panel admin-task-form" onSubmit={(event) => { event.preventDefault(); setting.save(form); }}>
        <div className="role-form-grid">
          <Field label="Minimum length"><input type="number" min="8" max="64" value={form.minLength || 10} onChange={(event) => setting.setValue({ ...form, minLength: Number(event.target.value) })} /></Field>
          <Field label="Temporary password expiry days"><input type="number" min="1" max="90" value={form.temporaryPasswordExpiryDays || 7} onChange={(event) => setting.setValue({ ...form, temporaryPasswordExpiryDays: Number(event.target.value) })} /></Field>
          <Field label="Password history count"><input type="number" min="0" max="24" value={form.historyCount || 0} onChange={(event) => setting.setValue({ ...form, historyCount: Number(event.target.value) })} /></Field>
          <Toggle label="Require uppercase letter" checked={Boolean(form.requireUppercase)} onChange={(value) => setting.setValue({ ...form, requireUppercase: value })} />
          <Toggle label="Require lowercase letter" checked={Boolean(form.requireLowercase)} onChange={(value) => setting.setValue({ ...form, requireLowercase: value })} />
          <Toggle label="Require number" checked={Boolean(form.requireNumber)} onChange={(value) => setting.setValue({ ...form, requireNumber: value })} />
          <Toggle label="Require symbol" checked={Boolean(form.requireSymbol)} onChange={(value) => setting.setValue({ ...form, requireSymbol: value })} />
          <Toggle label="Block email username in password" checked={Boolean(form.preventEmailParts)} onChange={(value) => setting.setValue({ ...form, preventEmailParts: value })} />
        </div>
        <div className="admin-task-form__footer"><button className="primary-button" type="submit">Save password policy</button>{setting.message ? <p className="admin-task-feedback admin-task-feedback--success">{setting.message}</p> : null}{setting.error ? <p className="admin-task-feedback admin-task-feedback--error">{setting.error}</p> : null}</div>
      </form>
    </SettingsPage>
  );
}

export function NotificationSettingsPage() {
  const setting = useSetting('admin/notifications', {});
  const form = setting.value;
  if (setting.loading) return <LoadingState label="Loading notification settings" />;

  return (
    <SettingsPage title="Notification Settings" eyebrow="Delivery rules">
      <form className="portal-panel admin-task-form" onSubmit={(event) => { event.preventDefault(); setting.save(form); }}>
        <div className="role-form-grid">
          {['inAppEnabled', 'emailEnabled', 'taskAssignments', 'announcements', 'securityAlerts', 'dailyDigest'].map((key) => (
            <Toggle key={key} label={key.replaceAll(/([A-Z])/g, ' $1')} checked={Boolean(form[key])} onChange={(value) => setting.setValue({ ...form, [key]: value })} />
          ))}
          <Field label="Digest hour"><input type="number" min="0" max="23" value={form.digestHour || 9} onChange={(event) => setting.setValue({ ...form, digestHour: Number(event.target.value) })} /></Field>
        </div>
        <div className="admin-task-form__footer"><button className="primary-button" type="submit">Save notification settings</button>{setting.message ? <p className="admin-task-feedback admin-task-feedback--success">{setting.message}</p> : null}{setting.error ? <p className="admin-task-feedback admin-task-feedback--error">{setting.error}</p> : null}</div>
      </form>
    </SettingsPage>
  );
}

export function EmailTemplatesPage() {
  const setting = useSetting('admin/email-templates', { templates: [] });
  const [selectedId, setSelectedId] = useState('');
  const [testTo, setTestTo] = useState('');
  const [busyAction, setBusyAction] = useState('');
  const selected = useMemo(() => setting.value.templates?.find((template) => template.id === selectedId) || setting.value.templates?.[0], [selectedId, setting.value.templates]);
  const [draft, setDraft] = useState(null);

  useEffect(() => { if (selected) setDraft(selected); }, [selected?.id]);
  if (setting.loading) return <LoadingState label="Loading email templates" />;
  if (!draft) return <EmptyState title="No email templates" message="Create a template from the backend defaults first." />;

  async function save(event) {
    event.preventDefault();
    setBusyAction('save');
    setting.setMessage('');
    setting.setError('');
    try {
      const response = await patchPortalResource(`admin/email-templates/${encodeURIComponent(draft.id)}`, draft);
      setting.setValue(response.data);
      setting.setMessage('Template saved.');
    } catch (requestError) {
      setting.setError(requestError.message);
    } finally {
      setBusyAction('');
    }
  }

  async function sendTest() {
    setBusyAction('test');
    setting.setMessage('');
    setting.setError('');
    try {
      await postPortalResource(`admin/email-templates/${encodeURIComponent(draft.id)}/test`, { to: testTo });
      setting.setMessage('Test email queued.');
    } catch (requestError) {
      setting.setError(requestError.message);
    } finally {
      setBusyAction('');
    }
  }

  return (
    <SettingsPage title="Email Templates" eyebrow="Microsoft email">
      <form className="portal-panel admin-task-form admin-email-template-form" onSubmit={save}>
        <div className="role-form-grid">
          <Field label="Template"><select value={draft.id} onChange={(event) => setSelectedId(event.target.value)}>{(setting.value.templates || []).map((template) => <option key={template.id} value={template.id}>{template.name}</option>)}</select></Field>
          <Field label="Name"><input value={draft.name || ''} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></Field>
          <Field label="Subject"><input value={draft.subject || ''} onChange={(event) => setDraft({ ...draft, subject: event.target.value })} /></Field>
          <Field label="Test recipient"><input type="email" value={testTo} onChange={(event) => setTestTo(event.target.value)} placeholder="Leave blank to send to yourself" /></Field>
        </div>
        <div className="admin-email-template-form__editors">
          <Field label="HTML body"><textarea rows="10" value={draft.html || ''} onChange={(event) => setDraft({ ...draft, html: event.target.value })} dir="ltr" spellCheck="false" /></Field>
          <Field label="Text body"><textarea rows="8" value={draft.text || ''} onChange={(event) => setDraft({ ...draft, text: event.target.value })} dir="ltr" spellCheck="false" /></Field>
        </div>
        <div className="security-note"><strong>Variables</strong><p>{'{{name}}, {{code}}, {{ttlMinutes}}, {{taskTitle}}, {{taskDescription}}, {{assigneeName}}, {{actorName}}, {{modeLabel}}'}</p></div>
        <div className="admin-task-form__footer">
          <button className="primary-button" type="submit" disabled={Boolean(busyAction)}>{busyAction === 'save' ? 'Saving...' : 'Save template'}</button>
          <button className="secondary-button" type="button" disabled={Boolean(busyAction)} onClick={sendTest}>{busyAction === 'test' ? 'Sending...' : 'Send test email'}</button>
          {setting.message ? <p className="admin-task-feedback admin-task-feedback--success">{setting.message}</p> : null}
          {setting.error ? <p className="admin-task-feedback admin-task-feedback--error">{setting.error}</p> : null}
        </div>
      </form>
    </SettingsPage>
  );
}
