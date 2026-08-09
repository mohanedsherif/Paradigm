import { searchMediaSemantically } from '../services/mediaSemanticSearch.service.js';
import { setManualMediaCategory } from '../db/repositories/mediaDetections.repository.js';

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
    mediaPhase: req.body?.mediaPhase ?? req.body?.phase,
    mediaGroup: req.body?.mediaGroup,
    mediaType: req.body?.mediaType,
    approvalStatus: req.body?.approvalStatus,
    designVersion: req.body?.designVersion,
    year: req.body?.year,
    month: req.body?.month,
    debug: req.body?.debug === true,
  }, req.user);

  res.json(data);
}

export async function patchMediaCategory(req, res) {
  const media = await setManualMediaCategory({
    mediaId: req.params.mediaId,
    category: req.body?.category,
    actorId: req.user?.profileId || req.user?.id,
  });
  if (!media) return res.status(404).json({ error: 'Media item not found.' });
  return res.json({ data: media });
}
