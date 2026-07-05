import { getAppHealth } from '../services/appInfo.service.js';

export function getHealth(_req, res) {
  res.json(getAppHealth());
}
