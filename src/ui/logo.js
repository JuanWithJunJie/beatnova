// The mark: a record printed in dots, with a nova where the hole would be.

/** Dots of the mark on an n by n grid: [x, y, r] in cells. Pure. */
export function logoDots(n = 15) {
  const mid = (n - 1) / 2;
  const nova = (u, v) => Math.max(0, 1 - (Math.abs(u) ** 0.6 + Math.abs(v) ** 0.6) ** (1 / 0.6));
  const dots = [];
  for (let y = 0; y < n; y += 1) {
    for (let x = 0; x < n; x += 1) {
      const u = (x - mid) / mid; const v = (y - mid) / mid; const d = Math.hypot(u, v);
      if (d > 1.02) continue;
      const r = (0.98 - nova(u, v) ** 0.5 * 1.5 - (d < 0.9 ? 0 : 0.25)) * 0.56;
      if (r > 0.07) dots.push([x + 0.5, y + 0.5, Number(r.toFixed(3))]);
    }
  }
  return dots;
}
const circles = (n) => logoDots(n).map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join('');
const cache = new Map();

/** One color, currentColor, so it follows the theme. Small sizes get fewer, bigger dots. */
export function logo(size = 32) {
  const n = size < 28 ? 9 : size < 90 ? 13 : 21;
  if (!cache.has(n)) cache.set(n, circles(n));
  return `<svg class="logo" width="${size}" height="${size}" viewBox="0 0 ${n} ${n}" fill="currentColor" aria-hidden="true" focusable="false">${cache.get(n)}</svg>`;
}
