# Contributing to Loptune

Loptune is built to be extended. The fastest way in:

## 🎵 Add a provider (best first contribution)

Providers are how Loptune gets new catalogs. Implement the small interface
in [docs/providers.md](docs/providers.md), register it in
`src/providers/index.js`, add a parser test with a fixture, and open a PR.
Shipped: YouTube Music, Audius, and Radio Browser for live stations.
Wanted: SoundCloud, Jamendo, Subsonic/Jellyfin, Internet Archive.

## 🖥️ Make the desktop build real

The Tauri scaffold in `src-tauri/` is configured but not yet build-verified.
Build it on your OS ([docs/desktop.md](docs/desktop.md)), fix what breaks,
and report your platform in the PR.

## 🎨 UI & features

Lyrics, themes, translations (Arabic/French/English first), keyboard
shortcuts, listen-together — check the roadmap in the README and open an
issue before big work so efforts don't collide.

## Ground rules

- **Honest playback.** Full songs only. Never present a 30-second clip as a
  full song.
- **No dead buttons.** Every visible control must work, or not ship. Give it a
  `data-act` and add the action to `src/actions.js`; `test/actions.test.js`
  fails otherwise.
- **Keep the core light.** Vanilla JS + Vite, no native npm dependencies —
  `npm install` must work on a plain Windows machine without build tools.
- **Brand:** black, white and gray only, square and made of pixels, with Lop the
  bunny as the one character. The palette is at the top of `src/style.css`; don't
  invent new colors. Pixel type is for titles and buttons, never for small text.
- **Tests:** `npm test` must pass. New logic (queue, store, parsers) gets
  a unit test.
- **No secrets** in commits: no API keys, tokens, or personal data.

## Dev setup

```bash
npm install
npm run dev     # http://127.0.0.1:5173
npm test
npm run build
```

Node 20+ (24 recommended). That's the whole setup for the web app.
