import test from 'node:test';
import assert from 'node:assert/strict';
import {
  VOICE_GENDER_KEY,
  getFallbackPitch,
  getVoiceIntroSentence,
  normalizeVoiceGender,
  readVoiceGender,
  resolveGeminiVoiceName,
  resolveNeuralVoiceName,
  selectBrowserVoice,
  writeVoiceGender,
} from '../src/voice.mjs';

function createMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
  };
}

test('defaults voice gender to female and maps Gemini & Neural human voices accurately', () => {
  const storage = createMemoryStorage();
  assert.equal(readVoiceGender(storage), 'female');
  assert.equal(normalizeVoiceGender('invalid'), 'female');
  assert.equal(resolveGeminiVoiceName('female', 'te'), 'Kore');
  assert.equal(resolveGeminiVoiceName('male', 'te'), 'Charon');
  assert.equal(resolveGeminiVoiceName('female', 'en'), 'Zephyr');
  assert.equal(resolveGeminiVoiceName('male', 'en'), 'Fenrir');
  assert.equal(resolveNeuralVoiceName('female', 'te'), 'te-IN-ShrutiNeural');
  assert.equal(resolveNeuralVoiceName('male', 'te'), 'te-IN-MohanNeural');
  assert.equal(resolveNeuralVoiceName('female', 'hi'), 'hi-IN-SwaraNeural');
  assert.equal(resolveNeuralVoiceName('male', 'hi'), 'hi-IN-MadhurNeural');
  assert.equal(resolveNeuralVoiceName('female', 'en'), 'en-IN-NeerjaNeural');
  assert.equal(resolveNeuralVoiceName('male', 'en'), 'en-IN-PrabhatNeural');
  assert.ok(getFallbackPitch('female') > getFallbackPitch('male'));
});

test('persists voice gender toggle in storage', () => {
  const storage = createMemoryStorage();
  assert.equal(writeVoiceGender(storage, 'male'), 'male');
  assert.equal(storage.getItem(VOICE_GENDER_KEY), 'male');
  assert.equal(readVoiceGender(storage), 'male');

  assert.equal(writeVoiceGender(storage, 'female'), 'female');
  assert.equal(readVoiceGender(storage), 'female');
});

test('selectBrowserVoice picks gender-matched voice for language', () => {
  const voices = [
    { name: 'Microsoft Shruti Online (Natural) - Telugu', lang: 'te-IN' },
    { name: 'Microsoft Mohan Online (Natural) - Telugu', lang: 'te-IN' },
    { name: 'Google US English Female', lang: 'en-US' },
    { name: 'Google UK English Male', lang: 'en-GB' },
  ];
  assert.equal(selectBrowserVoice(voices, 'te-IN', 'female')?.name, voices[0].name);
  assert.equal(selectBrowserVoice(voices, 'te-IN', 'male')?.name, voices[1].name);
  assert.equal(selectBrowserVoice(voices, 'en-IN', 'male')?.name, voices[3].name);
  assert.equal(selectBrowserVoice(voices, 'hi-IN', 'female'), null);
});

test('returns distinct localized intro sentences for female and male voices', () => {
  for (const lang of ['en', 'te', 'hi']) {
    const f = getVoiceIntroSentence(lang, 'female');
    const m = getVoiceIntroSentence(lang, 'male');
    assert.ok(f.length > 15);
    assert.ok(m.length > 15);
    assert.notEqual(f, m);
  }
  assert.equal(
    getVoiceIntroSentence('unknown', 'invalid'),
    getVoiceIntroSentence('en', 'female')
  );
});
