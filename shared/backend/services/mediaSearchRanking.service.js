const CONCEPT_ALIASES = {
  people: ['people', 'person', 'speaker', 'audience', 'attendee', 'متحدث', 'أشخاص', 'جمهور'],
  podium: ['podium', 'lectern', 'speaker stand', 'stage podium', 'منصة'],
  stage_setup: ['stage', 'stage setup', 'conference stage', 'event stage', 'مسرح'],
  led_screen: ['led screen', 'screen', 'big screen', 'video wall', 'led wall', 'شاشة'],
  registration_counter: ['registration counter', 'registration desk', 'check-in desk', 'welcome desk', 'كاونتر التسجيل'],
  backdrop: ['backdrop', 'branded wall', 'event background', 'خلفية'],
  lighting: ['lighting', 'stage lights', 'lighting system', 'إضاءة'],
  exhibition_booth: ['exhibition booth', 'booth', 'company stand', 'ستاند'],
  logo: ['logo', 'company logo', 'brand mark', 'شعار'],
  giveaway: ['giveaway', 'giveaway bags', 'event gifts', 'هدايا'],
  ballroom: ['ballroom', 'conference hall', 'قاعة'],
  chair: ['chair', 'chairs', 'side tables', 'كراسي'],
};

function normalizedText(value) {
  return String(value || '')
    .toLocaleLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractDetectionConcepts(query) {
  const text = normalizedText(query);
  return Object.entries(CONCEPT_ALIASES)
    .filter(([, aliases]) => aliases.some((alias) => text.includes(normalizedText(alias))))
    .map(([concept]) => concept);
}

function detectionMatchesConcept(className, concept) {
  const normalizedClass = normalizedText(className);
  if (normalizedClass === normalizedText(concept)) return true;
  return (CONCEPT_ALIASES[concept] || []).some((alias) => normalizedClass === normalizedText(alias));
}

export function scoreDetectionEvidence(query, detections = []) {
  const concepts = extractDetectionConcepts(query);
  if (!concepts.length) return 0;
  const scores = concepts.map((concept) => {
    const matches = detections.filter((item) => detectionMatchesConcept(item.className, concept));
    return matches.length ? Math.max(...matches.map((item) => Number(item.confidence) || 0)) : 0;
  });
  return scores.reduce((sum, score) => sum + score, 0) / concepts.length;
}

export function scoreMetadataEvidence(query, result = {}) {
  const queryTokens = new Set(normalizedText(query).split(' ').filter((token) => token.length > 2));
  if (!queryTokens.size) return 0;
  const metadata = normalizedText([
    result.name,
    result.folderPath,
    result.category,
    result.primaryCategory,
    result.mediaGroup,
    result.mediaType,
    result.approvalStatus,
    result.designVersion,
    result.event?.name,
    result.event?.location,
    result.client?.name,
  ].filter(Boolean).join(' '));
  const matches = [...queryTokens].filter((token) => metadata.includes(token)).length;
  return matches / queryTokens.size;
}

export function hybridRank(items, query, weights) {
  // `detection` is accepted only for backwards-compatible callers/tests. The
  // production search configuration no longer supplies it; categorization and
  // business metadata are the authoritative structured signals.
  const legacyDetectionWeight = Number(weights.detection) || 0;
  const totalWeight = weights.vector + weights.metadata + legacyDetectionWeight;
  if (!Number.isFinite(totalWeight) || totalWeight <= 0) {
    throw new Error('Semantic search ranking weights must have a positive total.');
  }
  return items
    .map((item) => {
      const vectorScore = Math.max(0, Math.min(1, Number(item.similarity) || 0));
      const metadataScore = scoreMetadataEvidence(query, item);
      const detectionScore = legacyDetectionWeight ? scoreDetectionEvidence(query, item.detections) : 0;
      const normalizedQuery = normalizedText(query);
      const versionHistoryRequested = normalizedQuery.includes('all versions') || normalizedQuery.includes('version history');
      const approvalScore = !versionHistoryRequested
        && normalizedText(item.mediaType) === 'design'
        && normalizedText(item.approvalStatus) === 'approved'
        ? 0.15
        : normalizedQuery.includes('approved') && normalizedText(item.approvalStatus) === 'approved' ? 1 : 0;
      const businessMetadataScore = Math.min(1, metadataScore + approvalScore);
      const finalScore = (
        weights.vector * vectorScore
        + weights.metadata * businessMetadataScore
        + legacyDetectionWeight * detectionScore
      ) / totalWeight;
      return { ...item, vectorScore, metadataScore: businessMetadataScore, detectionScore, approvalScore, finalScore };
    })
    .sort((left, right) => right.finalScore - left.finalScore);
}
