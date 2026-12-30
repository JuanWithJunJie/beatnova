// YouTube Music provider — full-song streaming via the unofficial
// Innertube API (youtubei.js), anonymous only, no login/cookies.
//
// Honest status (verified 2026-12-30): from a datacenter IP, YouTube
// answers Innertube search with HTTP 403 (bot check). On a normal home
// connection it generally works anonymously, but YouTube can require a
// PO token / login at any time, and YouTube Music is region-restricted.
// Every failure here degrades to a clear message + iTunes fallback in
// search; it must never crash the app or spin forever.
//
// CORS matrix (why fetch is pluggable):
// - Tauri desktop: @tauri-apps/plugin-http fetch (Rust side, no CORS).
// - Web dev (Vite): requests rewritten to /ytm-proxy (see vite.config.js).
// - Deployed web: Innertube sends no CORS headers, so this provider
//   reports unavailable and Beatnova shows previews + local files.
// - Node (tests/scripts): direct fetch.
//
// ToS note: using YouTube Music through Innertube may violate YouTube's
// Terms of Service. Beatnova is not affiliated with YouTube or Google.
// This provider is isolated so it can be disabled or removed cleanly.

const ENABLED_KEY = 'beatnova.ytm.enabled';
const SEARCH_CACHE_MS = 5 * 60 * 1000;
const STREAM_CACHE_MS = 30 * 60 * 1000; // stream URLs expire; stay conservative

export class YtmUnavailableError extends Error {
  constructor(message) {
    super(message);
    this.name = 'YtmUnavailableError';
  }
}

function detectEnv() {
  if (typeof window === 'undefined') return 'node';
  if ('__TAURI_INTERNALS__' in window) return 'tauri';
  if (import.meta.env?.DEV) return 'dev-proxy';
  return 'web';
}

/** Where can this provider actually run? Exported for UI + tests. */
export function ytmAvailability(env = detectEnv()) {
  switch (env) {
    case 'tauri':
      return { available: true, mode: env, reason: 'Desktop app: direct connection, no CORS.' };
    case 'dev-proxy':
      return { available: true, mode: env, reason: 'Web dev: Innertube via Vite proxy.' };
    case 'node':
      return { available: true, mode: env, reason: 'Node: direct connection.' };
    default:
      return {
        available: false,
        mode: env,
        reason: 'Full songs via YouTube Music are available in the Beatnova desktop app — the web version shows previews and your local files.',
      };
  }
}

export function isYtmEnabled(storage = globalThis.localStorage) {
  try {
    return storage?.getItem(ENABLED_KEY) !== '0';
  } catch {
    return true;
  }
}

export function setYtmEnabled(enabled, storage = globalThis.localStorage) {
  try {
    storage?.setItem(ENABLED_KEY, enabled ? '1' : '0');
  } catch { /* private mode etc. — toggle just won't persist */ }
}

/** Turn raw Innertube/network failures into honest human messages. */
export function classifyYtmError(err) {
  if (/M_ID|decipher|player script/i.test(String(err?.message ?? err))) {
    return 'YouTube changed its player script and stream deciphering failed. Showing previews instead.';
  }
  const msg = String(err?.message ?? err ?? '');
  if (err instanceof YtmUnavailableError) return msg;
  if (/403|bot|sign in to confirm|not a bot/i.test(msg)) {
    return 'YouTube blocked this connection with a bot check — full songs may work on your home network or in the desktop app. Showing previews instead.';
  }
  if (/login|log in|sign in|age|private|unavailable in your country|region/i.test(msg)) {
    return 'YouTube Music refused this track anonymously (login, age, or region restriction). Showing previews instead.';
  }
  if (/failed to fetch|networkerror|cors|load failed/i.test(msg)) {
    return 'Could not reach YouTube Music from the browser (CORS/network). Full songs work in the desktop app; showing previews instead.';
  }
  if (/po.?token|attestation/i.test(msg)) {
    return 'YouTube is demanding a proof-of-origin token from this connection. Showing previews instead.';
  }
  return `YouTube Music provider failed: ${msg || 'unknown error'}. Showing previews instead.`;
}

function textOf(value) {
  if (!value) return '';
  if (typeof value === 'string') return value;
  return value.text ?? value.toString?.() ?? '';
}

/**
 * Map a youtubei.js music Search result (or a plain array of items) to
 * Beatnova Tracks. Pure + exported for unit tests with fixtures.
 */
