import {
  completeOneDriveAuthorization,
  disconnectOneDrive,
  getOneDriveFailureRedirect,
  getOneDriveAuthorizeUrl,
  getOneDriveConnection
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
