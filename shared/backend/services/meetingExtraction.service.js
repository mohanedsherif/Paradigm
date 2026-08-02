const categoryMatchers = [
  ['budget', /\b(?:budget|cost|price|egp|usd|sar)\b|(?:ميزانية|تكلفة|سعر)/iu],
  ['venue', /\b(?:venue|hall|hotel|location)\b|(?:قاعة|فندق|مكان|موقع)/iu],
  ['event_date', /\b(?:event date|meeting date|on \d{4}-\d{2}-\d{2})\b|(?:تاريخ الفعالية|موعد الفعالية)/iu],
  ['deadline', /\b(?:deadline|due|by \d{4}-\d{2}-\d{2}|before|asap|next (?:week|monday|tuesday|wednesday|thursday|friday|saturday|sunday))\b|(?:موعد التسليم|قبل|أسرع وقت|القادم)/iu],
  ['attendees', /\b(?:guest|attendee|people|pax)\b|(?:حضور|ضيف|شخص)/iu],
  ['branding', /\b(?:brand|branding|logo|color|identity)\b|(?:هوية|شعار|ألوان)/iu],
  ['stage', /\b(?:stage|podium|backdrop|led)\b|(?:مسرح|منصة|خلفية|شاشة)/iu],
  ['lighting', /\b(?:light|lighting)\b|(?:إضاءة)/iu],
  ['audiovisual', /\b(?:audio|visual|av|screen|sound)\b|(?:صوت|سمعي|بصري|شاشة)/iu],
  ['photography', /\b(?:photo|photography|shot|camera)\b|(?:تصوير|صور|لقطات)/iu],
  ['deliverable', /\b(?:deliverable|design|proposal|render|revision|send|prepare)\b|(?:تسليم|تصميم|مقترح|تعديل|يرسل)/iu],
  ['risk', /\b(?:risk|blocker|blocked|delay)\b|(?:مخاطر|عائق|تأخير)/iu],
  ['missing_information', /\b(?:needs? confirmation|not confirmed|unknown|missing|tbd)\b|(?:يحتاج تأكيد|غير مؤكد|ناقص)/iu]
];

const departmentMatchers = [
  ['studio', /\b(?:studio|design|branding|stage|lighting|backdrop|led)\b|(?:استوديو|تصميم|هوية|مسرح|إضاءة)/iu],
  ['photography', /\b(?:photo|photography|shot|camera)\b|(?:تصوير|صور|لقطات)/iu],
  ['commercial', /\b(?:commercial|budget|quote|price|proposal)\b|(?:تجاري|ميزانية|عرض سعر)/iu],
  ['operations', /\b(?:operation|venue|setup|dismantl|supplier|logistic)\b|(?:تشغيل|تركيب|فك|مورد)/iu],
  ['production', /\b(?:production|fabricat|build)\b|(?:إنتاج|تصنيع)/iu]
];

function cleanText(value, max = 5000) {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function confidence(value, fallback = 0.7) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? Math.min(1, Math.max(0, numeric)) : fallback;
}

