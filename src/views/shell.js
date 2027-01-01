// The frame around every page: top bar, sidebar, side panel, player bar
// and the full screen player.

import { esc } from '../ui/html.js';
import { icon, logo } from '../ui/icons.js';
import { lop } from '../ui/logo.js';
import { art, artistLink, likeButton, playPause, downloadBadge } from '../ui/components.js';
import { parsePlainLyrics } from '../lyrics.js';
import { NAME } from '../brand.js';
import { avatar } from './auth.js';

const NAV = [['home', 'Home', '#/home'], ['search', 'Explore', '#/search'], ['charts', 'Charts', '#/charts'], ['radio', 'Radio', '#/radio'], ['sound', 'Your sound', '#/sound']];
const NAV_ICONS = { sound: 'headphones' };
const navLinks = (extra = []) => [...NAV, ...extra].map(([name, label, href]) => `
  <a class="nav-item" data-nav="${name}" href="${href}" title="${label}">${icon(NAV_ICONS[name] ?? name, 22)}<span>${label}</span></a>`).join('');

const btn = (act, iconName, label, attrs = '', size = 20) =>
  `<button class="icon-btn" data-act="${act}" aria-label="${label}" title="${label}" ${attrs}>${icon(iconName, size)}</button>`;

const transport = (big) => `
  <div class="transport">
    ${`<button class="icon-btn" data-act="shuffle" data-on="shuffle" aria-pressed="false" aria-label="Shuffle" title="Shuffle">${icon('shuffle', 20)}</button>`}
    ${btn('prev', 'prev', 'Previous', '', big ? 28 : 22)}
    <button class="play-btn" data-act="toggle" data-main-play aria-label="Play">${playPause(big ? 30 : 22)}<span class="spinner"></span></button>
    ${btn('next', 'next', 'Next', '', big ? 28 : 22)}
    <button class="icon-btn" data-act="repeat" data-on="repeat" aria-pressed="false" aria-label="Repeat" title="Repeat"><span class="i-all">${icon('repeat', 20)}</span><span class="i-one">${icon('repeatOne', 20)}</span></button>
  </div>`;
const strip = '<div class="wave" data-wave role="slider" tabindex="0" aria-label="Position in song" aria-valuemin="0" aria-valuemax="0" aria-valuenow="0"><i></i><span class="runner" data-runner></span></div>';
const wave = `
  <div class="seek"><time data-now>0:00</time>${strip}<time data-total>0:00</time></div>`;

const sleepButton = `<button class="icon-btn" data-act="sleep-menu" data-on="sleep" aria-pressed="false" aria-haspopup="menu" aria-label="Sleep timer" title="Sleep timer">${icon('moon', 20)}</button>`;

export const shell = () => `
  <div class="layout" id="layout">
    <header class="topbar">
      <a class="brand" href="#/home" aria-label="${NAME} home">${logo(32)}<b>${NAME}</b></a>
      <div class="topmid">
        ${btn('back', 'chevronLeft', 'Back')}${btn('forward', 'chevronRight', 'Forward')}
        <label class="searchbox">${icon('search', 24)}
          <input id="search" data-input="search" type="search" placeholder="What do you want to hear?" autocomplete="off" spellcheck="false" aria-label="Search" />
          <kbd>/</kbd></label>
      </div>
      <div class="topend">
        <button class="icon-btn theme-toggle" data-act="toggle-theme" aria-label="Switch to White theme" title="Switch to White theme">${icon('contrast', 24)}</button>
        <button class="profile-btn" id="profile-btn" data-act="profile-menu" aria-haspopup="menu" aria-label="Your profile"></button>
      </div>
    </header>
    <aside class="sidebar frame">
      <nav aria-label="Main">${navLinks()}</nav>
      <div class="library" id="library"></div>
      <button class="fold" data-act="toggle-sidebar" aria-label="Resize sidebar" title="Resize sidebar">${icon('chevronLeft', 18)}<span>Smaller</span></button>
    </aside>
    <div class="main frame" id="main"><main id="view" tabindex="-1"></main></div>
    <aside class="panel frame" id="panel" aria-label="Now playing" hidden></aside>
    <footer class="player" aria-label="Player">
      <div class="now" data-now-playing></div>
      ${transport(false)}
      <div class="extras">
        ${sleepButton}
        <button class="icon-btn" data-act="panel" data-value="lyrics" data-on="lyrics" aria-pressed="false" aria-label="Lyrics" title="Lyrics">${icon('lyrics', 20)}</button>
        <button class="icon-btn" data-act="panel" data-value="queue" data-on="queue" aria-pressed="false" aria-label="Queue" title="Queue">${icon('queue', 20)}</button>
        <div class="volume"><button class="icon-btn" data-act="mute" data-mute aria-label="Mute" title="Mute"></button>
          <input type="range" data-input="volume" min="0" max="1" step="0.01" aria-label="Volume" /></div>
        ${btn('open-karaoke', 'mic', 'Karaoke')}
        ${btn('open-stage', 'expand', 'Full screen player')}
      </div>
      ${wave}
    </footer>
    <nav class="tabs" aria-label="Main">${[...NAV.filter(([n]) => n !== 'sound'), ['library', 'Library', '#/library']].map(([name, label, href]) => `
      <a class="nav-item" data-nav="${name}" href="${href}">${icon(name, 22)}<span>${label}</span></a>`).join('')}</nav>
  </div>`;

