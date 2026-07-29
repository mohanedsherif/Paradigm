import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { listOneDriveFiles, resolveApiAssetUrl } from '@shared/services/api.js';
import { accountManagerApi, asAccountManagerList } from '../services/accountManagerApi.js';
import {
  AccountManagerActionMessage,
  AccountManagerField,
  AccountManagerLink,
  AccountManagerPage,
  AccountManagerPermissionBoundary,
  AccountManagerResourceState,
  AccountManagerSection,
  AccountManagerStatus,
  AccountManagerSummary,
  AccountManagerTable,
  formatAccountManagerDate,
  useAccountManagerAction,
  useAccountManagerResource,
} from '../components/AccountManagerUi.jsx';

function AuthorizedMediaPreview({ media, large = false }) {
  const { t } = useTranslation();
  const source = resolveApiAssetUrl(large ? (media.previewUrl || media.authorizedPreviewUrl) : (media.thumbnailUrl || media.previewUrl));
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [source]);
  const fileName = media.fileName || media.name || t('accountManager.pages.mediaDetail');
  if (!source || failed) {
    return (
      <div className={`authorized-media-placeholder ${large ? 'authorized-media-placeholder--large' : ''}`} role="img" aria-label={`${fileName}. ${t('accountManager.media.previewUnavailable')}`}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="10" r="2" /><path d="m4 17 5-4 3 3 3-2 5 4" /></svg>
        <strong>{fileName}</strong>
        <span>{t('accountManager.media.previewUnavailable')}</span>
      </div>
    );
  }
  if (String(media.mediaType || media.mimeType || '').toLowerCase().includes('video')) {
    return large ? <video controls preload="metadata" src={source} onError={() => setFailed(true)} /> : <video muted preload="metadata" src={source} onError={() => setFailed(true)} />;
  }
  return <img loading="lazy" src={source} alt={media.altText || media.caption || fileName} onError={() => setFailed(true)} />;
}

function mediaVersionIdForAction(media) {
  return media?.mediaVersionId || String(media?.id || '').replace(/^published:/, '');
}

function isOneDriveImage(item) {
  const mimeType = String(item?.file?.mimeType || '').toLowerCase();
  const name = String(item?.name || '').toLowerCase();
  return Boolean(item?.image) || mimeType.startsWith('image/') || /\.(avif|gif|heic|jpeg|jpg|png|webp)$/i.test(name);
}

function oneDriveThumbnail(item) {
  const thumbnail = item?.thumbnails?.[0];
  return thumbnail?.large?.url || thumbnail?.medium?.url || thumbnail?.small?.url || '';
}

