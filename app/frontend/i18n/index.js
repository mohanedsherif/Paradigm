import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { ar, en } from './locales/resources.js';

const storedLanguage = typeof window !== 'undefined'
  ? window.localStorage.getItem('paradigm.prelogin.language')
  : null;
const initialLanguage = ['en', 'ar'].includes(storedLanguage) ? storedLanguage : 'en';

i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, ar: { translation: ar } },
  lng: initialLanguage,
  fallbackLng: 'en',
  supportedLngs: ['en', 'ar'],
  load: 'languageOnly',
  interpolation: { escapeValue: false },
  returnNull: false
});
export default i18n;
