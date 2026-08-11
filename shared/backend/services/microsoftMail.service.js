import { getMicrosoftIntegrationConfig } from './integrationSettings.service.js';
import { getAdminSetting, getEmailTemplate } from './adminSettings.service.js';
import { env } from '../config/env.js';

function createError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function getGraphBaseOrigin() {
  const { graphBaseUrl } = getMicrosoftIntegrationConfig();
  const baseUrl = graphBaseUrl || 'https://graph.microsoft.com/v1.0';
  const match = String(baseUrl).match(/^https?:\/\/[^/]+/i);
  return match ? match[0] : 'https://graph.microsoft.com';
}

function getGraphUrl(pathname) {
  const { graphBaseUrl } = getMicrosoftIntegrationConfig();
  const baseUrl = graphBaseUrl.endsWith('/') ? graphBaseUrl.slice(0, -1) : graphBaseUrl;
  const path = pathname.startsWith('/') ? pathname : `/${pathname}`;
  return `${baseUrl}${path}`;
}

function getTokenEndpoint() {
  const { tenantId } = getMicrosoftIntegrationConfig();
  return `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/token`;
}

function hasMailConfig() {
  const config = getMicrosoftIntegrationConfig();
  return Boolean(
    config.clientId
    && config.clientSecret
    && config.tenantId
    && config.mailSender
  );
}

async function requestAppAccessToken() {
  const config = getMicrosoftIntegrationConfig();
  if (!hasMailConfig()) {
    throw createError(
      'Microsoft email is not configured yet. Add AZURE_CLIENT_ID, AZURE_CLIENT_SECRET, AZURE_TENANT_ID, and AZURE_MAIL_SENDER first.',
      400
    );
  }

  const response = await fetch(getTokenEndpoint(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      grant_type: 'client_credentials',
      scope: `${getGraphBaseOrigin()}/.default`
    })
  });

  const payload = await response.json();

  if (!response.ok) {
    const details = payload.error_description || payload.error || 'Client credentials token request failed.';
    throw createError(`Microsoft mail token request failed: ${details}`, 502);
  }

  return payload.access_token;
}

