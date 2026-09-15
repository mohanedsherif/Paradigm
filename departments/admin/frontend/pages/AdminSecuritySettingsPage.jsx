import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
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

function useSetting(endpoint, emptyValue, savedMessage) {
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
      setMessage(savedMessage);
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  useEffect(() => { load(); }, [endpoint]);
  return { value, setValue, loading, error, setError, message, setMessage, save };
}

export function TwoFactorSettingsPage() {
  const { t } = useTranslation();
  const setting = useSetting('admin/2fa', { enabled: false, mode: 'email', requiredRoles: ['super_admin'], codeTtlMinutes: 10, issuerName: 'Paradigm' }, t('admin.security.common.saved'));
  const form = setting.value;
  if (setting.loading) return <LoadingState label={t('admin.security.twoFactor.loading')} />;
  if (setting.error && !form) return <EmptyState title={t('admin.security.twoFactor.loadErrorTitle')} message={setting.error} />;

  function toggleRole(role) {
    const nextRoles = form.requiredRoles?.includes(role)
      ? form.requiredRoles.filter((item) => item !== role)
      : [...(form.requiredRoles || []), role];
    setting.setValue({ ...form, requiredRoles: nextRoles });
  }

  return (
    <SettingsPage title={t('admin.security.twoFactor.title')} eyebrow={t('admin.security.twoFactor.eyebrow')}>
      <form className="portal-panel admin-task-form" onSubmit={(event) => { event.preventDefault(); setting.save(form); }}>
        <div className="security-strip"><span>{t('admin.security.twoFactor.strip.emailDelivery')}</span><span>{t('admin.security.twoFactor.strip.sender')}</span><span>{t('admin.security.twoFactor.strip.roleEnforcement')}</span></div>
        <div className="role-form-grid">
          <Toggle label={t('admin.security.twoFactor.requireLabel')} checked={Boolean(form.enabled)} onChange={(enabled) => setting.setValue({ ...form, enabled })} />
          <Field label={t('admin.security.twoFactor.issuerName')}><input value={form.issuerName || ''} onChange={(event) => setting.setValue({ ...form, issuerName: event.target.value })} /></Field>
          <Field label={t('admin.security.twoFactor.codeExpiry')}><input type="number" min="1" max="60" value={form.codeTtlMinutes || 10} onChange={(event) => setting.setValue({ ...form, codeTtlMinutes: Number(event.target.value) })} /></Field>
        </div>
        <section className="security-note">
          <strong>{t('admin.security.common.requiredRoles')}</strong>
          <div className="admin-settings-check-grid">
            {roles.map((role) => <Toggle key={role} label={t(`admin.enums.roles.${role}`)} checked={form.requiredRoles?.includes(role)} onChange={() => toggleRole(role)} />)}
          </div>
        </section>
        <div className="admin-task-form__footer"><button className="primary-button" type="submit">{t('admin.security.twoFactor.save')}</button>{setting.message ? <p className="admin-task-feedback admin-task-feedback--success">{setting.message}</p> : null}{setting.error ? <p className="admin-task-feedback admin-task-feedback--error">{setting.error}</p> : null}</div>
      </form>
    </SettingsPage>
  );
}

export function PasswordPolicyPage() {
  const { t } = useTranslation();
  const setting = useSetting('admin/password-policy', {}, t('admin.security.common.saved'));
  const form = setting.value;
  if (setting.loading) return <LoadingState label={t('admin.security.passwordPolicy.loading')} />;

  return (
    <SettingsPage title={t('admin.security.passwordPolicy.title')} eyebrow={t('admin.security.passwordPolicy.eyebrow')}>
      <form className="portal-panel admin-task-form" onSubmit={(event) => { event.preventDefault(); setting.save(form); }}>
        <div className="role-form-grid">
          <Field label={t('admin.security.passwordPolicy.minLength')}><input type="number" min="8" max="64" value={form.minLength || 10} onChange={(event) => setting.setValue({ ...form, minLength: Number(event.target.value) })} /></Field>
          <Field label={t('admin.security.passwordPolicy.tempExpiry')}><input type="number" min="1" max="90" value={form.temporaryPasswordExpiryDays || 7} onChange={(event) => setting.setValue({ ...form, temporaryPasswordExpiryDays: Number(event.target.value) })} /></Field>
          <Field label={t('admin.security.passwordPolicy.historyCount')}><input type="number" min="0" max="24" value={form.historyCount || 0} onChange={(event) => setting.setValue({ ...form, historyCount: Number(event.target.value) })} /></Field>
          <Toggle label={t('admin.security.passwordPolicy.requireUppercase')} checked={Boolean(form.requireUppercase)} onChange={(value) => setting.setValue({ ...form, requireUppercase: value })} />
          <Toggle label={t('admin.security.passwordPolicy.requireLowercase')} checked={Boolean(form.requireLowercase)} onChange={(value) => setting.setValue({ ...form, requireLowercase: value })} />
          <Toggle label={t('admin.security.passwordPolicy.requireNumber')} checked={Boolean(form.requireNumber)} onChange={(value) => setting.setValue({ ...form, requireNumber: value })} />
          <Toggle label={t('admin.security.passwordPolicy.requireSymbol')} checked={Boolean(form.requireSymbol)} onChange={(value) => setting.setValue({ ...form, requireSymbol: value })} />
          <Toggle label={t('admin.security.passwordPolicy.preventEmailParts')} checked={Boolean(form.preventEmailParts)} onChange={(value) => setting.setValue({ ...form, preventEmailParts: value })} />
        </div>
        <div className="admin-task-form__footer"><button className="primary-button" type="submit">{t('admin.security.passwordPolicy.save')}</button>{setting.message ? <p className="admin-task-feedback admin-task-feedback--success">{setting.message}</p> : null}{setting.error ? <p className="admin-task-feedback admin-task-feedback--error">{setting.error}</p> : null}</div>
      </form>
    </SettingsPage>
  );
}

