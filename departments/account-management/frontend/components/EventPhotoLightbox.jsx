import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Download, ExternalLink, Maximize2, Minus, Plus, X } from 'lucide-react';
import { resolveApiAssetUrl } from '@shared/services/api.js';
import { formatAccountManagerDate } from './AccountManagerUi.jsx';
import { buildLightboxAltText, nextLightboxImageState, resolveLightboxKeyAction, swipeDirection } from '../utils/eventPhotoLightbox.js';

const MIN_SCALE = 1;
const MAX_SCALE = 4;
const ZOOM_STEP = 0.5;
const SWIPE_THRESHOLD = 50;
const IMAGE_LOAD_TIMEOUT_MS = 15000;

function clampScale(value) {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, value));
}

// No shared modal/focus-trap hook exists in this codebase yet (every other
// dialog reimplements a subset ad hoc — see AppShell.jsx's mobile-menu
// useEffect, which this is modeled on). Keeping it local to this component
// since it's the only consumer today.
function useLightboxA11y({ isOpen, dialogRef, onClose, onPrev, onNext }) {
  const returnFocusRef = useRef(null);
  // Setup/teardown (scroll-lock, focus-capture-and-return) must only run once
  // per open/close cycle, not on every render — so the effect below depends
  // only on `isOpen`, and reads the latest callbacks through this ref instead
  // of closing over them directly. Otherwise a new onPrev/onNext identity on
  // every render would re-run the effect constantly, re-capturing
  // document.activeElement as whatever is focused *inside* the dialog at that
  // moment and breaking "return focus to the original trigger" on close.
  const handlersRef = useRef({ onClose, onPrev, onNext });
  handlersRef.current = { onClose, onPrev, onNext };

  useEffect(() => {
    if (!isOpen) return undefined;
    returnFocusRef.current = document.activeElement;
    document.body.style.overflow = 'hidden';
    window.setTimeout(() => dialogRef.current?.querySelector('button, [href], [tabindex]')?.focus(), 0);

    function handleKeyDown(event) {
      if (event.key === 'Tab') {
        const focusable = Array.from(dialogRef.current?.querySelectorAll('button:not([disabled]), [href], [tabindex]:not([disabled])') || [])
          .filter((node) => node.offsetParent !== null);
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
        return;
      }
      const action = resolveLightboxKeyAction(event.key, event);
      if (!action) return;
      event.preventDefault();
      const handlers = handlersRef.current;
      if (action === 'close') handlers.onClose();
      else if (action === 'prev') handlers.onPrev();
      else if (action === 'next') handlers.onNext();
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = '';
      if (returnFocusRef.current instanceof HTMLElement) returnFocusRef.current.focus();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);
}

function useImagePreload(url) {
  useEffect(() => {
    if (!url) return undefined;
    const image = new Image();
    image.src = url;
    return () => { image.src = ''; };
  }, [url]);
}

export function EventPhotoLightbox({ items, index, total, hasMore, loadingMore, onLoadMore, onClose, onNavigate }) {
  const { t } = useTranslation();
  const item = items[index] || null;
  const isFirst = index <= 0;
  const isLast = index >= items.length - 1 && !hasMore;
  const previewUrl = item ? resolveApiAssetUrl(item.previewUrl || item.thumbnailUrl) : '';
  const thumbnailUrl = item ? resolveApiAssetUrl(item.thumbnailUrl) : '';
  const altText = useMemo(() => buildLightboxAltText(item || {}), [item]);

  const dialogRef = useRef(null);
  const dragRef = useRef(null);
  // Seeded from previewUrl/`loading` at mount (this component is fully
  // unmounted/remounted per lightbox open by the parent, so the initial
  // value is always for the correct photo) rather than starting empty —
  // starting an <img> at src="" produces a real, visible React DOM warning
  // and a flash of a broken image before the mount effect below corrects it.
  const [imageState, setImageState] = useState(() => ({ status: 'loading', retried: false }));
  const [displaySrc, setDisplaySrc] = useState(() => previewUrl);
  // Tracked so the panel can hug a portrait photo's proportions instead of
  // leaving it stranded in the middle of the wide default panel width with
  // deep black bars on either side — a landscape photo already fills that
  // width, so it only ever narrows for a taller-than-wide image.
  const [isPortrait, setIsPortrait] = useState(false);
  const [scale, setScale] = useState(MIN_SCALE);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isFullscreen, setIsFullscreen] = useState(false);

  useLightboxA11y({ isOpen: Boolean(item), dialogRef, onClose, onPrev: () => goTo(index - 1), onNext: () => goTo(index + 1) });
  useImagePreload(items[index - 1] ? resolveApiAssetUrl(items[index - 1].previewUrl) : '');
  useImagePreload(items[index + 1] ? resolveApiAssetUrl(items[index + 1].previewUrl) : '');

  const resetView = useCallback(() => {
    setScale(MIN_SCALE);
    setPan({ x: 0, y: 0 });
  }, []);

  // The <img> below is the only element that ever fetches the full-resolution
  // photo — there is no separate probe/prefetch request for the currently
  // displayed image, so navigating never issues two requests for the same
  // photo. Assigning a new src on the same element is enough for the browser
  // to abandon whatever the previous src was still loading.
  useEffect(() => {
    resetView();
    setImageState({ status: 'loading', retried: false });
    setDisplaySrc(previewUrl);
    setIsPortrait(false);
  }, [previewUrl, resetView]);

  useEffect(() => {
    if (!isFullscreen) return undefined;
    function handleFullscreenChange() {
      if (!document.fullscreenElement) setIsFullscreen(false);
    }
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, [isFullscreen]);

  function goTo(nextIndex) {
    if (nextIndex < 0) return;
    if (nextIndex >= items.length) {
      if (hasMore) onLoadMore();
      return;
    }
    onNavigate(nextIndex);
  }

  function handleImageLoad(event) {
    const { naturalWidth, naturalHeight } = event.target;
    setIsPortrait(Boolean(naturalWidth && naturalHeight && naturalHeight > naturalWidth));
    setImageState((current) => nextLightboxImageState(current, { type: 'loaded' }));
  }

  // The backend preview endpoint mints a fresh, short-lived signed OneDrive
  // URL on every request and is served with Cache-Control: no-store — so a
  // failed load (including an expired hand-off) is refreshed by simply
  // re-requesting the same stable backend path. The cache-busting query
  // param exists only to force the <img> element to re-fetch even though the
  // path is logically "the same" src.
  function handleImageError() {
    setImageState((current) => {
      const next = nextLightboxImageState(current, { type: 'error' });
      if (next.status === 'loading') setDisplaySrc(`${previewUrl}${previewUrl.includes('?') ? '&' : '?'}retry=${Date.now()}`);
      return next;
    });
  }

  function retryLoad() {
    setImageState({ status: 'loading', retried: false });
    setDisplaySrc(`${previewUrl}${previewUrl.includes('?') ? '&' : '?'}retry=${Date.now()}`);
  }

  // A stalled network request (a hung OneDrive redirect, a dropped
  // connection) never fires the <img> load or error event on its own, which
  // would otherwise leave the blurred placeholder on screen forever with no
  // way out. This mirrors handleImageError's retry-once-then-fail state
  // machine so a stall gets the same one silent retry before surfacing the
  // permanent error UI.
  useEffect(() => {
    if (imageState.status !== 'loading') return undefined;
    const timer = window.setTimeout(() => handleImageError(), IMAGE_LOAD_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imageState.status, displaySrc]);

  function zoomBy(delta) {
    setScale((current) => clampScale(current + delta));
    if (delta < 0) setPan({ x: 0, y: 0 });
  }

  function toggleFullscreen() {
    if (document.fullscreenElement) {
      document.exitFullscreen();
      setIsFullscreen(false);
    } else {
      dialogRef.current?.requestFullscreen?.();
      setIsFullscreen(true);
    }
  }

  // Only ctrl/cmd+wheel zooms (the standard trackpad pinch-to-zoom signal in
  // browsers) — a plain scroll over the image shouldn't hijack the wheel.
  function handleWheel(event) {
    if (!event.ctrlKey) return;
    event.preventDefault();
    zoomBy(event.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP);
  }

  // Pointer capture keeps move/up events firing on this element even if the
  // pointer travels outside its bounds mid-gesture (a fast swipe or a drag
  // while zoomed easily crosses the frame edge) — without it a quick swipe
  // can silently drop the final pointerup and never resolve to a navigation.
  function handlePointerDown(event) {
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { startX: event.clientX, startY: event.clientY, panX: pan.x, panY: pan.y, moved: false };
  }

  function handlePointerMove(event) {
    if (!dragRef.current) return;
    const deltaX = event.clientX - dragRef.current.startX;
    const deltaY = event.clientY - dragRef.current.startY;
    if (Math.abs(deltaX) > 4 || Math.abs(deltaY) > 4) dragRef.current.moved = true;
    if (scale > MIN_SCALE) setPan({ x: dragRef.current.panX + deltaX, y: dragRef.current.panY + deltaY });
  }

  function handlePointerUp(event) {
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag) return;
    if (scale === MIN_SCALE && drag.moved) {
      const direction = swipeDirection(event.clientX - drag.startX, event.clientY - drag.startY, SWIPE_THRESHOLD);
      if (direction === 'next') goTo(index + 1);
      else if (direction === 'prev') goTo(index - 1);
    }
  }

  function handleDoubleClick() {
    if (scale > MIN_SCALE) resetView();
    else setScale(2);
  }

  function handleOverlayClick(event) {
    if (event.target === event.currentTarget) onClose();
  }

  if (!item) return null;

  return (
    <div
      className={`event-lightbox${isFullscreen ? ' event-lightbox--fullscreen' : ''}${isPortrait ? ' event-lightbox--portrait' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={t('accountManager.lightbox.previewLabel')}
      ref={dialogRef}
      onClick={handleOverlayClick}
    >
      <div className="event-lightbox__panel">
        <header className="event-lightbox__header">
          <div className="event-lightbox__title">
            <div className="event-lightbox__title-text">
              <span className="eyebrow">{t('accountManager.lightbox.eventPhoto')}</span>
              <span className="event-lightbox__subtitle">{item.eventName || t('accountManager.lightbox.unassignedEvent')}</span>
            </div>
            <span className="event-lightbox__count">{t('accountManager.lightbox.countOfTotal', { index: index + 1, total: total || items.length })}</span>
          </div>
          <div className="event-lightbox__controls">
            <button type="button" className="event-lightbox__chip" aria-label={t('accountManager.lightbox.zoomOut')} onClick={() => zoomBy(-ZOOM_STEP)} disabled={scale <= MIN_SCALE}><Minus size={16} aria-hidden="true" /></button>
            <button type="button" className="event-lightbox__chip event-lightbox__chip--wide" aria-label={t('accountManager.lightbox.resetZoom')} onClick={resetView} disabled={scale === MIN_SCALE}>{Math.round(scale * 100)}%</button>
            <button type="button" className="event-lightbox__chip" aria-label={t('accountManager.lightbox.zoomIn')} onClick={() => zoomBy(ZOOM_STEP)} disabled={scale >= MAX_SCALE}><Plus size={16} aria-hidden="true" /></button>
            <button type="button" className="event-lightbox__chip" aria-label={isFullscreen ? t('accountManager.lightbox.exitFullscreen') : t('accountManager.lightbox.viewFullscreen')} aria-pressed={isFullscreen} onClick={toggleFullscreen}><Maximize2 size={16} aria-hidden="true" /></button>
            {item.oneDriveFolderUrl ? <a className="event-lightbox__chip" aria-label={t('accountManager.lightbox.openInOneDrive')} href={item.oneDriveFolderUrl} target="_blank" rel="noreferrer"><ExternalLink size={16} aria-hidden="true" /></a> : null}
            {item.downloadUrl ? <a className="event-lightbox__chip" aria-label={t('accountManager.lightbox.downloadPhoto')} href={item.downloadUrl} rel="noreferrer"><Download size={16} aria-hidden="true" /></a> : null}
            <button type="button" className="event-lightbox__chip event-lightbox__close" aria-label={t('accountManager.lightbox.close')} onClick={onClose}><X size={17} aria-hidden="true" /></button>
          </div>
        </header>

        <div className="event-lightbox__stage">
          <button type="button" className="event-lightbox__nav event-lightbox__nav--prev" aria-label={t('accountManager.lightbox.previousPhoto')} onClick={() => goTo(index - 1)} disabled={isFirst}>‹</button>

          <div
            className="event-lightbox__frame"
            onWheel={handleWheel}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={handlePointerUp}
            onDoubleClick={handleDoubleClick}
          >
            {imageState.status !== 'loaded' && imageState.status !== 'error' ? (
              thumbnailUrl
                ? <img className="event-lightbox__placeholder" src={thumbnailUrl} alt="" aria-hidden="true" />
                : <div className="event-lightbox__skeleton" aria-hidden="true" />
            ) : null}
            {imageState.status === 'error' ? (
              <div className="event-lightbox__error" role="alert">
                <p>{t('accountManager.lightbox.loadError')}</p>
                <button type="button" className="secondary-button" onClick={retryLoad}>{t('accountManager.actions.retry')}</button>
              </div>
            ) : (
              <img
                key={previewUrl}
                className="event-lightbox__image"
                style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${scale})`, opacity: imageState.status === 'loaded' ? 1 : 0 }}
                src={displaySrc}
                alt={altText}
                draggable={false}
                onLoad={handleImageLoad}
                onError={handleImageError}
              />
            )}
          </div>

          <button type="button" className="event-lightbox__nav event-lightbox__nav--next" aria-label={t('accountManager.lightbox.nextPhoto')} onClick={() => goTo(index + 1)} disabled={isLast || loadingMore}>›</button>
        </div>

        <footer className="event-lightbox__meta">
          <div><span>{t('accountManager.labels.client')}</span><strong>{item.clientName || t('accountManager.lightbox.unassignedClient')}</strong></div>
          <div><span>{t('accountManager.labels.event')}</span><strong>{item.eventName || t('accountManager.lightbox.unassignedEvent')}</strong></div>
          <div><span>{t('accountManager.lightbox.date')}</span><strong>{item.eventDate ? formatAccountManagerDate(item.eventDate) : t('accountManager.lightbox.dateNotSet')}</strong></div>
          <div><span>{t('accountManager.labels.category')}</span><strong>{item.category || item.finalCategory || t('accountManager.lightbox.uncategorized')}</strong></div>
          {item.caption ? <p className="event-lightbox__caption">{item.caption}</p> : null}
          {item.downloadUrl ? (
            <a className="event-lightbox__download" href={item.downloadUrl} rel="noreferrer">
              <Download size={16} aria-hidden="true" />
              <span>{t('accountManager.lightbox.downloadFile')}</span>
            </a>
          ) : null}
        </footer>
      </div>
    </div>
  );
}
