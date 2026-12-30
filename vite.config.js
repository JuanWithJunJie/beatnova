import { defineConfig } from 'vite';

// Tauri expects a fixed dev port and ignores src-tauri changes.
//
// The dev-proxy middleware exists only for `npm run dev`: Innertube
// (YouTube Music) sends no CORS headers, so the dev server forwards
// those requests server-side with fetch. Deployed web builds have no
// proxy — the YouTube Music provider reports unavailable there and
// Beatnova falls back to previews + local files. Desktop uses Tauri's
// HTTP plugin instead.
//
// Routes are by HOST (see routeDevProxyUrl in
// src/providers/youtube-music.js): youtubei.js fetches session data,
// player id/script, and the Innertube API itself from www.youtube.com,
// so /yt-player carries far more than the player script.
function ytmDevProxy() {
  const routes = [
    ['/ytm-proxy', 'https://music.youtube.com'],
    ['/yt-player', 'https://www.youtube.com'],
    ['/yt-api', 'https://youtubei.googleapis.com'],
    ['/yt-suggest', 'https://suggestqueries-clients6.youtube.com'],
  ];
  // Hop-by-hop / browser-to-proxy headers that must not go upstream.
  const drop = new Set([
    'host', 'connection', 'content-length', 'accept-encoding',
    'sec-fetch-dest', 'sec-fetch-mode', 'sec-fetch-site', 'sec-fetch-user',
  ]);
  return {
    name: 'beatnova-ytm-dev-proxy',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const route = routes.find(
          ([prefix]) => req.url === prefix || req.url?.startsWith(`${prefix}/`),
        );
        if (!route) return next();
        const [prefix, target] = route;
        try {
          const chunks = [];
          for await (const chunk of req) chunks.push(chunk);
          const body = Buffer.concat(chunks);
          // Forward the caller's headers (X-Goog-Visitor-Id,
          // X-Youtube-Client-*, Content-Type, ...) — dropping them
          // breaks the Innertube session. Forbidden browser headers
          // arrive tunnelled as x-proxy-* (see youtube-music.js) and
          // are restored here.
          const headers = {};
          const tunnelled = {};
          for (const [name, value] of Object.entries(req.headers)) {
            if (value === undefined || drop.has(name)) continue;
            // Plain origin/referer/cookie here are the browser's
            // 127.0.0.1 values — never forward those upstream; only
            // the tunnelled x-proxy-* originals count.
            if (['origin', 'referer', 'cookie'].includes(name)) continue;
            if (name.startsWith('x-proxy-')) tunnelled[name.slice('x-proxy-'.length)] = value;
            else headers[name] = value;
          }
          Object.assign(headers, tunnelled); // tunnelled originals win
          headers.origin ??= target;
          headers.referer ??= `${target}/`;
          headers['user-agent'] ??= 'Beatnova dev proxy';
          const upstream = await fetch(`${target}${req.url.slice(prefix.length) || '/'}`, {
            method: req.method,
            headers,
            body: body.length ? body : undefined,
            redirect: 'follow',
            signal: AbortSignal.timeout(30000),
          });
          res.statusCode = upstream.status;
          // youtubei.js reads visitor data from response BODIES, not
          // headers, so no set-cookie forwarding is needed (and
          // YouTube cookies must not land on 127.0.0.1 anyway).
          res.setHeader('Content-Type', upstream.headers.get('content-type') ?? 'application/json');
          const cacheControl = upstream.headers.get('cache-control');
          if (cacheControl) res.setHeader('Cache-Control', cacheControl);
          res.end(Buffer.from(await upstream.arrayBuffer()));
        } catch (err) {
          res.statusCode = 502;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: `Beatnova dev proxy failed: ${err.message}` }));
        }
      });
    },
  };
}

export default defineConfig({
  clearScreen: false,
  plugins: [ytmDevProxy()],
  server: {
    port: 5173,
    strictPort: true,
    host: '127.0.0.1',
    watch: { ignored: ['**/src-tauri/**'] },
  },
  preview: { port: 4173, strictPort: true },
  build: { target: 'es2022', outDir: 'dist' },
});
