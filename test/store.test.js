import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store, memoryStorage, playlistArtwork } from '../src/store.js';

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

test('playlists: description + createdAt default, persist, and update', () => {
  const storage = memoryStorage();
  const store = new Store(storage);
  const before = Date.now();
  const plain = store.createPlaylist('Plain');
  assert.equal(plain.description, '');
  assert.equal(typeof plain.createdAt, 'number');
  assert.ok(plain.createdAt >= before && plain.createdAt <= Date.now());

  const described = store.createPlaylist('Chill', '  late night  ');
  assert.equal(described.description, 'late night');

  // Partial update: description only, then name only, then clear description.
  assert.equal(store.updatePlaylist(described.id, { description: 'even later' }), true);
  assert.equal(store.getPlaylist(described.id).name, 'Chill');
  assert.equal(store.getPlaylist(described.id).description, 'even later');
  assert.equal(store.updatePlaylist(described.id, { name: 'Chill 2' }), true);
  assert.equal(store.getPlaylist(described.id).description, 'even later');
  assert.equal(store.updatePlaylist(described.id, { description: '' }), true);
  assert.equal(store.getPlaylist(described.id).description, '');

  // Blank name rejects the whole patch; unknown id fails; rename still works.
  assert.equal(store.updatePlaylist(described.id, { name: '   ', description: 'nope' }), false);
  assert.equal(store.getPlaylist(described.id).name, 'Chill 2');
  assert.equal(store.getPlaylist(described.id).description, '');
  assert.equal(store.updatePlaylist('pl-missing', { name: 'X' }), false);
  assert.equal(store.renamePlaylist(described.id, 'Renamed'), true);
  assert.equal(store.renamePlaylist(described.id, '  '), false);

  const reloaded = new Store(storage);
  assert.equal(reloaded.getPlaylist(plain.id).description, '');
  assert.equal(reloaded.getPlaylist(plain.id).createdAt, plain.createdAt);
  assert.equal(reloaded.getPlaylist(described.id).name, 'Renamed');
  assert.equal(reloaded.getPlaylist(described.id).createdAt, described.createdAt);
});

test('load migrates old playlists missing description/createdAt', () => {
  const storage = memoryStorage();
  storage.setItem('beatnova.v1', JSON.stringify({
    liked: [],
    playlists: [{ id: 'pl-old', name: 'Old One', tracks: [song('itunes:1')] }],
    recents: [],
    volume: 0.5,
  }));
  const store = new Store(storage);
  const migrated = store.getPlaylist('pl-old');
  assert.equal(migrated.description, '');
  assert.equal(typeof migrated.createdAt, 'number');
  assert.equal(migrated.tracks.length, 1);

  // Migrated fields are written back on the next save and stay stable.
  assert.equal(store.renamePlaylist('pl-old', 'Old One'), true);
  const reloaded = new Store(storage);
  assert.equal(reloaded.getPlaylist('pl-old').description, '');
  assert.equal(reloaded.getPlaylist('pl-old').createdAt, migrated.createdAt);
});

test('followed artists: toggle, list, sanitize, persist', () => {
  const storage = memoryStorage();
  const store = new Store(storage);
  const artist = {
    id: 'UC123', name: '  Nova Artist  ',
    artwork: 'https://example.com/a.jpg', subscribers: '1.2M subscribers',
    extraField: 'dropped',
  };
  assert.equal(store.isFollowingArtist('UC123'), false);
  assert.equal(store.toggleFollowArtist(artist), true);
  assert.equal(store.isFollowingArtist('UC123'), true);
  assert.deepEqual(store.followedArtistList(), [{
    id: 'UC123', name: 'Nova Artist',
    artwork: 'https://example.com/a.jpg', subscribers: '1.2M subscribers',
  }]);

  // Numeric subscriber counts are kept; missing artwork/subscribers -> null.
  assert.equal(store.toggleFollowArtist({ id: 'UC456', name: 'Second', subscribers: 42000 }), true);
  assert.deepEqual(store.followedArtistList()[1], {
    id: 'UC456', name: 'Second', artwork: null, subscribers: 42000,
  });

  // Invalid artists cannot be followed.
  assert.equal(store.toggleFollowArtist(null), false);
  assert.equal(store.toggleFollowArtist({ name: 'No Id' }), false);
  assert.equal(store.followedArtistList().length, 2);

  const reloaded = new Store(storage);
  assert.equal(reloaded.isFollowingArtist('UC123'), true);
  assert.deepEqual(reloaded.followedArtistList().map((a) => a.id), ['UC123', 'UC456']);

  // Unfollow persists too.
  assert.equal(reloaded.toggleFollowArtist(artist), false);
  assert.equal(reloaded.isFollowingArtist('UC123'), false);
  const again = new Store(storage);
  assert.deepEqual(again.followedArtistList().map((a) => a.id), ['UC456']);
});

test('playlistArtwork: first available track artwork or null', () => {
  assert.equal(playlistArtwork(null), null);
  assert.equal(playlistArtwork(undefined), null);
  assert.equal(playlistArtwork({}), null);
  assert.equal(playlistArtwork({ tracks: [] }), null);
  assert.equal(playlistArtwork({ tracks: [{ artwork: null }, {}] }), null);
  assert.equal(
    playlistArtwork({ tracks: [{ artwork: 'a.jpg' }, { artwork: 'b.jpg' }] }),
    'a.jpg',
  );
  // First track has no art: fall through to the first track that does.
  assert.equal(
    playlistArtwork({ tracks: [{ artwork: null }, { artwork: 'b.jpg' }] }),
    'b.jpg',
  );
});
