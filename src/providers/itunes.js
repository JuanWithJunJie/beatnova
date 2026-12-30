// iTunes Search API provider — Beatnova's first streaming provider.
//
// No API key required. The endpoint sends `Access-Control-Allow-Origin: *`
// (verified 2026-12-30), so the browser can call it directly — no proxy.
//
// Honest limit: Apple only exposes 30-second preview streams here, so every
// track from this provider is flagged `isPreview: true` and the UI badges it.
// Full-song providers (YouTube Music, SoundCloud, ...) plug into the same
// interface — see docs/providers.md.

const ENDPOINT = 'https://itunes.apple.com/search';

export function parseItunesResults(json) {
  const results = Array.isArray(json?.results) ? json.results : [];
  return results
    .filter((r) => r && r.kind === 'song' && r.previewUrl)
    .map((r) => ({
      id: `itunes:${r.trackId}`,
      provider: 'itunes',
      title: r.trackName ?? 'Unknown title',
      artist: r.artistName ?? 'Unknown artist',
      album: r.collectionName ?? '',
      artwork: (r.artworkUrl100 ?? '').replace('100x100', '400x400') || null,
      durationMs: typeof r.trackTimeMillis === 'number' ? r.trackTimeMillis : null,
      streamUrl: r.previewUrl,
      isPreview: true,
      previewSeconds: 30,
      genre: r.primaryGenreName ?? '',
      sourceUrl: r.trackViewUrl ?? null,
    }));
}

export const itunesProvider = {
  id: 'itunes',
  name: 'iTunes Previews',
  description: 'Search the iTunes catalog. Plays official 30-second previews.',
  isPreviewProvider: true,

  async search(query, { limit = 30, signal } = {}) {
    const params = new URLSearchParams({
      term: query,
      media: 'music',
      entity: 'song',
      limit: String(limit),
    });
    const res = await fetch(`${ENDPOINT}?${params}`, { signal });
    if (!res.ok) throw new Error(`iTunes search failed (${res.status})`);
    return parseItunesResults(await res.json());
  },

  // Home sections are curated searches — the API has no charts endpoint.
  async homeSection(seed, { limit = 18, signal } = {}) {
    return this.search(seed, { limit, signal });
  },

  async getStreamUrl(track) {
    return track.streamUrl;
  },
};
