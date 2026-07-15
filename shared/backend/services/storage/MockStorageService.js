import crypto from 'crypto';
import path from 'path';
import { StorageService } from './StorageService.js';

const mockBaseUrl = 'https://mock-storage.invalid';

function storageError(message, status = 400, code = 'MOCK_STORAGE_ERROR') {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function byteLength(body) {
  if (body == null) return 0;
  if (Number.isFinite(body.byteLength)) return Number(body.byteLength);
  return Buffer.byteLength(String(body));
}

function renamedFileName(fileName, index) {
  const parsed = path.parse(fileName);
  return `${parsed.name} (${index})${parsed.ext}`;
}

export class MockStorageService extends StorageService {
  constructor({ rootFolderName = 'Paradigm-Studio' } = {}) {
    super();
    this.drive = { id: 'mock-drive', name: 'Mock Studio Drive', driveType: 'business', webUrl: `${mockBaseUrl}/mock-drive` };
    this.site = { id: 'mock-site', name: 'Mock Studio Site', webUrl: mockBaseUrl };
    this.rootFolderName = rootFolderName;
    this.items = new Map();
    this.deletedItems = new Map();
    this.uploadSessions = new Map();
    this.changes = [];
    this.items.set('root', {
      id: 'root',
      name: 'root',
      root: {},
      folder: { childCount: 0 },
      parentReference: null,
      path: '/',
      webUrl: `${this.drive.webUrl}/root`
    });
  }

  itemPath(itemId) {
    if (itemId === 'root') return '';
    const item = this.items.get(itemId);
    if (!item) return '';
    const parentPath = this.itemPath(item.parentReference?.id || 'root');
    return [parentPath, item.name].filter(Boolean).join('/');
  }

  assertFolder(itemId) {
    const item = this.items.get(itemId);
    if (!item) throw storageError('Item not found.', 404, 'STORAGE_ITEM_NOT_FOUND');
    if (!item.folder) throw storageError('The parent item is not a folder.', 400, 'STORAGE_PARENT_NOT_FOLDER');
    return item;
  }

  childByName(parentItemId, name) {
    const normalizedName = String(name || '').toLocaleLowerCase();
    return [...this.items.values()].find((item) => (
      item.parentReference?.id === parentItemId
      && item.name.toLocaleLowerCase() === normalizedName
    )) || null;
  }

  refreshMetadata(itemId, { recursive = true } = {}) {
    const item = this.items.get(itemId);
    if (!item) return null;

    if (item.id === 'root') {
      item.path = '/';
      item.webUrl = `${this.drive.webUrl}/root`;
    } else {
      const relativePath = this.itemPath(item.id);
      const parentPath = this.itemPath(item.parentReference.id);
      item.path = relativePath;
      item.webUrl = `${this.drive.webUrl}/${relativePath.split('/').map(encodeURIComponent).join('/')}`;
      item.parentReference = {
        ...item.parentReference,
        driveId: this.drive.id,
        path: `/drives/${this.drive.id}/root:${parentPath ? `/${parentPath}` : ''}`
      };
    }

    if (item.folder) {
      const children = [...this.items.values()].filter((child) => child.parentReference?.id === item.id);
      item.folder.childCount = children.length;
      if (recursive) children.forEach((child) => this.refreshMetadata(child.id));
    }
    return item;
  }

  recordChange(item) {
    this.changes.push({
      id: item.id,
      name: item.name,
      size: item.size,
      webUrl: item.webUrl,
      eTag: item.eTag,
      cTag: item.cTag,
      parentReference: item.parentReference ? { ...item.parentReference } : null,
      folder: item.folder ? { ...item.folder } : null,
      file: item.file ? { ...item.file } : null,
      deleted: item.deleted ? { ...item.deleted } : null
    });
  }

  async testConnection({ dryRun = true } = {}) {
    return this.ensureRootFolder({ dryRun });
  }

  async ensureRootFolder({ dryRun = false, rootFolderName = this.rootFolderName } = {}) {
    const targetRoot = await this.ensureFolder(this.drive.id, 'root', rootFolderName, { dryRun });
    return {
      site: this.site,
      drive: this.drive,
      rootItem: this.items.get('root'),
      targetRoot,
      permissionTest: dryRun ? 'dry_run_not_written' : 'mock_write_verified'
    };
  }

  async getDrive() {
    return { drive: this.drive, site: this.site };
  }

  async getItem(_driveId, itemId) {
    const item = this.items.get(itemId);
    if (!item) throw storageError('Item not found.', 404, 'STORAGE_ITEM_NOT_FOUND');
    return item;
  }

  async getFolderChildren(_driveId, parentItemId) {
    this.assertFolder(parentItemId);
    return [...this.items.values()].filter((item) => item.parentReference?.id === parentItemId);
  }

  async findChildFolder(driveId, parentItemId, name) {
    const item = this.childByName(parentItemId, name);
    return item?.folder ? item : null;
  }

  async createFolder(driveId, parentItemId, name, options = {}) {
    if (options.dryRun) {
      return {
        id: `dry-run:${parentItemId}/${name}`,
        name,
        folder: { childCount: 0 },
        parentReference: { driveId, id: parentItemId },
        dryRun: true,
        action: 'would_create'
      };
    }
    this.assertFolder(parentItemId);
    if (this.childByName(parentItemId, name)) {
      throw storageError('Folder conflict.', 409, 'STORAGE_FOLDER_CONFLICT');
    }

    const item = {
      id: crypto.randomUUID(),
      name,
      folder: { childCount: 0 },
      parentReference: { driveId, id: parentItemId }
    };
    this.items.set(item.id, item);
    this.refreshMetadata(item.id);
    this.refreshMetadata(parentItemId, { recursive: false });
    this.recordChange(item);
    return item;
  }

  async ensureFolder(driveId, parentItemId, name, options = {}) {
    if (!options.dryRun) {
      const existing = await this.findChildFolder(driveId, parentItemId, name);
      if (existing) return { ...existing, action: 'existing' };
    }
    const created = await this.createFolder(driveId, parentItemId, name, options);
    return { ...created, action: options.dryRun ? 'would_ensure_folder' : 'created' };
  }

  async ensureFolderPath(driveId, rootItemId, segments, options = {}) {
    const result = [];
    let parentId = rootItemId;
    for (const name of segments) {
      const folder = await this.ensureFolder(driveId, parentId, name, options);
      result.push(folder);
      parentId = folder.id;
    }
    return result;
  }

  async createUploadSession(driveId, parentItemId, fileName, options = {}) {
    this.assertFolder(parentItemId);
    const id = crypto.randomUUID();
    const expirationDateTime = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    this.uploadSessions.set(id, {
      id,
      driveId,
      parentItemId,
      fileName,
      conflictBehavior: options.conflictBehavior || 'fail',
      expirationDateTime,
      chunks: [],
      bytesUploaded: 0,
      cancelled: false
    });
    return { uploadUrl: `mock-upload://${id}`, expirationDateTime, nextExpectedRanges: ['0-'] };
  }

  uploadSession(uploadUrl) {
    const id = String(uploadUrl || '').replace(/^mock-upload:\/\//, '');
    const session = this.uploadSessions.get(id);
    if (!session || session.cancelled || Date.parse(session.expirationDateTime) <= Date.now()) {
      throw storageError('Upload session is unavailable or expired.', 404, 'UPLOAD_SESSION_EXPIRED');
    }
    return session;
  }

  async uploadSmallFile(driveId, parentItemId, fileName, body, options = {}) {
    this.assertFolder(parentItemId);
    const conflictBehavior = options.conflictBehavior || 'fail';
    let resolvedName = fileName;
    let existing = this.childByName(parentItemId, resolvedName);

    if (existing && conflictBehavior === 'fail') {
      throw storageError('File conflict.', 409, 'STORAGE_ITEM_CONFLICT');
    }
    if (existing && conflictBehavior === 'rename') {
      let suffix = 1;
      while (existing) {
        resolvedName = renamedFileName(fileName, suffix);
        existing = this.childByName(parentItemId, resolvedName);
        suffix += 1;
      }
    }
    if (existing?.folder) {
      throw storageError('A folder already uses this name.', 409, 'STORAGE_ITEM_CONFLICT');
    }

    const item = existing && conflictBehavior === 'replace' ? existing : {
      id: crypto.randomUUID(),
      name: resolvedName,
      parentReference: { driveId, id: parentItemId }
    };
    item.name = resolvedName;
    item.size = byteLength(body);
    item.file = { mimeType: options.contentType || 'application/octet-stream' };
    item.content = Buffer.from(body || '');
    item.eTag = `\"${crypto.randomUUID()}\"`;
    item.cTag = `\"c:${crypto.randomUUID()}\"`;
    this.items.set(item.id, item);
    this.refreshMetadata(item.id);
    this.refreshMetadata(parentItemId, { recursive: false });
    this.recordChange(item);
    return item;
  }

  async uploadChunk(uploadUrl, body, { start, end, total }) {
    const session = this.uploadSession(uploadUrl);
    if (start !== session.bytesUploaded || end - start + 1 !== byteLength(body)) {
      throw storageError('Upload range does not match the session state.', 416, 'UPLOAD_RANGE_INVALID');
    }
    session.chunks.push(Buffer.from(body));
    session.bytesUploaded = end + 1;
    if (session.bytesUploaded < total) {
      return { completed: false, nextExpectedRanges: [`${session.bytesUploaded}-`] };
    }
    const item = await this.uploadSmallFile(
      session.driveId,
      session.parentItemId,
      session.fileName,
      Buffer.concat(session.chunks),
      { conflictBehavior: session.conflictBehavior }
    );
    this.uploadSessions.delete(session.id);
    return { completed: true, item };
  }

  async uploadLargeFile(driveId, parentItemId, fileName, body, options = {}) {
    const session = options.uploadUrl
      ? { uploadUrl: options.uploadUrl, expirationDateTime: options.expiresAt }
      : await this.createUploadSession(driveId, parentItemId, fileName, options);
    if (options.onSession) await options.onSession(session);
    const chunkSize = Number(options.chunkSizeBytes || 10 * 1024 * 1024);
    let start = Number(options.startOffset || 0);
    let result = null;
    while (start < byteLength(body)) {
      const end = Math.min(start + chunkSize, byteLength(body)) - 1;
      result = await this.uploadChunk(session.uploadUrl, body.subarray(start, end + 1), { start, end, total: byteLength(body) });
      start = end + 1;
      if (options.onProgress) {
        await options.onProgress({ bytesUploaded: start, totalBytes: byteLength(body), nextExpectedRanges: result.nextExpectedRanges || [] });
      }
    }
    if (!result?.completed) throw storageError('Mock upload did not complete.', 502, 'UPLOAD_VERIFICATION_FAILED');
    return result.item;
  }

  async resumeUpload(uploadUrl) {
    const session = this.uploadSession(uploadUrl);
    return {
      expirationDateTime: session.expirationDateTime,
      nextExpectedRanges: [`${session.bytesUploaded}-`]
    };
  }

  async cancelUpload(uploadUrl) {
    try {
      const session = this.uploadSession(uploadUrl);
      session.cancelled = true;
      this.uploadSessions.delete(session.id);
    } catch (error) {
      if (error.status !== 404) throw error;
    }
    return { cancelled: true };
  }

  async getThumbnail(driveId, itemId) {
    const item = await this.getItem(driveId, itemId);
    return item.file ? [{ id: 'mock', medium: { url: `${item.webUrl}?thumbnail=medium` } }] : [];
  }

  async getPreview(driveId, itemId) {
    const item = await this.getItem(driveId, itemId);
    return item.file ? `${item.webUrl}?download=temporary` : null;
  }

  async verifyItemExists(_driveId, itemId) {
    return { exists: this.items.has(itemId), item: this.items.get(itemId) || null };
  }

  isDescendant(itemId, possibleAncestorId) {
    let item = this.items.get(itemId);
    while (item?.parentReference?.id) {
      if (item.parentReference.id === possibleAncestorId) return true;
      item = this.items.get(item.parentReference.id);
    }
    return false;
  }

  async moveItem(driveId, itemId, parentItemId, name) {
    if (itemId === 'root') throw storageError('The drive root cannot be moved.', 400, 'STORAGE_MOVE_INVALID');
    const item = await this.getItem(driveId, itemId);
    this.assertFolder(parentItemId);
    if (item.folder && (parentItemId === item.id || this.isDescendant(parentItemId, item.id))) {
      throw storageError('A folder cannot be moved inside itself.', 400, 'STORAGE_MOVE_INVALID');
    }
    const nextName = name || item.name;
    const conflict = this.childByName(parentItemId, nextName);
    if (conflict && conflict.id !== item.id) throw storageError('Move target already exists.', 409, 'STORAGE_ITEM_CONFLICT');
    const previousParentId = item.parentReference?.id;
    item.name = nextName;
    item.parentReference = { driveId, id: parentItemId };
    this.refreshMetadata(item.id);
    if (previousParentId) this.refreshMetadata(previousParentId, { recursive: false });
    this.refreshMetadata(parentItemId, { recursive: false });
    this.recordChange(item);
    return item;
  }

  async copyItem(driveId, itemId, parentItemId, name) {
    const source = await this.getItem(driveId, itemId);
    this.assertFolder(parentItemId);
    const copyName = name || source.name;
    if (this.childByName(parentItemId, copyName)) throw storageError('Copy target already exists.', 409, 'STORAGE_ITEM_CONFLICT');

    const copyRecursive = async (current, destinationParentId, nextName = current.name) => {
      if (current.folder) {
        const folder = await this.createFolder(driveId, destinationParentId, nextName);
        const children = await this.getFolderChildren(driveId, current.id);
        for (const child of children) await copyRecursive(child, folder.id);
        return folder;
      }
      return this.uploadSmallFile(driveId, destinationParentId, nextName, current.content || Buffer.alloc(Number(current.size || 0)), {
        contentType: current.file?.mimeType,
        conflictBehavior: 'fail'
      });
    };

    return copyRecursive(source, parentItemId, copyName);
  }

  async deleteItem(driveId, itemId) {
    if (itemId === 'root') throw storageError('The drive root cannot be deleted.', 400, 'STORAGE_DELETE_INVALID');
    const item = await this.getItem(driveId, itemId);
    const parentItemId = item.parentReference?.id;
    const descendants = [];
    const collect = (currentId) => {
      for (const child of [...this.items.values()].filter((candidate) => candidate.parentReference?.id === currentId)) {
        collect(child.id);
        descendants.push(child);
      }
    };
    collect(item.id);
    this.deletedItems.set(item.id, { item, descendants });
    for (const descendant of descendants) {
      this.items.delete(descendant.id);
      this.recordChange({ ...descendant, deleted: { state: 'deleted' } });
    }
    this.items.delete(item.id);
    this.recordChange({ ...item, deleted: { state: 'deleted' } });
    if (parentItemId) this.refreshMetadata(parentItemId, { recursive: false });
    return { deleted: true };
  }

  async restoreItem(_driveId, itemId) {
    const deleted = this.deletedItems.get(itemId);
    if (!deleted) throw storageError('Deleted item not found.', 404, 'STORAGE_ITEM_NOT_FOUND');
    if (!this.items.has(deleted.item.parentReference?.id)) throw storageError('The original parent folder is missing.', 409, 'STORAGE_PARENT_NOT_FOUND');
    this.items.set(deleted.item.id, deleted.item);
    deleted.descendants.forEach((item) => this.items.set(item.id, item));
    this.deletedItems.delete(itemId);
    this.refreshMetadata(deleted.item.id);
    this.refreshMetadata(deleted.item.parentReference.id, { recursive: false });
    this.recordChange(deleted.item);
    return deleted.item;
  }

  async listChanges(_driveId, _scopeItemId = 'root', cursor = '') {
    const offset = Number(String(cursor || '').replace(/^mock-delta:/, '')) || 0;
    return {
      value: this.changes.slice(offset),
      '@odata.deltaLink': `mock-delta:${this.changes.length}`
    };
  }

  async reconcileFolder(driveId, parentItemId, expectedNames = [], { repair = false } = {}) {
    const children = await this.getFolderChildren(driveId, parentItemId);
    const byName = new Map(children.filter((item) => item.folder).map((item) => [item.name.toLocaleLowerCase(), item]));
    const missing = expectedNames.filter((name) => !byName.has(String(name).toLocaleLowerCase()));
    const created = [];
    if (repair) {
      for (const name of missing) created.push(await this.ensureFolder(driveId, parentItemId, name));
    }
    return { parentItemId, missing, created, children };
  }
}
