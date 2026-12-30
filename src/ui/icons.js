// Custom inline SVG icons: 24x24 grid, 1.75px stroke, rounded ends,
// currentColor. Transport controls are solid so they read at a glance.
// No emojis, unicode symbols, or icon fonts in the UI. Every icon here
// is used by a working control; remove it when its control goes.

const solid = (d) => `<path d="${d}" fill="currentColor"/>`;
const dot = (x, y, r = 1.4) => `<circle cx="${x}" cy="${y}" r="${r}" fill="currentColor" stroke="none"/>`;
const HEART = 'M12 20s-7.5-4.6-9.3-9C1.4 7.9 3.3 4.5 6.6 4.5c2 0 3.9 1.1 5.4 3 1.5-1.9 3.4-3 5.4-3 3.3 0 5.2 3.4 3.9 6.5C19.5 15.4 12 20 12 20Z';
const REPEAT = '<path d="M17 3.5 20.5 7 17 10.5"/><path d="M20.5 7H8a4.5 4.5 0 0 0-4.5 4.5V13"/><path d="m7 20.5-3.5-3.5L7 13.5"/><path d="M3.5 17H16a4.5 4.5 0 0 0 4.5-4.5V11"/>';

export const ICON_PATHS = Object.freeze({
  home: '<path d="M4 10.8 12 4l8 6.8V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1Z"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
  charts: '<path d="M5 20v-7M12 20V4M19 20v-11"/>',
  library: '<path d="M4.5 4.5v15M9.5 4.5v15"/><path d="m14 5.2 5.8 14"/>',
  heart: `<path d="${HEART}"/>`,
  heartFill: solid(HEART),
  plus: '<path d="M12 5v14M5 12h14"/>',
  play: solid('M8 5.2v13.6L19 12Z'),
  pause: solid('M7.5 5.5h2v13h-2ZM14.5 5.5h2v13h-2Z'),
  next: `${solid('M6 6v12l9-6Z')}<path d="M18 6v12"/>`,
  prev: `${solid('M18 6v12l-9-6Z')}<path d="M6 6v12"/>`,
  shuffle: '<path d="M3.5 7H7l9 10h4.5"/><path d="m18 14 3 3-3 3"/><path d="M3.5 17H7l2.3-2.6"/><path d="M13.6 9.6 16 7h4.5"/><path d="m18 4 3 3-3 3"/>',
  repeat: REPEAT,
  repeatOne: `${REPEAT}<path d="m11 10.8 1.4-1v4.6"/>`,
  volume: '<path d="M4 10v4h3.5L12 18V6L7.5 10Z"/><path d="M15.5 9.5a4 4 0 0 1 0 5"/><path d="M18 7a7.5 7.5 0 0 1 0 10"/>',
  volumeLow: '<path d="M4 10v4h3.5L12 18V6L7.5 10Z"/><path d="M15.5 9.5a4 4 0 0 1 0 5"/>',
  volumeX: '<path d="M4 10v4h3.5L12 18V6L7.5 10Z"/><path d="m16 10 5 5m0-5-5 5"/>',
  queue: `<path d="M4 6h16M4 11h16M4 16h8"/>${solid('M15.5 14v6l5-3Z')}`,
  lyrics: '<path d="M5 4.5h14a1.5 1.5 0 0 1 1.5 1.5v9.5A1.5 1.5 0 0 1 19 17h-7l-4.5 3.5V17H5a1.5 1.5 0 0 1-1.5-1.5V6A1.5 1.5 0 0 1 5 4.5Z"/><path d="M7.5 9h9M7.5 12.5h5.5"/>',
  panel: '<path d="M5 4.5h14A1.5 1.5 0 0 1 20.5 6v12a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 18V6A1.5 1.5 0 0 1 5 4.5Z"/><path d="M14 4.5v15"/>',
  expand: '<path d="M14.5 4.5h5v5M19.5 4.5l-6 6M9.5 19.5h-5v-5M4.5 19.5l6-6"/>',
  settings: '<path d="M4 7h8.5M17.5 7H20M4 17h2.5M11.5 17H20"/><circle cx="15" cy="7" r="2.5"/><circle cx="9" cy="17" r="2.5"/>',
  moon: '<path d="M19.5 14.2A8 8 0 0 1 9.8 4.5a8 8 0 1 0 9.7 9.7Z"/>',
  contrast: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5v17a8.5 8.5 0 0 0 0-17Z" fill="currentColor" stroke="none"/>',
  alert: '<path d="M12 4 21 20H3Z"/><path d="M12 10v4.5"/>'+dot(12, 17.2),
  more: `${dot(5, 12)}${dot(12, 12)}${dot(19, 12)}`,
  x: '<path d="m6 6 12 12M18 6 6 18"/>',
  chevronUp: '<path d="m6 14.5 6-6 6 6"/>',
  chevronDown: '<path d="m6 9.5 6 6 6-6"/>',
  chevronLeft: '<path d="m14.5 6-6 6 6 6"/>',
  chevronRight: '<path d="m9.5 6 6 6-6 6"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  edit: '<path d="M5 19.5h14"/><path d="m15.5 4.5 4 4L9 19H5v-4Z"/>',
  trash: '<path d="M4.5 6.5h15"/><path d="M9.5 6V4.5h5V6"/><path d="M6.5 6.5 7.5 20h9l1-13.5"/>',
  disc: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="2.5"/>',
  music: '<path d="M9 18.5V6l10-2v12.5"/><circle cx="6.5" cy="18.5" r="2.5"/><circle cx="16.5" cy="16.5" r="2.5"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M5 20.5c1.2-3.4 3.8-5 7-5s5.8 1.6 7 5"/>',
  switch: '<path d="M7 4 3.5 7.5 7 11"/><path d="M3.5 7.5H17a3.5 3.5 0 0 1 3.5 3.5"/><path d="m17 20 3.5-3.5L17 13"/><path d="M20.5 16.5H7A3.5 3.5 0 0 1 3.5 13"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3 2"/>',
  sort: '<path d="M4 7h11M4 12h7.5M4 17h4.5"/><path d="M17.5 10v8.5M14.5 15.5l3 3 3-3"/>',
});

export const ICON_NAMES = Object.freeze(Object.keys(ICON_PATHS));

// Inline SVG string. Decorative by default (aria-hidden); the button
// carrying it owns the aria-label.
export function icon(name, size = 22) {
  const body = ICON_PATHS[name] ?? ICON_PATHS.music;
  return `<svg class="icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
}

/** The wave logo in one color: currentColor, so it follows the theme. */
export function logo(size = 32) {
  const bars = [[106, 192, 128], [172, 144, 224], [238, 88, 336], [304, 144, 224], [370, 192, 128]]
    .map(([x, y, h]) => `<rect x="${x}" y="${y}" width="42" height="${h}" rx="21"/>`).join('');
  const spark = '<path d="M414 58Q418.7 84.5 428.8 89.2Q433.5 99.3 460 104Q433.5 108.7 428.8 118.8Q418.7 123.5 414 150Q409.3 123.5 399.2 118.8Q394.5 108.7 368 104Q394.5 99.3 399.2 89.2Q409.3 84.5 414 58Z"/>';
  return `<svg class="logo" width="${size}" height="${size}" viewBox="0 0 512 512" fill="currentColor" aria-hidden="true" focusable="false">${bars}${spark}</svg>`;
}
