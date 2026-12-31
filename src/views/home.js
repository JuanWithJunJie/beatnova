import { esc, greeting, fmtTime } from '../ui/html.js';
import { getGenre, DEFAULT_SHELVES } from '../catalog.js';
import {
  art, playlistArt, likedArt, link, entityPlay, entityCard, shelf, skeleton, trackCards, artistCard, albumCard,
} from '../ui/components.js';
import { summarize } from '../events.js';
import { icon } from '../ui/icons.js';
import { artistLink } from '../ui/components.js';

/** Artists played or liked most, best first: the seed for personal shelves. */
export function favoriteArtists(store, count = 2) {
  const score = new Map();
  const add = (t, points) => {
    if (!t.artist) return;
    const entry = score.get(t.artist) ?? { artist: t.artist, points: 0 };
    entry.points += points;
    score.set(t.artist, entry);
  };
  store.recents.forEach((t) => add(t, 1));
  store.likedTracks().forEach((t) => add(t, 2));
  return [...score.values()].filter((e) => e.points > 1)
    .sort((a, b) => b.points - a.points).slice(0, count).map((e) => e.artist);
}

function shortcuts({ store, settings }, shelves) {
  const tiles = [];
  const add = (type, id, href, title, cover) => tiles.push(`
    <div class="tile">${cover}<a href="${href}">${esc(title)}</a>${entityPlay(type, id, title, 'fab', 20)}</div>`);
  if (store.liked.size) add('liked', 'songs', '#/liked', 'Liked songs', likedArt());
  store.playlists.filter((p) => p.tracks.length).slice(-4).reverse()
    .forEach((p) => add('playlist', p.id, link.playlist(p.id), p.name, playlistArt(p, { size: 120 })));
  store.savedAlbumList().slice(0, 2)
    .forEach((a) => add('album', a.id, link.album(a.id), a.name, art(a.artwork, { size: 120, fallback: 'disc' })));
  store.followedArtistList().slice(-2)
    .forEach((a) => add('artist', a.id, link.artist(a.id), a.name, art(a.artwork, { size: 120, fallback: 'user' })));
  add('chart', settings.country, '#/charts', 'Top 50', '<span class="art swatch"><b>50</b></span>');
  shelves.forEach((g) => add('genre', g.id, link.genre(g.id), g.title,
    `<span class="art swatch"><b>${esc(g.title.charAt(0))}</b></span>`));
  return `<div class="tiles">${tiles.slice(0, 8).join('')}</div>`;
}

/**
 * Shelves from this profile's listening events (src/events.js). No
 * events, no shelves: a new profile gets the normal home, never fake
 * personalization. One catalog search at most ("Because you listened
 * to"), cached per session by ctx.slot like every other shelf.
 */
function recommendations(ctx, cards) {
  const { store, catalog, events } = ctx;
  const data = summarize(events?.events ?? []);
  if (!data.hasData) return '';
  const parts = [];
  if (data.continueListening.length) {
    parts.push(shelf('Continue listening',
      cards({ key: 'reco:continue', label: 'Continue listening' })(data.continueListening)));
  }
  if (data.topTracks.length) {
    parts.push(shelf('Your top tracks this week',
      cards({ key: 'reco:top', label: 'Your top tracks this week' }, { rank: true })(data.topTracks),
      { note: 'From your listening on this device' }));
  }
  const jumpBack = [
    ...data.recentPlaylists.map((pl) => store.getPlaylist(pl.id)).filter((pl) => pl?.tracks.length)
      .map((pl) => entityCard({
        type: 'playlist', id: pl.id, href: link.playlist(pl.id), title: pl.name,
        sub: 'Playlist', cover: playlistArt(pl),
      })),
    ...data.recentAlbums.map((a) => albumCard(a, a.artist)),
  ];
  if (jumpBack.length) parts.push(shelf('Jump back in', jumpBack.join('')));
  const artists = data.topArtists.filter((a) => a.id);
  if (artists.length) parts.push(shelf('Your top artists this week', artists.map(artistCard).join('')));
  if (data.becauseArtist) {
    const artist = data.becauseArtist;
    const heard = new Set(data.topTracks.map((t) => t.id));
    parts.push(ctx.slot(`because:${artist}`, () => catalog.songs(artist, { limit: 20 }), (tracks) => {
      const fresh = tracks.filter((t) => !heard.has(t.id)).slice(0, 14);
      return fresh.length
        ? shelf(`Because you listened to ${artist}`, cards({ key: `because:${artist}`, label: `Because you listened to ${artist}` })(fresh))
        : '';
    }, () => shelfBones(`Because you listened to ${artist}`)));
  }
  return parts.join('');
}

