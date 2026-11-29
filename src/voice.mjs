export const VOICE_GENDER_KEY = 'krishi-voice-gender';

const FEMALE_HINTS = [
  'female',
  'woman',
  'shruti',
  'swara',
  'neerja',
  'kalpana',
  'heera',
  'lekha',
  'samantha',
  'veena',
  'kore',
  'zephyr',
  'chitra',
  'priya',
  'ananya',
];

const MALE_HINTS = [
  'male',
  'man',
  'mohan',
  'madhur',
  'prabhat',
  'hemant',
  'ravi',
  'rishi',
  'charon',
  'fenrir',
  'puck',
  'arjun',
  'raj',
  'david',
  'daniel',
];

export function normalizeVoiceGender(value) {
  return value === 'male' ? 'male' : 'female';
}

export function readVoiceGender(storage) {
  try {
    return normalizeVoiceGender(storage?.getItem(VOICE_GENDER_KEY));
  } catch {
    return 'female';
  }
}

export function writeVoiceGender(storage, gender) {
  const next = normalizeVoiceGender(gender);
  try {
    storage?.setItem(VOICE_GENDER_KEY, next);
  } catch {
    // Ignore storage errors
  }
  return next;
}

export const NEURAL_VOICES = {
  te: { female: 'te-IN-ShrutiNeural', male: 'te-IN-MohanNeural' },
  hi: { female: 'hi-IN-SwaraNeural', male: 'hi-IN-MadhurNeural' },
  en: { female: 'en-IN-NeerjaNeural', male: 'en-IN-PrabhatNeural' },
};

export const GEMINI_VOICES = {
  te: { female: 'Kore', male: 'Charon' },
  hi: { female: 'Kore', male: 'Charon' },
  en: { female: 'Zephyr', male: 'Fenrir' },
};

export function resolveGeminiVoiceName(gender, lang = 'te') {
  const g = normalizeVoiceGender(gender);
  const bucket = GEMINI_VOICES[lang] || GEMINI_VOICES.te;
  return bucket[g];
}

export function resolveNeuralVoiceName(gender, lang = 'te') {
  const g = normalizeVoiceGender(gender);
  const bucket = NEURAL_VOICES[lang] || NEURAL_VOICES.te;
  return bucket[g];
}

export function getFallbackPitch(gender) {
  return normalizeVoiceGender(gender) === 'male' ? 0.9 : 1.04;
}

const VOICE_INTROS = {
  en: {
    female: 'Hello, I am your female Krishi Voice advisor, ready to help with your chilli crop.',
    male: 'Hello, I am your male Krishi Voice advisor, ready to help with your chilli crop.',
  },
  te: {
    female: 'నమస్కారం, నేను మీ కృషి వాయిస్ మహిళా సలహాదారుని, మీ మిరప పంటకు సహాయం చేయడానికి సిద్ధంగా ఉన్నాను.',
    male: 'నమస్కారం, నేను మీ కృషి వాయిస్ పురుష సలహాదారుని, మీ మిరప పంటకు సహాయం చేయడానికి సిద్ధంగా ఉన్నాను.',
  },
  hi: {
    female: 'नमस्ते, मैं आपकी कृषि वॉइस महिला सलाहकार हूँ और आपकी मिर्च की फसल में मदद के लिए तैयार हूँ।',
    male: 'नमस्ते, मैं आपका कृषि वॉइस पुरुष सलाहकार हूँ और आपकी मिर्च की फसल में मदद के लिए तैयार हूँ।',
  },
};

export function getVoiceIntroSentence(lang, gender) {
  const g = normalizeVoiceGender(gender);
  const bucket = VOICE_INTROS[lang] || VOICE_INTROS.en;
  return bucket[g];
}

export function selectBrowserVoice(voices, bcp, gender) {
  if (!Array.isArray(voices) || !voices.length) return null;
  const prefix = String(bcp || 'en-IN')
    .toLowerCase()
    .replace('_', '-')
    .split('-')[0];
  const matching = voices.filter(
    (v) =>
      String(v?.lang || '')
        .toLowerCase()
        .replace('_', '-')
        .split('-')[0] === prefix
  );
  if (!matching.length) return null;

  const target = normalizeVoiceGender(gender);
  const hints = target === 'male' ? MALE_HINTS : FEMALE_HINTS;
  const oppositeHints = target === 'male' ? FEMALE_HINTS : MALE_HINTS;

  const preferred = matching.find((v) => {
    const name = String(v?.name || '').toLowerCase();
    return (
      hints.some((h) => name.includes(h)) &&
      !oppositeHints.some((h) => name.includes(h))
    );
  });
  if (preferred) return preferred;

  if (matching.length > 1) {
    return target === 'male' ? matching[1] : matching[0];
  }
  return matching[0];
}
