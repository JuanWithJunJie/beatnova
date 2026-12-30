// Custom inline SVG icons: 24x24 grid, 1.75px stroke, rounded ends,
// currentColor. No emojis, unicode symbols, or icon fonts in the UI.
// Each entry is inner SVG markup (paths/circles/lines) drawn by hand
// for Beatnova; icon() wraps it in a consistent <svg> shell.

export const ICON_PATHS = Object.freeze({
  home: '<path d="M4 11.5 12 4l8 7.5"/><path d="M6.5 9.5V20h11V9.5"/><path d="M10 20v-5h4v5"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
  trending: '<path d="M4 17.5 9.5 12l3.5 3.5L19.5 9"/><path d="M14.5 9h5v5"/>',
  heart: '<path d="M12 20s-7.5-4.6-9.3-9C1.4 7.9 3.3 4.5 6.6 4.5c2 0 3.9 1.1 5.4 3 1.5-1.9 3.4-3 5.4-3 3.3 0 5.2 3.4 3.9 6.5C19.5 15.4 12 20 12 20Z"/>',
  folder: '<path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2.5h7a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2Z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  play: '<path d="M8 5.5v13l11-6.5Z"/>',
  pause: '<path d="M8.5 5v14M15.5 5v14"/>',
  next: '<path d="M6 5.5v13l9-6.5Z"/><path d="M18 5v14"/>',
  prev: '<path d="M18 5.5v13l-9-6.5Z"/><path d="M6 5v14"/>',
  shuffle: '<path d="M4 7h4l8 10h4"/><path d="m17 14 3 3-3 3"/><path d="M4 17h4l2.5-3.2"/><path d="M13.5 10.2 16 7h4"/><path d="m17 4 3 3-3 3"/>',
  repeat: '<path d="M17 3.5 20.5 7 17 10.5"/><path d="M20.5 7H8a4.5 4.5 0 0 0-4.5 4.5V13"/><path d="m7 20.5-3.5-3.5L7 13.5"/><path d="M3.5 17H16a4.5 4.5 0 0 0 4.5-4.5V11"/>',
  volume: '<path d="M4 10v4h3.5L12 18V6L7.5 10Z"/><path d="M15.5 9.5a4 4 0 0 1 0 5"/><path d="M18 7a7.5 7.5 0 0 1 0 10"/>',
  volumeX: '<path d="M4 10v4h3.5L12 18V6L7.5 10Z"/><path d="m16 10 5 5m0-5-5 5"/>',
  queue: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1" fill="currentColor" stroke="none"/><circle cx="4.5" cy="12" r="1" fill="currentColor" stroke="none"/><circle cx="4.5" cy="18" r="1" fill="currentColor" stroke="none"/>',
  lyrics: '<path d="M9 18.5V6l10-2v12.5"/><circle cx="6.5" cy="18.5" r="2.5"/><circle cx="16.5" cy="16.5" r="2.5"/>',
  sliders: '<path d="M5 7h9M18 7h1M5 12h3M12 12h7M5 17h11M20 17h-1"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="17" r="2"/>',
  more: '<circle cx="5" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.4" fill="currentColor" stroke="none"/>',
  x: '<path d="m6 6 12 12M18 6 6 18"/>',
  chevronUp: '<path d="m6 14.5 6-6 6 6"/>',
  chevronDown: '<path d="m6 9.5 6 6 6-6"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  edit: '<path d="M5 19.5h14"/><path d="m15.5 4.5 4 4L9 19H5v-4Z"/>',
  trash: '<path d="M4.5 6.5h15"/><path d="M9.5 6V4.5h5V6"/><path d="M6.5 6.5 7.5 20h9l1-13.5"/><path d="M10 10.5v6M14 10.5v6"/>',
  disc: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="2.5"/>',
  music: '<path d="M9 18.5V6l10-2v12.5"/><circle cx="6.5" cy="18.5" r="2.5"/><circle cx="16.5" cy="16.5" r="2.5"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M5 20.5c1.2-3.4 3.8-5 7-5s5.8 1.6 7 5"/>',
  globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.4 2.3 3.6 5.2 3.6 8.5s-1.2 6.2-3.6 8.5c-2.4-2.3-3.6-5.2-3.6-8.5S9.6 5.8 12 3.5Z"/>',
  gamepad: '<path d="M7 8h10a5 5 0 0 1 5 5c0 2.3-1.8 4-4 4-1.2 0-2.2-.5-3-1.3H9C8.2 16.5 7.2 17 6 17c-2.2 0-4-1.7-4-4a5 5 0 0 1 5-5Z"/><path d="M7.5 11v4M5.5 13h4"/><circle cx="16.5" cy="11.5" r="1" fill="currentColor" stroke="none"/><circle cx="18.5" cy="14" r="1" fill="currentColor" stroke="none"/>',
  switch: '<path d="M7 4 3.5 7.5 7 11"/><path d="M3.5 7.5H17a3.5 3.5 0 0 1 3.5 3.5"/><path d="m17 20 3.5-3.5L17 13"/><path d="M20.5 16.5H7A3.5 3.5 0 0 1 3.5 13"/>',
  logout: '<path d="M10 4.5H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h4"/><path d="m15.5 8 4 4-4 4"/><path d="M19.5 12H9"/>',
});

export const ICON_NAMES = Object.freeze(Object.keys(ICON_PATHS));

// Inline SVG string. Decorative by default (aria-hidden); the button
// carrying it owns the aria-label.
export function icon(name, size = 22) {
  const body = ICON_PATHS[name] ?? ICON_PATHS.music;
  return `<svg class="icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
}
