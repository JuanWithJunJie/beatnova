import { test } from 'node:test';
import assert from 'node:assert/strict';
import { icon, ICON_NAMES, ICON_PATHS } from '../src/ui/icons.js';
import { extractColorsFromPixels, rgbToCss, FALLBACK_PALETTE } from '../src/ui/cover-colors.js';
import {
  BAR_COUNT, isAnalyserSafe, simulatedBars, simulatedBass,
  analyserBass, barsFromAnalyser,
} from '../src/ui/visualizer.js';

test('icons: consistent 24x24 stroke shell, currentColor, rounded ends', () => {
  assert.ok(ICON_NAMES.length >= 24);
  for (const name of ICON_NAMES) {
    const svg = icon(name);
    assert.match(svg, /viewBox="0 0 24 24"/, name);
    assert.match(svg, /stroke="currentColor"/, name);
    assert.match(svg, /stroke-width="1\.75"/, name);
    assert.match(svg, /stroke-linecap="round"/, name);
    assert.match(svg, /aria-hidden="true"/, name);
    assert.ok(ICON_PATHS[name].length > 10, name);
  }
  assert.match(icon('nope'), /<svg/); // unknown falls back, never breaks
});

function pixels(colors) {
  const data = [];
  for (const [r, g, b, n] of colors) {
    for (let i = 0; i < n; i += 1) data.push(r, g, b, 255);
  }
  return new Uint8ClampedArray(data);
}

test('cover colors: dominant vivid color wins, count honored', () => {
  const palette = extractColorsFromPixels(pixels([
    [220, 30, 60, 300], [30, 80, 220, 120], [40, 200, 90, 60],
  ]), { stride: 1 });
  assert.equal(palette.length, 4);
  assert.match(palette[0], /^#[0-9a-f]{6}$/);
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(palette[0].slice(i, i + 2), 16));
  assert.ok(r > 180 && g < 80 && b < 110, `expected red-dominant, got ${palette[0]}`);
});

test('cover colors: empty / black / transparent input falls back', () => {
  assert.deepEqual(extractColorsFromPixels(null), [...FALLBACK_PALETTE]);
  assert.deepEqual(extractColorsFromPixels(pixels([[0, 0, 0, 100]]), { stride: 1 }), [...FALLBACK_PALETTE]);
  assert.equal(rgbToCss([255, 0, 16]), '#ff0010');
});

test('analyser safety: only blob/data/same-origin may connect', () => {
  const origin = 'http://127.0.0.1:5173';
  assert.equal(isAnalyserSafe('blob:http://127.0.0.1:5173/abc', origin), true);
  assert.equal(isAnalyserSafe('http://127.0.0.1:5173/track.mp3', origin), true);
  // Cross-origin streams without CORS would be silenced by
  // MediaElementSource — must stay simulated.
  assert.equal(isAnalyserSafe('https://rr4---sn.googlevideo.com/videoplayback', origin), false);
  assert.equal(isAnalyserSafe('https://audio-ssl.itunes.apple.com/preview.m4a', origin), false);
  assert.equal(isAnalyserSafe('', origin), false);
});

test('simulated bars: 96 bars in range, vary over time', () => {
  const a = simulatedBars(BAR_COUNT, 1000);
  const b = simulatedBars(BAR_COUNT, 1600);
  assert.equal(a.length, 96);
  for (const v of [...a, ...b]) assert.ok(v >= 0.08 && v <= 1);
  assert.notDeepEqual(a, b);
  assert.ok(simulatedBass(500) >= 0 && simulatedBass(500) <= 1);
});

test('analyser mapping: bars + bass from frequency bytes', () => {
  const bytes = new Uint8Array(256).fill(200);
  const bars = barsFromAnalyser(bytes);
  assert.equal(bars.length, BAR_COUNT);
  assert.ok(bars.every((v) => v > 0.7));
  assert.ok(analyserBass(bytes) > 0.7);
  assert.equal(analyserBass(new Uint8Array(0)), 0);
  assert.ok(barsFromAnalyser(null).every((v) => v === 0.08));
});
