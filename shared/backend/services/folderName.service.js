import crypto from 'crypto';
import { getEventCategoryByCode } from '../config/eventCategories.js';

const unsupportedCharacters = /["*:<>?/\\|\u0000-\u001f]/g;
const maxSegmentLength = 120;
const maxEventFolderLength = 220;

function invalidFolderName(message) {
  const error = new Error(message);
  error.code = 'INVALID_FOLDER_NAME';
  error.status = 400;
  return error;
}

function truncateDeterministically(value, maxLength) {
  if (value.length <= maxLength) return value;
  const suffix = crypto.createHash('sha256').update(value).digest('hex').slice(0, 8);
  return `${value.slice(0, Math.max(1, maxLength - suffix.length - 1)).replace(/[._ -]+$/g, '')}-${suffix}`;
}

export function validateEventDate(value) {
  const date = String(value || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw invalidFolderName('Event date must use YYYY-MM-DD.');
  const parsed = new Date(`${date}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    throw invalidFolderName('Event date is not a valid calendar date.');
  }
  return date;
}

export function sanitizeFolderSegment(value, { fallback = 'Folder', maxLength = maxSegmentLength } = {}) {
  const source = String(value ?? '').normalize('NFC').trim();
  let sanitized = source
    .replace(/\.{2,}/g, '-')
    .replace(unsupportedCharacters, '-')
    .replace(/\s+/g, '')
    .replace(/_+/g, '_')
    .replace(/-+/g, '-')
    .replace(/^[._ -]+|[. _-]+$/g, '');

  if (!sanitized || sanitized === '.' || sanitized === '..') sanitized = fallback;
  sanitized = truncateDeterministically(sanitized, maxLength);
  return sanitized.replace(/[. ]+$/g, '') || fallback;
}

export function validateFolderName(value) {
  const name = String(value || '');
  if (!name || name !== name.trim()) throw invalidFolderName('Folder names cannot be empty or have leading or trailing spaces.');
  if (unsupportedCharacters.test(name)) throw invalidFolderName('Folder name contains unsupported OneDrive characters.');
  unsupportedCharacters.lastIndex = 0;
  if (name.endsWith('.')) throw invalidFolderName('Folder names cannot end with a period.');
  if (name === '.' || name === '..' || name.includes('../') || name.includes('..\\')) throw invalidFolderName('Folder path traversal is not allowed.');
  if (name.length > maxEventFolderLength) throw invalidFolderName('Folder name is too long.');
  return true;
}

export function generateEventFolderName({ eventName, eventDate, location }) {
  const date = validateEventDate(eventDate);
  const folderName = `${sanitizeFolderSegment(eventName, { fallback: 'Event' })}_${date}_${sanitizeFolderSegment(location, { fallback: 'Location' })}`
    .replace(/_+/g, '_');
  const result = truncateDeterministically(folderName, maxEventFolderLength);
  validateFolderName(result);
  return result;
}

export function generateClientFolderName({ clientCode, clientName }) {
  const safeName = sanitizeFolderSegment(clientName, { fallback: 'Client' });
  const derivedCode = String(clientCode || safeName.slice(0, 3) || 'CLI')
    .normalize('NFKD')
    .replace(/[^a-zA-Z0-9]+/g, '')
    .slice(0, 12)
    .toUpperCase() || 'CLI';
  const folderName = `${derivedCode}_${safeName}`;
  validateFolderName(folderName);
  return truncateDeterministically(folderName, maxSegmentLength);
}

export function generateCategoryFolderName(categoryOrCode) {
  const category = typeof categoryOrCode === 'string'
    ? getEventCategoryByCode(categoryOrCode)
    : categoryOrCode;
  if (!category?.folderName) throw invalidFolderName('A valid category code is required.');
  validateFolderName(category.folderName);
  return category.folderName;
}

export function buildEventFolderPath({ rootFolderName = 'Paradigm-Studio', client, eventName, eventDate, location }) {
  const date = validateEventDate(eventDate);
  const root = sanitizeFolderSegment(rootFolderName, { fallback: 'Paradigm-Studio' });
  const clientFolderName = generateClientFolderName({
    clientCode: client?.clientCode || client?.code,
    clientName: client?.name || client?.clientName || 'Client'
  });
  const eventFolderName = generateEventFolderName({ eventName, eventDate: date, location });
  const segments = [root, 'Clients', clientFolderName, date.slice(0, 4), eventFolderName];
  return {
    rootFolderName: root,
    clientFolderName,
    eventFolderName,
    year: date.slice(0, 4),
    segments,
    path: segments.join('/')
  };
}

export const FolderNameService = Object.freeze({
  sanitizeFolderSegment,
  generateEventFolderName,
  generateClientFolderName,
  generateCategoryFolderName,
  validateFolderName,
  buildEventFolderPath
});

