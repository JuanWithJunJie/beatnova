// Library store: liked songs, playlists, followed artists, recently played.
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
    this.playlists = []; // {id, name, description, createdAt, tracks: []}
    this.followedArtists = new Map(); // id -> {id, name, artwork, subscribers}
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
      // Migrate playlists saved before description/createdAt existed.
      this.playlists = (data.playlists ?? []).map((p) => ({
        id: p.id,
        name: p.name,
        description: typeof p.description === 'string' ? p.description : '',
        createdAt: typeof p.createdAt === 'number' && Number.isFinite(p.createdAt) ? p.createdAt : Date.now(),
        tracks: (p.tracks ?? []).map((t) => sanitizeTrack(t)).filter(Boolean).map((t) => this.#restore(t)),
      }));
      const followed = Array.isArray(data.followedArtists)
        ? data.followedArtists
        : Object.values(data.followedArtists ?? {});
      for (const a of followed) {
        const clean = sanitizeArtist(a);
        if (clean) this.followedArtists.set(clean.id, clean);
      }
      this.recents = (data.recents ?? []).map((t) => sanitizeTrack(t)).filter(Boolean).map((t) => this.#restore(t));
      if (typeof data.volume === 'number') this.volume = Math.min(1, Math.max(0, data.volume));
    } catch {
      // Corrupt storage should never brick the app.
      this.liked = new Map();
      this.playlists = [];
      this.followedArtists = new Map();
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
        description: p.description ?? '',
        createdAt: p.createdAt ?? null,
        tracks: p.tracks.map(sanitizeTrack).filter(Boolean),
      })),
      followedArtists: [...this.followedArtists.values()].map(sanitizeArtist).filter(Boolean),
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
