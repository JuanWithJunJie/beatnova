# Beatnova profiles and sign-in

Beatnova works immediately with a **profile on this device**: a name, a
color and a library in your browser's localStorage. No account, no server.
Each profile has its own library, and there is no password, so anyone who
uses this device can open any profile on it.

"Continue with Google" and "Continue with Discord" are real OAuth 2.0
flows, but they need **your own OAuth app client IDs**. Beatnova ships
no credentials and never will: a client ID belongs to whoever registers
the app. Until you add yours, those buttons are not shown.

## How it works

1. Clicking Continue with Google/Discord sends you to that provider's
   consent page (implicit flow, `response_type=token`).
2. The provider redirects back to Beatnova with an access token in the
   URL fragment. Beatnova reads it, immediately cleans the URL, and
   fetches your public profile:
   - Google: `https://www.googleapis.com/oauth2/v3/userinfo`
     (scopes `openid email profile`)
   - Discord: `https://discord.com/api/users/@me`
     (scopes `identify email`)
3. Your name, avatar and email become a profile on this device
   (`beatnova.profiles.v1`). The access token is used once and never
   stored. Nothing is sent to any Beatnova server — there isn't one.

## Setup (one time, ~5 minutes each)

Copy `.env.example` to `.env` in the project root, fill in the IDs,
restart `npm run dev`.

### Google

1. Go to <https://console.cloud.google.com/apis/credentials>.
2. Create a project (or pick one) → **Create credentials → OAuth client ID**.
3. Application type: **Web application**.
4. Authorized JavaScript origins: `http://127.0.0.1:5173`
   (and your deployed origin, if any).
5. Authorized redirect URIs: `http://127.0.0.1:5173/`
   (must match exactly, trailing slash included; add your deployed
   URL the same way).
6. Copy the **Client ID** into `.env` as `VITE_GOOGLE_CLIENT_ID=...`.
   No client secret is needed for this flow — never put one in `.env`
   files that ship to a browser.

### Discord

1. Go to <https://discord.com/developers/applications> → **New Application**.
2. Open **OAuth2** in the left sidebar.
3. Add redirect: `http://127.0.0.1:5173/`
   (and your deployed URL, exact match).
4. Copy the **Client ID** into `.env` as `VITE_DISCORD_CLIENT_ID=...`.

### Desktop (Tauri)

Device profiles work fully in the desktop app, offline, with no setup.

Google/Discord sign-in also works on desktop, with one extra step,
because the provider cannot redirect back into the app window:

1. Click **Continue with Google/Discord**. Sign-in opens in your
   system browser (if it does not, Beatnova shows the link to copy).
2. Approve as usual. The browser lands on `http://127.0.0.1:5173/`
   with the token in the address — the page itself may not load,
   that is fine, nothing needs to be listening there.
3. Copy the **whole address** from the browser's address bar, paste
   it into Beatnova's "Sign-in link" field, and click
   **Finish sign-in**. The state check still applies, and the token
   is used once to load your profile, then discarded.

For this the redirect URI `http://127.0.0.1:5173/` must be registered
in your Google/Discord app, exactly as in the setup above. The
client IDs reach the desktop build the same way as web: a local
`.env` for your own build, or the `VITE_GOOGLE_CLIENT_ID` /
`VITE_DISCORD_CLIENT_ID` repository variables for the GitHub Actions
build (Settings > Secrets and variables > Actions > Variables).
Without IDs, no sign-in buttons are shown — never a button that
cannot sign you in.

## Privacy notes

- The access token is discarded as soon as your profile has loaded.
- Beatnova requests the minimum scopes needed to show your name,
  avatar, and email. It cannot post, message, or read your library on
  either service.
- Revoke anytime: Google Account → Security → Third-party access;
  Discord → Settings → Authorized Apps.
