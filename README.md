# Beatnova

![Beatnova banner](assets/banner.svg)

**Feel the beat. Own the music.**

Beatnova is a free, open-source music player — desktop + web first, built
around a **provider plugin architecture**: the core is a fast, beautiful
player, and catalogs plug in as providers anyone can contribute.

No ads. No account. No subscription holding your library hostage.

> **v0.1 honest status:** the shipped streaming provider plays official
> **30-second previews** from the iTunes catalog (badged in the UI, never
> disguised as full songs). Your **own local files play in full** today.
> Full-song streaming providers (YouTube Music, SoundCloud, …) are the
> roadmap — and the main way to contribute.

<!-- TODO: replace with a real screenshot of the app once the first desktop build exists. -->

## Features

- 🎧 **Full player** — queue with reorder/remove, shuffle, repeat
  (off/all/one), seek, volume, play-next, keyboard shortcuts
  (`Space`, `←/→` seek, `↑/↓` volume, `N`/`P`, `Q` queue, `/` search),
  Media Session integration (OS media keys + lock-screen metadata)
- 🔎 **Search** across all providers at once, with honest preview badges
- 🏠 **Home rows** — Moroccan & Arabic, Trending Pop, Hip-Hop Heat,
  Chill Nova, plus your recently played
- ♥ **Liked songs & playlists** — create/rename/delete, persisted locally,
  no account needed
- ▤ **Local files** — drag & drop anywhere; full playback; files never
  leave your device
- 🔌 **Provider architecture** — add a catalog without touching core
  ([docs/providers.md](docs/providers.md))
- 🖥️ **Desktop via Tauri** — native window scaffold included
  ([docs/desktop.md](docs/desktop.md); first build verification wanted)
- 🌌 **Beatnova design** — deep-space dark theme, nova gradient
  (violet → magenta → orange → amber), Sora + Inter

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
npm test        # unit tests: queue, store, provider parsers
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
  style.css            Beatnova theme
  store.js             Liked / playlists / recents (localStorage)
  player/queue.js      Pure queue logic (shuffle/repeat/order) — unit-tested
  providers/
    index.js           Registry + search-all fan-out
    itunes.js          iTunes Search API — 30s previews, no key, CORS-open
    local.js           Your files — full playback via object URLs
src-tauri/             Desktop shell (Tauri v2)
test/                  node:test suites
docs/                  Provider guide, desktop guide
```

Stack choice: **Vite + vanilla JS**. The app is one screen with a player;
a framework would add weight without adding power, and vanilla keeps the
contributor door wide open. The testable logic (queue, store, parsers)
lives in framework-free modules.

### Why previews first?

A Metrolist-style full-song client needs the unofficial YouTube Music
(Innertube) API — powerful, but complex, fragile, and ToS-gray. Beatnova
doesn't fake it. v0.1 ships the player, the library, local files, and a
legal preview provider; full-song catalogs arrive as **providers**, where
each one's trade-offs are isolated and documented.

## Roadmap

- [ ] **YouTube Music provider** (Innertube) — full-song streaming
- [ ] SoundCloud + Jamendo providers
- [ ] Synced lyrics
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
