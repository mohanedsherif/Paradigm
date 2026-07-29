import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractDetectionConcepts,
  hybridRank,
  scoreDetectionEvidence,
} from '../services/mediaSearchRanking.service.js';

test('detection concepts normalize business aliases in English and Arabic', () => {
  assert.deepEqual(
    extractDetectionConcepts('Speaker behind a lectern with a big LED wall').sort(),
    ['led_screen', 'people', 'podium'].sort(),
  );
  assert.deepEqual(
    extractDetectionConcepts('متحدث أمام شاشة على منصة').sort(),
    ['led_screen', 'people', 'podium'].sort(),
  );
});

test('detection evidence rewards multiple relevant detected objects', () => {
  const score = scoreDetectionEvidence('speaker at podium with LED screen', [
    { className: 'speaker', confidence: 0.8 },
    { className: 'podium', confidence: 0.9 },
    { className: 'led_screen', confidence: 0.7 },
  ]);
  assert.ok(score > 0.79 && score < 0.81);
});

test('hybrid ranking can promote a structurally relevant image', () => {
  const ranked = hybridRank([
    {
      name: 'semantic-only.jpg',
      similarity: 0.9,
      detections: [{ className: 'backdrop', confidence: 0.9 }],
    },
    {
      name: 'podium.jpg',
      similarity: 0.86,
      detections: [
        { className: 'speaker', confidence: 0.95 },
        { className: 'podium', confidence: 0.95 },
        { className: 'led_screen', confidence: 0.95 },
      ],
    },
  ], 'speaker at podium with LED screen', { vector: 0.7, detection: 0.2, metadata: 0.1 });
  assert.equal(ranked[0].name, 'podium.jpg');
  assert.ok(ranked[0].finalScore > ranked[1].finalScore);
});
