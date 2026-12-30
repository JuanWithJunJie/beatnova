import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SETTINGS, ACCENTS, SETTINGS_KEY, normalizeSettings, loadSettings, saveSettings, applySettings, resolveTheme,
} from '../src/customize.js';
import { memoryStorage } from '../src/store.js';

test('every accent has a fill, a partner and a text color per theme', () => {
  assert.ok(Object.hasOwn(ACCENTS, DEFAULT_SETTINGS.accent));
  for (const [name, color] of Object.entries(ACCENTS)) {
    for (const key of ['accent', 'accent2', 'dark', 'light']) assert.match(color[key], /^#[0-9a-f]{6}$/, `${name}.${key}`);
  }
});

test('normalizeSettings always returns a complete, valid object', () => {
  assert.deepEqual(normalizeSettings(null), { ...DEFAULT_SETTINGS });
  assert.deepEqual(normalizeSettings({ accent: 'purple', theme: 'neon', density: 'roomy', fade: 3, speed: 9, country: 'USA', sidebarCollapsed: 'yes' }), { ...DEFAULT_SETTINGS });
  const custom = { accent: 'blue', theme: 'system', density: 'compact', sidebarCollapsed: true, glow: false, motion: false, autoplay: false, fade: 4, speed: 1.25, country: 'fr' };
  assert.deepEqual(normalizeSettings(custom), custom);
});

test('settings from before 0.6 still load', () => {
  const old = normalizeSettings({ accent: 'green', glass: 0.5, density: 'compact', sidebarCollapsed: true, theme: 'light' });
  assert.equal(old.accent, 'green');
  assert.equal(old.theme, 'light');
  assert.equal('glass' in old, false);
});

test('settings persist and reload; corrupt storage falls back to defaults', () => {
  const storage = memoryStorage();
  assert.deepEqual(loadSettings(storage), { ...DEFAULT_SETTINGS });
  const saved = saveSettings(storage, { accent: 'green', fade: 2 });
  assert.deepEqual(loadSettings(storage), saved);
  storage.setItem(SETTINGS_KEY, '{broken');
  assert.deepEqual(loadSettings(storage), { ...DEFAULT_SETTINGS });
});

test('applySettings sets the CSS contract, resolving the system theme', () => {
  const vars = {};
  const rootEl = { dataset: {}, style: { setProperty: (name, value) => { vars[name] = value; } } };
  applySettings({ accent: 'orange', theme: 'system', density: 'compact', sidebarCollapsed: true, glow: false }, rootEl, { prefersLight: true });
  assert.deepEqual(rootEl.dataset, { theme: 'light', density: 'compact', sidebar: 'collapsed', glow: 'off', motion: 'on' });
  assert.equal(vars['--accent'], ACCENTS.orange.accent);
  assert.equal(vars['--accent-text'], ACCENTS.orange.light);
  applySettings({}, rootEl);
  assert.equal(rootEl.dataset.theme, 'dark');
  assert.equal(resolveTheme('system', false), 'dark');
  assert.equal(applySettings({ accent: 'pink' }, null).accent, 'pink');
});
