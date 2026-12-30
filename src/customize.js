// User customization settings: accent color, glass opacity, density,
// sidebar collapse, and theme. Pure/testable; storage is injected.
//
// CSS contract for the stylesheet (applySettings sets these on the
// root element, normally <html>):
//
//   --accent         accent color (buttons, active states, progress)
//   --accent-text    accent variant legible as small text on the theme bg
//   --glass-opacity  number 0.4–0.95; derive glass surfaces from it, e.g.
//                      --glass: color-mix(in srgb,
//                                 var(--glass-solid) calc(var(--glass-opacity) * 100%),
//                                 transparent);
//   html[data-theme="light"]      light theme overrides (default: "dark")
//   html[data-density="compact"]  tighter rows/padding (default: "comfortable")
//   html[data-sidebar="collapsed"] icon-only sidebar (default: "expanded")
//
// applySettings deliberately does NOT set --glass itself: an inline
// --glass would override the light theme's stylesheet value.

export const SETTINGS_KEY = 'beatnova.settings.v1';

export const DEFAULT_SETTINGS = Object.freeze({
  accent: 'red',
  glass: 0.72,
  density: 'comfortable',
  sidebarCollapsed: false,
  theme: 'dark',
});

// accent: fills/active states. accentText: same hue, lightened enough
// to read as small text on a dark background.
export const ACCENTS = Object.freeze({
  red: Object.freeze({ accent: '#fa2d48', accentText: '#ff6482' }),
  green: Object.freeze({ accent: '#19b85c', accentText: '#4ade80' }),
  blue: Object.freeze({ accent: '#2f7bff', accentText: '#7ab3ff' }),
  orange: Object.freeze({ accent: '#ff7a1a', accentText: '#ffa25e' }),
  pink: Object.freeze({ accent: '#e84393', accentText: '#ff7eb6' }),
});

export const GLASS_MIN = 0.4;
export const GLASS_MAX = 0.95;

// Merge untrusted input over the defaults, dropping/clamping anything
// invalid. Always returns a complete, safe settings object.
export function normalizeSettings(input) {
  const src = input && typeof input === 'object' ? input : {};
  const glass =
    typeof src.glass === 'number' && Number.isFinite(src.glass)
      ? Math.min(GLASS_MAX, Math.max(GLASS_MIN, src.glass))
      : DEFAULT_SETTINGS.glass;
  return {
    accent: Object.hasOwn(ACCENTS, src.accent) ? src.accent : DEFAULT_SETTINGS.accent,
    glass,
    density: src.density === 'compact' ? 'compact' : 'comfortable',
    sidebarCollapsed: src.sidebarCollapsed === true,
    theme: src.theme === 'light' ? 'light' : 'dark',
  };
}

export function loadSettings(storage) {
  try {
    const raw = storage?.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    return normalizeSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

// Persists the normalized settings and returns them (even if storage
// is full/blocked, so the caller can still apply them for this run).
export function saveSettings(storage, settings) {
  const normalized = normalizeSettings(settings);
  try {
    storage?.setItem(SETTINGS_KEY, JSON.stringify(normalized));
  } catch {
    // Keep running with the in-memory settings.
  }
  return normalized;
}

// Applies settings to a root element (document.documentElement in the
// app, a fake in tests) per the CSS contract above. Returns the
// normalized settings that were applied.
export function applySettings(settings, rootEl) {
  const normalized = normalizeSettings(settings);
  if (!rootEl) return normalized;
  const { accent, accentText } = ACCENTS[normalized.accent];

  const setData = (name, value) => {
    if (rootEl.dataset) rootEl.dataset[name] = value;
    else if (typeof rootEl.setAttribute === 'function') rootEl.setAttribute(`data-${name}`, value);
  };
  setData('theme', normalized.theme);
  setData('density', normalized.density);
  setData('sidebar', normalized.sidebarCollapsed ? 'collapsed' : 'expanded');

  if (typeof rootEl.style?.setProperty === 'function') {
    rootEl.style.setProperty('--accent', accent);
    rootEl.style.setProperty('--accent-text', accentText);
    rootEl.style.setProperty('--glass-opacity', String(normalized.glass));
  }
  return normalized;
}
