import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseLrc,
  parsePlainLyrics,
  fetchLrclibLyrics,
  activeLineIndex,
} from '../src/lyrics.js';

test('parseLrc parses timestamps, fractions, and sorts lines', () => {
  const lines = parseLrc([
    '[ti:Test Song]',
    '[ar:Test Artist]',
    '[00:12.50]second line',
    '[00:05.00]first line',
    '[01:02.345]third line',
    'no timestamp here',
  ].join('\n'));
  assert.deepEqual(lines, [
    { timeMs: 5000, text: 'first line' },
    { timeMs: 12500, text: 'second line' },
    { timeMs: 62345, text: 'third line' },
  ]);
});

test('parseLrc handles repeated timestamps, empty lines, and junk', () => {
  const lines = parseLrc('[00:10.00][00:20.00]chorus\n[00:15.00]\n[00:07]intro');
  assert.deepEqual(lines, [
    { timeMs: 7000, text: 'intro' },
    { timeMs: 10000, text: 'chorus' },
    { timeMs: 15000, text: '' },
    { timeMs: 20000, text: 'chorus' },
  ]);
  assert.deepEqual(parseLrc(''), []);
  assert.deepEqual(parseLrc(null), []);
  assert.deepEqual(parseLrc('plain text only'), []);
});

test('parsePlainLyrics returns trimmed non-empty lines', () => {
  assert.deepEqual(parsePlainLyrics('  hello \r\n\r\nworld\n\n'), ['hello', 'world']);
  assert.deepEqual(parsePlainLyrics(''), []);
  assert.deepEqual(parsePlainLyrics(null), []);
});

test('activeLineIndex finds the current line', () => {
  const lines = parseLrc('[00:05.00]a\n[00:10.00]b\n[00:20.00]c');
  assert.equal(activeLineIndex(lines, 0), -1);
  assert.equal(activeLineIndex(lines, 4999), -1);
  assert.equal(activeLineIndex(lines, 5000), 0);
  assert.equal(activeLineIndex(lines, 15000), 1);
  assert.equal(activeLineIndex(lines, 999999), 2);
  assert.equal(activeLineIndex([], 5000), -1);
  assert.equal(activeLineIndex(lines, NaN), -1);
});

const okJson = (body) => ({ ok: true, status: 200, json: async () => body });
const notFound = () => ({ ok: false, status: 404, json: async () => ({}) });

test('fetchLrclibLyrics returns synced + plain from /api/get', async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    return okJson({
      trackName: 'Song', artistName: 'Artist', duration: 213,
      syncedLyrics: '[00:01.00]hello\n[00:03.00]world',
      plainLyrics: 'hello\nworld',
    });
  };
  const result = await fetchLrclibLyrics(
    { title: 'Song', artist: 'Artist', durationMs: 213000 }, fetchImpl,
  );
  assert.equal(result.source, 'lrclib');
  assert.deepEqual(result.synced, [
    { timeMs: 1000, text: 'hello' },
    { timeMs: 3000, text: 'world' },
  ]);
  assert.equal(result.plain, 'hello\nworld');

  const url = new URL(calls[0]);
  assert.equal(url.origin + url.pathname, 'https://lrclib.net/api/get');
  assert.equal(url.searchParams.get('track_name'), 'Song');
  assert.equal(url.searchParams.get('artist_name'), 'Artist');
  assert.equal(url.searchParams.get('duration'), '213');
});

test('fetchLrclibLyrics falls back to /api/search on 404 and picks best match', async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    if (url.includes('/api/get')) return notFound();
    return okJson([
      { trackName: 'Song (Live)', artistName: 'Artist', duration: 400, plainLyrics: 'live version' },
      {
        trackName: 'Song', artistName: 'Artist', duration: 214,
        syncedLyrics: '[00:02.00]studio line', plainLyrics: 'studio line',
      },
    ]);
  };
  const result = await fetchLrclibLyrics(
    { title: 'Song', artist: 'Artist', durationMs: 213400 }, fetchImpl,
  );
  assert.deepEqual(result.synced, [{ timeMs: 2000, text: 'studio line' }]);
  assert.equal(new URL(calls[1]).pathname, '/api/search');
});

test('fetchLrclibLyrics returns null when LRCLIB has nothing', async () => {
  const fetchImpl = async (url) => (url.includes('/api/get') ? notFound() : okJson([]));
  assert.equal(
    await fetchLrclibLyrics({ title: 'Nope', artist: 'Nobody' }, fetchImpl),
    null,
  );
  // Missing title/artist never hits the network.
  let called = false;
  const spy = async () => { called = true; return notFound(); };
  assert.equal(await fetchLrclibLyrics({ title: '', artist: 'X' }, spy), null);
  assert.equal(called, false);
});

test('fetchLrclibLyrics derives plain from synced and flags instrumental', async () => {
  const syncedOnly = async () => okJson({ syncedLyrics: '[00:01.00]one\n[00:02.00]two' });
  const result = await fetchLrclibLyrics({ title: 'S', artist: 'A' }, syncedOnly);
  assert.equal(result.plain, 'one\ntwo');

  const instrumental = async () => okJson({ instrumental: true, syncedLyrics: null, plainLyrics: null });
  assert.deepEqual(
    await fetchLrclibLyrics({ title: 'S', artist: 'A' }, instrumental),
    { source: 'lrclib', synced: null, plain: null, instrumental: true },
  );
});

test('fetchLrclibLyrics throws on non-404 HTTP errors', async () => {
  const fetchImpl = async () => ({ ok: false, status: 500, json: async () => ({}) });
  await assert.rejects(
    fetchLrclibLyrics({ title: 'S', artist: 'A' }, fetchImpl),
    (err) => err.status === 500,
  );
});
