import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

export function localeFor(language) {
  return String(language || '').toLowerCase().startsWith('ar') ? 'ar-EG' : 'en-US';
}

export function humanize(value) {
  return String(value ?? '')
    .replaceAll('_', ' ')
    .replaceAll('-', ' ')
    .replace(/\b\w/g, (character) => character.toUpperCase()) || '—';
}

export function useLocaleFormat() {
  const { i18n, t } = useTranslation();
  const locale = localeFor(i18n.resolvedLanguage || i18n.language);

  return useMemo(() => ({
    locale,
    date(value, options = { dateStyle: 'medium' }) {
      if (!value) return t('common.notAvailable');
      const date = value instanceof Date ? value : new Date(value);
      return Number.isNaN(date.getTime())
        ? String(value)
        : new Intl.DateTimeFormat(locale, options).format(date);
    },
    number(value, options) {
      const numeric = Number(value);
      return Number.isFinite(numeric)
        ? new Intl.NumberFormat(locale, options).format(numeric)
        : String(value ?? '');
    },
    enumLabel(namespace, value, fallback = humanize(value)) {
      const normalized = String(value ?? '').toUpperCase().replaceAll('-', '_');
      return t(`${namespace}.${normalized}`, { defaultValue: fallback });
    }
  }), [locale, t]);
}
