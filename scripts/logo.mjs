// Draws every logo file from src/ui/logo.js, so the bunny is defined once.
//   node scripts/logo.mjs    the SVG icons
// The PNG icons and the banner also need @napi-rs/canvas and the pixel font
// Jersey 10 (SIL Open Font License, already installed with the app):
//   node scripts/logo.mjs --canvas path/to/@napi-rs/canvas --font node_modules/@fontsource/jersey-10/files/jersey-10-latin-400-normal.woff2
// Add --name "Other name" --out some/folder to try a banner without changing any file.
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUNNY, pixels } from '../src/ui/logo.js';
import { NAME, TAGLINE } from '../src/brand.js';

const arg = (flag) => { const i = process.argv.indexOf(`--${flag}`); return i > 0 ? process.argv[i + 1] : null; };
const root = fileURLToPath(new URL('..', import.meta.url));
const name = arg('name') ?? NAME;
const [BACK, INK, SOFT, DIM, LINE] = ['#0b0b0b', '#ffffff', '#a8a8a8', '#a8a8a8', '#383838'];
const path = (fill, d) => `<path fill="${fill}" d="${d}"/>`;
const bunny = (pose, x, y, scale) => path(INK, pixels(BUNNY[pose], 'W', { x, y, scale })) + path(SOFT, pixels(BUNNY[pose], 'G', { x, y, scale }));
const svg = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${name}" shape-rendering="crispEdges">${path(BACK, `M0 0h${w}v${h}H0z`)}${body}</svg>\n`;

const icon = svg(512, 512, bunny('head', 64, 100, 24));
const favicon = svg(64, 64, bunny('head', 0, 6, 4));
if (!arg('out')) {
  writeFileSync(join(root, 'assets/logo.svg'), icon);
  writeFileSync(join(root, 'public/lop-icon.svg'), favicon);
}

if (arg('canvas') && arg('font')) {
  const { createCanvas, loadImage, GlobalFonts } = createRequire(import.meta.url)(arg('canvas'));
  GlobalFonts.registerFromPath(arg('font'), 'Pixel');

  /** Text as pixel rows: the letters are drawn big, then read back square by square. */
  const letters = (text) => {
    const over = 8; const size = 10 * over * 2; // Jersey 10 is drawn on a grid of 20 squares to the em
    const c = createCanvas(size * text.length, size * 2); const g = c.getContext('2d');
    g.font = `${size}px Pixel`;
    let at = 0; // letter by letter, each on the grid, or kerning blurs the squares
    for (const letter of text) { g.fillText(letter, at, size * 1.5); at += Math.round(g.measureText(letter).width / over) * over; }
    const { data, width, height } = g.getImageData(0, 0, c.width, c.height);
    const rows = [];
    for (let y = over / 2; y < height; y += over) { let row = ''; for (let x = over / 2; x < width; x += over) row += data[(Math.floor(y) * width + Math.floor(x)) * 4 + 3] > 127 ? 'W' : '.'; rows.push(row); }
    const used = rows.filter((r) => r.includes('W')); const from = rows.indexOf(used[0]); const to = rows.lastIndexOf(used.at(-1));
    const left = Math.min(...used.map((r) => r.indexOf('W'))); const right = Math.max(...used.map((r) => r.lastIndexOf('W')));
    return rows.slice(from, to + 1).map((r) => r.slice(left, right + 1));
  };

  // The banner: Lop hops along the music bars, under the name.
  const W = 1280; const H = 400; const title = letters(name); const line = letters(TAGLINE);
  const s = Math.max(4, Math.min(12, Math.floor(860 / title[0].length)));
  let body = path(INK, pixels(title, 'W', { x: 72, y: 62, scale: s })) + path(DIM, pixels(line, 'W', { x: 72, y: 62 + title.length * s + 24, scale: 2 }));
  const bars = [2, 3, 1, 2, 4, 3, 2, 1, 3, 2, 3, 2, 3, 5, 3, 2]; const on = 13; const step = 80; const y0 = H - 28;
  let low = ''; let tops = '';
  bars.forEach((n, i) => { for (let g = 0; g < n; g += 1) { const d = `M${i * step + 8} ${y0 - (g + 1) * 18}h64v12h-64z`; if (g === n - 1 && i !== on) tops += d; else if (g < n - 1) low += d; } });
  body += path(LINE, low) + path(SOFT, tops) + path(INK, `M${on * step + 8} ${y0 - bars[on] * 18}h64v12h-64zM0 ${y0}h${W}v6H0z`);
  body += bunny('hop', on * step + 40 - 8 * 11, y0 - bars[on] * 18 - 13 * 11 - 26, 11);
  const banner = svg(W, H, body);

  const png = async (source, w, h, file) => {
    const c = createCanvas(w, h); const g = c.getContext('2d'); g.imageSmoothingEnabled = false;
    g.drawImage(await loadImage(Buffer.from(source)), 0, 0, w, h);
    writeFileSync(file, c.toBuffer('image/png'));
  };
  const out = arg('out');
  if (out) await png(banner, W, H, join(out, `banner-${name.toLowerCase()}.png`));
  else {
    writeFileSync(join(root, 'assets/banner.svg'), banner);
    await png(banner, W, H, join(root, 'assets/banner.png'));
    await png(icon, 512, 512, join(root, 'assets/logo-512.png'));
    await png(icon, 512, 512, join(root, 'src-tauri/icons/icon.png'));
  }
}
