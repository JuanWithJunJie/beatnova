// A song as a poster: its cover in printed dots, its name in big type.
// Drawn on this device and saved as a picture.

import { logoDots } from './logo.js';
import { artUrl } from './html.js';
import { NAME } from '../brand.js';

const W = 1080; const H = 1350;
const loadImage = (src) => new Promise((resolve) => {
  if (!src) { resolve(null); return; }
  const img = new Image();
  img.crossOrigin = 'anonymous'; // without it the picture could not be saved
  img.onload = () => resolve(img);
  img.onerror = () => resolve(null);
  img.src = src;
});

/** Dot radius from 0 to 1 for a gray level from 0 to 1: area follows light. Pure. */
export const dotSize = (light) => Math.sqrt(Math.min(1, Math.max(0, light)));

export async function drawPoster(track, { light = false } = {}) {
  const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H });
  const ctx = canvas.getContext('2d');
  const paper = light ? '#ffffff' : '#000000'; const ink = light ? '#000000' : '#ffffff';
  await Promise.all(['700 100px "Redaction 50"', '400 40px "Hanken Grotesk Variable"'].map((f) => document.fonts.load(f).catch(() => {})));
  ctx.fillStyle = paper; ctx.fillRect(0, 0, W, H); ctx.fillStyle = ink;
  const img = await loadImage(artUrl(track.artwork, 600));
  const cells = 72; const cell = W / cells; let levels = null;
  if (img) {
    const small = Object.assign(document.createElement('canvas'), { width: cells, height: cells });
    const s = small.getContext('2d');
    const k = Math.max(cells / img.width, cells / img.height);
    s.drawImage(img, (cells - img.width * k) / 2, (cells - img.height * k) / 2, img.width * k, img.height * k);
    try { levels = s.getImageData(0, 0, cells, cells).data; } catch { /* a cover that may not be read: use the mark */ }
  }
  const dot = (x, y, r) => { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); };
  if (levels) {
    const lum = Array.from({ length: cells * cells }, (_, i) => (0.3 * levels[i * 4] + 0.59 * levels[i * 4 + 1] + 0.11 * levels[i * 4 + 2]) / 255);
    const sorted = [...lum].sort((a, b) => a - b); const lo = sorted[Math.floor(sorted.length * 0.02)]; const hi = Math.max(lo + 0.05, sorted[Math.floor(sorted.length * 0.98)]);
    lum.forEach((v, i) => { const n = (v - lo) / (hi - lo); const r = dotSize(light ? 1 - n : n) * cell * 0.68; if (r > 0.6) dot((i % cells + 0.5) * cell, (Math.floor(i / cells) + 0.5) * cell, r); });
  } else logoDots(21).forEach(([x, y, r]) => dot(x * W / 21, y * W / 21, r * W / 21));
  ctx.fillStyle = paper; ctx.fillRect(0, W - 60, W, H - W + 60); ctx.fillStyle = ink;
  let size = 150;
  do { size -= 6; ctx.font = `700 ${size}px "Redaction 50", serif`; } while (size > 54 && ctx.measureText(track.title).width > W - 120);
  const fit = (text, max) => { let t = text; while (t.length > 2 && ctx.measureText(t).width > max) t = `${t.slice(0, -2).trimEnd()}…`; return t; };
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(fit(track.title, W - 120), 60, W + 90);
  ctx.font = '400 46px "Hanken Grotesk Variable", sans-serif';
  ctx.fillText(fit(track.artist, W - 420), 60, H - 66);
  ctx.font = '700 40px "Redaction 35", serif';
  const w = ctx.measureText(NAME).width; ctx.fillText(NAME, W - 60 - w, H - 66);
  logoDots(9).forEach(([x, y, r]) => dot(W - 60 - w - 74 + x * 6.4, H - 108 + y * 6.4, r * 6.4));
  return new Promise((resolve) => { canvas.toBlob(resolve, 'image/png'); });
}
