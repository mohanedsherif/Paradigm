import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, ExternalLink, Maximize2, Minus, Plus, Share2, X } from 'lucide-react';
import { createOneDriveShareLink, resolveApiAssetUrl } from '../services/api.js';
import { copyTextToClipboard } from '../utils/clipboard.js';

const MIN_SCALE = 1;
const MAX_SCALE = 4;
const ZOOM_STEP = 0.5;
const SWIPE_THRESHOLD = 50;
const IMAGE_LOAD_TIMEOUT_MS = 15000;

function clampScale(value) {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, value));
}

const LIGHTBOX_KEY_ACTIONS = { Escape: 'close', ArrowLeft: 'prev', ArrowRight: 'next' };

function resolveLightboxKeyAction(key, modifiers = {}) {
  if (modifiers.ctrlKey || modifiers.metaKey || modifiers.altKey) return null;
  return LIGHTBOX_KEY_ACTIONS[key] || null;
}

// Loading state machine: loading -> (loaded | error), with exactly one
// silent auto-retry on failure before surfacing the permanent error. A
// manual 'retry' after a permanent error starts a fresh cycle rather than
// failing immediately. Mirrors EventPhotoLightbox's state machine
// (departments/account-management/frontend components) — this portal has no
// shared modal/lightbox hook yet, so the two are separate, parallel copies
// rather than one shared implementation.
function nextLightboxImageState(state, event) {
  const current = state || { status: 'idle', retried: false };
  switch (event?.type) {
    case 'start':
    case 'retry':
      return { status: 'loading', retried: false };
    case 'loaded':
      return { status: 'loaded', retried: current.retried };
    case 'error':
      return current.retried
        ? { status: 'error', retried: true }
        : { status: 'loading', retried: true };
    default:
      return current;
  }
}

function swipeDirection(deltaX, deltaY, threshold = 50) {
  if (Math.abs(deltaX) < threshold) return null;
  if (Math.abs(deltaX) <= Math.abs(deltaY)) return null;
  return deltaX < 0 ? 'next' : 'prev';
}

