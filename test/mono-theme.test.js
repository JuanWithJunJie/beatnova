import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { Profiles, PROFILE_SHADES, profileShade, shadeInk } from '../src/profiles.js';
import { memoryStorage } from '../src/store.js';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const files = readdirSync(SRC, { recursive: true })
  .filter((name) => /\.(js|css)$/.test(name))
  .map((name) => join(SRC, name));

// Strictly black and white: every color literal in src must be a
// neutral gray (equal red, green, blue), black or white. Photos are
// the only color in the app, and they are not literals.
const NAMED = [
  'red', 'pink', 'orange', 'purple', 'violet', 'indigo', 'blue', 'green',
  'yellow', 'gold', 'brown', 'magenta', 'cyan', 'teal', 'lime', 'olive',
  'maroon', 'navy', 'aqua', 'fuchsia', 'coral', 'salmon', 'khaki', 'beige',
  'ivory', 'lavender', 'turquoise', 'crimson', 'scarlet', 'amber',
];

function nonNeutralColors(text) {
  const found = [];
  for (const match of text.matchAll(/#([0-9a-fA-F]{3,8})\b/g)) {
    const hex = match[1];
    if (![3, 4, 6, 8].includes(hex.length)) continue;
    const step = hex.length <= 4 ? 1 : 2;
    const [r, g, b] = [0, 1, 2].map((i) => parseInt(hex.slice(i * step, i * step + step).padEnd(2, hex[i * step]), 16));
    if (!(r === g && g === b)) found.push(match[0]);
  }
  for (const match of text.matchAll(/\b(?:rgb|rgba)\(([^)]*)\)/g)) {
    const parts = match[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    if (parts.length >= 3 && !(parts[0] === parts[1] && parts[1] === parts[2])) found.push(match[0]);
  }
  for (const match of text.matchAll(/\b(?:hsl|hsla|oklch|oklab|lab|lch|hwb)\(/g)) found.push(match[0]);
  for (const name of NAMED) {
    if (new RegExp(`\\b${name}\\b`, 'i').test(text)) found.push(name);
  }
  return found;
}

test('no non-neutral color anywhere in src', () => {
  for (const file of files) {
    assert.deepEqual(nonNeutralColors(readFileSync(file, 'utf8')), [], file);
  }
  // The guard itself catches a colored value.
  assert.ok(nonNeutralColors('color: #ff2e88; background: rgb(1,2,3); border-color: red').length >= 3);
  assert.deepEqual(nonNeutralColors('color: #121212; background: #fff; outline: rgb(9, 9, 9)'), []);
});

test('theme tokens are exactly the Black and White palettes', () => {
  const css = readFileSync(join(SRC, 'style.css'), 'utf8');
  const tokens = (block) => Object.fromEntries(
    [...block.matchAll(/(--[\w-]+):\s*(#[0-9a-f]{6});/g)].map((m) => [m[1], m[2]]),
  );
  const dark = tokens(css.slice(css.indexOf(':root {'), css.indexOf("[data-theme='light']")));
  const light = tokens(css.slice(css.indexOf("[data-theme='light']"), css.indexOf("[data-density='compact']")));
  assert.deepEqual(dark, {
    '--bg': '#0b0b0b', '--panel': '#141414', '--raised': '#1e1e1e', '--hover': '#262626',
    '--line': '#383838', '--ink': '#ffffff', '--dim': '#a8a8a8', '--next': '#7c7c7c',
    '--accent': '#ffffff', '--on-accent': '#0b0b0b',
  });
  assert.deepEqual(light, {
    '--bg': '#e9e9e9', '--panel': '#fafafa', '--raised': '#ececec', '--hover': '#e2e2e2',
    '--line': '#c4c4c4', '--ink': '#141414', '--dim': '#595959', '--next': '#767676',
    '--accent': '#141414', '--on-accent': '#ffffff',
  });
});

test('old profile colors load as a neutral shade with a readable initial', () => {
  assert.equal(PROFILE_SHADES.length, 6);
  for (const shade of PROFILE_SHADES) {
    assert.match(shade, /^#([0-9a-f]{2})\1\1$/);
    assert.ok(['#000000', '#ffffff'].includes(shadeInk(shade)));
  }
  const storage = memoryStorage();
  storage.setItem('loptune.profiles.v1', JSON.stringify({
    activeId: 'p1',
    profiles: [{ id: 'p1', name: 'Old', color: '#ff2e88' }, { id: 'p2', name: 'Older', color: 'banana' }],
  }));
  const profiles = new Profiles(storage);
  assert.equal(profiles.list.length, 2);
  for (const profile of profiles.list) assert.ok(PROFILE_SHADES.includes(profile.color), profile.color);
  assert.equal(profileShade('#d4d4d4'), '#d4d4d4');
  assert.equal(profileShade(undefined), PROFILE_SHADES[2]);
});
