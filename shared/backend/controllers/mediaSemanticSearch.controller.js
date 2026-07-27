import { searchMediaSemantically } from '../services/mediaSemanticSearch.service.js';

export async function postSemanticMediaSearch(req, res) {
  const data = await searchMediaSemantically({
    query: req.body?.query ?? req.body?.q,
    limit: req.body?.limit,
    clientId: req.body?.clientId,
    eventId: req.body?.eventId,
  }, req.user);

  res.json(data);
}
