import {
  bootstrapStorageRoot,
  ensureEventStorageFolders
} from '../services/storageProvisioning.service.js';
import {
  completePublicUploadFile,
  createPhotographerUploadRequest,
  extendPhotographerUploadRequest,
  finalizePublicSubmission,
  getPhotographerUploadRequest,
  getPublicUploadContext,
  getUploadRequestProgress,
  initializePublicUploadFile,
  listPhotographerUploadRequests,
  reportPublicUploadProgress,
  resendPhotographerUploadRequest,
  revokePhotographerUploadRequest,
  uploadSmallFileViaBackend
} from '../services/photographerUpload.service.js';
import { storageConfigSummary } from '../services/microsoftGraph.service.js';

function data(res, payload, status = 200) {
  res.status(status).json({ data: payload });
}

function preventPublicResponseCaching(res) {
  res.set('Cache-Control', 'no-store, max-age=0');
  res.set('Pragma', 'no-cache');
  res.set('Expires', '0');
}

export function getStorageConfig(_req, res) {
  data(res, storageConfigSummary());
}

export async function postStorageBootstrap(req, res) {
  data(res, await bootstrapStorageRoot({ dryRun: !req.body?.apply }), req.body?.apply ? 201 : 200);
}

export async function postEventStorageProvision(req, res) {
  data(res, await ensureEventStorageFolders(req.params.eventId, {
    dryRun: Boolean(req.body?.dryRun),
    actor: req.user
  }), req.body?.dryRun ? 200 : 201);
}

export async function postPhotographerUploadRequest(req, res) {
  data(res, await createPhotographerUploadRequest(req.params.eventId, req.body || {}, req.user), 201);
}

export function getPhotographerUploadRequests(req, res) {
  data(res, listPhotographerUploadRequests(req.params.eventId));
}

export function getPhotographerUploadRequestResponse(req, res) {
  data(res, getPhotographerUploadRequest(req.params.requestId));
}

export function postPhotographerUploadRequestRevoke(req, res) {
  data(res, revokePhotographerUploadRequest(req.params.requestId, req.user));
}

export function postPhotographerUploadRequestResend(req, res) {
  data(res, resendPhotographerUploadRequest(req.params.requestId, req.user));
}

export function postPhotographerUploadRequestExtend(req, res) {
  data(res, extendPhotographerUploadRequest(req.params.requestId, req.body || {}, req.user));
}

export function getPhotographerUploadRequestProgress(req, res) {
  data(res, getUploadRequestProgress(req.params.requestId));
}

export function getPublicPhotographerUploadContext(req, res) {
  preventPublicResponseCaching(res);
  data(res, getPublicUploadContext(req.params.publicToken));
}

export async function postPublicPhotographerUploadFile(req, res) {
  preventPublicResponseCaching(res);
  data(res, await initializePublicUploadFile(req.params.publicToken, req.body || {}), 201);
}

export function patchPublicPhotographerUploadProgress(req, res) {
  preventPublicResponseCaching(res);
  data(res, reportPublicUploadProgress(req.params.publicToken, req.params.mediaFileId, req.body || {}));
}

export async function postPublicPhotographerUploadComplete(req, res) {
  preventPublicResponseCaching(res);
  data(res, await completePublicUploadFile(req.params.publicToken, req.params.mediaFileId, req.body || {}));
}

export async function postPublicPhotographerUploadSmallFile(req, res) {
  preventPublicResponseCaching(res);
  data(res, await uploadSmallFileViaBackend(req.params.publicToken, req.params.mediaFileId, req.body?.contentBase64 || ''));
}

export function postPublicPhotographerSubmit(req, res) {
  preventPublicResponseCaching(res);
  data(res, finalizePublicSubmission(req.params.publicToken), 201);
}
