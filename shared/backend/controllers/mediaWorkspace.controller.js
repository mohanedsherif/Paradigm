import { getMediaWorkspace } from '../services/mediaWorkspace.service.js';

export function getWorkspace(_req, res) {
  res.json(getMediaWorkspace());
}
