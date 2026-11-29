export const HISTORY_PREF_KEY = 'krishi-history-enabled';
export const HISTORY_DATA_KEY = 'krishi-conversation-history';
export const HISTORY_MAX = 100;

export function getHistoryStatusLabel(enabled) {
  return enabled ? 'History is ON' : 'History is OFF';
}

export function readHistoryEnabled(storage) {
  try {
    const raw = storage?.getItem(HISTORY_PREF_KEY);
    if (raw === 'false' || raw === '0') return false;
    return true;
  } catch {
    return true;
  }
}

export function writeHistoryEnabled(storage, enabled) {
  const next = Boolean(enabled);
  try {
    storage?.setItem(HISTORY_PREF_KEY, next ? 'true' : 'false');
  } catch {
    // Ignore storage quota / private mode failures
  }
  return next;
}

export function readConversationHistory(storage) {
  try {
    const raw = storage?.getItem(HISTORY_DATA_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item) =>
        item &&
        typeof item.c === 'string' &&
        typeof item.t === 'string' &&
        item.t.length > 0
    );
  } catch {
    return [];
  }
}

export function appendConversationMessage(storage, message, enabled = readHistoryEnabled(storage)) {
  if (!enabled) return readConversationHistory(storage);
  if (!message || typeof message.c !== 'string' || typeof message.t !== 'string' || !message.t) {
    return readConversationHistory(storage);
  }
  const current = readConversationHistory(storage);
  current.push({ c: message.c, t: message.t });
  const trimmed = current.slice(-HISTORY_MAX);
  try {
    storage?.setItem(HISTORY_DATA_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage failures
  }
  return trimmed;
}

export function clearConversationHistory(storage) {
  try {
    storage?.removeItem(HISTORY_DATA_KEY);
  } catch {
    // Ignore storage failures
  }
}
