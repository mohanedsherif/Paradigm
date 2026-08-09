import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '../../..');
const taxonomyFile = path.join(projectRoot, 'config/storage-taxonomy.yaml');

function parseScalar(value) {
  const trimmed = String(value || '').trim();
  if (trimmed === 'true') return true;
  if (trimmed === 'false') return false;
  if (/^\d+$/.test(trimmed)) return Number(trimmed);
  return trimmed;
}

function parseTaxonomyYaml(contents) {
  const result = { defaultAllowedExtensions: [], categories: {} };
  const lines = contents.split(/\r?\n/);
  let section = null;
  let categoryKey = null;
  let listKey = null;

  for (const rawLine of lines) {
    if (!rawLine.trim() || rawLine.trim().startsWith('#')) continue;
    const indent = rawLine.match(/^ */)[0].length;
    const line = rawLine.trim();

    if (indent === 0 && line.endsWith(':')) {
      section = line.slice(0, -1);
      categoryKey = null;
      listKey = null;
      continue;
    }

    if (indent === 0 && line.includes(':')) {
      const [key, ...rest] = line.split(':');
      result[key.trim()] = parseScalar(rest.join(':'));
      continue;
    }

    if (section === 'defaultAllowedExtensions' && line.startsWith('- ')) {
      result.defaultAllowedExtensions.push(line.slice(2).trim().toLowerCase());
      continue;
    }

    if (section !== 'categories') continue;

    if (indent === 2 && line.endsWith(':')) {
      categoryKey = line.slice(0, -1);
      result.categories[categoryKey] = { key: categoryKey };
      listKey = null;
      continue;
    }

    if (!categoryKey) continue;

    if (indent === 4 && line.includes(':')) {
      const [key, ...rest] = line.split(':');
      const property = key.trim();
      const value = rest.join(':').trim();
      if (value === '') {
        result.categories[categoryKey][property] = [];
        listKey = property;
      } else {
        result.categories[categoryKey][property] = parseScalar(value);
        listKey = null;
      }
      continue;
    }

    if (indent === 6 && line.startsWith('- ') && listKey) {
      result.categories[categoryKey][listKey].push(line.slice(2).trim());
    }
  }

  return result;
}

function validateTaxonomy(taxonomy) {
  const errors = [];
  const folderNames = new Set();
  const orders = new Set();

  if (!taxonomy.rootFolderName) errors.push('rootFolderName is required.');
  if (!Array.isArray(taxonomy.defaultAllowedExtensions) || taxonomy.defaultAllowedExtensions.length === 0) {
    errors.push('defaultAllowedExtensions must contain at least one extension.');
  }

  for (const [key, category] of Object.entries(taxonomy.categories || {})) {
    if (!/^[a-z0-9_]+$/.test(key)) errors.push(`Category key ${key} must be stable snake_case.`);
    if (!category.displayName) errors.push(`${key}.displayName is required.`);
    if (!category.folderName) errors.push(`${key}.folderName is required.`);
    if (!Number.isInteger(category.order)) errors.push(`${key}.order must be an integer.`);
    if (folderNames.has(category.folderName)) errors.push(`${key}.folderName duplicates another folder.`);
    if (orders.has(category.order)) errors.push(`${key}.order duplicates another category.`);
    folderNames.add(category.folderName);
    orders.add(category.order);
  }

  if (errors.length) {
    const error = new Error(`Invalid storage taxonomy: ${errors.join(' ')}`);
    error.status = 500;
    throw error;
  }
}

export function loadStorageTaxonomy() {
  const taxonomy = parseTaxonomyYaml(fs.readFileSync(taxonomyFile, 'utf8'));
  for (const category of Object.values(taxonomy.categories)) {
    category.allowedExtensions = (category.allowedExtensions?.length
      ? category.allowedExtensions
      : taxonomy.defaultAllowedExtensions
    ).map((extension) => extension.toLowerCase());
    category.synonyms = category.synonyms || [];
    category.canonicalKey = category.canonicalKey || category.key;
    category.mediaGroup = category.mediaGroup || (['people', 'other'].includes(category.key) ? 'general' : 'setup');
    category.photographerUpload = Boolean(category.photographerUpload);
    category.required = Boolean(category.required);
  }
  validateTaxonomy(taxonomy);
  return taxonomy;
}

export const storageTaxonomy = loadStorageTaxonomy();

export function getPhotographerCategories() {
  return Object.values(storageTaxonomy.categories)
    .filter((category) => category.photographerUpload)
    .sort((a, b) => a.order - b.order);
}

export function resolveCategoryFromFolderName(folderName) {
  const normalized = String(folderName || '').trim().toLowerCase().replace(/[_-]+/g, ' ');
  return getPhotographerCategories().find((category) => {
    const names = [category.displayName, category.folderName, ...(category.synonyms || [])];
    return names.some((name) => String(name || '').trim().toLowerCase().replace(/[_-]+/g, ' ') === normalized);
  }) || null;
}
