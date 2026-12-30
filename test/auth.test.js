import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AUTH_CONFIG, isProviderConfigured } from '../src/config/auth.js';
import {
  buildAuthUrl,
  parseAuthCallback,
  parseGoogleProfile,
  parseDiscordProfile,
  makeGuestProfile,
  makeState,
  loadSession,
  saveSession,
  clearSession,
  fetchProfile,
  SESSION_KEY,
} from '../src/auth.js';
import { memoryStorage } from '../src/store.js';

test('AUTH_CONFIG is null-safe in Node and isProviderConfigured checks ids', () => {
  assert.equal(AUTH_CONFIG.google.clientId, null);
  assert.equal(AUTH_CONFIG.discord.clientId, null);
  assert.equal(isProviderConfigured(AUTH_CONFIG, 'google'), false);
  assert.equal(isProviderConfigured({ google: { clientId: 'abc' } }, 'google'), true);
  assert.equal(isProviderConfigured({ google: { clientId: '  ' } }, 'google'), false);
  assert.equal(isProviderConfigured({ discordClientId: 'xyz' }, 'discord'), true);
  assert.equal(isProviderConfigured(null, 'google'), false);
  assert.equal(isProviderConfigured({ google: { clientId: 'abc' } }, 'spotify'), false);
});

test('buildAuthUrl builds Google and Discord implicit-flow URLs', () => {
  const google = new URL(buildAuthUrl('google', {
    clientId: 'g-id', redirectUri: 'http://localhost:5173/', state: 's1',
  }));
  assert.equal(google.origin + google.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(google.searchParams.get('client_id'), 'g-id');
  assert.equal(google.searchParams.get('redirect_uri'), 'http://localhost:5173/');
  assert.equal(google.searchParams.get('response_type'), 'token');
  assert.equal(google.searchParams.get('scope'), 'openid email profile');
  assert.equal(google.searchParams.get('state'), 's1');

  const discord = new URL(buildAuthUrl('discord', {
    clientId: 'd-id', redirectUri: 'https://example.com/cb',
  }));
  assert.equal(discord.origin + discord.pathname, 'https://discord.com/oauth2/authorize');
  assert.equal(discord.searchParams.get('response_type'), 'token');
  assert.equal(discord.searchParams.get('scope'), 'identify email');
  assert.equal(discord.searchParams.get('state'), null);

  assert.throws(() => buildAuthUrl('spotify', { clientId: 'x', redirectUri: 'y' }), /Unknown auth provider/);
  assert.throws(() => buildAuthUrl('google', { redirectUri: 'y' }), /clientId/);
  assert.throws(() => buildAuthUrl('google', { clientId: 'x' }), /redirectUri/);
});

test('parseAuthCallback reads fragment, full URL, errors, and junk', () => {
  assert.deepEqual(
    parseAuthCallback('#access_token=tok123&token_type=Bearer&state=abc'),
    { accessToken: 'tok123', state: 'abc', error: null },
  );
  assert.deepEqual(
    parseAuthCallback('http://localhost:5173/#access_token=tok&state=xyz'),
    { accessToken: 'tok', state: 'xyz', error: null },
  );
  assert.deepEqual(
    parseAuthCallback('#error=access_denied&state=abc'),
    { accessToken: null, state: 'abc', error: 'access_denied' },
  );
  assert.deepEqual(parseAuthCallback(''), { accessToken: null, state: null, error: null });
  assert.deepEqual(parseAuthCallback(null), { accessToken: null, state: null, error: null });
  assert.deepEqual(parseAuthCallback('http://localhost:5173/'), { accessToken: null, state: null, error: null });
});

test('profile parsers normalize Google and Discord payloads', () => {
  assert.deepEqual(
    parseGoogleProfile({ sub: '123', name: 'Zed', email: 'z@example.com', picture: 'https://img/p.png' }),
    { provider: 'google', id: '123', name: 'Zed', email: 'z@example.com', avatarUrl: 'https://img/p.png' },
  );
  assert.equal(parseGoogleProfile({ sub: '1', email: 'solo@example.com' }).name, 'solo');
  assert.equal(parseGoogleProfile({ name: 'No id' }), null);
  assert.equal(parseGoogleProfile(null), null);

  assert.deepEqual(
    parseDiscordProfile({ id: '42', username: 'zyx', global_name: 'Zix', email: 'z@example.com', avatar: 'abc123' }),
    {
      provider: 'discord', id: '42', name: 'Zix', email: 'z@example.com',
      avatarUrl: 'https://cdn.discordapp.com/avatars/42/abc123.png?size=128',
    },
  );
  // Animated avatars are GIFs; missing avatar/email become null.
  const animated = parseDiscordProfile({ id: '42', username: 'zyx', avatar: 'a_deadbeef' });
  assert.equal(animated.avatarUrl, 'https://cdn.discordapp.com/avatars/42/a_deadbeef.gif?size=128');
  assert.equal(animated.name, 'zyx');
  assert.equal(animated.email, null);
  assert.equal(parseDiscordProfile({ id: '42', username: 'zyx', avatar: null }).avatarUrl, null);
  assert.equal(parseDiscordProfile({ username: 'no-id' }), null);
});

test('makeGuestProfile trims and defaults', () => {
  assert.deepEqual(makeGuestProfile('  Nova Fan '), {
    provider: 'guest', id: 'guest', name: 'Nova Fan', email: null, avatarUrl: null,
  });
  assert.equal(makeGuestProfile('').name, 'Guest');
  assert.equal(makeGuestProfile().name, 'Guest');
});

test('makeState returns distinct non-empty strings', () => {
  const a = makeState();
  const b = makeState();
  assert.equal(typeof a, 'string');
  assert.ok(a.length >= 16);
  assert.notEqual(a, b);
});

test('session persistence round-trips, guest needs no token', () => {
  const storage = memoryStorage();
  assert.equal(loadSession(storage), null);

  const guest = makeGuestProfile('Nova');
  const saved = saveSession(storage, { profile: guest, provider: 'guest' });
  assert.equal(saved.provider, 'guest');
  assert.equal('accessToken' in saved, false);
  assert.equal(typeof saved.savedAt, 'number');

  const loaded = loadSession(storage);
  assert.deepEqual(loaded.profile, guest);
  assert.equal(loaded.provider, 'guest');

  const profile = parseGoogleProfile({ sub: '9', name: 'Zed' });
  saveSession(storage, { profile, provider: 'google', accessToken: 'tok' });
  assert.equal(loadSession(storage).accessToken, 'tok');

  clearSession(storage);
  assert.equal(loadSession(storage), null);
});

test('session persistence survives corrupt/invalid storage', () => {
  const storage = memoryStorage();
  storage.setItem(SESSION_KEY, '{not json');
  assert.equal(loadSession(storage), null);
  storage.setItem(SESSION_KEY, JSON.stringify({ provider: 'google' })); // no profile
  assert.equal(loadSession(storage), null);
  assert.equal(saveSession(storage, { provider: 'google' }), null);
  assert.equal(loadSession(null), null);
});

test('fetchProfile hits provider endpoints with Bearer token', async () => {
  const calls = [];
  const fetchImpl = async (url, opts) => {
    calls.push({ url, opts });
    return {
      ok: true,
      status: 200,
      json: async () => (url.includes('googleapis')
        ? { sub: '1', name: 'Zed', email: 'z@example.com' }
        : { id: '2', username: 'zyx', avatar: null }),
    };
  };

  const google = await fetchProfile('google', 'gtok', fetchImpl);
  assert.equal(google.provider, 'google');
  assert.equal(calls[0].url, 'https://www.googleapis.com/oauth2/v3/userinfo');
  assert.equal(calls[0].opts.headers.Authorization, 'Bearer gtok');

  const discord = await fetchProfile('discord', 'dtok', fetchImpl);
  assert.equal(discord.provider, 'discord');
  assert.equal(calls[1].url, 'https://discord.com/api/users/@me');
  assert.equal(calls[1].opts.headers.Authorization, 'Bearer dtok');
});

test('fetchProfile throws with status on HTTP errors', async () => {
  const fetchImpl = async () => ({ ok: false, status: 401, json: async () => ({}) });
  await assert.rejects(fetchProfile('google', 'bad', fetchImpl), (err) => err.status === 401);
  await assert.rejects(fetchProfile('google', '', fetchImpl), /accessToken/);
  await assert.rejects(fetchProfile('spotify', 'tok', fetchImpl), /Unknown auth provider/);
});
