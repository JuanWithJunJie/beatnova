// Offline downloads, in-app only: songs are kept in this app's own
// storage on this device (IndexedDB, which the desktop shell keeps in
// its app-private data), never as files in the device downloads folder
// or anywhere else the listener can open, copy or share them. Removing
// a download here is the only way it leaves, and that frees the space.
//
// One profile at a time, like the library: metadata and audio are both
// keyed by profile, so switching profile switches downloads too, and
// deleting a profile deletes its downloads. A backup file never holds
// downloaded audio, only the library lists (src/store.js).
//
// The manager is storage- and network-agnostic so tests can drive it:
// `backend` persists records, `fetchAudio(track, { signal, onProgress })`
// returns the full song as a Blob. The real wiring is at the bottom.

import { isRadio } from './providers/radio.js';
import { ytmAvailability, routeMediaProbeUrl } from './providers/youtube-music.js';
import { diagnostics } from './diagnostics.js';

export const DOWNLOADS_DB = 'loptune-downloads';
const CHUNK_BYTES = 1024 * 1024;

/** Why a track cannot be downloaded, or null when it can. Pure. */
export function downloadBlock(track) {
  if (!track?.id) return 'That song cannot be downloaded.';
  if (track.live || isRadio(track.id)) return 'Live radio cannot be downloaded. It only plays live.';
  if (track.isPreview) return 'That is not a full song, so it cannot be downloaded.';
  return null;
}

export function fmtBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = n / 1024;
  let unit = units[0];
  for (const next of units.slice(1)) {
    if (value < 1024) break;
    value /= 1024;
    unit = next;
  }
  return `${value >= 100 ? Math.round(value) : value.toFixed(1)} ${unit}`;
}

const cleanTrack = (track) => {
  const { source, streamUrl, ...rest } = track ?? {};
  return { ...rest, streamUrl: null };
};
const groupKey = (group) => (group ? `${group.kind}:${group.id}` : null);
const cleanGroup = (group) => (group?.kind && group?.id
  ? { kind: String(group.kind), id: String(group.id), name: String(group.name ?? '') }
  : null);

/** In-memory backend with the IndexedDB backend's shape, for tests. */
export function memoryDownloadBackend() {
  const meta = new Map();
  const audio = new Map();
  return {
    async list(profileId) {
      return [...meta.values()].filter((m) => m.profileId === profileId).map((m) => structuredClone(m));
    },
    async put(record, blob) {
      meta.set(record.key, structuredClone(record));
      audio.set(record.key, blob);
    },
    async putMeta(record) { meta.set(record.key, structuredClone(record)); },
    async getBlob(key) { return audio.get(key) ?? null; },
    async remove(key) { meta.delete(key); audio.delete(key); },
    async clear(profileId) {
      for (const record of [...meta.values()]) {
        if (record.profileId !== profileId) continue;
        meta.delete(record.key);
        audio.delete(record.key);
      }
    },
  };
}

/**
 * IndexedDB backend: two stores in one database, `meta` (track, group
 * tags, size) and `audio` (the Blob itself), both keyed
 * profile + track. Listing a profile reads metadata only, so opening
 * the app never loads every song into memory.
 */
export function indexedDbBackend(openDb = () => globalThis.indexedDB) {
  let dbPromise = null;
  const open = () => {
    dbPromise ??= new Promise((resolve, reject) => {
      const request = openDb().open(DOWNLOADS_DB, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        const meta = db.createObjectStore('meta', { keyPath: 'key' });
        meta.createIndex('profileId', 'profileId');
        db.createObjectStore('audio');
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('Downloads storage could not be opened.'));
    });
    return dbPromise;
  };
  const run = async (stores, mode, work) => {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(stores, mode);
      let result;
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error ?? new Error('Downloads storage failed.'));
      tx.onabort = () => reject(tx.error ?? new Error('Downloads storage was interrupted.'));
      work(tx, (value) => { result = value; });
    });
  };
  const asked = (request, done) => {
    request.onsuccess = () => done(request.result);
    // The transaction error handler rejects; nothing else to do here.
  };
  return {
    list(profileId) {
      return run(['meta'], 'readonly', (tx, done) => {
        asked(tx.objectStore('meta').index('profileId').getAll(profileId), done);
      }).then((rows) => rows ?? []);
    },
    put(record, blob) {
      return run(['meta', 'audio'], 'readwrite', (tx) => {
        tx.objectStore('meta').put(record);
        tx.objectStore('audio').put(blob, record.key);
      });
    },
    putMeta(record) {
      return run(['meta'], 'readwrite', (tx) => { tx.objectStore('meta').put(record); });
    },
    getBlob(key) {
      return run(['audio'], 'readonly', (tx, done) => {
        asked(tx.objectStore('audio').get(key), (blob) => done(blob ?? null));
      });
    },
    remove(key) {
      return run(['meta', 'audio'], 'readwrite', (tx) => {
        tx.objectStore('meta').delete(key);
        tx.objectStore('audio').delete(key);
      });
    },
    async clear(profileId) {
      const rows = await this.list(profileId);
      await run(['meta', 'audio'], 'readwrite', (tx) => {
        for (const row of rows) {
          tx.objectStore('meta').delete(row.key);
          tx.objectStore('audio').delete(row.key);
        }
      });
    },
  };
}

