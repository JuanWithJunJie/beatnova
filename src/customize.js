// Device settings: look and playback. Pure/testable; storage is injected.
//
// CSS contract (applySettings sets these on the root element):
//   --accent, --accent-2   fill color and its gradient partner
//   --accent-text          accent legible as text on the current theme
//   html[data-theme]       "dark" | "light" (already resolved from "system")
//   html[data-density]     "comfortable" | "compact"
//   html[data-sidebar]     "expanded" | "collapsed"
//   html[data-glow]        "on" | "off"  cover colors behind the app
//   html[data-motion]      "on" | "off"

export const SETTINGS_KEY = 'beatnova.settings.v1';

export const DEFAULT_SETTINGS = Object.freeze({
  accent: 'nova',
  theme: 'dark',
  density: 'comfortable',
  sidebarCollapsed: false,
  glow: true,
  motion: true,
  autoplay: true,
  fade: 0,
  speed: 1,
  country: 'us',
});

const accent = (name, fill, fill2, dark, light) => [name, Object.freeze({ accent: fill, accent2: fill2, dark, light })];
export const ACCENTS = Object.freeze(Object.fromEntries([
  accent('nova', '#ff2e88', '#ff7a1a', '#ff6ba9', '#c4105c'),
  accent('red', '#fa2d48', '#ff6b4a', '#ff7088', '#c8102e'),
  accent('orange', '#ff7a1a', '#ffb020', '#ffa25e', '#a84300'),
  accent('green', '#1ec96b', '#8edb3a', '#4ade80', '#0b7038'),
  accent('blue', '#3d8bff', '#38c6f4', '#7ab3ff', '#1257c4'),
  accent('pink', '#ef5da8', '#c77dff', '#ff8fc4', '#b01e6e'),
]));

export const FADE_STEPS = Object.freeze([0, 2, 4, 8]);
export const SPEED_STEPS = Object.freeze([0.75, 1, 1.25, 1.5]);

const oneOf = (value, options, fallback) => (options.includes(value) ? value : fallback);

// Merge untrusted input over the defaults, dropping anything invalid.
// Always returns a complete, safe settings object.
export function normalizeSettings(input) {
  const src = input && typeof input === 'object' ? input : {};
  const d = DEFAULT_SETTINGS;
  return {
    accent: Object.hasOwn(ACCENTS, src.accent) ? src.accent : d.accent,
    theme: oneOf(src.theme, ['dark', 'light', 'system'], d.theme),
    density: oneOf(src.density, ['comfortable', 'compact'], d.density),
    sidebarCollapsed: src.sidebarCollapsed === true,
    glow: src.glow !== false,
    motion: src.motion !== false,
    autoplay: src.autoplay !== false,
    fade: oneOf(src.fade, FADE_STEPS, d.fade),
    speed: oneOf(src.speed, SPEED_STEPS, d.speed),
    country: /^[a-z]{2}$/.test(src.country) ? src.country : d.country,
  };
}

export function loadSettings(storage) {
  try {
    return normalizeSettings(JSON.parse(storage?.getItem(SETTINGS_KEY) ?? 'null'));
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

export function resolveTheme(theme, prefersLight = false) {
  if (theme === 'system') return prefersLight ? 'light' : 'dark';
  return theme;
}

export function applySettings(settings, rootEl, { prefersLight = false } = {}) {
  const normalized = normalizeSettings(settings);
  if (!rootEl) return normalized;
  const theme = resolveTheme(normalized.theme, prefersLight);
  const color = ACCENTS[normalized.accent];
  Object.assign(rootEl.dataset, {
    theme,
    density: normalized.density,
    sidebar: normalized.sidebarCollapsed ? 'collapsed' : 'expanded',
    glow: normalized.glow ? 'on' : 'off',
    motion: normalized.motion ? 'on' : 'off',
  });
  rootEl.style.setProperty('--accent', color.accent);
  rootEl.style.setProperty('--accent-2', color.accent2);
  rootEl.style.setProperty('--accent-text', color[theme]);
  return normalized;
}
