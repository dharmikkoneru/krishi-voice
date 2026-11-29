import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  normalizePlantAnalysis,
  validatePlantImagePayload,
} from '../src/plant-analysis.mjs';

const kb = JSON.parse(readFileSync(new URL('../kb.json', import.meta.url), 'utf8'));

test('validates plant image payloads and rejects bad MIME or empty data', () => {
  const validB64 = 'A'.repeat(120);
  const ok = validatePlantImagePayload({
    imageBase64: `data:image/jpeg;base64,${validB64}`,
    mimeType: 'image/jpeg',
    lang: 'te',
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.imageBase64, validB64);
  assert.equal(ok.lang, 'te');

  assert.equal(
    validatePlantImagePayload({ imageBase64: validB64, mimeType: 'image/svg+xml' }).ok,
    false
  );
  assert.equal(
    validatePlantImagePayload({ imageBase64: 'short', mimeType: 'image/png' }).ok,
    false
  );
});

test('constrains matched diagnosis strictly to kb.json entries and lex tags', () => {
  const res = normalizePlantAnalysis(
    {
      isChilli: true,
      detectedCrop: 'chilli',
      entryId: 'thrips',
      confidence: 'high',
      tags: ['curl', 'up', 'fake_invented_tag'],
      visualObservations: 'Leaves show upward curling along the edges.',
    },
    kb
  );
  assert.equal(res.status, 'matched');
  assert.equal(res.entryId, 'thrips');
  assert.equal(res.sure, true);
  assert.deepEqual(res.tags, ['curl', 'up']);
});

test('maps non-chilli crops to safe refusal status', () => {
  const res = normalizePlantAnalysis(
    {
      isChilli: false,
      detectedCrop: 'tomato',
      entryId: 'thrips',
      confidence: 'high',
      tags: ['curl'],
      visualObservations: 'This appears to be a tomato plant.',
    },
    kb
  );
  assert.equal(res.status, 'other_crop');
  assert.equal(res.entryId, 'unknown');
  assert.deepEqual(res.tags, []);
});

test('supports healthy plant result and rejects unknown invented entries', () => {
  const healthy = normalizePlantAnalysis(
    {
      isChilli: true,
      entryId: 'healthy',
      confidence: 'high',
      tags: [],
      visualObservations: 'Leaves look dark green and healthy.',
    },
    kb
  );
  assert.equal(healthy.status, 'healthy');

  const invented = normalizePlantAnalysis(
    {
      isChilli: true,
      entryId: 'powdery_mildew_not_in_kb',
      confidence: 'high',
      tags: ['spots'],
      visualObservations: 'White powdery patches on leaves.',
    },
    kb
  );
  assert.equal(invented.status, 'unknown');
  assert.equal(invented.entryId, 'unknown');
  assert.equal(invented.sure, false);
});