const storageFull = (err) => err?.name === 'QuotaExceededError'
  || /quota|storage.*full|not enough space/i.test(String(err?.message ?? err));

/**
 * The download queue for the active profile. Songs download one by
 * one, in the order they were asked for. A song already here (or
 * already queued) is never fetched twice; asking for it as part of an
 * album, playlist or liked songs just tags it into that group.
 */
export function createDownloads({ backend, fetchAudio, onChange = () => {}, now = Date.now } = {}) {
  let profileId = null;
  let records = new Map(); // trackId -> meta record
  const jobs = new Map(); // trackId -> job (queued, downloading or failed)
  let order = []; // trackIds waiting, in ask order
  let activeId = null;
  let generation = 0; // bumped on profile switch; stale loads drop out
  let loaded = false;
  let ready = Promise.resolve();

  const emit = (kind, trackId = null) => onChange({ kind, trackId });
  const keyFor = (trackId) => `${profileId}\n${trackId}`;

  async function setProfile(nextId) {
    generation += 1;
    const mine = generation;
    // Whatever was downloading belonged to the old profile.
    for (const job of jobs.values()) job.controller?.abort();
    jobs.clear();
    order = [];
    activeId = null;
    records = new Map();
    profileId = nextId ?? null;
    loaded = !profileId;
    if (!profileId) { ready = Promise.resolve(); emit('state'); return ready; }
    ready = (async () => {
      let rows = [];
      try {
        rows = await backend.list(profileId);
      } catch (err) {
        diagnostics.record('downloads', false, `list failed: ${err?.message ?? err}`);
      }
      if (mine !== generation) return; // switched again while loading
      records = new Map(rows.map((row) => [row.trackId, row]));
      loaded = true;
      emit('state');
    })();
    return ready;
  }

  const has = (trackId) => records.has(trackId);
  const jobOf = (trackId) => jobs.get(trackId) ?? null;
  /** 'downloaded' | 'queued' | 'downloading' | 'failed' | null */
  const stateOf = (trackId) => (records.has(trackId) ? 'downloaded' : jobs.get(trackId)?.state ?? null);
  const totalBytes = () => [...records.values()].reduce((sum, r) => sum + (r.bytes || 0), 0);
  const tracks = () => [...records.values()]
    .sort((a, b) => b.addedAt - a.addedAt)
    .map((r) => r.track);

  /** Groups (albums, playlists, liked) with their songs, newest first. */
  function groups() {
    const byKey = new Map();
    const note = (group, record, job) => {
      const key = groupKey(group);
      if (!byKey.has(key)) byKey.set(key, { ...group, records: [], jobs: [] });
      const entry = byKey.get(key);
      if (record) entry.records.push(record);
      if (job) entry.jobs.push(job);
    };
    for (const record of records.values()) for (const group of record.groups) note(group, record, null);
    for (const job of jobs.values()) if (job.group) note(job.group, null, job);
    return [...byKey.values()]
      .map((entry) => ({
        ...entry,
        tracks: entry.records.sort((a, b) => a.addedAt - b.addedAt).map((r) => r.track),
        bytes: entry.records.reduce((sum, r) => sum + (r.bytes || 0), 0),
      }))
      .sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name));
  }

  const groupTracks = (kind, id) => groups()
    .find((g) => g.kind === kind && g.id === String(id))?.tracks ?? [];

  /**
   * Where a whole album / playlist / liked list stands, given its
   * songs: 'downloaded' only when every downloadable song is here.
   */
  function entityState(trackList) {
    const wanted = (trackList ?? []).filter((t) => !downloadBlock(t));
    if (!wanted.length) return { state: 'blocked', done: 0, total: 0, percent: null };
    const done = wanted.filter((t) => records.has(t.id)).length;
    const failed = wanted.filter((t) => jobs.get(t.id)?.state === 'failed').length;
    const busy = wanted.filter((t) => ['queued', 'downloading'].includes(jobs.get(t.id)?.state));
    if (done === wanted.length) return { state: 'downloaded', done, total: wanted.length, percent: 100 };
    if (busy.length) {
      const fractions = wanted.map((t) => {
        if (records.has(t.id)) return 1;
        const job = jobs.get(t.id);
        return job?.state === 'downloading' && job.progress !== null ? job.progress : 0;
      });
      const percent = Math.round((fractions.reduce((a, b) => a + b, 0) / wanted.length) * 100);
      return { state: 'downloading', done, total: wanted.length, percent };
    }
    if (failed) return { state: 'failed', done, total: wanted.length, percent: null, failed };
    if (done) return { state: 'partial', done, total: wanted.length, percent: null };
    return { state: 'none', done, total: wanted.length, percent: null };
  }

  async function tagGroup(record, group) {
    if (!group || record.groups.some((g) => groupKey(g) === groupKey(group))) return;
    record.groups = [...record.groups, group];
    await backend.putMeta(record).catch(() => {});
  }

  /**
   * Queue songs for download, optionally as one group. Returns what
   * happened so the caller can say it plainly.
   */
  function enqueue(trackList, group = null) {
    const clean = cleanGroup(group);
    const result = { queued: 0, already: 0, skipped: 0, blocked: null };
    if (!profileId) return { ...result, blocked: 'Sign in to a profile first.' };
    if (!loaded) return { ...result, blocked: 'Downloads are still loading. Try again in a moment.' };
    for (const track of trackList ?? []) {
      const blocked = downloadBlock(track);
      if (blocked) { result.skipped += 1; result.blocked ??= blocked; continue; }
      const record = records.get(track.id);
      if (record) {
        result.already += 1;
        tagGroup(record, clean);
        continue;
      }
      const job = jobs.get(track.id);
      if (job) {
        result.already += 1;
        if (clean && !job.group) job.group = clean;
        if (job.state === 'failed') retry(track.id);
        continue;
      }
      jobs.set(track.id, {
        track: cleanTrack(track), group: clean, state: 'queued',
        progress: null, received: 0, total: null, error: null, controller: null,
      });
      order.push(track.id);
      result.queued += 1;
    }
    emit('state');
    pump();
    return result;
  }

  function pump() {
    if (activeId || !profileId) return;
    const nextId = order.find((id) => jobs.get(id)?.state === 'queued');
    if (!nextId) return;
    activeId = nextId;
    run(jobs.get(nextId)).finally(() => {
      if (activeId === nextId) activeId = null;
      pump();
    });
  }

  async function run(job) {
    const mine = generation;
    const owner = profileId;
    job.state = 'downloading';
    job.progress = null;
    job.received = 0;
    job.total = null;
    job.error = null;
    job.controller = new AbortController();
    emit('state', job.track.id);
    let lastPercent = -1;
    try {
      const blob = await fetchAudio(job.track, {
        signal: job.controller.signal,
        onProgress: ({ received, total }) => {
          job.received = received;
          job.total = total;
          job.progress = total ? Math.min(1, received / total) : null;
          const percent = job.progress === null ? -1 : Math.floor(job.progress * 100);
          if (percent !== lastPercent) { lastPercent = percent; emit('progress', job.track.id); }
        },
      });
      if (job.controller.signal.aborted) throw new DOMException('Aborted', 'AbortError');
      if (!blob?.size) throw new Error('That download came back empty. Try again.');
      const record = {
        key: `${owner}\n${job.track.id}`,
        profileId: owner,
        trackId: job.track.id,
        track: job.track,
        groups: job.group ? [job.group] : [],
        bytes: blob.size,
        type: blob.type || '',
        addedAt: now(),
      };
      await backend.put(record, blob);
      if (mine === generation && owner === profileId) records.set(job.track.id, record);
      jobs.delete(job.track.id);
      order = order.filter((id) => id !== job.track.id);
      diagnostics.record('downloads', true, `downloaded ${job.track.title ?? job.track.id} (${fmtBytes(blob.size)})`);
      emit('state', job.track.id);
    } catch (err) {
      if (err?.name === 'AbortError' || job.controller.signal.aborted) {
        jobs.delete(job.track.id);
        order = order.filter((id) => id !== job.track.id);
        emit('state', job.track.id);
        return;
      }
      job.state = 'failed';
      job.progress = null;
      job.error = storageFull(err)
        ? 'This device is out of room for downloads. Remove some downloads, then try again.'
        : String(err?.message ?? 'That download failed. Try again.');
      diagnostics.record('downloads', false, `${job.track.title ?? job.track.id}: ${job.error}`);
      emit('state', job.track.id);
    }
  }

  function cancel(trackId) {
    const job = jobs.get(trackId);
    if (!job) return false;
    if (job.state === 'downloading') job.controller?.abort();
    else {
      jobs.delete(trackId);
      order = order.filter((id) => id !== trackId);
      emit('state', trackId);
    }
    return true;
  }

  function retry(trackId) {
    const job = jobs.get(trackId);
    if (!job || job.state !== 'failed') return false;
    job.state = 'queued';
    job.error = null;
    if (!order.includes(trackId)) order.push(trackId);
    emit('state', trackId);
    pump();
    return true;
  }

  /** Remove one download and free its space. */
  async function remove(trackId) {
    cancel(trackId);
    const record = records.get(trackId);
    if (!record) return false;
    records.delete(trackId);
    await backend.remove(record.key).catch(() => {});
    emit('state', trackId);
    return true;
  }

  /**
   * Remove a group download. A song that is also in another group
   * stays, untagged from this one; the rest are removed and freed.
   */
  async function removeGroup(kind, id) {
    const key = `${kind}:${id}`;
    let removed = 0;
    for (const job of [...jobs.values()]) {
      if (groupKey(job.group) === key) cancel(job.track.id);
    }
    for (const record of [...records.values()]) {
      if (!record.groups.some((g) => groupKey(g) === key)) continue;
      record.groups = record.groups.filter((g) => groupKey(g) !== key);
      if (record.groups.length) await backend.putMeta(record).catch(() => {});
      else if (await remove(record.trackId)) removed += 1;
    }
    emit('state');
    return removed;
  }

  async function removeAll() {
    for (const job of [...jobs.values()]) cancel(job.track.id);
    const count = records.size;
    records = new Map();
    if (profileId) await backend.clear(profileId).catch(() => {});
    emit('state');
    return count;
  }

  /** Delete another profile's downloads (profile deletion). */
  async function clearProfile(id) {
    if (id === profileId) return removeAll();
    await backend.clear(id).catch(() => {});
    return 0;
  }

  /**
   * A playable address for a downloaded song, or null. The caller
   * owns revoking it when playback moves on.
   */
  async function localUrl(track, makeUrl = (blob) => URL.createObjectURL(blob)) {
    await ready.catch(() => {}); // a play pressed right after opening still finds downloads
    const record = records.get(track?.id);
    if (!record) return null;
    const blob = await backend.getBlob(record.key).catch(() => null);
    if (!blob?.size) return null;
    return { url: makeUrl(blob), offline: true };
  }

  return {
    setProfile, has, jobOf, stateOf, totalBytes, tracks, groups, groupTracks,
    entityState, enqueue, cancel, retry, remove, removeGroup, removeAll,
    clearProfile, localUrl,
    get profileId() { return profileId; },
    get count() { return records.size; },
    get jobs() { return [...jobs.values()]; },
    get busy() { return jobs.size > 0; },
    get loaded() { return loaded; },
  };
}

