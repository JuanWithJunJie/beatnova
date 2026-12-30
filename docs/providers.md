# Beatnova providers

Beatnova's core never talks to a music service directly. Everything goes
through **providers** — small modules that search a catalog and hand back
playable tracks. This is the main contribution surface: adding a provider
adds a whole catalog to Beatnova without touching the player, queue, or UI.

## The interface

A provider is a plain object (or class instance) with:

```js
export const myProvider = {
  id: 'myprovider',              // unique, lowercase, used in track ids
  name: 'My Provider',           // shown in the UI
  description: 'One honest line about what this plays.',
  isPreviewProvider: false,      // true if streams are short previews

  // Required: search the catalog. Return Track[] (see below).
  // Respect the AbortSignal so stale searches can be cancelled.
  async search(query, { limit = 30, signal } = {}) { /* ... */ },

  // Required: resolve a playable stream URL for a track.
  async getStreamUrl(track) { return track.streamUrl; },

  // Optional: curated home rows. Beatnova's home uses search seeds today.
  async homeSection(seed, { limit = 18, signal } = {}) { /* ... */ },
};
```

Register it in `src/providers/index.js`:

```js
import { myProvider } from './myprovider.js';
export const providers = [itunesProvider, localProvider, myProvider];
```

That's it. Search, queue, playlists, liked songs, and the player all work
with your tracks automatically.

## The Track shape

```js
{
  id: 'myprovider:12345',   // MUST be `${providerId}:${uniqueId}` — stable across sessions
  provider: 'myprovider',
  title: 'Song title',
  artist: 'Artist name',
  album: 'Album name',      // '' if unknown
  artwork: 'https://…/400x400.jpg', // or null — UI draws a gradient tile
  durationMs: 213000,       // full track length, or null if unknown
  streamUrl: 'https://…',   // playable URL, or null if resolved lazily
  isPreview: false,         // true → UI badges it "30s preview"
  sourceUrl: 'https://…'    // optional link back to the source
}
```

Rules that keep the app honest and robust:

- **Badge previews.** If your stream is a short preview, set `isPreview: true`.
  Never present a preview as a full song.
- **Stable ids.** Liked songs and playlists persist track metadata by id.
  If your ids change between sessions, users' libraries break.
- **Fail soft.** Throw on network errors; the registry catches per-provider
  failures so one dead provider never sinks search.
- **No keys in the repo.** If your provider needs an API key, read it from
  user settings / environment and document how users get their own.
- **Respect the source's terms.** Document any ToS caveats in your provider
  file header, like `src/providers/itunes.js` does.

## Shipped providers

| Provider | File | Plays | Notes |
|---|---|---|---|
| YouTube Music | `src/providers/youtube-music.js` | Full songs (anonymous) | Innertube via `youtubei.js`; see CORS matrix + ToS note below |
| iTunes Previews | `src/providers/itunes.js` | Official 30s previews | No key; endpoint sends `Access-Control-Allow-Origin: *`, so no proxy needed; fallback when YTM fails |
| Local Files | `src/providers/local.js` | User's own files, full | Drag & drop; object URLs; never uploaded |
| Internet Archive | `src/providers/archive.js` | Public audio items | No key; audio file URLs are resolved from item metadata |

Search merges all providers: local files first, then full songs, then
previews — and a preview is dropped when the same song exists in full.
One provider failing never sinks search; its error is shown honestly.

### YouTube Music provider + CORS matrix

Innertube endpoints send no CORS headers, so *where* Beatnova runs
decides how (or whether) this provider works:

| Runtime | How it connects | Full songs? |
|---|---|---|
| Tauri desktop | `@tauri-apps/plugin-http` fetch from Rust (scoped to YouTube hosts in `src-tauri/capabilities/default.json`) | ✅ intended path |
| Web dev (`npm run dev`) | Vite proxies `/ytm-proxy` + `/yt-player` (see `vite.config.js`) | ✅ for development |
| Deployed web | Browser fetch is CORS-blocked | ❌ provider reports unavailable; previews + local files |
| Node (`npm run test:live`) | Direct fetch | ✅ if the IP isn't bot-blocked |

Reality checks, verified 2026-12-30: from a datacenter IP, YouTube
answers Innertube search with **HTTP 403 (bot check)** — expect the same
on some VPNs. YouTube may demand a PO token or login at any time, and
YouTube Music is region-restricted. The provider is anonymous-only (no
login/cookie handling), caches searches (5 min) and stream URLs
(30 min, refetched once on playback error), times out hung requests,
and can be disabled with the sidebar toggle.

> **ToS note:** accessing YouTube Music via Innertube may violate
> YouTube's Terms of Service. Beatnova is not affiliated with, funded,
> authorized, or endorsed by YouTube or Google.

## Wanted providers (good first contributions)
- **SoundCloud** — public API / widget streams.
- **Jamendo / Free Music Archive** — fully legal full-song catalogs.
- **Subsonic / Jellyfin** — stream from your own home server.
- **Local library scanner** (desktop) — watch a folder, read ID3 tags.

Open an issue before starting a big provider so work doesn't collide.
