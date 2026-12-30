// OAuth client configuration.
//
// Client IDs are public identifiers (not secrets) for the implicit flow
// used by src/auth.js. They come from Vite env vars at build time:
//
//   VITE_GOOGLE_CLIENT_ID=...    (Google Cloud Console, OAuth web client)
//   VITE_DISCORD_CLIENT_ID=...   (Discord Developer Portal, application ID)
//
// In Node (tests) `import.meta.env` is undefined, so optional chaining
// yields nulls instead of throwing. In the Vite build it is replaced
// with the real env object. When a provider has no client ID the UI
// should hide/disable that sign-in button (guest sign-in always works).

function cleanId(value) {
  const id = typeof value === 'string' ? value.trim() : '';
  return id || null;
}

export const AUTH_CONFIG = Object.freeze({
  google: Object.freeze({ clientId: cleanId(import.meta.env?.VITE_GOOGLE_CLIENT_ID) }),
  discord: Object.freeze({ clientId: cleanId(import.meta.env?.VITE_DISCORD_CLIENT_ID) }),
});

// Accepts the AUTH_CONFIG shape ({ google: { clientId } }) and, for
// convenience in tests/callers, flat shapes ({ googleClientId } or
// { google: '<id>' }).
export function isProviderConfigured(config, provider) {
  if (!config || typeof provider !== 'string') return false;
  const entry = config[provider];
  if (typeof entry === 'string') return Boolean(cleanId(entry));
  if (entry && typeof entry === 'object') return Boolean(cleanId(entry.clientId));
  return Boolean(cleanId(config[`${provider}ClientId`]));
}
