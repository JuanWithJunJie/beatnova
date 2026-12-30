import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseItunesResults, parseItunesAlbums, parseItunesArtists, parseItunesChart } from '../src/providers/itunes.js';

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

test('iTunes albums and artists get ids their pages can open', () => {
  const [album] = parseItunesAlbums({ results: [{ wrapperType: 'collection', collectionId: 9, collectionName: 'Discovery', artistName: 'Daft Punk', releaseDate: '2001-03-12T08:00:00Z', artworkUrl100: 'https://a.mzstatic.com/x/100x100bb.jpg' }] });
  assert.deepEqual(album, { id: 'itunes-album:9', name: 'Discovery', artist: 'Daft Punk', artwork: 'https://a.mzstatic.com/x/400x400bb.jpg', year: '2001' });
  assert.equal(parseItunesArtists({ results: [{ wrapperType: 'artist', artistId: 5, artistName: 'X' }] })[0].id, 'itunes-artist:5');
});

test('iTunes chart feed: list, single entry, and rows without a preview', () => {
  const entry = {
    'im:name': { label: 'Song' }, 'im:artist': { label: 'Singer', attributes: { href: 'https://music.apple.com/us/artist/singer/77?uo=2' } },
    'im:collection': { 'im:name': { label: 'LP' }, link: { attributes: { href: 'https://music.apple.com/us/album/lp/88?uo=2' } } },
    'im:image': [{ label: 'https://a.mzstatic.com/x/55x55bb.png' }, { label: 'https://a.mzstatic.com/x/170x170bb.png' }],
    link: [{ attributes: { rel: 'alternate', href: 'https://music.apple.com/s' } }, { attributes: { rel: 'enclosure', href: 'https://audio/p.m4a' } }],
    id: { attributes: { 'im:id': '42' } },
  };
  const [track] = parseItunesChart({ feed: { entry: [entry] } });
  assert.equal(track.id, 'itunes:42');
  assert.equal(track.artistId, 'itunes-artist:77');
  assert.equal(track.albumId, 'itunes-album:88');
  assert.equal(track.streamUrl, 'https://audio/p.m4a');
  assert.equal(track.isPreview, true);
  assert.match(track.artwork, /400x400bb\.jpg$/);
  assert.equal(parseItunesChart({ feed: { entry } }).length, 1);
  assert.deepEqual(parseItunesChart({ feed: { entry: [{ ...entry, link: [] }] } }), []);
  assert.deepEqual(parseItunesChart({}), []);
});
