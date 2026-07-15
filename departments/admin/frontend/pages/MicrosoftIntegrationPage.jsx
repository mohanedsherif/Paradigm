import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getPortalResource, patchPortalResource } from '@shared/services/api.js';
import { EmptyState } from '@shared/components/shared/EmptyState.jsx';
import { LoadingState } from '@shared/components/shared/LoadingState.jsx';

function createEmptyForm() {
  return {
    clientId: '',
    tenantId: '',
    clientSecret: '',
    redirectUri: '',
    graphBaseUrl: 'https://graph.microsoft.com/v1.0',
    scopes: 'Files.ReadWrite.All offline_access User.Read',
    mailSender: ''
  };
}

const missingFieldKeys = {
  'Azure Client ID': 'clientId',
  'Azure Tenant ID': 'tenantId',
  'Client Secret': 'clientSecret',
  'Redirect URI': 'redirectUri',
  'Graph Base URL': 'graphBaseUrl',
  'Delegated Scopes': 'scopes',
  'Mail Sender': 'mailSender'
};

export function MicrosoftIntegrationPage() {
  const { t, i18n } = useTranslation();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [settings, setSettings] = useState(null);
  const [form, setForm] = useState(createEmptyForm());
  const listFormatter = useMemo(() => new Intl.ListFormat(i18n.resolvedLanguage || i18n.language, {
    style: 'long',
    type: 'conjunction'
  }), [i18n.language, i18n.resolvedLanguage]);

  useEffect(() => {
    load();
  }, []);

  async function load() {
    setLoading(true);
    setError('');

    try {
      const response = await getPortalResource('admin/integrations/microsoft');
      const next = response.data || {};
      setSettings(next);
      setForm({
        clientId: next.clientId || '',
        tenantId: next.tenantId || '',
        clientSecret: '',
        redirectUri: next.redirectUri || '',
        graphBaseUrl: next.graphBaseUrl || 'https://graph.microsoft.com/v1.0',
        scopes: next.scopes || 'Files.ReadWrite.All offline_access User.Read',
        mailSender: next.mailSender || ''
      });
    } catch (_requestError) {
      setError('admin.microsoft.errors.load');
    } finally {
      setLoading(false);
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setSaving(true);
    setError('');
    setMessage('');

    try {
      const payload = {
        clientId: form.clientId,
        tenantId: form.tenantId,
        redirectUri: form.redirectUri,
        graphBaseUrl: form.graphBaseUrl,
        scopes: form.scopes,
        mailSender: form.mailSender
      };

      if (form.clientSecret.trim()) {
        payload.clientSecret = form.clientSecret;
      }

      const response = await patchPortalResource('admin/integrations/microsoft', payload);
      const next = response.data || {};
      setSettings(next);
      setForm((current) => ({ ...current, clientSecret: '' }));
      setMessage('admin.microsoft.saved');
    } catch (_requestError) {
      setError('admin.microsoft.errors.save');
    } finally {
      setSaving(false);
    }
  }

  const checks = useMemo(() => ([
    [t('admin.microsoft.checks.oneDrive'), t(settings?.readyForOneDrive ? 'admin.microsoft.status.ready' : 'admin.microsoft.status.needsSetup')],
    [t('admin.microsoft.checks.taskEmail'), t(settings?.readyForMail ? 'admin.microsoft.status.ready' : 'admin.microsoft.status.needsSetup')],
    [t('admin.microsoft.checks.clientSecret'), t(settings?.hasClientSecret ? 'admin.microsoft.status.saved' : 'admin.microsoft.status.missing')]
  ]), [settings, t]);

  const missingFields = useMemo(() => listFormatter.format((settings?.missing || []).map((field) => {
    const key = missingFieldKeys[field];
    return key ? t(`admin.microsoft.missingFieldNames.${key}`) : field;
  })), [listFormatter, settings?.missing, t]);

  if (loading) return <LoadingState label={t('admin.microsoft.loading')} />;
  if (error && !settings) return <EmptyState title={t('admin.microsoft.loadError')} message={t(error)} />;

  return (
    <section className="portal-page microsoft-integration-page">
      <div className="portal-page__intro portal-page__intro--glass">
        <p className="eyebrow">{t('admin.microsoft.eyebrow')}</p>
        <h2>{t('admin.microsoft.title')}</h2>
      </div>

      <section className="role-stats-grid" aria-label={t('admin.microsoft.summary')}>
        {checks.map(([label, value]) => (
          <article className="role-stat-card" key={label}>
            <span>{label}</span>
            <strong>{value}</strong>
          </article>
        ))}
      </section>

      <section className="security-strip">
        <span>{t('admin.microsoft.guidance.website')}</span>
        <span>{t('admin.microsoft.guidance.database')}</span>
        <span>{t('admin.microsoft.guidance.email')}</span>
      </section>

      {settings?.missing?.length ? (
        <section className="security-note">
          <strong>{t('admin.microsoft.missingFields')}</strong>
          <p>{missingFields}</p>
        </section>
      ) : null}

      <form className="portal-panel admin-task-form" onSubmit={handleSubmit}>
        <div className="portal-section-heading">
          <div>
            <p className="eyebrow">{t('admin.microsoft.form.eyebrow')}</p>
            <h3>{t('admin.microsoft.form.title')}</h3>
          </div>
        </div>

        <div className="role-form-grid">
          <label>
            <span>{t('admin.microsoft.form.clientId')}</span>
            <input value={form.clientId} onChange={(event) => setForm((current) => ({ ...current, clientId: event.target.value }))} dir="ltr" />
          </label>
          <label>
            <span>{t('admin.microsoft.form.tenantId')}</span>
            <input value={form.tenantId} onChange={(event) => setForm((current) => ({ ...current, tenantId: event.target.value }))} dir="ltr" />
          </label>
          <label>
            <span>{t('admin.microsoft.form.clientSecret')}</span>
            <input
              type="password"
              value={form.clientSecret}
              onChange={(event) => setForm((current) => ({ ...current, clientSecret: event.target.value }))}
              placeholder={t(settings?.hasClientSecret ? 'admin.microsoft.form.secretSavedPlaceholder' : 'admin.microsoft.form.secretPlaceholder')}
              dir="ltr"
            />
          </label>
          <label>
            <span>{t('admin.microsoft.form.mailSender')}</span>
            <input value={form.mailSender} onChange={(event) => setForm((current) => ({ ...current, mailSender: event.target.value }))} placeholder="admin@paradigm.it" dir="ltr" />
          </label>
          <label>
            <span>{t('admin.microsoft.form.redirectUri')}</span>
            <input value={form.redirectUri} onChange={(event) => setForm((current) => ({ ...current, redirectUri: event.target.value }))} placeholder="http://localhost:3002/api/integrations/onedrive/callback" dir="ltr" />
          </label>
          <label>
            <span>{t('admin.microsoft.form.graphBaseUrl')}</span>
            <input value={form.graphBaseUrl} onChange={(event) => setForm((current) => ({ ...current, graphBaseUrl: event.target.value }))} dir="ltr" />
          </label>
          <label className="microsoft-integration-page__scopes">
            <span>{t('admin.microsoft.form.scopes')}</span>
            <input value={form.scopes} onChange={(event) => setForm((current) => ({ ...current, scopes: event.target.value }))} dir="ltr" />
          </label>
        </div>

        <div className="admin-task-form__footer">
          <button className="primary-button" type="submit" disabled={saving}>{saving ? t('admin.common.saving') : t('admin.microsoft.form.save')}</button>
          {message ? <p className="admin-task-feedback admin-task-feedback--success">{t(message)}</p> : null}
          {error ? <p className="admin-task-feedback admin-task-feedback--error">{t(error)}</p> : null}
        </div>
      </form>
    </section>
  );
}
