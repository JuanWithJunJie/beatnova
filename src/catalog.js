// Catalog: one place the UI asks for music, whichever provider answers.
//
// Full songs come from YouTube Music where it can run (desktop + dev).
// Charts, genre shelves and the deployed web build use iTunes, whose
// tracks are 30-second previews. findFull() bridges the two: pressing
// play on a chart entry looks up the full recording first.

import { youtubeMusicProvider, isYtmEnabled } from './providers/youtube-music.js';
import { itunesProvider, isItunesId } from './providers/itunes.js';
import { getProvider, searchAll } from './providers/index.js';

const chart = (id, title, color, genre, country = 'us') => ({ id, title, color, genre, country });
const mix = (id, title, color, artists) => ({ id, title, color, artists });

// Genres: home shelves and the Explore tiles. `genre` is an Apple chart
// genre id; `artists` builds a mix where Apple has no useful chart.
export const GENRES = Object.freeze([
  mix('moroccan', 'Moroccan', '#c1272d', ['Saad Lamjarred', 'ElGrande Toto', 'Dystinct', 'Manal', 'Hatim Ammor', 'Inkonnu']),
  mix('rai', 'Raï', '#0f7b6c', ['Khaled', 'Cheb Mami', 'Soolking', 'Cheb Bilal', 'Faudel', 'Cheb Hasni']),
  mix('arabic', 'Arabic', '#b4540a', ['Amr Diab', 'Nancy Ajram', 'Elissa', 'Sherine', 'Cairokee', 'Wegz']),
  chart('pop', 'Pop', '#d6246e', 14),
  chart('hiphop', 'Hip-hop', '#a83f12', 18),
  chart('frenchrap', 'French rap', '#2446b8', 18, 'fr'),
  mix('afrobeats', 'Afrobeats', '#1c7c3c', ['Burna Boy', 'Wizkid', 'Rema', 'Tems', 'Ayra Starr', 'Asake']),
  chart('rnb', 'R&B and soul', '#7a2a86', 15),
  mix('chill', 'Chill', '#2f6f8f', ['Nujabes', 'Kupla', 'idealism', 'jinsang', 'Tomppabeats', 'potsu']),
  chart('electronic', 'Electronic', '#0a6f9e', 7),
  chart('dance', 'Dance', '#b01c8b', 17),
  chart('rock', 'Rock', '#8a1f1f', 21),
  chart('alternative', 'Alternative', '#54603a', 20),
  chart('latin', 'Latin', '#c23b0e', 12),
  chart('country', 'Country', '#8b5a1e', 6),
  chart('jazz', 'Jazz', '#3a4a8c', 11),
  chart('classical', 'Classical', '#5e5470', 5),
  chart('soundtrack', 'Soundtracks', '#3d6b5c', 16),
]);
export const DEFAULT_SHELVES = Object.freeze(['moroccan', 'pop', 'hiphop', 'chill', 'afrobeats']);
export const getGenre = (id) => GENRES.find((g) => g.id === id) ?? null;

export const COUNTRIES = Object.freeze({
  us: 'United States', gb: 'United Kingdom', fr: 'France', es: 'Spain', de: 'Germany', it: 'Italy',
  nl: 'Netherlands', be: 'Belgium', ca: 'Canada', br: 'Brazil', mx: 'Mexico', eg: 'Egypt',
  sa: 'Saudi Arabia', ae: 'United Arab Emirates', tr: 'Türkiye', jp: 'Japan', au: 'Australia',
});

/** Take one from each list in turn, so a mix is not six songs per artist. */
export function interleave(lists) {
  const out = [];
  const seen = new Set();
  const longest = Math.max(0, ...lists.map((l) => l.length));
  for (let i = 0; i < longest; i += 1) {
    for (const list of lists) {
      const track = list[i];
      if (track && !seen.has(track.id)) { seen.add(track.id); out.push(track); }
    }
  }
  return out;
}

const words = (s) => String(s ?? '')
  .toLowerCase()
  .normalize('NFD').replace(/\p{M}/gu, '')
  .replace(/[’'`]/g, '')
  .replace(/[^\p{L}\p{N}]+/gu, ' ')
  .trim();
const baseTitle = (s) => words(String(s ?? '')
  .replace(/[([](feat|ft|with|from)\b[^)\]]*[)\]]/gi, '')
  .replace(/\s(feat|ft)\.?\s.*$/i, ''));
// "A x B" is a collaboration, but "X Ambassadors" is a name.
const mainArtist = (s) => words(String(s ?? '').split(/,|&|\bfeat\b|\bft\b|\sx\s/i)[0]) || words(s);

/** Pick the candidate that is the same song by the same artist, or null. */
export function matchFull(track, candidates) {
  const title = baseTitle(track.title);
  const artist = mainArtist(track.artist);
  if (!title || !artist) return null;
  return (candidates ?? []).find((c) => {
    if (c.isPreview || baseTitle(c.title) !== title) return false;
    const other = words(c.artist);
    return other.includes(artist) || artist.includes(mainArtist(c.artist));
  }) ?? null;
}

