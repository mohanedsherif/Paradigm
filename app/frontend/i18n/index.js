import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

const storedLanguage = typeof window !== 'undefined'
  ? window.localStorage.getItem('paradigm.prelogin.language')
  : null;
const initialLanguage = ['en', 'ar'].includes(storedLanguage) ? storedLanguage : 'en';

const languageLoaders = {
  en: () => import('./locales/resources.en.js'),
  ar: () => import('./locales/resources.ar.js')
};

async function loadLanguage(language) {
  const module = await languageLoaders[language]();
  return module.default;
}

const languagesToLoad = initialLanguage === 'en' ? ['en'] : ['en', 'ar'];
const loadedEntries = await Promise.all(
  languagesToLoad.map(async (language) => [language, { translation: await loadLanguage(language) }])
);

await i18n.use(initReactI18next).init({
  resources: Object.fromEntries(loadedEntries),
  lng: initialLanguage,
  fallbackLng: 'en',
  supportedLngs: ['en', 'ar'],
  load: 'languageOnly',
  interpolation: { escapeValue: false },
  returnNull: false
});

export async function ensureLanguageResources(language) {
  if (i18n.hasResourceBundle(language, 'translation')) return;
  const translations = await loadLanguage(language);
  i18n.addResourceBundle(language, 'translation', translations, true, true);
}

export default i18n;
