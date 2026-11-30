/*
 * Server-side pieces shared by the local Express server (server.js) and the
 * Vercel functions (api/tts.js, api/analyze-plant.js).
 *
 * Nothing here is browser code: the Gemini/Edge TTS keys stay on the server.
 */
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import kbData from '../kb.json' with { type: 'json' };
import {
  ALLOWED_LANGS,
  normalizePlantAnalysis,
  validatePlantImagePayload,
} from './plant-analysis.mjs';
import {
  normalizeVoiceGender,
  resolveGeminiVoiceName,
  resolveNeuralVoiceName,
} from './voice.mjs';

export const KB = kbData;
export { ALLOWED_LANGS, validatePlantImagePayload };

export const VISION_MODEL = 'gemini-4-hydrogen';
export const TTS_MODEL = 'gemini-3.8-flash-lite-tts';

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

let cachedAi = null;

export function getAiClient() {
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

function cachePut(key, value) {
  TTS_CACHE.set(key, value);
  if (TTS_CACHE.size > TTS_CACHE_MAX) {
    const oldest = TTS_CACHE.keys().next().value;
    TTS_CACHE.delete(oldest);
  }
}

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

  const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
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

/**
 * Text -> spoken audio. Gemini TTS first when GEMINI_API_KEY is set, then the
 * Indian neural voices, and the browser's own speechSynthesis as the last
 * resort (the client falls back automatically when this refuses).
 */
export async function synthesizeSpeech({ text, lang, gender, slow }) {
  const language = ALLOWED_LANGS.has(lang) ? lang : 'te';
  const g = normalizeVoiceGender(gender);
  const isSlow = Boolean(slow);
  const cacheKey = `${language}|${g}|${isSlow ? '1' : '0'}|${text}`;

  if (TTS_CACHE.has(cacheKey)) {
    const cached = TTS_CACHE.get(cacheKey);
    TTS_CACHE.delete(cacheKey);
    TTS_CACHE.set(cacheKey, cached);
    return cached;
  }

  const ai = getAiClient();
  if (ai) {
    try {
      const result = await synthesizeWithGemini(ai, { text, lang: language, gender: g, slow: isSlow });
      cachePut(cacheKey, result);
      return result;
    } catch (err) {
      console.warn('Gemini TTS failed, falling back to neural human voice:', err?.message || err);
    }
  }

  const result = await synthesizeWithNeural({ text, lang: language, gender: g, slow: isSlow });
  cachePut(cacheKey, result);
  return result;
}

/**
 * One chilli photo -> one normalized classification bounded by kb.json.
 * Returns { status, body } so both runtimes can send it unchanged.
 */
export async function analyzePlantPhoto({ imageBase64, mimeType, lang }) {
  const ai = getAiClient();
  if (!ai) {
    return {
      status: 503,
      body: {
        error:
          'Plant photo analysis is temporarily unavailable. Please try again shortly or describe symptoms using voice or quick options.',
      },
    };
  }

  const targetLangName = LANG_NAME[lang] || LANG_NAME.en;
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
              mimeType,
              data: imageBase64,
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
      return { status: 502, body: { error: 'No analysis was returned for this photo. Please try again.' } };
    }

    let parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      return { status: 502, body: { error: 'Could not read plant analysis output. Please try again.' } };
    }

    return { status: 200, body: normalizePlantAnalysis(parsed, KB) };
  } catch (err) {
    const status = Number(err?.status) || 502;
    console.error('Plant analysis error:', err?.message || err);
    if (status === 429) {
      return {
        status: 429,
        body: { error: 'Analysis service is busy right now. Please wait a moment and try again.' },
      };
    }
    return {
      status: status >= 400 && status < 600 ? status : 502,
      body: { error: 'Could not analyze the plant photo right now. Please try again.' },
    };
  }
}
