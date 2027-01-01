// Apply Loptune's Android settings to the project that
// `npm run tauri android init` generates into src-tauri/gen/android.
// That folder is generated (and gitignored), so CI runs init, then
// this, then the build. Idempotent: safe to run twice. See
// docs/android.md.
import { readFileSync, writeFileSync } from "node:fs";

const root = "src-tauri/gen/android";

// SDK levels we actually install in CI; minSdk 24 (Android 7) and
// applicationId app.beatnova come from tauri.conf.json already.
const gradlePath = `${root}/app/build.gradle.kts`;
let gradle = readFileSync(gradlePath, "utf8");
gradle = gradle
  .replace(/compileSdk = \d+/, "compileSdk = 35")
  .replace(/targetSdk = \d+/, "targetSdk = 35");
writeFileSync(gradlePath, gradle);

// Permissions: network, keep playing with the screen off, media
// notification. No location, contacts, or files. Cleartext stays
// off in release (every provider is HTTPS); the template already
// sets usesCleartextTraffic=false outside debug.
const manifestPath = `${root}/app/src/main/AndroidManifest.xml`;
let manifest = readFileSync(manifestPath, "utf8");
const extra = [
  "android.permission.ACCESS_NETWORK_STATE",
  "android.permission.WAKE_LOCK",
  "android.permission.FOREGROUND_SERVICE",
  "android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK",
  "android.permission.POST_NOTIFICATIONS",
];
for (const permission of extra) {
  if (!manifest.includes(permission)) {
    manifest = manifest.replace(
      '<uses-permission android:name="android.permission.INTERNET" />',
      `<uses-permission android:name="android.permission.INTERNET" />\n    <uses-permission android:name="${permission}" />`,
    );
  }
}
writeFileSync(manifestPath, manifest);
console.log("Android project patched: SDK 35, media permissions");
