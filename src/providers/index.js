// Provider registry. Adding a provider = implementing the interface in
// docs/providers.md and registering it here. Core UI never talks to a
// specific service directly.

import { itunesProvider } from './itunes.js';
import { LocalProvider } from './local.js';

export const localProvider = new LocalProvider();

export const providers = [itunesProvider, localProvider];

export function getProvider(id) {
  return providers.find((p) => p.id === id) ?? null;
}

/** Search every provider; one failing provider never sinks the others. */
export async function searchAll(query, { signal } = {}) {
  const settled = await Promise.allSettled(
    providers.map((p) => p.search(query, { signal })),
  );
  const tracks = [];
  const errors = [];
  settled.forEach((result, i) => {
    if (result.status === 'fulfilled') tracks.push(...result.value);
    else if (result.reason?.name !== 'AbortError') {
      errors.push({ provider: providers[i].id, message: String(result.reason?.message ?? result.reason) });
    }
  });
  // Local matches first — they're full songs the user already owns.
  tracks.sort((a, b) => (a.provider === 'local' ? -1 : 0) - (b.provider === 'local' ? -1 : 0));
  return { tracks, errors };
}
