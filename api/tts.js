import { synthesizeSpeech } from '../src/api-services.mjs';

const MAX_BODY_BYTES = 16 * 1024;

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

  const text = typeof payload?.text === 'string' ? payload.text.trim() : '';
  if (!text) {
    sendJson(res, 400, { error: 'Missing text to speak.' });
    return;
  }
  if (text.length > 650) {
    sendJson(res, 400, { error: 'Text exceeds maximum speech length.' });
    return;
  }

  try {
    const result = await synthesizeSpeech({
      text,
      lang: payload.lang,
      gender: payload.gender,
      slow: payload.slow,
    });
    res.statusCode = 200;
    res.setHeader('Content-Type', result.contentType);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('X-TTS-Engine', result.engine);
    res.setHeader('X-Voice-Name', result.voiceName);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.end(result.audio);
  } catch (err) {
    console.error('TTS error:', err?.message || err);
    sendJson(res, 502, { error: 'Speech synthesis failed.' });
  }
}
