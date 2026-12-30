// iTunes provider: search, artist pages, album pages and live charts.
//
// No API key required. Every endpoint used here sends
// `Access-Control-Allow-Origin: *` (verified 2026-12-30), so the browser
// can call it directly, no proxy, on any host.
//
// Honest limit: Apple only exposes 30-second preview streams here, so every
// track from this provider is flagged `isPreview: true`. When a full-song
// provider is available, src/catalog.js looks up the full version on play.

const BASE = 'https://itunes.apple.com';
const ARTIST_PREFIX = 'itunes-artist:';
const ALBUM_PREFIX = 'itunes-album:';

export const isItunesId = (id) => /^itunes-(artist|album):/.test(String(id ?? ''));
const bareId = (id) => String(id ?? '').replace(/^itunes-(artist|album):/, '');
const bigArt = (url) => (url ? String(url).replace(/\/\d+x\d+(bb)?\.(jpg|png)$/i, '/400x400bb.jpg') : null);
const rows = (json) => (Array.isArray(json?.results) ? json.results : []);
const yearOf = (date) => (/^\d{4}/.exec(String(date ?? '')) ?? [null])[0];

export function parseItunesResults(json) {
  return rows(json)
    .filter((r) => r && r.kind === 'song' && r.previewUrl)
    .map((r) => ({
      id: `itunes:${r.trackId}`,
      provider: 'itunes',
      title: r.trackName ?? 'Unknown title',
      artist: r.artistName ?? 'Unknown artist',
      artistId: r.artistId ? `${ARTIST_PREFIX}${r.artistId}` : null,
      album: r.collectionName ?? '',
      albumId: r.collectionId ? `${ALBUM_PREFIX}${r.collectionId}` : null,
      artwork: bigArt(r.artworkUrl100),
      durationMs: typeof r.trackTimeMillis === 'number' ? r.trackTimeMillis : null,
      streamUrl: r.previewUrl,
      isPreview: true,
      previewSeconds: 30,
      genre: r.primaryGenreName ?? '',
      sourceUrl: r.trackViewUrl ?? null,
    }));
}

export function parseItunesAlbums(json) {
  return rows(json)
    .filter((r) => r?.wrapperType === 'collection' && r.collectionId)
    .map((r) => ({
      id: `${ALBUM_PREFIX}${r.collectionId}`,
      name: r.collectionName ?? 'Unknown album',
      artist: r.artistName ?? '',
      artwork: bigArt(r.artworkUrl100),
      year: yearOf(r.releaseDate),
    }));
}

export function parseItunesArtists(json) {
  return rows(json)
    .filter((r) => r?.wrapperType === 'artist' && r.artistId)
    .map((r) => ({
      id: `${ARTIST_PREFIX}${r.artistId}`,
      name: r.artistName ?? 'Unknown artist',
      artwork: null,
      subscribers: null,
    }));
}

// The charts feed is Apple's RSS-as-JSON: every value sits in `.label`
// and a one-song feed has a bare object instead of an array.
export function parseItunesChart(json) {
  const entry = json?.feed?.entry;
  const entries = Array.isArray(entry) ? entry : entry ? [entry] : [];
  return entries.map((e) => {
    const links = Array.isArray(e.link) ? e.link : [e.link];
    const preview = links.find((l) => l?.attributes?.rel === 'enclosure')?.attributes?.href;
    const trackId = e.id?.attributes?.['im:id'];
    if (!preview || !trackId) return null;
    const artistId = /\/artist\/[^/]+\/(\d+)/.exec(e['im:artist']?.attributes?.href ?? '')?.[1];
    const albumId = /\/album\/[^/]+\/(\d+)/.exec(e['im:collection']?.link?.attributes?.href ?? '')?.[1];
    const images = Array.isArray(e['im:image']) ? e['im:image'] : [];
    return {
      id: `itunes:${trackId}`,
      provider: 'itunes',
      title: e['im:name']?.label ?? 'Unknown title',
      artist: e['im:artist']?.label ?? 'Unknown artist',
      artistId: artistId ? `${ARTIST_PREFIX}${artistId}` : null,
      album: e['im:collection']?.['im:name']?.label ?? '',
      albumId: albumId ? `${ALBUM_PREFIX}${albumId}` : null,
      artwork: bigArt(images.at(-1)?.label),
      durationMs: null,
      streamUrl: preview,
      isPreview: true,
      previewSeconds: 30,
      genre: e.category?.attributes?.label ?? '',
      sourceUrl: links[0]?.attributes?.href ?? null,
    };
  }).filter(Boolean);
}

async function getJson(path, params, signal) {
  const query = params ? `?${new URLSearchParams(params)}` : '';
  const res = await fetch(`${BASE}${path}${query}`, { signal });
  if (!res.ok) throw new Error(`iTunes request failed (${res.status})`);
  return res.json();
}

export const itunesProvider = {
  id: 'itunes',
  name: 'iTunes Previews',
  description: 'Search the iTunes catalog. Plays official 30-second previews.',
  isPreviewProvider: true,

  async search(query, { limit = 30, signal } = {}) {
    return parseItunesResults(await getJson('/search', {
      term: query, media: 'music', entity: 'song', limit: String(limit),
    }, signal));
  },

  async homeSection(seed, { limit = 18, signal } = {}) {
    return this.search(seed, { limit, signal });
  },

  async searchGrouped(query, { limit = 12, signal } = {}) {
    const find = (entity) => getJson('/search', { term: query, media: 'music', entity, limit: String(limit) }, signal);
    const [artists, albums] = await Promise.all([find('musicArtist'), find('album')]);
    return { artists: parseItunesArtists(artists), albums: parseItunesAlbums(albums), songs: [] };
  },

  async getArtistPage(artistId) {
    const id = bareId(artistId);
    const [songs, collections] = await Promise.all([
      getJson('/lookup', { id, entity: 'song', limit: '20' }),
      getJson('/lookup', { id, entity: 'album', limit: '60' }),
    ]);
    const artist = rows(songs).find((r) => r.wrapperType === 'artist')
      ?? rows(collections).find((r) => r.wrapperType === 'artist');
    if (!artist) throw new Error('This artist is not in the catalog.');
    const topTracks = parseItunesResults(songs);
    const all = parseItunesAlbums(collections).sort((a, b) => Number(b.year) - Number(a.year));
    const isSingle = (a) => / - (Single|EP)$/i.test(a.name);
    return {
      id: `${ARTIST_PREFIX}${id}`,
      name: artist.artistName,
      description: artist.primaryGenreName ?? '',
      artwork: topTracks[0]?.artwork ?? all[0]?.artwork ?? null,
      subscribers: null,
      topTracks,
      albums: all.filter((a) => !isSingle(a)),
      singles: all.filter(isSingle),
    };
  },

  async getAlbumPage(albumId) {
    const json = await getJson('/lookup', { id: bareId(albumId), entity: 'song' });
    const [album] = parseItunesAlbums(json);
    if (!album) throw new Error('This album is not in the catalog.');
    return { ...album, title: album.name, tracks: parseItunesResults(json) };
  },

  /** Live top songs for a store country, optionally for one genre. */
  async getChart({ country = 'us', genre = null, limit = 50, signal } = {}) {
    const path = `/${country}/rss/topsongs/limit=${limit}${genre ? `/genre=${genre}` : ''}/json`;
    return parseItunesChart(await getJson(path, null, signal));
  },

  async getStreamUrl(track) {
    return track.streamUrl;
  },
};
