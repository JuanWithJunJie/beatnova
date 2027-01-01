import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseLrc, parseLyricsFile, cleanTitle, firstArtist, fetchLrclibLyrics, karaokeLines, wordFill, breakLeft, LyricsShelf } from '../src/lyrics.js';
import { memoryStorage } from '../src/store.js';

test('word times inside LRC lines and an offset are read', () => {
  const [line] = parseLrc('[offset:500]\n[00:10.00]<00:10.00>Hello <00:11.00>there');
  assert.equal(line.text, 'Hello there');
  assert.equal(line.words.length, 2);
  assert.equal(line.words[1].timeMs - line.words[0].timeMs, 1000);
  assert.notEqual(line.timeMs, 10000); // the offset moved it
});

test('lyricsfile gives lines with words', () => {
  const lines = parseLyricsFile(["version: '1.0'", 'lines:', "  - text: 'It''s on'", '    start_ms: 1000', '    end_ms: 2000', '    words:', "      - text: 'It''s '", '        start_ms: 1000', '      - text: on', '        start_ms: 1500', 'plain: x'].join('\n'));
  assert.equal(lines.length, 1);
  assert.equal(lines[0].text, "It's on");
  assert.deepEqual(lines[0].words.map((w) => [w.text, w.timeMs]), [["It's", 1000], ['on', 1500]]);
  assert.deepEqual(parseLyricsFile('nothing here'), []);
});

test('video titles are cleaned before searching', () => {
  assert.equal(cleanTitle('Artist - Song (Official Video)', 'Artist'), 'Song');
  assert.equal(cleanTitle('Song (feat. Someone) [Lyrics]'), 'Song');
  assert.equal(firstArtist('One, Two & Three'), 'One');
  assert.equal(firstArtist('One - Topic'), 'One');
});

test('lyrics timed for another cut of the song are marked', async () => {
  const fetchImpl = async (url) => (String(url).includes('/get')
    ? { ok: false, status: 404 }
    : { ok: true, status: 200, json: async () => [{ trackName: 'Song', artistName: 'Artist', duration: 190, syncedLyrics: '[00:01.00]hi' }] });
  const far = await fetchLrclibLyrics({ title: 'Song', artist: 'Artist', durationMs: 200000 }, fetchImpl);
  assert.equal(far.loose, true);
  const near = await fetchLrclibLyrics({ title: 'Song', artist: 'Artist', durationMs: 191000 }, fetchImpl);
  assert.ok(near.synced && !near.loose);
});

test('every word gets a time, real or estimated, in order', () => {
  const lines = karaokeLines([
    { timeMs: 5000, text: 'one beautiful day' },
    { timeMs: 8000, text: 'two', words: [{ text: 'two', timeMs: 8100 }] },
    { timeMs: 20000, text: 'three' },
  ]);
  assert.equal(lines[0].real, false);
  assert.equal(lines[1].real, true);
  assert.equal(lines[1].words[0].timeMs, 8100);
  for (const line of lines) line.words.forEach((w, i) => { assert.ok(w.endMs > w.timeMs); if (i) assert.ok(w.timeMs >= line.words[i - 1].endMs); });
  assert.ok(lines[0].words.at(-1).endMs <= 8000);
  const w = { timeMs: 100, endMs: 200 };
  assert.deepEqual([wordFill(w, 0), wordFill(w, 150), wordFill(w, 900)], [0, 0.5, 1]);
  // A count-in shows before the first line and in long breaks, never mid-line.
  assert.equal(breakLeft(lines, 3000), 2000);
  assert.equal(breakLeft(lines, 5100), null);
  assert.equal(breakLeft(lines, 18000), 2000);
  assert.equal(breakLeft(lines, 60000), null);
});

test('timed syllables are joined back into words', () => {
  const piece = (text, i) => ({ text, timeMs: i * 100 });
  const [line] = karaokeLines([{ timeMs: 0, text: 'long enough, e-e', words: ['long', 'e', 'nough,', 'e-', 'e'].map(piece) }]);
  assert.deepEqual(line.words.map((w) => Boolean(w.joined)), [false, true, false, true, false]);
});

test('lyrics and timing fixes are kept on the device', () => {
  const storage = memoryStorage();
  const shelf = new LyricsShelf(storage, { max: 2 });
  shelf.put('a', { plain: 'x' });
  assert.equal(shelf.setShift('a', 240), 250);
  const again = new LyricsShelf(storage, { max: 2 });
  assert.equal(again.get('a').plain, 'x');
  assert.equal(again.shift('a'), 250);
  again.put('b', {}); again.put('c', {});
  assert.equal(Object.keys(again.data.songs).length, 2);
  assert.equal(again.setShift('a', 0), 0);
  assert.equal(again.shift('a'), 0);
});
