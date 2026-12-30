import { defineConfig } from 'vite';

// Tauri expects a fixed dev port and ignores src-tauri changes.
//
// The /ytm-proxy + /yt-player middleware exists only for `npm run dev`:
// Innertube (YouTube Music) sends no CORS headers, so the dev server
// forwards those requests server-side with fetch. Deployed web builds
// have no proxy — the YouTube Music provider reports unavailable there
// and Beatnova falls back to previews + local files. Desktop uses
// Tauri's HTTP plugin instead.
function ytmDevProxy() {
  const routes = [
    ['/ytm-proxy', 'https://music.youtube.com'],
    ['/yt-player', 'https://www.youtube.com'],
  ];
  return {
    name: 'beatnova-ytm-dev-proxy',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const route = routes.find(([prefix]) => req.url?.startsWith(`${prefix}/`));
        if (!route) return next();
        const [prefix, target] = route;
        try {
          const chunks = [];
          for await (const chunk of req) chunks.push(chunk);
          const body = Buffer.concat(chunks);
          const upstream = await fetch(`${target}${req.url.slice(prefix.length)}`, {
            method: req.method,
            headers: {
              'Content-Type': req.headers['content-type'] ?? 'application/json',
              Origin: 'https://music.youtube.com',
              Referer: 'https://music.youtube.com/',
              'User-Agent': req.headers['user-agent'] ?? 'Beatnova dev proxy',
            },
            body: body.length ? body : undefined,
            signal: AbortSignal.timeout(15000),
          });
          res.statusCode = upstream.status;
          res.setHeader('Content-Type', upstream.headers.get('content-type') ?? 'application/json');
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
