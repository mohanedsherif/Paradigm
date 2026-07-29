import { searchMediaSemantically } from '../services/mediaSemanticSearch.service.js';

export async function postSemanticMediaSearch(req, res) {
  const data = await searchMediaSemantically({
    query: req.body?.query ?? req.body?.q,
    limit: req.body?.limit,
    clientId: req.body?.clientId,
    eventId: req.body?.eventId,
    category: req.body?.category ?? req.body?.primaryCategory,
    location: req.body?.location,
    accountManagerId: req.body?.accountManagerId,
    dateFrom: req.body?.dateFrom,
    dateTo: req.body?.dateTo,
    fileType: req.body?.fileType,
    detectionClass: req.body?.detectionClass,
    debug: req.body?.debug === true,
  }, req.user);

  res.json(data);
}
