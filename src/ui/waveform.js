// The seek bar is a strip of printed dots. The pattern is generated from
// the song id: every song keeps its own, but it is decoration, not a
// measurement of the audio.

function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Column heights in [0.18, 1], stable for a given id. Pure. */
export function wavePattern(id, count = 96) {
  let seed = hash(String(id ?? '')) || 1;
  const random = () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const p1 = random() * 6; const p2 = random() * 6;
  return Array.from({ length: count }, (_, i) => {
    const swell = 0.5 + 0.26 * Math.sin(i * 0.11 + p1) + 0.18 * Math.sin(i * 0.31 + p2);
    return Math.max(0.18, Math.min(1, swell * 0.75 + random() * 0.4));
  });
}

const CELL = 7;
const ROWS = 5;
/** The pattern as a CSS mask of dots. Dots never stretch: the strip repeats instead. */
export function waveMask(id, count = 180) {
  const dots = wavePattern(id, count).map((v, x) => Array.from({ length: ROWS }, (_, y) => {
    const far = Math.abs(y - (ROWS - 1) / 2) / ((ROWS - 1) / 2);
    const r = Math.max(0, Math.min(1, (v - far * 0.72) * 1.5)) * CELL * 0.47;
    return r > 0.55 ? `<circle cx='${(x + 0.5) * CELL}' cy='${(y + 0.5) * CELL}' r='${r.toFixed(2)}'/>` : '';
  }).join('')).join('');
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${count * CELL}' height='${ROWS * CELL}'>${dots}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg).replace(/'/g, '%27')}")`;
}
