// "Your sound": a look back at your own listening, from this device only.

import { esc, plural } from '../ui/html.js';
import { soundOf } from '../stats.js';
import { art, artistLink, link, trackList, empty } from '../ui/components.js';

const RANGES = [['7', 'This week'], ['30', 'This month'], ['0', 'All time']];
const hour = (h) => new Date(2024, 0, 1, h).toLocaleTimeString([], { hour: 'numeric' });
const time = (ms) => { const m = Math.round(ms / 60000); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };

export function sound(ctx, { id }) {
  const days = RANGES.some(([d]) => d === id) ? id : '30';
  const s = soundOf(ctx.events.events, { days: Number(days) });
  const nav = `<nav class="chips" aria-label="Time">${RANGES.map(([d, label]) => `<a class="chip" href="#/sound/${d}" ${d === days ? 'aria-current="page"' : ''}>${label}</a>`).join('')}</nav>`;
  if (!s.songs.length) {
    return `<div class="page"><h1 class="hello">Your sound</h1>${nav}${empty('rewind', 'Nothing to look back on yet', 'Listen to a few songs and this page fills up. It is worked out on this device and never sent anywhere.', '<a class="btn btn-primary" href="#/home">Find something to play</a>')}</div>`;
  }
  const top = s.songs[0].track;
  const max = Math.max(...s.hours);
  return `
    <div class="page">
      <h1 class="hello">Your sound</h1>${nav}
      <div class="sound-top">
        <div class="sound-big"><b>${Math.round(s.ms / 60000).toLocaleString()}</b><span>minutes of music</span></div>
        <div class="sound-song">${art(top.artwork, { size: 500 })}<div><p>Your song</p><h2>${esc(top.title)}</h2><p>${artistLink(top)}, ${time(s.songs[0].ms)}</p></div></div>
      </div>
      <dl class="facts">
        <div><dt>Songs finished</dt><dd>${s.finished.toLocaleString()}</dd></div>
        <div><dt>Different songs</dt><dd>${s.songs.length.toLocaleString()}</dd></div>
        <div><dt>Days in a row</dt><dd>${s.streak}</dd></div>
        ${s.bestDay ? `<div><dt>Biggest day</dt><dd>${new Date(s.bestDay.at).toLocaleDateString([], { day: 'numeric', month: 'short' })}</dd></div>` : ''}
      </dl>
      <section class="section"><div class="section-head"><h2>You listen most around ${hour(s.peakHour)}</h2></div>
        <div class="hours" role="img" aria-label="Listening by hour, most around ${hour(s.peakHour)}">${s.hours.map((ms, h) => `
          <span title="${hour(h)}: ${time(ms)}" class="${h === s.peakHour ? 'peak' : ''}"><i style="--h:${max ? Math.round(ms / max * 100) : 0}%"></i><small>${h % 6 === 0 ? hour(h) : ''}</small></span>`).join('')}</div></section>
      <div class="sound-lists">
        <section class="section"><div class="section-head"><h2>Artists</h2></div><ol class="podium">${s.artists.slice(0, 5).map((a) => `
          <li><a href="${a.id ? link.artist(a.id) : link.search(a.name)}">${art(a.artwork, { size: 96, cls: 'round', fallback: 'user' })}<span><b>${esc(a.name)}</b><small>${time(a.ms)}</small></span></a></li>`).join('')}</ol></section>
        <section class="section"><div class="section-head"><h2>Songs</h2></div>${trackList(ctx, s.songs.slice(0, 10).map((x) => x.track), { key: `sound:${days}`, label: 'Your top songs' }, { album: false })}</section>
      </div>
      <p class="page-foot">From ${plural(s.songs.length, 'song')} on this device. Nothing is sent anywhere.</p>
    </div>`;
}
