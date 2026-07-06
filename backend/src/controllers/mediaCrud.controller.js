import {
  createAsset,
  createFolder,
  createSyncJob,
  setAssetTags,
  updateAsset,
  updateFolder,
  updateSyncJob
} from '../services/mediaCrud.service.js';

export function postFolder(req, res) {
  res.status(201).json({ data: createFolder(req.body) });
}

export function patchFolder(req, res) {
  res.json({ data: updateFolder(req.params.folderId, req.body) });
}

export function postAsset(req, res) {
  res.status(201).json({ data: createAsset(req.body) });
}

export function patchAsset(req, res) {
  res.json({ data: updateAsset(req.params.assetId, req.body) });
}

export function putAssetTags(req, res) {
  res.json({ data: setAssetTags(req.params.assetId, req.body) });
}

export function postSyncJob(req, res) {
  res.status(201).json({ data: createSyncJob(req.body) });
}

export function patchSyncJob(req, res) {
  res.json({ data: updateSyncJob(req.params.syncJobId, req.body) });
}
