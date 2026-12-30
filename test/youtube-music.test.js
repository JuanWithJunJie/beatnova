import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseMusicSearchResults,
  classifyYtmError,
  ytmAvailability,
  YtmUnavailableError,
  evaluatePlayerScript,
  routeDevProxyUrl,
} from '../src/providers/youtube-music.js';
import { mergeTracks, searchAll, providers, getProvider } from '../src/providers/index.js';

// Real-shape fixture mirroring youtubei.js MusicResponsiveListItem fields
// (id/title/artists/album/duration/thumbnails/item_type).
const searchFixture = {
  songs: {
    contents: [
      {
        id: 'kJQP7kiw5Fk',
        item_type: 'song',
        title: 'Despacito',
        artists: [{ name: 'Luis Fonsi' }, { name: 'Daddy Yankee' }],
        album: { name: 'Vida' },
        duration: { text: '4:42', seconds: 282 },
        thumbnails: [
          { url: 'https://i.ytimg.com/vi/kJQP7kiw5Fk/small.jpg', width: 60, height: 60 },
          { url: 'https://i.ytimg.com/vi/kJQP7kiw5Fk/big.jpg', width: 400, height: 400 },
        ],
      },
      { id: 'artistChannelId', item_type: 'artist', title: 'Luis Fonsi' }, // dropped
      { item_type: 'song', title: 'No id' }, // dropped
      {
        id: 'abc123',
        item_type: 'video',
        title: 'LM3ALLEM',
        authors: [{ name: 'Saad Lamjarred' }],
        duration: { text: '3:58', seconds: 238 },
        thumbnails: [],
      },
    ],
  },
};

test('YTM parser maps songs to full tracks, drops non-songs', () => {
  const tracks = parseMusicSearchResults(searchFixture);
  assert.equal(tracks.length, 2);
  const [first] = tracks;
  assert.equal(first.id, 'ytmusic:kJQP7kiw5Fk');
  assert.equal(first.provider, 'ytmusic');
  assert.equal(first.title, 'Despacito');
  assert.equal(first.artist, 'Luis Fonsi, Daddy Yankee');
  assert.equal(first.album, 'Vida');
  assert.equal(first.durationMs, 282000);
  assert.equal(first.isPreview, false);
  assert.equal(first.streamUrl, null); // resolved lazily, URLs expire
  assert.match(first.artwork, /big\.jpg/);
  assert.match(first.sourceUrl, /music\.youtube\.com\/watch\?v=kJQP7kiw5Fk/);
  assert.equal(tracks[1].artist, 'Saad Lamjarred');
  assert.equal(tracks[1].artwork, null);
});

test('YTM parser survives junk input', () => {
  assert.deepEqual(parseMusicSearchResults(null), []);
  assert.deepEqual(parseMusicSearchResults({}), []);
  assert.deepEqual(parseMusicSearchResults({ contents: 'nope' }), []);
});

test('error classification gives honest human messages', () => {
  assert.match(classifyYtmError(new Error('Request failed with status code 403')), /bot check/);
  assert.match(classifyYtmError(new Error('Sign in to confirm you are not a bot')), /bot check/);
  assert.match(classifyYtmError(new Error('This video is unavailable in your country')), /region/);
  assert.match(classifyYtmError(new TypeError('Failed to fetch')), /desktop app/);
  assert.match(classifyYtmError(new YtmUnavailableError('desktop only')), /desktop only/);
});

test('availability matrix: desktop/dev/node yes, deployed web no', () => {
  assert.equal(ytmAvailability('tauri').available, true);
  assert.equal(ytmAvailability('dev-proxy').available, true);
  assert.equal(ytmAvailability('node').available, true);
  const web = ytmAvailability('web');
  assert.equal(web.available, false);
  assert.match(web.reason, /desktop app/);
});

test('provider is registered first (primary) and resolvable', () => {
  assert.equal(providers[0].id, 'ytmusic');
  assert.equal(getProvider('ytmusic').name, 'YouTube Music');
  assert.equal(getProvider('itunes').isPreviewProvider, true);
});

test('merge: local > full > preview, preview dup of full track dropped', () => {
  const merged = mergeTracks([
    { id: 'itunes:1', provider: 'itunes', title: 'Despacito', artist: 'Luis Fonsi', isPreview: true },
    { id: 'ytmusic:x', provider: 'ytmusic', title: 'Despacito', artist: 'Luis Fonsi', isPreview: false },
    { id: 'local:1', provider: 'local', title: 'Mine', artist: 'Me', isPreview: false },
    { id: 'itunes:2', provider: 'itunes', title: 'Other', artist: 'Someone', isPreview: true },
    { id: 'ytmusic:x', provider: 'ytmusic', title: 'Despacito', artist: 'Luis Fonsi', isPreview: false },
  ]);
  assert.deepEqual(merged.map((t) => t.id), ['local:1', 'ytmusic:x', 'itunes:2']);
});