export function NotificationSettingsPage() {
  const { t } = useTranslation();
  const setting = useSetting('admin/notifications', {}, t('admin.security.common.saved'));
  const form = setting.value;
  if (setting.loading) return <LoadingState label={t('admin.security.notifications.loading')} />;

  return (
    <SettingsPage title={t('admin.security.notifications.title')} eyebrow={t('admin.security.notifications.eyebrow')}>
      <form className="portal-panel admin-task-form" onSubmit={(event) => { event.preventDefault(); setting.save(form); }}>
        <div className="role-form-grid">
          {['inAppEnabled', 'emailEnabled', 'taskAssignments', 'announcements', 'securityAlerts', 'dailyDigest'].map((key) => (
            <Toggle key={key} label={t(`admin.security.notifications.fields.${key}`)} checked={Boolean(form[key])} onChange={(value) => setting.setValue({ ...form, [key]: value })} />
          ))}
          <Field label={t('admin.security.notifications.digestHour')}><input type="number" min="0" max="23" value={form.digestHour || 9} onChange={(event) => setting.setValue({ ...form, digestHour: Number(event.target.value) })} /></Field>
        </div>
        <div className="admin-task-form__footer"><button className="primary-button" type="submit">{t('admin.security.notifications.save')}</button>{setting.message ? <p className="admin-task-feedback admin-task-feedback--success">{setting.message}</p> : null}{setting.error ? <p className="admin-task-feedback admin-task-feedback--error">{setting.error}</p> : null}</div>
      </form>
    </SettingsPage>
  );
}

export function EmailTemplatesPage() {
  const { t } = useTranslation();
  const setting = useSetting('admin/email-templates', { templates: [] });
  const [selectedId, setSelectedId] = useState('');
  const [testTo, setTestTo] = useState('');
  const [busyAction, setBusyAction] = useState('');
  const selected = useMemo(() => setting.value.templates?.find((template) => template.id === selectedId) || setting.value.templates?.[0], [selectedId, setting.value.templates]);
  const [draft, setDraft] = useState(null);

  useEffect(() => { if (selected) setDraft(selected); }, [selected?.id]);
  if (setting.loading) return <LoadingState label={t('admin.security.emailTemplates.loading')} />;
  if (!draft) return <EmptyState title={t('admin.security.emailTemplates.emptyTitle')} message={t('admin.security.emailTemplates.emptyMessage')} />;

  async function save(event) {
    event.preventDefault();
    setBusyAction('save');
    setting.setMessage('');
    setting.setError('');
    try {
      const response = await patchPortalResource(`admin/email-templates/${encodeURIComponent(draft.id)}`, draft);
      setting.setValue(response.data);
      setting.setMessage(t('admin.security.emailTemplates.saved'));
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
      setting.setMessage(t('admin.security.emailTemplates.testQueued'));
    } catch (requestError) {
      setting.setError(requestError.message);
    } finally {
      setBusyAction('');
    }
  }

  return (
    <SettingsPage title={t('admin.security.emailTemplates.title')} eyebrow={t('admin.security.emailTemplates.eyebrow')}>
      <form className="portal-panel admin-task-form admin-email-template-form" onSubmit={save}>
        <div className="role-form-grid">
          <Field label={t('admin.security.emailTemplates.template')}><select value={draft.id} onChange={(event) => setSelectedId(event.target.value)}>{(setting.value.templates || []).map((template) => <option key={template.id} value={template.id}>{template.name}</option>)}</select></Field>
          <Field label={t('admin.security.emailTemplates.name')}><input value={draft.name || ''} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></Field>
          <Field label={t('admin.security.emailTemplates.subject')}><input value={draft.subject || ''} onChange={(event) => setDraft({ ...draft, subject: event.target.value })} /></Field>
          <Field label={t('admin.security.emailTemplates.testRecipient')}><input type="email" value={testTo} onChange={(event) => setTestTo(event.target.value)} placeholder={t('admin.security.emailTemplates.testRecipientPlaceholder')} /></Field>
        </div>
        <div className="admin-email-template-form__editors">
          <Field label={t('admin.security.emailTemplates.htmlBody')}><textarea rows="10" value={draft.html || ''} onChange={(event) => setDraft({ ...draft, html: event.target.value })} dir="ltr" spellCheck="false" /></Field>
          <Field label={t('admin.security.emailTemplates.textBody')}><textarea rows="8" value={draft.text || ''} onChange={(event) => setDraft({ ...draft, text: event.target.value })} dir="ltr" spellCheck="false" /></Field>
        </div>
        <div className="security-note"><strong>{t('admin.security.emailTemplates.variables')}</strong><p>{'{{name}}, {{code}}, {{ttlMinutes}}, {{taskTitle}}, {{taskDescription}}, {{assigneeName}}, {{actorName}}, {{modeLabel}}'}</p></div>
        <div className="admin-task-form__footer">
          <button className="primary-button" type="submit" disabled={Boolean(busyAction)}>{busyAction === 'save' ? t('admin.security.emailTemplates.saving') : t('admin.security.emailTemplates.save')}</button>
          <button className="secondary-button" type="button" disabled={Boolean(busyAction)} onClick={sendTest}>{busyAction === 'test' ? t('admin.security.emailTemplates.sending') : t('admin.security.emailTemplates.sendTest')}</button>
          {setting.message ? <p className="admin-task-feedback admin-task-feedback--success">{setting.message}</p> : null}
          {setting.error ? <p className="admin-task-feedback admin-task-feedback--error">{setting.error}</p> : null}
        </div>
      </form>
    </SettingsPage>
  );
}