function formatFileSize(value) {
  const size = Number(value || 0);
  if (!size) return '';
  if (size >= 1024 * 1024 * 1024) return `${(size / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  if (size >= 1024 * 1024) return `${(size / (1024 * 1024)).toFixed(1)} MB`;
  if (size >= 1024) return `${Math.round(size / 1024)} KB`;
  return `${size} B`;
}

function OneDriveImageSearchPanel() {
  const { t } = useTranslation();
  const [form, setForm] = useState({ search: '', path: '' });
  const [state, setState] = useState({ loading: false, error: '', items: [], searched: false });

  async function submit(event) {
    event.preventDefault();
    const search = form.search.trim();
    if (!search) return;
    setState({ loading: true, error: '', items: [], searched: true });
    try {
      const response = await listOneDriveFiles({ search, path: form.path.trim() });
      const items = (response?.data?.items || response?.items || []).filter(isOneDriveImage);
      setState({ loading: false, error: '', items, searched: true });
    } catch (error) {
      setState({ loading: false, error: error?.message || String(error), items: [], searched: true });
    }
  }

  return (
    <AccountManagerSection title={t('accountManager.media.oneDriveSearch')} description={t('accountManager.media.oneDriveSearchDescription')}>
      <form className="onedrive-media-search" onSubmit={submit}>
        <AccountManagerField label={t('accountManager.media.searchName')}><input dir="auto" value={form.search} onChange={(event) => setForm({ ...form, search: event.target.value })} placeholder={t('accountManager.media.searchPlaceholder')} /></AccountManagerField>
        <AccountManagerField label={t('accountManager.media.folderPath')}><input value={form.path} onChange={(event) => setForm({ ...form, path: event.target.value })} placeholder={t('accountManager.media.folderPathPlaceholder')} /></AccountManagerField>
        <button className="primary-button" type="submit" disabled={state.loading || !form.search.trim()}>{state.loading ? t('accountManager.media.searching') : t('accountManager.media.searchOneDrive')}</button>
      </form>
      {state.error ? <p className="message--warning" role="alert">{state.error}</p> : null}
      {state.searched && !state.loading && !state.error && !state.items.length ? <p className="muted-copy">{t('accountManager.media.noOneDriveImages')}</p> : null}
      {state.items.length ? (
        <div className="onedrive-media-grid">
          {state.items.map((item) => {
            const thumbnail = oneDriveThumbnail(item);
            return (
              <article className="onedrive-media-card" key={item.id}>
                <div className="onedrive-media-card__preview">
                  {thumbnail ? <img src={thumbnail} alt={item.name} loading="lazy" /> : <div className="authorized-media-placeholder"><strong>{item.name}</strong><span>{t('accountManager.media.previewUnavailable')}</span></div>}
                </div>
                <div className="onedrive-media-card__body">
                  <strong>{item.name}</strong>
                  <span>{[formatFileSize(item.size), formatAccountManagerDate(item.lastModifiedDateTime)].filter(Boolean).join(' / ')}</span>
                  {item.webUrl ? <a className="secondary-button" href={item.webUrl} target="_blank" rel="noreferrer">{t('accountManager.media.openInOneDrive')}</a> : null}
                </div>
              </article>
            );
          })}
        </div>
      ) : null}
    </AccountManagerSection>
  );
}

function SemanticMediaSearchPanel() {
  const { t } = useTranslation();
  const [form, setForm] = useState({
    query: '',
    clientId: '',
    eventId: '',
    category: '',
    location: '',
    dateFrom: '',
    dateTo: '',
    fileType: '',
  });
  const [state, setState] = useState({ loading: false, error: '', items: [], searched: false, model: '' });

  async function submit(event) {
    event.preventDefault();
    const query = form.query.trim();
    if (!query) return;
    setState({ loading: true, error: '', items: [], searched: true, model: '' });
    try {
      const response = await accountManagerApi.semanticMediaSearch({
        query,
        clientId: form.clientId.trim(),
        eventId: form.eventId.trim(),
        category: form.category.trim(),
        location: form.location.trim(),
        dateFrom: form.dateFrom,
        dateTo: form.dateTo,
        fileType: form.fileType,
        limit: 24,
      });
      setState({
        loading: false,
        error: '',
        items: response?.items || [],
        searched: true,
        model: [response?.modelName, response?.modelVersion].filter(Boolean).join(' / '),
      });
    } catch (error) {
      setState({ loading: false, error: error?.message || String(error), items: [], searched: true, model: '' });
    }
  }

  return (
    <AccountManagerSection title={t('accountManager.media.semanticSearch')} description={t('accountManager.media.semanticSearchDescription')}>
      <form className="onedrive-media-search onedrive-media-search--semantic" onSubmit={submit}>
        <AccountManagerField label={t('accountManager.media.semanticQuery')}><input dir="auto" value={form.query} onChange={(event) => setForm({ ...form, query: event.target.value })} placeholder={t('accountManager.media.semanticPlaceholder')} /></AccountManagerField>
        <AccountManagerField label={t('accountManager.labels.clientId')}><input value={form.clientId} onChange={(event) => setForm({ ...form, clientId: event.target.value })} placeholder={t('accountManager.media.optionalUuid')} /></AccountManagerField>
        <AccountManagerField label={t('accountManager.labels.eventId')}><input value={form.eventId} onChange={(event) => setForm({ ...form, eventId: event.target.value })} placeholder={t('accountManager.media.optionalUuid')} /></AccountManagerField>
        <AccountManagerField label={t('accountManager.labels.category')}><input value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })} /></AccountManagerField>
        <AccountManagerField label={t('accountManager.labels.location')}><input value={form.location} onChange={(event) => setForm({ ...form, location: event.target.value })} /></AccountManagerField>
        <AccountManagerField label={t('accountManager.labels.eventDate')}><input type="date" value={form.dateFrom} onChange={(event) => setForm({ ...form, dateFrom: event.target.value })} /></AccountManagerField>
        <AccountManagerField label={t('accountManager.labels.endDate')}><input type="date" value={form.dateTo} onChange={(event) => setForm({ ...form, dateTo: event.target.value })} /></AccountManagerField>
        <AccountManagerField label={t('accountManager.labels.mediaType')}><select value={form.fileType} onChange={(event) => setForm({ ...form, fileType: event.target.value })}><option value="">{t('common.all')}</option><option value="jpg">JPG</option><option value="png">PNG</option><option value="webp">WEBP</option></select></AccountManagerField>
        <button className="primary-button" type="submit" disabled={state.loading || !form.query.trim()}>{state.loading ? t('accountManager.media.searching') : t('accountManager.media.searchSemantic')}</button>
      </form>
      {state.error ? <p className="message--warning" role="alert">{state.error}</p> : null}
      {state.model ? <p className="muted-copy">{t('accountManager.media.semanticModel', { model: state.model })}</p> : null}
      {state.searched && !state.loading && !state.error && !state.items.length ? <p className="muted-copy">{t('accountManager.media.noSemanticImages')}</p> : null}
      {state.items.length ? (
        <div className="onedrive-media-grid">
          {state.items.map((item) => (
            <article className="onedrive-media-card" key={item.id}>
              <div className="onedrive-media-card__preview">
                <AuthorizedMediaPreview media={item} />
              </div>
              <div className="onedrive-media-card__body">
                <strong>{item.name}</strong>
                <span>{[item.folderPath, formatFileSize(item.size)].filter(Boolean).join(' / ')}</span>
                <span>{[item.event?.name, item.category || item.primaryCategory].filter(Boolean).join(' / ')}</span>
                <div className="studio-actions">
                  {item.oneDrive?.webUrl ? <a className="secondary-button" href={item.oneDrive.webUrl} target="_blank" rel="noreferrer">{t('accountManager.media.openInOneDrive')}</a> : null}
                  {item.downloadUrl ? <a className="primary-button" href={resolveApiAssetUrl(item.downloadUrl)}>{t('accountManager.actions.download')}</a> : null}
                </div>
              </div>
            </article>
          ))}
        </div>
      ) : null}
    </AccountManagerSection>
  );
}

export function AccountManagerMediaPage({ mediaId }) {
  const { t } = useTranslation();
  const [filters, setFilters] = useState({ search: '', eventId: '', category: '', mediaType: '' });
  const [applied, setApplied] = useState(filters);
  const key = mediaId ? `media:${mediaId}` : `media-list:${JSON.stringify(applied)}`;
  const resource = useAccountManagerResource(
    () => mediaId ? accountManagerApi.getMedia(mediaId) : accountManagerApi.listMedia(applied),
    key,
  );

  if (mediaId) {
    const media = resource.data || {};
    const actionMediaVersionId = mediaVersionIdForAction(media);
    return (
      <AccountManagerPermissionBoundary permission="account_manager.media.view_published">
        <AccountManagerPage title={media.fileName || media.name || t('accountManager.pages.mediaDetail')} actions={<AccountManagerLink to="/account-manager/media">{t('accountManager.actions.back')}</AccountManagerLink>}>
          <AccountManagerResourceState loading={resource.loading} error={resource.error} retry={resource.retry}>
            <AccountManagerSection title={t('accountManager.media.preview')}><div className="detail-preview"><AuthorizedMediaPreview media={media} large /></div></AccountManagerSection>
            <AccountManagerSection title={t('accountManager.media.details')}>
              <dl className="detail-metadata">
                <div><dt>{t('accountManager.labels.event')}</dt><dd>{media.eventName || '—'}</dd></div>
                <div><dt>{t('accountManager.labels.category')}</dt><dd>{media.category || '—'}</dd></div>
                <div><dt>{t('accountManager.labels.mediaType')}</dt><dd>{media.mediaType || '—'}</dd></div>
                <div><dt>{t('accountManager.labels.packageVersion')}</dt><dd>{media.packageVersion || media.version || '—'}</dd></div>
                <div><dt>{t('accountManager.labels.approvalState')}</dt><dd><AccountManagerStatus value={media.approvalState || media.approvalStatus} /></dd></div>
              </dl>
              <div className="studio-actions">
                <AccountManagerLink to={`/account-manager/feedback?packageId=${encodeURIComponent(media.packageId || '')}&mediaId=${encodeURIComponent(actionMediaVersionId)}`} className="secondary-button">{t('accountManager.actions.addFeedback')}</AccountManagerLink>
                <AccountManagerLink to={`/account-manager/photo-updates/new?packageId=${encodeURIComponent(media.packageId || '')}&mediaId=${encodeURIComponent(actionMediaVersionId)}&eventId=${encodeURIComponent(media.eventId || '')}`} className="secondary-button">{t('accountManager.actions.requestUpdate')}</AccountManagerLink>
                <AccountManagerLink to={`/account-manager/proposals?mediaId=${encodeURIComponent(actionMediaVersionId)}${media.eventId ? `&eventId=${encodeURIComponent(media.eventId)}` : ''}${media.clientId ? `&clientId=${encodeURIComponent(media.clientId)}` : ''}`} className="secondary-button">{t('accountManager.actions.addToProposal')}</AccountManagerLink>
                {media.allowDownload && media.downloadUrl ? <a className="primary-button" href={media.downloadUrl} rel="noreferrer">{t('accountManager.actions.download')}</a> : null}
              </div>
            </AccountManagerSection>
          </AccountManagerResourceState>
        </AccountManagerPage>
      </AccountManagerPermissionBoundary>
    );
  }

  const media = asAccountManagerList(resource.data);
  return (
    <AccountManagerPermissionBoundary permission="account_manager.media.view_published">
      <AccountManagerPage title={t('accountManager.pages.eventMedia')} description={t('accountManager.media.description')}>
        <AccountManagerSection title={t('accountManager.media.filters')}>
          <form className="field-grid field-grid--quad" onSubmit={(event) => { event.preventDefault(); setApplied(filters); }}>
            <AccountManagerField label={t('accountManager.labels.search')}><input value={filters.search} onChange={(event) => setFilters({ ...filters, search: event.target.value })} /></AccountManagerField>
            <AccountManagerField label={t('accountManager.labels.event')}><input value={filters.eventId} onChange={(event) => setFilters({ ...filters, eventId: event.target.value })} /></AccountManagerField>
            <AccountManagerField label={t('accountManager.labels.category')}><input value={filters.category} onChange={(event) => setFilters({ ...filters, category: event.target.value })} /></AccountManagerField>
            <AccountManagerField label={t('accountManager.labels.mediaType')}><select value={filters.mediaType} onChange={(event) => setFilters({ ...filters, mediaType: event.target.value })}><option value="">{t('common.all')}</option><option value="image">{t('accountManager.media.image')}</option><option value="video">{t('accountManager.media.video')}</option></select></AccountManagerField>
            <button className="secondary-button" type="submit">{t('accountManager.actions.filter')}</button>
          </form>
        </AccountManagerSection>
        <SemanticMediaSearchPanel />
        <OneDriveImageSearchPanel />
        <AccountManagerResourceState loading={resource.loading} error={resource.error} retry={resource.retry} empty={!media.length} emptyTitle={t('accountManager.states.noMedia')} emptyMessage={t('accountManager.states.noMediaMessage')}>
          <section className="asset-grid">
            {media.map((item) => (
              <article className="asset-card portal-panel" key={item.id}>
                <div className="asset-card__preview"><AuthorizedMediaPreview media={item} /></div>
                <div className="asset-card__body">
                  <div className="asset-card__heading"><strong>{item.fileName || item.name}</strong><AccountManagerStatus value={item.approvalState || item.status} /></div>
                  <p>{item.eventName || item.clientName}{' \u00b7 '}{item.category || item.mediaType}</p>
                  <AccountManagerLink to={`/account-manager/media/${encodeURIComponent(item.id)}`}>{t('accountManager.actions.preview')}</AccountManagerLink>
                </div>
              </article>
            ))}
          </section>
        </AccountManagerResourceState>
      </AccountManagerPage>
    </AccountManagerPermissionBoundary>
  );
}

const packageSections = ['new', 'waitingReview', 'changesRequested', 'approved', 'delivered', 'archived'];
const packageStatusGroup = {
  new: ['PUBLISHED', 'PUBLISHED_TO_ACCOUNT_MANAGER'],
  waitingReview: ['VIEWED', 'VIEWED_BY_ACCOUNT_MANAGER', 'IN_REVIEW', 'REPUBLISHED'],
  changesRequested: ['CHANGES_REQUESTED', 'CHANGES_REQUESTED_BY_ACCOUNT_MANAGER'],
  approved: ['APPROVED', 'APPROVED_BY_ACCOUNT_MANAGER'],
  delivered: ['DELIVERED'],
  archived: ['ARCHIVED', 'EXPIRED'],
};

export function AccountManagerPackagesPage() {
  const { t } = useTranslation();
  const [section, setSection] = useState('new');
  const resource = useAccountManagerResource(() => accountManagerApi.listPackages(), 'packages');
  const packages = asAccountManagerList(resource.data);
  const filtered = useMemo(() => packages.filter((item) => packageStatusGroup[section].includes(String(item.status || '').toUpperCase())), [packages, section]);
  const rows = filtered.map((item) => ({ ...item, displayName: item.packageName || item.name, displayVersion: item.versionNumber || item.version }));
  const columns = [
    { key: 'packageNumber', label: t('accountManager.labels.packageNumber'), render: (item) => item.packageNumber || item.id },
    { key: 'displayName', label: t('accountManager.labels.packageName') },
    { key: 'clientName', label: t('accountManager.labels.client') },
    { key: 'eventName', label: t('accountManager.labels.event') },
    { key: 'displayVersion', label: t('accountManager.labels.version') },
    { key: 'publishedAt', label: t('accountManager.labels.publishedDate'), render: (item) => formatAccountManagerDate(item.publishedAt) },
    { key: 'status', label: t('accountManager.labels.status'), render: (item) => <AccountManagerStatus value={item.status} /> },
    { key: 'actions', label: t('accountManager.labels.actions'), render: (item) => <AccountManagerLink to={`/account-manager/packages/${encodeURIComponent(item.id)}`}>{t('accountManager.actions.openPackage')}</AccountManagerLink> },
  ];
  return (
    <AccountManagerPermissionBoundary permission="account_manager.packages.view">
      <AccountManagerPage title={t('accountManager.pages.packages')} description={t('accountManager.packages.description')}>
        <div className="chip-row">{packageSections.map((key) => <button className={`filter-chip ${section === key ? 'active' : ''}`} type="button" key={key} onClick={() => setSection(key)}>{t(`accountManager.packages.${key}`)}</button>)}</div>
        <AccountManagerResourceState loading={resource.loading} error={resource.error} retry={resource.retry} empty={!filtered.length} emptyTitle={t('accountManager.states.noPackages')} emptyMessage={t('accountManager.states.noPackagesMessage')}>
          <section className="portal-panel"><AccountManagerTable columns={columns} rows={rows} /></section>
        </AccountManagerResourceState>
      </AccountManagerPage>
    </AccountManagerPermissionBoundary>
  );
}

export function AccountManagerPackageDetailPage({ packageId }) {
  const { t } = useTranslation();
  const resource = useAccountManagerResource(() => accountManagerApi.getPackage(packageId), `package:${packageId}`);
  const action = useAccountManagerAction();
  const [selectedItemId, setSelectedItemId] = useState('');
  const [feedback, setFeedback] = useState({ feedbackType: 'GENERAL_COMMENT', comment: '', priority: 'NORMAL' });
  const [changeComment, setChangeComment] = useState('');
  const pkg = resource.data || {};
  const items = asAccountManagerList(pkg.items || pkg.media);
  const versions = asAccountManagerList(pkg.versions);
  useEffect(() => {
    if (!pkg.id) return;
    accountManagerApi.markPackageViewed(pkg.id).catch(() => {});
  }, [pkg.id]);

  async function approvePackage() {
    const updated = await action.run(() => accountManagerApi.approvePackage(packageId), t('accountManager.messages.packageApproved'));
    if (updated) resource.setData(updated);
  }
  async function requestChanges() {
    const updated = await action.run(() => accountManagerApi.requestPackageChanges(packageId, { comment: changeComment }), t('accountManager.messages.changesRequested'));
    if (updated) resource.setData(updated);
  }
  async function approveItem(itemId) {
    const updated = await action.run(() => accountManagerApi.approvePackageItem(packageId, itemId), t('accountManager.messages.itemApproved'));
    if (updated) resource.retry();
  }
  async function rejectItem() {
    if (!selectedItemId || !feedback.comment.trim()) return;
    const updated = await action.run(
      () => accountManagerApi.rejectPackageItem(packageId, selectedItemId, feedback),
      t('accountManager.messages.itemRejected'),
    );
    if (updated) {
      setFeedback({ feedbackType: 'GENERAL_COMMENT', comment: '', priority: 'NORMAL' });
      resource.retry();
    }
  }
  async function addFeedback(event) {
    event.preventDefault();
    if (!selectedItemId) return;
    const created = await action.run(() => accountManagerApi.addPackageItemFeedback(packageId, selectedItemId, feedback), t('accountManager.messages.feedbackAdded'));
    if (created) setFeedback({ feedbackType: 'GENERAL_COMMENT', comment: '', priority: 'NORMAL' });
  }

  return (
    <AccountManagerPermissionBoundary permission="account_manager.packages.view">
      <AccountManagerPage title={pkg.packageName || pkg.name || t('accountManager.pages.packageDetail')} actions={<AccountManagerLink to="/account-manager/packages">{t('accountManager.actions.back')}</AccountManagerLink>}>
        <AccountManagerResourceState loading={resource.loading} error={resource.error} retry={resource.retry}>
          <AccountManagerSummary items={[
            { label: t('accountManager.labels.version'), value: pkg.versionNumber || pkg.version || '—' },
            { label: t('accountManager.labels.images'), value: pkg.imageCount ?? items.filter((item) => !String(item.mediaType).includes('video')).length },
            { label: t('accountManager.labels.videos'), value: pkg.videoCount ?? items.filter((item) => String(item.mediaType).includes('video')).length },
            { label: t('accountManager.labels.status'), value: t(`accountManager.status.${String(pkg.status || '').toUpperCase()}`, { defaultValue: pkg.status || '—' }) },
          ]} />
          <AccountManagerSection title={t('accountManager.packages.packageDetails')}>
            <dl className="detail-metadata">
              <div><dt>{t('accountManager.labels.client')}</dt><dd>{pkg.clientName || '—'}</dd></div>
              <div><dt>{t('accountManager.labels.event')}</dt><dd>{pkg.eventName || '—'}</dd></div>
              <div><dt>{t('accountManager.labels.publishedDate')}</dt><dd>{formatAccountManagerDate(pkg.publishedAt)}</dd></div>
              <div><dt>{t('accountManager.labels.expirationDate')}</dt><dd>{formatAccountManagerDate(pkg.expiresAt)}</dd></div>
              <div><dt>{t('accountManager.labels.downloadPermission')}</dt><dd>{pkg.allowDownload ? t('accountManager.labels.allowed') : t('accountManager.labels.notAllowed')}</dd></div>
            </dl>
            {pkg.studioMessage ? <p dir="auto">{pkg.studioMessage}</p> : null}
            <div className="studio-actions"><button className="primary-button" type="button" disabled={action.pending} onClick={approvePackage}>{t('accountManager.actions.approvePackage')}</button>{pkg.allowDownload && pkg.downloadUrl ? <a className="secondary-button" href={pkg.downloadUrl}>{t('accountManager.actions.downloadPackage')}</a> : null}</div>
          </AccountManagerSection>
          <AccountManagerSection title={t('accountManager.packages.mediaItems')}>
            {!items.length ? <p>{t('accountManager.states.noMediaMessage')}</p> : <div className="asset-grid">{items.map((item) => <article className={`asset-card portal-panel ${selectedItemId === item.id ? 'active' : ''}`} key={item.id}><div className="asset-card__preview"><AuthorizedMediaPreview media={item} /></div><div className="asset-card__body"><strong>{item.fileName || item.name}</strong><AccountManagerStatus value={item.accountManagerReviewState || item.approvalState || item.approvalStatus} /><div className="studio-actions"><button className="text-button" type="button" onClick={() => setSelectedItemId(item.id)}>{t('accountManager.actions.addFeedback')}</button>{pkg.individualReviewEnabled ? <><button className="text-button" type="button" onClick={() => approveItem(item.id)}>{t('accountManager.actions.approveImage')}</button><button className="text-button" type="button" onClick={() => { setSelectedItemId(item.id); setFeedback((current) => ({ ...current, feedbackType: 'CHANGE_REQUESTED', priority: 'HIGH' })); }}>{t('accountManager.actions.rejectImage')}</button></> : null}{item.allowDownload && item.downloadUrl ? <a className="text-button" href={item.downloadUrl}>{t('accountManager.actions.download')}</a> : null}</div></div></article>)}</div>}
          </AccountManagerSection>
          {selectedItemId ? <AccountManagerSection title={t('accountManager.packages.itemFeedback')}><form className="stack-form" onSubmit={addFeedback}><div className="field-grid field-grid--double"><AccountManagerField label={t('accountManager.labels.feedbackType')}><select value={feedback.feedbackType} onChange={(event) => setFeedback({ ...feedback, feedbackType: event.target.value })}>{['GENERAL_COMMENT', 'APPROVED', 'CHANGE_REQUESTED', 'REPLACE_IMAGE', 'CROP_REQUIRED', 'RETOUCH_REQUIRED', 'INCORRECT_BRANDING', 'LOW_QUALITY', 'MISSING_IMAGE', 'OTHER'].map((code) => <option key={code} value={code}>{t(`accountManager.feedback.types.${code}`)}</option>)}</select></AccountManagerField><AccountManagerField label={t('accountManager.labels.priority')}><select value={feedback.priority} onChange={(event) => setFeedback({ ...feedback, priority: event.target.value })}>{['LOW', 'NORMAL', 'HIGH', 'URGENT'].map((code) => <option key={code} value={code}>{t(`accountManager.priority.${code}`)}</option>)}</select></AccountManagerField></div><AccountManagerField label={t('accountManager.labels.comment')}><textarea required dir="auto" value={feedback.comment} onChange={(event) => setFeedback({ ...feedback, comment: event.target.value })} /></AccountManagerField><div className="studio-actions"><button className="primary-button" type="submit" disabled={action.pending}>{t('accountManager.actions.sendFeedback')}</button>{pkg.individualReviewEnabled ? <button className="secondary-button" type="button" disabled={action.pending || !feedback.comment.trim()} onClick={rejectItem}>{t('accountManager.actions.rejectImage')}</button> : null}</div></form></AccountManagerSection> : null}
          <AccountManagerSection title={t('accountManager.packages.requestChanges')}><AccountManagerField label={t('accountManager.labels.instructions')}><textarea dir="auto" value={changeComment} onChange={(event) => setChangeComment(event.target.value)} /></AccountManagerField><button className="secondary-button" type="button" disabled={!changeComment.trim() || action.pending} onClick={requestChanges}>{t('accountManager.actions.requestChanges')}</button><AccountManagerActionMessage error={action.error} success={action.success} /></AccountManagerSection>
          <AccountManagerSection title={t('accountManager.packages.previousVersions')}>{!versions.length ? <p>{t('accountManager.states.noVersions')}</p> : versions.map((version) => <article className="portal-card" key={version.id}><strong>{t('accountManager.labels.version')} {version.versionNumber}</strong><p>{formatAccountManagerDate(version.publishedAt)}{' \u00b7 '}{version.status}</p></article>)}</AccountManagerSection>
        </AccountManagerResourceState>
      </AccountManagerPage>
    </AccountManagerPermissionBoundary>
  );
}

export function AccountManagerFeedbackPage({ feedbackId }) {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const action = useAccountManagerAction();
  const [form, setForm] = useState({ packageId: params.get('packageId') || '', mediaVersionId: (params.get('mediaId') || '').replace(/^published:/, ''), feedbackType: 'GENERAL_COMMENT', comment: '', priority: 'NORMAL' });
  const resource = useAccountManagerResource(() => feedbackId ? accountManagerApi.getFeedback(feedbackId) : accountManagerApi.listFeedback(), feedbackId ? `feedback:${feedbackId}` : 'feedback');
  const feedback = resource.data || {};
  const items = feedbackId ? [] : asAccountManagerList(resource.data);
  async function submit(event) { event.preventDefault(); const created = await action.run(() => accountManagerApi.createFeedback(form), t('accountManager.messages.feedbackAdded')); if (created) resource.retry(); }
  async function reopen() { const updated = await action.run(() => accountManagerApi.reopenFeedback(feedbackId), t('accountManager.messages.feedbackReopened')); if (updated) resource.setData(updated); }
  const columns = [
    { key: 'feedbackType', label: t('accountManager.labels.feedbackType'), render: (item) => t(`accountManager.feedback.types.${String(item.feedbackType || 'GENERAL_COMMENT').toUpperCase()}`, { defaultValue: item.feedbackType }) },
    { key: 'packageName', label: t('accountManager.labels.package') },
    { key: 'fileName', label: t('accountManager.labels.mediaItem') },
    { key: 'comment', label: t('accountManager.labels.comment'), render: (item) => <span dir="auto">{item.comment}</span> },
    { key: 'status', label: t('accountManager.labels.status'), render: (item) => <AccountManagerStatus value={item.status} /> },
    { key: 'createdAt', label: t('accountManager.labels.createdDate'), render: (item) => formatAccountManagerDate(item.createdAt) },
    { key: 'actions', label: t('accountManager.labels.actions'), render: (item) => <AccountManagerLink to={`/account-manager/feedback/${encodeURIComponent(item.id)}`}>{t('accountManager.actions.open')}</AccountManagerLink> },
  ];
  if (feedbackId) return <AccountManagerPermissionBoundary permission="account_manager.feedback.create"><AccountManagerPage title={t('accountManager.pages.feedbackDetail')} actions={<AccountManagerLink to="/account-manager/feedback">{t('accountManager.actions.back')}</AccountManagerLink>}><AccountManagerResourceState loading={resource.loading} error={resource.error} retry={resource.retry}><AccountManagerSection title={feedback.feedbackType || t('accountManager.pages.feedbackDetail')}><p dir="auto">{feedback.comment}</p>{feedback.studioResponse ? <blockquote dir="auto">{feedback.studioResponse}</blockquote> : null}<AccountManagerStatus value={feedback.status} /><button className="secondary-button" type="button" onClick={reopen} disabled={action.pending}>{t('accountManager.actions.reopen')}</button><AccountManagerActionMessage error={action.error} success={action.success} /></AccountManagerSection></AccountManagerResourceState></AccountManagerPage></AccountManagerPermissionBoundary>;
  return <AccountManagerPermissionBoundary permission="account_manager.feedback.create"><AccountManagerPage title={t('accountManager.pages.feedback')} description={t('accountManager.feedback.description')}><AccountManagerSection title={t('accountManager.feedback.add')}><form className="stack-form" onSubmit={submit}><div className="field-grid field-grid--triple"><AccountManagerField label={t('accountManager.labels.packageId')}><input value={form.packageId} onChange={(event) => setForm({ ...form, packageId: event.target.value })} /></AccountManagerField><AccountManagerField label={t('accountManager.labels.mediaId')}><input value={form.mediaVersionId} onChange={(event) => setForm({ ...form, mediaVersionId: event.target.value })} /></AccountManagerField><AccountManagerField label={t('accountManager.labels.feedbackType')}><select value={form.feedbackType} onChange={(event) => setForm({ ...form, feedbackType: event.target.value })}>{['GENERAL_COMMENT', 'APPROVED', 'CHANGE_REQUESTED', 'REPLACE_IMAGE', 'CROP_REQUIRED', 'RETOUCH_REQUIRED', 'OTHER'].map((code) => <option key={code} value={code}>{t(`accountManager.feedback.types.${code}`)}</option>)}</select></AccountManagerField></div><AccountManagerField label={t('accountManager.labels.comment')}><textarea required dir="auto" value={form.comment} onChange={(event) => setForm({ ...form, comment: event.target.value })} /></AccountManagerField><button className="primary-button" type="submit" disabled={action.pending}>{t('accountManager.actions.sendFeedback')}</button><AccountManagerActionMessage error={action.error} success={action.success} /></form></AccountManagerSection><AccountManagerResourceState loading={resource.loading} error={resource.error} retry={resource.retry} empty={!items.length} emptyTitle={t('accountManager.states.noFeedback')} emptyMessage={t('accountManager.states.noFeedbackMessage')}><section className="portal-panel"><AccountManagerTable columns={columns} rows={items} /></section></AccountManagerResourceState></AccountManagerPage></AccountManagerPermissionBoundary>;
}

export function AccountManagerPhotoUpdatesPage({ requestId, create = false }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const action = useAccountManagerAction();
  const [form, setForm] = useState({ publishedPackageId: params.get('packageId') || '', eventId: params.get('eventId') || '', mediaVersionId: (params.get('mediaId') || '').replace(/^published:/, ''), reason: '', instructions: '', priority: 'NORMAL', deadline: '' });
  const resource = useAccountManagerResource(() => requestId ? accountManagerApi.getPhotoUpdate(requestId) : accountManagerApi.listPhotoUpdates(), requestId ? `photo-update:${requestId}` : 'photo-updates');
  const record = resource.data || {};
  const items = requestId ? asAccountManagerList(record.items) : asAccountManagerList(resource.data);
  async function submit(event) { event.preventDefault(); const created = await action.run(() => accountManagerApi.createPhotoUpdate(form), t('accountManager.messages.photoUpdateCreated')); if (created?.id) navigate(`/account-manager/photo-updates/${encodeURIComponent(created.id)}`); }
  const columns = [
    { key: 'requestNumber', label: t('accountManager.labels.requestNumber'), render: (item) => item.requestNumber || item.id },
    { key: 'eventName', label: t('accountManager.labels.event') },
    { key: 'reason', label: t('accountManager.labels.reason') },
    { key: 'status', label: t('accountManager.labels.status'), render: (item) => <AccountManagerStatus value={item.status} /> },
    { key: 'deadline', label: t('accountManager.labels.deadline'), render: (item) => formatAccountManagerDate(item.deadline) },
    { key: 'actions', label: t('accountManager.labels.actions'), render: (item) => <AccountManagerLink to={`/account-manager/photo-updates/${encodeURIComponent(item.id)}`}>{t('accountManager.actions.open')}</AccountManagerLink> },
  ];
  if (create) return <AccountManagerPermissionBoundary permission="account_manager.photo_updates.create"><AccountManagerPage title={t('accountManager.photoUpdates.create')} actions={<AccountManagerLink to="/account-manager/photo-updates">{t('accountManager.actions.back')}</AccountManagerLink>}><AccountManagerSection title={t('accountManager.photoUpdates.details')}><form className="stack-form" onSubmit={submit}><div className="field-grid field-grid--double"><AccountManagerField label={t('accountManager.labels.eventId')}><input required value={form.eventId} onChange={(event) => setForm({ ...form, eventId: event.target.value })} /></AccountManagerField><AccountManagerField label={t('accountManager.labels.mediaId')}><input required value={form.mediaVersionId} onChange={(event) => setForm({ ...form, mediaVersionId: event.target.value })} /></AccountManagerField><AccountManagerField label={t('accountManager.labels.priority')}><select value={form.priority} onChange={(event) => setForm({ ...form, priority: event.target.value })}>{['LOW', 'NORMAL', 'HIGH', 'URGENT'].map((code) => <option key={code}>{code}</option>)}</select></AccountManagerField><AccountManagerField label={t('accountManager.labels.deadline')}><input required type="date" value={form.deadline} onChange={(event) => setForm({ ...form, deadline: event.target.value })} /></AccountManagerField></div><AccountManagerField label={t('accountManager.labels.reason')}><input required value={form.reason} onChange={(event) => setForm({ ...form, reason: event.target.value })} /></AccountManagerField><AccountManagerField label={t('accountManager.labels.instructions')}><textarea required dir="auto" value={form.instructions} onChange={(event) => setForm({ ...form, instructions: event.target.value })} /></AccountManagerField><button className="primary-button" type="submit" disabled={action.pending}>{t('accountManager.actions.submit')}</button><AccountManagerActionMessage error={action.error} success={action.success} /></form></AccountManagerSection></AccountManagerPage></AccountManagerPermissionBoundary>;
  if (requestId) return <AccountManagerPermissionBoundary permission="account_manager.photo_updates.view_own"><AccountManagerPage title={record.requestNumber || t('accountManager.pages.photoUpdateDetail')} actions={<AccountManagerLink to="/account-manager/photo-updates">{t('accountManager.actions.back')}</AccountManagerLink>}><AccountManagerResourceState loading={resource.loading} error={resource.error} retry={resource.retry}><AccountManagerSection title={t('accountManager.photoUpdates.details')}><p dir="auto">{record.reason}</p><p dir="auto">{record.instructions}</p><AccountManagerStatus value={record.status} /></AccountManagerSection><AccountManagerSection title={t('accountManager.photoUpdates.items')}>{!items.length ? <p>{t('accountManager.states.emptyMessage')}</p> : items.map((item) => <article className="portal-card" key={item.id}><strong>{item.fileName || item.mediaVersionId}</strong><p>{item.reason}</p><AccountManagerStatus value={item.status} /></article>)}</AccountManagerSection></AccountManagerResourceState></AccountManagerPage></AccountManagerPermissionBoundary>;
  return <AccountManagerPermissionBoundary permission="account_manager.photo_updates.view_own"><AccountManagerPage title={t('accountManager.pages.photoUpdates')} description={t('accountManager.photoUpdates.description')} actions={<AccountManagerLink className="primary-button" to="/account-manager/photo-updates/new">{t('accountManager.actions.createPhotoUpdate')}</AccountManagerLink>}><AccountManagerResourceState loading={resource.loading} error={resource.error} retry={resource.retry} empty={!items.length} emptyTitle={t('accountManager.states.noPhotoUpdates')} emptyMessage={t('accountManager.states.noPhotoUpdatesMessage')}><section className="portal-panel"><AccountManagerTable columns={columns} rows={items} /></section></AccountManagerResourceState></AccountManagerPage></AccountManagerPermissionBoundary>;
}
