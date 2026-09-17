import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router';
import { resolveApiAssetUrl } from '@shared/services/api.js';
import { OneDriveMediaLibraryPage } from '@shared/portals/StudioAdminPages.jsx';
import { FeatureAnnouncement } from '@shared/onboarding/components/FeatureAnnouncement.jsx';
import { accountManagerApi, asAccountManagerList } from '../services/accountManagerApi.js';
import { EventPhotoLightbox } from '../components/EventPhotoLightbox.jsx';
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

const mediaCategories = [
  ['01_People', 'People'], ['02_Podium', 'Podium'], ['03_Stage_Setups', 'Stage setups'],
  ['04_Backdrop', 'Backdrop'], ['05_Signage', 'Signage'], ['06_Logos', 'Logos'],
  ['07_Gates', 'Gates'], ['08_Registration_Counter', 'Registration counter'],
  ['09_Ballroom_Layouts', 'Ballroom layouts'], ['10_Chairs_and_Side_Tables', 'Chairs & side tables'],
  ['11_Footer_and_Stage_Mask', 'Footer & stage mask'], ['12_Lighting_System', 'Lighting system'],
  ['13_Exhibition_Booths', 'Exhibition booths'], ['14_Mockups', 'Mockups'],
  ['15_Giveaways', 'Giveaways'], ['16_Videos', 'Videos'], ['99_Other', 'Other']
];

function mediaFiltersFromParams(params) {
  return {
    q: params.get('q') || '',
    // AI (semantic) search is not yet available to Account Managers — always
    // fall back to keyword search regardless of what's in the URL.
    mode: 'keyword',
    brandId: params.get('brandId') || '',
    eventId: params.get('eventId') || '',
    place: params.get('place') || '',
    dateFrom: params.get('dateFrom') || '',
    dateTo: params.get('dateTo') || '',
    category: params.get('category') || '',
  };
}

function mediaFilterParams(filters) {
  const params = new URLSearchParams();
  Object.entries(filters).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '' && !(key === 'mode' && value === 'semantic')) params.set(key, String(value));
  });
  return params;
}

// Published package items report approvalStatus 'approved'; organized
// photographer uploads report review_status 'SEARCHABLE' once moved into
// their final OneDrive folder. Both mean "ready to show the Account
// Manager" — see the matching comment on the reviewStatus filter in
// accountManagerCore.service.js's listAccountManagerMedia.
const READY_MEDIA_REVIEW_STATUSES = 'APPROVED,SEARCHABLE';
const SEMANTIC_SEARCH_EXAMPLES = ['blue podium', 'outdoor stage at night', 'registration counter', 'white exhibition booth'];
const KEYWORD_SEARCH_EXAMPLES = ['Aurora launch', 'Podium', 'registration counter', 'IMG_0231'];
const SEMANTIC_SEARCH_UNAVAILABLE_CODES = new Set([
  'CLIP_EMBEDDING_NOT_CONFIGURED', 'CLIP_EMBEDDING_TIMEOUT', 'CLIP_EMBEDDING_NETWORK_ERROR',
  'CLIP_EMBEDDING_REQUEST_FAILED', 'CLIP_HEALTH_FAILED',
]);

function MediaResultCard({ item, onPreview }) {
  const hasSimilarity = item.similarity !== undefined && item.similarity !== null;
  return (
    <article className="media-review-card">
      <div className="media-review-card__preview">
        <AuthorizedMediaPreview media={{ ...item, mediaType: item.mediaType || 'image' }} />
        <span className="media-review-card__type">{hasSimilarity ? 'SEMANTIC MATCH' : 'APPROVED'}</span>
      </div>
      <div className="media-review-card__body">
        <div className="media-review-card__title">
          <strong title={item.finalPath}>{item.clientName || 'Unassigned client'}</strong>
        </div>
        <p>{item.eventName || 'Unassigned event'} <span>·</span> {item.eventDate ? formatAccountManagerDate(item.eventDate) : 'Date not set'}</p>
        <p className="media-review-card__muted">{item.category || item.finalCategory || 'Uncategorized'} <span>·</span> {item.place || 'Place not set'}</p>
        {hasSimilarity ? (
          <dl className="media-review-card__meta">
            <div><dt>Match</dt><dd>{Number(item.similarity || 0).toFixed(2)}</dd></div>
          </dl>
        ) : null}
        <div className="media-review-card__actions">
          <button className="secondary-button" type="button" onClick={onPreview}>Preview</button>
        </div>
      </div>
    </article>
  );
}