export function parseMusicSearchResults(result, { limit = 30 } = {}) {
  let items = [];
  if (Array.isArray(result)) items = result;
  else if (result?.songs?.contents) items = result.songs.contents;
  else if (Array.isArray(result?.contents)) {
    for (const shelf of result.contents) {
      if (Array.isArray(shelf?.contents)) items.push(...shelf.contents);
    }
  }
  const tracks = [];
  for (const item of items) {
    const videoId = item?.id;
    const title = textOf(item?.title) || textOf(item?.name);
    if (!videoId || !title) continue;
    if (item.item_type && !['song', 'video', 'non_music_track'].includes(item.item_type)) continue;
    const artists = (item.artists ?? item.authors ?? [])
      .map((a) => a?.name)
      .filter(Boolean);
    const thumbs = item.thumbnails ?? item.thumbnail?.contents ?? [];
    const artwork = thumbs.length
      ? [...thumbs].sort((a, b) => (b.width ?? 0) - (a.width ?? 0))[0]?.url ?? null
      : null;
    tracks.push({
      id: `ytmusic:${videoId}`,
      provider: 'ytmusic',
      title,
      artist: artists.join(', ') || 'Unknown artist',
      album: item.album?.name ?? '',
      artwork,
      durationMs: item.duration?.seconds ? Math.round(item.duration.seconds * 1000) : null,
      streamUrl: null, // resolved lazily in getStreamUrl (URLs expire)
      isPreview: false,
      sourceUrl: `https://music.youtube.com/watch?v=${videoId}`,
    });
    if (tracks.length >= limit) break;
  }
  return tracks;
}

/**
 * Route a YouTube URL to its Vite dev proxy by HOST (see vite.config.js).
 * Returns the same-origin proxy path, or null if no proxy applies.
 * Exported for unit tests.
 *
 * Host routing matters: youtubei.js 18.3 fetches almost everything from
 * www.youtube.com — /sw.js_data and /youtubei/v1/config (session),
 * /iframe_api (player id) and /s/player/.../base.js (Player.create),
 * and /youtubei/v1/... for search/getInfo (HTTPClient PRODUCTION_1).
 * Only music.youtube.com URLs belong on /ytm-proxy. Routing by path
 * (the old /s/player check) sent /iframe_api to music.youtube.com,
 * which 404s there: "Failed to get player id" in the browser while
 * Node test:live passed. googlevideo/ytimg are deliberately NOT
 * proxied: audio plays via <audio> and artwork via <img>, neither
 * needs CORS, and proxying would break range streaming.
 */
export function routeDevProxyUrl(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase();
  let prefix = null;
  if (host === 'music.youtube.com') prefix = '/ytm-proxy';
  else if (host === 'suggestqueries-clients6.youtube.com') prefix = '/yt-suggest';
  else if (host === 'youtubei.googleapis.com') prefix = '/yt-api';
  else if (host === 'youtube.com' || host.endsWith('.youtube.com')) prefix = '/yt-player';
  if (!prefix) return null;
  return `${prefix}${parsed.pathname}${parsed.search}`;
}

// Headers browsers refuse to let fetch() set. youtubei.js sets several
// (Cookie + User-Agent + Referer on /sw.js_data, User-Agent on the
// player script); in Node they go out as-is, in the browser they would
// be silently stripped. Tunnel them to the dev proxy under x-proxy-*
// names; vite.config.js restores them on the upstream request.
const FORBIDDEN_HEADERS = ['cookie', 'user-agent', 'origin', 'referer'];

async function makeFetch(mode) {
  if (mode === 'tauri') {
    const { fetch: tauriFetch } = await import('@tauri-apps/plugin-http');
    return tauriFetch;
  }
  if (mode === 'dev-proxy') {
    return async (input, init) => {
      const url = typeof input === 'string' || input instanceof URL
        ? String(input)
        : input?.url ?? String(input);
      const proxied = routeDevProxyUrl(url);
      if (!proxied) return fetch(input, init);
      // HTTPClient passes a Request object plus an init without method;
      // rewriting to a string URL must carry method/body/headers over
      // from the Request or POSTs become body-less GETs.
      const headers = new Headers(init?.headers ?? input?.headers ?? undefined);
      for (const name of FORBIDDEN_HEADERS) {
        const value = headers.get(name);
        if (value) {
          headers.set(`x-proxy-${name}`, value);
          headers.delete(name);
        }
      }
      const { credentials: _dropped, ...restInit } = init ?? {};
      const method = init?.method ?? input?.method ?? 'GET';
      let body = init?.body ?? undefined;
      if (body === undefined && input?.clone && !['GET', 'HEAD'].includes(method)) {
        body = await input.clone().text().catch(() => undefined) || undefined;
      }
      return fetch(proxied, { ...restInit, method, headers, body });
    };
  }
  return (...args) => fetch(...args);
}

/**
 * JavaScript evaluator for youtubei.js deciphering (v18+).
 * youtubei.js ships no interpreter: Platform.shim.eval throws
 * "you must provide your own JavaScript evaluator" until we install one.
 * Documented pattern (ytjs.dev guide): the extracted player script in
 * data.output already ends with `return process(n, sp, s)` and yields
 * { sig, n }, so evaluating it as a function body is the whole job.
 * Works in browser, Tauri webview (CSP is null), and Node alike.
 * Exported for unit tests.
 */