function useLightboxA11y({ isOpen, dialogRef, onClose, onPrev, onNext }) {
  const returnFocusRef = useRef(null);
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

// Studio Admin's OneDrive-backed counterpart to the account-manager Event
// Photo lightbox: same zoom/pan/fullscreen/portrait-fit/stalled-load
// handling, adapted to the raw Graph item shape (name, event, category,
// location, size, webUrl, downloadUrl, thumbnailUrl) instead of the
// account-manager media record.
export function StudioMediaLightbox({ items, index, total, hasMore, loadingMore, onLoadMore, onClose, onNavigate, onShare, t }) {
  const item = items[index] || null;
  const isFirst = index <= 0;
  const isLast = index >= items.length - 1 && !hasMore;
  const previewUrl = item ? resolveApiAssetUrl(item.previewUrl || item.downloadUrl || item.thumbnailUrl) : '';
  const downloadUrl = item ? resolveApiAssetUrl(item.downloadUrl) : '';
  const thumbnailUrl = item ? resolveApiAssetUrl(item.thumbnailUrl) : '';
  const altText = item?.name || '';

  const dialogRef = useRef(null);
  const dragRef = useRef(null);
  const [imageState, setImageState] = useState(() => ({ status: 'loading', retried: false }));
  const [displaySrc, setDisplaySrc] = useState(() => previewUrl);
  const [isPortrait, setIsPortrait] = useState(false);
  const [scale, setScale] = useState(MIN_SCALE);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [shareState, setShareState] = useState('idle');

  useLightboxA11y({ isOpen: Boolean(item), dialogRef, onClose, onPrev: () => goTo(index - 1), onNext: () => goTo(index + 1) });
  useImagePreload(items[index - 1] ? resolveApiAssetUrl(items[index - 1].previewUrl || items[index - 1].downloadUrl || items[index - 1].thumbnailUrl) : '');
  useImagePreload(items[index + 1] ? resolveApiAssetUrl(items[index + 1].previewUrl || items[index + 1].downloadUrl || items[index + 1].thumbnailUrl) : '');

  const resetView = useCallback(() => {
    setScale(MIN_SCALE);
    setPan({ x: 0, y: 0 });
  }, []);

  useEffect(() => {
    resetView();
    setImageState({ status: 'loading', retried: false });
    setDisplaySrc(previewUrl);
    setIsPortrait(false);
    setShareState('idle');
  }, [previewUrl, resetView]);

  useEffect(() => {
    if (!isFullscreen) return undefined;
    function handleFullscreenChange() {
      if (!document.fullscreenElement) {
        setIsFullscreen(false);
        // Esc exits fullscreen directly, bypassing toggleFullscreen's own
        // reset — without this a photo left zoomed in stays zoomed/cropped
        // after dropping back to the windowed view.
        resetView();
      }
    }
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, [isFullscreen, resetView]);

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

  // Unlike the account-manager preview route, this URL isn't re-minted by a
  // backend proxy on every request — it's the Graph temporary download link
  // as-is, valid for its own lifetime. The cache-busting retry mainly covers
  // a transient network hiccup rather than an expired hand-off.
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

  // A stalled network request never fires the <img> load or error event on
  // its own, which would otherwise leave the blurred placeholder on screen
  // forever with no way out. Mirrors handleImageError's retry-once-then-fail
  // state machine so a stall gets the same one silent retry before
  // surfacing the permanent error UI.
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

  // Entering/exiting fullscreen changes how much of the frame is available,
  // so a zoom/pan carried over from the windowed view lands off-center and
  // reads as the photo being cropped rather than shown in full - reset to
  // the whole-photo view on every fullscreen transition.
  function toggleFullscreen() {
    resetView();
    if (document.fullscreenElement) {
      document.exitFullscreen();
      setIsFullscreen(false);
    } else {
      dialogRef.current?.requestFullscreen?.();
      setIsFullscreen(true);
    }
  }

  function handleWheel(event) {
    if (!event.ctrlKey) return;
    event.preventDefault();
    zoomBy(event.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP);
  }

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

  const canShare = Boolean(onShare || (item?.driveId && item?.id));

  async function handleShare() {
    if (!canShare) return;
    setShareState('loading');
    let shareUrl = '';
    try {
      ({ shareUrl } = onShare ? await onShare(item) : await createOneDriveShareLink(item.driveId, item.id));
    } catch {
      setShareState('error');
      return;
    }
    try {
      await copyTextToClipboard(shareUrl);
      setShareState('copied');
    } catch {
      // Clipboard access is blocked (browser/corporate policy) even though the
      // link itself was created fine — fall back to a manual copy so the link
      // isn't lost.
      window.prompt(t('studioAdmin.media.shareLinkManualCopy'), shareUrl);
      setShareState('idle');
    }
  }

  if (!item) return null;

  return (
    <div
      className={`event-lightbox${isFullscreen ? ' event-lightbox--fullscreen' : ''}${isPortrait ? ' event-lightbox--portrait' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={item.name || t('studioAdmin.media.mediaPreview')}
      ref={dialogRef}
      onClick={handleOverlayClick}
    >
      <div className="event-lightbox__panel">
        <header className="event-lightbox__header">
          <div className="event-lightbox__title">
            <div className="event-lightbox__title-text">
              <strong className="event-lightbox__title-main">{item.name}</strong>
              {item.event || item.category || item.folderPath ? (
                <span className="event-lightbox__subtitle">{item.event || item.category || item.folderPath}</span>
              ) : null}
            </div>
            <span className="event-lightbox__count">{index + 1} of {total || items.length}</span>
          </div>
          <div className="event-lightbox__controls">
            <button type="button" className="event-lightbox__chip" aria-label={t('studioAdmin.media.zoomOut')} onClick={() => zoomBy(-ZOOM_STEP)} disabled={scale <= MIN_SCALE}><Minus size={16} aria-hidden="true" /></button>
            <button type="button" className="event-lightbox__chip event-lightbox__chip--wide" aria-label={t('studioAdmin.media.resetZoom')} onClick={resetView} disabled={scale === MIN_SCALE}>{Math.round(scale * 100)}%</button>
            <button type="button" className="event-lightbox__chip" aria-label={t('studioAdmin.media.zoomIn')} onClick={() => zoomBy(ZOOM_STEP)} disabled={scale >= MAX_SCALE}><Plus size={16} aria-hidden="true" /></button>
            <button type="button" className="event-lightbox__chip" aria-label={isFullscreen ? t('studioAdmin.media.exitFullscreen') : t('studioAdmin.media.viewFullscreen')} aria-pressed={isFullscreen} onClick={toggleFullscreen}><Maximize2 size={16} aria-hidden="true" /></button>
            {item.webUrl ? <a className="event-lightbox__chip" aria-label={t('studioAdmin.media.open')} href={item.webUrl} target="_blank" rel="noreferrer"><ExternalLink size={16} aria-hidden="true" /></a> : null}
            {canShare ? (
              <button
                type="button"
                className="event-lightbox__chip"
                aria-label={t('studioAdmin.media.copyLink')}
                onClick={handleShare}
                disabled={shareState === 'loading'}
              >
                <Share2 size={16} aria-hidden="true" />
                {shareState === 'copied' ? <span>{t('studioAdmin.media.shareLinkCopied')}</span> : null}
                {shareState === 'error' ? <span>{t('studioAdmin.media.shareLinkError')}</span> : null}
              </button>
            ) : null}
            {downloadUrl ? <a className="event-lightbox__chip" aria-label={t('studioAdmin.media.downloadFile')} href={downloadUrl} download={item.name} rel="noreferrer"><Download size={16} aria-hidden="true" /></a> : null}
            <button type="button" className="event-lightbox__chip event-lightbox__close" aria-label={t('studioAdmin.common.close')} onClick={onClose}><X size={17} aria-hidden="true" /></button>
          </div>
        </header>

        <div className="event-lightbox__stage">
          <button type="button" className="event-lightbox__nav event-lightbox__nav--prev" aria-label={t('studioAdmin.media.previousPhoto')} onClick={() => goTo(index - 1)} disabled={isFirst}>‹</button>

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
                <p>{t('studioAdmin.media.photoLoadError')}</p>
                <button type="button" className="secondary-button" onClick={retryLoad}>{t('studioAdmin.media.retry')}</button>
              </div>
            ) : previewUrl ? (
              <img
                key={previewUrl}
                className="event-lightbox__image"
                style={{
                  position: 'absolute',
                  inset: 0,
                  width: '100%',
                  height: '100%',
                  maxWidth: '100%',
                  maxHeight: '100%',
                  objectFit: 'contain',
                  objectPosition: 'center',
                  transform: `translate(${pan.x}px, ${pan.y}px) scale(${scale})`,
                  opacity: imageState.status === 'loaded' ? 1 : 0
                }}
                src={displaySrc}
                alt={altText}
                draggable={false}
                onLoad={handleImageLoad}
                onError={handleImageError}
              />
            ) : (
              <span className="event-lightbox__no-preview">{t('studioAdmin.media.noPreview')}</span>
            )}
          </div>

          <button type="button" className="event-lightbox__nav event-lightbox__nav--next" aria-label={t('studioAdmin.media.nextPhoto')} onClick={() => goTo(index + 1)} disabled={isLast || loadingMore}>›</button>
        </div>

        <footer className="event-lightbox__meta">
          <div><span>{t('studioAdmin.media.event')}</span><strong>{item.event || '-'}</strong></div>
          <div><span>{t('studioAdmin.media.category')}</span><strong>{item.category || '-'}</strong></div>
          <div><span>{t('studioAdmin.media.location')}</span><strong>{item.location || '-'}</strong></div>
          <div><span>{t('studioAdmin.media.size')}</span><strong>{item.formattedSize}</strong></div>
          {downloadUrl ? (
            <a className="event-lightbox__download" href={downloadUrl} download={item.name} rel="noreferrer">
              <Download size={16} aria-hidden="true" />
              <span>{t('studioAdmin.media.downloadFile')}</span>
            </a>
          ) : null}
        </footer>
      </div>
    </div>
  );
}
