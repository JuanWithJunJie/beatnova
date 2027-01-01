import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PlaybackGuard, isAutoplayBlock, MAX_CONSECUTIVE_FAILURES } from '../src/player/playback-guard.js';
import { classifyYtmError } from '../src/providers/youtube-music.js';

test('auto-skip stops after capped consecutive failures', () => {
  const g = new PlaybackGuard();
  const allowed = [];
  for (let i = 0; i < 10; i++) allowed.push(g.recordFailure());
  assert.equal(allowed.filter(Boolean).length, MAX_CONSECUTIVE_FAILURES - 1);
  assert.equal(g.exhausted, true);
});

test('guard resets on success/manual play', () => {
  const g = new PlaybackGuard();
  g.recordFailure(); g.recordFailure();
  g.reset();
  assert.equal(g.exhausted, false);
  assert.equal(g.recordFailure(), true);
});

test('only NotAllowedError counts as autoplay block', () => {
  assert.equal(isAutoplayBlock({ name: 'NotAllowedError' }), true);
  assert.equal(isAutoplayBlock({ name: 'NotSupportedError' }), false);
  assert.equal(isAutoplayBlock(new Error('M_ID')), false);
  assert.equal(isAutoplayBlock(null), false);
});

test('M_ID decipher error classified honestly', () => {
  const msg = classifyYtmError(new TypeError("Cannot read properties of undefined (reading 'M_ID')"));
  assert.match(msg, /deciphering failed/);
});
