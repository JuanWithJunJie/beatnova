import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Queue } from '../src/player/queue.js';

const tracks = (...ids) => ids.map((id) => ({ id }));

test('set + next/prev walk the queue and stop at the end (repeat off)', () => {
  const q = new Queue();
  q.set(tracks('a', 'b', 'c'), 0);
  assert.equal(q.current.id, 'a');
  assert.equal(q.next().id, 'b');
  assert.equal(q.next().id, 'c');
  assert.equal(q.next(), null);
  assert.equal(q.prev().id, 'b');
});

test('repeat all wraps both directions', () => {
  const q = new Queue();
  q.set(tracks('a', 'b'), 1);
  q.repeat = 'all';
  assert.equal(q.next().id, 'a');
  assert.equal(q.prev().id, 'b');
});

test('repeat one only applies to auto-advance, manual next still moves', () => {
  const q = new Queue();
  q.set(tracks('a', 'b'), 0);
  q.repeat = 'one';
  assert.equal(q.next({ auto: true }).id, 'a');
  assert.equal(q.next({ auto: false }).id, 'b');
});

test('cycleRepeat goes off -> all -> one -> off', () => {
  const q = new Queue();
  assert.equal(q.cycleRepeat(), 'all');
  assert.equal(q.cycleRepeat(), 'one');
  assert.equal(q.cycleRepeat(), 'off');
});

test('playNext inserts right after current; add appends', () => {
  const q = new Queue();
  q.set(tracks('a', 'c'), 0);
  q.playNext({ id: 'b' });
  q.add({ id: 'd' });
  assert.deepEqual(q.upcoming().map((u) => u.track.id), ['a', 'b', 'c', 'd']);
  assert.equal(q.next().id, 'b');
});

test('shuffle keeps current track current and covers every track once', () => {
  const q = new Queue();
  q.set(tracks('a', 'b', 'c', 'd', 'e'), 2);
  q.setShuffle(true);
  assert.equal(q.current.id, 'c');
  assert.deepEqual(
    q.upcoming().map((u) => u.track.id).sort(),
    ['a', 'b', 'c', 'd', 'e'],
  );
  q.setShuffle(false);
  assert.equal(q.current.id, 'c');
  assert.deepEqual(q.upcoming().map((u) => u.track.id), ['a', 'b', 'c', 'd', 'e']);
});

test('removeAt and move keep current stable', () => {
  const q = new Queue();
  q.set(tracks('a', 'b', 'c', 'd'), 1); // current b
  q.move(3, 0);
  assert.equal(q.current.id, 'b');
  assert.deepEqual(q.upcoming().map((u) => u.track.id), ['d', 'a', 'b', 'c']);
  const removed = q.removeAt(0);
  assert.equal(removed.id, 'd');
  assert.equal(q.current.id, 'b');
  assert.deepEqual(q.upcoming().map((u) => u.track.id), ['a', 'b', 'c']);
});

test('empty queue is safe', () => {
  const q = new Queue();
  assert.equal(q.current, null);
  assert.equal(q.next(), null);
  assert.equal(q.prev(), null);
  q.add({ id: 'x' });
  assert.equal(q.current.id, 'x');
});
