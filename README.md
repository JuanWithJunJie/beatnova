![Loptune](assets/banner.svg)

# Loptune

**Feel the beat. Own the music.**

A free, open-source music player in black, white and gray pixels, with a bunny
named Lop who hops to the music.

No ads. No tracking. No password. Pick a name and press play.

[Features](#features) · [Get started](#get-started) · [Desktop app](#desktop-app) · [Shortcuts](#keyboard-shortcuts) · [Privacy](#your-data-stays-with-you) · [Contribute](#contribute)

## Features

### Sing along

- **Karaoke.** Press `K` and Lop jumps from word to word as they are sung, with a
  count-in before the singing starts.
- **Synced lyrics.** Click a line to jump to it. If the timing is off, nudge it
  and the fix is remembered. Lyrics you have opened also work offline.
- **Lower vocals** on songs from Audius.

### Find something to play

- **Full songs only.** No 30-second previews anywhere.
- **Search, charts and genres**, from Moroccan and Raï to Afrobeats, French rap
  and jazz.
- **Independent artists** from Audius, next to your search results.
- **Live radio.** Stations from around the world, by style, country or name.
- **Offline downloads.** Download a song, album, playlist or your liked
  songs and they play with no network. Downloads stay inside Loptune on
  this device — never in your device files or downloads folder — and
  cannot be exported or shared. Remove them in Your library > Downloads
  to free the space. Live radio cannot be downloaded.

### Make it yours

- **Playlists** you can drag into order, liked songs, saved albums, followed
  artists and history.
- **Picks up where you left off:** the queue, the song and the second.
- **Your sound.** Your minutes, top songs, top artists and favorite hours.
- **Posters.** Save any song as a picture in big pixels.
- **Profiles**, so several people can share one device. Discord sign-in is
  optional.

### A proper player

- Queue you can reorder, shuffle, repeat, sleep timer, fades and speed.
- More songs from the same artist when your queue ends.
- Lop hops on the music bars on Home, runs along the song as it plays, and naps
  when you pause.
- Black theme, white theme, or match your device. Prefer covers in color?
  Settings > Appearance.
- Discord Rich Presence in the desktop app.

## Get started

You need [Node.js](https://nodejs.org) 20 or newer.

```bash
git clone https://github.com/whoszyx/loptune.git
cd loptune
npm install
npm run dev
```

Open http://127.0.0.1:5173, make a profile and press play.

### What plays where

| | Desktop app | `npm run dev` | Hosted website |
|---|---|---|---|
| YouTube Music | Yes | Yes | No |
| Audius | Yes | Yes | Yes |
| Live radio | Yes | Yes | Yes |
| Lyrics and karaoke | Yes | Yes | Yes |
| Downloads | Yes | Yes | Audius songs only |

Browsers block a hosted website from reaching YouTube Music, so there the app
uses Audius instead. YouTube can also refuse some connections, such as VPNs. If
a song will not play, Settings > Diagnostics shows why.

## Desktop app

The desktop app is built with [Tauri](https://tauri.app). With Rust installed:

```bash
npx tauri icon assets/logo.svg   # once, to make the icons
npm run desktop                  # run it
npm run desktop:build            # build an installer
```

GitHub can also build the Windows installer for you, with no Rust needed. Both
ways are explained in [docs/desktop.md](docs/desktop.md).

## Keyboard shortcuts

| Key | Does | Key | Does |
|---|---|---|---|
| `Space` | Play or pause | `K` | Karaoke |
| `N` | Next song | `Y` | Lyrics |
| `P` | Previous song | `F` | Full screen player |
| `Shift` + `→` | Forward 10 seconds | `Q` | Queue |
| `Shift` + `←` | Back 10 seconds | `L` | Like the song |
| `Shift` + `↑` | Volume up | `S` | Shuffle |
| `Shift` + `↓` | Volume down | `R` | Repeat |
| `M` | Mute | `T` | Black or white theme |
| `/` | Search | `?` | Show this list |

## Your data stays with you

There is no Loptune server. Your likes, playlists, history and queue are saved
on your device, separately for each profile, and they stay there when you sign
out.

There is no password either, so anyone using the same device can open any
profile on it. To move to another device, download a backup in Settings > Your
data and restore it on the other one. You can export or delete everything from
the same page. A backup holds your library lists, never downloaded songs:
downloads live only inside Loptune on the device that fetched them.

## Coming from Beatnova?

Loptune used to be called Beatnova. Your likes, playlists and settings move over
by themselves the first time you open it, and old backup files still work.

## Contribute

Built with Vite and vanilla JavaScript, no framework.

```bash
npm test         # run the tests
npm run build    # build the website into dist/
```

- [CONTRIBUTING.md](CONTRIBUTING.md): how to help, and the ground rules
- [docs/providers.md](docs/providers.md): add a new music source
- [docs/auth.md](docs/auth.md): profiles and Discord sign-in

### Ideas for later

- [ ] Arabic, French and English interface
- [ ] SoundCloud and Jamendo
- [ ] Listen-together rooms
- [ ] Mobile app

## Credits

Music from YouTube Music and [Audius](https://audius.co), radio from
[Radio Browser](https://www.radio-browser.info), lyrics from
[LRCLIB](https://lrclib.net). Type is set in
[Jersey 10](https://fonts.google.com/specimen/Jersey+10) and
[IBM Plex Sans](https://www.ibm.com/plex/).

Loptune is not affiliated with YouTube, Google, Audius or Spotify. The YouTube
Music source is unofficial, and using it this way may go against YouTube's
Terms of Service.

## License

[MIT](LICENSE) © zyx