function escapeHtml(value) {
  return String(value || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatLabel(value) {
  return String(value || '')
    .replaceAll('_', ' ')
    .replace(/\b\w/g, (char) => char.toUpperCase())
    .trim() || '-';
}

function formatDueDate(value) {
  return value ? String(value).slice(0, 10) : 'Not set';
}

function absoluteTaskLink(actionUrl) {
  if (!actionUrl) return '';
  if (/^https?:\/\//i.test(actionUrl)) return actionUrl;
  const base = env.frontendUrl || '';
  return base ? `${base}${actionUrl}` : actionUrl;
}

function buildTaskAssignmentMessage({ task, assignee, actor, mode, client, event, actionUrl }) {
  const actorLabel = actor?.name || actor?.email || 'Paradigm Admin';
  const assigneeLabel = assignee?.name || assignee?.email || 'team member';
  const clientLabel = client?.name || client?.clientName || task.clientName || '';
  const eventLabel = event?.name || event?.eventName || task.eventName || '';
  const isReassignment = mode === 'reassigned';
  const subject = isReassignment
    ? `Task reassigned: ${task.title}`
    : `New Task Assigned - ${eventLabel || task.title}`;
  const intro = isReassignment
    ? `${actorLabel} reassigned a task to you in Paradigm.`
    : `You have been assigned a new task in Paradigm.`;
  const link = absoluteTaskLink(actionUrl);

  const rows = [
    ['Task', task.title],
    ['Assigned by', actorLabel],
    clientLabel ? ['Client', clientLabel] : null,
    eventLabel ? ['Event', eventLabel] : null,
    ['Priority', formatLabel(task.priority)],
    ['Due Date', formatDueDate(task.dueDate)]
  ].filter(Boolean);

  const text = [
    `Hello ${assigneeLabel},`,
    '',
    intro,
    '',
    ...rows.map(([label, value]) => `${label}: ${value}`),
    '',
    'Description:',
    task.description ? String(task.description) : 'No description provided.',
    '',
    link ? `Open Task: ${link}` : 'Please sign in to Paradigm to review the task details.',
    '',
    'Regards,',
    'Paradigm'
  ].join('\n');

  const html = `
    <div style="font-family:Segoe UI,Arial,sans-serif;line-height:1.6;color:#0f172a">
      <p style="font-size:18px;font-weight:600;color:#4338ca;margin:0 0 16px">Paradigm</p>
      <p>Hello ${escapeHtml(assigneeLabel)},</p>
      <p>${escapeHtml(intro)}</p>
      <table style="border-collapse:collapse;margin:16px 0">
        ${rows.map(([label, value]) => `<tr><td style="padding:4px 12px 4px 0"><strong>${escapeHtml(label)}</strong></td><td>${escapeHtml(value)}</td></tr>`).join('')}
      </table>
      <p><strong>Description</strong><br />${escapeHtml(task.description || 'No description provided.').replaceAll('\n', '<br />')}</p>
      ${link
        ? `<p><a href="${escapeHtml(link)}" style="display:inline-block;padding:10px 20px;background:#4338ca;color:#fff;text-decoration:none;border-radius:6px">View Task</a></p>`
        : '<p>Please sign in to Paradigm to review the task details.</p>'}
      <p>Regards,<br />Paradigm</p>
    </div>
  `.trim();

  return { subject, text, html };
}

function renderTemplate(template, variables) {
  const render = (value) => String(value || '').replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, key) => (
    variables[key] === undefined || variables[key] === null ? '' : String(variables[key])
  ));
  return {
    subject: render(template?.subject),
    text: render(template?.text),
    html: render(template?.html)
  };
}

export async function buildEmailTemplateMessage(templateId, variables = {}) {
  const template = await getEmailTemplate(templateId);
  if (!template) throw createError('Email template not found.', 404);
  return renderTemplate(template, variables);
}

export async function sendMicrosoftMail({ to, subject, text, html }) {
  if (!to) {
    throw createError('A recipient email is required to send Microsoft mail.', 400);
  }

  const config = getMicrosoftIntegrationConfig();
  const accessToken = await requestAppAccessToken();
  const response = await fetch(getGraphUrl(`/users/${encodeURIComponent(config.mailSender)}/sendMail`), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      message: {
        subject,
        body: {
          contentType: html ? 'HTML' : 'Text',
          content: html || text
        },
        toRecipients: [
          {
            emailAddress: {
              address: to
            }
          }
        ]
      },
      saveToSentItems: true
    })
  });

  if (response.status === 202) {
    return { queued: true };
  }

  const payload = String(response.headers.get('content-type') || '').includes('application/json')
    ? await response.json()
    : await response.text();

  if (!response.ok) {
    const message = payload?.error?.message || payload || `Graph API returned ${response.status}`;
    throw createError(`Microsoft sendMail failed: ${message}`, response.status >= 500 ? 502 : response.status);
  }

  return { queued: true };
}

export async function sendTaskAssignmentEmail({ task, assignee, actor, mode = 'assigned', client, event, actionUrl }) {
  const notificationSettings = await getAdminSetting('notification_settings').catch(() => null);
  if (notificationSettings && (!notificationSettings.emailEnabled || !notificationSettings.taskAssignments)) {
    return { skipped: true, reason: 'email_notifications_disabled' };
  }
  if (!assignee?.email || !hasMailConfig()) {
    return { skipped: true, reason: assignee?.email ? 'mail_not_configured' : 'missing_assignee_email' };
  }

  const fallbackMessage = buildTaskAssignmentMessage({ task, assignee, actor, mode, client, event, actionUrl });
  const message = await buildEmailTemplateMessage('task_assignment', {
    modeLabel: mode === 'reassigned' ? 'Task reassigned' : 'New task assigned',
    taskTitle: task.title,
    taskDescription: task.description || 'No description provided.',
    assigneeName: assignee.name || assignee.email || 'team member',
    actorName: actor?.name || actor?.email || 'Paradigm Admin',
    clientName: client?.name || client?.clientName || task.clientName || '',
    eventName: event?.name || event?.eventName || task.eventName || '',
    priority: formatLabel(task.priority),
    dueDate: formatDueDate(task.dueDate),
    actionUrl: absoluteTaskLink(actionUrl)
  }).catch(() => fallbackMessage);
  await sendMicrosoftMail({
    to: assignee.email,
    ...message
  });

  return { skipped: false };
}

export async function sendTwoFactorCodeEmail({ user, code, ttlMinutes }) {
  if (!user?.email || !hasMailConfig()) {
    return { skipped: true, reason: user?.email ? 'mail_not_configured' : 'missing_user_email' };
  }
  const message = await buildEmailTemplateMessage('two_factor_code', {
    name: user.name || user.email,
    code,
    ttlMinutes
  });
  await sendMicrosoftMail({ to: user.email, ...message });
  return { skipped: false };
}
