import base from './en.js';
import site from './en/site.js';
import admin from './en/admin.js';
import studio from './en/studio.js';
import studioAdmin from './en/studioAdmin.js';
import { mergeTranslations } from './mergeTranslations.js';

export default mergeTranslations(base, site, admin, studio, studioAdmin);
