import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

const PwaContext = createContext(null);

function isStandalone() {
  return window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;
}

function isIosBrowser() {
  return /iphone|ipad|ipod/i.test(window.navigator.userAgent) && !window.MSStream;
}

export function PwaProvider({ children }) {
  const { t } = useTranslation();
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [installed, setInstalled] = useState(() => typeof window !== 'undefined' && isStandalone());
  const [iosInstructionsOpen, setIosInstructionsOpen] = useState(false);
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine);
  const [backOnline, setBackOnline] = useState(false);
  const [updateRegistration, setUpdateRegistration] = useState(null);
  const updatingRef = useRef(false);

  useEffect(() => {
    const capturePrompt = (event) => {
      event.preventDefault();
      setDeferredPrompt(event);
    };
    const markInstalled = () => {
      setInstalled(true);
      setDeferredPrompt(null);
      setIosInstructionsOpen(false);
    };
    window.addEventListener('beforeinstallprompt', capturePrompt);
    window.addEventListener('appinstalled', markInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', capturePrompt);
      window.removeEventListener('appinstalled', markInstalled);
    };
  }, []);

  useEffect(() => {
    let timer;
    const goOffline = () => { window.clearTimeout(timer); setBackOnline(false); setOnline(false); };
    const goOnline = () => {
      setOnline(true);
      setBackOnline(true);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setBackOnline(false), 4000);
    };
    window.addEventListener('offline', goOffline);
    window.addEventListener('online', goOnline);
    return () => {
      window.removeEventListener('offline', goOffline);
      window.removeEventListener('online', goOnline);
      window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return undefined;
    let cancelled = false;
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).then((registration) => {
      if (cancelled) return;
      const watchInstallingWorker = () => {
        const worker = registration.installing;
        if (!worker) return;
        worker.addEventListener('statechange', () => {
          if (worker.state === 'installed' && navigator.serviceWorker.controller) setUpdateRegistration(registration);
        });
      };
      registration.addEventListener('updatefound', watchInstallingWorker);
      watchInstallingWorker();
      if (registration.waiting && navigator.serviceWorker.controller) setUpdateRegistration(registration);
    }).catch(() => {
      // A PWA enhancement must never block the authenticated application.
    });
    const reloadWhenApproved = () => {
      if (updatingRef.current) window.location.reload();
    };
    navigator.serviceWorker.addEventListener('controllerchange', reloadWhenApproved);
    return () => {
      cancelled = true;
      navigator.serviceWorker.removeEventListener('controllerchange', reloadWhenApproved);
    };
  }, []);

  const install = useCallback(async () => {
    if (installed) return;
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      await deferredPrompt.userChoice;
      setDeferredPrompt(null);
      return;
    }
    if (isIosBrowser()) setIosInstructionsOpen(true);
  }, [deferredPrompt, installed]);

  const applyUpdate = useCallback(() => {
    const worker = updateRegistration?.waiting;
    if (!worker) return;
    updatingRef.current = true;
    worker.postMessage({ type: 'SKIP_WAITING' });
  }, [updateRegistration]);

  const value = useMemo(() => ({
    canInstall: Boolean(deferredPrompt),
    installed,
    isIos: typeof window !== 'undefined' && isIosBrowser(),
    install,
    iosInstructionsOpen,
    closeIosInstructions: () => setIosInstructionsOpen(false)
  }), [deferredPrompt, installed, install, iosInstructionsOpen]);

  return <PwaContext.Provider value={value}>
    {children}
    {!online ? <div className="pwa-connection-status pwa-connection-status--offline" role="status">{t('pwa.offlineStatus')}</div> : null}
    {backOnline ? <div className="pwa-connection-status pwa-connection-status--online" role="status">{t('pwa.backOnline')}</div> : null}
    {updateRegistration ? <div className="pwa-update-notice" role="status"><span>{t('pwa.updateAvailable')}</span><button type="button" onClick={applyUpdate}>{t('pwa.updateNow')}</button></div> : null}
    {iosInstructionsOpen ? <div className="pwa-install-dialog" role="dialog" aria-modal="true" aria-labelledby="pwa-install-title"><section><button className="pwa-install-dialog__close" type="button" aria-label={t('pwa.close')} onClick={() => setIosInstructionsOpen(false)}>×</button><h2 id="pwa-install-title">{t('pwa.installTitle')}</h2><ol><li>{t('pwa.iosStep1')}</li><li>{t('pwa.iosStep2')}</li><li>{t('pwa.iosStep3')}</li></ol></section></div> : null}
  </PwaContext.Provider>;
}

export function usePwa() {
  const context = useContext(PwaContext);
  if (!context) throw new Error('usePwa must be used inside PwaProvider.');
  return context;
}

export function PwaInstallAction({ className = '' }) {
  const { t } = useTranslation();
  const { canInstall, installed, isIos, install } = usePwa();
  if (installed || (!canInstall && !isIos)) return null;
  return <button className={className} type="button" onClick={install}>{t('pwa.installButton')}</button>;
}
