import { useCallback, useEffect, useMemo, useState } from 'react';
import { formatDistanceToNow } from 'date-fns';
import { useLocation, useNavigate } from 'react-router';
import { useAuth } from '@shared/auth/AuthProvider.jsx';
import {
  createAnnouncement,
  getAnnouncement,
  getAnnouncementAnalytics,
  getAnnouncementAudienceOptions,
  getAnnouncements,
  getManagedAnnouncements,
  postAnnouncementAction,
  previewAnnouncementAudience
} from '@shared/services/api.js';
import { EmptyState } from './EmptyState.jsx';
import { LoadingState } from './LoadingState.jsx';

const CATEGORIES = ['GENERAL', 'COMPANY', 'DEPARTMENT', 'OPERATIONS', 'EVENT', 'POLICY', 'HR_ADMINISTRATION', 'MAINTENANCE', 'EMERGENCY', 'OTHER'];
const PRIORITIES = ['NORMAL', 'IMPORTANT', 'URGENT'];
const FILTERS = ['ACTIVE', 'UNREAD', 'IMPORTANT', 'ACKNOWLEDGMENT', 'HISTORY'];
const PUBLISHER_ROLES = new Set(['super_admin', 'studio_admin', 'account_manager_admin']);

function label(value) {
  return String(value || '').toLowerCase().replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function portalPrefix(user) {
  return { studio: '/studio', studio_admin: '/studio-admin', manager: '/manager', account_manager: '/account-manager', account_manager_admin: '/account-manager-admin', super_admin: '/admin' }[user?.role] || '';
}

function audiencePayload(form, options) {
  if (form.audienceType === 'COMPANY') return [{ type: 'COMPANY' }];
  if (form.audienceType === 'DEPARTMENT') return form.departmentIds.map((department) => ({ type: 'DEPARTMENT', department }));
  if (form.audienceType === 'ROLE') return form.roleKeys.map((roleKey) => ({ type: 'ROLE', roleKey, department: form.departmentIds[0] || null }));
  return form.userIds.map((userId) => ({ type: 'USER', userId }));
}

function initialForm(user) {
  return {
    title: '', message: '', priority: 'NORMAL', category: 'GENERAL', audienceType: user?.role === 'super_admin' ? 'COMPANY' : 'DEPARTMENT',
    departmentIds: user?.department ? [user.department] : [], roleKeys: [], userIds: [], publishAt: '', expiresAt: '', isPinned: false, requiresAcknowledgment: false
  };
}

function AnnouncementCard({ item, onOpen, onAcknowledge, management, onPublish, onArchive, onAnalytics, busy }) {
  const pendingAcknowledgment = item.requiresAcknowledgment && !item.acknowledgedAt;
  return <article className={`announcement-card announcement-card--${String(item.priority || 'NORMAL').toLowerCase()} ${item.isPinned ? 'announcement-card--pinned' : ''}`}>
    <div className="announcement-card__top">
      <div className="announcement-card__badges"><span>{label(item.priority)}</span><span>{label(item.category)}</span>{item.isPinned ? <span>Pinned</span> : null}</div>
      <small>{item.publishedAt || item.createdAt ? formatDistanceToNow(new Date(item.publishedAt || item.createdAt), { addSuffix: true }) : ''}</small>
    </div>
    <button className="announcement-card__content" type="button" onClick={() => onOpen(item)}><strong>{item.title}</strong><span>{item.message}</span></button>
    <div className="announcement-card__meta">
      {item.author ? <span>Published by {item.author}</span> : null}
      {item.expiresAt ? <span>Expires {new Date(item.expiresAt).toLocaleString()}</span> : null}
      {pendingAcknowledgment ? <strong>Acknowledgment required</strong> : item.acknowledgedAt ? <span>Acknowledged</span> : null}
    </div>
    <div className="announcement-card__actions">
      {pendingAcknowledgment ? <button type="button" disabled={busy} onClick={() => onAcknowledge(item)}>I have read this</button> : null}
      {management && ['DRAFT', 'SCHEDULED'].includes(item.status) ? <button type="button" disabled={busy} onClick={() => onPublish(item)}>Publish</button> : null}
      {management && item.status !== 'ARCHIVED' ? <button type="button" disabled={busy} onClick={() => onArchive(item)}>Archive</button> : null}
      {management && item.status === 'PUBLISHED' ? <button type="button" disabled={busy} onClick={() => onAnalytics(item)}>Analytics</button> : null}
    </div>
  </article>;
}

function AnnouncementComposer({ user, options, onCreated }) {
  const [form, setForm] = useState(() => initialForm(user));
  const [preview, setPreview] = useState({ count: 0, recipients: [] });
  const [previewOpen, setPreviewOpen] = useState(false);
  const [messagePreviewOpen, setMessagePreviewOpen] = useState(false);
  const [peopleSearch, setPeopleSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const audiences = useMemo(() => audiencePayload(form, options), [form, options]);

  useEffect(() => {
    if (!audiences.length) { setPreview({ count: 0, recipients: [] }); return undefined; }
    const timer = window.setTimeout(() => previewAnnouncementAudience({ audiences }).then(({ data }) => setPreview(data)).catch(() => setPreview({ count: 0, recipients: [] })), 300);
    return () => window.clearTimeout(timer);
  }, [audiences]);

  async function submit(status) {
    setError('');
    if (status === 'PUBLISHED' && form.priority === 'URGENT' && !window.confirm(`Publish this urgent announcement to ${preview.count} employees? This also queues email delivery.`)) return;
    setBusy(true);
    try {
      await createAnnouncement({ ...form, audiences, status, publishAt: form.publishAt || null, expiresAt: form.expiresAt || null });
      setForm(initialForm(user));
      setPreview({ count: 0, recipients: [] });
      await onCreated();
    } catch (requestError) {
      setError(requestError.message || 'Announcement could not be saved.');
    } finally { setBusy(false); }
  }

  const multi = (key) => (event) => set(key, [...event.target.selectedOptions].map((option) => option.value));
  const visiblePeople = options.users.filter((person) => `${person.name} ${person.email} ${person.department}`.toLowerCase().includes(peopleSearch.toLowerCase()));
  return <section className="portal-panel announcement-composer">
    <header><div><p className="eyebrow">Official communication</p><h3>Create announcement</h3></div><span>{preview.count} recipient{preview.count === 1 ? '' : 's'}</span></header>
    <div className="announcement-composer__grid">
      <label className="field"><span>Title</span><input maxLength="180" value={form.title} onChange={(event) => set('title', event.target.value)} /></label>
      <label className="field announcement-composer__message"><span>Message</span><textarea rows="6" maxLength="8000" value={form.message} onChange={(event) => set('message', event.target.value)} /></label>
      <label className="field"><span>Audience</span><select value={form.audienceType} onChange={(event) => set('audienceType', event.target.value)}>
        {options.canPublishCompany ? <option value="COMPANY">Company wide</option> : null}<option value="DEPARTMENT">Department</option><option value="ROLE">Role</option><option value="USER">Selected employees</option>
      </select></label>
      {form.audienceType === 'DEPARTMENT' || form.audienceType === 'ROLE' ? <label className="field"><span>Department</span><select multiple={options.canPublishCompany} value={options.canPublishCompany ? form.departmentIds : (form.departmentIds[0] || '')} onChange={options.canPublishCompany ? multi('departmentIds') : (event) => set('departmentIds', event.target.value ? [event.target.value] : [])}>{options.departments.map((value) => <option key={value} value={value}>{label(value)}</option>)}</select></label> : null}
      {form.audienceType === 'ROLE' ? <label className="field"><span>Roles</span><select multiple value={form.roleKeys} onChange={multi('roleKeys')}>{options.roles.map((value) => <option key={value} value={value}>{label(value)}</option>)}</select></label> : null}
      {form.audienceType === 'USER' ? <div className="field announcement-composer__people"><label htmlFor="announcement-people-search">Find employees</label><input id="announcement-people-search" type="search" value={peopleSearch} onChange={(event) => setPeopleSearch(event.target.value)} placeholder="Search name, email, or department" /><label htmlFor="announcement-people">Employees</label><select id="announcement-people" multiple value={form.userIds} onChange={multi('userIds')}>{visiblePeople.map((person) => <option key={person.id} value={person.id}>{person.name} - {label(person.department)}</option>)}</select></div> : null}
      <label className="field"><span>Priority</span><select value={form.priority} onChange={(event) => set('priority', event.target.value)}>{PRIORITIES.map((value) => <option key={value}>{label(value)}</option>)}</select></label>
      <label className="field"><span>Category</span><select value={form.category} onChange={(event) => set('category', event.target.value)}>{CATEGORIES.map((value) => <option key={value} value={value}>{label(value)}</option>)}</select></label>
      <label className="field"><span>Schedule publication</span><input type="datetime-local" value={form.publishAt} onChange={(event) => set('publishAt', event.target.value)} /></label>
      <label className="field"><span>Expiration</span><input type="datetime-local" value={form.expiresAt} onChange={(event) => set('expiresAt', event.target.value)} /></label>
    </div>
    <div className="announcement-composer__checks"><label><input type="checkbox" checked={form.isPinned} onChange={(event) => set('isPinned', event.target.checked)} /> Pin announcement</label><label><input type="checkbox" checked={form.requiresAcknowledgment} onChange={(event) => set('requiresAcknowledgment', event.target.checked)} /> Require acknowledgment</label></div>
    <button className="text-button" type="button" onClick={() => setPreviewOpen((value) => !value)}>View recipients ({preview.count})</button>
    <button className="text-button" type="button" disabled={!form.title || !form.message} onClick={() => setMessagePreviewOpen(true)}>Preview announcement</button>
    {previewOpen ? <div className="announcement-recipient-preview">{preview.recipients.map((person) => <span key={person.id}>{person.name}<small>{label(person.department)} · {label(person.role)}</small></span>)}</div> : null}
    {messagePreviewOpen ? <div className="announcement-analytics" role="dialog" aria-modal="true" aria-label="Announcement preview"><section><button className="text-button" type="button" onClick={() => setMessagePreviewOpen(false)}>Close</button><div className="announcement-card__badges"><span>{label(form.priority)}</span><span>{label(form.category)}</span>{form.isPinned ? <span>Pinned</span> : null}</div><h3>{form.title}</h3><p>{form.message}</p>{form.requiresAcknowledgment ? <button className="primary-button" type="button" disabled>I have read this</button> : null}</section></div> : null}
    {error ? <p className="form-error" role="alert">{error}</p> : null}
    <footer><button type="button" disabled={busy || !form.title || !form.message || !audiences.length} onClick={() => submit('DRAFT')}>Save draft</button>{form.publishAt ? <button type="button" disabled={busy || !preview.count} onClick={() => submit('SCHEDULED')}>Schedule</button> : null}<button className="primary-button" type="button" disabled={busy || !preview.count} onClick={() => submit('PUBLISHED')}>Publish</button></footer>
  </section>;
}

export function AnnouncementsPage() {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const canManage = PUBLISHER_ROLES.has(user?.role);
  const detailId = location.pathname.match(/\/announcements\/([^/]+)$/)?.[1] || null;
  const [filter, setFilter] = useState('ACTIVE');
  const [state, setState] = useState({ items: [], managed: [], loading: true, error: '' });
  const [options, setOptions] = useState({ canPublishCompany: false, departments: [], roles: [], users: [] });
  const [detail, setDetail] = useState(null);
  const [analytics, setAnalytics] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setState((old) => ({ ...old, loading: true, error: '' }));
    try {
      const params = filter === 'HISTORY' ? { status: 'ALL' } : filter === 'UNREAD' ? { unread: true } : filter === 'IMPORTANT' ? { priority: 'IMPORTANT' } : filter === 'ACKNOWLEDGMENT' ? { requiresAcknowledgment: true } : {};
      const [inbox, managed] = await Promise.all([getAnnouncements(params), canManage ? getManagedAnnouncements({ pageSize: 100 }) : Promise.resolve({ data: { items: [] } })]);
      setState({ items: inbox.data.items, managed: managed.data.items, loading: false, error: '' });
    } catch (error) { setState({ items: [], managed: [], loading: false, error: error.message }); }
  }, [canManage, filter]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (canManage) getAnnouncementAudienceOptions().then(({ data }) => setOptions(data)).catch(() => {}); }, [canManage]);
  useEffect(() => { if (!detailId) { setDetail(null); return; } getAnnouncement(detailId).then(({ data }) => setDetail(data)).catch(() => setDetail(null)); }, [detailId]);

  const open = (item) => navigate(`${portalPrefix(user)}/announcements/${item.id}`);
  async function action(item, name) { setBusy(true); try { await postAnnouncementAction(item.id, name); await load(); if (detailId) setDetail((await getAnnouncement(item.id)).data); } finally { setBusy(false); } }
  async function showAnalytics(item) { setAnalytics((await getAnnouncementAnalytics(item.id, true)).data); }

  if (state.loading) return <LoadingState label="Loading announcements" />;
  return <section className="portal-page announcements-page">
    <div className="portal-page__intro portal-page__intro--glass"><p className="eyebrow">Company communication</p><h2>Announcements</h2><p>Official messages addressed to you, separate from actionable system notifications.</p></div>
    {canManage ? <AnnouncementComposer user={user} options={options} onCreated={load} /> : null}
    {detail ? <section className="portal-panel announcement-detail"><button className="text-button" type="button" onClick={() => navigate(`${portalPrefix(user)}/announcements`)}>← All announcements</button><div className="announcement-card__badges"><span>{label(detail.priority)}</span><span>{label(detail.category)}</span></div><h2>{detail.title}</h2><p>{detail.message}</p><dl><div><dt>Published</dt><dd>{detail.publishedAt ? new Date(detail.publishedAt).toLocaleString() : 'Not published'}</dd></div>{detail.expiresAt ? <div><dt>Expires</dt><dd>{new Date(detail.expiresAt).toLocaleString()}</dd></div> : null}</dl>{detail.relatedUrl ? <a href={detail.relatedUrl}>Open related item</a> : null}{detail.requiresAcknowledgment && !detail.acknowledgedAt ? <button className="primary-button" type="button" onClick={() => action(detail, 'acknowledge')}>I have read this</button> : null}</section> : null}
    <div className="announcements-page__tabs" role="tablist">{FILTERS.map((value) => <button type="button" role="tab" aria-selected={filter === value} className={filter === value ? 'is-active' : ''} key={value} onClick={() => setFilter(value)}>{label(value)}</button>)}</div>
    {state.error ? <EmptyState title="Announcements could not be loaded" message={state.error} /> : state.items.length ? <div className="announcement-list">{state.items.map((item) => <AnnouncementCard key={item.id} item={item} onOpen={open} onAcknowledge={(entry) => action(entry, 'acknowledge')} busy={busy} />)}</div> : <EmptyState title="No announcements are available" message="You’re all caught up." />}
    {canManage ? <section className="announcement-management"><header><h3>Manage announcements</h3><span>{state.managed.length} records</span></header><div className="announcement-list">{state.managed.map((item) => <AnnouncementCard key={item.id} item={item} management onOpen={open} onPublish={(entry) => action(entry, 'publish')} onArchive={(entry) => action(entry, 'archive')} onAnalytics={showAnalytics} busy={busy} />)}</div></section> : null}
    {analytics ? <div className="announcement-analytics" role="dialog" aria-modal="true"><section><button className="text-button" type="button" onClick={() => setAnalytics(null)}>Close</button><h3>{analytics.announcement.title}</h3><div className="announcement-analytics__stats"><span><strong>{analytics.recipients}</strong>Recipients</span><span><strong>{analytics.delivered}</strong>Delivered</span><span><strong>{analytics.viewed}</strong>Viewed</span><span><strong>{analytics.acknowledged}</strong>Acknowledged</span><span><strong>{analytics.pendingAcknowledgment}</strong>Pending</span></div>{analytics.pending?.length ? <div className="announcement-recipient-preview">{analytics.pending.map((person) => <span key={person.id}>{person.name}<small>{label(person.department)}</small></span>)}</div> : null}</section></div> : null}
  </section>;
}

