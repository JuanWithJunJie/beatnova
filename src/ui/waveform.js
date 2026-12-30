// The seek bar is drawn as wave bars, like the Beatnova logo. The shape is
// generated from the song id: every song keeps its own pattern, but it is
// decoration, not a measurement of the audio.

function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Bar heights in [0.18, 1], stable for a given id. Pure. */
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
    const x = i / count;
    const swell = 0.55 + 0.25 * Math.sin(x * 9 + p1) + 0.15 * Math.sin(x * 23 + p2);
    const edge = Math.min(1, 0.35 + Math.min(x, 1 - x) * 8);
    return Math.max(0.18, Math.min(1, (swell * 0.7 + random() * 0.45) * edge));
  });
}

/** The pattern as a CSS mask, so one element shows progress and track. */
export function waveMask(id, count = 96) {
  const bars = wavePattern(id, count)
    .map((v, i) => {
      const h = v * 30;
      return `<rect x='${i * 5 + 1}' y='${(16 - h / 2).toFixed(1)}' width='3' height='${h.toFixed(1)}' rx='1.5'/>`;
    }).join('');
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${count * 5} 32' preserveAspectRatio='none'>${bars}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg).replace(/'/g, '%27')}")`;
}
