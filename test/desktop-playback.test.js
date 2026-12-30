// Desktop 30-second-preview regression: in Tauri, Innertube requests
// must reach the HTTP plugin with method + browser identity headers
// intact, and previews must be labeled when full songs are unreachable.
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeTauriRequest, ytmAvailability } from '../src/providers/youtube-music.js';
import { createCatalog } from '../src/catalog.js';
import { previewTag, trackRow } from '../src/ui/components.js';

test('desktop (tauri) env reports full songs available', () => {
  assert.equal(ytmAvailability('tauri').available, true);
  assert.equal(ytmAvailability('web').available, false);
});

test('normalizeTauriRequest unwraps Request + init, keeps method/body/headers', async () => {
  const request = new Request('https://www.youtube.com/youtubei/v1/search?prettyPrint=false', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{"context":{}}',
  });
  // youtubei.js HTTPClient shape: fetch(request, { body, headers }) — no method.
  const { url, init } = await normalizeTauriRequest(request, {
    body: '{"context":{"client":{}}}',
    headers: new Headers({
      'Content-Type': 'application/json',
      'X-Goog-Visitor-Id': 'visitor123',
      'User-Agent': 'com.google.ios.youtube/19.0',
      Cookie: 'PREF=tz=UTC',
    }),
  });
  assert.match(url, /youtubei\/v1\/search/);
  assert.equal(init.method, 'POST');
  assert.equal(init.body, '{"context":{"client":{}}}');
  assert.equal(init.headers['x-goog-visitor-id'], 'visitor123');
  // Caller-set identity wins; forbidden headers survive as plain object.
  assert.equal(init.headers['user-agent'], 'com.google.ios.youtube/19.0');
  assert.equal(init.headers.cookie, 'PREF=tz=UTC');
  assert.equal(init.headers.Origin, 'https://www.youtube.com');
});

test('normalizeTauriRequest adds browser identity for plain youtube calls', async () => {
  const { init } = await normalizeTauriRequest('https://www.youtube.com/sw.js_data', {
    headers: { Accept: '*/*' },
  });
  assert.equal(init.method, 'GET');
  assert.match(init.headers['User-Agent'], /Chrome\//);
  assert.equal(init.headers.Referer, 'https://www.youtube.com/');
});

test('catalog fullReachable drops while resting after a YTM failure', async () => {
  let now = 1000;
  const catalog = createCatalog({
    enabled: () => true,
    now: () => now,
    ytm: {
      availability: () => ({ available: true, mode: 'tauri' }),
      search: async () => { throw new Error('403 bot check'); },
    },
    itunes: { search: async () => [{ id: 'itunes:1', isPreview: true }] },
  });
  assert.equal(catalog.fullAvailable(), true);
  assert.equal(catalog.fullReachable(), true);
  const tracks = await catalog.songs('test');
  assert.equal(tracks[0].isPreview, true);
  // Still "available" in principle, but not reachable right now:
  // UI must label previews instead of promising full songs.
  assert.equal(catalog.fullAvailable(), true);
  assert.equal(catalog.fullReachable(), false);
  now += 3 * 60 * 1000;
  assert.equal(catalog.fullReachable(), true);
});

test('preview rows are labeled and timed 0:30 when full is unreachable', () => {
  const track = {
    id: 'itunes:1', title: 'Song', artist: 'Artist', album: 'Album',
    durationMs: 214000, isPreview: true, artwork: null,
  };
  const ctx = {
    catalog: { fullAvailable: () => true, fullReachable: () => false },
    store: { isLiked: () => false },
    list: () => 'list1',
  };
  assert.match(previewTag(ctx, track), /Preview/);
  const row = trackRow(ctx, track, 0, 'list1');
  assert.match(row, /0:30/);
  assert.doesNotMatch(row, /3:34/);
});
