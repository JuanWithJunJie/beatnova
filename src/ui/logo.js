// The mark: Lop, a pixel bunny with headphones. Drawn as text, one letter
// a pixel: W is ink, G a softer ink, K and . are left open.

const EARS = ['...WW......WW...', '..WGGW....WGGW..', '..WGGW....WGGW..', '..WGGW....WGGW..', '..WWWW....WWWW..'];
const face = (eyes) => ['..GGGGGGGGGGGG..', '.GGWWWWWWWWWWGG.', ...eyes, 'GGWWWWWKKWWWWWGG'];
const OPEN = face(['GGWWKWWWWWWKWWGG', 'GGWWKWWWWWWKWWGG']);
const SHUT = face(['GGWWWWWWWWWWWWGG', 'GGWKKKWWWWKKKWGG']);
const CHIN = ['.GWWWWWWWWWWWWG.', '..WWWWWWWWWWWW..', '...WWWWWWWWWW...'];
const FEET = [...CHIN, '...WWWWWWWWWW...', '...WWW....WWW...'];
const side = (eye) => ['.........WW.WW..', '.........WW.WW..', '.........WW.WW..', '........GWWWWW..', '........GWWWWWW.', eye, '..WWWWWWGGWWWWWK', '.WWWWWWWWWWWWWW.', 'WWWWWWWWWWWWWW..'];
const AWAKE = side('........GGWWKWW.');

export const BUNNY = Object.freeze({
  head: [...EARS, ...OPEN, ...CHIN],
  sit: [...EARS, ...OPEN, ...FEET],
  blink: [...EARS, ...SHUT, ...FEET],
  hop: [...AWAKE, 'WWWWWWWWWWWW....', '.WWWWWWWWWWW....', '.WWW....WWW.....', 'WWW......WWW....'],
  land: [...AWAKE, 'WWWWWWWWWWWW....', '..WWWWWWWWW.....', '...WWW.WWW......', '....WW.WW.......'],
  sleep: [...side('........GGWKKWW.'), 'WWWWWWWWWWWWW...', '.WWWWWWWWWWWWW..'],
});

/** One path for one letter of a drawing, moved by x, y and scaled. Runs are merged, so no seams show. Pure. */
export const pixels = (rows, letter, { x = 0, y = 0, scale = 1 } = {}) => rows.map((row, r) => [...row.matchAll(new RegExp(`${letter}+`, 'g'))]
  .map((m) => `M${x + m.index * scale} ${y + r * scale}h${m[0].length * scale}v${scale}h-${m[0].length * scale}z`).join('')).join('');

const drawing = (rows, attrs, y = 0) => `<svg ${attrs} fill="currentColor" shape-rendering="crispEdges" aria-hidden="true" focusable="false"><path d="${pixels(rows, 'W', { y })}"/><path opacity=".6" d="${pixels(rows, 'G', { y })}"/></svg>`;

/** The mark in a square. One color, currentColor, so it follows the theme. Sharpest at 16, 32, 48... */
export function logo(size = 32, pose = 'head') {
  const rows = BUNNY[pose];
  return drawing(rows, `class="logo" width="${size}" height="${size}" viewBox="0 0 16 16"`, Math.floor((16 - rows.length) / 2));
}

/** Lop on her own, cropped to the drawing: `scale` screen pixels to a pixel. */
export const lop = (pose, scale = 2) => drawing(BUNNY[pose], `class="lop" width="${16 * scale}" height="${BUNNY[pose].length * scale}" viewBox="0 0 16 ${BUNNY[pose].length}"`);
