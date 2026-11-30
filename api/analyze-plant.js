import {
  analyzePlantPhoto,
  validatePlantImagePayload,
} from '../src/api-services.mjs';

const MAX_BODY_BYTES = 12 * 1024 * 1024;

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(body);
}

async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return req.body;
  if (typeof req.body === 'string') return req.body ? JSON.parse(req.body) : {};

  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > MAX_BODY_BYTES) throw Object.assign(new Error('Request body too large'), { status: 413 });
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    sendJson(res, 405, { error: 'Method Not Allowed' });
    return;
  }

  let payload;
  try {
    payload = await readJsonBody(req);
  } catch (err) {
    sendJson(res, err.status || 400, { error: err.message || 'Bad request' });
    return;
  }

  const checked = validatePlantImagePayload(payload);
  if (!checked.ok) {
    sendJson(res, 400, { error: checked.error });
    return;
  }

  const analysis = await analyzePlantPhoto({
    imageBase64: checked.imageBase64,
    mimeType: checked.mimeType,
    lang: checked.lang,
  });
  sendJson(res, analysis.status, analysis.body);
}
