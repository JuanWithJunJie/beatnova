# Beatnova

![Beatnova banner](assets/banner.svg)

**Feel the beat. Own the music.**

Beatnova is a free, open-source music player — desktop + web first, built
around a **provider plugin architecture**: the core is a fast, beautiful
player, and catalogs plug in as providers anyone can contribute.

No ads. No subscription holding your library hostage. Sign in with Google,
Discord, or a guest profile — your library stays on your device either way.

> **v0.4 honest status:** the **YouTube Music provider plays full songs**
> (anonymous, unofficial Innertube) in the **desktop app** and in
> **web dev** (`npm run dev`, via a dev proxy). A deployed web build
> can't call Innertube (no CORS headers), so there Beatnova honestly
> falls back to badged **30-second iTunes previews** + your **local
> files in full**. YouTube can bot-block some IPs (datacenter/VPN) or
> demand login/PO token at any time — failures degrade to previews with
> a clear message, never a crash. Using YouTube Music this way may
> violate YouTube's Terms of Service; Beatnova is not affiliated with
> YouTube or Google. Details: [docs/providers.md](docs/providers.md).

<!-- TODO: replace with a real screenshot of the app once the first desktop build exists. -->

## Features

- **Glass redesign (v0.5)** — floating 220px sidebar, scrollable glass
  content and floating player with 14px gaps; home now-playing hero with
  a spinning vinyl (cover in the center), a 96-bar audio ring, and four
  background color blobs extracted from the current cover art (fallback
  palette when CORS blocks readback); Anybody/Figtree type, dark
  `#0B0814` / light `#E8E6F0` themes, mouse-follow panel light, cover
  tilt, custom inline SVG icons, reduced-motion support. The visualizer
  only connects an analyser for same-origin/local audio — cross-origin
  streams use simulated motion so playback can never be silenced
- **Sign in** — Continue with Google or Discord (your own OAuth client IDs,
  see [docs/auth.md](docs/auth.md)), or a guest/local profile that works
  immediately; session persists locally, logout/switch anytime
- **Full songs** via the YouTube Music provider (desktop + web dev),
  Metrolist-style stream chain, with a toggle to disable it
- **Accurate grouped search** — top-result artist, Artists / Songs / Albums;
  search a rapper by name, open their page, play top tracks and albums
- **Artist & album pages** — header artwork, subscribers, follow artist,
  albums/singles grids, full album tracklists that play in full
- **Trending** — YouTube Music explore/charts with curated fallback rows
- **Lyrics** — synced lines from LRCLIB highlighted as the song plays,
  YouTube Music lyrics as fallback, honest empty state
- **Playlists** — create with name + description, cover art from tracks,
  edit/delete, add/remove from any track menu, play/shuffle
- **Customize** — accent color, dark/light glass, glass transparency,
  density, collapsed sidebar; all persisted
- **Full player** — queue reorder/remove, shuffle, repeat, seek, volume,
  play-next, keyboard shortcuts, Media Session; auto-skip is capped,
  toasts never stack
- **Local files** — drag & drop anywhere or from the Local Files view;
  full playback; files never leave your device
- **Provider architecture** — add a catalog without touching core
  ([docs/providers.md](docs/providers.md))
- **Desktop via Tauri** — native window scaffold included
  ([docs/desktop.md](docs/desktop.md))

## Quick start (web)

Requires **Node.js 20+** (24 recommended). No native dependencies —
`npm install` works on a plain Windows machine.

```bash
git clone https://github.com/whoszyx/beatnova.git
cd beatnova
npm install
npm run dev
```

Open http://127.0.0.1:5173 — search something, press play, or drop your
own MP3s onto the window.

```bash
npm test        # unit tests: queue, store, provider parsers, fallback
npm run test:live  # live YouTube Music smoke test (network-dependent)
npm run build   # production build into dist/
```

## Desktop

```bash
npm install
npm run desktop        # dev window (needs Rust + platform webview)
npm run desktop:build  # installer
```

Prerequisites (Rust, WebView2 on Windows, …) and current status:
[docs/desktop.md](docs/desktop.md).

## How it works

```
src/
  app.js               UI + wiring (vanilla JS, no framework)
  style.css            Glass design tokens + Spotify-like layout
  store.js             Liked / playlists / recents / followed artists
  auth.js              Google/Discord OAuth + guest session (local)
  config/auth.js       OAuth client IDs from .env (docs/auth.md)
  customize.js         Accent/glass/theme/density settings
  lyrics.js            LRCLIB synced lyrics + LRC parsing
  player/queue.js      Pure queue logic (shuffle/repeat/order) — unit-tested
  providers/
    index.js           Registry + search-all fan-out + merge/dedupe
    youtube-music.js   YouTube Music (Innertube) — full songs, anonymous
    itunes.js          iTunes Search API — 30s previews, no key, CORS-open
    local.js           Your files — full playback via object URLs
src-tauri/             Desktop shell (Tauri v2)
test/                  node:test suites
docs/                  Provider, desktop, and auth guides
```

Stack choice: **Vite + vanilla JS**. The app is one screen with a player;
a framework would add weight without adding power, and vanilla keeps the
contributor door wide open. The testable logic (queue, store, parsers)
lives in framework-free modules.

### Why providers?

A Metrolist-style full-song client needs the unofficial YouTube Music
(Innertube) API — powerful, but fragile and ToS-gray. Beatnova isolates
that risk in a **provider**: if YouTube changes the rules tomorrow, the
player, library, local files, and preview provider keep working, and
the YTM provider can be fixed, disabled, or removed without touching
core. Same for every future catalog.

## Roadmap

- [x] **YouTube Music provider** (Innertube) — full-song streaming
      (desktop + web dev; verify on a home connection)
- [ ] SoundCloud + Jamendo providers
- [x] Synced lyrics (LRCLIB + YouTube Music fallback)
- [x] Artist/album pages, trending, grouped search
- [x] Google/Discord/guest sign-in (bring your own OAuth IDs)
- [ ] Downloads / offline cache
- [ ] Discord Rich Presence (desktop)
- [ ] Listen-together rooms
- [ ] Local library scanner with ID3 tags (desktop)
- [ ] Arabic / French / English UI
- [ ] Mobile (Tauri mobile or PWA)

## Contributing

The best first contribution is a **provider** — see
[docs/providers.md](docs/providers.md) and [CONTRIBUTING.md](CONTRIBUTING.md).
Desktop build verification on Windows/macOS/Linux is also very welcome.

## License

[MIT](LICENSE) © zyx

Beatnova is not affiliated with Apple, YouTube, Google, or Spotify.
iTunes previews are provided by Apple's public Search API.
