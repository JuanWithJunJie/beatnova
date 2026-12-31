// Small music bars made of blocks, like the ones Lop hops on. The pattern is
// generated from a name: every genre keeps its own, but it is decoration.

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
    const swell = 0.5 + 0.26 * Math.sin(i * 0.61 + p1) + 0.18 * Math.sin(i * 1.31 + p2);
    return Math.max(0.18, Math.min(1, swell * 0.75 + random() * 0.4));
  });
}

const ROWS = 6;
/** The pattern as a CSS mask: columns of blocks standing on the bottom edge. */
export function waveMask(id, count = 12) {
  const d = wavePattern(id, count).map((v, x) => Array.from({ length: Math.max(1, Math.round(v * ROWS)) }, (_, g) => `M${x * 20} ${(ROWS - g) * 8 - 6}h16v6h-16z`).join('')).join('');
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${count * 20}' height='${ROWS * 8}' shape-rendering='crispEdges'><path d='${d}'/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg).replace(/'/g, '%27')}")`;
}
