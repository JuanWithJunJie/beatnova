// Library store: liked songs, playlists, saved albums, followed artists,
// listening history, recent searches and home shelves for ONE profile.
// Persists to a storage adapter (localStorage in the app, in-memory in
// tests). Track objects are stored as plain metadata.

import { NAME } from './brand.js';

export const LIBRARY_KEY = 'loptune.v1';
const MAX_RECENTS = 50;
const MAX_SEARCHES = 8;
const BACKUP_FORMAT = 'loptune-library';
const OLD_BACKUP_FORMAT = 'beatnova-library'; // backups made before the new name

export function memoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    key: (i) => [...map.keys()][i] ?? null,
    get length() { return map.size; },
  };
}

function sanitizeArtist(artist) {
  if (!artist || artist.id === null || artist.id === undefined || artist.id === '') return null;
  return {
    id: artist.id,
    name: String(artist.name ?? '').trim(),
    artwork: artist.artwork ?? null,
    // Keep as supplied: providers may give a number or a display string
    // like "1.2M subscribers"; anything else is unknown.
    subscribers: typeof artist.subscribers === 'number' || typeof artist.subscribers === 'string'
      ? artist.subscribers
      : null,
  };
}

// Cover art for a playlist: the first track artwork available, or null
// when the playlist is empty / no track has artwork. Pure.
export function playlistArtwork(playlist) {
  const tracks = Array.isArray(playlist?.tracks) ? playlist.tracks : [];
  return tracks.find((t) => t?.artwork)?.artwork ?? null;
}

function sanitizeAlbum(album) {
  if (!album?.id) return null;
  return {
    id: album.id,
    name: String(album.name ?? album.title ?? '').trim() || 'Unknown album',
    artist: String(album.artist ?? ''),
    artwork: album.artwork ?? null,
    year: album.year ?? null,
  };
}

// Versions before 0.6 could store local files. Those entries can never
// play again, so they are dropped on load instead of left as dead rows.
function sanitizeTrack(track) {
  if (!track || !track.id || track.provider === 'local') return null;
  const { source, ...rest } = track;
  return { ...rest, streamUrl: track.streamUrl ?? null };
}

export class Store {
  constructor(storage, key = LIBRARY_KEY, { onProblem = null } = {}) {
    this.storage = storage;
    this.key = key;
    this.onProblem = onProblem; // told when the device refuses to save
    this.reset();
    this.volume = 0.8;
    this.load();
  }

  reset() {
    this.liked = new Map(); // id -> track
    this.playlists = []; // {id, name, description, createdAt, tracks: []}
    this.followedArtists = new Map(); // id -> {id, name, artwork, subscribers}
    this.savedAlbums = new Map(); // id -> {id, name, artist, artwork, year}
    this.recents = []; // tracks, newest first
    this.searches = []; // query strings, newest first
    this.shelves = null; // genre ids on Home, null = defaults
  }

  load() {
    let raw = null;
    try {
      raw = this.storage.getItem(this.key);
      if (raw) this.#read(JSON.parse(raw));
    } catch {
      // Corrupt storage should never brick the app, and the next save must
      // not destroy what might still be rescued: keep a copy aside.
      this.reset();
      try { if (raw) this.storage.setItem(`${this.key}.damaged`, raw); } catch { /* no room for the copy */ }
    }
  }

  /** Take over what another tab or window saved. */
  reload() {
    this.reset();
    this.load();
  }

  get isEmpty() {
    return !this.liked.size && !this.playlists.length && !this.savedAlbums.size && !this.followedArtists.size;
  }

