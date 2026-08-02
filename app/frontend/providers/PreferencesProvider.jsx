import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getPreferences, patchPreferences } from '@shared/services/api.js';
import { useAuth } from '@shared/auth/AuthProvider.jsx';
import { ensureLanguageResources } from '../i18n/index.js';
const PreferencesContext = createContext(null);
const LOCAL_THEME = 'paradigm.prelogin.theme'; const LOCAL_LANGUAGE = 'paradigm.prelogin.language';
const validTheme = (value) => ['LIGHT', 'DARK', 'SYSTEM'].includes(value) ? value : 'SYSTEM';
const validLanguage = (value) => ['en', 'ar'].includes(value) ? value : 'en';
function applyTheme(theme) { const dark = theme === 'DARK' || (theme === 'SYSTEM' && window.matchMedia('(prefers-color-scheme: dark)').matches); document.documentElement.dataset.theme = dark ? 'dark' : 'light'; }
function applyLanguage(language) { document.documentElement.lang = language; document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr'; document.documentElement.dataset.language = language; document.title = language === 'ar' ? 'مساحة عمل بارادايم' : 'Paradigm Workspace'; }
export function bootstrapPreferences() { const theme = validTheme(localStorage.getItem(LOCAL_THEME)); const language = validLanguage(localStorage.getItem(LOCAL_LANGUAGE)); applyTheme(theme); applyLanguage(language); }
export function PreferencesProvider({ children }) {
  const { user } = useAuth(); const { i18n } = useTranslation();
  const [theme, setThemeState] = useState(() => validTheme(localStorage.getItem(LOCAL_THEME)));
  const [language, setLanguageState] = useState(() => validLanguage(localStorage.getItem(LOCAL_LANGUAGE)));
  const [saveError, setSaveError] = useState('');
  useEffect(() => { applyTheme(theme); localStorage.setItem(LOCAL_THEME, theme); const media = window.matchMedia('(prefers-color-scheme: dark)'); const listener = () => theme === 'SYSTEM' && applyTheme(theme); media.addEventListener('change', listener); return () => media.removeEventListener('change', listener); }, [theme]);
  useEffect(() => { applyLanguage(language); localStorage.setItem(LOCAL_LANGUAGE, language); void ensureLanguageResources(language).then(() => i18n.changeLanguage(language)).then(() => { document.title = i18n.t('meta.title'); }); }, [i18n, language]);
  useEffect(() => { if (!user) return; let cancelled = false; getPreferences().then(({ data }) => { if (cancelled) return; setThemeState(validTheme(data.themePreference)); setLanguageState(validLanguage(data.languagePreference)); }).catch(() => {}); return () => { cancelled = true; }; }, [user]);
  async function persist(patch) { setSaveError(''); try { await patchPreferences(patch); } catch { setSaveError('saveFailed'); throw new Error('saveFailed'); } }
  async function setTheme(next) { const previous = theme; setThemeState(next); try { if (user) await persist({ themePreference: next }); } catch { setThemeState(previous); } }
  async function setLanguage(next) { const previous = language; setLanguageState(next); try { if (user) await persist({ languagePreference: next }); } catch { setLanguageState(previous); } }
  const value = useMemo(() => ({ theme, language, setTheme, setLanguage, saveError }), [theme, language, saveError]); return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}
export const usePreferences = () => { const value = useContext(PreferencesContext); if (!value) throw new Error('usePreferences must be used inside PreferencesProvider'); return value; };
