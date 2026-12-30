# Beatnova desktop (Tauri)

Beatnova's desktop app is the same web frontend wrapped in a native window
with [Tauri v2](https://tauri.app). The scaffold lives in `src-tauri/`
(window config, bundle id `app.beatnova`, icon, minimal Rust shell).

> **Status:** the scaffold is committed and configured, but the desktop
> binary has **not been built or tested yet** (the machine that produced
> v0.1 had no Rust toolchain). First successful build + fixes are a great
> first contribution. The web version (`npm run dev`) is the tested path.

## Prerequisites

1. **Node.js 20+** (24 recommended) and npm.
2. **Rust** via [rustup](https://rustup.rs) — `rustc --version` should work.
3. Platform webview + build tools:
   - **Windows:** Microsoft Edge **WebView2** runtime (preinstalled on
     Windows 10/11 in most cases) and the **Visual Studio C++ Build Tools**
     ("Desktop development with C++" workload) for the Rust MSVC toolchain.
   - **macOS:** Xcode Command Line Tools (`xcode-select --install`).
   - **Linux:** `libwebkit2gtk-4.1-dev`, `libappindicator3-dev`,
     `librsvg2-dev`, `patchelf` (package names vary by distro — see the
     Tauri prerequisites page).

Full, always-current list: https://tauri.app/start/prerequisites/

## Run the desktop app in dev

```bash
npm install
npm run desktop
```

This starts Vite on `http://127.0.0.1:5173` and opens the Beatnova window.
Frontend changes hot-reload; Rust changes rebuild the shell.

## Build an installer

```bash
npm run desktop:build
```

Output lands in `src-tauri/target/release/bundle/` (`.msi`/`.exe` on
Windows, `.dmg` on macOS, `.AppImage`/`.deb` on Linux). First build
compiles Rust dependencies and takes a few minutes.

## Notes for contributors

- App identity: product name **Beatnova**, identifier **`app.beatnova`**
  (matches the brand pack; don't change it — OSes treat it as the app).
- Icon: `src-tauri/icons/icon.png` is the Wave Burst logo at 512×512.
  Generate the full icon set with `npx tauri icon assets/logo-512.png`
  before a release build.
- Native features (global media keys, Discord Rich Presence, file
  associations, local library scanning) belong in `src-tauri/src/main.rs`
  as Tauri commands, exposed to the frontend behind feature checks so the
  web build keeps working.