  #read(data) {
    const list = (tracks) => (Array.isArray(tracks) ? tracks : []).map(sanitizeTrack).filter(Boolean);
    for (const t of list(data.liked)) this.liked.set(t.id, t);
    // Migrate playlists saved before description/createdAt existed.
    this.playlists = (data.playlists ?? []).map((p) => ({
      id: p.id,
      name: p.name,
      description: typeof p.description === 'string' ? p.description : '',
      createdAt: typeof p.createdAt === 'number' && Number.isFinite(p.createdAt) ? p.createdAt : Date.now(),
      tracks: list(p.tracks),
    }));
    const followed = Array.isArray(data.followedArtists)
      ? data.followedArtists
      : Object.values(data.followedArtists ?? {});
    for (const a of followed) {
      const clean = sanitizeArtist(a);
      if (clean) this.followedArtists.set(clean.id, clean);
    }
    for (const a of Array.isArray(data.savedAlbums) ? data.savedAlbums : []) {
      const clean = sanitizeAlbum(a);
      if (clean) this.savedAlbums.set(clean.id, clean);
    }
    this.recents = list(data.recents).slice(0, MAX_RECENTS);
    this.searches = (Array.isArray(data.searches) ? data.searches : [])
      .filter((q) => typeof q === 'string' && q.trim()).slice(0, MAX_SEARCHES);
    this.shelves = Array.isArray(data.shelves) ? data.shelves.filter((s) => typeof s === 'string') : null;
    if (typeof data.volume === 'number') this.volume = Math.min(1, Math.max(0, data.volume));
  }

  snapshot() {
    return {
      liked: [...this.liked.values()].map(sanitizeTrack).filter(Boolean),
      playlists: this.playlists.map((p) => ({
        id: p.id,
        name: p.name,
        description: p.description ?? '',
        createdAt: p.createdAt ?? null,
        tracks: p.tracks.map(sanitizeTrack).filter(Boolean),
      })),
      followedArtists: [...this.followedArtists.values()].map(sanitizeArtist).filter(Boolean),
      savedAlbums: [...this.savedAlbums.values()],
      recents: this.recents.map(sanitizeTrack).filter(Boolean),
      searches: this.searches,
      shelves: this.shelves,
      volume: this.volume,
    };
  }

  save() {
    clearTimeout(this.pending);
    this.pending = null;
    try {
      this.storage.setItem(this.key, JSON.stringify(this.snapshot()));
      return true;
    } catch (err) {
      // Storage full/blocked: keep running in-memory, but say so.
      this.onProblem?.(err);
      return false;
    }
  }

  /** Save soon: for things that change many times a second. */
  saveSoon(ms = 400) {
    clearTimeout(this.pending);
    this.pending = setTimeout(() => this.save(), ms);
    this.pending.unref?.();
  }

  /** Write anything still waiting, before the page goes away. */
  flush() {
    if (this.pending) this.save();
  }

  // ---- backup ----
  exportBackup() {
    return JSON.stringify({ format: BACKUP_FORMAT, version: 1, library: this.snapshot() }, null, 2);
  }

  /**
   * Merge a backup into this library: nothing already here is removed.
   * Throws with a readable message when the file is not a backup.
   */
  importBackup(text) {
    let data;
    try { data = JSON.parse(text); } catch { data = null; }
    if (![BACKUP_FORMAT, OLD_BACKUP_FORMAT].includes(data?.format) || !data.library || typeof data.library !== 'object') {
      throw new Error(`That file is not a ${NAME} backup.`);
    }
    const incoming = new Store(memoryStorage());
    incoming.#read(data.library);
    for (const [id, t] of incoming.liked) if (!this.liked.has(id)) this.liked.set(id, t);
    for (const [id, a] of incoming.followedArtists) this.followedArtists.set(id, a);
    for (const [id, a] of incoming.savedAlbums) this.savedAlbums.set(id, a);
    const have = new Set(this.playlists.map((p) => p.id));
    const added = incoming.playlists.filter((p) => p.id && p.name && !have.has(p.id));
    this.playlists.push(...added);
    const seen = new Set(this.recents.map((t) => t.id));
    this.recents = [...this.recents, ...incoming.recents.filter((t) => !seen.has(t.id))].slice(0, MAX_RECENTS);
    this.save();
    return { liked: incoming.liked.size, playlists: added.length };
  }

  /** Empty the library but keep volume and home shelves. */
  clearLibrary() {
    const { shelves } = this;
    this.reset();
    this.shelves = shelves;
    this.save();
  }

  // ---- liked ----
  isLiked(id) {
    return this.liked.has(id);
  }

  toggleLike(track) {
    if (this.liked.has(track.id)) {
      this.liked.delete(track.id);
      this.save();
      return false;
    }
    const clean = sanitizeTrack(track);
    if (clean) this.liked.set(clean.id, clean);
    this.save();
    return true;
  }

  likedTracks() {
    return [...this.liked.values()].reverse();
  }

  // ---- playlists ----
  createPlaylist(name, description = '') {
    const clean = String(name ?? '').trim();
    if (!clean) return null;
    const playlist = {
      id: `pl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      name: clean,
      description: String(description ?? '').trim(),
      createdAt: Date.now(),
      tracks: [],
    };
    this.playlists.push(playlist);
    this.save();
    return playlist;
  }

  // Partial update: only fields present in `patch` change. A blank name
  // rejects the whole patch; description may be cleared back to ''.
  updatePlaylist(id, patch = {}) {
    const playlist = this.playlists.find((p) => p.id === id);
    if (!playlist || !patch || typeof patch !== 'object') return false;
    let name;
    if (patch.name !== undefined) {
      name = String(patch.name ?? '').trim();
      if (!name) return false;
    }
    if (name !== undefined) playlist.name = name;
    if (patch.description !== undefined) {
      playlist.description = String(patch.description ?? '').trim();
    }
    this.save();
    return true;
  }

  renamePlaylist(id, name) {
    return this.updatePlaylist(id, { name });
  }

  /** Put a deleted playlist back where it was (undo). */
  restorePlaylist(playlist, index = this.playlists.length) {
    if (!playlist?.id || this.getPlaylist(playlist.id)) return false;
    this.playlists.splice(index, 0, playlist);
    this.save();
    return true;
  }

  deletePlaylist(id) {
    const before = this.playlists.length;
    this.playlists = this.playlists.filter((p) => p.id !== id);
    if (this.playlists.length !== before) this.save();
    return this.playlists.length !== before;
  }

  getPlaylist(id) {
    return this.playlists.find((p) => p.id === id) ?? null;
  }

  addToPlaylist(playlistId, track, index = Infinity) {
    const playlist = this.getPlaylist(playlistId);
    if (!playlist) return false;
    if (playlist.tracks.some((t) => t.id === track.id)) return false;
    const clean = sanitizeTrack(track);
    if (!clean) return false;
    playlist.tracks.splice(index, 0, clean);
    this.save();
    return true;
  }

  /** Move a song inside its playlist. */
  moveInPlaylist(playlistId, from, to) {
    const tracks = this.getPlaylist(playlistId)?.tracks;
    if (!tracks?.[from] || !tracks[to] || from === to) return false;
    tracks.splice(to, 0, ...tracks.splice(from, 1));
    this.save();
    return true;
  }

  removeFromPlaylist(playlistId, trackId) {
    const playlist = this.getPlaylist(playlistId);
    if (!playlist) return false;
    const before = playlist.tracks.length;
    playlist.tracks = playlist.tracks.filter((t) => t.id !== trackId);
    if (playlist.tracks.length !== before) this.save();
    return playlist.tracks.length !== before;
  }

  // ---- followed artists ----
  isFollowingArtist(id) {
    return this.followedArtists.has(id);
  }

  // Returns the new follow state: true = now following, false = unfollowed
  // (or the artist had no usable id).
  toggleFollowArtist(artist) {
    const clean = sanitizeArtist(artist);
    if (!clean) return false;
    if (this.followedArtists.has(clean.id)) {
      this.followedArtists.delete(clean.id);
      this.save();
      return false;
    }
    this.followedArtists.set(clean.id, clean);
    this.save();
    return true;
  }

  followedArtistList() {
    return [...this.followedArtists.values()];
  }

  // ---- saved albums ----
  isAlbumSaved(id) {
    return this.savedAlbums.has(id);
  }

  toggleSaveAlbum(album) {
    const clean = sanitizeAlbum(album);
    if (!clean) return false;
    const saved = !this.savedAlbums.delete(clean.id);
    if (saved) this.savedAlbums.set(clean.id, clean);
    this.save();
    return saved;
  }

  savedAlbumList() {
    return [...this.savedAlbums.values()].reverse();
  }

  // ---- recent searches ----
  addSearch(query) {
    const clean = String(query ?? '').trim();
    if (!clean) return;
    const others = this.searches.filter((q) => q.toLowerCase() !== clean.toLowerCase());
    this.searches = [clean, ...others].slice(0, MAX_SEARCHES);
    this.save();
  }

  removeSearch(query) {
    this.searches = query === undefined ? [] : this.searches.filter((q) => q !== query);
    this.save();
  }

  setShelves(ids) {
    this.shelves = [...ids];
    this.save();
  }

  // ---- recents ----
  clearRecents() {
    this.recents = [];
    this.save();
  }

  addRecent(track) {
    const clean = sanitizeTrack(track);
    if (!clean) return;
    this.recents = [clean, ...this.recents.filter((t) => t.id !== clean.id)].slice(0, MAX_RECENTS);
    this.save();
  }

  setVolume(v) {
    this.volume = Math.min(1, Math.max(0, v));
    this.saveSoon();
  }
}