test('searchAll falls back when YTM fails (bot-block simulation)', async () => {
  const fakeYtm = {
    id: 'ytmusic',
    async search() { throw new Error('YouTube blocked this connection with a bot check'); },
  };
  const fakeItunes = {
    id: 'itunes',
    async search() {
      return [{ id: 'itunes:1', provider: 'itunes', title: 'Song', artist: 'A', isPreview: true }];
    },
  };
  const { tracks, errors } = await searchAll('song', { _providers: [fakeYtm, fakeItunes] });
  assert.equal(tracks.length, 1);
  assert.equal(tracks[0].provider, 'itunes');
  assert.equal(errors.length, 1);
  assert.equal(errors[0].provider, 'ytmusic');
  assert.match(errors[0].message, /bot check/);
});

test('evaluator shim runs extracted player script and returns {sig, n}', async () => {
  // Mirrors youtubei.js v18 output shape: exportedVars IIFE + appended
  // `return process(n, sp, s)` from Player.decipher.
  const output = `
    const exportedVars = (function() {
      function nsigFunction(url, sp, s) {
        const params = new URLSearchParams(new URL(url).search);
        return {
          get(key) {
            if (key === 'n') return encodeURIComponent(params.get('n').split('').reverse().join(''));
            if (key === sp) return encodeURIComponent(s.split('').reverse().join(''));
            return null;
          }
        };
      }
      return { nsigFunction };
    })();
    function process(n = "", sp = "", s = "") {
      const urlCtor = exportedVars.nsigFunction(
        "https://ytjs.googlevideo.com/videoplayback?n=" + encodeURIComponent(n), sp, s);
      const sigResult = urlCtor.get(sp);
      const nResult = urlCtor.get('n');
      return {
        sig: sigResult ? decodeURIComponent(sigResult) : undefined,
        n: nResult ? decodeURIComponent(nResult) : undefined
      };
    }
    return process("abc123", "sig", "xyz789");
  `;
  const result = await evaluatePlayerScript({ output, exported: ['nsigFunction'] });
  assert.deepEqual(result, { sig: '987zyx', n: '321cba' });
});

test('dev proxy routing is by host (player id regression)', () => {
  // youtubei.js Player.create: player id from www /iframe_api — the
  // old path-based routing sent this to music.youtube.com and the
  // browser failed with "Failed to get player id".
  assert.equal(routeDevProxyUrl('https://www.youtube.com/iframe_api'), '/yt-player/iframe_api');
  assert.equal(
    routeDevProxyUrl('https://www.youtube.com/s/player/abc123/player_es6.vflset/en_US/base.js'),
    '/yt-player/s/player/abc123/player_es6.vflset/en_US/base.js',
  );
  // Session + Innertube API also live on www, query string preserved.
  assert.equal(routeDevProxyUrl('https://www.youtube.com/sw.js_data'), '/yt-player/sw.js_data');
  assert.equal(
    routeDevProxyUrl('https://www.youtube.com/youtubei/v1/search?prettyPrint=false&alt=json'),
    '/yt-player/youtubei/v1/search?prettyPrint=false&alt=json',
  );
  assert.equal(
    routeDevProxyUrl('https://music.youtube.com/youtubei/v1/search?alt=json'),
    '/ytm-proxy/youtubei/v1/search?alt=json',
  );
  assert.equal(
    routeDevProxyUrl('https://youtubei.googleapis.com/youtubei/v1/search'),
    '/yt-api/youtubei/v1/search',
  );
  assert.equal(
    routeDevProxyUrl('https://suggestqueries-clients6.youtube.com/complete/search?q=x'),
    '/yt-suggest/complete/search?q=x',
  );
  // Media/artwork hosts play via <audio>/<img> — never proxied.
  assert.equal(routeDevProxyUrl('https://rr4---sn-x.googlevideo.com/videoplayback?n=1'), null);
  assert.equal(routeDevProxyUrl('https://i.ytimg.com/vi/abc/big.jpg'), null);
  assert.equal(routeDevProxyUrl('https://itunes.apple.com/search?term=x'), null);
  assert.equal(routeDevProxyUrl('not a url'), null);
});
