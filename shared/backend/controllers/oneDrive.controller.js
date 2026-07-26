import {
  completeOneDriveAuthorization,
  createOneDriveUploadSession,
  disconnectOneDrive,
  getOneDriveFailureRedirect,
  getOneDriveAuthorizeUrl,
  getOneDriveConnection,
  listOneDriveItems,
  uploadOneDriveSessionChunk,
  uploadOneDriveSmallFile
} from '../services/oneDrive.service.js';

export function getOneDriveStatus(_req, res) {
  res.json({ data: getOneDriveConnection() });
}

export function getOneDriveAuthorizeUrlResponse(_req, res) {
  res.json({ data: { authorizeUrl: getOneDriveAuthorizeUrl() } });
}

export async function getOneDriveCallback(req, res) {
  try {
    const redirectUrl = await completeOneDriveAuthorization({
      code: req.query.code,
      state: req.query.state,
      error: req.query.error,
      errorDescription: req.query.error_description
    });

    res.redirect(302, redirectUrl);
  } catch (error) {
    res.redirect(302, getOneDriveFailureRedirect(error.message));
  }
}

export function deleteOneDriveConnection(_req, res) {
  res.json({ data: disconnectOneDrive() });
}

export async function getOneDriveFiles(req, res) {
  const data = await listOneDriveItems({
    itemId: req.query.itemId,
    path: req.query.path,
    search: req.query.search
  });

  res.json({ data });
}

export async function postOneDriveSmallUpload(req, res) {
  const data = await uploadOneDriveSmallFile(req.body);
  res.status(201).json({ data });
}

export async function postOneDriveUploadSession(req, res) {
  const data = await createOneDriveUploadSession(req.body);
  res.status(201).json({ data });
}

export async function putOneDriveUploadSessionChunk(req, res) {
  const data = await uploadOneDriveSessionChunk(req.body);
  res.json({ data });
}