export const profileButton = (profile) => `${avatar(profile)}<span>${esc(profile.name)}</span>`;

export function nowPlaying(ctx) {
  const track = ctx.player.queue.current;
  if (!track) return `<span class="art">${icon('music', 24)}</span><div class="now-text"><b>Nothing playing</b><small>Press play for today’s top songs</small></div>`;
  return `
    <button class="now-art" data-act="open-stage" aria-label="Open full screen player">${art(track.artwork, { size: 128, eager: true, fallback: track.live ? 'radio' : 'music' })}</button>
    <div class="now-text"><b title="${esc(track.title)}">${esc(track.title)}</b><small>${track.live ? `${esc(track.artist)}, live` : artistLink(track)}</small></div>
    <span data-list="queue" data-index="${ctx.player.queue.index}">${likeButton(ctx, track)}</span>`;
}

const RTL = /[\u0590-\u08ff]/;
/** A line whose words light up as they are sung. */
const sungLine = (line, i) => `<button class="line ${RTL.test(line.text) ? 'rtl' : ''}" data-act="lyric-seek" data-value="${line.timeMs}" data-line="${i}" dir="auto">${line.text
  ? line.words.map((w) => `<span class="w">${esc(w.text)}</span>${w.joined ? '' : ' '}`).join('') : '<span class="rest"><i></i><i></i><i></i></span>'}</button>`;

export function lyrics(ctx) {
  const { lyrics: l } = ctx.state;
  const track = ctx.player.queue.current;
  if (!track) return '<p class="nothing">Play a song to see its lyrics.</p>';
  if (track.live) return '<p class="nothing">Live radio has no lyrics to follow.</p>';
  if (!l || l.status === 'loading') return '<p class="nothing">Looking for the lyrics…</p>';
  if (l.status === 'error') return '<p class="nothing">The lyrics did not load.</p><button class="btn" data-act="retry-lyrics">Try again</button>';
  if (l.status === 'empty') return `<p class="nothing">${l.instrumental ? 'This one is instrumental. Just listen.' : 'No lyrics for this song yet.'}</p>`;
  const lines = l.synced ? l.synced.map(sungLine).join('')
    : parsePlainLyrics(l.plain).map((text) => `<p class="line plain" dir="auto">${esc(text)}</p>`).join('');
  return `${l.loose ? '<p class="note loose">These were timed for another version of the song. Use the timing buttons to line them up.</p>' : ''}${lines}<p class="note">Lyrics from ${esc(l.source)}${l.synced ? '' : '. No timing for this song, so they do not follow along.'}</p>`;
}

/** Timing and vocals, shown wherever lyrics are. */
export function lyricTools(ctx) {
  const l = ctx.state.lyrics;
  const track = ctx.player.queue.current;
  const shift = l?.shift ?? 0;
  const { audio } = ctx.player;
  return `<div class="lyric-tools">
    ${l?.synced ? `<div class="shift" role="group" aria-label="Lyrics timing"><button class="icon-btn" data-act="lyric-shift" data-value="-100" aria-label="Show the words earlier" title="Words earlier">${icon('minus', 18)}</button>
      <button class="text-btn" data-act="lyric-shift" data-value="0" title="Back to the original timing">${shift ? `${shift > 0 ? '+' : '−'}${(Math.abs(shift) / 1000).toFixed(1)} s` : 'In time'}</button>
      <button class="icon-btn" data-act="lyric-shift" data-value="100" aria-label="Show the words later" title="Words later">${icon('plus', 18)}</button></div>` : ''}
    ${track && !track.live ? `<button class="chip" data-act="vocals" aria-pressed="${Boolean(audio.canLowerVocals && audio.vocalsLowered)}" ${audio.canLowerVocals ? '' : 'disabled title="Works with songs from Audius. Other hosts do not let the sound be changed."'}>${icon('voice', 16)}Lower vocals</button>` : ''}
  </div>`;
}

const queueRow = (ctx, { track, pos }) => `
  <div class="q-row" draggable="true" data-pos="${pos}" data-track="${esc(track.id)}">
    <button class="q-play" data-act="queue-play" data-value="${pos}" aria-label="Play ${esc(track.title)}">${art(track.artwork, { size: 96 })}<span>${icon('play', 18)}</span></button>
    <div class="row-main"><div class="row-title">${esc(track.title)}</div><div class="row-sub">${downloadBadge(ctx, track)}${artistLink(track)}</div></div>
    <button class="icon-btn" data-act="queue-menu" data-value="${pos}" aria-haspopup="menu" aria-label="More options for ${esc(track.title)}">${icon('more', 18)}</button>
  </div>`;