// ---------------------------------------------------------------------
// Fetching the audio itself, through the same paths playback uses.
// ---------------------------------------------------------------------

const AUDIO_TYPE = /^(audio\/|video\/mp4|application\/octet-stream)/;

function checkAudioType(type) {
  const clean = String(type ?? '').split(';')[0].trim().toLowerCase();
  if (clean && !AUDIO_TYPE.test(clean)) {
    throw new Error('That source did not send a song file. Try again.');
  }
  return clean || 'audio/mp4';
}

/** Read a fetch Response as bytes, reporting progress as they land. */
export async function readResponseBytes(response, { signal, onProgress } = {}) {
  if (!response.ok) throw new Error(`The song could not be fetched (HTTP ${response.status}). Try again.`);
  const type = checkAudioType(response.headers.get('content-type'));
  const total = Number(response.headers.get('content-length')) || null;
  if (!response.body?.getReader) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    onProgress?.({ received: bytes.length, total: total ?? bytes.length });
    return new Blob([bytes], { type });
  }
  const reader = response.body.getReader();
  const chunks = [];
  let received = 0;
  for (;;) {
    if (signal?.aborted) {
      await reader.cancel().catch(() => {});
      throw new DOMException('Aborted', 'AbortError');
    }
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    onProgress?.({ received, total });
  }
  return new Blob(chunks, { type });
}

