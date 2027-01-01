import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store, memoryStorage } from '../src/store.js';
import { Profiles, libraryKey } from '../src/profiles.js';
import { moveSavedData } from '../src/moved.js';
import { Queue } from '../src/player/queue.js';
import { saveSessionState, loadSessionState, sessionKey } from '../src/session.js';

const song = (id) => ({ id, provider: 'ytmusic', title: `Song ${id}`, artist: 'X', isPreview: false });

test('likes and playlists are there after signing out and in again', () => {
  const storage = memoryStorage();
  const profiles = new Profiles(storage);
  const me = profiles.add({ name: 'Sam' });
  const store = new Store(storage, libraryKey(me.id));
  store.toggleLike(song('a'));
  const list = store.createPlaylist('Night drive');
  store.addToPlaylist(list.id, song('b'));
  profiles.signOut();

  const later = new Profiles(storage);
  assert.equal(later.active, null);
  assert.equal(later.named('  sAm ').id, me.id);
  assert.equal(later.named('Someone'), null);
  assert.deepEqual(later.count(me.id), { songs: 1, playlists: 1, empty: false });
  later.select(me.id);
  const back = new Store(storage, libraryKey(later.activeId));
  assert.equal(back.isLiked('a'), true);
  assert.deepEqual(back.playlists[0].tracks.map((t) => t.id), ['b']);
});

test('a library can be copied to another profile, and stays in the first', () => {
  const storage = memoryStorage();
  const profiles = new Profiles(storage);
  const guest = profiles.add({ name: 'Guest' });
  const store = new Store(storage, libraryKey(guest.id));
  store.toggleLike(song('a'));
  store.createPlaylist('Mix');
  const other = profiles.add({ name: 'Other' });
  profiles.copyLibrary(guest.id, other.id);
  assert.deepEqual(profiles.count(other.id), { songs: 1, playlists: 1, empty: false });
  assert.equal(profiles.count(guest.id).songs, 1);
});

test('a second window is picked up instead of overwritten', () => {
  const storage = memoryStorage();
  const one = new Store(storage, 'k');
  const two = new Store(storage, 'k');
  one.toggleLike(song('a'));
  two.reload();
  two.toggleLike(song('b'));
  assert.deepEqual(new Store(storage, 'k').likedTracks().map((t) => t.id).sort(), ['a', 'b']);
});

test('a damaged library is kept aside, and a full device is reported', () => {
  const storage = memoryStorage();
  storage.setItem('k', '{"liked": [');
  const store = new Store(storage, 'k');
  assert.equal(store.isEmpty, true);
  store.toggleLike(song('a'));
  assert.equal(storage.getItem('k.damaged'), '{"liked": [');

  let told = 0;
  const full = { getItem: () => null, setItem() { throw new Error('full'); }, removeItem() {} };
  const stuck = new Store(full, 'k', { onProblem: () => { told += 1; } });
  stuck.toggleLike(song('a'));
  assert.equal(told, 1);
  assert.equal(stuck.save(), false);
  assert.equal(stuck.isLiked('a'), true);
});

test('playlist songs can be moved, and waiting saves are flushed', () => {
  const storage = memoryStorage();
  const store = new Store(storage, 'k');
  const { id } = store.createPlaylist('Mix');
  for (const x of ['a', 'b', 'c']) store.addToPlaylist(id, song(x));
  assert.equal(store.moveInPlaylist(id, 2, 0), true);
  assert.equal(store.moveInPlaylist(id, 0, 9), false);
  assert.deepEqual(new Store(storage, 'k').getPlaylist(id).tracks.map((t) => t.id), ['c', 'a', 'b']);
  store.setVolume(0.3);
  assert.equal(new Store(storage, 'k').volume, 0.8);
  store.flush();
  assert.equal(new Store(storage, 'k').volume, 0.3);
});

test('the queue, song and second come back, and leave with the profile', () => {
  const storage = memoryStorage();
  const profiles = new Profiles(storage);
  const key = sessionKey(profiles.add({ name: 'Sam' }).id);
  const queue = new Queue();
  queue.set(Array.from({ length: 400 }, (_, i) => song(String(i))), 250);
  queue.repeat = 'all';
  saveSessionState(storage, key, { queue, position: 61.8, source: { key: 'x', label: 'Mix' } });
  const back = loadSessionState(storage, key);
  assert.equal(back.tracks[back.index].id, '250');
  assert.equal(back.position, 61);
  assert.equal(back.repeat, 'all');
  assert.equal(back.source.label, 'Mix');
  assert.ok(back.tracks.length <= 200);
  assert.equal(back.tracks[back.index + 1].id, '251');

  storage.setItem(key, 'not json');
  assert.equal(loadSessionState(storage, key), null);
  profiles.remove(profiles.activeId);
  assert.equal(storage.getItem(key), null);
});

test('music saved under the old name moves to the new one, once', () => {
  const storage = memoryStorage();
  storage.setItem('beatnova.profiles.v1', JSON.stringify({ activeId: 'p1', profiles: [{ id: 'p1', name: 'Sam' }] }));
  storage.setItem('beatnova.library.p1', JSON.stringify({ liked: [song('a')], playlists: [{ id: 'l', name: 'Night drive', tracks: [song('b')] }] }));
  storage.setItem('beatnova.settings.v1', '{"theme":"light"}');
  storage.setItem('loptune.settings.v1', '{"theme":"dark"}');
  storage.setItem('something.else', 'x');
  assert.equal(moveSavedData(storage), 2);
  const profiles = new Profiles(storage);
  assert.equal(profiles.active.name, 'Sam');
  const store = new Store(storage, libraryKey('p1'));
  assert.equal(store.isLiked('a'), true);
  assert.equal(store.playlists[0].name, 'Night drive');
  assert.equal(storage.getItem('loptune.settings.v1'), '{"theme":"dark"}'); // the newer one stays
  assert.equal(storage.getItem('beatnova.library.p1'), null);
  assert.equal(storage.getItem('something.else'), 'x');
  assert.equal(moveSavedData(storage), 0);
});

test('moving on a device with no room keeps the music either way', () => {
  const storage = memoryStorage();
  storage.setItem('beatnova.library.p1', 'music');
  const { setItem } = storage;
  storage.setItem = (k, v) => { if (storage.length) throw new Error('full'); setItem(k, v); };
  assert.equal(moveSavedData(storage), 1);
  assert.equal(storage.getItem('loptune.library.p1'), 'music');

  const stuck = memoryStorage();
  stuck.setItem('beatnova.library.p1', 'music');
  const put = stuck.setItem;
  stuck.setItem = (k, v) => { if (k.startsWith('loptune.')) throw new Error('blocked'); put(k, v); };
  assert.equal(moveSavedData(stuck), 0);
  assert.equal(stuck.getItem('beatnova.library.p1'), 'music');
});

test('a backup made before the new name still opens', () => {
  const old = new Store(memoryStorage(), 'k');
  old.toggleLike(song('a'));
  const text = old.exportBackup().replace('loptune-library', 'beatnova-library');
  assert.notEqual(text, old.exportBackup());
  const store = new Store(memoryStorage(), 'k');
  store.importBackup(text);
  assert.equal(store.isLiked('a'), true);
});
