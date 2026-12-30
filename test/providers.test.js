import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseItunesResults } from '../src/providers/itunes.js';
import { parseFilename, isAudioFile } from '../src/providers/local.js';
import { parseInternetArchiveResults, selectArchiveAudioFile } from '../src/providers/archive.js';

// Trimmed real-shape fixture from the iTunes Search API (verified live 2026-12-30).
const fixture = {
  resultCount: 3,
  results: [
    {
      wrapperType: 'track', kind: 'song', trackId: 697195462,
      artistName: 'Daft Punk', collectionName: 'Discovery', trackName: 'One More Time',
      previewUrl: 'https://audio-ssl.itunes.apple.com/preview.m4a',
      artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/x/100x100bb.jpg',
      trackTimeMillis: 320357, primaryGenreName: 'Dance',
      trackViewUrl: 'https://music.apple.com/us/album/one-more-time/697194953?i=697195462',
    },
    {
      wrapperType: 'track', kind: 'song', trackId: 2,
      artistName: 'No Preview', trackName: 'Silent', // no previewUrl -> dropped
    },
    {
      wrapperType: 'collection', collectionId: 3, collectionName: 'An Album', // not a song -> dropped
    },
  ],
};

test('iTunes parser maps songs, flags previews, drops unplayable rows', () => {
  const tracks = parseItunesResults(fixture);
  assert.equal(tracks.length, 1);
  const [track] = tracks;
  assert.equal(track.id, 'itunes:697195462');
  assert.equal(track.title, 'One More Time');
  assert.equal(track.artist, 'Daft Punk');
  assert.equal(track.album, 'Discovery');
  assert.equal(track.isPreview, true);
  assert.equal(track.previewSeconds, 30);
  assert.equal(track.durationMs, 320357);
  assert.match(track.artwork, /400x400/);
  assert.match(track.streamUrl, /^https:\/\//);
});

test('iTunes parser survives junk input', () => {
  assert.deepEqual(parseItunesResults(null), []);
  assert.deepEqual(parseItunesResults({}), []);
  assert.deepEqual(parseItunesResults({ results: 'nope' }), []);
});

test('local filename parsing: "Artist - Title" and fallbacks', () => {
  assert.deepEqual(parseFilename('Saad Lamjarred - LM3ALLEM.mp3'), {
    artist: 'Saad Lamjarred', title: 'LM3ALLEM',
  });
  assert.deepEqual(parseFilename('my_favorite_song.flac'), {
    artist: 'Local file', title: 'my favorite song',
  });
  assert.deepEqual(parseFilename('A - B - C.m4a'), { artist: 'A', title: 'B - C' });
});

test('isAudioFile accepts audio by type or extension only', () => {
  assert.equal(isAudioFile({ name: 'x.mp3', type: '' }), true);
  assert.equal(isAudioFile({ name: 'x.bin', type: 'audio/mpeg' }), true);
  assert.equal(isAudioFile({ name: 'x.png', type: 'image/png' }), false);
  assert.equal(isAudioFile(null), false);
});

test('Internet Archive parser maps public audio items', () => {
  const tracks = parseInternetArchiveResults({
    response: { docs: [
      { identifier: 'demo-audio', title: 'Demo Session', creator: ['DJ Example'], collection: ['opensource_audio'] },
      { title: 'Missing identifier' },
    ] },
  });
  assert.equal(tracks.length, 1);
  assert.deepEqual(tracks[0], {
    id: 'archive:demo-audio',
    provider: 'archive',
    title: 'Demo Session',
    artist: 'DJ Example',
    album: 'opensource_audio',
    artwork: null,
    durationMs: null,
    streamUrl: null,
    isPreview: false,
    sourceUrl: 'https://archive.org/details/demo-audio',
    archiveIdentifier: 'demo-audio',
  });
});

test('Internet Archive selects a playable audio file', () => {
  const file = selectArchiveAudioFile({ files: [
    { name: 'demo_meta.xml', format: 'Metadata' },
    { name: 'demo.mp3', format: 'VBR MP3', size: '20' },
    { name: 'demo.flac', format: 'Flac', size: '100' },
  ] });
  assert.equal(file.name, 'demo.mp3');
  assert.equal(selectArchiveAudioFile({ files: [] }), null);
});