/**
 * Assemble a file from Range requests, one chunk at a time, so the
 * desktop transport (which answers whole requests, never streams)
 * still reports real progress and can stop between chunks.
 * `fetchRange(start, end)` answers { status, headers, bytes } with
 * lowercase header names. A host that ignores Range and sends the
 * whole file (200) is taken as-is.
 */
export async function fetchInRanges(fetchRange, { signal, onProgress, chunkBytes = CHUNK_BYTES } = {}) {
  const chunks = [];
  let received = 0;
  let total = null;
  let type = '';
  while (total === null || received < total) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const end = received + chunkBytes - 1;
    const part = await fetchRange(received, total === null ? end : Math.min(end, total - 1));
    if (part.status !== 200 && part.status !== 206) {
      throw new Error(`The song could not be fetched (HTTP ${part.status}). Try again.`);
    }
    type = checkAudioType(part.headers['content-type']);
    if (part.status === 200) {
      chunks.push(part.bytes);
      received = part.bytes.length;
      total = received;
      onProgress?.({ received, total });
      break;
    }
    const range = /bytes\s+\d+-\d+\/(\d+)/.exec(part.headers['content-range'] ?? '');
    if (range) total = Number(range[1]);
    if (!part.bytes.length) break;
    chunks.push(part.bytes);
    received += part.bytes.length;
    // No total told and a short chunk: that was the end of the file.
    if (total === null && part.bytes.length < chunkBytes) total = received;
    onProgress?.({ received, total });
  }
  if (total !== null && received < total) {
    throw new Error('That download stopped early. Try again.');
  }
  return new Blob(chunks, { type });
}

