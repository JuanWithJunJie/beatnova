// Offline downloads: in-app storage only, one profile at a time,
// one song at a time, honest failure states, offline-first playback.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createDownloads, memoryDownloadBackend, downloadBlock, fmtBytes,
  fetchInRanges, readResponseBytes, createAudioFetcher,
} from '../src/downloads.js';
import { createPlayer } from '../src/player/controller.js';
import { Queue } from '../src/player/queue.js';
import { Store, memoryStorage } from '../src/store.js';
import { DEFAULT_SETTINGS } from '../src/customize.js';
import { trackRow, downloadButton } from '../src/ui/components.js';

const song = (id, extra = {}) => ({
  id: `ytmusic:${id}`, provider: 'ytmusic', title: `Song ${id}`, artist: 'Artist',
  album: 'Album', durationMs: 200000, isPreview: false, streamUrl: null, ...extra,
});
const settle = () => new Promise((r) => { setTimeout(r, 10); });
async function until(check, label = 'condition') {
  for (let i = 0; i < 200; i += 1) {
    if (check()) return;
    await settle();
  }
  throw new Error(`timed out waiting for ${label}`);
}
const blobOf = (text) => new Blob([text], { type: 'audio/mp4' });

function manager({ fetchAudio, backend = memoryDownloadBackend(), onChange } = {}) {
  return createDownloads({
    backend,
    fetchAudio: fetchAudio ?? (async (track, { onProgress }) => {
      onProgress({ received: 5, total: 10 });
      onProgress({ received: 10, total: 10 });
      return blobOf(`audio-${track.id}`);
    }),
    onChange,
  });
}

test('radio and previews cannot be downloaded, full songs can', () => {
  assert.match(downloadBlock({ id: 'radio:1', live: true }), /Live radio/);
  assert.match(downloadBlock(song('a', { isPreview: true })), /not a full song/);
  assert.equal(downloadBlock(song('a')), null);
  assert.equal(fmtBytes(0), '0 B');
  assert.equal(fmtBytes(1536), '1.5 KB');
  assert.equal(fmtBytes(5 * 1024 * 1024), '5.0 MB');
});

test('download, dedupe, group tagging, storage used and removal frees it', async () => {
  const dl = manager();
  await dl.setProfile('p1');
  const tracks = [song('a'), song('b')];
  assert.deepEqual(dl.enqueue(tracks, { kind: 'album', id: 'al1', name: 'Album' }),
    { queued: 2, already: 0, skipped: 0, blocked: null });
  // Asking again while queued or done never fetches twice.
  assert.equal(dl.enqueue(tracks).already, 2);
  await until(() => dl.count === 2, 'both downloaded');
  assert.equal(dl.stateOf('ytmusic:a'), 'downloaded');
  assert.ok(dl.totalBytes() > 0);
  assert.deepEqual(dl.groups().map((g) => [g.kind, g.name, g.tracks.length]), [['album', 'Album', 2]]);
  assert.equal(dl.entityState(tracks).state, 'downloaded');

  // A song downloaded on its own joins a group without refetching.
  dl.enqueue([song('c')]);
  await until(() => dl.count === 3, 'third downloaded');
  assert.equal(dl.enqueue([song('c')], { kind: 'playlist', id: 'pl1', name: 'Mine' }).already, 1);
  await settle();
  assert.deepEqual(dl.groupTracks('playlist', 'pl1').map((t) => t.id), ['ytmusic:c']);

  const before = dl.totalBytes();
  assert.equal(await dl.remove('ytmusic:a'), true);
  assert.ok(dl.totalBytes() < before);
  assert.equal(dl.has('ytmusic:a'), false);
  assert.equal(await dl.localUrl(song('a'), () => 'blob:x'), null);
  const local = await dl.localUrl(song('b'), () => 'blob:b');
  assert.deepEqual(local, { url: 'blob:b', offline: true });
});

test('removing a group keeps songs that belong to another group', async () => {
  const dl = manager();
  await dl.setProfile('p1');
  dl.enqueue([song('a'), song('b')], { kind: 'album', id: 'al1', name: 'Album' });
  await until(() => dl.count === 2, 'downloaded');
  dl.enqueue([song('b')], { kind: 'liked', id: 'songs', name: 'Liked songs' });
  await settle();
  assert.equal(await dl.removeGroup('album', 'al1'), 1);
  assert.equal(dl.has('ytmusic:a'), false);
  assert.equal(dl.has('ytmusic:b'), true);
  assert.deepEqual(dl.groups().map((g) => g.kind), ['liked']);
  assert.equal(await dl.removeAll(), 1);
  assert.equal(dl.count, 0);
  assert.equal(dl.totalBytes(), 0);
});

