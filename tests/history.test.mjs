import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HISTORY_DATA_KEY,
  HISTORY_MAX,
  HISTORY_PREF_KEY,
  appendConversationMessage,
  clearConversationHistory,
  getHistoryStatusLabel,
  readConversationHistory,
  readHistoryEnabled,
  writeHistoryEnabled,
} from '../src/history.mjs';

function createMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
    removeItem(key) {
      map.delete(key);
    },
  };
}

test('defaults to history ON and returns exact status labels', () => {
  const storage = createMemoryStorage();
  assert.equal(readHistoryEnabled(storage), true);
  assert.equal(getHistoryStatusLabel(true), 'History is ON');
  assert.equal(getHistoryStatusLabel(false), 'History is OFF');
});

test('persists toggle ON/OFF preference in storage', () => {
  const storage = createMemoryStorage();
  assert.equal(writeHistoryEnabled(storage, false), false);
  assert.equal(storage.getItem(HISTORY_PREF_KEY), 'false');
  assert.equal(readHistoryEnabled(storage), false);

  assert.equal(writeHistoryEnabled(storage, true), true);
  assert.equal(storage.getItem(HISTORY_PREF_KEY), 'true');
  assert.equal(readHistoryEnabled(storage), true);
});

test('saves conversation messages only when history is enabled', () => {
  const storage = createMemoryStorage();

  appendConversationMessage(storage, { c: 'you', t: 'leaves curling upward' }, true);
  appendConversationMessage(storage, { c: 'app', t: 'This looks like thrips.' }, true);
  assert.equal(readConversationHistory(storage).length, 2);

  writeHistoryEnabled(storage, false);
  appendConversationMessage(storage, { c: 'you', t: 'holes in fruit' }, false);

  const saved = readConversationHistory(storage);
  assert.equal(saved.length, 2);
  assert.deepEqual(
    saved.map((m) => m.t),
    ['leaves curling upward', 'This looks like thrips.']
  );
});

test('caps stored conversation history to HISTORY_MAX entries', () => {
  const storage = createMemoryStorage();
  for (let i = 0; i < HISTORY_MAX + 15; i++) {
    appendConversationMessage(storage, { c: 'you', t: `msg-${i}` }, true);
  }
  const saved = readConversationHistory(storage);
  assert.equal(saved.length, HISTORY_MAX);
  assert.equal(saved[0].t, 'msg-15');
  assert.equal(saved[saved.length - 1].t, `msg-${HISTORY_MAX + 14}`);
});

test('clears stored history and tolerates malformed JSON', () => {
  const storage = createMemoryStorage({ [HISTORY_DATA_KEY]: '{not-json' });
  assert.deepEqual(readConversationHistory(storage), []);

  appendConversationMessage(storage, { c: 'you', t: 'spots on fruit' }, true);
  assert.equal(readConversationHistory(storage).length, 1);

  clearConversationHistory(storage);
  assert.deepEqual(readConversationHistory(storage), []);
});
