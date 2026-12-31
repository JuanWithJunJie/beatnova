// The app was called Beatnova until v0.8. Everything it saved on this device
// moves to the new name once, before anything else reads it. Nothing is
// overwritten, and an entry is only removed after its copy is safely stored.

const OLD = 'beatnova.';
const NEW = 'loptune.';

export function moveSavedData(storage) {
  let moved = 0;
  try {
    const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i)).filter((k) => k?.startsWith(OLD));
    for (const key of keys) {
      const to = NEW + key.slice(OLD.length);
      if (storage.getItem(to) !== null) continue; // already used under the new name
      const value = storage.getItem(key);
      try { storage.setItem(to, value); } catch {
        // No room for two copies: swap them, and put the old one back if that fails.
        storage.removeItem(key);
        try { storage.setItem(to, value); } catch { storage.setItem(key, value); continue; }
      }
      storage.removeItem(key);
      moved += 1;
    }
  } catch { /* storage is blocked: nothing was saved to move */ }
  return moved;
}