export function AnnouncementDashboardSummary() {
  const { user } = useAuth(); const navigate = useNavigate(); const currentLocation = useLocation();
  const [items, setItems] = useState([]);
  useEffect(() => { getAnnouncements({ pageSize: 3 }).then(({ data }) => setItems(data.items)).catch(() => setItems([])); }, [currentLocation.pathname]);
  if (!items.length) return null;
  return <section className="portal-announcement-summary" aria-label="Recent announcements"><strong>Announcements</strong><div>{items.map((item) => <button type="button" key={item.id} onClick={() => navigate(`${portalPrefix(user)}/announcements/${item.id}`)}><span>{item.title}</span><small>{label(item.priority)}</small></button>)}</div><button className="text-button" type="button" onClick={() => navigate(`${portalPrefix(user)}/announcements`)}>View all announcements</button></section>;
}

export function UrgentAnnouncementBanner() {
  const { user } = useAuth(); const navigate = useNavigate(); const [item, setItem] = useState(null);
  useEffect(() => { getAnnouncements({ priority: 'URGENT', pageSize: 10 }).then(({ data }) => setItem(data.items.find((entry) => !entry.dismissedBannerAt) || null)).catch(() => {}); }, [user?.id]);
  if (!item) return null;
  return <aside className="urgent-announcement-banner" role="status"><strong>Urgent announcement</strong><span>{item.title} — {item.message}</span><button type="button" onClick={() => navigate(`${portalPrefix(user)}/announcements/${item.id}`)}>View details</button><button type="button" aria-label="Dismiss urgent announcement banner" onClick={async () => { await postAnnouncementAction(item.id, 'dismiss-banner'); setItem(null); }}>×</button></aside>;
}
