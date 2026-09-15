import base from './ar.js';
import site from './ar/site.js';
import admin from './ar/admin.js';
import studio from './ar/studio.js';
import studioAdmin from './ar/studioAdmin.js';
import workspace from './ar/workspace.js';
import onboarding from './ar/onboarding.js';
import { mergeTranslations } from './mergeTranslations.js';

export default mergeTranslations(base, site, admin, studio, studioAdmin, workspace, onboarding);
