import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router';
import { useAuth } from '@shared/auth/AuthProvider.jsx';
import {
  completeOnboardingGuide, dismissOnboardingGuide, getOnboardingProgress, patchOnboardingProgress, startOnboardingGuide
} from '@shared/services/api.js';
import {
  findGuidesForRoute, getGuide, getProductTourForRole, listGuidesForRole, listWorkflowGuidesForRole, tourRegistry
} from './config/tourRegistry.js';
import { runGuide } from './engine/tourEngine.js';

const WELCOME_GUIDE_KEY = 'platform-welcome';
const OnboardingContext = createContext(null);

export function OnboardingProvider({ children }) {
  const { user } = useAuth();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const [progress, setProgress] = useState({});
  const [loaded, setLoaded] = useState(false);
  const [activeGuideKey, setActiveGuideKey] = useState(null);
  const driverRef = useRef(null);
  const userIdRef = useRef(user?.id);

  useEffect(() => { userIdRef.current = user?.id; }, [user?.id]);

  const refresh = useCallback(async () => {
    if (!user) { setProgress({}); setLoaded(true); return; }
    const requestUserId = user.id;
    try {
      const { data } = await getOnboardingProgress();
      if (userIdRef.current !== requestUserId) return;
      setProgress(Object.fromEntries((data || []).map((row) => [row.guideKey, row])));
    } catch {
      if (userIdRef.current !== requestUserId) return;
      setProgress({});
    } finally {
      if (userIdRef.current === requestUserId) setLoaded(true);
    }
  }, [user]);

  useEffect(() => { void refresh(); }, [refresh]);

  useEffect(() => () => { driverRef.current?.destroy(); }, []);

  const translate = useCallback((key, defaultValue) => (key ? t(key, { defaultValue }) : defaultValue), [t]);

  const stopActiveGuide = useCallback(() => {
    driverRef.current?.destroy();
    driverRef.current = null;
    setActiveGuideKey(null);
  }, []);

  const startGuide = useCallback((guideKey, { fromStep = 0 } = {}) => {
    const guide = getGuide(guideKey);
    if (!guide || !user) return;
    if (!guide.roles.includes(user.role) && !user.permissions?.includes('*')) return;

    driverRef.current?.destroy();
    setActiveGuideKey(guideKey);
    void startOnboardingGuide(guideKey, { guideVersion: guide.version }).catch(() => {});
    setProgress((current) => ({ ...current, [guideKey]: { ...current[guideKey], guideKey, guideVersion: guide.version, status: 'in_progress', currentStep: fromStep } }));

    driverRef.current = runGuide({
      guide,
      translate,
      navigate,
      startAtIndex: fromStep,
      onStepChange: (index) => {
        setProgress((current) => ({ ...current, [guideKey]: { ...current[guideKey], currentStep: index } }));
        void patchOnboardingProgress(guideKey, { guideVersion: guide.version, currentStep: index }).catch(() => {});
      },
      onFinish: (outcome, index) => {
        setActiveGuideKey(null);
        driverRef.current = null;
        const apply = outcome === 'completed' ? completeOnboardingGuide : dismissOnboardingGuide;
        setProgress((current) => ({
          ...current,
          [guideKey]: {
            ...current[guideKey],
            guideKey,
            guideVersion: guide.version,
            status: outcome,
            currentStep: index,
            ...(outcome === 'completed' ? { completedAt: new Date().toISOString() } : { dismissedAt: new Date().toISOString() })
          }
        }));
        void apply(guideKey, { guideVersion: guide.version }).catch(() => {});
      }
    });
  }, [navigate, translate, user]);

  // First-login welcome: shown once per account, ever — a row for the
  // welcome guide only exists once the user has explicitly dismissed it or
  // started a tour from it, and it is never re-shown after that.
  const showWelcome = loaded && Boolean(user) && !progress[WELCOME_GUIDE_KEY];

  const dismissWelcome = useCallback(() => {
    setProgress((current) => ({ ...current, [WELCOME_GUIDE_KEY]: { guideKey: WELCOME_GUIDE_KEY, guideVersion: 1, status: 'dismissed' } }));
    void dismissOnboardingGuide(WELCOME_GUIDE_KEY, { guideVersion: 1 }).catch(() => {});
  }, []);

  const startWelcomeTour = useCallback(() => {
    setProgress((current) => ({ ...current, [WELCOME_GUIDE_KEY]: { guideKey: WELCOME_GUIDE_KEY, guideVersion: 1, status: 'completed' } }));
    void startOnboardingGuide(WELCOME_GUIDE_KEY, { guideVersion: 1 }).catch(() => {});
    const tour = user ? getProductTourForRole(user.role) : null;
    if (tour) startGuide(tour.key);
  }, [startGuide, user]);

  const productTour = user ? getProductTourForRole(user.role) : null;
  const workflowGuides = user ? listWorkflowGuidesForRole(user.role) : [];
  const pageGuides = user ? findGuidesForRoute(location.pathname, user.role) : [];

  const checklist = useMemo(() => {
    if (!user) return { items: [], percentComplete: 0 };
    const items = listGuidesForRole(user.role).map((guide) => ({
      key: guide.key,
      title: guide.title,
      titleKey: guide.titleKey,
      category: guide.category,
      status: progress[guide.key]?.status || 'not_started'
    }));
    const completed = items.filter((item) => item.status === 'completed').length;
    return { items, completed, total: items.length, percentComplete: items.length ? Math.round((completed / items.length) * 100) : 0 };
  }, [progress, user]);

  const value = useMemo(() => ({
    loaded,
    progress,
    activeGuideKey,
    startGuide,
    stopActiveGuide,
    showWelcome,
    dismissWelcome,
    startWelcomeTour,
    productTour,
    workflowGuides,
    pageGuides,
    checklist,
    allGuides: tourRegistry,
    refresh
  }), [activeGuideKey, checklist, loaded, pageGuides, productTour, progress, refresh, showWelcome, startGuide, startWelcomeTour, stopActiveGuide, workflowGuides, dismissWelcome]);

  return <OnboardingContext.Provider value={value}>{children}</OnboardingContext.Provider>;
}

export function useOnboarding() {
  return useContext(OnboardingContext);
}

export { WELCOME_GUIDE_KEY };
