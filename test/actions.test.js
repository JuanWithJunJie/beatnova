// The "no dead buttons" rule from CONTRIBUTING.md, enforced: every control
// written in the markup has a handler, and every handler has a control.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { ICON_NAMES } from '../src/ui/icons.js';

globalThis.document ??= { addEventListener() {} };
const { createActions, createSubmits, createInputs } = await import('../src/actions.js');

const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
const files = [...readdirSync(new URL('../src/views/', import.meta.url)).map((f) => `views/${f}`), 'ui/components.js', 'app.js'];
const markup = files.map(read).join('\n').replace(/^\s*\/\/.*$/gm, ''); // comments are not controls
const names = (pattern) => new Set([...markup.matchAll(pattern)].map((m) => m[1]));

test('every data-act has an action and every action is reachable', () => {
  const used = names(/data-act="([\w-]+)"/g);
  for (const name of names(/\bbtn\('([\w-]+)'/g)) used.add(name); // shell.js helper
  const actions = new Set(Object.keys(createActions({ player: null })));
  assert.ok(used.size > 40);
  assert.deepEqual([...used].filter((n) => !actions.has(n)), [], 'controls that do nothing');
  assert.deepEqual([...actions].filter((n) => !used.has(n)), [], 'actions no control uses');
});

test('every button in the markup carries an action or submits a form', () => {
  const dead = [...markup.matchAll(/<button\b[^>]*>/g)].map((m) => m[0])
    .filter((tag) => !/data-act=|class="btn btn-primary( wide)?"/.test(tag));
  assert.deepEqual(dead, []);
});

test('forms and fields are wired', () => {
  const submits = Object.keys(createSubmits({}));
  const inputs = Object.keys(createInputs({}));
  assert.deepEqual([...names(/data-submit="([\w-]+)"/g)].sort(), submits.sort());
  assert.deepEqual([...names(/data-(?:input|change)="([\w-]+)"/g)].sort(), inputs.sort());
});

test('no icon ships without something using it', () => {
  const all = markup + read('actions.js') + read('ui/overlays.js');
  assert.deepEqual(ICON_NAMES.filter((n) => !new RegExp(`['"]${n}['"]`).test(all)), []);
});
