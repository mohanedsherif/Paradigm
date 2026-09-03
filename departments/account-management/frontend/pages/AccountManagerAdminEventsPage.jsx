import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import {
  AlertTriangle, Ban, Calendar, CheckCircle2, ChevronLeft, ChevronRight,
  Clock, Cloud, Download, ExternalLink, Filter, Info, MapPin, MoreHorizontal,
  Plus, RefreshCw, Search, UserPlus, X, XCircle,
} from 'lucide-react';
import { useAuth } from '@shared/auth/AuthProvider.jsx';
import { accountManagerAdminApi, adminItems } from '../services/accountManagerAdminApi.js';
import { useAdminAction, useAdminResource } from '../components/AccountManagerAdminUi.jsx';
import { ReassignEventModal } from '../components/ReassignEventModal.jsx';
import { EventFormDrawer } from '../components/EventFormDrawer.jsx';

// ---------------------------------------------------------------------------
// Shared vocabulary — every status/health/priority/storage label + color and
// every metric/tab predicate is defined once here so the metric cards, the
// quick-view tabs, the table badges, and the filters can never drift apart.
// ---------------------------------------------------------------------------
const CLOSED_STATUSES = new Set(['completed', 'delivered', 'cancelled', 'archived']);
const STATUS_LABELS = { draft: 'Draft', planning: 'Planning', confirmed: 'Confirmed', in_progress: 'In Progress', upcoming: 'Upcoming', completed: 'Completed', cancelled: 'Cancelled', archived: 'Archived' };
const HEALTH_LABELS = { healthy: 'Healthy', at_risk: 'At Risk', critical: 'Critical', blocked: 'Blocked' };
const HEALTH_TOOLTIP = { healthy: 'No open risk signals for this event.', at_risk: 'Delivery is due soon, has overdue linked work, or a media upload failed.', critical: 'The delivery deadline has passed or the OneDrive folder failed to provision.', blocked: 'A linked studio request or photographer task is blocked.' };
const HEALTH_ICON = { healthy: CheckCircle2, at_risk: AlertTriangle, critical: XCircle, blocked: Ban };
const PRIORITY_LABELS = { low: 'Low', normal: 'Normal', medium: 'Normal', high: 'High', urgent: 'Urgent' };
const STORAGE_LABELS = { queued: 'Queued', provisioning: 'Provisioning', ready: 'Ready', failed: 'Failed' };
const STORAGE_TOOLTIP = { queued: 'OneDrive folders have not been created yet.', provisioning: 'OneDrive folders are being created.', ready: 'OneDrive folders are ready.', failed: 'OneDrive folder creation failed — retry is available.' };
const PRIORITY_RANK = { urgent: 0, high: 1, medium: 2, normal: 2, low: 3 };
const HEALTH_RANK = { blocked: 0, critical: 1, at_risk: 2, healthy: 3 };

function code(value) { return String(value || '').trim().toLowerCase(); }
function isClosed(event) { return CLOSED_STATUSES.has(code(event.status)); }
function isUpcoming(event) {
  if (isClosed(event) || !event.startDate) return false;
  const date = new Date(`${String(event.startDate).slice(0, 10)}T23:59:59`);
  return Number.isFinite(date.getTime()) && date.getTime() >= Date.now();
}
function isAtRisk(event) { return event.summary?.health === 'at_risk'; }
function isOverdue(event) { return Boolean(event.summary?.deliveryOverdue); }
function isAwaitingApproval(event) {
  const steps = event.summary?.progress?.steps || [];
  const review = steps.find((step) => step.key === 'review');
  const approval = steps.find((step) => step.key === 'approval');
  return Boolean(review?.done && !approval?.done);
}
function isStorageIssue(event) { return event.summary?.storageStatus === 'failed'; }
function isNeedsOwner(event) { return !event.accountManagerUserId; }
function isActive(event) { return !isClosed(event); }

const METRIC_DEFS = [
  { key: 'total', label: 'Total Events', tone: 'total', icon: Calendar, predicate: () => true, note: 'Every event in this department.' },
  { key: 'all_active', label: 'Active', tone: 'active', icon: CheckCircle2, predicate: isActive, note: 'Not completed, cancelled, or archived.' },
  { key: 'upcoming', label: 'Upcoming', tone: 'upcoming', icon: Clock, predicate: isUpcoming, note: 'Future event date, not yet closed.' },
  { key: 'at_risk', label: 'At Risk', tone: 'at-risk', icon: AlertTriangle, predicate: isAtRisk, note: 'Delivery due soon or overdue linked work.' },
  { key: 'overdue', label: 'Overdue', tone: 'overdue', icon: XCircle, predicate: isOverdue, note: 'Delivery deadline has passed.' },
  { key: 'needs_owner', label: 'Needs Owner', tone: 'needs-owner', icon: UserPlus, predicate: isNeedsOwner, note: 'No Account Manager assigned.' },
  { key: 'awaiting_approval', label: 'Awaiting Approval', tone: 'awaiting-approval', icon: Info, predicate: isAwaitingApproval, note: 'Package submitted, not yet approved.' },
  { key: 'storage_issues', label: 'Storage Issues', tone: 'storage-issue', icon: Cloud, predicate: isStorageIssue, note: 'OneDrive folder creation failed.' },
];

const QUICK_TABS = [
  { key: 'all', label: 'All Events', predicate: () => true },
  { key: 'all_active', label: 'All Active', predicate: isActive },
  { key: 'upcoming', label: 'Upcoming', predicate: isUpcoming },
  { key: 'at_risk', label: 'At Risk', predicate: isAtRisk },
  { key: 'overdue', label: 'Overdue', predicate: isOverdue },
  { key: 'needs_owner', label: 'Needs Owner', predicate: isNeedsOwner },
  { key: 'awaiting_approval', label: 'Awaiting Approval', predicate: isAwaitingApproval },
  { key: 'storage_issues', label: 'Storage Issues', predicate: isStorageIssue },
  { key: 'completed', label: 'Completed', predicate: (event) => code(event.status) === 'completed' },
  { key: 'archived', label: 'Archived', predicate: (event) => code(event.status) === 'archived' },
];

function initials(name = '') {
  return String(name).split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || 'AM';
}

function formatEventDate(event) {
  if (!event.startDate) return 'No date';
  const date = new Date(`${String(event.startDate).slice(0, 10)}T00:00:00`);
  if (!Number.isFinite(date.getTime())) return 'No date';
  const formatted = date.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
  return event.startTime ? `${formatted} · ${event.startTime}` : formatted;
}

function formatShortDate(value) {
  if (!value) return '—';
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  return Number.isFinite(date.getTime()) ? date.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' }) : String(value);
}

function formatDateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function deliveryInfo(event) {
  if (!event.deliveryDeadline) return { text: 'No deadline', tone: 'none' };
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const due = new Date(`${String(event.deliveryDeadline).slice(0, 10)}T00:00:00`);
  const days = Math.round((due.getTime() - today.getTime()) / 86400000);
  if (days < 0) return { text: `Overdue by ${Math.abs(days)} day${Math.abs(days) === 1 ? '' : 's'}`, tone: 'overdue' };
  if (days === 0) return { text: 'Due today', tone: 'soon' };
  if (days === 1) return { text: 'Due tomorrow', tone: 'soon' };
  if (days <= 3) return { text: `Due in ${days} days`, tone: 'soon' };
  return { text: `Due in ${days} days`, tone: 'normal' };
}

