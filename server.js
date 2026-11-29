import express from 'express';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import {
  ALLOWED_LANGS,
  normalizePlantAnalysis,
  validatePlantImagePayload,
} from './src/plant-analysis.mjs';
import {
  normalizeVoiceGender,
  resolveGeminiVoiceName,
  resolveNeuralVoiceName,
} from './src/voice.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const app = express();
const port = Number(process.env.PORT) || 3000;

const VISION_MODEL = 'gemini-4-hydrogen';
const TTS_MODEL = 'gemini-3.8-flash-lite-tts';
const KB = JSON.parse(readFileSync(join(__dirname, 'kb.json'), 'utf8'));

let cachedAi = null;
function getAiClient() {
  if (cachedAi) return cachedAi;
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  cachedAi = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  return cachedAi;
}

const TTS_CACHE = new Map();
const TTS_CACHE_MAX = 50;

const LANG_NAME = {
  te: 'Telugu',
  hi: 'Hindi',
  en: 'simple Indian English',
};

const TTS_STYLES = {
  te: {
    female:
      'Warm, patient, crystal-clear female Telugu agricultural advisor speaking naturally to a small chilli farmer in Andhra Pradesh and Telangana. Use clear pronunciation and gentle pauses.',
    male:
      'Warm, steady, trustworthy male Telugu agricultural advisor speaking naturally to a small chilli farmer in Andhra Pradesh and Telangana. Use clear pronunciation and calm pauses.',
  },
  hi: {
    female:
      'Warm, patient, clear female Hindi agricultural advisor speaking naturally to an Indian farmer. Use simple natural pronunciation and gentle pauses.',
    male:
      'Warm, steady, trustworthy male Hindi agricultural advisor speaking clearly to an Indian farmer. Use simple natural pronunciation and calm pauses.',
  },
  en: {
    female:
      'Warm, friendly, articulate female Indian English agricultural advisor speaking clearly to a farmer at an unhurried pace.',
    male:
      'Warm, steady, articulate male Indian English agricultural advisor speaking clearly to a farmer at an unhurried pace.',
  },
};

const PLANT_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    isChilli: {
      type: Type.BOOLEAN,
      description:
        'True if the image shows a chilli / pepper plant, leaves, or fruit, or a close-up leaf/pod that could be chilli. False if clearly a different crop or not a plant.',
    },
    detectedCrop: {
      type: Type.STRING,
      description: 'Short crop name observed, e.g. "chilli", "tomato", or "not a plant".',
    },
    entryId: {
      type: Type.STRING,
      description:
        'Must be exactly one of: "thrips", "mites", "virus", "anthracnose", "borer", "healthy", or "unknown".',
    },
    confidence: {
      type: Type.STRING,
      description: 'Must be one of: "high", "medium", or "low".',
    },
    tags: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        'Visible symptom keys chosen strictly from: curl, up, down, insect, white, yellow, spots, fruit, hole, caterpillar, stunt, bronze, rain.',
    },
    visualObservations: {
      type: Type.STRING,
      description:
        '1-2 concise plain-language sentences in the requested language describing the visible symptoms on the plant. Never mention chemical pesticide brand names or doses.',
    },
  },
  required: [
    'isChilli',
    'detectedCrop',
    'entryId',
    'confidence',
    'tags',
    'visualObservations',
  ],
};

function cachePut(key, value) {
  TTS_CACHE.set(key, value);
  if (TTS_CACHE.size > TTS_CACHE_MAX) {
    const oldest = TTS_CACHE.keys().next().value;
    TTS_CACHE.delete(oldest);
  }
}

app.disable('x-powered-by');
app.use(express.json({ limit: '10mb' }));

app.get(['/', '/index.html'], (_req, res) => {
  res.sendFile(join(__dirname, 'index.html'));
});

app.get('/kb.json', (_req, res) => {
  res.sendFile(join(__dirname, 'kb.json'));
});

app.get('/sw.js', (_req, res) => {
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(join(__dirname, 'sw.js'));
});

app.get('/src/history.mjs', (_req, res) => {
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(join(__dirname, 'src', 'history.mjs'));
});

app.get('/src/voice.mjs', (_req, res) => {
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(join(__dirname, 'src', 'voice.mjs'));
});

app.use(
  '/src/assets/images',
  express.static(join(__dirname, 'src', 'assets', 'images'), {
    maxAge: '7d',
    dotfiles: 'ignore',
  })
);

