import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getPreferences, patchPreferences } from '@shared/services/api.js';
import { useAuth } from '@shared/auth/AuthProvider.jsx';
const PreferencesContext = createContext(null);
const LOCAL_LANGUAGE = 'paradigm.prelogin.language';
const validLanguage = (value) => ['en', 'ar'].includes(value) ? value : 'en';
function applyTheme() { document.documentElement.dataset.theme = 'dark'; }
function applyLanguage(language) { document.documentElement.lang = language; document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr'; document.documentElement.dataset.language = language; document.title = language === 'ar' ? 'مساحة عمل بارادايم' : 'Paradigm Workspace'; }
export function bootstrapPreferences() { const language = validLanguage(localStorage.getItem(LOCAL_LANGUAGE)); applyTheme(); applyLanguage(language); }
export function PreferencesProvider({ children }) {
  const { user } = useAuth(); const { i18n } = useTranslation();
  const [language, setLanguageState] = useState(() => validLanguage(localStorage.getItem(LOCAL_LANGUAGE)));
  const [saveError, setSaveError] = useState('');
  useEffect(() => { applyTheme(); }, []);
  useEffect(() => { applyLanguage(language); localStorage.setItem(LOCAL_LANGUAGE, language); void i18n.changeLanguage(language).then(() => { document.title = i18n.t('meta.title'); }); }, [i18n, language]);
  useEffect(() => { if (!user) return; let cancelled = false; getPreferences().then(({ data }) => { if (!cancelled) setLanguageState(validLanguage(data.languagePreference)); }).catch(() => {}); return () => { cancelled = true; }; }, [user]);
  async function persist(patch) { setSaveError(''); try { await patchPreferences(patch); } catch { setSaveError('saveFailed'); throw new Error('saveFailed'); } }
  async function setLanguage(next) { const previous = language; setLanguageState(next); try { if (user) await persist({ languagePreference: next }); } catch { setLanguageState(previous); } }
  const value = useMemo(() => ({ language, setLanguage, saveError }), [language, saveError]); return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}
export const usePreferences = () => { const value = useContext(PreferencesContext); if (!value) throw new Error('usePreferences must be used inside PreferencesProvider'); return value; };
