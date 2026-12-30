import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SETTINGS,
  ACCENTS,
  SETTINGS_KEY,
  normalizeSettings,
  loadSettings,
  saveSettings,
  applySettings,
} from '../src/customize.js';
import { memoryStorage } from '../src/store.js';

test('defaults and accent palette match the design contract', () => {
  assert.deepEqual(DEFAULT_SETTINGS, {
    accent: 'red', glass: 0.72, density: 'comfortable', sidebarCollapsed: false, theme: 'dark',
  });
  assert.deepEqual(Object.keys(ACCENTS).sort(), ['blue', 'green', 'orange', 'pink', 'red']);
  assert.deepEqual(ACCENTS.red, { accent: '#fa2d48', accentText: '#ff6482' });
  for (const { accent, accentText } of Object.values(ACCENTS)) {
    assert.match(accent, /^#[0-9a-f]{6}$/);
    assert.match(accentText, /^#[0-9a-f]{6}$/);
  }
});

test('normalizeSettings validates and clamps', () => {
  assert.deepEqual(normalizeSettings(null), { ...DEFAULT_SETTINGS });
  assert.deepEqual(normalizeSettings({}), { ...DEFAULT_SETTINGS });
  assert.equal(normalizeSettings({ glass: 2 }).glass, 0.95);
  assert.equal(normalizeSettings({ glass: 0.1 }).glass, 0.4);
  assert.equal(normalizeSettings({ glass: 'thick' }).glass, 0.72);
  assert.equal(normalizeSettings({ glass: NaN }).glass, 0.72);
  assert.equal(normalizeSettings({ accent: 'purple' }).accent, 'red');
  assert.equal(normalizeSettings({ accent: 'blue' }).accent, 'blue');
  assert.equal(normalizeSettings({ density: 'compact' }).density, 'compact');
  assert.equal(normalizeSettings({ density: 'roomy' }).density, 'comfortable');
  assert.equal(normalizeSettings({ theme: 'light' }).theme, 'light');
  assert.equal(normalizeSettings({ theme: 'solarized' }).theme, 'dark');
  assert.equal(normalizeSettings({ sidebarCollapsed: true }).sidebarCollapsed, true);
  assert.equal(normalizeSettings({ sidebarCollapsed: 'yes' }).sidebarCollapsed, false);
});

test('settings persist and reload; corrupt storage falls back to defaults', () => {
  const storage = memoryStorage();
  assert.deepEqual(loadSettings(storage), { ...DEFAULT_SETTINGS });

  const saved = saveSettings(storage, {
    accent: 'green', glass: 0.5, density: 'compact', sidebarCollapsed: true, theme: 'light',
  });
  assert.deepEqual(loadSettings(storage), saved);
  assert.ok(storage.getItem(SETTINGS_KEY));

  // Out-of-range values are clamped before persisting.
  saveSettings(storage, { glass: 5 });
  assert.equal(loadSettings(storage).glass, 0.95);

  storage.setItem(SETTINGS_KEY, '{broken');
  assert.deepEqual(loadSettings(storage), { ...DEFAULT_SETTINGS });
});

test('applySettings sets CSS vars and data attributes', () => {
  const vars = {};
  const rootEl = {
    dataset: {},
    style: { setProperty: (name, value) => { vars[name] = value; } },
  };
  const applied = applySettings(
    { accent: 'orange', glass: 0.6, density: 'compact', sidebarCollapsed: true, theme: 'light' },
    rootEl,
  );
  assert.equal(applied.accent, 'orange');
  assert.equal(vars['--accent'], ACCENTS.orange.accent);
  assert.equal(vars['--accent-text'], ACCENTS.orange.accentText);
  assert.equal(vars['--glass-opacity'], '0.6');
  assert.equal(rootEl.dataset.theme, 'light');
  assert.equal(rootEl.dataset.density, 'compact');
  assert.equal(rootEl.dataset.sidebar, 'collapsed');

  applySettings({}, rootEl);
  assert.equal(vars['--accent'], '#fa2d48');
  assert.equal(vars['--glass-opacity'], '0.72');
  assert.equal(rootEl.dataset.theme, 'dark');
  assert.equal(rootEl.dataset.density, 'comfortable');
  assert.equal(rootEl.dataset.sidebar, 'expanded');
});

test('applySettings tolerates a missing root element', () => {
  assert.deepEqual(applySettings({ accent: 'pink' }, null), {
    ...DEFAULT_SETTINGS, accent: 'pink',
  });
});
