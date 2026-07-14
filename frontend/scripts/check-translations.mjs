import { ar, en } from '../../app/frontend/i18n/locales/resources.js';
import { readFileSync, readdirSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { departmentPortalConfigs } from '../../departments/registry.js';

function flatten(value, prefix = '') { return Object.entries(value).flatMap(([key, item]) => item && typeof item === 'object' ? flatten(item, `${prefix}${key}.`) : [[`${prefix}${key}`, item]]); }
const english = new Map(flatten(en)); const arabic = new Map(flatten(ar)); const errors = [];
const pluralSuffix = /_(zero|one|two|few|many|other)$/;
const pluralBase = (key) => key.replace(pluralSuffix, '');
const hasPluralFamily = (translations, key) => [...translations.keys()].some((candidate) => pluralBase(candidate) === pluralBase(key) && pluralSuffix.test(candidate));
for (const [key, value] of english) { if (!arabic.has(key) && !(pluralSuffix.test(key) && hasPluralFamily(arabic, key))) errors.push(`Missing Arabic key: ${key}`); if (!String(value).trim()) errors.push(`Empty English value: ${key}`); }
for (const [key, value] of arabic) { if (!english.has(key) && !(pluralSuffix.test(key) && hasPluralFamily(english, key))) errors.push(`Missing English key: ${key}`); if (!String(value).trim()) errors.push(`Empty Arabic value: ${key}`); }

function portalRouteKey(config, pathOrSlug) {
  const prefix = String(config.prefix || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return String(pathOrSlug || '')
    .replace(new RegExp(`^/?${prefix}/?`), '')
    .replace(/^\/+|\/+$/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'dashboard';
}

for (const [configKey, config] of Object.entries(departmentPortalConfigs)) {
  for (const suffix of ['title', 'breadcrumb']) {
    const key = `portals.${configKey}.${suffix}`;
    if (!english.has(key) || !arabic.has(key)) errors.push(`Missing portal translation: ${key}`);
  }
  for (const [, path, section = 'Navigation'] of config.nav) {
    const key = `portals.${configKey}.nav.${portalRouteKey(config, path)}`;
    if (!english.has(key) || !arabic.has(key)) errors.push(`Missing portal navigation translation: ${key}`);
    const sectionKey = `navigation.sections.${String(section).replace(/[^a-zA-Z0-9]+/g, '_')}`;
    if (!english.has(sectionKey) || !arabic.has(sectionKey)) errors.push(`Missing navigation section translation: ${sectionKey}`);
  }
  for (const slug of Object.keys(config.pages || {})) {
    const key = `portals.${configKey}.pages.${portalRouteKey(config, slug)}`;
    if (!english.has(key) || !arabic.has(key)) errors.push(`Missing portal page translation: ${key}`);
  }
}

const scriptDirectory = fileURLToPath(new URL('.', import.meta.url));
const repoRoot = resolve(scriptDirectory, '../..');
const sourceRoots = ['app/frontend', 'shared/frontend', 'departments'].map((directory) => join(repoRoot, directory));

function sourceFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return ['.js', '.jsx'].includes(extname(entry.name)) ? [path] : [];
  });
}

for (const file of sourceRoots.flatMap(sourceFiles)) {
  const source = readFileSync(file, 'utf8');
  const literalTranslation = /\bt\(\s*(['"])([^'"\n]+)\1/g;
  let match;
  while ((match = literalTranslation.exec(source))) {
    const key = match[2];
    if (!english.has(key) && !hasPluralFamily(english, `${key}_other`)) errors.push(`Unknown translation key in ${file.replace(`${repoRoot}/`, '')}: ${key}`);
  }
}

if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
console.log(`Translation key sets match (${english.size} keys).`);
