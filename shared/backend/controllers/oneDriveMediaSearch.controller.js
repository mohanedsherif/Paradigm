import { searchAuthorizedOneDriveMedia } from '../services/oneDriveMediaSearch.service.js';

export async function getOneDriveMediaSearch(req, res) {
  const data = await searchAuthorizedOneDriveMedia({
    q: req.query.q,
    folderId: req.query.folderId,
    category: req.query.category,
    date: req.query.date,
    dateFrom: req.query.dateFrom,
    dateTo: req.query.dateTo,
    month: req.query.month,
    page: req.query.page,
    limit: req.query.limit,
    cursor: req.query.cursor
  }, req.user);

  res.json(data);
}