test('downloads are profile-scoped and deleting a profile clears only its own', async () => {
  const backend = memoryDownloadBackend();
  const dl = manager({ backend });
  await dl.setProfile('p1');
  dl.enqueue([song('a')]);
  await until(() => dl.count === 1, 'p1 download');
  await dl.setProfile('p2');
  assert.equal(dl.count, 0);
  assert.equal(dl.has('ytmusic:a'), false);
  dl.enqueue([song('a')]);
  await until(() => dl.count === 1, 'p2 download');
  await dl.clearProfile('p1');
  assert.equal((await backend.list('p1')).length, 0);
  assert.equal((await backend.list('p2')).length, 1);
  await dl.setProfile('p1');
  assert.equal(dl.count, 0);
});

test('queue runs one by one, reports progress, and cancels queued and active', async () => {
  const started = [];
  const gates = new Map();
  const dl = manager({
    fetchAudio: (track, { signal, onProgress }) => new Promise((resolve, reject) => {
      started.push(track.id);
      onProgress({ received: 1, total: 4 });
      gates.set(track.id, () => resolve(blobOf('x')));
      signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
    }),
  });
  await dl.setProfile('p1');
  dl.enqueue([song('a'), song('b'), song('c')]);
  await settle();
  assert.deepEqual(started, ['ytmusic:a']); // one at a time
  assert.equal(dl.stateOf('ytmusic:a'), 'downloading');
  assert.equal(dl.jobOf('ytmusic:a').progress, 0.25);
  assert.equal(dl.stateOf('ytmusic:b'), 'queued');

  assert.equal(dl.cancel('ytmusic:b'), true);
  assert.equal(dl.stateOf('ytmusic:b'), null);
  gates.get('ytmusic:a')();
  await until(() => started.length === 2, 'next starts');
  assert.deepEqual(started, ['ytmusic:a', 'ytmusic:c']);
  assert.equal(dl.cancel('ytmusic:c'), true);
  await until(() => dl.jobs.length === 0, 'queue empty');
  assert.equal(dl.count, 1);
  assert.equal(dl.has('ytmusic:c'), false);
});

test('failed downloads stay honest and retry; storage full says so', async () => {
  let fail = true;
  const dl = manager({
    fetchAudio: async () => {
      if (fail) throw new Error('network went away');
      return blobOf('ok');
    },
  });
  await dl.setProfile('p1');
  dl.enqueue([song('a')]);
  await until(() => dl.stateOf('ytmusic:a') === 'failed', 'failed state');
  assert.match(dl.jobOf('ytmusic:a').error, /network went away/);
  assert.equal(dl.entityState([song('a')]).state, 'failed');
  fail = false;
  assert.equal(dl.retry('ytmusic:a'), true);
  await until(() => dl.has('ytmusic:a'), 'retry downloaded');

  const full = manager({
    backend: {
      ...memoryDownloadBackend(),
      async put() { throw new DOMException('full', 'QuotaExceededError'); },
    },
  });
  await full.setProfile('p1');
  full.enqueue([song('b')]);
  await until(() => full.stateOf('ytmusic:b') === 'failed', 'quota state');
  assert.match(full.jobOf('ytmusic:b').error, /out of room/);
});

test('range assembly builds the file with progress and honors cancel', async () => {
  const data = new Uint8Array(2500).map((_, i) => i % 251);
  const seen = [];
  const blob = await fetchInRanges(async (start, end) => {
    seen.push([start, end]);
    return {
      status: 206,
      headers: { 'content-type': 'audio/mp4', 'content-range': `bytes ${start}-${Math.min(end, 2499)}/2500` },
      bytes: data.slice(start, end + 1),
    };
  }, { chunkBytes: 1000, onProgress: ({ received, total }) => seen.push(['progress', received, total]) });
  assert.equal(blob.size, 2500);
  assert.equal(blob.type, 'audio/mp4');
  assert.deepEqual(seen.filter((s) => s[0] !== 'progress'), [[0, 999], [1000, 1999], [2000, 2499]]);
  assert.deepEqual(seen.at(-1), ['progress', 2500, 2500]);

  // A host that ignores Range sends the whole file at once.
  const whole = await fetchInRanges(async () => ({
    status: 200, headers: { 'content-type': 'audio/mpeg' }, bytes: data,
  }), { chunkBytes: 1000 });
  assert.equal(whole.size, 2500);

  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    fetchInRanges(async () => ({ status: 206, headers: {}, bytes: data }), { signal: controller.signal }),
    /Aborted/,
  );
  await assert.rejects(
    fetchInRanges(async () => ({ status: 403, headers: {}, bytes: new Uint8Array() })),
    /HTTP 403/,
  );
});