app.post('/api/analyze-plant', async (req, res) => {
  const checked = validatePlantImagePayload(req.body);
  if (!checked.ok) {
    res.status(400).json({ error: checked.error });
    return;
  }

  const ai = getAiClient();
  if (!ai) {
    res.status(503).json({
      error:
        'Plant photo analysis is temporarily unavailable. Please try again shortly or describe symptoms using voice or quick options.',
    });
    return;
  }

  const targetLangName = LANG_NAME[checked.lang] || LANG_NAME.en;
  const systemInstruction = [
    'You are a careful chilli crop diagnostic assistant for smallholder farmers in India.',
    'Inspect the photo and classify ONLY into the verified chilli conditions below:',
    '- "thrips": leaves curling upward, tiny insects or silvery streaks under leaves.',
    '- "mites": leaves curling downward, bronzing or reddish-brown underside.',
    '- "virus": leaf curl virus with small stunted yellow crinkled new leaves.',
    '- "anthracnose": dark sunken circular spots or rot lesions on chilli fruit.',
    '- "borer": round holes in chilli fruit or caterpillar/worm damage on pods.',
    '- "healthy": chilli plant/leaves/fruit appear healthy with no clear pest or disease signs.',
    '- "unknown": unclear image, blurry, or symptoms that do not clearly match the 5 conditions above.',
    'If the image is clearly not a plant or clearly a non-chilli crop (like tomato, paddy, cotton), set isChilli to false and entryId to "unknown".',
    'Never invent pesticide chemical names or dosages.',
    `Write visualObservations in ${targetLangName} in 1-2 short, simple sentences a farmer can immediately understand.`,
  ].join('\n');

  try {
    const response = await ai.models.generateContent({
      model: VISION_MODEL,
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: checked.mimeType,
              data: checked.imageBase64,
            },
          },
          {
            text: `Examine this photo of a crop plant and return the JSON classification. Write visualObservations in ${targetLangName}.`,
          },
        ],
      },
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: PLANT_RESPONSE_SCHEMA,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
    });

    const rawText = (response.text || '').trim();
    if (!rawText) {
      res.status(502).json({ error: 'No analysis was returned for this photo. Please try again.' });
      return;
    }

    let parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      res.status(502).json({ error: 'Could not read plant analysis output. Please try again.' });
      return;
    }

    const analysis = normalizePlantAnalysis(parsed, KB);
    res.setHeader('Cache-Control', 'no-store');
    res.json(analysis);
  } catch (err) {
    const status = Number(err?.status) || 502;
    console.error('Plant analysis error:', err?.message || err);
    if (status === 429) {
      res.status(429).json({
        error: 'Analysis service is busy right now. Please wait a moment and try again.',
      });
      return;
    }
    res.status(status >= 400 && status < 600 ? status : 502).json({
      error: 'Could not analyze the plant photo right now. Please try again.',
    });
  }
});

async function synthesizeWithGemini(ai, { text, lang, gender, slow }) {
  const voiceName = resolveGeminiVoiceName(gender, lang);
  const baseStyle = TTS_STYLES[lang]?.[gender] || TTS_STYLES.en[gender];
  const style = slow
    ? `${baseStyle} Speak noticeably slower and extra clearly, pausing gently after each sentence.`
    : baseStyle;

  const response = await ai.models.generateContent({
    model: TTS_MODEL,
    contents: [
      {
        role: 'user',
        parts: [
          {
            text,
            speechMetadata: { style },
          },
        ],
      },
    ],
    config: {
      responseModalities: ['AUDIO'],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName },
        },
      },
    },
  });

  const base64Audio =
    response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
  if (!base64Audio) {
    throw new Error('Gemini TTS returned empty audio');
  }

  return {
    audio: Buffer.from(base64Audio, 'base64'),
    contentType: 'audio/wav',
    engine: 'gemini-tts',
    voiceName,
  };
}

async function synthesizeWithNeural({ text, lang, gender, slow }) {
  const voiceName = resolveNeuralVoiceName(gender, lang);
  const tts = new MsEdgeTTS();
  try {
    await tts.setMetadata(voiceName, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    const rate = slow ? '-22%' : '-6%';
    const { audioStream } = tts.toStream(text, { rate });
    const chunks = [];
    for await (const chunk of audioStream) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    const audio = Buffer.concat(chunks);
    if (!audio.length) {
      throw new Error('Neural TTS returned empty audio');
    }
    return {
      audio,
      contentType: 'audio/mpeg',
      engine: 'neural-tts',
      voiceName,
    };
  } finally {
    try {
      tts.close();
    } catch {
      // Ignore close errors
    }
  }
}

function sendTtsResult(res, result) {
  res.setHeader('Content-Type', result.contentType);
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.setHeader('X-TTS-Engine', result.engine);
  res.setHeader('X-Voice-Name', result.voiceName);
  res.send(result.audio);
}

app.post('/api/tts', async (req, res) => {
  const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
  if (!text) {
    res.status(400).json({ error: 'Missing text to speak.' });
    return;
  }
  if (text.length > 650) {
    res.status(400).json({ error: 'Text exceeds maximum speech length.' });
    return;
  }

  const lang = ALLOWED_LANGS.has(req.body?.lang) ? req.body.lang : 'te';
  const gender = normalizeVoiceGender(req.body?.gender);
  const slow = Boolean(req.body?.slow);

  const cacheKey = `${lang}|${gender}|${slow ? '1' : '0'}|${text}`;
  if (TTS_CACHE.has(cacheKey)) {
    const cached = TTS_CACHE.get(cacheKey);
    TTS_CACHE.delete(cacheKey);
    TTS_CACHE.set(cacheKey, cached);
    sendTtsResult(res, cached);
    return;
  }

  const ai = getAiClient();
  if (ai) {
    try {
      const result = await synthesizeWithGemini(ai, { text, lang, gender, slow });
      cachePut(cacheKey, result);
      sendTtsResult(res, result);
      return;
    } catch (err) {
      console.warn('Gemini TTS failed, falling back to neural human voice:', err?.message || err);
    }
  }

  try {
    const result = await synthesizeWithNeural({ text, lang, gender, slow });
    cachePut(cacheKey, result);
    sendTtsResult(res, result);
  } catch (err) {
    console.error('Neural TTS synthesis error:', err?.message || err);
    res.status(502).json({ error: 'Speech synthesis failed.' });
  }
});

app.get('/favicon.ico', (_req, res) => {
  res.status(204).end();
});

app.listen(port, '0.0.0.0', () => {
  console.log(`Krishi Voice listening on http://0.0.0.0:${port}`);
});
