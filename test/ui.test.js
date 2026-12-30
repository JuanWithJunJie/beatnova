import { test } from 'node:test';
import assert from 'node:assert/strict';
import { icon, logo, ICON_NAMES, ICON_PATHS } from '../src/ui/icons.js';
import { wavePattern, waveMask } from '../src/ui/waveform.js';
import { artUrl, esc, fmtTime, fmtTotal } from '../src/ui/html.js';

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

test('logo is one color (currentColor) and the theme icon is a half circle', () => {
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
