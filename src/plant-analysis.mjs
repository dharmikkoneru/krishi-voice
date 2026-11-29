export const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
export const ALLOWED_LANGS = new Set(['te', 'hi', 'en']);
export const MAX_IMAGE_BASE64_LEN = 8 * 1024 * 1024; // ~6MB binary

export function validatePlantImagePayload(body) {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Missing request payload.' };
  }
  const mimeType = typeof body.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : '';
  if (!ALLOWED_IMAGE_MIMES.has(mimeType)) {
    return { ok: false, error: 'Unsupported image format. Please use JPEG, PNG, or WebP.' };
  }
  const rawBase64 = typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : '';
  const cleaned = rawBase64.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
  if (!cleaned || cleaned.length < 64) {
    return { ok: false, error: 'Image data is missing or too small.' };
  }
  if (cleaned.length > MAX_IMAGE_BASE64_LEN) {
    return { ok: false, error: 'Image is too large. Please capture a smaller photo.' };
  }
  if (!/^[A-Za-z0-9+/=]+$/.test(cleaned)) {
    return { ok: false, error: 'Invalid base64 image data.' };
  }
  const lang = ALLOWED_LANGS.has(body.lang) ? body.lang : 'en';
  return { ok: true, mimeType, imageBase64: cleaned, lang };
}

export function normalizePlantAnalysis(raw, kb) {
  const validEntries = new Set((kb?.entries || []).map((e) => e.id));
  const validLex = new Set(Object.keys(kb?.lex || {}));

  const isChilli = raw?.isChilli !== false;
  const detectedCrop =
    typeof raw?.detectedCrop === 'string' && raw.detectedCrop.trim()
      ? raw.detectedCrop.trim().slice(0, 60)
      : isChilli
        ? 'chilli'
        : 'other';

  const visualObservations =
    typeof raw?.visualObservations === 'string'
      ? raw.visualObservations.trim().slice(0, 320)
      : '';

  const rawConfidence = typeof raw?.confidence === 'string' ? raw.confidence.toLowerCase() : 'low';
  const confidence =
    rawConfidence === 'high' || rawConfidence === 'medium' || rawConfidence === 'low'
      ? rawConfidence
      : 'low';

  const tags = Array.isArray(raw?.tags)
    ? [...new Set(raw.tags.filter((t) => typeof t === 'string' && validLex.has(t)))]
    : [];

  if (!isChilli) {
    return {
      status: 'other_crop',
      entryId: 'unknown',
      tags: [],
      confidence: 'low',
      sure: false,
      detectedCrop,
      visualObservations,
    };
  }

  const rawEntry = typeof raw?.entryId === 'string' ? raw.entryId.trim().toLowerCase() : 'unknown';

  if (rawEntry === 'healthy') {
    return {
      status: 'healthy',
      entryId: 'healthy',
      tags: [],
      confidence,
      sure: confidence === 'high',
      detectedCrop: 'chilli',
      visualObservations,
    };
  }

  if (validEntries.has(rawEntry)) {
    return {
      status: 'matched',
      entryId: rawEntry,
      tags,
      confidence,
      sure: confidence === 'high',
      detectedCrop: 'chilli',
      visualObservations,
    };
  }

  return {
    status: 'unknown',
    entryId: 'unknown',
    tags,
    confidence: 'low',
    sure: false,
    detectedCrop: 'chilli',
    visualObservations,
  };
}
