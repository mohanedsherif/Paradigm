import { getAppMessage } from '../services/appInfo.service.js';

export function getMessage(_req, res) {
  res.json(getAppMessage());
}
