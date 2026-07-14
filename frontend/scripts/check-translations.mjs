import en from '../../app/frontend/i18n/locales/en.js';
import ar from '../../app/frontend/i18n/locales/ar.js';
function flatten(value, prefix = '') { return Object.entries(value).flatMap(([key, item]) => item && typeof item === 'object' ? flatten(item, `${prefix}${key}.`) : [[`${prefix}${key}`, item]]); }
const english = new Map(flatten(en)); const arabic = new Map(flatten(ar)); const errors = [];
for (const [key, value] of english) { if (!arabic.has(key)) errors.push(`Missing Arabic key: ${key}`); if (!String(value).trim()) errors.push(`Empty English value: ${key}`); }
for (const [key, value] of arabic) { if (!english.has(key)) errors.push(`Missing English key: ${key}`); if (!String(value).trim()) errors.push(`Empty Arabic value: ${key}`); }
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
console.log(`Translation key sets match (${english.size} keys).`);