/** The song you are on, as a poster across the page. */
export function hero(ctx) {
  const { player, store, profiles } = ctx;
  const track = player.queue.current ?? store.recents[0];
  const hello = `${greeting(new Date().getHours())}, ${esc(profiles.active?.name ?? '')}`;
  if (!track) {
    return `<section class="hero empty-hero"><div class="hero-label"><p>${hello}</p><h1 class="medium">Put something on</h1>
      <div class="hero-acts"><button class="btn btn-primary" data-act="toggle">${icon('play', 18)}Play today’s top songs</button><a class="btn" href="#/search">Find a song</a></div></div></section>`;
  }
  const isNow = player.queue.current?.id === track.id;
  const at = isNow && !player.isPlaying() ? player.position() : 0;
  const long = track.title.length > 26 ? 'long' : track.title.length > 13 ? 'medium' : 'short';
  return `<section class="hero" data-track="${esc(track.id)}">
    ${art(track.artwork, { size: 1000, cls: 'hero-art', eager: true, fallback: track.live ? 'radio' : 'music' })}
    <div class="hero-label"><p>${hello}</p><h1 class="${long}">${esc(track.title)}</h1><p class="hero-by">${track.live ? `${esc(track.artist)}, live radio` : artistLink(track)}</p>
      <div class="hero-acts"><button class="btn btn-primary" data-act="${isNow ? 'toggle' : 'play-list'}" ${isNow ? 'data-main-play' : `data-list="${ctx.list([track])}" data-index="0"`}><span class="i-play">${icon('play', 18)}</span><span class="i-pause">${icon('pause', 18)}</span><span class="when-off">${at > 5 ? `Continue at ${fmtTime(at * 1000)}` : 'Play'}</span><span class="when-on">Pause</span></button>
        ${track.live ? '' : `<button class="btn" data-act="open-karaoke" ${isNow ? '' : 'disabled'}>${icon('mic', 18)}Sing along</button>`}</div></div></section>`;
}

export function home(ctx) {
  const { store, settings, catalog } = ctx;
  const shelves = (store.shelves ?? DEFAULT_SHELVES).map(getGenre).filter(Boolean);
  const recents = store.recents.slice(0, 20);
  const cards = (meta, options) => (tracks) => trackCards(ctx, tracks, meta, options);
  return `
    <div class="page">
      <div data-hero>${hero(ctx)}</div>
      ${shortcuts(ctx, shelves)}
      ${recommendations(ctx, cards)}
      ${recents.length ? shelf('Recently played', cards({ key: 'history:all', label: 'Recently played' })(recents), { href: '#/history' }) : ''}
      ${ctx.slot(`chart:${settings.country}`, () => catalog.chart(settings.country), (tracks) => shelf(
        'Top songs right now', cards({ key: `chart:${settings.country}`, label: 'Top 50' }, { rank: true })(tracks.slice(0, 20)), { href: '#/charts' }),
      () => shelfBones('Top songs right now'))}
      ${summarize(ctx.events?.events ?? []).hasData ? '' : favoriteArtists(store).map((artist) => ctx.slot(`more:${artist}`, () => catalog.songs(artist, { limit: 14 }), (tracks) => (tracks.length
        ? shelf(`More from ${artist}`, cards({ key: `more:${artist}`, label: `More from ${artist}` })(tracks)) : ''), () => shelfBones(`More from ${artist}`))).join('')}
      ${shelves.map((g) => ctx.slot(`genre:${g.id}`, () => catalog.genre(g.id), (tracks) => shelf(
        g.title, cards({ key: `genre:${g.id}`, label: g.title })(tracks.slice(0, 20)), { href: link.genre(g.id) }),
      () => shelfBones(g.title))).join('')}
      ${store.followedArtists.size ? shelf('Artists you follow', store.followedArtistList().reverse().map(artistCard).join('')) : ''}
      ${store.savedAlbums.size ? shelf('Your albums', store.savedAlbumList().map((a) => albumCard(a, a.artist)).join('')) : ''}
      <p class="page-foot">Choose which genres show up here in <a href="#/settings/home">Home settings</a>.</p>
    </div>`;
}

const shelfBones = (title) => `<section class="section"><div class="section-head"><h2>${esc(title)}</h2></div>${skeleton.cards()}</section>`;