const LOOKUP_LIMIT_MS = 8000;
const REST_MS = 2 * 60 * 1000;

export function createCatalog({ ytm = youtubeMusicProvider, itunes = itunesProvider, enabled = isYtmEnabled, now = Date.now, limitMs = LOOKUP_LIMIT_MS } = {}) {
  const fullMatches = new Map();
  const fullAvailable = () => enabled() && ytm.availability().available;

  // YouTube Music sometimes blocks a connection for a while. After one
  // failure, leave it alone for two minutes: previews start at once instead
  // of after a timeout, and Beatnova does not add to the traffic.
  let restUntil = 0;
  const reachable = () => fullAvailable() && now() >= restUntil;
  const askYtm = async (request) => {
    let timer;
    const limit = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('YouTube Music is not answering right now.')), limitMs);
    });
    try {
      return await Promise.race([request(), limit]);
    } catch (err) {
      restUntil = now() + REST_MS;
      throw err;
    } finally {
      clearTimeout(timer);
    }
  };

  const api = {
    fullAvailable,
    ytmStatus: () => ytm.availability(),

    /** Songs only: full versions when there are any, else previews. */
    async songs(query, { limit = 20 } = {}) {
      if (reachable()) {
        const tracks = await askYtm(() => ytm.search(query, { limit })).catch(() => []);
        if (tracks.length) return tracks;
      }
      return itunes.search(query, { limit });
    },

    async search(query, { signal } = {}) {
      const grouped = async () => {
        if (reachable()) {
          const found = await askYtm(() => ytm.searchGrouped(query)).catch(() => null);
          if (found && (found.artists.length || found.albums.length || found.songs.length)) return found;
        }
        return itunes.searchGrouped(query, { signal }).catch(() => ({ artists: [], albums: [], songs: [] }));
      };
      const sources = reachable() ? undefined : [itunes];
      const [{ tracks, errors }, groups] = await Promise.all([searchAll(query, { signal, _providers: sources }), grouped()]);
      const full = tracks.filter((t) => !t.isPreview);
      const songs = groups.songs.length ? groups.songs : full.length ? full : tracks;
      if (!songs.length && !groups.artists.length && !groups.albums.length && errors.length) {
        throw new Error('Search did not get an answer. Check your connection and try again.');
      }
      return { songs, artists: groups.artists, albums: groups.albums };
    },

    async genre(id, { limit = 30 } = {}) {
      const genre = getGenre(id);
      if (!genre) throw new Error('That genre does not exist.');
      if (!genre.artists) return itunes.getChart({ genre: genre.genre, country: genre.country, limit });
      const names = reachable() ? genre.artists : genre.artists.slice(0, 4);
      const lists = await Promise.all(names.map((name) => api.songs(name, { limit: 6 }).catch(() => [])));
      const tracks = interleave(lists).slice(0, limit);
      if (!tracks.length) throw new Error('Could not load this mix. Check your connection and try again.');
      return tracks;
    },

    chart: (country) => itunes.getChart({ country, limit: 50 }),

    async videos() {
      if (!reachable()) return [];
      return askYtm(() => ytm.getTrending()).catch(() => []);
    },

    artist: (id) => (isItunesId(id) ? itunes : ytm).getArtistPage(id),
    album: (id) => (isItunesId(id) ? itunes : ytm).getAlbumPage(id),

    /** The full recording for a preview track, or null. */
    async findFull(track) {
      if (track.full) return track.full;
      if (!track.isPreview || !fullAvailable()) return null;
      if (fullMatches.has(track.id)) return fullMatches.get(track.id);
      if (!reachable()) return null;
      const candidates = await askYtm(() => ytm.search(`${track.title} ${mainArtist(track.artist)}`, { limit: 8 }));
      const match = matchFull(track, candidates);
      fullMatches.set(track.id, match);
      return match;
    },

    async streamUrl(track, options) {
      if (track.full && fullAvailable()) return ytm.getStreamUrl(track.full, options);
      const provider = getProvider(track.provider);
      if (!provider) throw new Error('That song came from a source Beatnova no longer has.');
      return provider.getStreamUrl(track, options);
    },

    /** What to play when the queue runs out: more from the same artist. */
    async similar(track, excludeIds = new Set()) {
      const fresh = (tracks) => tracks.filter((t) => !excludeIds.has(t.id));
      let tracks = [];
      if (track.artistId) tracks = fresh(await api.artist(track.artistId).then((p) => p.topTracks).catch(() => []));
      if (tracks.length < 3) tracks = fresh(await api.songs(mainArtist(track.artist)).catch(() => []));
      if (tracks.length < 3) tracks = fresh(await api.chart('us').catch(() => []));
      return tracks.slice(0, 10);
    },

    async lyricsText(track) {
      const id = track.full?.id ?? (track.provider === 'ytmusic' ? track.id : null);
      return id && fullAvailable() ? ytm.getLyricsText(id).catch(() => null) : null;
    },
  };
  return api;
}
