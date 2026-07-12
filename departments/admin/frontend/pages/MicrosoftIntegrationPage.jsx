import { useEffect, useMemo, useState } from 'react';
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

function statusLabel(value) {
  return value ? 'Ready' : 'Needs setup';
}

export function MicrosoftIntegrationPage() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [settings, setSettings] = useState(null);
  const [form, setForm] = useState(createEmptyForm());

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
    } catch (requestError) {
      setError(requestError.message);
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
      setMessage('Microsoft settings saved successfully.');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  const checks = useMemo(() => ([
    ['OneDrive config', statusLabel(settings?.readyForOneDrive)],
    ['Task email config', statusLabel(settings?.readyForMail)],
    ['Stored client secret', settings?.hasClientSecret ? 'Saved' : 'Missing']
  ]), [settings]);

  if (loading) return <LoadingState label="Loading Microsoft integration" />;
  if (error && !settings) return <EmptyState title="Unable to load Microsoft integration" message={error} />;

  return (
    <section className="portal-page microsoft-integration-page">
      <div className="portal-page__intro portal-page__intro--glass">
        <p className="eyebrow">Microsoft Graph</p>
        <h2>Microsoft Integration</h2>
      </div>

      <section className="role-stats-grid" aria-label="Microsoft integration summary">
        {checks.map(([label, value]) => (
          <article className="role-stat-card" key={label}>
            <span>{label}</span>
            <strong>{value}</strong>
          </article>
        ))}
      </section>

      <section className="security-strip">
        <span>Store Azure values from the website instead of editing `.env`.</span>
        <span>These settings are saved in the local app database under `app_settings`.</span>
        <span>New task assignments use this configuration for Microsoft email delivery.</span>
      </section>

      {settings?.missing?.length ? (
        <section className="security-note">
          <strong>Missing setup fields</strong>
          <p>{settings.missing.join(', ')}</p>
        </section>
      ) : null}

      <form className="portal-panel admin-task-form" onSubmit={handleSubmit}>
        <div className="portal-section-heading">
          <div>
            <p className="eyebrow">Azure App Settings</p>
            <h3>Configure Microsoft Graph from the website</h3>
          </div>
        </div>

        <div className="role-form-grid">
          <label>
            <span>Azure Client ID</span>
            <input value={form.clientId} onChange={(event) => setForm((current) => ({ ...current, clientId: event.target.value }))} />
          </label>
          <label>
            <span>Azure Tenant ID</span>
            <input value={form.tenantId} onChange={(event) => setForm((current) => ({ ...current, tenantId: event.target.value }))} />
          </label>
          <label>
            <span>Client Secret</span>
            <input
              type="password"
              value={form.clientSecret}
              onChange={(event) => setForm((current) => ({ ...current, clientSecret: event.target.value }))}
              placeholder={settings?.hasClientSecret ? 'Saved. Enter a new value only to replace it.' : 'Paste Azure client secret'}
            />
          </label>
          <label>
            <span>Mail Sender</span>
            <input value={form.mailSender} onChange={(event) => setForm((current) => ({ ...current, mailSender: event.target.value }))} placeholder="admin@paradigm.it" />
          </label>
          <label>
            <span>Redirect URI</span>
            <input value={form.redirectUri} onChange={(event) => setForm((current) => ({ ...current, redirectUri: event.target.value }))} placeholder="http://localhost:3002/api/integrations/onedrive/callback" />
          </label>
          <label>
            <span>Graph Base URL</span>
            <input value={form.graphBaseUrl} onChange={(event) => setForm((current) => ({ ...current, graphBaseUrl: event.target.value }))} />
          </label>
          <label className="microsoft-integration-page__scopes">
            <span>Delegated Scopes</span>
            <input value={form.scopes} onChange={(event) => setForm((current) => ({ ...current, scopes: event.target.value }))} />
          </label>
        </div>

        <div className="admin-task-form__footer">
          <button className="primary-button" type="submit" disabled={saving}>{saving ? 'Saving...' : 'Save Microsoft Settings'}</button>
          {message ? <p className="admin-task-feedback admin-task-feedback--success">{message}</p> : null}
          {error ? <p className="admin-task-feedback admin-task-feedback--error">{error}</p> : null}
        </div>
      </form>
    </section>
  );
}