/** The song that is on, big, at the top of the side panel. */
const playingCard = (ctx, track, source) => `
  <div class="panel-song">${art(track.artwork, { size: 600, eager: true, fallback: track.live ? 'radio' : 'music' })}
    <div class="panel-title"><div><h2>${esc(track.title)}</h2><p>${track.live ? `${esc(track.artist)}, live` : artistLink(track)}</p></div>
      <span data-list="queue" data-index="${ctx.player.queue.index}">${likeButton(ctx, track, 24)}</span></div>
    ${track.live ? '' : `<button class="btn wide" data-act="open-karaoke">${icon('mic', 18)}Sing along</button>`}
    ${source?.label ? `<p class="note">From ${esc(source.label)}</p>` : ''}</div>`;

function queueTab(ctx) {
  const { queue, source } = ctx.player;
  const items = queue.upcoming();
  if (!items.length) return `<div class="empty">${lop('sleep', 5)}<h2>Lop is asleep</h2><p>Play a song to wake her up. It shows up here with what comes next.</p></div>`;
  const now = items.find((i) => i.isCurrent);
  const later = items.filter((i) => i.pos > queue.index);
  return `
    ${now ? playingCard(ctx, now.track, source) : ''}
    ${later.length ? `<h3>Next up <button class="text-btn" data-act="queue-clear">Clear</button></h3>${later.slice(0, 100).map((i) => queueRow(ctx, i)).join('')}`
      : `<p class="nothing">${ctx.settings.autoplay ? `Nothing queued. ${NAME} will continue with similar songs.` : 'Nothing else queued.'}</p>`}`;
}

export function panel(ctx) {
  const tab = ctx.state.panel;
  const track = ctx.player.queue.current;
  return `
    <div class="panel-head">
      <div class="seg" role="group" aria-label="Side panel">${[['queue', 'Playing'], ['lyrics', 'Lyrics']].map(([value, label]) => `
        <button data-act="panel-tab" data-value="${value}" aria-pressed="${tab === value}">${label}</button>`).join('')}</div>
      ${btn('close-panel', 'x', 'Close panel')}</div>
    ${tab === 'lyrics' && track ? lyricTools(ctx) : ''}
    <div class="panel-body ${tab}" ${tab === 'lyrics' ? 'data-lyrics' : ''}>
      ${tab === 'lyrics' ? lyrics(ctx) : queueTab(ctx)}
    </div>`;
}

export function stage(ctx) {
  const track = ctx.player.queue.current;
  const sing = ctx.state.karaoke;
  const top = `
    <div class="stage-top"><span>${ctx.player.source?.label ? `Playing from <b>${esc(ctx.player.source.label)}</b>` : ''}</span>
      <div>${sing ? lyricTools(ctx) : ''}<button class="chip" data-act="toggle-karaoke" aria-pressed="${sing}">${icon('mic', 16)}Karaoke</button>${sleepButton}${btn('close-stage', 'chevronDown', 'Close full screen player', '', 26)}</div></div>`;
  const like = track ? `<span data-list="queue" data-index="${ctx.player.queue.index}">${likeButton(ctx, track, 26)}<button class="icon-btn" data-act="track-menu" aria-haspopup="menu" aria-label="More options">${icon('more', 24)}</button></span>` : '';
  if (sing) {
    return `${top}
    <div class="sing"><div class="sing-lines" data-sing>${singing(ctx)}</div><span class="jumper" data-jumper aria-hidden="true" hidden>${lop('sit', 4)}</span></div>
    <div class="sing-foot"><div class="now-text"><b>${esc(track?.title)}</b><small>${esc(track?.artist)}</small></div>${transport(false)}${wave}</div>`;
  }
  return `${top}
    <div class="stage-main">
      <div class="stage-song">${art(track?.artwork, { size: 800, eager: true, fallback: track?.live ? 'radio' : 'music' })}
        <div class="stage-title"><div><h2>${esc(track?.title ?? 'Nothing playing')}</h2><p>${track ? (track.live ? esc(track.artist) : artistLink(track)) : ''}</p></div>${like}</div>
        ${wave}${transport(true)}</div>
      <div class="stage-side">${lyricTools(ctx)}<div class="stage-lyrics" data-lyrics>${lyrics(ctx)}</div></div>
    </div>`;
}

/** Karaoke: the line being sung, big, with the one before and the two after. */
export function singing(ctx) {
  const l = ctx.state.lyrics;
  if (!l?.synced) {
    const waiting = !l || l.status === 'loading';
    return `<div class="sing-none">${lop(waiting ? 'sit' : 'sleep', 7)}<h2>${waiting ? 'Finding the words' : 'No timed words for this one'}</h2><p>${waiting ? '' : l.plain ? 'The lyrics exist, but nobody has timed them yet, so they cannot follow the song.' : 'Try another song. Well-known ones usually have them.'}</p></div>`;
  }
  const at = ctx.state.singLine ?? -1;
  const shown = [at - 1, at, at + 1, at + 2].filter((i) => i >= 0 && l.synced[i]);
  return `<div class="count" data-count hidden><i></i><i></i><i></i></div>${shown.map((i) => sungLine(l.synced[i], i).replace('class="line', `class="line ${i === at ? 'active' : i < at ? 'past' : ''}`)).join('')}`;
}
