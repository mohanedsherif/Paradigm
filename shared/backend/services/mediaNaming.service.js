import path from 'path';
import { getMediaTaxonomy, normalizeMediaCategory } from '../config/mediaTaxonomy.js';
import { sanitizeOneDriveName } from '../utils/storageNaming.js';

function requiredDate(value) {
  const date = String(value || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('A valid event date is required for canonical media naming.');
  return date;
}

function sequence(value) {
  const number = Math.max(1, Number.parseInt(value, 10) || 1);
  return String(number).padStart(4, '0');
}

function displayCategory(value) {
  return normalizeMediaCategory(value)
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('');
}

function categoryFolder(value) {
  const normalized = normalizeMediaCategory(value);
  return getMediaTaxonomy().find((category) => category.key === normalized)?.folderName || displayCategory(value);
}

export function buildCanonicalMediaFilename({ eventName, location, eventDate, category, sequenceNumber = 1, extension = '.jpg' }) {
  const safeExtension = String(extension || '.jpg').startsWith('.') ? String(extension || '.jpg') : `.${extension}`;
  const stem = [
    sanitizeOneDriveName(eventName, { fallbackPrefix: 'Event' }).replace(/\s+/g, ''),
    sanitizeOneDriveName(location, { fallbackPrefix: 'Location' }).replace(/\s+/g, ''),
    requiredDate(eventDate),
    displayCategory(category),
    sequence(sequenceNumber),
  ].join('_');
  return `${stem}${safeExtension.toLowerCase()}`;
}

export function buildDesignFilename({ category, client, event, version, approvalStatus, extension = '.pdf' }) {
  const versionLabel = `V${String(Number.parseInt(version, 10) || 1).padStart(2, '0')}`;
  const status = String(approvalStatus || 'working').toUpperCase().replace(/[^A-Z0-9]+/g, '_');
  const safeExtension = String(extension || '.pdf').startsWith('.') ? String(extension || '.pdf') : `.${extension}`;
  return [
    'Design',
    displayCategory(category),
    sanitizeOneDriveName(client, { fallbackPrefix: 'Client' }).replace(/\s+/g, '_'),
    sanitizeOneDriveName(event, { fallbackPrefix: 'Event' }).replace(/\s+/g, '_'),
    versionLabel,
    status,
  ].join('_') + safeExtension.toLowerCase();
}

export function mediaLibraryFolderPath({ client, event, phase = 'post_event', mediaType = 'photos', mediaGroup = 'setup', category }) {
  const normalizedPhase = String(phase).toLowerCase() === 'pre_event' ? '01_Pre_Event' : '02_Post_Event';
  const normalizedType = String(mediaType).toLowerCase() === 'designs' ? 'Designs' : String(mediaType).toLowerCase() === 'video' ? 'Video' : 'Photos';
  const clientSegment = sanitizeOneDriveName(client, { fallbackPrefix: 'CLIENT' });
  const eventSegment = sanitizeOneDriveName(event, { fallbackPrefix: 'EVENT' });
  if (normalizedType === 'Designs') return [clientSegment, eventSegment, '01_Pre_Event', 'Designs', categoryFolder(category)];
  if (normalizedType === 'Video') return [clientSegment, eventSegment, normalizedPhase, 'Video', 'Raw'];
  return [
    clientSegment,
    eventSegment,
    normalizedPhase,
    'Photos',
    String(mediaGroup).toLowerCase() === 'general' ? 'General' : 'Setup',
    categoryFolder(category),
  ];
}

export function extensionForFilename(filename, fallback = '.jpg') {
  return path.extname(String(filename || '')) || fallback;
}
