// Draws every logo file from src/ui/logo.js, so the mark is defined once.
//   node scripts/logo.mjs            the SVG files
// The PNG files need @napi-rs/canvas, which is not a dependency:
//   node scripts/logo.mjs --png path/to/@napi-rs/canvas
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { logoDots } from '../src/ui/logo.js';
import { NAME, TAGLINE } from '../src/brand.js';

const at = (path) => new URL(`../${path}`, import.meta.url);
const n2 = (v) => Number(v.toFixed(2));
const mark = (n, x, y, size) => logoDots(n).map(([cx, cy, r]) => `<circle cx="${n2(x + (cx / n) * size)}" cy="${n2(y + (cy / n) * size)}" r="${n2((r / n) * size)}"/>`).join('');
const svg = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${NAME} logo"><rect width="${w}" height="${h}"/><g fill="#ffffff">${body}</g></svg>\n`;

writeFileSync(at('assets/logo.svg'), svg(512, 512, mark(21, 46, 46, 420)));
writeFileSync(at('public/favicon.svg'), svg(64, 64, mark(11, 3, 3, 58)));

const flag = process.argv.indexOf('--png');
if (flag > 0) {
  const { createCanvas, GlobalFonts } = createRequire(import.meta.url)(process.argv[flag + 1]);
  const icon = createCanvas(512, 512); const c = icon.getContext('2d');
  c.fillRect(0, 0, 512, 512); c.fillStyle = '#ffffff';
  for (const [x, y, r] of logoDots(21)) { c.beginPath(); c.arc(46 + x * 20, 46 + y * 20, r * 20, 0, Math.PI * 2); c.fill(); }
  for (const file of ['assets/logo-512.png', 'src-tauri/icons/icon.png']) writeFileSync(at(file), icon.toBuffer('image/png'));

  // The banner sets the name in dots: sample the letters on a grid.
  GlobalFonts.registerFromPath(at('node_modules/@fontsource/redaction-35/files/redaction-35-latin-700-normal.woff2').pathname.slice(process.platform === 'win32' ? 1 : 0), 'Name');
  const cell = 7; const over = 8; const cols = 118; const rows = 30;
  const t = createCanvas(cols * over, rows * over); const g = t.getContext('2d');
  const fit = (s) => { g.font = `${s}px Name`; return g.measureText(NAME).width; };
  let size = 26 * over; while (fit(size) > (cols - 2) * over) size -= 2;
  g.fillStyle = '#ffffff'; g.textBaseline = 'middle'; g.fillText(NAME, over, (rows * over) / 2);
  const px = g.getImageData(0, 0, cols * over, rows * over).data;
  let dots = '';
  for (let y = 0; y < rows; y += 1) for (let x = 0; x < cols; x += 1) {
    let sum = 0;
    for (let j = 0; j < over; j += 1) for (let i = 0; i < over; i += 1) sum += px[((y * over + j) * cols * over + x * over + i) * 4 + 3];
    const ink = sum / (over * over * 255);
    if (ink > 0.08) dots += `<circle cx="${400 + x * cell}" cy="${88 + y * cell}" r="${n2(Math.sqrt(ink) * cell * 0.54)}"/>`;
  }
  writeFileSync(at('assets/banner.svg'), svg(1280, 400, `${mark(21, 60, 60, 280)}${dots}<text x="408" y="332" font-family="Georgia, serif" font-size="26">${TAGLINE}</text>`));
}