// No shared paginated-list hook exists in this codebase (StudioAdminPages'
// OneDriveMediaLibraryPage manages its own cursor-based Load More state ad
// hoc) — this is a small local one covering the three accumulating lists on
// this page (event folders, semantic search, keyword search). `fetchPage`
// must resolve to { items, total, hasMore }; `total` may be null when the
// source can't report an exact count (semantic search is ranked top-K
// retrieval, not an exhaustively-counted query, so it only ever reports
// hasMore, never a true total).
function usePaginatedAccountManagerList(fetchPage, key, pageSize = 24) {
  const fetchRef = useRef(fetchPage);
  fetchRef.current = fetchPage;
  const emptyState = { items: [], total: null, hasMore: false, page: 0, loading: true, loadingMore: false, error: '', errorCode: '', errorStatus: 0 };
  const [state, setState] = useState(emptyState);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let active = true;
    setState({ ...emptyState, loading: true });
    fetchRef.current(1, pageSize)
      .then((response) => {
        if (!active) return;
        setState({ items: response.items, total: response.total ?? null, hasMore: Boolean(response.hasMore), page: 1, loading: false, loadingMore: false, error: '', errorCode: '', errorStatus: 0 });
      })
      .catch((error) => {
        if (!active) return;
        setState({ items: [], total: null, hasMore: false, page: 0, loading: false, loadingMore: false, error: error?.message || String(error), errorCode: error?.code || '', errorStatus: Number(error?.status) || 0 });
      });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, pageSize, revision]);

  function loadMore() {
    setState((current) => {
      if (current.loading || current.loadingMore || !current.hasMore) return current;
      const nextPage = current.page + 1;
      fetchRef.current(nextPage, pageSize)
        .then((response) => {
          setState((latest) => ({
            items: [...latest.items, ...response.items],
            total: response.total ?? latest.total,
            hasMore: Boolean(response.hasMore),
            page: nextPage,
            loading: false,
            loadingMore: false,
            error: '',
            errorCode: '',
            errorStatus: 0,
          }));
        })
        .catch((error) => {
          setState((latest) => ({ ...latest, loadingMore: false, error: error?.message || String(error), errorCode: error?.code || '', errorStatus: Number(error?.status) || 0 }));
        });
      return { ...current, loadingMore: true };
    });
  }

  return { ...state, loadMore, retry: () => setRevision((value) => value + 1) };
}

function MediaLoadMoreRow({ list }) {
  return (
    <div className="media-workspace-pagination">
      <span>{list.items.length}{list.total != null ? ` of ${list.total}` : ''} loaded</span>
      {list.hasMore ? (
        <button className="secondary-button" type="button" disabled={list.loadingMore} onClick={list.loadMore}>
          {list.loadingMore ? 'Loading…' : 'Load more'}
        </button>
      ) : null}
    </div>
  );
}

const ACCOUNT_MANAGER_ACCEPTED_MEDIA_PAGE_SIZE = 10;

function categoryLabel(value) {
  return String(value || '').replace(/^\d+_/, '').replace(/[_-]+/g, ' ').trim() || 'Uncategorized';
}

function toAccountManagerGalleryItem(item) {
  const name = item.fileName || item.originalFileName || item.name || 'Event photo';
  return {
    ...item,
    id: item.id,
    type: 'image',
    name,
    event: item.eventName || item.eventId || '',
    category: categoryLabel(item.finalCategory || item.reviewedCategory || item.category),
    location: item.place || '',
    date: item.eventDate || item.createdAt || '',
    size: item.fileSize || item.size || 0,
    thumbnailUrl: item.thumbnailUrl,
    downloadUrl: item.previewUrl,
    webUrl: item.oneDriveFolderUrl || ''
  };
}

function toAccountManagerEventFolderItem(event) {
  const name = event.name || event.eventName || 'Untitled event';
  return {
    id: event.id,
    type: 'folder',
    name,
    event: name,
    category: event.clientName || event.brandName || '',
    date: event.startDate || event.eventDate || event.date || '',
    folderPath: '',
  };
}

