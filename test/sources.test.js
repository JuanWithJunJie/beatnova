import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAudiusTrack } from '../src/providers/audius.js';
import { parseStation } from '../src/providers/radio.js';
import { createCatalog } from '../src/catalog.js';
import { createDeck } from '../src/player/deck.js';
import { createPlayer } from '../src/player/controller.js';
import { Queue } from '../src/player/queue.js';
import { Store, memoryStorage } from '../src/store.js';
import { DEFAULT_SETTINGS } from '../src/customize.js';
import { soundOf } from '../src/stats.js';
import { BUNNY, logo, pixels } from '../src/ui/logo.js';

test('Audius songs become tracks, unplayable ones are dropped', () => {
  const raw = { id: 'x1', title: ' Tune ', duration: 100, user: { id: 'u', name: 'Ann' } };
  const track = parseAudiusTrack(raw);
  assert.deepEqual([track.id, track.title, track.durationMs, track.artistId, track.isPreview], ['audius:x1', 'Tune', 100000, 'audius:u', false]);
  assert.equal(parseAudiusTrack({ ...raw, is_streamable: false }), null);
  assert.equal(parseAudiusTrack({ ...raw, access: { stream: false } }), null);
});

test('radio keeps only stations the app can play', () => {
  const raw = { stationuuid: 's', name: 'Jazz FM | 128k', url_resolved: 'https://r.example/live', country: 'The Netherlands', codec: 'MP3', bitrate: 128 };
  const station = parseStation(raw);
  assert.deepEqual([station.title, station.artist, station.live, station.note], ['Jazz FM', 'Netherlands', true, 'MP3 128 kbps']);
  assert.equal(parseStation({ ...raw, url_resolved: 'http://r.example/live' }), null);
  assert.equal(parseStation({ ...raw, hls: 1 }), null);
});

test('when the main source cannot answer, the backup does', async () => {
  const down = { availability: () => ({ available: false, reason: 'no' }) };
  const songs = [{ id: 'audius:1', provider: 'audius', title: 'A', artist: 'B' }];
  const backup = {
    search: async () => songs, searchGrouped: async () => ({ songs, artists: [], albums: [] }), trending: async () => songs,
    getStreamUrl: async (t) => `https://a/${t.id}`,
  };
  const catalog = createCatalog({ ytm: down, backup });
  assert.deepEqual((await catalog.search('a')).songs, songs);
  assert.deepEqual(await catalog.chart('us'), songs);
  assert.ok(JSON.stringify(await catalog.streamUrl(songs[0])).includes('https://a/audius:1'));
  await assert.rejects(createCatalog({ ytm: down }).search('a'));
  await assert.rejects(createCatalog({ ytm: down, backup: { ...backup, search: async () => [], searchGrouped: async () => ({ songs: [], artists: [], albums: [] }) } }).search('a'));
});

function fakeAudio() {
  const el = new EventTarget();
  const attrs = {};
  Object.assign(el, {
    paused: true, ended: false, duration: 200, currentTime: 0, volume: 1, muted: false, error: null, readyState: 4, playbackRate: 1,
    getAttribute: (k) => attrs[k] ?? null, removeAttribute: (k) => { delete attrs[k]; }, load() {},
    async play() { el.paused = false; el.dispatchEvent(new Event('play')); el.dispatchEvent(new Event('playing')); },
    pause() { el.paused = true; },
  });
  // Like the real thing, a new source starts at the beginning.
  Object.defineProperty(el, 'src', { get: () => attrs.src, set(v) { attrs.src = v; el.currentTime = 0; el.error = null; } });
  return el;
}

test('the deck switches elements and ignores the one that is not on', () => {
  const made = [];
  const deck = createDeck(() => { const a = fakeAudio(); made.push(a); return a; }, null);
  let heard = 0;
  deck.addEventListener('ended', () => { heard += 1; });
  deck.volume = 0.4;
  deck.use(true);
  assert.equal(made[1].volume, 0.4);
  assert.equal(made[1].crossOrigin, 'anonymous');
  made[0].dispatchEvent(new Event('ended'));
  assert.equal(heard, 0);
  made[1].dispatchEvent(new Event('ended'));
  assert.equal(heard, 1);
});

const settle = () => new Promise((r) => { setTimeout(r, 5); });

test('the player resumes at the saved second and after a dropped stream', async () => {
  const audio = fakeAudio();
  const queue = new Queue();
  queue.shuffle = true; // left over from another profile
  const store = new Store(memoryStorage());
  const tracks = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, provider: 'audius', title: id, artist: 'x', durationMs: 200000 }));
  const none = () => {};
  const player = createPlayer({
    audio, queue, catalog: { streamUrl: async (t) => `https://a/${t.id}`, similar: async () => [] },
    getStore: () => store, getSettings: () => DEFAULT_SETTINGS, toast: none, getEvents: () => null, events: null,
    hooks: { track: none, queue: none, state: none, time: none, loading: none },
  });
  player.prime(tracks, null, { index: 1, position: 61 });
  assert.equal(queue.current.id, 'b');
  assert.deepEqual(queue.upcoming().map((x) => x.track.id), ['a', 'b', 'c', 'd', 'e']);
  assert.equal(player.position(), 61);
  player.toggle();
  await settle();
  assert.equal(audio.src, 'https://a/b');
  assert.equal(audio.currentTime, 61);

  audio.currentTime = 90;
  audio.dispatchEvent(new Event('timeupdate'));
  audio.error = { code: 2 };
  audio.dispatchEvent(new Event('error'));
  await settle();
  assert.equal(audio.currentTime, 90);
  player.next();
  await settle();
  assert.equal(audio.currentTime, 0);
});

test('Your sound adds up what was heard', () => {
  const now = new Date(2026, 5, 15, 22).getTime();
  const track = { id: 'a', title: 'A', artist: 'X' };
  const events = [0, 1, 2, 60].flatMap((d) => [{ type: 'play_completed', at: now - d * 86400000, track, listenedMs: 60000 }]);
  events.push({ type: 'like', at: now, track });
  const month = soundOf(events, { now, days: 30 });
  assert.deepEqual([month.ms, month.finished, month.streak, month.peakHour, month.songs.length], [180000, 3, 3, 22, 1]);
  assert.equal(soundOf(events, { now, days: 0 }).finished, 4);
  assert.equal(soundOf([], { now }).peakHour, null);
});

test('the bunny is drawn on a clean grid', () => {
  for (const [pose, rows] of Object.entries(BUNNY)) {
    assert.ok(rows.length <= 16, pose);
    for (const row of rows) assert.match(row, /^[WGK.]{16}$/, pose);
  }
  for (const row of [...BUNNY.head, ...BUNNY.sit]) assert.equal([...row].reverse().join(''), row); // looks straight at you
  assert.equal(pixels(['.WW.'], 'W', { x: 1, y: 2, scale: 3 }), 'M4 2h6v3h-6z');
  assert.match(logo(32), /viewBox="0 0 16 16"/);
});