function csvCell(value) {
  const text = String(value ?? '');
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function exportEventsCsv(events) {
  const headers = ['Event Code', 'Name', 'Client', 'Status', 'Health', 'Priority', 'Owner', 'Event Date', 'Venue', 'Delivery Deadline', 'Storage', 'Progress'];
  const rows = events.map((event) => [
    event.eventCode, event.name, event.clientName, STATUS_LABELS[event.status] || event.status,
    HEALTH_LABELS[event.summary?.health] || event.summary?.health, PRIORITY_LABELS[event.priority] || event.priority,
    event.accountManagerName || 'Unassigned', event.startDate || '', event.venue || '', event.deliveryDeadline || 'No deadline',
    STORAGE_LABELS[event.summary?.storageStatus] || event.summary?.storageStatus,
    event.summary?.progress ? `${event.summary.progress.completed}/${event.summary.progress.total}` : '',
  ]);
  const csv = [headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `account-manager-events-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function filtersFromParams(params) {
  return {
    q: params.get('q') || '', owner: params.get('owner') || '', client: params.get('client') || '',
    status: params.get('status') || '', priority: params.get('priority') || '', view: params.get('view') || 'all',
    health: params.get('health') || '', deliveryFrom: params.get('deliveryFrom') || '', deliveryTo: params.get('deliveryTo') || '',
    studio: params.get('studio') || '', photography: params.get('photography') || '', approval: params.get('approval') || '',
    storage: params.get('storage') || '', assigned: params.get('assigned') || '', archived: params.get('archived') || '',
    createdFrom: params.get('createdFrom') || '', createdTo: params.get('createdTo') || '',
    updatedFrom: params.get('updatedFrom') || '', updatedTo: params.get('updatedTo') || '',
    sort: params.get('sort') || 'date', dir: params.get('dir') || 'desc',
    page: Number(params.get('page') || 1), pageSize: Number(params.get('pageSize') || 25),
    selected: params.get('selected') || '',
  };
}

function paramsFromFilters(filters) {
  const params = {};
  Object.entries(filters).forEach(([key, value]) => {
    const isDefault = (key === 'view' && value === 'all') || (key === 'sort' && value === 'date') || (key === 'dir' && value === 'desc') || (key === 'page' && Number(value) === 1) || (key === 'pageSize' && Number(value) === 25);
    if (value !== '' && value !== undefined && value !== null && !isDefault) params[key] = String(value);
  });
  return params;
}

function eventMatchesFilters(event, filters) {
  const needle = filters.q.trim().toLowerCase();
  if (needle && ![event.name, event.eventCode, event.clientName, event.accountManagerName, event.venue, event.location, event.city].some((value) => String(value || '').toLowerCase().includes(needle))) return false;
  if (filters.owner === '__unassigned__' && event.accountManagerUserId) return false;
  if (filters.owner && filters.owner !== '__unassigned__' && String(event.accountManagerUserId || '') !== String(filters.owner)) return false;
  if (filters.client && String(event.clientId || '') !== String(filters.client)) return false;
  if (filters.status && code(event.status) !== filters.status) return false;
  if (filters.priority && code(event.priority) !== filters.priority) return false;
  if (filters.health && event.summary?.health !== filters.health) return false;
  if (filters.storage && event.summary?.storageStatus !== filters.storage) return false;
  if (filters.assigned === 'assigned' && !event.accountManagerUserId) return false;
  if (filters.assigned === 'unassigned' && event.accountManagerUserId) return false;
  if (filters.archived === 'active' && isClosed(event)) return false;
  if (filters.archived === 'archived' && code(event.status) !== 'archived') return false;
  if (filters.studio === 'requested' && !(event.summary?.counts?.studioRequests > 0)) return false;
  if (filters.studio === 'not_requested' && event.summary?.counts?.studioRequests > 0) return false;
  if (filters.photography === 'assigned' && !(event.summary?.counts?.photographerTasks > 0)) return false;
  if (filters.photography === 'not_assigned' && event.summary?.counts?.photographerTasks > 0) return false;
  const approvalDone = (event.summary?.progress?.steps || []).find((step) => step.key === 'approval')?.done;
  if (filters.approval === 'approved' && !approvalDone) return false;
  if (filters.approval === 'pending' && approvalDone) return false;
  if (filters.deliveryFrom && (!event.deliveryDeadline || event.deliveryDeadline < filters.deliveryFrom)) return false;
  if (filters.deliveryTo && (!event.deliveryDeadline || event.deliveryDeadline > filters.deliveryTo)) return false;
  if (filters.createdFrom && (!event.createdAt || event.createdAt.slice(0, 10) < filters.createdFrom)) return false;
  if (filters.createdTo && (!event.createdAt || event.createdAt.slice(0, 10) > filters.createdTo)) return false;
  if (filters.updatedFrom && (!event.updatedAt || event.updatedAt.slice(0, 10) < filters.updatedFrom)) return false;
  if (filters.updatedTo && (!event.updatedAt || event.updatedAt.slice(0, 10) > filters.updatedTo)) return false;
  const tab = QUICK_TABS.find((entry) => entry.key === filters.view);
  if (tab && !tab.predicate(event)) return false;
  return true;
}

const SORT_FNS = {
  name: (event) => (event.name || '').toLowerCase(),
  date: (event) => event.startDate || '',
  delivery: (event) => event.deliveryDeadline || '9999-99-99',
  priority: (event) => PRIORITY_RANK[code(event.priority)] ?? 2,
  health: (event) => HEALTH_RANK[event.summary?.health] ?? 3,
  progress: (event) => event.summary?.progress?.percent ?? 0,
};

function EventBadge({ kind, value, tooltip }) {
  const labelMap = kind === 'status' ? STATUS_LABELS : kind === 'health' ? HEALTH_LABELS : kind === 'priority' ? PRIORITY_LABELS : STORAGE_LABELS;
  const label = labelMap[value] || value || '—';
  const treatment = (kind === 'priority' && ['high', 'urgent'].includes(value)) || (kind === 'status' && value === 'completed') ? 'solid' : 'soft';
  const Icon = kind === 'health' ? HEALTH_ICON[value] : null;
  return (
    <span className={`ecc-badge ecc-badge--${treatment} ecc-badge--${kind}-${value}`} title={tooltip} aria-label={`${kind}: ${label}`}>
      {Icon ? <Icon size={12} strokeWidth={2.4} aria-hidden="true" /> : null}
      {label}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Metric cards
// ---------------------------------------------------------------------------
function MetricGrid({ events, view, onSelect }) {
  return (
    <section className="ecc-metric-grid" aria-label="Event health summary">
      {METRIC_DEFS.map((def) => {
        const count = events.filter(def.predicate).length;
        const Icon = def.icon;
        const selected = view === def.key || (def.key === 'total' && view === 'all');
        return (
          <button
            type="button"
            key={def.key}
            className={`ecc-metric-card ecc-metric-card--${def.tone} ${selected ? 'ecc-metric-card--selected' : ''}`}
            onClick={() => onSelect(def.key === 'total' ? 'all' : def.key)}
            title={def.note}
          >
            <div className="ecc-metric-card__icon"><Icon size={16} strokeWidth={2} aria-hidden="true" /></div>
            <span className="ecc-metric-card__label">{def.label}</span>
            <strong className="ecc-metric-card__value">{count}</strong>
            <span className="ecc-metric-card__note">{def.note}</span>
          </button>
        );
      })}
    </section>
  );
}

function MetricGridSkeleton() {
  return (
    <section className="ecc-metric-grid" aria-hidden="true">
      {METRIC_DEFS.map((def) => (
        <div className="ecc-metric-card" key={def.key}>
          <div className="ecc-skeleton-line" style={{ width: 30, height: 30, borderRadius: 9 }} />
          <div className="ecc-skeleton-line" style={{ width: '70%', height: 10 }} />
          <div className="ecc-skeleton-line" style={{ width: '40%', height: 20 }} />
        </div>
      ))}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Toolbar
// ---------------------------------------------------------------------------
function FilterToolbar({ filters, setFilter, clients, team, onReset }) {
  const [moreOpen, setMoreOpen] = useState(false);
  const panelRef = useRef(null);
  useEffect(() => {
    if (!moreOpen) return undefined;
    function onDocClick(clickEvent) { if (panelRef.current && !panelRef.current.contains(clickEvent.target)) setMoreOpen(false); }
    function onKeyDown(keyEvent) { if (keyEvent.key === 'Escape') setMoreOpen(false); }
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKeyDown);
    return () => { document.removeEventListener('mousedown', onDocClick); document.removeEventListener('keydown', onKeyDown); };
  }, [moreOpen]);

  const activeChips = [
    filters.view !== 'all' ? { key: 'view', label: QUICK_TABS.find((tab) => tab.key === filters.view)?.label, clear: () => setFilter('view', 'all') } : null,
    filters.owner ? { key: 'owner', label: `Owner: ${filters.owner === '__unassigned__' ? 'Unassigned' : (team.find((member) => String(member.id) === filters.owner)?.name || filters.owner)}`, clear: () => setFilter('owner', '') } : null,
    filters.client ? { key: 'client', label: `Client: ${clients.find((client) => String(client.id) === filters.client)?.name || filters.client}`, clear: () => setFilter('client', '') } : null,
    filters.status ? { key: 'status', label: `Status: ${STATUS_LABELS[filters.status] || filters.status}`, clear: () => setFilter('status', '') } : null,
    filters.priority ? { key: 'priority', label: `Priority: ${PRIORITY_LABELS[filters.priority] || filters.priority}`, clear: () => setFilter('priority', '') } : null,
    filters.health ? { key: 'health', label: `Health: ${HEALTH_LABELS[filters.health] || filters.health}`, clear: () => setFilter('health', '') } : null,
    filters.storage ? { key: 'storage', label: `Storage: ${STORAGE_LABELS[filters.storage] || filters.storage}`, clear: () => setFilter('storage', '') } : null,
    filters.assigned ? { key: 'assigned', label: filters.assigned === 'assigned' ? 'Assigned' : 'Unassigned', clear: () => setFilter('assigned', '') } : null,
    filters.archived ? { key: 'archived', label: filters.archived === 'archived' ? 'Archived only' : 'Active only', clear: () => setFilter('archived', '') } : null,
    filters.studio ? { key: 'studio', label: `Studio: ${filters.studio === 'requested' ? 'Requested' : 'Not requested'}`, clear: () => setFilter('studio', '') } : null,
    filters.photography ? { key: 'photography', label: `Photography: ${filters.photography === 'assigned' ? 'Assigned' : 'Not assigned'}`, clear: () => setFilter('photography', '') } : null,
    filters.approval ? { key: 'approval', label: `Approval: ${filters.approval === 'approved' ? 'Approved' : 'Pending'}`, clear: () => setFilter('approval', '') } : null,
    (filters.deliveryFrom || filters.deliveryTo) ? { key: 'delivery', label: `Delivery: ${filters.deliveryFrom || '…'} → ${filters.deliveryTo || '…'}`, clear: () => { setFilter('deliveryFrom', ''); setFilter('deliveryTo', ''); } } : null,
    (filters.createdFrom || filters.createdTo) ? { key: 'created', label: `Created: ${filters.createdFrom || '…'} → ${filters.createdTo || '…'}`, clear: () => { setFilter('createdFrom', ''); setFilter('createdTo', ''); } } : null,
    (filters.updatedFrom || filters.updatedTo) ? { key: 'updated', label: `Updated: ${filters.updatedFrom || '…'} → ${filters.updatedTo || '…'}`, clear: () => { setFilter('updatedFrom', ''); setFilter('updatedTo', ''); } } : null,
  ].filter(Boolean);

  return (
    <section className="ecc-toolbar">
      <div className="ecc-toolbar__row">
        <label className="field ecc-search">
          <span className="sr-only">Search events</span>
          <Search size={16} strokeWidth={2} aria-hidden="true" />
          <input type="search" value={filters.q} onChange={(event) => setFilter('q', event.target.value)} placeholder="Search event, ID, client, owner, venue or location" aria-label="Search events" />
        </label>
        <label className="field"><span className="sr-only">Account Manager</span>
          <select aria-label="Account Manager" value={filters.owner} onChange={(event) => setFilter('owner', event.target.value)}>
            <option value="">All Account Managers</option>
            <option value="__unassigned__">Unassigned</option>
            {team.map((member) => <option value={member.id} key={member.id}>{member.name}</option>)}
          </select>
        </label>
        <label className="field"><span className="sr-only">Client</span>
          <select aria-label="Client" value={filters.client} onChange={(event) => setFilter('client', event.target.value)}>
            <option value="">All Clients</option>
            {clients.map((client) => <option value={client.id} key={client.id}>{client.name}</option>)}
          </select>
        </label>
        <label className="field"><span className="sr-only">Status</span>
          <select aria-label="Lifecycle status" value={filters.status} onChange={(event) => setFilter('status', event.target.value)}>
            <option value="">All Statuses</option>
            {Object.entries(STATUS_LABELS).filter(([key]) => key !== 'upcoming').map(([key, label]) => <option value={key} key={key}>{label}</option>)}
          </select>
        </label>
        <label className="field"><span className="sr-only">Priority</span>
          <select aria-label="Priority" value={filters.priority} onChange={(event) => setFilter('priority', event.target.value)}>
            <option value="">All Priorities</option>
            {['low', 'normal', 'high', 'urgent'].map((value) => <option value={value} key={value}>{PRIORITY_LABELS[value]}</option>)}
          </select>
        </label>
        <div className="ecc-more-filters" ref={panelRef}>
          <button type="button" className="secondary-button" onClick={() => setMoreOpen((value) => !value)}><Filter size={14} strokeWidth={2} aria-hidden="true" /> More Filters</button>
          {moreOpen ? (
            <div className="ecc-more-filters__panel" role="dialog" aria-label="More filters">
              <div className="ecc-more-filters__grid">
                <label className="field"><span>Operational health</span>
                  <select value={filters.health} onChange={(event) => setFilter('health', event.target.value)}>
                    <option value="">Any</option>
                    {Object.entries(HEALTH_LABELS).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
                  </select>
                </label>
                <label className="field"><span>Storage status</span>
                  <select value={filters.storage} onChange={(event) => setFilter('storage', event.target.value)}>
                    <option value="">Any</option>
                    {Object.entries(STORAGE_LABELS).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
                  </select>
                </label>
                <label className="field"><span>Studio status</span>
                  <select value={filters.studio} onChange={(event) => setFilter('studio', event.target.value)}>
                    <option value="">Any</option><option value="requested">Requested</option><option value="not_requested">Not requested</option>
                  </select>
                </label>
                <label className="field"><span>Photography status</span>
                  <select value={filters.photography} onChange={(event) => setFilter('photography', event.target.value)}>
                    <option value="">Any</option><option value="assigned">Assigned</option><option value="not_assigned">Not assigned</option>
                  </select>
                </label>
                <label className="field"><span>Approval status</span>
                  <select value={filters.approval} onChange={(event) => setFilter('approval', event.target.value)}>
                    <option value="">Any</option><option value="approved">Approved</option><option value="pending">Pending</option>
                  </select>
                </label>
                <label className="field"><span>Assigned / Unassigned</span>
                  <select value={filters.assigned} onChange={(event) => setFilter('assigned', event.target.value)}>
                    <option value="">Any</option><option value="assigned">Assigned</option><option value="unassigned">Unassigned</option>
                  </select>
                </label>
                <label className="field"><span>Active / Archived</span>
                  <select value={filters.archived} onChange={(event) => setFilter('archived', event.target.value)}>
                    <option value="">Any</option><option value="active">Active only</option><option value="archived">Archived only</option>
                  </select>
                </label>
                <div />
                <label className="field"><span>Delivery deadline from</span><input type="date" value={filters.deliveryFrom} onChange={(event) => setFilter('deliveryFrom', event.target.value)} /></label>
                <label className="field"><span>Delivery deadline to</span><input type="date" value={filters.deliveryTo} onChange={(event) => setFilter('deliveryTo', event.target.value)} /></label>
                <label className="field"><span>Created from</span><input type="date" value={filters.createdFrom} onChange={(event) => setFilter('createdFrom', event.target.value)} /></label>
                <label className="field"><span>Created to</span><input type="date" value={filters.createdTo} onChange={(event) => setFilter('createdTo', event.target.value)} /></label>
                <label className="field"><span>Last updated from</span><input type="date" value={filters.updatedFrom} onChange={(event) => setFilter('updatedFrom', event.target.value)} /></label>
                <label className="field"><span>Last updated to</span><input type="date" value={filters.updatedTo} onChange={(event) => setFilter('updatedTo', event.target.value)} /></label>
              </div>
              <div className="ecc-more-filters__footer">
                <button type="button" className="text-button" onClick={onReset}>Reset all</button>
                <button type="button" className="primary-button" onClick={() => setMoreOpen(false)}>Apply</button>
              </div>
            </div>
          ) : null}
        </div>
        <button type="button" className="secondary-button" onClick={onReset}>Reset</button>
      </div>
      {activeChips.length ? (
        <div className="ecc-toolbar__chips">
          {activeChips.map((chip) => <span className="ecc-chip" key={chip.key}>{chip.label} <button type="button" onClick={chip.clear} aria-label={`Remove filter ${chip.label}`}><X size={12} strokeWidth={2.5} aria-hidden="true" /></button></span>)}
        </div>
      ) : null}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Quick tabs
// ---------------------------------------------------------------------------
function QuickTabs({ events, view, onSelect }) {
  return (
    <nav className="ecc-tabs" role="tablist" aria-label="Quick event views">
      {QUICK_TABS.filter((tab) => tab.key !== 'all').map((tab) => {
        const count = events.filter(tab.predicate).length;
        return (
          <button key={tab.key} type="button" role="tab" aria-selected={view === tab.key} className="ecc-tab" onClick={() => onSelect(tab.key)}>
            {tab.label} <span className="ecc-tab__count">{count}</span>
          </button>
        );
      })}
    </nav>
  );
}

// ---------------------------------------------------------------------------
// Row actions menu
// ---------------------------------------------------------------------------
function RowActionsMenu({ event, permissions, onOpenWorkspace, onEdit, onReassign, onChangeStatus, onArchive, onRetryStorage, onViewActivity }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    function onDocClick(clickEvent) { if (ref.current && !ref.current.contains(clickEvent.target)) setOpen(false); }
    function onKeyDown(keyEvent) { if (keyEvent.key === 'Escape') setOpen(false); }
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKeyDown);
    return () => { document.removeEventListener('mousedown', onDocClick); document.removeEventListener('keydown', onKeyDown); };
  }, [open]);
  const can = (permission) => permissions.has('*') || permissions.has(permission);
  return (
    <div className="ecc-actions-menu" ref={ref}>
      <button type="button" className="ecc-actions-menu__trigger" aria-label="Event actions" aria-haspopup="true" aria-expanded={open} onClick={(clickEvent) => { clickEvent.stopPropagation(); setOpen((value) => !value); }}>
        <MoreHorizontal size={16} strokeWidth={2} aria-hidden="true" />
      </button>
      {open ? (
        <div className="ecc-actions-menu__panel" onClick={(clickEvent) => { clickEvent.stopPropagation(); setOpen(false); }}>
          <button type="button" onClick={() => onOpenWorkspace(event)}>Open Workspace</button>
          {can('account_manager_admin.events.update') ? <button type="button" onClick={() => onEdit(event)}>Edit Event</button> : null}
          {can('account_manager_admin.events.assign') || can('account_manager_admin.events.reassign') ? <button type="button" onClick={() => onReassign(event)}>{event.accountManagerUserId ? 'Reassign Owner' : 'Assign Owner'}</button> : null}
          {can('account_manager_admin.events.update') ? <button type="button" onClick={() => onChangeStatus(event)}>Change Status</button> : null}
          <button type="button" onClick={() => onViewActivity(event)}>View Activity</button>
          <button type="button" onClick={() => window.open(`/account-manager-admin/media?eventId=${encodeURIComponent(event.id)}`, '_self')}>Open Media Review</button>
          <button type="button" onClick={() => window.open(`/account-manager-admin/proposals?eventId=${encodeURIComponent(event.id)}`, '_self')}>Open Proposals</button>
          {event.oneDriveFolderUrl ? <button type="button" onClick={() => window.open(event.oneDriveFolderUrl, '_blank', 'noopener,noreferrer')}>Open OneDrive <ExternalLink size={13} strokeWidth={2} aria-hidden="true" /></button> : null}
          {event.summary?.storageStatus === 'failed' && can('account_manager_admin.events.update') ? <button type="button" onClick={() => onRetryStorage(event)}>Retry OneDrive Sync</button> : null}
          {can('account_manager_admin.events.archive') && !isClosed(event) ? <><div className="ecc-actions-menu__divider" /><button type="button" className="danger" onClick={() => onArchive(event)}>Archive Event</button></> : null}
        </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Table
// ---------------------------------------------------------------------------
function EventTable({ events, loading, selectedId, selectedIds, onToggleSelect, onSelectRow, onOpenWorkspace, sort, dir, onSort, permissions, rowHandlers }) {
  if (loading) {
    return (
      <div className="ecc-table-wrap">
        <table className="ecc-table"><tbody>
          {Array.from({ length: 6 }).map((_, index) => (
            <tr className="ecc-row ecc-row--skeleton" key={index}>
              <td colSpan={10}><div className="ecc-skeleton-line" style={{ height: 56 }} /></td>
            </tr>
          ))}
        </tbody></table>
      </div>
    );
  }
  const sortHeader = (key, label) => (
    <th scope="col" key={key}>
      <button type="button" className="text-button" onClick={() => onSort(key)} style={{ fontWeight: 800 }}>
        {label}{sort === key ? (dir === 'asc' ? ' ↑' : ' ↓') : ''}
      </button>
    </th>
  );
  return (
    <>
      <div className="ecc-table-wrap">
        <table className="ecc-table">
          <thead>
            <tr>
              <th scope="col"><span className="sr-only">Select</span></th>
              {sortHeader('name', 'Event')}
              {sortHeader('date', 'Date & Venue')}
              <th scope="col">Status</th>
              {sortHeader('health', 'Health')}
              {sortHeader('priority', 'Priority')}
              <th scope="col">Owner</th>
              {sortHeader('delivery', 'Delivery')}
              {sortHeader('progress', 'Progress')}
              <th scope="col">Storage</th>
              <th scope="col"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {events.map((event) => {
              const delivery = deliveryInfo(event);
              const progress = event.summary?.progress || { completed: 0, total: 6, percent: 0, steps: [] };
              const progressTooltip = progress.steps.map((step) => `${step.label}: ${step.done ? 'Done' : 'Pending'}`).join('\n');
              const selected = String(event.id) === String(selectedId);
              return (
                <tr
                  key={event.id}
                  className={`ecc-row ${selected ? 'ecc-row--selected' : ''}`}
                  tabIndex={0}
                  onClick={() => onSelectRow(event.id)}
                  onDoubleClick={() => onOpenWorkspace(event)}
                  onKeyDown={(keyEvent) => { if (keyEvent.key === 'Enter' || keyEvent.key === ' ') { keyEvent.preventDefault(); onSelectRow(event.id); } }}
                  aria-selected={selected}
                >
                  <td onClick={(clickEvent) => clickEvent.stopPropagation()}>
                    <input type="checkbox" className="ecc-checkbox" checked={selectedIds.has(String(event.id))} onChange={() => onToggleSelect(event.id)} aria-label={`Select ${event.name}`} />
                  </td>
                  <td>
                    <div className="ecc-cell-event">
                      <span className="ecc-cell-event__code">{event.eventCode}</span>
                      <span className="ecc-cell-event__name">{event.name || 'Untitled event'}</span>
                      <span className="ecc-cell-event__client">{event.clientName}</span>
                    </div>
                  </td>
                  <td>
                    <div className="ecc-cell-when">
                      <span className="ecc-cell-when__date">{formatEventDate(event)}</span>
                      <span className="ecc-cell-when__venue"><MapPin size={11} strokeWidth={2} aria-hidden="true" />{event.venue || 'No venue'}</span>
                    </div>
                  </td>
                  <td><EventBadge kind="status" value={code(event.status)} /></td>
                  <td><EventBadge kind="health" value={event.summary?.health || 'healthy'} tooltip={HEALTH_TOOLTIP[event.summary?.health]} /></td>
                  <td><EventBadge kind="priority" value={code(event.priority) || 'normal'} /></td>
                  <td>
                    {event.accountManagerUserId ? (
                      <div className="ecc-cell-owner">
                        <span className="ecc-cell-owner__avatar">{event.accountManagerInitials || initials(event.accountManagerName)}</span>
                        <div><div className="ecc-cell-owner__name">{event.accountManagerName}</div></div>
                      </div>
                    ) : (
                      <button type="button" className="ecc-assign-owner-btn" onClick={(clickEvent) => { clickEvent.stopPropagation(); rowHandlers.onReassign(event); }}>
                        <UserPlus size={12} strokeWidth={2.4} aria-hidden="true" /> Assign Owner
                      </button>
                    )}
                  </td>
                  <td>
                    <div className="ecc-cell-delivery">
                      <span className={`ecc-delivery-text ecc-delivery-text--${delivery.tone}`}>{delivery.text}</span>
                    </div>
                  </td>
                  <td>
                    <div className="ecc-progress" title={progressTooltip}>
                      <div className="ecc-progress__track"><div className="ecc-progress__fill" style={{ width: `${progress.percent}%` }} /></div>
                      <span className="ecc-progress__label">{progress.completed} of {progress.total} steps</span>
                    </div>
                  </td>
                  <td>
                    <div className="ecc-cell-storage">
                      <EventBadge kind="storage" value={event.summary?.storageStatus || 'queued'} tooltip={STORAGE_TOOLTIP[event.summary?.storageStatus]} />
                      {event.summary?.storageStatus === 'failed' ? (
                        <button type="button" className="ecc-storage-retry" title="Retry OneDrive sync" aria-label="Retry OneDrive sync" onClick={(clickEvent) => { clickEvent.stopPropagation(); rowHandlers.onRetryStorage(event); }}>
                          <RefreshCw size={14} strokeWidth={2.2} aria-hidden="true" />
                        </button>
                      ) : null}
                    </div>
                  </td>
                  <td onClick={(clickEvent) => clickEvent.stopPropagation()}>
                    <RowActionsMenu event={event} permissions={permissions} {...rowHandlers} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="ecc-card-list">
        {events.map((event) => {
          const delivery = deliveryInfo(event);
          return (
            <article className="ecc-event-card" key={event.id} onClick={() => onOpenWorkspace(event)}>
              <div className="ecc-event-card__top">
                <div>
                  <div className="ecc-cell-event__code">{event.eventCode}</div>
                  <div className="ecc-cell-event__name">{event.name}</div>
                  <div className="ecc-cell-event__client">{event.clientName}</div>
                </div>
                <RowActionsMenu event={event} permissions={permissions} {...rowHandlers} />
              </div>
              <div className="ecc-event-card__badges">
                <EventBadge kind="status" value={code(event.status)} />
                <EventBadge kind="health" value={event.summary?.health || 'healthy'} />
                <EventBadge kind="priority" value={code(event.priority) || 'normal'} />
              </div>
              <div className="ecc-event-card__meta">
                <span>{formatEventDate(event)}</span>
                <span>{event.venue || 'No venue'}</span>
                <span className={`ecc-delivery-text ecc-delivery-text--${delivery.tone}`}>{delivery.text}</span>
                <span>{event.accountManagerName || 'Unassigned'}</span>
              </div>
            </article>
          );
        })}
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Detail panel (used inline as sticky aside, as a mobile drawer, and on the
// dedicated /events/:id route)
// ---------------------------------------------------------------------------
const DETAIL_TABS = ['overview', 'workflow', 'deliverables', 'storage', 'activity'];

function EventDetailPanel({ eventId, listEvent, team = [], onOpenWorkspace, onEdit, onReassign, onArchive, permissions, onCloseMobile, fullPage = false }) {
  const [tab, setTab] = useState('overview');
  useEffect(() => setTab('overview'), [eventId]);
  const workspace = useAdminResource(() => (eventId ? accountManagerAdminApi.event(eventId) : Promise.resolve(null)), `event-workspace-${eventId || 'none'}`);
  const retryStorage = useAdminAction();

  if (!eventId) {
    return (
      <div className="ecc-detail-empty">
        <Calendar size={40} strokeWidth={1.5} aria-hidden="true" />
        <strong>Select an event</strong>
        <p>Choose an event from the list to view its details and workflow.</p>
      </div>
    );
  }

  if (workspace.loading && !listEvent) {
    return (
      <div style={{ padding: 20, display: 'grid', gap: 10 }}>
        <div className="ecc-skeleton-line" style={{ height: 20, width: '60%' }} />
        <div className="ecc-skeleton-line" style={{ height: 14, width: '40%' }} />
        <div className="ecc-skeleton-line" style={{ height: 120 }} />
      </div>
    );
  }

  if (workspace.error) {
    return (
      <div className="ecc-error-card">
        <strong>Unable to load this event</strong>
        <p>{workspace.error}</p>
        <button type="button" className="secondary-button" onClick={workspace.retry}>Retry</button>
      </div>
    );
  }

  const event = { ...listEvent, ...(workspace.data?.event || {}) };
  const can = (permission) => permissions.has('*') || permissions.has(permission);

  async function handleRetryStorage() {
    await retryStorage.run(() => accountManagerAdminApi.retryEventOneDrive(event.id), 'OneDrive retry started.');
    workspace.retry();
  }

  return (
    <>
      <div className="ecc-detail__header">
        <div className="ecc-detail__header-top">
          <div>
            <div className="ecc-detail__code">{event.eventCode}</div>
            <h3 className="ecc-detail__title">{event.name || 'Untitled event'}</h3>
            <div className="ecc-detail__client">{event.clientName}</div>
          </div>
          <div className="ecc-detail__actions">
            {!fullPage ? <button type="button" className="icon-button" aria-label="Close" onClick={onCloseMobile}><X size={18} strokeWidth={2} aria-hidden="true" /></button> : null}
          </div>
        </div>
        <div className="ecc-detail__badges">
          <EventBadge kind="status" value={code(event.status)} />
          <EventBadge kind="health" value={event.summary?.health || 'healthy'} tooltip={HEALTH_TOOLTIP[event.summary?.health]} />
          <EventBadge kind="priority" value={code(event.priority) || 'normal'} />
        </div>
        <div className="ecc-detail__actions">
          {!fullPage ? <button type="button" className="primary-button" onClick={() => onOpenWorkspace(event)}>Open Workspace</button> : null}
          {can('account_manager_admin.events.update') ? <button type="button" className="secondary-button" onClick={() => onEdit(event)}>Edit Event</button> : null}
          {can('account_manager_admin.events.assign') || can('account_manager_admin.events.reassign') ? <button type="button" className="secondary-button" onClick={() => onReassign(event)}>{event.accountManagerUserId ? 'Reassign' : 'Assign Owner'}</button> : null}
        </div>
      </div>

      <nav className="ecc-detail__tabs" role="tablist">
        {DETAIL_TABS.map((key) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} className="ecc-detail__tab" onClick={() => setTab(key)}>
            {key.charAt(0).toUpperCase() + key.slice(1)}
          </button>
        ))}
      </nav>

      <div className="ecc-detail__body" role="tabpanel">
        {tab === 'overview' ? (
          <>
            <div className="ecc-overview-grid">
              <div className="ecc-field"><span>Client</span><strong>{event.clientName || '—'}</strong></div>
              <div className="ecc-field"><span>Account Manager</span><strong>{event.accountManagerName || 'Unassigned'}</strong></div>
              <div className="ecc-field"><span>Event date &amp; time</span><strong>{formatEventDate(event)}</strong></div>
              <div className="ecc-field"><span>Venue / location</span><strong>{event.venue || 'No venue'}{event.city ? `, ${event.city}` : ''}</strong></div>
              <div className="ecc-field"><span>Delivery deadline</span><strong>{event.deliveryDeadline ? formatShortDate(event.deliveryDeadline) : 'No deadline'}</strong></div>
              <div className="ecc-field"><span>Priority</span><strong>{PRIORITY_LABELS[code(event.priority)] || 'Normal'}</strong></div>
              <div className="ecc-field"><span>Created by</span><strong>{team.find((member) => String(member.id) === String(event.createdBy))?.name || event.createdBy || '—'}</strong></div>
              <div className="ecc-field"><span>Last updated</span><strong>{formatDateTime(event.updatedAt)}</strong></div>
            </div>
            <div className="ecc-field--wide" style={{ display: 'grid', gap: 6 }}>
              <span style={{ fontSize: '.72rem', fontWeight: 700, color: 'var(--admin-muted)', textTransform: 'uppercase' }}>Event brief</span>
              <div className="ecc-brief-box"><p>{event.description || 'No event brief has been added.'}</p></div>
              {can('account_manager_admin.events.update') ? <button type="button" className="text-button" onClick={() => onEdit(event)}>{event.description ? 'Edit Brief' : 'Add Brief'}</button> : null}
            </div>
          </>
        ) : null}

        {tab === 'workflow' ? (
          <div className="ecc-timeline">
            {(event.summary?.progress?.steps || []).map((step, index) => {
              const stateClass = step.done ? 'ecc-timeline-item--done' : (event.summary.progress.steps[index - 1]?.done || index === 0) ? 'ecc-timeline-item--active' : '';
              return (
                <div className={`ecc-timeline-item ${stateClass}`} key={step.key}>
                  <div className="ecc-timeline-item__head">
                    <span className="ecc-timeline-item__title">{step.label}</span>
                    <EventBadge kind="status" value={step.done ? 'completed' : 'draft'} />
                  </div>
                  <span className="ecc-timeline-item__meta">{step.done ? 'Completed' : 'Not started yet'}</span>
                </div>
              );
            })}
            {!event.summary ? <p className="admin-panel-empty">Workflow data is still loading.</p> : null}
          </div>
        ) : null}

        {tab === 'deliverables' ? (
          <div className="ecc-counter-grid">
            <div className="ecc-counter-card"><strong>{workspace.data?.studioRequests?.length ?? event.summary?.counts?.studioRequests ?? 0}</strong><span>Studio Requests</span></div>
            <div className="ecc-counter-card"><strong>{workspace.data?.photographerTasks?.length ?? event.summary?.counts?.photographerTasks ?? 0}</strong><span>Photographer Tasks</span></div>
            <div className="ecc-counter-card"><strong>{workspace.data?.media?.length ?? event.summary?.counts?.media ?? 0}</strong><span>Submitted Media</span></div>
            <div className="ecc-counter-card"><strong>{(workspace.data?.packages || []).filter((item) => String(item.status).includes('review')).length}</strong><span>Pending Reviews</span></div>
            <div className="ecc-counter-card"><strong>{(workspace.data?.feedback || []).filter((item) => item.feedbackType === 'changes_requested' || item.decision === 'changes_requested').length}</strong><span>Change Requests</span></div>
            <div className="ecc-counter-card"><strong>{(workspace.data?.feedback || []).filter((item) => item.feedbackType === 'approved' || item.decision === 'approved').length}</strong><span>Approved Media</span></div>
            <div className="ecc-counter-card"><strong>{(workspace.data?.packages || []).filter((item) => item.status === 'published').length}</strong><span>Published Packages</span></div>
            <div className="ecc-counter-card"><strong>{workspace.data?.proposals?.length ?? event.summary?.counts?.proposals ?? 0}</strong><span>Proposals</span></div>
          </div>
        ) : null}

        {tab === 'storage' ? (
          <div className="ecc-overview-grid">
            <div className="ecc-field"><span>OneDrive status</span><strong><EventBadge kind="storage" value={event.summary?.storageStatus || 'queued'} /></strong></div>
            <div className="ecc-field"><span>Last provisioned</span><strong>{formatDateTime(event.oneDriveFolderProvisionedAt)}</strong></div>
            <div className="ecc-field ecc-field--wide"><span>Folder path</span><strong style={{ overflowWrap: 'anywhere' }}>{event.oneDriveFolderPath || 'Not created yet.'}</strong></div>
            <div className="ecc-field"><span>Total media files</span><strong>{event.summary?.counts?.media ?? 0}</strong></div>
            <div className="ecc-field"><span>Failed uploads</span><strong>{event.summary?.counts?.failedMedia ?? 0}</strong></div>
            {event.oneDriveError ? <div className="ecc-field ecc-field--wide"><span>Last error</span><strong style={{ color: 'var(--admin-red)' }}>{event.oneDriveError}</strong></div> : null}
            <div className="ecc-field--wide" style={{ display: 'flex', gap: 8 }}>
              {event.oneDriveFolderUrl ? <a className="secondary-button" href={event.oneDriveFolderUrl} target="_blank" rel="noreferrer">Open OneDrive</a> : null}
              {event.summary?.storageStatus === 'failed' && can('account_manager_admin.events.update') ? <button type="button" className="primary-button" disabled={retryStorage.pending} onClick={handleRetryStorage}>{retryStorage.pending ? 'Retrying…' : 'Retry Sync'}</button> : null}
            </div>
            {retryStorage.error ? <p className="message--warning" role="status">{retryStorage.error}</p> : null}
          </div>
        ) : null}

        {tab === 'activity' ? (
          <div className="ecc-activity-list">
            {(workspace.data?.activity || []).length ? workspace.data.activity.map((entry) => (
              <div className="ecc-activity-item" key={entry.id}>
                <span className="ecc-activity-item__avatar">{initials(entry.actorName)}</span>
                <div className="ecc-activity-item__body">
                  <span className="ecc-activity-item__line"><strong>{entry.actorName}</strong> {entry.detail || entry.action}</span>
                  <span className="ecc-activity-item__meta">{formatDateTime(entry.occurredAt)}</span>
                  {entry.reason ? <span className="ecc-activity-item__change">Reason: {entry.reason}</span> : null}
                  {(entry.previousValue || entry.newValue) ? <span className="ecc-activity-item__change">{entry.previousValue || '—'} → {entry.newValue || '—'}</span> : null}
                </div>
              </div>
            )) : <p className="admin-panel-empty">No activity recorded yet.</p>}
          </div>
        ) : null}
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Bulk action bar
// ---------------------------------------------------------------------------
function BulkActionBar({ count, onAssign, onPriority, onExport, onArchive, onClear, canArchive }) {
  return (
    <div className="ecc-bulk-bar">
      <span>{count} event{count === 1 ? '' : 's'} selected</span>
      <div className="ecc-bulk-bar__actions">
        <button type="button" className="secondary-button" onClick={onAssign}>Assign Owner</button>
        <button type="button" className="secondary-button" onClick={onPriority}>Change Priority</button>
        <button type="button" className="secondary-button" onClick={onExport}>Export</button>
        {canArchive ? <button type="button" className="secondary-button danger" onClick={onArchive}>Archive</button> : null}
        <button type="button" className="text-button" onClick={onClear}>Clear Selection</button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main page
// ---------------------------------------------------------------------------
export function AccountManagerAdminEventsPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const permissions = useMemo(() => new Set(user?.permissions || []), [user]);
  const [searchParams, setSearchParams] = useSearchParams();
  const queryString = searchParams.toString();
  const filters = useMemo(() => filtersFromParams(searchParams), [queryString]);

  const [revision, setRevision] = useState(0);
  const resource = useAdminResource(() => Promise.all([
    accountManagerAdminApi.events({ pageSize: 100 }),
    accountManagerAdminApi.clients({ pageSize: 100 }),
    accountManagerAdminApi.team({ pageSize: 100 }),
  ]).then(([events, clients, team]) => ({ events: adminItems(events), clients: adminItems(clients), team: adminItems(team) })), `events-cc:${revision}`);

  const events = resource.data?.events || [];
  const clients = resource.data?.clients || [];
  const team = resource.data?.team || [];

  const [selectedIds, setSelectedIds] = useState(new Set());
  const [createOpen, setCreateOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState(null);
  const [reassigningEvent, setReassigningEvent] = useState(null);
  const [statusPromptEvent, setStatusPromptEvent] = useState(null);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const [bulkPopover, setBulkPopover] = useState(null);
  const bulkAction = useAdminAction();
  const rowAction = useAdminAction();

  const PAGINATION_RESETTING_KEYS = useMemo(() => new Set([
    'q', 'owner', 'client', 'status', 'priority', 'view', 'health', 'storage', 'assigned', 'archived',
    'studio', 'photography', 'approval', 'deliveryFrom', 'deliveryTo', 'createdFrom', 'createdTo', 'updatedFrom', 'updatedTo',
  ]), []);
  function setFilter(key, value) {
    const next = { ...filters, [key]: value };
    if (PAGINATION_RESETTING_KEYS.has(key)) next.page = 1;
    setSearchParams(paramsFromFilters(next));
  }
  function resetFilters() {
    setSearchParams(paramsFromFilters({ ...filtersFromParams(new URLSearchParams()), selected: filters.selected }));
  }
  function selectView(view) { setFilter('view', view); }

  const filteredEvents = useMemo(() => events.filter((event) => eventMatchesFilters(event, filters)), [events, filters]);
  const sortedEvents = useMemo(() => {
    const sortFn = SORT_FNS[filters.sort] || SORT_FNS.date;
    const sorted = [...filteredEvents].sort((left, right) => {
      const a = sortFn(left); const b = sortFn(right);
      if (a < b) return filters.dir === 'asc' ? -1 : 1;
      if (a > b) return filters.dir === 'asc' ? 1 : -1;
      return 0;
    });
    return sorted;
  }, [filteredEvents, filters.sort, filters.dir]);

  const total = sortedEvents.length;
  const pages = Math.max(1, Math.ceil(total / filters.pageSize));
  const page = Math.min(filters.page, pages);
  const pagedEvents = sortedEvents.slice((page - 1) * filters.pageSize, page * filters.pageSize);

  const selectedEvent = events.find((event) => String(event.id) === String(filters.selected)) || null;

  useEffect(() => {
    if (!filters.selected && pagedEvents[0]?.id) setFilter('selected', String(pagedEvents[0].id));
  }, [pagedEvents.length]); // eslint-disable-line react-hooks/exhaustive-deps

  function selectRow(id) { setFilter('selected', String(id)); setMobileDetailOpen(true); }
  function toggleSelectId(id) {
    setSelectedIds((current) => {
      const next = new Set(current);
      const key = String(id);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  }
  function sortBy(key) {
    if (filters.sort === key) setFilter('dir', filters.dir === 'asc' ? 'desc' : 'asc');
    else { setSearchParams(paramsFromFilters({ ...filters, sort: key, dir: 'asc' })); }
  }
  function refreshAll() { setRevision((value) => value + 1); resource.retry(); }
  function openWorkspace(event) { navigate(`/account-manager-admin/events/${event.id}`); }

  async function archiveOne(event) {
    if (!window.confirm(`Archive ${event.name}? This ends its Account Manager assignment.`)) return;
    await rowAction.run(() => accountManagerAdminApi.archiveEvent(event.id, {}), 'Event archived.');
    refreshAll();
  }
  async function retryStorage(event) {
    await rowAction.run(() => accountManagerAdminApi.retryEventOneDrive(event.id), 'OneDrive retry started.');
    refreshAll();
  }
  async function changeStatus(event, status) {
    await rowAction.run(() => accountManagerAdminApi.updateEvent(event.id, { status }), 'Status updated.');
    setStatusPromptEvent(null);
    refreshAll();
  }

  const rowHandlers = {
    onOpenWorkspace: openWorkspace,
    onEdit: (event) => setEditingEvent(event),
    onReassign: (event) => setReassigningEvent(event),
    onChangeStatus: (event) => setStatusPromptEvent(event),
    onArchive: archiveOne,
    onRetryStorage: retryStorage,
    onViewActivity: (event) => selectRow(event.id),
  };

  const canCreate = permissions.has('*') || permissions.has('account_manager_admin.events.create');
  const canArchiveBulk = permissions.has('*') || permissions.has('account_manager_admin.events.archive');

  async function bulkAssign(accountManagerId, reason) {
    const ids = [...selectedIds];
    await bulkAction.run(() => Promise.all(ids.map((id) => {
      const target = events.find((event) => String(event.id) === id);
      return accountManagerAdminApi.assignEvent(id, { accountManagerId, reason }, Boolean(target?.accountManagerUserId));
    })), `Assigned ${ids.length} event(s).`);
    setBulkPopover(null); setSelectedIds(new Set()); refreshAll();
  }
  async function bulkPriority(priority) {
    const ids = [...selectedIds];
    await bulkAction.run(() => Promise.all(ids.map((id) => accountManagerAdminApi.updateEvent(id, { priority }))), `Updated priority for ${ids.length} event(s).`);
    setBulkPopover(null); setSelectedIds(new Set()); refreshAll();
  }
  async function bulkArchive() {
    const ids = [...selectedIds];
    if (!window.confirm(`Archive ${ids.length} selected event(s)?`)) return;
    await bulkAction.run(() => Promise.all(ids.map((id) => accountManagerAdminApi.archiveEvent(id, {}))), `Archived ${ids.length} event(s).`);
    setSelectedIds(new Set()); refreshAll();
  }

  if (resource.error) {
    return (
      <section className="ecc portal-page account-manager-admin-page">
        <div className="ecc-error-card">
          <strong>Unable to load events</strong>
          <p>{resource.error}</p>
          <button type="button" className="secondary-button" onClick={refreshAll}>Retry</button>
        </div>
      </section>
    );
  }

  return (
    <section className="ecc portal-page account-manager-admin-page">
      <header className="ecc-header">
        <div className="ecc-header__title">
          <p className="eyebrow">Account Manager Admin</p>
          <h2>All Events</h2>
          <p className="ecc-subtitle">Monitor event ownership, deadlines, production workflows, media delivery and operational health.</p>
        </div>
        <div className="ecc-header__actions">
          {canCreate ? <button type="button" className="primary-button" onClick={() => setCreateOpen(true)}><Plus size={16} strokeWidth={2.4} aria-hidden="true" /> Create Event</button> : null}
          <button type="button" className="icon-button" aria-label="Refresh" title="Refresh" onClick={refreshAll} disabled={resource.loading}><RefreshCw size={16} strokeWidth={1.9} className={resource.loading ? 'is-spinning' : ''} aria-hidden="true" /></button>
          <button type="button" className="secondary-button" onClick={() => exportEventsCsv(sortedEvents)}><Download size={16} strokeWidth={2} aria-hidden="true" /> Export</button>
        </div>
      </header>

      {resource.loading ? <MetricGridSkeleton /> : <MetricGrid events={events} view={filters.view} onSelect={selectView} />}

      <FilterToolbar filters={filters} setFilter={setFilter} clients={clients} team={team} onReset={resetFilters} />

      <QuickTabs events={events} view={filters.view} onSelect={selectView} />

      {selectedIds.size ? (
        <BulkActionBar
          count={selectedIds.size}
          canArchive={canArchiveBulk}
          onAssign={() => setBulkPopover('assign')}
          onPriority={() => setBulkPopover('priority')}
          onExport={() => exportEventsCsv(events.filter((event) => selectedIds.has(String(event.id))))}
          onArchive={bulkArchive}
          onClear={() => setSelectedIds(new Set())}
        />
      ) : null}
      {bulkPopover === 'assign' ? (
        <div className="ecc-more-filters__panel" style={{ position: 'static' }}>
          <BulkAssignForm team={team} pending={bulkAction.pending} onSubmit={bulkAssign} onCancel={() => setBulkPopover(null)} />
        </div>
      ) : null}
      {bulkPopover === 'priority' ? (
        <div className="ecc-more-filters__panel" style={{ position: 'static' }}>
          <BulkPriorityForm pending={bulkAction.pending} onSubmit={bulkPriority} onCancel={() => setBulkPopover(null)} />
        </div>
      ) : null}
      {bulkAction.error ? <p className="message--warning" role="status">{bulkAction.error}</p> : null}

      {!resource.loading && !events.length ? (
        <div className="ecc-empty-card">
          <strong>No events yet</strong>
          <p>Create the first event for this department to start tracking it here.</p>
          {canCreate ? <button type="button" className="primary-button" onClick={() => setCreateOpen(true)}>+ Create Event</button> : null}
        </div>
      ) : !resource.loading && !pagedEvents.length ? (
        <div className="ecc-empty-card">
          <strong>No events match these filters</strong>
          <p>Try adjusting or resetting your search and filters.</p>
          <button type="button" className="secondary-button" onClick={resetFilters}>Reset filters</button>
        </div>
      ) : (
        <div className="ecc-workspace">
          <div className="ecc-workspace__table">
            <EventTable
              events={pagedEvents}
              loading={resource.loading}
              selectedId={filters.selected}
              selectedIds={selectedIds}
              onToggleSelect={toggleSelectId}
              onSelectRow={selectRow}
              onOpenWorkspace={openWorkspace}
              sort={filters.sort}
              dir={filters.dir}
              onSort={sortBy}
              permissions={permissions}
              rowHandlers={rowHandlers}
            />
            <div className="ecc-pagination">
              <span className="ecc-pagination__summary">Showing {total ? (page - 1) * filters.pageSize + 1 : 0}–{Math.min(page * filters.pageSize, total)} of {total} events</span>
              <div className="ecc-pagination__size">
                <label>Rows per page: <select value={filters.pageSize} onChange={(event) => setFilter('pageSize', Number(event.target.value))}>
                  {[25, 50, 100].map((size) => <option value={size} key={size}>{size}</option>)}
                </select></label>
              </div>
              <div className="ecc-pagination__controls">
                <button type="button" disabled={page <= 1} onClick={() => setFilter('page', page - 1)} aria-label="Previous page"><ChevronLeft size={16} strokeWidth={2} aria-hidden="true" /></button>
                {Array.from({ length: pages }).slice(0, 7).map((_, index) => (
                  <button type="button" key={index} aria-current={page === index + 1} onClick={() => setFilter('page', index + 1)}>{index + 1}</button>
                ))}
                <button type="button" disabled={page >= pages} onClick={() => setFilter('page', page + 1)} aria-label="Next page"><ChevronRight size={16} strokeWidth={2} aria-hidden="true" /></button>
              </div>
            </div>
          </div>

          <aside className={`ecc-workspace__detail ${mobileDetailOpen ? 'ecc-workspace__detail--open' : ''}`}>
            <EventDetailPanel
              eventId={filters.selected}
              listEvent={selectedEvent}
              team={team}
              permissions={permissions}
              onOpenWorkspace={openWorkspace}
              onEdit={(event) => setEditingEvent(event)}
              onReassign={(event) => setReassigningEvent(event)}
              onArchive={archiveOne}
              onCloseMobile={() => setMobileDetailOpen(false)}
            />
          </aside>
          <div className={`ecc-mobile-detail-backdrop ${mobileDetailOpen ? 'ecc-mobile-detail-backdrop--open' : ''}`} onClick={() => setMobileDetailOpen(false)} />
        </div>
      )}

      {rowAction.error ? <p className="message--warning" role="status">{rowAction.error}</p> : null}

      {createOpen ? <EventFormDrawer clients={clients} team={team} onClose={() => setCreateOpen(false)} onSaved={() => { setCreateOpen(false); refreshAll(); }} /> : null}
      {editingEvent ? <EventFormDrawer event={editingEvent} clients={clients} team={team} onClose={() => setEditingEvent(null)} onSaved={() => { setEditingEvent(null); refreshAll(); }} /> : null}
      {reassigningEvent ? <ReassignEventModal event={reassigningEvent} team={team} events={events} onClose={() => setReassigningEvent(null)} onCompleted={() => { setReassigningEvent(null); refreshAll(); }} /> : null}
      {statusPromptEvent ? (
        <div className="admin-drawer-backdrop" role="presentation" onClick={() => setStatusPromptEvent(null)}>
          <aside className="admin-management-drawer" style={{ width: 'min(420px, 92vw)' }} role="dialog" aria-modal="true" aria-label="Change Status" onClick={(event) => event.stopPropagation()}>
            <header><div><p className="eyebrow">{statusPromptEvent.eventCode}</p><h3>Change Status</h3></div><button type="button" className="icon-button" aria-label="Close" onClick={() => setStatusPromptEvent(null)}><X size={18} strokeWidth={2} aria-hidden="true" /></button></header>
            <div style={{ padding: 20, display: 'grid', gap: 8 }}>
              {rowAction.error ? <p className="message--warning" role="status">{rowAction.error}</p> : null}
              {Object.keys(STATUS_LABELS).filter((key) => key !== 'upcoming').map((status) => (
                <button type="button" key={status} className={code(statusPromptEvent.status) === status ? 'primary-button' : 'secondary-button'} disabled={rowAction.pending} onClick={() => changeStatus(statusPromptEvent, status)}>
                  {STATUS_LABELS[status]}
                </button>
              ))}
            </div>
          </aside>
        </div>
      ) : null}
    </section>
  );
}

function BulkAssignForm({ team, pending, onSubmit, onCancel }) {
  const [accountManagerId, setAccountManagerId] = useState('');
  const [reason, setReason] = useState('');
  return (
    <form onSubmit={(event) => { event.preventDefault(); onSubmit(accountManagerId, reason); }} style={{ display: 'grid', gap: 10 }}>
      <label className="field"><span>Assign selected events to</span>
        <select required value={accountManagerId} onChange={(event) => setAccountManagerId(event.target.value)}>
          <option value="">Select Account Manager</option>
          {team.map((member) => <option value={member.id} key={member.id}>{member.name}</option>)}
        </select>
      </label>
      <label className="field"><span>Reason (required if reassigning)</span><input value={reason} onChange={(event) => setReason(event.target.value)} /></label>
      <div className="ecc-more-filters__footer">
        <button type="button" className="text-button" onClick={onCancel}>Cancel</button>
        <button type="submit" className="primary-button" disabled={pending || !accountManagerId}>{pending ? 'Assigning…' : 'Assign'}</button>
      </div>
    </form>
  );
}

function BulkPriorityForm({ pending, onSubmit, onCancel }) {
  const [priority, setPriority] = useState('normal');
  return (
    <form onSubmit={(event) => { event.preventDefault(); onSubmit(priority); }} style={{ display: 'grid', gap: 10 }}>
      <label className="field"><span>Set priority to</span>
        <select value={priority} onChange={(event) => setPriority(event.target.value)}>
          {['low', 'normal', 'high', 'urgent'].map((value) => <option value={value} key={value}>{PRIORITY_LABELS[value]}</option>)}
        </select>
      </label>
      <div className="ecc-more-filters__footer">
        <button type="button" className="text-button" onClick={onCancel}>Cancel</button>
        <button type="submit" className="primary-button" disabled={pending}>{pending ? 'Updating…' : 'Update Priority'}</button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Dedicated full-page event workspace (/account-manager-admin/events/:id)
// ---------------------------------------------------------------------------
export function AccountManagerAdminEventDetailPage({ eventId }) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const permissions = useMemo(() => new Set(user?.permissions || []), [user]);
  const [editingEvent, setEditingEvent] = useState(null);
  const [reassigningEvent, setReassigningEvent] = useState(null);
  const clientsResource = useAdminResource(() => accountManagerAdminApi.clients({ pageSize: 100 }), 'event-detail-clients');
  const teamResource = useAdminResource(() => accountManagerAdminApi.team({ pageSize: 100 }), 'event-detail-team');
  const eventsResource = useAdminResource(() => accountManagerAdminApi.events({ pageSize: 100 }), 'event-detail-events');
  const [refreshKey, setRefreshKey] = useState(0);

  return (
    <section className="ecc portal-page account-manager-admin-page">
      <header className="ecc-header">
        <div className="ecc-header__title">
          <p className="eyebrow">Account Manager Admin</p>
          <h2>Event Workspace</h2>
        </div>
        <div className="ecc-header__actions">
          <button type="button" className="secondary-button" onClick={() => navigate('/account-manager-admin/events')}>All Events</button>
        </div>
      </header>
      <div className="ecc-workspace__detail" style={{ position: 'static', maxHeight: 'none' }} key={refreshKey}>
        <EventDetailPanel
          eventId={eventId}
          listEvent={null}
          team={adminItems(teamResource.data)}
          permissions={permissions}
          fullPage
          onOpenWorkspace={() => {}}
          onEdit={(event) => setEditingEvent(event)}
          onReassign={(event) => setReassigningEvent(event)}
          onArchive={() => {}}
        />
      </div>
      {editingEvent ? <EventFormDrawer event={editingEvent} clients={adminItems(clientsResource.data)} team={adminItems(teamResource.data)} onClose={() => setEditingEvent(null)} onSaved={() => { setEditingEvent(null); setRefreshKey((value) => value + 1); }} /> : null}
      {reassigningEvent ? <ReassignEventModal event={reassigningEvent} team={adminItems(teamResource.data)} events={adminItems(eventsResource.data)} onClose={() => setReassigningEvent(null)} onCompleted={() => { setReassigningEvent(null); setRefreshKey((value) => value + 1); }} /> : null}
    </section>
  );
}
