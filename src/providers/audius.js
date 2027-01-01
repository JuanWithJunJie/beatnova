// Audius: full songs from independent artists, through its free public API.
// It allows playback from any app and sends CORS headers, so it works in
// the plain web build too, where YouTube Music cannot.

const API = 'https://api.audius.co/v1';
const APP = 'music-player';
export const AUDIUS_GENRES = Object.freeze({
  pop: 'Pop', hiphop: 'Hip-Hop/Rap', rnb: 'R&B/Soul', electronic: 'Electronic', dance: 'House', rock: 'Rock',
  alternative: 'Alternative', latin: 'Latin', country: 'Country', jazz: 'Jazz', classical: 'Classical', soundtrack: 'Soundtrack', chill: 'Lo-Fi',
});
const image = (set) => set?.['480x480'] ?? set?.['1000x1000'] ?? set?.['150x150'] ?? null;
export const isAudius = (id) => String(id ?? '').startsWith('audius:');
const raw = (id) => encodeURIComponent(String(id).replace(/^audius:/, ''));

/** One API track as an app track, or null when it cannot be played. Pure. */
export function parseAudiusTrack(t) {
  if (!t?.id || t.is_delete || t.is_streamable === false || t.access?.stream === false || !(t.duration > 0)) return null;
  return {
    id: `audius:${t.id}`, provider: 'audius', title: String(t.title ?? 'Unknown title').trim(), artist: String(t.user?.name ?? 'Unknown artist').trim(),
    artistId: t.user?.id ? `audius:${t.user.id}` : null, album: '', albumId: null, artwork: image(t.artwork),
    durationMs: Math.round(t.duration * 1000), streamUrl: null, isPreview: false, genre: t.genre || undefined,
    sourceUrl: t.permalink ? `https://audius.co${t.permalink}` : null, plays: t.play_count ?? 0,
  };
}
const parseUser = (u) => ({ id: `audius:${u.id}`, name: u.name, artwork: image(u.profile_picture), subscribers: `${Number(u.follower_count ?? 0).toLocaleString('en')} followers` });
const parseAlbum = (p) => ({ id: `audius:${p.id}`, name: p.playlist_name, title: p.playlist_name, artist: p.user?.name ?? '', artwork: image(p.artwork), year: String(p.release_date ?? p.created_at ?? '').slice(0, 4) || null });

/** Audius sorts loosely: matching words first, then plays. Pure. */
export function rankByQuery(query, tracks) {
  const words = String(query).toLowerCase().split(/\s+/).filter(Boolean);
  const score = (t) => {
    const text = `${t.title} ${t.artist}`.toLowerCase();
    return words.filter((w) => text.includes(w)).length / (words.length || 1) * 10 + Math.log10((t.plays ?? 0) + 1) - (t.durationMs > 900000 ? 3 : 0);
  };
  return [...tracks].sort((a, b) => score(b) - score(a));
}

export function createAudius({ fetchImpl = (...a) => globalThis.fetch(...a) } = {}) {
  const get = async (path, params = {}) => {
    const res = await fetchImpl(`${API}${path}?${new URLSearchParams({ ...params, app_name: APP })}`, { signal: AbortSignal.timeout(12000) });
    if (!res.ok) throw new Error('Audius is not answering right now. Try again.');
    return (await res.json()).data ?? [];
  };
  const tracks = (list) => list.map(parseAudiusTrack).filter(Boolean);
  const api = {
    id: 'audius', name: 'Audius', description: 'Full songs from independent artists.', isPreviewProvider: false,
    async search(query, { limit = 20 } = {}) { return rankByQuery(query, tracks(await get('/tracks/search', { query, limit: 40 }))).slice(0, limit); },
    async searchGrouped(query) {
      const [songs, users, lists] = await Promise.all([api.search(query), get('/users/search', { query, limit: 8 }).catch(() => []), get('/playlists/search', { query, limit: 20 }).catch(() => [])]);
      return { songs, artists: users.filter((u) => !u.is_deactivated).map(parseUser), albums: lists.filter((p) => p.is_album).map(parseAlbum) };
    },
    async trending({ genre, limit = 50 } = {}) { return tracks(await get('/tracks/trending', { time: 'week', limit, ...(genre ? { genre } : {}) })); },
    async artist(id) {
      const [user, songs, albums] = await Promise.all([get(`/users/${raw(id)}`), get(`/users/${raw(id)}/tracks`, { sort: 'plays', limit: 30 }), get(`/users/${raw(id)}/albums`, { limit: 20 }).catch(() => [])]);
      return { ...parseUser(user), description: user.bio ?? '', topTracks: tracks(songs), albums: albums.map(parseAlbum), singles: [] };
    },
    async album(id) {
      const [found, songs] = await Promise.all([get(`/playlists/${raw(id)}`), get(`/playlists/${raw(id)}/tracks`)]);
      return { ...parseAlbum(Array.isArray(found) ? found[0] : found), tracks: tracks(songs) };
    },
    async getStreamUrl(track) { return `${API}/tracks/${raw(track.id)}/stream?app_name=${APP}`; },
  };
  return api;
}
export const audiusProvider = createAudius();
