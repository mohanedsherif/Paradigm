import crypto from 'crypto';
import { StorageService } from './StorageService.js';

export class MockStorageService extends StorageService {
  constructor() {
    super();
    this.drive = { id: 'mock-drive', name: 'Mock Studio Drive', driveType: 'business' };
    this.items = new Map([['root', { id: 'root', name: 'root', folder: {}, parentReference: null }]]);
  }
  async testConnection() { return { drive: this.drive, rootItem: this.items.get('root'), permissionTest: 'mock_write_verified' }; }
  async getDrive() { return { drive: this.drive, site: { id: 'mock-site' } }; }
  async getItem(_driveId, itemId) { const item = this.items.get(itemId); if (!item) { const error = new Error('Item not found.'); error.status = 404; throw error; } return item; }
  async findChildFolder(_driveId, parentItemId, name) { return [...this.items.values()].find((item) => item.folder && item.parentReference?.id === parentItemId && item.name === name) || null; }
  async createFolder(driveId, parentItemId, name) { if (await this.findChildFolder(driveId, parentItemId, name)) { const error = new Error('Folder conflict.'); error.status = 409; throw error; } const item = { id: crypto.randomUUID(), name, folder: {}, parentReference: { driveId, id: parentItemId } }; this.items.set(item.id, item); return item; }
  async ensureFolder(driveId, parentItemId, name) { return (await this.findChildFolder(driveId, parentItemId, name)) || this.createFolder(driveId, parentItemId, name); }
  async ensureFolderPath(driveId, rootItemId, segments) { const result = []; let parentId = rootItemId; for (const name of segments) { const folder = await this.ensureFolder(driveId, parentId, name); result.push(folder); parentId = folder.id; } return result; }
  async uploadSmallFile(driveId, parentItemId, fileName, body) { const item = { id: crypto.randomUUID(), name: fileName, size: body.byteLength, file: {}, parentReference: { driveId, id: parentItemId } }; this.items.set(item.id, item); return item; }
  async uploadLargeFile(driveId, parentItemId, fileName, body) { return this.uploadSmallFile(driveId, parentItemId, fileName, body); }
  async verifyItemExists(_driveId, itemId) { return { exists: this.items.has(itemId), item: this.items.get(itemId) || null }; }
}