function searchAccountManagerAcceptedMedia(params = {}) {
  const hasSearchOrFilters = Boolean(String(params.q || '').trim()) || Boolean(params.category) || Boolean(params.dateFrom) || Boolean(params.dateTo) || Boolean(params.month);
  if (!params.folderId && !hasSearchOrFilters) {
    return accountManagerApi.listMediaEvents({ pageSize: 500 }).then((response) => {
      const items = asAccountManagerList(response).map(toAccountManagerEventFolderItem);
      return { items, nextCursor: '', total: items.length };
    });
  }

  const pageSize = ACCOUNT_MANAGER_ACCEPTED_MEDIA_PAGE_SIZE;
  const page = Number(params.cursor) || 1;
  return accountManagerApi.listMedia({
    search: params.q,
    eventId: params.folderId || undefined,
    category: params.category,
    dateFrom: params.dateFrom,
    dateTo: params.dateTo,
    month: params.month,
    page,
    pageSize,
    reviewStatus: READY_MEDIA_REVIEW_STATUSES,
    source: 'photographer_original',
    mediaType: 'image',
  }).then((response) => {
    const total = response.total || 0;
    return {
      items: asAccountManagerList(response).map(toAccountManagerGalleryItem),
      nextCursor: page * pageSize < total ? String(page + 1) : '',
      total,
    };
  });
}

