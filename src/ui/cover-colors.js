// Dominant-color extraction from cover art for the background blobs.
// Canvas readback is CORS-gated: cross-origin covers without CORS
// headers taint the canvas and getImageData throws. Every failure path
// returns FALLBACK_PALETTE — visuals degrade, playback never does.

export const FALLBACK_PALETTE = Object.freeze([
  '#fa2d48', '#ff7a1a', '#2f7bff', '#19b85c',
]);

export function rgbToCss([r, g, b]) {
  const hex = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

// Pure quantization over RGBA pixel data: bucket colors into a coarse
// 4-bit-per-channel cube, score buckets by population weighted toward
// saturated mid-tone colors (what reads well as a glowing blob), then
// return the top `count` bucket averages as CSS colors. Deterministic
// and unit-testable without a canvas.
export function extractColorsFromPixels(data, { count = 4, stride = 4 } = {}) {
  if (!data || data.length < 4) return [...FALLBACK_PALETTE];
  const buckets = new Map();
  for (let i = 0; i + 3 < data.length; i += 4 * stride) {
    const r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3];
    if (a < 200) continue;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const lightness = (max + min) / 510;
    if (lightness < 0.06 || lightness > 0.96) continue; // near-black/white
    const saturation = max === 0 ? 0 : (max - min) / max;
    const key = `${r >> 4},${g >> 4},${b >> 4}`;
    const bucket = buckets.get(key) ?? { r: 0, g: 0, b: 0, n: 0, score: 0 };
    bucket.r += r; bucket.g += g; bucket.b += b; bucket.n += 1;
    bucket.score += 0.35 + saturation; // vivid colors win ties
    buckets.set(key, bucket);
  }
  const ranked = [...buckets.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, count)
    .map((bucket) => rgbToCss([bucket.r / bucket.n, bucket.g / bucket.n, bucket.b / bucket.n]));
  if (!ranked.length) return [...FALLBACK_PALETTE];
  while (ranked.length < count) ranked.push(FALLBACK_PALETTE[ranked.length % FALLBACK_PALETTE.length]);
  return ranked;
}

// Load an image and extract its palette. Resolves (never rejects):
// no URL, load error, timeout, or CORS-tainted canvas all resolve to
// the fallback palette.
export function paletteFromImage(url, { timeoutMs = 4000 } = {}) {
  if (!url || typeof Image === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve([...FALLBACK_PALETTE]);
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    let settled = false;
    const done = (palette) => { if (!settled) { settled = true; resolve(palette); } };
    const timer = setTimeout(() => done([...FALLBACK_PALETTE]), timeoutMs);
    img.onload = () => {
      clearTimeout(timer);
      try {
        const size = 48;
        const canvas = document.createElement('canvas');
        canvas.width = size; canvas.height = size;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, size, size);
        const pixels = ctx.getImageData(0, 0, size, size).data;
        done(extractColorsFromPixels(pixels));
      } catch {
        done([...FALLBACK_PALETTE]); // CORS-tainted canvas
      }
    };
    img.onerror = () => { clearTimeout(timer); done([...FALLBACK_PALETTE]); };
    img.src = url;
  });
}
