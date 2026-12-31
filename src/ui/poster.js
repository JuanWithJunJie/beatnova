// A song as a poster: its cover in big gray pixels, its name in pixel type,
// and Lop on the music bars. Drawn on this device and saved as a picture.

import { BUNNY, pixels } from './logo.js';
import { barHeight } from './bunny.js';
import { artUrl } from './html.js';
import { NAME } from '../brand.js';

const W = 1080;
const H = 1350;
const PIXEL = '"Jersey 10"';

const loadImage = (src) => new Promise((resolve) => {
  if (!src) { resolve(null); return; }
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => resolve(img);
  img.onerror = () => resolve(null);
  img.src = src;
});

/** Gray levels from 0 to 1, stretched to use the whole range, in a few even steps. Pure. */
export function grays(levels, steps = 9) {
  const sorted = [...levels].sort((a, b) => a - b);
  const low = sorted[Math.floor(sorted.length * 0.02)];
  const high = Math.max(low + 0.05, sorted[Math.floor(sorted.length * 0.98)]);
  return levels.map((v) => Math.round(Math.min(1, Math.max(0, (v - low) / (high - low))) * (steps - 1)) / (steps - 1));
}

export async function drawPoster(track, { light = false } = {}) {
  const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H });
  const ctx = canvas.getContext('2d');
  const [paper, ink, soft, low] = light ? ['#fafafa', '#141414', '#595959', '#c4c4c4'] : ['#0b0b0b', '#ffffff', '#a8a8a8', '#383838'];
  await Promise.all([`100px ${PIXEL}`, '400 40px "IBM Plex Sans"'].map((f) => document.fonts.load(f).catch(() => {})));
  ctx.fillStyle = paper; ctx.fillRect(0, 0, W, H);
  const bunny = (pose, x, y, scale) => {
    for (const [letter, color] of [['W', ink], ['G', soft]]) { ctx.fillStyle = color; ctx.fill(new Path2D(pixels(BUNNY[pose], letter, { x: Math.round(x), y: Math.round(y), scale }))); }
  };

  const cells = 60; const cell = W / cells; let levels = null;
  const img = await loadImage(artUrl(track.artwork, 600));
  if (img) {
    const small = Object.assign(document.createElement('canvas'), { width: cells, height: cells });
    const s = small.getContext('2d');
    s.imageSmoothingQuality = 'high';
    const k = Math.max(cells / img.width, cells / img.height);
    s.drawImage(img, (cells - img.width * k) / 2, (cells - img.height * k) / 2, img.width * k, img.height * k);
    try { levels = s.getImageData(0, 0, cells, cells).data; } catch { /* a cover that may not be read: Lop fills in */ }
  }
  if (levels) {
    const light01 = Array.from({ length: cells * cells }, (_, i) => (0.3 * levels[i * 4] + 0.59 * levels[i * 4 + 1] + 0.11 * levels[i * 4 + 2]) / 255);
    grays(light01).forEach((v, i) => {
      const g = Math.round(16 + v * 236).toString(16);
      ctx.fillStyle = `#${g}${g}${g}`;
      ctx.fillRect((i % cells) * cell, Math.floor(i / cells) * cell, cell, cell);
    });
  } else bunny('sit', W / 2 - 8 * 44, 190, 44);

  const top = 960;
  ctx.fillStyle = paper; ctx.fillRect(0, top, W, H - top);
  const fit = (text, max) => { let t = text; while (t.length > 2 && ctx.measureText(t).width > max) t = `${t.slice(0, -2).trimEnd()}…`; return t; };
  let size = 190;
  do { size -= 10; ctx.font = `${size}px ${PIXEL}, sans-serif`; } while (size > 80 && ctx.measureText(track.title).width > W - 120);
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = ink; ctx.fillText(fit(track.title, W - 120), 60, top + 145);
  ctx.font = '400 44px "IBM Plex Sans", sans-serif';
  ctx.fillStyle = soft; ctx.fillText(fit(track.artist, W - 460), 60, top + 215);
  ctx.font = `58px ${PIXEL}, sans-serif`;
  const w = ctx.measureText(NAME).width;
  ctx.fillStyle = ink; ctx.fillText(NAME, W - 60 - w, top + 215);

  // The bars along the bottom, with Lop on one of them.
  const floor = H - 24; const step = 72; const bars = W / step; const on = 10;
  for (let i = 0; i < bars; i += 1) {
    const n = i === on ? 2 : Math.max(1, Math.round(barHeight(i, 900, true) * 0.6));
    for (let g = 0; g < n; g += 1) { ctx.fillStyle = g < n - 1 ? low : i === on ? ink : soft; ctx.fillRect(i * step + 6, floor - (g + 1) * 18, step - 12, 12); }
  }
  ctx.fillStyle = ink; ctx.fillRect(0, floor, W, 6);
  bunny('hop', on * step + step / 2 - 40, floor - 36 - 13 * 5 - 8, 5);
  return new Promise((resolve) => { canvas.toBlob(resolve, 'image/png'); });
}
