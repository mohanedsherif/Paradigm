import enBase from './en.js';
import arBase from './ar.js';
import enSite from './en/site.js';
import arSite from './ar/site.js';
import enAdmin from './en/admin.js';
import arAdmin from './ar/admin.js';
import enStudio from './en/studio.js';
import arStudio from './ar/studio.js';
import enStudioAdmin from './en/studioAdmin.js';
import arStudioAdmin from './ar/studioAdmin.js';

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function mergeTranslations(...sources) {
  return sources.reduce((result, source) => {
    Object.entries(source || {}).forEach(([key, value]) => {
      result[key] = isRecord(value) && isRecord(result[key])
        ? mergeTranslations(result[key], value)
        : value;
    });
    return result;
  }, {});
}

export const en = mergeTranslations(enBase, enSite, enAdmin, enStudio, enStudioAdmin);
export const ar = mergeTranslations(arBase, arSite, arAdmin, arStudio, arStudioAdmin);
