// Library store: liked songs, playlists, recently played.
// Persists to a storage adapter (localStorage in the app, in-memory in tests).
// Track objects are stored as plain metadata. Local-file tracks keep their
// metadata but their blob URL cannot survive a reload — they are flagged
// `needsReAdd` when restored so the UI can say so honestly.

const KEY = 'beatnova.v1';
const MAX_RECENTS = 30;

export function memoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

function sanitizeTrack(track) {
  if (!track || !track.id) return null;
  const { streamUrl, ...rest } = track;
  const clean = { ...rest };
  if (track.provider !== 'local') clean.streamUrl = streamUrl ?? null;
  return clean;
}

export class Store {
  constructor(storage) {
    this.storage = storage;
    this.liked = new Map(); // id -> track
    this.playlists = []; // {id, name, tracks: []}
    this.recents = []; // tracks, newest first
    this.volume = 0.8;
    this.load();
  }

  load() {
    try {
      const raw = this.storage.getItem(KEY);
      if (!raw) return;
      const data = JSON.parse(raw);
      for (const t of data.liked ?? []) {
        const clean = sanitizeTrack(t);
        if (clean) this.liked.set(clean.id, this.#restore(clean));
      }
      this.playlists = (data.playlists ?? []).map((p) => ({
        id: p.id,
        name: p.name,
        tracks: (p.tracks ?? []).map((t) => sanitizeTrack(t)).filter(Boolean).map((t) => this.#restore(t)),
      }));
      this.recents = (data.recents ?? []).map((t) => sanitizeTrack(t)).filter(Boolean).map((t) => this.#restore(t));
      if (typeof data.volume === 'number') this.volume = Math.min(1, Math.max(0, data.volume));
    } catch {
      // Corrupt storage should never brick the app.
      this.liked = new Map();
      this.playlists = [];
      this.recents = [];
    }
  }

  #restore(track) {
    if (track.provider === 'local') return { ...track, streamUrl: null, needsReAdd: true };
    return track;
  }

  save() {
    const data = {
      liked: [...this.liked.values()].map(sanitizeTrack).filter(Boolean),
      playlists: this.playlists.map((p) => ({
        id: p.id,
        name: p.name,
        tracks: p.tracks.map(sanitizeTrack).filter(Boolean),
      })),
      recents: this.recents.map(sanitizeTrack).filter(Boolean),
      volume: this.volume,
    };
    try {
      this.storage.setItem(KEY, JSON.stringify(data));
    } catch {
      // Storage full/blocked: keep running in-memory.
    }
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
  createPlaylist(name) {
    const clean = String(name ?? '').trim();
    if (!clean) return null;
    const playlist = {
      id: `pl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      name: clean,
      tracks: [],
    };
    this.playlists.push(playlist);
    this.save();
    return playlist;
  }

  renamePlaylist(id, name) {
    const clean = String(name ?? '').trim();
    const playlist = this.playlists.find((p) => p.id === id);
    if (!playlist || !clean) return false;
    playlist.name = clean;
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

  addToPlaylist(playlistId, track) {
    const playlist = this.getPlaylist(playlistId);
    if (!playlist) return false;
    if (playlist.tracks.some((t) => t.id === track.id)) return false;
    const clean = sanitizeTrack(track);
    if (!clean) return false;
    playlist.tracks.push(clean);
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

  // ---- recents ----
  addRecent(track) {
    const clean = sanitizeTrack(track);
    if (!clean) return;
    this.recents = [clean, ...this.recents.filter((t) => t.id !== clean.id)].slice(0, MAX_RECENTS);
    this.save();
  }

  setVolume(v) {
    this.volume = Math.min(1, Math.max(0, v));
    this.save();
  }
}
