// Local files provider — the user's own audio files, full playback.
// Files never leave the device: playback uses object URLs in-memory.
// Metadata comes from the filename ("Artist - Title.ext") in v0.1;
// embedded ID3 tags are a roadmap item.

const AUDIO_EXT = /\.(mp3|m4a|aac|ogg|opus|wav|flac|webm)$/i;

export function isAudioFile(file) {
  return Boolean(file) && (file.type?.startsWith('audio/') || AUDIO_EXT.test(file.name ?? ''));
}

export function parseFilename(name) {
  const base = String(name ?? 'Unknown').replace(AUDIO_EXT, '').replace(/[_]+/g, ' ').trim();
  const dash = base.split(/\s+-\s+/);
  if (dash.length >= 2) {
    return { artist: dash[0].trim(), title: dash.slice(1).join(' - ').trim() };
  }
  return { artist: 'Local file', title: base || 'Unknown title' };
}

export class LocalProvider {
  constructor() {
    this.id = 'local';
    this.name = 'Local Files';
    this.description = 'Your own audio files. Full playback, stays on your device.';
    this.isPreviewProvider = false;
    this.tracks = [];
    this.byId = new Map();
  }

  /** Add File objects. Returns the tracks that were added. */
  addFiles(files) {
    const added = [];
    for (const file of files ?? []) {
      if (!isAudioFile(file)) continue;
      const { artist, title } = parseFilename(file.name);
      const id = `local:${file.name}:${file.size}:${file.lastModified ?? 0}`;
      if (this.byId.has(id)) continue;
      const track = {
        id,
        provider: 'local',
        title,
        artist,
        album: 'Local files',
        artwork: null,
        durationMs: null, // filled in by the app once metadata loads
        streamUrl: URL.createObjectURL(file),
        isPreview: false,
        fileName: file.name,
        fileSize: file.size,
      };
      this.tracks.push(track);
      this.byId.set(id, track);
      added.push(track);
    }
    return added;
  }

  removeTrack(id) {
    const track = this.byId.get(id);
    if (!track) return false;
    if (track.streamUrl) URL.revokeObjectURL(track.streamUrl);
    this.byId.delete(id);
    this.tracks = this.tracks.filter((t) => t.id !== id);
    return true;
  }

  async search(query) {
    const q = query.trim().toLowerCase();
    if (!q) return [...this.tracks];
    return this.tracks.filter(
      (t) => t.title.toLowerCase().includes(q) || t.artist.toLowerCase().includes(q),
    );
  }

  async getStreamUrl(track) {
    return this.byId.get(track.id)?.streamUrl ?? track.streamUrl ?? null;
  }
}
