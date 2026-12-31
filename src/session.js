// Where you left off: the queue, the song and the second. Saved per
// profile, apart from the library, because it changes every few seconds.
// Pure/testable; storage is injected.

export const sessionKey = (profileId) => `beatnova.session.${profileId}`;
const MAX_TRACKS = 200;

export function saveSessionState(storage, key, { queue, position = 0, source = null }) {
  try {
    if (!queue.current) { storage.removeItem(key); return true; }
    const list = queue.upcoming();
    const from = Math.max(0, Math.min(queue.index - 20, list.length - MAX_TRACKS)); // keep some history, and what comes next
    storage.setItem(key, JSON.stringify({
      tracks: list.slice(from, from + MAX_TRACKS).map(({ track: { source: _, ...t } }) => t),
      index: queue.index - from, position: Math.max(0, Math.floor(position)), shuffle: queue.shuffle, repeat: queue.repeat, source, at: Date.now(),
    }));
    return true;
  } catch { return false; }
}

export function loadSessionState(storage, key) {
  try {
    const s = JSON.parse(storage.getItem(key) ?? 'null');
    const tracks = (Array.isArray(s?.tracks) ? s.tracks : []).filter((t) => t?.id && t.title);
    if (!tracks.length) return null;
    const index = Number.isInteger(s.index) && tracks[s.index] ? s.index : 0;
    return {
      tracks, index, position: Number.isFinite(s.position) && s.position > 0 ? s.position : 0, shuffle: s.shuffle === true,
      repeat: ['off', 'all', 'one'].includes(s.repeat) ? s.repeat : 'off', source: s.source?.key ? { key: String(s.source.key), label: String(s.source.label ?? '') } : null,
    };
  } catch { return null; }
}
