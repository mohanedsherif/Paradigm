import { createMediaAccessLinks, getSignedMediaContent } from '../services/mediaAccess.service.js';

export async function postMediaAccessLinks(req, res) {
  const links = await createMediaAccessLinks(req.params.mediaId, req.user);
  res.json(links);
}

export async function getSignedMediaPreview(req, res) {
  const content = await getSignedMediaContent({ mediaId: req.params.mediaId, mode: 'preview', query: req.query });
  res.setHeader('Content-Type', content.contentType);
  res.setHeader('Content-Disposition', `${content.disposition}; filename="${content.fileName}"`);
  res.setHeader('Cache-Control', 'private, max-age=60');
  res.send(content.body);
}

export async function getSignedMediaDownload(req, res) {
  const content = await getSignedMediaContent({ mediaId: req.params.mediaId, mode: 'download', query: req.query });
  res.setHeader('Content-Type', content.contentType);
  res.setHeader('Content-Disposition', `${content.disposition}; filename="${content.fileName}"`);
  res.setHeader('Cache-Control', 'private, max-age=60');
  res.send(content.body);
}
