// Lop in motion. On Home she hops along the music bars, on the seek bar she
// runs with the song and naps when it is paused. The bars are decoration,
// not a measurement of the sound. With animations off she just sits.

import { $$ } from './html.js';
import { BUNNY, lop } from './logo.js';

const STEP = 20; // one bar and its gap, in scene pixels
const HOP = 0.46; // seconds from bar to bar
const NOTE = [[0, 2, 4], [1, 2, 1], [1, 5, 1], [2, 2, 1], [2, 5, 1], [3, 0, 3], [3, 3, 3], [4, 0, 2], [4, 3, 2]];

/** Height of bar i at a moment, in blocks. Pure. */
export const barHeight = (i, now, moving) => (moving
  ? 1.5 + (Math.sin(now / 260 + i * 0.9) + Math.sin(now / 430 + i * 2.1) + 2) * 1.15
  : 1 + ((i * 7) % 3));

/** Where a hop goes next on n bars, turning at the ends. Pure. */
export function nextBar(bar, dir, n) {
  if (n < 2) return { bar: 0, dir: 1 };
  const to = Math.min(n - 1, Math.max(0, bar + dir));
  return { bar: to, dir: to >= n - 1 ? -1 : to <= 0 ? 1 : dir };
}

export function startBunny({ root, isPlaying, motionOk }) {
  const at = { bar: 1, dir: 1, t: 0, heights: [], notes: [] };
  let pose = '';

  function runners(now, moving) {
    const next = !isPlaying() ? 'sleep' : !moving || Math.floor(now / 150) % 2 ? 'hop' : 'land';
    const changed = next !== pose;
    pose = next;
    $$('[data-runner]', root).forEach((el) => { if (changed || !el.firstChild) el.innerHTML = lop(pose, 2); });
  }

  function scene(canvas, now, dt, moving) {
    if (!canvas.clientWidth) return;
    const k = canvas.clientWidth < 600 ? 2 : 3;
    const w = Math.floor(canvas.clientWidth / k); const h = Math.floor(canvas.clientHeight / k);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const c = canvas.getContext('2d'); const css = getComputedStyle(canvas);
    const ink = { W: css.getPropertyValue('--ink'), G: css.getPropertyValue('--dim') }; const low = css.getPropertyValue('--line');
    c.clearRect(0, 0, w, h);
    const n = Math.floor((w + 4) / STEP); const left = Math.floor((w - n * STEP + 4) / 2);
    if (n < 1) return;
    at.bar = Math.min(at.bar, n - 1);
    for (let i = 0; i < n; i += 1) { const to = barHeight(i, now, moving); const from = at.heights[i] ?? to; at.heights[i] = from + (to - from) * Math.min(1, dt * 9); }
    const blocks = (i) => Math.max(1, Math.round(at.heights[i])); const top = (i) => h - blocks(i) * 4; const mid = (i) => left + i * STEP + 8;

    if (moving) {
      at.t += dt / HOP;
      if (at.t >= 1) {
        at.t = 0;
        Object.assign(at, nextBar(at.bar, at.dir, n));
        if (Math.random() < 0.4) at.notes.push({ x: mid(at.bar), y: top(at.bar) - 16, age: 0 });
      }
    } else at.t = 0;

    for (let i = 0; i < n; i += 1) {
      for (let g = 0; g < blocks(i); g += 1) {
        c.fillStyle = g < blocks(i) - 1 ? low : i === at.bar ? ink.W : ink.G;
        c.fillRect(left + i * STEP, h - (g + 1) * 4, 16, 3);
      }
    }
    const to = nextBar(at.bar, at.dir, n).bar;
    const x = mid(at.bar) + (mid(to) - mid(at.bar)) * at.t;
    const y = top(at.bar) + (top(to) - top(at.bar)) * at.t - Math.sin(at.t * Math.PI) * 11;
    const rows = BUNNY[moving ? (at.t > 0.15 && at.t < 0.8 ? 'hop' : 'land') : now % 3400 > 3200 ? 'blink' : 'sit'];
    const back = moving && at.dir < 0;
    rows.forEach((row, r) => [...row].forEach((letter, i) => {
      if (!ink[letter]) return;
      c.fillStyle = ink[letter];
      c.fillRect(Math.round(x - 8 + (back ? 15 - i : i)), Math.round(y - rows.length + r), 1, 1);
    }));
    at.notes = at.notes.filter((note) => note.age < 1);
    c.fillStyle = ink.W;
    for (const note of at.notes) {
      note.age += dt / 1.5;
      const nx = Math.round(note.x + Math.sin(note.age * 9) * 3); const ny = Math.round(note.y - note.age * 18);
      for (const [r, i, len] of NOTE) c.fillRect(nx + i, ny + r, len, 1);
    }
  }

  let last = 0;
  const tick = () => {
    const now = performance.now(); const dt = Math.min(0.06, (now - last) / 1000);
    last = now;
    const moving = isPlaying() && motionOk();
    if (!document.hidden) {
      runners(now, moving);
      $$('[data-scene]', root).forEach((el) => scene(el, now, dt, moving));
    }
    // Thirty frames a second while music plays, a slow blink otherwise.
    if (moving && !document.hidden) requestAnimationFrame(() => setTimeout(tick, 16));
    else setTimeout(tick, 180);
  };
  tick();
}
