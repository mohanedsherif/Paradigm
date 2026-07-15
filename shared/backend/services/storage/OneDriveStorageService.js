import { StorageService } from './StorageService.js';
import {
  createFolder,
  createUploadSession,
  ensureFolder,
  ensureFolderTree,
  findChildByName,
  getItemById,
  listChildren,
  getTemporaryDownloadReference,
  getThumbnailSets,
  inspectStorage,
  resolveDrive,
  simpleUpload
} from '../graphDrive.service.js';
import { graphRequest, toDriveItemSummary } from '../microsoftGraph.service.js';

function itemPath(driveId, itemId) {
  return `/drives/${encodeURIComponent(driveId)}/items/${encodeURIComponent(itemId)}`;
}

export class OneDriveStorageService extends StorageService {
  constructor({ fetchImpl } = {}) {
    super();
    this.fetchImpl = fetchImpl;
  }

  async testConnection({ dryRun = true } = {}) { return inspectStorage({ fetchImpl: this.fetchImpl, dryRun }); }
  async ensureRootFolder({ dryRun = false } = {}) { return inspectStorage({ fetchImpl: this.fetchImpl, dryRun }); }
  async getDrive() { return resolveDrive({ fetchImpl: this.fetchImpl }); }
  async getItem(driveId, itemId) { return getItemById(driveId, itemId, { fetchImpl: this.fetchImpl }); }
  async getFolderChildren(driveId, parentItemId) { return listChildren(driveId, parentItemId, { fetchImpl: this.fetchImpl }); }
  async findChildFolder(driveId, parentItemId, name) {
    const item = await findChildByName(driveId, parentItemId, name, { fetchImpl: this.fetchImpl });
    return item?.folder ? item : null;
  }
  async createFolder(driveId, parentItemId, name) { return createFolder(driveId, parentItemId, name, { fetchImpl: this.fetchImpl, conflictBehavior: 'fail' }); }
  async ensureFolder(driveId, parentItemId, name, options = {}) { return ensureFolder(driveId, parentItemId, name, { ...options, fetchImpl: this.fetchImpl }); }
  async ensureFolderPath(driveId, rootItemId, segments, options = {}) { return ensureFolderTree(driveId, rootItemId, segments, { ...options, fetchImpl: this.fetchImpl }); }
  async createUploadSession(driveId, parentItemId, fileName, options = {}) { return createUploadSession(driveId, parentItemId, fileName, { ...options, conflictBehavior: options.conflictBehavior || 'fail', fetchImpl: this.fetchImpl }); }
  async uploadSmallFile(driveId, parentItemId, fileName, body, options = {}) { return simpleUpload(driveId, parentItemId, fileName, body, { ...options, conflictBehavior: options.conflictBehavior || 'fail', fetchImpl: this.fetchImpl }); }
  async uploadLargeFile(driveId, parentItemId, fileName, body, options = {}) {
    const session = options.uploadUrl
      ? { uploadUrl: options.uploadUrl, expirationDateTime: options.expiresAt }
      : await this.createUploadSession(driveId, parentItemId, fileName, { conflictBehavior: options.conflictBehavior || 'fail' });
    if (options.onSession) await options.onSession(session);
    const chunkSize = Number(options.chunkSizeBytes || 10 * 1024 * 1024);
    let start = Number(options.startOffset || 0);
    let result = null;
    while (start < body.byteLength) {
      const end = Math.min(start + chunkSize, body.byteLength) - 1;
      result = await this.uploadChunk(session.uploadUrl, body.subarray(start, end + 1), { start, end, total: body.byteLength });
      start = end + 1;
      if (options.onProgress) await options.onProgress({ bytesUploaded: start, totalBytes: body.byteLength, nextExpectedRanges: result.nextExpectedRanges || [] });
    }
    if (!result?.completed || !result.item?.id) {
      const error = new Error('OneDrive upload session did not return a completed drive item.');
      error.code = 'UPLOAD_VERIFICATION_FAILED';
      error.status = 502;
      throw error;
    }
    return result.item;
  }
  async uploadChunk(uploadUrl, body, { start, end, total }) {
    const response = await (this.fetchImpl || fetch)(uploadUrl, { method: 'PUT', headers: { 'Content-Length': String(body.byteLength), 'Content-Range': `bytes ${start}-${end}/${total}` }, body });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(payload?.error?.message || `OneDrive upload chunk failed with ${response.status}.`);
      error.status = response.status;
      error.code = response.status === 404 ? 'UPLOAD_SESSION_EXPIRED' : 'UPLOAD_FAILED';
      throw error;
    }
    return response.status === 202 ? { completed: false, nextExpectedRanges: payload.nextExpectedRanges || [] } : { completed: true, item: toDriveItemSummary(payload) };
  }
  async resumeUpload(uploadUrl) {
    const response = await (this.fetchImpl || fetch)(uploadUrl, { method: 'GET' });
    if (!response.ok) { const error = new Error('Upload session is unavailable or expired.'); error.code = 'UPLOAD_SESSION_EXPIRED'; error.status = response.status; throw error; }
    return response.json();
  }
  async cancelUpload(uploadUrl) { const response = await (this.fetchImpl || fetch)(uploadUrl, { method: 'DELETE' }); return { cancelled: response.ok || response.status === 404 }; }
  async getThumbnail(driveId, itemId) { return getThumbnailSets(driveId, itemId, { fetchImpl: this.fetchImpl }); }
  async getPreview(driveId, itemId) { return getTemporaryDownloadReference(driveId, itemId, { fetchImpl: this.fetchImpl }); }
  async verifyItemExists(driveId, itemId) { try { return { exists: true, item: toDriveItemSummary(await this.getItem(driveId, itemId)) }; } catch (error) { if (error.status === 404) return { exists: false, item: null }; throw error; } }
  async moveItem(driveId, itemId, parentItemId, name) { return toDriveItemSummary(await graphRequest(itemPath(driveId, itemId), { fetchImpl: this.fetchImpl, method: 'PATCH', body: JSON.stringify({ parentReference: { id: parentItemId }, ...(name ? { name } : {}) }) })); }
  async copyItem(driveId, itemId, parentItemId, name) { return graphRequest(`${itemPath(driveId, itemId)}/copy`, { fetchImpl: this.fetchImpl, method: 'POST', body: JSON.stringify({ parentReference: { id: parentItemId }, ...(name ? { name } : {}) }) }); }
  async deleteItem(driveId, itemId) { await graphRequest(itemPath(driveId, itemId), { fetchImpl: this.fetchImpl, method: 'DELETE' }); return { deleted: true }; }
  async listChanges(driveId, scopeItemId = 'root', cursor = '') { return graphRequest(cursor || `${itemPath(driveId, scopeItemId)}/delta`, { fetchImpl: this.fetchImpl }); }
}
