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
const VISITOR_KEY = 'beatnova.ytm.visitorData';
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

/** Dev-only probe route for googlevideo (audio itself is never proxied). */
export function routeMediaProbeUrl(url) {
  let parsed;
  try { parsed = new URL(url); } catch { return null; }
  if (!/(^|\.)googlevideo\.com$/.test(parsed.hostname)) return null;
  return `/yt-media/${parsed.hostname}${parsed.pathname}${parsed.search}`;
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
async function getInnertube(mode, { fresh = false, visitorData = null } = {}) {
  if (fresh) innertubePromise = null;
  if (!innertubePromise) {
    innertubePromise = (async () => {
      const { Innertube, Platform } = await import('youtubei.js');
      Platform.shim.eval = evaluatePlayerScript;
      const yt = await Innertube.create({
        fetch: await makeFetch(mode),
        lang: 'en',
        ...(visitorData ? { visitor_data: visitorData } : {}),
      });
      // Persist the session's real visitorData (Metrolist/InnerTubeX
      // treat it as load-bearing: without it /player answers
      // LOGIN_REQUIRED for many tracks).
      storeVisitorData(yt.session?.context?.client?.visitorData);
      return yt;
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


// ---------------------------------------------------------------------------
// Metrolist-style stream resolution (behavior reference only; no GPL code).
//
// What Metrolist/InnerTubeX and similar players do, and what we now match:
// 1. visitorData is load-bearing. Fetch it once from /sw.js_data, persist
//    it, and send it in context.client.visitorData + X-Goog-Visitor-Id on
//    every /player request. Without it many tracks answer LOGIN_REQUIRED.
// 2. Lead with tokenless clients that never emit an n-signature, so no
//    player-script deciphering is needed at all: VISIONOS first (full
//    adaptive audio), IOS_PRODUCER as backup (only muxed itag 18, 360p
//    MP4 with ~96 kbps AAC, but needs no PO token/session). ANDROID_VR
//    dropped to last: YouTube now wants a PO token for it, so its URLs
//    resolve fine and then 403 at the CDN.
// 3. A /player "OK" does not mean the URL plays (PO-token / bad-session
//    buckets 403 at googlevideo, sometimes after ~1 MB). Probe every
//    candidate URL with an open-ended Range request before handing it to
//    <audio>; on 403 fall through to the next client, and if the whole
//    chain is refused, replace the visitor session once and retry.
// Client definitions: VISIONOS from youtubei.js 18.3 Constants.CLIENTS;
// IOS_PRODUCER (absent from youtubei.js) from yt-dlp's public
// INNERTUBE_CLIENTS definition:
// https://github.com/yt-dlp/yt-dlp/commit/7940e14e3fdda9b6030053bc5800060e0e416ce1
// ---------------------------------------------------------------------------

export const STREAM_CLIENT_ORDER = [
  'VISIONOS', 'IOS_PRODUCER', 'WEB_REMIX', 'iOS', 'ANDROID', 'ANDROID_VR',
];

const DIRECT_CLIENTS = {
  VISIONOS: {
    clientName: 'VISIONOS', clientVersion: '1.02', clientId: '101',
    deviceMake: 'Apple', deviceModel: 'RealityDevice17,1',
    osName: 'visionOS', osVersion: '26.5.23O471',
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15',
  },
  IOS_PRODUCER: {
    clientName: 'IOS_PRODUCER', clientVersion: '0.147.945', clientId: '92',
    deviceMake: 'Apple', deviceModel: 'iPhone16,2',
    osName: 'iPhone', osVersion: '18.3.2.22D82',
    userAgent: 'com.google.ios.youtubeproducer/0.147.945 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)',
  },
};

let memoryVisitorData = null;

export function loadVisitorData(storage = globalThis.localStorage) {
  try {
    return storage?.getItem(VISITOR_KEY) || memoryVisitorData;
  } catch {
    return memoryVisitorData;
  }
}

export function storeVisitorData(value, storage = globalThis.localStorage) {
  if (!value || typeof value !== 'string') return;
  memoryVisitorData = value;
  try { storage?.setItem(VISITOR_KEY, value); } catch { /* memory only */ }
}

export function clearVisitorData(storage = globalThis.localStorage) {
  memoryVisitorData = null;
  try { storage?.removeItem(VISITOR_KEY); } catch { /* ignore */ }
}

/** Extract visitorData (device_info[13]) from a /sw.js_data body. */
export function parseSwJsVisitorData(text) {
  if (!text?.startsWith(")]}'")) return null;
  try {
    const data = JSON.parse(text.substring(5));
    const deviceInfo = data?.[0]?.[2]?.[0]?.[0];
    return typeof deviceInfo?.[13] === 'string' ? deviceInfo[13] : null;
  } catch {
    return null;
  }
}

async function fetchVisitorData(fetchImpl) {
  const res = await withTimeout(fetchImpl('https://www.youtube.com/sw.js_data', {
    headers: {
      Accept: '*/*',
      'Accept-Language': 'en-US',
      Referer: 'https://www.youtube.com/sw.js',
      'User-Agent': DIRECT_CLIENTS.VISIONOS.userAgent,
    },
  }), 20000, 'YouTube visitor session');
  if (!res.ok) throw new Error(`visitor session HTTP ${res.status}`);
  const visitorData = parseSwJsVisitorData(await res.text());
  if (!visitorData) throw new Error('visitor session missing visitorData');
  storeVisitorData(visitorData);
  return visitorData;
}

async function ensureVisitorData(fetchImpl, { refresh = false } = {}) {
  if (!refresh) {
    const stored = loadVisitorData();
    if (stored) return stored;
  } else {
    clearVisitorData();
  }
  return fetchVisitorData(fetchImpl);
}

/** Direct InnerTube /player request for a tokenless client. Exported for tests. */
export function buildPlayerRequest(clientName, videoId, visitorData) {
  const client = DIRECT_CLIENTS[clientName];
  if (!client) throw new Error(`Unknown direct client ${clientName}`);
  return {
    url: 'https://www.youtube.com/youtubei/v1/player?prettyPrint=false',
    init: {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-YouTube-Client-Name': client.clientId,
        'X-YouTube-Client-Version': client.clientVersion,
        ...(visitorData ? { 'X-Goog-Visitor-Id': visitorData } : {}),
        'User-Agent': client.userAgent,
        Origin: 'https://www.youtube.com',
        Referer: 'https://www.youtube.com/',
      },
      body: JSON.stringify({
        context: {
          client: {
            clientName: client.clientName,
            clientVersion: client.clientVersion,
            deviceMake: client.deviceMake,
            deviceModel: client.deviceModel,
            osName: client.osName,
            osVersion: client.osVersion,
            userAgent: client.userAgent,
            hl: 'en',
            gl: 'US',
            ...(visitorData ? { visitorData } : {}),
          },
        },
        videoId,
        playbackContext: {
          contentPlaybackContext: { html5Preference: 'HTML5_PREF_WANTS' },
        },
        racyCheckOk: true,
        contentCheckOk: true,
      }),
    },
  };
}

/**
 * Pick a direct-URL audio format from a raw /player response. Ciphered
 * formats are skipped (tokenless clients should not emit them); muxed
 * formats (IOS_PRODUCER itag 18) are accepted as the backup they are.
 * Exported for tests.
 */
export function pickDirectAudioFormat(playerResponse) {
  const status = playerResponse?.playabilityStatus?.status;
  if (status && status !== 'OK') {
    const reason = playerResponse.playabilityStatus.reason || status;
    const err = new Error(`${status}: ${reason}`);
    err.playabilityStatus = status;
    throw err;
  }
  const streaming = playerResponse?.streamingData ?? {};
  const formats = [...(streaming.adaptiveFormats ?? []), ...(streaming.formats ?? [])]
    .filter((f) => f?.url && !f.signatureCipher && !f.cipher);
  const audioOnly = formats.filter((f) => /^audio\//.test(f.mimeType ?? ''));
  const pool = audioOnly.length ? audioOnly : formats;
  pool.sort((a, b) => (b.bitrate ?? b.averageBitrate ?? 0) - (a.bitrate ?? a.averageBitrate ?? 0));
  const format = pool[0];
  if (!format) throw new Error('No direct audio format in player response');
  return {
    url: format.url,
    itag: format.itag ?? null,
    mimeType: format.mimeType ?? null,
    bitrate: format.bitrate ?? format.averageBitrate ?? null,
    muxed: audioOnly.length === 0,
  };
}

/**
 * Probe a googlevideo URL before handing it to <audio>. Open-ended
 * Range (bytes=0-): short ranges can pass even in a PO-token-blocked
 * session that 403s the rest of the file. Body is cancelled as soon as
 * headers land, so this stays cheap. Exported for tests.
 */
export async function probeStreamUrl(url, { fetchImpl, mode } = {}) {
  const target = mode === 'dev-proxy' ? routeMediaProbeUrl(url) ?? url : url;
  const doFetch = mode === 'dev-proxy' ? fetch : (fetchImpl ?? fetch);
  const res = await withTimeout(doFetch(target, {
    headers: { Range: 'bytes=0-' },
  }), 20000, 'Stream probe');
  try { await res.body?.cancel?.(); } catch { /* already closed */ }
  if (res.status === 200 || res.status === 206) return { ok: true, status: res.status };
  return { ok: false, status: res.status };
}

/**
 * Run stream candidates in order, probing each resolved URL and falling
 * through on failure. Candidates: [{ client, resolve(): {url, ...} }].
 * Exported for tests with mocked resolvers/probes.
 */
export async function resolveStreamCandidates(candidates, probe) {
  const failures = [];
  for (const { client, resolve } of candidates) {
    try {
      const result = await resolve();
      if (!result?.url) throw new Error('No playable audio format returned');
      const verdict = await probe(result.url);
      if (!verdict.ok) {
        const err = new Error(`CDN probe HTTP ${verdict.status} (URL resolved but not served — PO token / bad session)`);
        err.probeStatus = verdict.status;
        throw err;
      }
      console.info(`[Beatnova/YTM] ${client}: OK${result.itag ? ` itag ${result.itag}` : ''}${result.muxed ? ' (muxed)' : ''}, probe ${verdict.status}`);
      return { ...result, client };
    } catch (err) {
      console.info(`[Beatnova/YTM] ${client}: failed — ${err?.message ?? err}`);
      failures.push({ client, error: err });
    }
  }
  const summary = failures.map((f) => `${f.client}: ${f.error?.message ?? f.error}`).join(' | ');
  const err = new Error(`All stream clients failed (${summary})`);
  err.failures = failures;
  err.loginRequired = failures.some((f) => f.error?.playabilityStatus === 'LOGIN_REQUIRED'
    || /LOGIN_REQUIRED|sign in to confirm/i.test(String(f.error?.message ?? '')));
  err.probeRefused = failures.some((f) => f.error?.probeStatus === 403);
  err.definitive = failures.length > 0 && failures.every((f) =>
    ['UNPLAYABLE', 'ERROR'].includes(f.error?.playabilityStatus));
  throw err;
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

  // Set by getStreamUrl: { client, itag, muxed } of the winning client,
  // so scripts/ytm-live.mjs (and curious users) can see which path played.
  lastResolution: null,

  async getStreamUrl(track, { forceRefresh = false } = {}) {
    const videoId = String(track.id).replace(/^ytmusic:/, '');
    const cached = streamCache.get(videoId);
    if (!forceRefresh && cached && Date.now() - cached.at < STREAM_CACHE_MS) {
      this.lastResolution = cached.resolution ?? null;
      return cached.url;
    }
    const { available, mode, reason } = ytmAvailability();
    if (!available) throw new YtmUnavailableError(reason);
    const fetchImpl = await makeFetch(mode);
    const probe = (url) => probeStreamUrl(url, { fetchImpl, mode });

    const buildCandidates = (visitorData) => [
      // Tokenless, n-signature-free clients first (Metrolist order).
      ...Object.keys(DIRECT_CLIENTS).map((client) => ({
        client,
        resolve: async () => {
          const { url, init } = buildPlayerRequest(client, videoId, visitorData);
          const res = await withTimeout(fetchImpl(url, init), 20000, `${client} player request`);
          if (!res.ok) throw new Error(`${client} player HTTP ${res.status}`);
          return pickDirectAudioFormat(await res.json());
        },
      })),
      // Music client + decipher (Node-proven; browser decipher can throw
      // inside YouTube's player script, hence not first anymore).
      {
        client: 'WEB_REMIX',
        resolve: async () => {
          const yt = await withTimeout(
            getInnertube(mode, { visitorData }), 20000, 'YouTube Music connection');
          const info = await withTimeout(yt.music.getInfo(videoId), 20000, 'YouTube Music track lookup');
          assertPlayable(info);
          const format = info.chooseFormat({ type: 'audio', quality: 'best' });
          try {
            return { url: await format.decipher(yt.session.player), itag: format.itag ?? null };
          } catch (err) {
            if (format.url) return { url: format.url, itag: format.itag ?? null };
            throw err;
          }
        },
      },
      // Remaining youtubei.js clients; ANDROID_VR last (PO-token CDN 403s
      // are caught by the probe and fall through).
      ...['IOS', 'ANDROID', 'ANDROID_VR'].map((client) => ({
        client,
        resolve: async () => {
          const yt = await withTimeout(
            getInnertube(mode, { visitorData }), 20000, 'YouTube Music connection');
          const info = await withTimeout(
            yt.getBasicInfo(videoId, { client }), 20000, `YouTube Music track lookup (${client})`);
          assertPlayable(info);
          const format = info.chooseFormat({ type: 'audio', quality: 'best' });
          if (format.url && !format.signature_cipher && !format.cipher) {
            return { url: format.url, itag: format.itag ?? null };
          }
          try {
            return { url: await format.decipher(yt.session.player), itag: format.itag ?? null };
          } catch (err) {
            if (format.url) return { url: format.url, itag: format.itag ?? null };
            throw err;
          }
        },
      })),
    ];

    let visitorData = null;
    try {
      visitorData = await ensureVisitorData(fetchImpl);
    } catch (err) {
      console.info(`[Beatnova/YTM] visitor session: failed — ${err?.message ?? err} (continuing without)`);
    }

    for (let round = 0; round < 2; round++) {
      try {
        const result = await resolveStreamCandidates(buildCandidates(visitorData), probe);
        const resolution = { client: result.client, itag: result.itag ?? null, muxed: !!result.muxed };
        streamCache.set(videoId, { at: Date.now(), url: result.url, resolution });
        this.lastResolution = resolution;
        return result.url;
      } catch (err) {
        streamCache.delete(videoId);
        // Bad-session bucket: LOGIN_REQUIRED or CDN-refused URLs. Replace
        // the visitor session once and retry the whole chain (a cached bad
        // visitorData otherwise breaks playback permanently). Definitive
        // UNPLAYABLE/ERROR answers don't get a second round.
        const sessionProblem = err.loginRequired || err.probeRefused;
        if (round === 0 && sessionProblem && !err.definitive) {
          console.info('[Beatnova/YTM] session refused — refreshing visitorData and retrying once');
          try {
            visitorData = await ensureVisitorData(fetchImpl, { refresh: true });
            await getInnertube(mode, { fresh: true, visitorData }).catch(() => null);
            continue;
          } catch (refreshErr) {
            console.info(`[Beatnova/YTM] visitor refresh failed — ${refreshErr?.message ?? refreshErr}`);
          }
        }
        throw new Error(classifyYtmError(err));
      }
    }
    throw new Error(classifyYtmError(new Error('stream resolution exhausted')));
  },
};
