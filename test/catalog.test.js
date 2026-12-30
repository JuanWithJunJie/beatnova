import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCatalog, matchFull, interleave, GENRES, DEFAULT_SHELVES, getGenre } from '../src/catalog.js';
import { arrange } from '../src/views/collection.js';
import { favoriteArtists } from '../src/views/home.js';
import { Store, memoryStorage } from '../src/store.js';
import { Queue } from '../src/player/queue.js';

const preview = (title, artist, id = 'itunes:1') => ({ id, provider: 'itunes', title, artist, isPreview: true, streamUrl: 'https://p/a.m4a' });
const full = (title, artist, id = 'ytmusic:1') => ({ id, provider: 'ytmusic', title, artist, isPreview: false });

test('matchFull accepts the same song and refuses lookalikes', () => {
  const track = preview('Get Lucky (feat. Pharrell Williams)', 'Daft Punk, Pharrell Williams & Nile Rodgers');
  assert.equal(matchFull(track, [full('Other', 'Daft Punk', 'a'), full('Get Lucky', 'Daft Punk', 'b')]).id, 'b');
  assert.equal(matchFull(track, [full('Get Lucky', 'Karaoke Band')]), null);
  assert.equal(matchFull(track, [full('Get Lucky (Remix)', 'Daft Punk')]), null);
  assert.equal(matchFull(preview('Déjà Vu', 'Beyoncé'), [full('Deja Vu', 'Beyonce')])?.id, 'ytmusic:1');
  assert.equal(matchFull(preview('القمر ديالي', 'سعد لمجرد'), [full('القمر ديالي', 'سعد لمجرد')])?.id, 'ytmusic:1');
  assert.equal(matchFull(preview('Renegades', 'X Ambassadors'), [full('Renegades', 'X Ambassadors')])?.id, 'ytmusic:1');
  assert.equal(matchFull(track, null), null);
});

function fake({ available = true, results = [], fail = false } = {}) {
  const calls = { ytm: 0 };
  const ytm = {
    availability: () => ({ available }),
    search: async () => { calls.ytm += 1; if (fail) throw new Error('blocked'); return results; },
    getStreamUrl: async (t) => `full:${t.id}`,
    getArtistPage: async (id) => ({ from: 'ytm', id, topTracks: [] }),
  };
  const itunes = { search: async () => [preview('P', 'X')], getArtistPage: async (id) => ({ from: 'itunes', id, topTracks: [] }), getChart: async () => [] };
  return { calls, catalog: createCatalog({ ytm, itunes, enabled: () => true }) };
}

test('findFull looks a song up once; streamUrl then plays the full version', async () => {
  const { catalog, calls } = fake({ results: [full('Song', 'X')] });
  const track = preview('Song', 'X');
  const match = await catalog.findFull(track);
  await catalog.findFull(track);
  assert.equal(calls.ytm, 1);
  assert.equal(await catalog.streamUrl({ ...track, full: match }), 'full:ytmusic:1');
  assert.equal(await catalog.streamUrl(track), 'https://p/a.m4a');
});

test('without YouTube Music everything falls back to previews', async () => {
  const off = fake({ available: false, results: [full('Song', 'X')] });
  assert.equal(await off.catalog.findFull(preview('Song', 'X')), null);
  assert.equal(await off.catalog.streamUrl({ ...preview('Song', 'X'), full: full('Song', 'X') }), 'https://p/a.m4a');
  const blocked = fake({ fail: true });
  assert.equal((await blocked.catalog.songs('x'))[0].isPreview, true);
});

test('after a failure YouTube Music rests, then is tried again', async () => {
  let time = 0; let calls = 0; let mode = 'hang';
  const ytm = { availability: () => ({ available: true }), search: async () => { calls += 1; return mode === 'hang' ? new Promise(() => {}) : [full('Song', 'X')]; } };
  const catalog = createCatalog({ ytm, itunes: { search: async () => [preview('P', 'X')] }, enabled: () => true, now: () => time, limitMs: 20 });
  await assert.rejects(catalog.findFull(preview('Song', 'X')), /not answering/);
  assert.equal(await catalog.findFull(preview('Song', 'X')), null);
  assert.equal((await catalog.songs('x'))[0].isPreview, true);
  assert.equal(calls, 1);
  mode = 'ok'; time = 3 * 60 * 1000;
  assert.equal((await catalog.findFull(preview('Song', 'X'))).id, 'ytmusic:1');
});

test('artist ids go to the catalog they came from; unknown sources say so', async () => {
  const { catalog } = fake();
  assert.equal((await catalog.artist('itunes-artist:5')).from, 'itunes');
  assert.equal((await catalog.artist('UC123')).from, 'ytm');
  await assert.rejects(catalog.streamUrl({ id: 'gone:1', provider: 'gone' }), /no longer has/);
});

test('genres are unique and home defaults exist', () => {
  assert.equal(new Set(GENRES.map((g) => g.id)).size, GENRES.length);
  for (const id of DEFAULT_SHELVES) assert.ok(getGenre(id), id);
  for (const genre of GENRES) assert.equal('color' in genre, false, genre.id);
  assert.deepEqual(interleave([[{ id: 1 }, { id: 2 }], [{ id: 1 }, { id: 3 }], []]).map((t) => t.id), [1, 2, 3]);
});

test('list tools: filter and sort never change the source', () => {
  const tracks = [preview('b', 'Z', '1'), preview('A', 'y', '2'), preview('c', 'x', '3')];
  assert.deepEqual(arrange(tracks, { sort: 'title' }).map((t) => t.id), ['2', '1', '3']);
  assert.deepEqual(arrange(tracks, { filter: ' Y ' }).map((t) => t.id), ['2']);
  assert.deepEqual(tracks.map((t) => t.id), ['1', '2', '3']);
});

test('favorite artists come from repeat plays and likes', () => {
  const store = new Store(memoryStorage());
  store.addRecent(preview('1', 'Once', 'itunes:1'));
  store.addRecent(preview('2', 'Twice', 'itunes:2'));
  store.addRecent(preview('3', 'Twice', 'itunes:3'));
  store.toggleLike(preview('4', 'Liked', 'itunes:4'));
  assert.deepEqual(favoriteArtists(store).sort(), ['Liked', 'Twice']);
});

test('queue: patchCurrent keeps order, clearUpcoming keeps the current song', () => {
  const queue = new Queue();
  queue.set([{ id: 'a' }, { id: 'b' }, { id: 'c' }], 1);
  queue.patchCurrent({ full: true });
  assert.deepEqual(queue.current, { id: 'b', full: true });
  queue.clearUpcoming();
  assert.deepEqual(queue.upcoming().map((i) => i.track.id), ['b']);
});
