import { esc, greeting } from '../ui/html.js';
import { getGenre, DEFAULT_SHELVES } from '../catalog.js';
import {
  art, playlistArt, likedArt, link, entityPlay, shelf, skeleton, trackCards, artistCard, albumCard,
} from '../ui/components.js';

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
  add('chart', settings.country, '#/charts', 'Top 50', '<span class="art swatch" style="--c:var(--accent)"><b>50</b></span>');
  shelves.forEach((g) => add('genre', g.id, link.genre(g.id), g.title,
    `<span class="art swatch" style="--c:${g.color}"><b>${esc(g.title.charAt(0))}</b></span>`));
  return `<div class="tiles">${tiles.slice(0, 8).join('')}</div>`;
}

export function home(ctx) {
  const { store, settings, catalog, profiles, player } = ctx;
  const shelves = (store.shelves ?? DEFAULT_SHELVES).map(getGenre).filter(Boolean);
  const name = profiles.active?.name ?? '';
  const recents = store.recents.slice(0, 20);
  const cards = (meta, options) => (tracks) => trackCards(ctx, tracks, meta, options);
  return `
    <div class="page" data-wash="${esc(player.queue.current?.artwork ?? '')}">
      <h1 class="hello">${greeting(new Date().getHours())}, ${esc(name)}</h1>
      ${shortcuts(ctx, shelves)}
      ${recents.length ? shelf('Recently played', cards({ key: 'history:all', label: 'Recently played' })(recents), { href: '#/history' }) : ''}
      ${ctx.slot(`chart:${settings.country}`, () => catalog.chart(settings.country), (tracks) => shelf(
        'Top songs right now', cards({ key: `chart:${settings.country}`, label: 'Top 50' }, { rank: true })(tracks.slice(0, 20)), { href: '#/charts' }),
      () => shelfBones('Top songs right now'))}
      ${favoriteArtists(store).map((artist) => ctx.slot(`more:${artist}`, () => catalog.songs(artist, { limit: 14 }), (tracks) => (tracks.length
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