const base64ToBytes = (text) => {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
};

/** One Range of a googlevideo song through the desktop Rust command. */
async function tauriRange(url, start, end) {
  const { invoke } = await import('@tauri-apps/api/core');
  const result = await invoke('ytm_fetch_binary', {
    url,
    headers: [['Range', `bytes=${start}-${end}`]],
  });
  return {
    status: result.status,
    headers: Object.fromEntries((result.headers ?? []).map(([n, v]) => [n.toLowerCase(), v])),
    bytes: base64ToBytes(result.bodyBase64 ?? ''),
  };
}

/**
 * The full song as a Blob, resolved exactly like playback resolves it
 * (catalog.streamUrl: YouTube Music or Audius, legacy tracks bridged),
 * then fetched as binary over whichever path this runtime has:
 * desktop through Rust in Ranges, web dev through the media proxy,
 * Audius (and Node) directly, since Audius allows it.
 */
export function createAudioFetcher({ catalog, fetchImpl = (...a) => globalThis.fetch(...a), mode = null } = {}) {
  return async function fetchAudio(track, { signal, onProgress } = {}) {
    const blocked = downloadBlock(track);
    if (blocked) throw new Error(blocked);
    const url = await catalog.streamUrl(track, { forceRefresh: true });
    if (!url) throw new Error('Could not open that song.');
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const host = (() => { try { return new URL(url).hostname; } catch { return ''; } })();
    const fromYouTube = /(^|\.)googlevideo\.com$/.test(host);
    const where = mode ?? ytmAvailability().mode;
    if (fromYouTube && where === 'tauri') {
      return fetchInRanges((start, end) => tauriRange(url, start, end), { signal, onProgress });
    }
    if (fromYouTube && where === 'dev-proxy') {
      const proxied = routeMediaProbeUrl(url);
      if (proxied) return readResponseBytes(await fetchImpl(proxied, { signal }), { signal, onProgress });
    }
    if (fromYouTube && where === 'web') {
      throw new Error('YouTube Music songs can only be downloaded in the desktop app.');
    }
    return readResponseBytes(await fetchImpl(url, { signal }), { signal, onProgress });
  };
}
