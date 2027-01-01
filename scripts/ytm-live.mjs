// Live smoke test for the YouTube Music provider (network-dependent, NOT
// part of `npm test`). Run: npm run test:live
//
// Exercises the real provider module end to end: search, then resolve a
// stream URL for the first result and fetch a few KB of audio.
// Expected failures on datacenter/VPN IPs: YouTube answers 403 (bot
// check). On a home connection it should print real tracks + audio bytes.

import { youtubeMusicProvider } from '../src/providers/youtube-music.js';

const query = process.argv[2] ?? 'Saad Lamjarred';
console.log(`Searching YouTube Music for "${query}"…`);
try {
  const tracks = await youtubeMusicProvider.search(query, { limit: 5 });
  console.log(`✅ Search returned ${tracks.length} tracks:`);
  for (const t of tracks) {
    console.log(`  - ${t.title} — ${t.artist} (${Math.round((t.durationMs ?? 0) / 1000)}s) [${t.id}]`);
  }
  if (!tracks.length) process.exit(1);

  console.log('Resolving stream URL for first track…');
  const url = await youtubeMusicProvider.getStreamUrl(tracks[0]);
  console.log(`✅ Stream URL host: ${new URL(url).host}`);
  const won = youtubeMusicProvider.lastResolution;
  if (won) console.log(`✅ Winning client: ${won.client}${won.itag ? ` itag ${won.itag}` : ''}${won.muxed ? ' (muxed)' : ''}`);

  const res = await fetch(url, { headers: { Range: 'bytes=0-8191' } });
  const buf = await res.arrayBuffer();
  console.log(`✅ Audio fetch: HTTP ${res.status}, ${res.headers.get('content-type')}, ${buf.byteLength} bytes`);
  if (buf.byteLength === 0) process.exit(1);
  console.log('🎵 YouTube Music provider works live on this connection.');
} catch (err) {
  console.log(`❌ Live check failed: ${err.message}`);
  console.log('   (403/bot-check is expected on datacenter IPs; try a home connection.)');
  process.exit(1);
}
