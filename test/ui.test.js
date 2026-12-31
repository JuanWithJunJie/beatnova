import { test } from 'node:test';
import assert from 'node:assert/strict';
import { icon, logo, iconSize, ICON_NAMES, ICON_ROWS } from '../src/ui/icons.js';
import { wavePattern, waveMask } from '../src/ui/waveform.js';
import { barHeight, nextBar } from '../src/ui/bunny.js';
import { grays } from '../src/ui/poster.js';
import { artUrl, esc, fmtTime, fmtTotal } from '../src/ui/html.js';

test('icons: every one is 12 by 12 pixels in one color', () => {
  assert.ok(ICON_NAMES.length >= 24);
  for (const name of ICON_NAMES) {
    assert.equal(ICON_ROWS[name].length, 12, name);
    for (const row of ICON_ROWS[name]) assert.match(row, /^[.#]{12}$/, name);
    const svg = icon(name);
    assert.match(svg, /viewBox="0 0 12 12"/, name);
    assert.match(svg, /fill="currentColor"/, name);
    assert.match(svg, /aria-hidden="true"/, name);
  }
  assert.match(icon('nope'), /<svg/); // unknown falls back, never breaks
  assert.deepEqual([14, 18, 20, 22, 24, 28, 34, 40, 64].map(iconSize), [18, 18, 24, 24, 24, 24, 36, 36, 60]);
});

test('Lop hops from bar to bar and turns around at the ends', () => {
  let at = { bar: 1, dir: 1 };
  const seen = Array.from({ length: 8 }, () => { at = nextBar(at.bar, at.dir, 4); return at.bar; });
  assert.deepEqual(seen, [2, 3, 2, 1, 0, 1, 2, 3]);
  assert.equal(nextBar(5, 1, 1).bar, 0);
  for (let i = 0; i < 40; i += 1) for (const moving of [true, false]) assert.ok(barHeight(i, i * 90, moving) >= 1 && barHeight(i, i * 90, moving) <= 6.2);
});

test('poster grays use the whole range in even steps', () => {
  const out = grays([0.4, 0.45, 0.5, 0.55, 0.6], 3);
  assert.equal(Math.min(...out), 0);
  assert.equal(Math.max(...out), 1);
  assert.ok(out.every((v) => [0, 0.5, 1].includes(v)));
});

test('logo is one color (currentColor) and the theme icon exists', () => {
  assert.match(logo(32), /fill="currentColor"/);
  assert.doesNotMatch(logo(32), /#[0-9a-f]{3,8}/i);
  assert.ok(ICON_NAMES.includes('contrast'));
  assert.ok(ICON_NAMES.includes('alert'));
});

test('waveform: stable per song, different between songs, safe in a style attribute', () => {
  assert.deepEqual(wavePattern('ytmusic:a'), wavePattern('ytmusic:a'));
  assert.notDeepEqual(wavePattern('ytmusic:a'), wavePattern('ytmusic:b'));
  assert.ok(wavePattern('x', 40).every((v) => v >= 0.18 && v <= 1));
  assert.doesNotMatch(waveMask('x', 4), /'/);
});

test('artUrl asks each host for the shown size and leaves others alone', () => {
  assert.equal(artUrl('https://yt3.googleusercontent.com/a=w120-h120-l90-rj', 300), 'https://yt3.googleusercontent.com/a=w300-h300-l90-rj');
  assert.equal(artUrl('https://is1-ssl.mzstatic.com/x/400x400bb.jpg', 96), 'https://is1-ssl.mzstatic.com/x/96x96bb.jpg');
  assert.equal(artUrl('https://example.com/a.png'), 'https://example.com/a.png');
  assert.equal(artUrl(null), null);
});

test('text helpers: escaping and durations', () => {
  assert.equal(esc('<img src="x" onerror=\'a\'>&'), '&lt;img src=&quot;x&quot; onerror=&#39;a&#39;&gt;&amp;');
  assert.equal(fmtTime(65000), '1:05');
  assert.equal(fmtTime(3725000), '1:02:05');
  assert.equal(fmtTime(null), '');
  assert.equal(fmtTotal([{ durationMs: 3600000 }, { durationMs: 720000 }]), '1 hr 12 min');
  assert.equal(fmtTotal([{ durationMs: null }]), '');
});
