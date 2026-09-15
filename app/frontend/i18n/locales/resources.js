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
import enWorkspace from './en/workspace.js';
import arWorkspace from './ar/workspace.js';
import enOnboarding from './en/onboarding.js';
import arOnboarding from './ar/onboarding.js';
import { mergeTranslations } from './mergeTranslations.js';

export { mergeTranslations } from './mergeTranslations.js';

export const en = mergeTranslations(enBase, enSite, enAdmin, enStudio, enStudioAdmin, enWorkspace, enOnboarding);
export const ar = mergeTranslations(arBase, arSite, arAdmin, arStudio, arStudioAdmin, arWorkspace, arOnboarding);