export function AccountManagerMediaPage({ mediaId }) {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryString = searchParams.toString();
  const applied = useMemo(() => mediaFiltersFromParams(searchParams), [queryString]);
  const [filters, setFilters] = useState(applied);
  const [queryDraft, setQueryDraft] = useState(applied.q);
  const [lightbox, setLightbox] = useState(null); // { source: 'folder' | 'search', index }
  const [browseEventId, setBrowseEventId] = useState('');
  useEffect(() => setFilters(applied), [queryString]);
  useEffect(() => setQueryDraft(applied.q), [applied.q]);
  const isSemanticMode = Boolean(applied.q);
  const searchMode = applied.mode;

  const detailResource = useAccountManagerResource(
    () => (mediaId ? accountManagerApi.getMedia(mediaId) : Promise.resolve(null)),
    mediaId ? `media:${mediaId}` : 'media-detail:none',
  );
  const eventsResource = useAccountManagerResource(() => accountManagerApi.listEvents({ pageSize: 100 }), 'account-manager-media-events');

  const folderList = usePaginatedAccountManagerList(
    (page, pageSize) => (browseEventId
      ? accountManagerApi.listMedia({ eventId: browseEventId, reviewStatus: READY_MEDIA_REVIEW_STATUSES, mediaType: 'image', page, pageSize })
        .then((response) => ({ items: asAccountManagerList(response), total: response.total, hasMore: response.page * response.pageSize < response.total }))
      : Promise.resolve({ items: [], total: 0, hasMore: false })),
    `media-folder:${browseEventId}`,
    60,
  );

  const searchList = usePaginatedAccountManagerList(
    (page, pageSize) => {
      if (!isSemanticMode) return Promise.resolve({ items: [], total: null, hasMore: false });
      if (searchMode === 'keyword') {
        return accountManagerApi.listMedia({
          search: applied.q,
          eventId: applied.eventId || undefined,
          place: applied.place || undefined,
          dateFrom: applied.dateFrom || undefined,
          dateTo: applied.dateTo || undefined,
          category: applied.category || undefined,
          reviewStatus: READY_MEDIA_REVIEW_STATUSES,
          mediaType: 'image',
          page,
          pageSize,
        }).then((response) => ({ items: asAccountManagerList(response), total: response.total, hasMore: response.page * response.pageSize < response.total }));
      }
      // Semantic search is ranked top-K retrieval, not an exhaustively-counted
      // query — it only ever reports hasMore, never a true total.
      return accountManagerApi.searchMediaSemantically({
        query: applied.q,
        filters: {
          eventId: applied.eventId || undefined,
          place: applied.place || undefined,
          dateFrom: applied.dateFrom || undefined,
          dateTo: applied.dateTo || undefined,
          categoryId: applied.category || undefined,
          mediaType: 'IMAGE',
        },
        page,
        pageSize,
      }).then((response) => ({ items: response.results || [], total: null, hasMore: Boolean(response.pagination?.hasMore) }));
    },
    `media-search:${searchMode}:${queryString}`,
    24,
  );

  if (mediaId) {
    const media = detailResource.data || {};
    const actionMediaVersionId = mediaVersionIdForAction(media);
    return (
      <AccountManagerPermissionBoundary permission="account_manager.media.view_published">
        <AccountManagerPage title={media.fileName || media.name || t('accountManager.pages.mediaDetail')} actions={<AccountManagerLink to="/account-manager/media">{t('accountManager.actions.back')}</AccountManagerLink>}>
          <AccountManagerResourceState loading={detailResource.loading} error={detailResource.error} retry={detailResource.retry}>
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

  return (
    <AccountManagerPermissionBoundary permission="account_manager.media.view_published">
      <OneDriveMediaLibraryPage
        searchMedia={searchAccountManagerAcceptedMedia}
        imagesOnly
        eyebrow="Account Management / Approved Photos"
        title="Accepted Photographer Photos"
        subtitle="Search photos approved by Account Managers after photographer review."
        onShare={(item) => accountManagerApi.createMediaShareLink(item.id)}
        resolveFolderUrl={async (folder) => {
          const result = await accountManagerApi.createEventFolderShareLink(folder.id);
          return result?.shareUrl || '';
        }}
      />
    </AccountManagerPermissionBoundary>
  );

  // Non-super-admin actors never see the raw CLIP_EMBEDDING_* error code or
  // message — shared/backend/middleware/error.middleware.js sanitizes any 5xx
  // response down to a generic { code: 'PROCESSING_FAILED', error: 'Processing
  // failed...' } payload before it reaches the browser. So "is this the
  // embedding service being down" has to be inferred from the HTTP status
  // (503, or any 5xx) rather than matching the original error code, which a
  // plain Account Manager will never actually receive.
  const searchUnavailable = isSemanticMode && searchMode === 'semantic' && searchList.error && (
    searchList.errorStatus >= 500 || SEMANTIC_SEARCH_UNAVAILABLE_CODES.has(searchList.errorCode)
  );
  const events = asAccountManagerList(eventsResource.data);
  const brands = useMemo(() => Array.from(new Map(events.map((event) => [String(event.brandId || event.brandName || event.clientName || 'unassigned'), {
    id: event.brandId || event.brandName || event.clientName || 'unassigned',
    name: event.brandName || event.clientName || 'Unassigned brand',
  }])).values()).sort((left, right) => left.name.localeCompare(right.name)), [events]);
  const visibleEvents = useMemo(() => events.filter((event) => !filters.brandId || String(event.brandId || event.brandName || event.clientName || 'unassigned') === String(filters.brandId)), [events, filters.brandId]);
  const places = useMemo(() => Array.from(new Set(visibleEvents.map((event) => event.place || event.venue || event.location).filter(Boolean))).sort(), [visibleEvents]);
  const activeFilters = Object.entries(applied).filter(([key, value]) => value && key !== 'q' && key !== 'mode');

  function applyFilters(event) {
    event.preventDefault();
    setSearchParams(mediaFilterParams(filters));
  }

  function clearFilters() {
    setQueryDraft('');
    setFilters(mediaFiltersFromParams(new URLSearchParams()));
    setSearchParams({});
  }

  function submitSearch(event) {
    event.preventDefault();
    setSearchParams(mediaFilterParams({ ...applied, q: queryDraft.trim() }));
  }

  function clearSearch() {
    setQueryDraft('');
    setSearchParams(mediaFilterParams({ ...applied, q: '' }));
  }

  function updateFilter(key, value) {
    setFilters((current) => ({ ...current, [key]: value, ...(key === 'brandId' ? { eventId: '', place: '' } : {}), ...(key === 'eventId' ? { place: '' } : {}) }));
  }

  const activeList = lightbox?.source === 'folder' ? folderList : searchList;

  return (
    <AccountManagerPermissionBoundary permission="account_manager.media.view_published">
      <AccountManagerPage eyebrow="MEDIA OPERATIONS" title="Event media search" description="Find approved, organized event photos by event, category, or file name.">
        <FeatureAnnouncement
          featureKey="media-search-v1"
          titleKey="onboarding.feature.mediaSearch.title" title="Media Search"
          messageKey="onboarding.feature.mediaSearch.message" message="You can now search your event media more easily from this page."
          onShowMe={() => document.querySelector('[data-tour="media-search-input"]')?.focus()}
        />
        <AccountManagerSummary items={[
          { label: 'Results', value: isSemanticMode ? searchList.items.length : 0, note: isSemanticMode ? 'Loaded so far' : 'Enter a search to see results' },
          { label: 'Brands', value: brands.length, note: 'Assigned workspace scope' },
          { label: 'Folders', value: visibleEvents.length, note: 'Events with approved photos' },
        ]} />
        <AccountManagerSection
          title={searchMode === 'keyword' ? 'Keyword photo search' : 'Semantic photo search'}
          description={searchMode === 'keyword'
            ? 'Plain text match on event, category, and file name — no AI, works even if the AI search service is down.'
            : 'AI visual search, matched by photo content. Searching reviewed and approved photos in final Post-Event folders only.'}
        >
          <div className="chip-row" role="group" aria-label="Search type">
            <button type="button" className="filter-chip filter-chip--disabled" disabled title="AI search is coming soon">AI search <span className="filter-chip__badge">Coming soon</span></button>
            <button type="button" className={`filter-chip ${searchMode === 'keyword' ? 'active' : ''}`} onClick={() => setSearchParams(mediaFilterParams({ ...applied, mode: 'keyword' }))}>Keyword search (no AI)</button>
          </div>
          <form className="media-workspace-filters" onSubmit={submitSearch}>
            <AccountManagerField label={searchMode === 'keyword' ? 'Search by event, category, or file name…' : 'Search approved photos by visual content…'}>
              <input
                data-tour="media-search-input"
                type="search"
                value={queryDraft}
                onChange={(event) => setQueryDraft(event.target.value)}
                placeholder={searchMode === 'keyword' ? 'e.g. Aurora launch, Podium, IMG_0231' : 'e.g. blue podium with a large LED screen'}
                maxLength={500}
              />
            </AccountManagerField>
            <div className="media-workspace-filter-actions">
              <button className="primary-button" type="submit" disabled={searchList.loading && isSemanticMode || !queryDraft.trim()}>{searchList.loading && isSemanticMode ? 'Searching…' : 'Search media'}</button>
              {isSemanticMode ? <button className="secondary-button" type="button" onClick={clearSearch}>Clear search</button> : null}
            </div>
          </form>
          <p className="media-review-card__muted">Try: {(searchMode === 'keyword' ? KEYWORD_SEARCH_EXAMPLES : SEMANTIC_SEARCH_EXAMPLES).map((example) => `“${example}”`).join(', ')}.</p>
        </AccountManagerSection>
        <AccountManagerSection title="Filter media" description="Filters narrow semantic search results and are preserved in the URL so a search can be shared or resumed.">
          <form className="media-workspace-filters" onSubmit={applyFilters}>
            <AccountManagerField label="Brand"><select value={filters.brandId} onChange={(event) => updateFilter('brandId', event.target.value)}><option value="">All brands</option>{brands.map((brand) => <option key={brand.id} value={brand.id}>{brand.name}</option>)}</select></AccountManagerField>
            <AccountManagerField label="Event"><select value={filters.eventId} onChange={(event) => updateFilter('eventId', event.target.value)}><option value="">All events</option>{visibleEvents.map((event) => <option key={event.id} value={event.id}>{event.name || event.eventName}</option>)}</select></AccountManagerField>
            <AccountManagerField label="Place"><select value={filters.place} onChange={(event) => updateFilter('place', event.target.value)}><option value="">All places</option>{places.map((place) => <option key={place} value={place}>{place}</option>)}</select></AccountManagerField>
            <AccountManagerField label="Date from"><input type="date" value={filters.dateFrom} onChange={(event) => updateFilter('dateFrom', event.target.value)} /></AccountManagerField>
            <AccountManagerField label="Date to"><input type="date" value={filters.dateTo} onChange={(event) => updateFilter('dateTo', event.target.value)} /></AccountManagerField>
            <AccountManagerField label="Category"><select value={filters.category} onChange={(event) => updateFilter('category', event.target.value)}><option value="">All categories</option>{mediaCategories.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></AccountManagerField>
            <div className="media-workspace-filter-actions"><button className="primary-button" type="submit">Apply filters</button><button className="secondary-button" type="button" onClick={clearFilters}>Clear filters</button></div>
          </form>
          {activeFilters.length ? <div className="media-filter-chips" aria-label="Active filters">{activeFilters.map(([key, value]) => <button type="button" className="filter-chip active" key={key} onClick={() => { updateFilter(key, ''); setSearchParams(mediaFilterParams({ ...applied, [key]: '' })); }}>{key}: {value} ×</button>)}</div> : null}
        </AccountManagerSection>
        <AccountManagerSection title="Event folders" description={browseEventId ? 'Approved photos in this event’s final folder.' : 'Browse approved photos by event, without typing a search.'}>
          {browseEventId ? (
            <>
              <div className="media-workspace-filter-actions">
                <button className="secondary-button" type="button" onClick={() => setBrowseEventId('')}>← All event folders</button>
              </div>
              <AccountManagerResourceState
                loading={folderList.loading}
                error={folderList.error}
                retry={folderList.retry}
                empty={!folderList.loading && !folderList.items.length}
                emptyTitle="No approved photos yet"
                emptyMessage="This event has no approved, organized photos in its final folder yet."
              >
                <section className="media-workspace-grid">
                  {folderList.items.map((item, itemIndex) => (
                    <MediaResultCard
                      key={item.id}
                      item={item}
                      onPreview={() => setLightbox({ source: 'folder', index: itemIndex })}
                    />
                  ))}
                </section>
                <MediaLoadMoreRow list={folderList} />
              </AccountManagerResourceState>
            </>
          ) : (
            <AccountManagerResourceState loading={eventsResource.loading} error="" empty={!visibleEvents.length} emptyTitle="No events yet" emptyMessage="Assigned events will appear here as folders once created.">
              <div className="media-workspace-grid media-workspace-grid--folders">
                {visibleEvents.map((event) => (
                  <button key={event.id} type="button" className="media-folder-card" onClick={() => setBrowseEventId(String(event.id))}>
                    <span className="media-folder-card__icon" aria-hidden="true">📁</span>
                    <strong>{event.name || event.eventName || 'Untitled event'}</strong>
                    <span className="media-review-card__muted">{event.place || event.venue || event.location || 'Place not set'}</span>
                    <span className="media-review-card__muted">{event.eventDate || event.date ? formatAccountManagerDate(event.eventDate || event.date) : 'Date not set'}</span>
                  </button>
                ))}
              </div>
            </AccountManagerResourceState>
          )}
        </AccountManagerSection>
        <AccountManagerSection title="Search results" description={isSemanticMode ? (searchMode === 'keyword' ? `Keyword match for “${applied.q}”.` : `Semantic match for “${applied.q}”. Ranking combines embedding similarity with matching business metadata.`) : 'Enter a search above and press “Search media” to find approved, organized photos.'}>
          {isSemanticMode ? (
            <AccountManagerResourceState
              loading={searchList.loading}
              error={searchUnavailable ? 'Semantic search is temporarily unavailable. Please try again shortly.' : searchList.error}
              retry={searchList.retry}
              empty={!searchList.items.length}
              emptyTitle="No matches"
              emptyMessage={searchMode === 'keyword' ? 'Try a different word or remove a metadata filter.' : 'Try a different visual description or remove a metadata filter.'}
            >
              <section className="media-workspace-grid">
                {searchList.items.map((item, itemIndex) => (
                  <MediaResultCard
                    key={item.id}
                    item={item}
                    onPreview={() => setLightbox({ source: 'search', index: itemIndex })}
                  />
                ))}
              </section>
              <MediaLoadMoreRow list={searchList} />
            </AccountManagerResourceState>
          ) : (
            <p className="media-review-card__muted">No search yet — results appear here once you search.</p>
          )}
        </AccountManagerSection>
        {lightbox ? (
          <EventPhotoLightbox
            items={activeList.items}
            index={lightbox.index}
            total={activeList.total}
            hasMore={activeList.hasMore}
            loadingMore={activeList.loadingMore}
            onLoadMore={activeList.loadMore}
            onNavigate={(nextIndex) => setLightbox((current) => ({ ...current, index: nextIndex }))}
            onClose={() => setLightbox(null)}
          />
        ) : null}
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
