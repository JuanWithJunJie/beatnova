import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BUNNY, pixels } from '../src/ui/logo.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('the tab icon exists and is the current drawing of Lop', () => {
  const file = /<link rel="icon"[^>]*href="\/([^"]+)"/.exec(read('index.html'))[1];
  assert.notEqual(file, 'favicon.svg'); // browsers still remember the old logo under this name
  assert.ok(read(`public/${file}`).includes(pixels(BUNNY.head, 'W', { x: 0, y: 6, scale: 4 })));
});
