import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Profiles, libraryKey, PROFILES_KEY } from '../src/profiles.js';
import { Store, memoryStorage, LIBRARY_KEY } from '../src/store.js';
import { saveSession, makeGuestProfile, loadSession } from '../src/auth.js';

const song = (id) => ({ id, provider: 'itunes', title: id, artist: 'X', streamUrl: 'https://x/a.m4a', isPreview: true });

test('profiles: create, switch, sign out, reload', () => {
  const storage = memoryStorage();
  const profiles = new Profiles(storage);
  assert.equal(profiles.active, null);
  assert.equal(profiles.add({ name: '   ' }), null);
  const a = profiles.add({ name: ' Ana ' });
  const b = profiles.add({ name: 'Ben' });
  assert.equal(profiles.active.name, 'Ben');
  assert.notEqual(a.id, b.id);
  profiles.select(a.id);
  assert.equal(new Profiles(storage).active.name, 'Ana');
  profiles.signOut();
  const again = new Profiles(storage);
  assert.equal(again.active, null);
  assert.equal(again.list.length, 2);
  assert.equal(again.select('nope'), null);
});

test('each profile has its own library; deleting one removes only its own', () => {
  const storage = memoryStorage();
  const profiles = new Profiles(storage);
  const a = profiles.add({ name: 'A' });
  const b = profiles.add({ name: 'B' });
  new Store(storage, libraryKey(a.id)).toggleLike(song('itunes:1'));
  new Store(storage, libraryKey(b.id)).toggleLike(song('itunes:2'));
  assert.equal(profiles.remove(b.id), true);
  assert.equal(profiles.active, null);
  assert.equal(storage.getItem(libraryKey(b.id)), null);
  assert.equal(new Store(storage, libraryKey(a.id)).isLiked('itunes:1'), true);
});

test('upgrade from 0.5: the old session and library become the first profile', () => {
  const storage = memoryStorage();
  saveSession(storage, { profile: makeGuestProfile('Sam'), provider: 'guest' });
  new Store(storage, LIBRARY_KEY).toggleLike(song('itunes:7'));
  const profiles = new Profiles(storage);
  assert.equal(profiles.active.name, 'Sam');
  assert.equal(new Store(storage, libraryKey(profiles.activeId)).isLiked('itunes:7'), true);
  assert.equal(loadSession(storage), null);
  const second = profiles.add({ name: 'New' });
  assert.equal(new Store(storage, libraryKey(second.id)).liked.size, 0);
});

test('a returning Google or Discord user keeps their profile, and no token is stored', () => {
  const storage = memoryStorage();
  const profiles = new Profiles(storage);
  profiles.add({ id: 'google:1', name: 'Old', provider: 'google', color: '#2f9bff', accessToken: 'secret' });
  profiles.add({ id: 'google:1', name: 'New', provider: 'google' });
  assert.equal(profiles.list.length, 1);
  assert.equal(profiles.active.name, 'New');
  assert.equal(profiles.active.color, '#a3a3a3'); // old color mapped to a neutral shade
  assert.doesNotMatch(storage.getItem(PROFILES_KEY), /secret/);
});

test('corrupt profile data starts clean', () => {
  const storage = memoryStorage();
  storage.setItem(PROFILES_KEY, '{nope');
  assert.deepEqual(new Profiles(storage).list, []);
});