function dateInfo(text) {
  const exact = text.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  if (exact && !Number.isNaN(Date.parse(`${exact[1]}T09:00:00Z`))) {
    return { originalDateText: exact[1], suggestedDate: `${exact[1]}T09:00:00.000Z`, dateConfidence: 0.98, requiresConfirmation: false };
  }
  const relative = text.match(/\b(next\s+(?:week|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|asap|before the event)\b|(?:الثلاثاء القادم|الأسبوع القادم|أسرع وقت|قبل الفعالية)/iu);
  return relative
    ? { originalDateText: relative[0], suggestedDate: null, dateConfidence: 0.45, requiresConfirmation: true }
    : { originalDateText: null, suggestedDate: null, dateConfidence: null, requiresConfirmation: true };
}

function actionTitle(description) {
  const value = cleanText(description, 240).replace(/[.!؟]+$/, '');
  return value.length > 90 ? `${value.slice(0, 87)}…` : value;
}

export function validateMeetingExtraction(input) {
  if (!input || typeof input !== 'object') throw new Error('Meeting extraction must be an object.');
  if (typeof input.summary !== 'string') throw new Error('Meeting extraction summary must be text.');
  for (const field of ['requirements', 'deliverables', 'decisions', 'unresolvedQuestions', 'actionItems']) {
    if (!Array.isArray(input[field])) throw new Error(`Meeting extraction ${field} must be an array.`);
  }
  for (const item of [...input.requirements, ...input.actionItems]) {
    if (!Number.isFinite(Number(item.confidence)) || Number(item.confidence) < 0 || Number(item.confidence) > 1) {
      throw new Error('Meeting extraction confidence must be between 0 and 1.');
    }
  }
  return input;
}

export function extractMeetingIntelligence(conversation) {
  const requirements = [];
  const unresolvedQuestions = [];
  const seen = new Set();
  for (const segment of conversation.segments) {
    for (const [category, matcher] of categoryMatchers) {
      if (!matcher.test(segment.text)) continue;
      const key = `${category}:${segment.text.toLocaleLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const item = {
        category,
        value: cleanText(segment.text),
        confidence: category === 'missing_information' ? 0.9 : 0.82,
        sourceSequenceNumber: segment.sequenceNumber,
        sourceReference: `${segment.speaker || 'Speaker'} · ${segment.start ?? 'unknown'}s`,
        status: 'PENDING'
      };
      requirements.push(item);
      if (category === 'missing_information') unresolvedQuestions.push(item.value);
    }
  }

  const providerActions = conversation.actionItems
    .map((item) => cleanText(typeof item === 'string' ? item : item?.description || item?.title))
    .filter(Boolean);
  const inferredActions = conversation.segments
    .filter((segment) => /\b(?:must|should|need to|please|follow up|send|prepare|confirm)\b|(?:لازم|يجب|يرجى|إرسال|تحضير|تأكيد)/iu.test(segment.text))
    .map((segment) => ({ text: cleanText(segment.text), segment }));
  const actionTexts = providerActions.length ? providerActions.map((text) => ({ text, segment: conversation.segments.find((candidate) => candidate.text.includes(text.slice(0, 30))) })) : inferredActions;
  const actionItems = [...new Map(actionTexts.map((entry) => [entry.text.toLocaleLowerCase(), entry])).values()].map(({ text, segment }) => {
    const department = departmentMatchers.find(([, matcher]) => matcher.test(text))?.[0] || 'account_management';
    return {
      title: actionTitle(text),
      description: text,
      department,
      priority: /\b(?:urgent|asap|immediately)\b|(?:عاجل|أسرع وقت|فوراً)/iu.test(text) ? 'HIGH' : 'MEDIUM',
      confidence: providerActions.includes(text) ? 0.88 : 0.72,
      sourceSequenceNumber: segment?.sequenceNumber || null,
      sourceReference: segment ? `${segment.speaker || 'Speaker'} · ${segment.start ?? 'unknown'}s` : 'Omi structured action item',
      ...dateInfo(text),
      approvalStatus: 'PENDING'
    };
  });
  const decisions = conversation.segments.filter((segment) => /\b(?:confirmed|agreed|approved|final)\b|(?:تم الاتفاق|مؤكد|اعتمد)/iu.test(segment.text)).map((segment) => cleanText(segment.text));
  const deliverables = requirements.filter((item) => item.category === 'deliverable').map((item) => item.value);
  return validateMeetingExtraction({
    schemaVersion: 1,
    summary: cleanText(conversation.overview || conversation.segments.slice(0, 3).map((segment) => segment.text).join(' '), 3000) || 'Not mentioned',
    client: { name: null, confidence: 0 },
    event: { name: null, date: null, venue: null, confidence: 0 },
    requirements,
    deliverables,
    decisions,
    unresolvedQuestions,
    actionItems
  });
}

