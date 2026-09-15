import { searchAuthorizedOneDriveMedia } from '../services/oneDriveMediaSearch.service.js';
import { createAnonymousViewLink, getTemporaryDownloadReference } from '../services/graphDrive.service.js';

export async function getOneDriveMediaSearch(req, res) {
  const data = await searchAuthorizedOneDriveMedia({
    q: req.query.q,
    folderId: req.query.folderId,
    folderPath: req.query.folderPath,
    category: req.query.category,
    date: req.query.date,
    dateFrom: req.query.dateFrom,
    dateTo: req.query.dateTo,
    month: req.query.month,
    phase: req.query.phase,
    mediaGroup: req.query.mediaGroup,
    mediaType: req.query.mediaType,
    approvalStatus: req.query.approvalStatus,
    designVersion: req.query.designVersion,
    page: req.query.page,
    limit: req.query.limit,
    cursor: req.query.cursor
  }, req.user);

  res.json(data);
}

export async function getOneDriveMediaAccess(req, res) {
  const temporaryUrl = await getTemporaryDownloadReference(req.params.driveId, req.params.itemId);
  if (!temporaryUrl) {
    res.status(404).json({ code: 'ONEDRIVE_MEDIA_URL_NOT_FOUND', error: 'Unable to create a OneDrive media link.' });
    return;
  }

  res.setHeader('Cache-Control', req.params.mode === 'download' ? 'no-store' : 'private, max-age=60');
  res.redirect(302, temporaryUrl);
}

export async function postOneDriveShareLink(req, res) {
  const shareUrl = await createAnonymousViewLink(req.params.driveId, req.params.itemId);
  if (!shareUrl) {
    res.status(404).json({ code: 'ONEDRIVE_SHARE_LINK_NOT_FOUND', error: 'Unable to create a public share link.' });
    return;
  }
  res.json({ shareUrl });
}