test('response reading streams progress and refuses non-audio', async () => {
  const response = new Response(new Uint8Array(10), {
    headers: { 'content-type': 'audio/mp4', 'content-length': '10' },
  });
  const progress = [];
  const blob = await readResponseBytes(response, { onProgress: (p) => progress.push(p) });
  assert.equal(blob.size, 10);
  assert.equal(progress.at(-1).received, 10);
  await assert.rejects(
    readResponseBytes(new Response('<html></html>', { headers: { 'content-type': 'text/html' } })),
    /did not send a song file/,
  );
});

test('audio fetcher resolves through the catalog and picks the binary path', async () => {
  const catalog = { streamUrl: async () => 'https://rr1---sn-x.googlevideo.com/videoplayback?x=1' };
  const proxied = [];
  const fetchAudio = createAudioFetcher({
    catalog,
    mode: 'dev-proxy',
    fetchImpl: async (url) => {
      proxied.push(url);
      return new Response(new Uint8Array(4), { headers: { 'content-type': 'audio/mp4' } });
    },
  });
  assert.equal((await fetchAudio(song('a'), {})).size, 4);
  assert.match(proxied[0], /^\/yt-media\/rr1---sn-x\.googlevideo\.com\//);

  const web = createAudioFetcher({ catalog, mode: 'web', fetchImpl: async () => { throw new Error('no'); } });
  await assert.rejects(web(song('a'), {}), /desktop app/);

  const audius = createAudioFetcher({
    catalog: { streamUrl: async () => 'https://api.audius.co/v1/tracks/1/stream' },
    mode: 'web',
    fetchImpl: async () => new Response(new Uint8Array(3), { headers: { 'content-type': 'audio/mpeg' } }),
  });
  assert.equal((await audius({ id: 'audius:1', provider: 'audius', title: 'A' }, {})).size, 3);
  await assert.rejects(audius({ id: 'radio:1', live: true, title: 'R' }, {}), /Live radio/);
});

function fakeAudio() {
  const el = new EventTarget();
  const attrs = {};
  Object.assign(el, {
    paused: true, ended: false, duration: 200, currentTime: 0, volume: 1, muted: false,
    error: null, readyState: 4, playbackRate: 1,
    getAttribute: (k) => attrs[k] ?? null,
    removeAttribute: (k) => { delete attrs[k]; },
    load() {},
    async play() { el.paused = false; el.dispatchEvent(new Event('play')); el.dispatchEvent(new Event('playing')); },
    pause() { el.paused = true; },
  });
  Object.defineProperty(el, 'src', {
    get: () => attrs.src,
    set(v) { attrs.src = v; el.currentTime = 0; el.error = null; },
  });
  return el;
}

test('player plays the downloaded copy first and streams only as fallback', async () => {
  const dl = manager();
  await dl.setProfile('p1');
  dl.enqueue([song('a')]);
  await until(() => dl.count === 1, 'downloaded');
  const streamed = [];
  const audio = fakeAudio();
  const none = () => {};
  const player = createPlayer({
    audio,
    queue: new Queue(),
    catalog: {
      streamUrl: async (t) => { streamed.push(t.id); return `https://stream/${t.id}`; },
      similar: async () => [],
    },
    getStore: () => new Store(memoryStorage()),
    getSettings: () => DEFAULT_SETTINGS,
    getDownloads: () => dl,
    toast: none,
    hooks: { track: none, queue: none, state: none, time: none, recent: none, event: none },
  });
  player.play([song('a'), song('b')], 0, null);
  await settle();
  assert.match(audio.src, /^blob:/);
  assert.deepEqual(streamed, []); // no network resolve for the download

  // The copy fails: the same song streams instead of dying.
  audio.error = { code: 4 };
  audio.dispatchEvent(new Event('error'));
  await settle();
  assert.equal(audio.src, 'https://stream/ytmusic:a');
  assert.deepEqual(streamed, ['ytmusic:a']);

  player.next();
  await settle();
  assert.equal(audio.src, 'https://stream/ytmusic:b');
});

test('backup files never carry downloaded audio', async () => {
  const store = new Store(memoryStorage());
  store.toggleLike(song('a'));
  const backup = store.exportBackup();
  assert.doesNotMatch(backup, /blob:|bodyBase64|download/i);
  assert.match(backup, /Song a/);
});

test('rows carry a download button with honest states and a badge', async () => {
  const dl = manager();
  await dl.setProfile('p1');
  const ctx = { store: { isLiked: () => false }, downloads: dl, list: () => 'l1' };
  assert.match(trackRow(ctx, song('a'), 0, 'l1'), /data-act="download-track"/);
  const radio = { id: 'radio:1', live: true, title: 'Station', artist: 'Here', durationMs: null };
  assert.match(downloadButton(ctx, radio), /disabled[^>]*Live radio cannot be downloaded/);
  dl.enqueue([song('a')]);
  await until(() => dl.count === 1, 'downloaded');
  const row = trackRow(ctx, song('a'), 0, 'l1');
  assert.match(row, /dl-badge/);
  assert.match(row, /Downloaded\. Remove the download/);
});