export async function evaluatePlayerScript(data) {
  return new Function(data.output)();
}

let innertubePromise = null;
async function getInnertube(mode, { fresh = false } = {}) {
  if (fresh) innertubePromise = null;
  if (!innertubePromise) {
    innertubePromise = (async () => {
      const { Innertube, Platform } = await import('youtubei.js');
      Platform.shim.eval = evaluatePlayerScript;
      return Innertube.create({ fetch: await makeFetch(mode), lang: 'en' });
    })();
    // Don't cache a rejected session forever.
    innertubePromise.catch(() => { innertubePromise = null; });
  }
  return innertubePromise;
}

const searchCache = new Map();
const streamCache = new Map();

/** Never spin forever on a hung Innertube request. */
function withTimeout(promise, ms, label) {
  return Promise.race([
    promise,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error(`${label} timed out — check your connection`)), ms)),
  ]);
}

function assertPlayable(info) {
  const status = info.playability_status?.status;
  if (status && status !== 'OK') {
    throw new Error(info.playability_status?.reason || `Playability: ${status}`);
  }
}

export const youtubeMusicProvider = {
  id: 'ytmusic',
  name: 'YouTube Music',
  description: 'Full songs from the YouTube Music catalog (anonymous, unofficial).',
  isPreviewProvider: false,

  availability() {
    return ytmAvailability();
  },

  async search(query, { limit = 30, signal } = {}) {
    if (!isYtmEnabled()) return [];
    const { available, mode, reason } = ytmAvailability();
    if (!available) throw new YtmUnavailableError(reason);
    const cacheKey = `${query.trim().toLowerCase()}|${limit}`;
    const cached = searchCache.get(cacheKey);
    if (cached && Date.now() - cached.at < SEARCH_CACHE_MS) return cached.tracks;
    try {
      const yt = await withTimeout(getInnertube(mode), 20000, 'YouTube Music connection');
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const result = await withTimeout(yt.music.search(query, { type: 'song' }), 20000, 'YouTube Music search');
      const tracks = parseMusicSearchResults(result, { limit });
      searchCache.set(cacheKey, { at: Date.now(), tracks });
      return tracks;
    } catch (err) {
      if (err?.name === 'AbortError') throw err;
      throw new Error(classifyYtmError(err));
    }
  },

  async homeSection(seed, { limit = 18, signal } = {}) {
    return this.search(seed, { limit, signal });
  },

  async getStreamUrl(track, { forceRefresh = false } = {}) {
    const videoId = String(track.id).replace(/^ytmusic:/, '');
    const cached = streamCache.get(videoId);
    if (!forceRefresh && cached && Date.now() - cached.at < STREAM_CACHE_MS) return cached.url;
    const { available, mode, reason } = ytmAvailability();
    if (!available) throw new YtmUnavailableError(reason);

    // Browser decipher can throw inside YouTube's extracted player script
    // (observed: TypeError reading 'M_ID', v0.3.0 screenshot) even though
    // the same code works in Node. So: try music client + decipher first
    // (Node-proven), then clients that return direct format URLs with no
    // signature cipher to decipher, then the raw format URL as last resort.
    const attempts = [
      async (yt) => {
        const info = await withTimeout(yt.music.getInfo(videoId), 20000, 'YouTube Music track lookup');
        assertPlayable(info);
        const format = info.chooseFormat({ type: 'audio', quality: 'best' });
        try {
          return await format.decipher(yt.session.player);
        } catch (err) {
          if (format.url) return format.url; // untransformed n may throttle, still plays
          throw err;
        }
      },
      ...['ANDROID_VR', 'IOS', 'ANDROID'].map((client) => async (yt) => {
        const info = await withTimeout(
          yt.getBasicInfo(videoId, { client }), 20000, `YouTube Music track lookup (${client})`);
        assertPlayable(info);
        const format = info.chooseFormat({ type: 'audio', quality: 'best' });
        if (format.url && !format.signature_cipher && !format.cipher) return format.url;
        try {
          return await format.decipher(yt.session.player);
        } catch (err) {
          if (format.url) return format.url;
          throw err;
        }
      }),
    ];
    let lastErr;
    for (const fresh of [false, true]) { // one retry with a fresh session
      let yt;
      try {
        yt = await withTimeout(getInnertube(mode, { fresh }), 20000, 'YouTube Music connection');
      } catch (err) { lastErr = err; continue; }
      for (const attempt of attempts) {
        try {
          const url = await attempt(yt);
          if (!url) throw new Error('No playable audio format returned');
          streamCache.set(videoId, { at: Date.now(), url });
          return url;
        } catch (err) {
          lastErr = err;
          streamCache.delete(videoId);
        }
      }
    }
    throw new Error(classifyYtmError(lastErr));
  },
};
