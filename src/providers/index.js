// Provider registry. Adding a provider = implementing the interface in
// docs/providers.md and registering it here. Core UI never talks to a
// specific service directly.

import { youtubeMusicProvider } from './youtube-music.js';
import { itunesProvider } from './itunes.js';

// Primary first: full songs (YouTube Music) before previews (iTunes).
export const providers = [youtubeMusicProvider, itunesProvider];

export function getProvider(id) {
  return providers.find((p) => p.id === id) ?? null;
}

const norm = (s) => String(s ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/**
 * Merge provider results sanely: full songs first, then previews; drop a
 * preview when the same title+artist exists as a full track.
 * Pure + exported for tests.
 */
export function mergeTracks(tracks) {
  const rank = (t) => (t.isPreview ? 1 : 0);
  const fullKeys = new Set(
    tracks.filter((t) => !t.isPreview).map((t) => `${norm(t.title)}|${norm(t.artist)}`),
  );
  const seen = new Set();
  return tracks
    .filter((t) => {
      if (seen.has(t.id)) return false;
      seen.add(t.id);
      if (t.isPreview && fullKeys.has(`${norm(t.title)}|${norm(t.artist)}`)) return false;
      return true;
    })
    .sort((a, b) => rank(a) - rank(b));
}

/** Search every provider; one failing provider never sinks the others. */
export async function searchAll(query, { signal, _providers = providers } = {}) {
  const settled = await Promise.allSettled(
    _providers.map((p) => p.search(query, { signal })),
  );
  const tracks = [];
  const errors = [];
  settled.forEach((result, i) => {
    if (result.status === 'fulfilled') tracks.push(...result.value);
    else if (result.reason?.name !== 'AbortError') {
      errors.push({ provider: _providers[i].id, message: String(result.reason?.message ?? result.reason) });
    }
  });
  return { tracks: mergeTracks(tracks), errors };
}
