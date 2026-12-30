import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store, memoryStorage } from '../src/store.js';

const song = (id, extra = {}) => ({
  id, provider: 'itunes', title: `Song ${id}`, artist: 'Artist',
  streamUrl: 'https://example.com/preview.m4a', isPreview: true, ...extra,
});

test('like toggle persists across reload', () => {
  const storage = memoryStorage();
  const store = new Store(storage);
  assert.equal(store.toggleLike(song('itunes:1')), true);
  assert.equal(store.isLiked('itunes:1'), true);

  const reloaded = new Store(storage);
  assert.equal(reloaded.isLiked('itunes:1'), true);
  assert.equal(reloaded.likedTracks()[0].title, 'Song itunes:1');
  assert.equal(reloaded.toggleLike(song('itunes:1')), false);
  assert.equal(reloaded.likedTracks().length, 0);
});

test('playlists: create, add (dedup), rename, remove, delete', () => {
  const store = new Store(memoryStorage());
  const playlist = store.createPlaylist('  Gym Nova  ');
  assert.equal(playlist.name, 'Gym Nova');
  assert.equal(store.createPlaylist('   '), null);

  assert.equal(store.addToPlaylist(playlist.id, song('itunes:1')), true);
  assert.equal(store.addToPlaylist(playlist.id, song('itunes:1')), false); // duplicate
  assert.equal(store.addToPlaylist(playlist.id, song('itunes:2')), true);
  assert.equal(store.getPlaylist(playlist.id).tracks.length, 2);

  assert.equal(store.renamePlaylist(playlist.id, 'Gym Nova 2'), true);
  assert.equal(store.getPlaylist(playlist.id).name, 'Gym Nova 2');

  assert.equal(store.removeFromPlaylist(playlist.id, 'itunes:1'), true);
  assert.equal(store.getPlaylist(playlist.id).tracks.length, 1);

  assert.equal(store.deletePlaylist(playlist.id), true);
  assert.equal(store.getPlaylist(playlist.id), null);
});

test('recents are newest-first, deduped and capped', () => {
  const store = new Store(memoryStorage());
  for (let i = 0; i < 40; i++) store.addRecent(song(`itunes:${i}`));
  store.addRecent(song('itunes:5'));
  assert.equal(store.recents.length, 30);
  assert.equal(store.recents[0].id, 'itunes:5');
  assert.equal(store.recents.filter((t) => t.id === 'itunes:5').length, 1);
});

test('local tracks restore flagged needsReAdd without blob URLs', () => {
  const storage = memoryStorage();
  const store = new Store(storage);
  store.toggleLike({
    id: 'local:a.mp3:123:1', provider: 'local', title: 'A', artist: 'Me',
    streamUrl: 'blob:http://localhost/xyz', isPreview: false,
  });
  const reloaded = new Store(storage);
  const restored = reloaded.likedTracks()[0];
  assert.equal(restored.needsReAdd, true);
  assert.equal(restored.streamUrl, null);
});

test('corrupt storage does not brick the store', () => {
  const storage = memoryStorage();
  storage.setItem('beatnova.v1', '{not json');
  const store = new Store(storage);
  assert.equal(store.likedTracks().length, 0);
  assert.equal(store.toggleLike(song('itunes:9')), true);
});
