# Working on Loptune: a guide for AI agents

A free music player. Vite and vanilla JavaScript, no framework; Tauri v2 for
the desktop app. No server: everything is saved on the device.

- **The name:** the app was called Beatnova until v0.8.
- **More to read:** `README.md` (features, file map), `CONTRIBUTING.md`
  (rules), `docs/providers.md` (music sources), `docs/auth.md` (Discord
  sign-in), `docs/desktop.md` (Tauri).

## Commands

```bash
npm install
npm run dev            # http://127.0.0.1:5173
npm test               # must pass; no network needed
npm run build
npm run test:live      # real YouTube Music calls; can fail for network reasons
node scripts/logo.mjs  # redraw the icons from src/ui/logo.js
```

## Where things are

| To change | Go to |
|---|---|
| Colors, type, layout | `src/style.css` (tokens at the top) |
| Lop the bunny: her drawings | `src/ui/logo.js` |
| Lop the bunny: hopping, running, napping | `src/ui/bunny.js` (the karaoke jumps are in `src/app.js`) |
| Pixel icons | `src/ui/icons.js`, 12 by 12 squares drawn as text |
| The app's name | `src/brand.js`, plus `<title>` in `index.html` and `src-tauri/tauri.conf.json` |
| Logo | `src/ui/logo.js`, then `node scripts/logo.mjs` |
| Pages | `src/views/`: home, explore, collection (playlists, albums, artists), radio, sound, settings, auth |
| Sidebar, player bar, full screen, karaoke markup | `src/views/shell.js` |
| What a button, form or field does | `src/actions.js` |
| Routing, painting, saving, word-by-word following | `src/app.js` |
| Cards, rows, covers | `src/ui/components.js` |
| Menus, dialogs, toasts | `src/ui/overlays.js` |
| Playing, retry, resume, fades, sleep timer | `src/player/controller.js` |
| Queue order, shuffle, repeat | `src/player/queue.js` |
| Audio elements, lower vocals | `src/player/deck.js` |
| Finding music, and the fallback between sources | `src/catalog.js` |
| Sources | `src/providers/`: youtube-music, audius, radio |
| Lyrics, word timing, offline copies | `src/lyrics.js` |
| Offline downloads (queue, storage, binary fetch) | `src/downloads.js`, page in `src/views/downloads.js` |
| Likes, playlists, backup | `src/store.js` |
| Profiles | `src/profiles.js` |
| Queue and second you left off at | `src/session.js` |
| Listening log and stats | `src/events.js`, `src/stats.js` |
| Settings (theme, covers, spacing) | `src/customize.js` |

## What is saved (localStorage)

| Key | Holds |
|---|---|
| `loptune.profiles.v1` | The profiles and which one is active |
| `loptune.library.<profile>` | Likes, playlists, albums, artists, history |
| `loptune.session.<profile>` | Queue, song, second, shuffle, repeat |
| `loptune.events.<profile>` | Listening log |
| `loptune.settings.v1` | Device settings |
| `loptune.lyrics.v1` | Offline lyrics and timing fixes |

Downloads are not in localStorage: song audio and its metadata live in
IndexedDB (`loptune-downloads`, stores `meta` and `audio`), keyed by
profile + track, in the app's own storage only. They are never written
to the user's files or downloads folder, cannot be exported, and a
library backup excludes them. Deleting a profile or emptying the
library deletes its downloads. Desktop song bytes arrive through the
Rust `ytm_fetch_binary` command in Range chunks; web dev uses the
`/yt-media` proxy; Audius is fetched directly. Live radio is never
downloadable.

`src/moved.js` carries everything saved under the old `beatnova.` keys over to
these, once. If a key is ever renamed again, do the same, or people lose their
music. Signing out must not delete any of them.

## Rules the tests enforce

- Every `data-act` has an action in `src/actions.js`, and every action is used.
- Every icon in `src/ui/icons.js` is used somewhere.
- Only black, white and neutral gray in `src`. Even a color *name* in a
  comment fails `test/mono-theme.test.js`.
- The theme tokens in `src/style.css` match `test/mono-theme.test.js`. Change both.

## Rules to keep by hand

- **Look:** square boxes with notched corners (`.frame`), pixel type only for
  titles, buttons and lyrics, IBM Plex Sans for names and small text. Covers are
  gray unless the listener picks color. No dots, no soft shadows.
- The layout is the familiar one: library left, search on top, music in the
  middle, the song that is on at the right, player at the bottom. Keep it simple.
- Full songs only, no 30-second previews. No dead buttons. No emoji.
- No native npm dependencies and no secrets in the repo.
- Escape anything from outside with `esc()` before it goes into markup.
- Test with real mouse clicks, in both themes and at phone width.

## Easy to get wrong

- Audio from a host without CORS goes silent once it passes through Web Audio.
  That is why `deck.js` has two audio elements, and why lower vocals only
  works for Audius.
- YouTube Music works in the desktop app and `npm run dev`, not in a deployed
  web build. There the catalog falls back to Audius.
- Some word-timed lyrics are split into syllables; `joins()` in `src/lyrics.js`
  puts them back together.
- The version is in `package.json`, `package-lock.json`,
  `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`, `src-tauri/tauri.conf.json`
  and `src/views/settings.js`.

## Not done yet

- v0.8.1 (offline downloads) has not been built or run as a desktop app yet; downloads are verified by tests and in the browser, the Rust binary path only by a Windows-target `cargo xwin check`.
- The desktop identifier is still `app.beatnova` on purpose: it decides where
  Windows keeps the saved music.
- The name shown in Discord ("Listening to ...") is set in the Discord developer
  portal, not here.
- Android: `tauri android init` generates `src-tauri/gen/android/`,
  then `scripts/android-patch.mjs` applies SDK 35 + media
  permissions (minSdk 24, applicationId `app.beatnova`); the APK
  builds in GitHub
  Actions (`.github/workflows/android.yml`, debug-signed, arm64).
  See `docs/android.md`. iOS is not set up (needs macOS + signing).
- No sync between devices; a backup file moves a library. Sync needs a server.
