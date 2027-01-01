// Pages built from a list of songs: liked, playlist, history, album,
// artist, plus the library list shared by the sidebar and the phone tab.

import { esc, plural, fmtTotal } from '../ui/html.js';
import { icon } from '../ui/icons.js';
import {
  art, playlistArt, likedArt, link, header, trackList, empty, entityPlay, shelf, albumCard, skeleton, downloadEntityButton,
} from '../ui/components.js';

const SORTS = { added: 'Order added', title: 'Title', artist: 'Artist', album: 'Album' };
export { SORTS };

/** Filter + sort for the table tools. Pure. */
export function arrange(tracks, { filter = '', sort = 'added' } = {}) {
  const q = filter.trim().toLowerCase();
  const shown = q ? tracks.filter((t) => `${t.title} ${t.artist} ${t.album ?? ''}`.toLowerCase().includes(q)) : [...tracks];
  if (sort === 'added') return shown;
  return shown.sort((a, b) => String(a[sort] ?? '').localeCompare(String(b[sort] ?? ''), undefined, { sensitivity: 'base' }));
}

export function tableRows(ctx) {
  const { source, meta, filter, sort } = ctx.state.table;
  const tracks = arrange(source, { filter, sort });
  if (!tracks.length) return `<p class="nothing">No song here matches “${esc(filter)}”.</p>`;
  // In its own order, a playlist can be rearranged by dragging.
  const movable = Boolean(meta?.playlistId) && sort === 'added' && !filter.trim();
  return trackList(ctx, tracks, meta, { movable });
}

function table(ctx, tracks, meta) {
  ctx.state.table = { ...ctx.state.table, source: tracks, meta };
  const { filter, sort } = ctx.state.table;
  return `
    <div class="table-tools">
      <label class="find">${icon('search', 16)}<input id="table-filter" data-input="table-filter" type="search" placeholder="Find in this list" value="${esc(filter)}" aria-label="Find in this list" /></label>
      <button class="text-btn" data-act="sort-menu" aria-haspopup="menu">${icon('sort', 16)}${SORTS[sort]}</button>
    </div>
    <div id="table">${tableRows(ctx)}</div>`;
}

const total = (tracks) => [plural(tracks.length, 'song'), fmtTotal(tracks)].filter(Boolean).join(' · ');
const shuffle = (type, id, name) => `
  <button class="icon-btn" data-act="shuffle-entity" data-type="${type}" data-id="${esc(id)}" data-name="${esc(name)}" aria-label="Shuffle ${esc(name)}">${icon('shuffle')}</button>`;
const findMusic = '<a class="btn btn-primary" href="#/search">Find music</a>';

export function liked(ctx) {
  const tracks = ctx.store.likedTracks();
  return `
    <div class="page">
      ${header({ cover: likedArt('big'), type: 'Your library', title: 'Liked songs', sub: total(tracks) })}
      ${tracks.length ? `
        <div class="actions">${entityPlay('liked', 'songs', 'Liked songs', 'play-big', 26)}${shuffle('liked', 'songs', 'Liked songs')}
          ${downloadEntityButton(ctx, { kind: 'liked', id: 'songs', name: 'Liked songs', tracks })}</div>
        ${table(ctx, tracks, { key: 'liked:songs', label: 'Liked songs' })}`
        : empty('No liked songs yet', 'Press the heart on any song and it lands here.', findMusic)}
    </div>`;
}

export function playlist(ctx, { id }) {
  const p = ctx.store.getPlaylist(id);
  if (!p) return empty('That playlist is gone', 'It may have been deleted.', '<a class="btn btn-primary" href="#/home">Go home</a>');
  return `
    <div class="page">
      ${header({ cover: playlistArt(p, { size: 500, eager: true }), type: 'Playlist', title: p.name, about: p.description, sub: total(p.tracks) })}
      <div class="actions">
        ${p.tracks.length ? `${entityPlay('playlist', id, p.name, 'play-big', 26)}${shuffle('playlist', id, p.name)}` : ''}
        ${p.tracks.length ? `<button class="icon-btn" data-act="queue-playlist" data-id="${esc(id)}" aria-label="Add all to queue" title="Add all to queue">${icon('queue')}</button>
        ${downloadEntityButton(ctx, { kind: 'playlist', id, name: p.name, tracks: p.tracks })}` : ''}
        <button class="icon-btn" data-act="edit-playlist" data-id="${esc(id)}" aria-label="Edit playlist">${icon('edit')}</button>
        <button class="btn btn-danger" data-act="delete-playlist" data-id="${esc(id)}">${icon('trash', 18)}Delete playlist</button>
      </div>
      ${p.tracks.length ? table(ctx, p.tracks, { key: `playlist:${id}`, label: p.name, playlistId: id })
        : empty('This playlist is empty', 'Find a song, open its menu and choose Add to playlist.', findMusic)}
    </div>`;
}

export function history(ctx) {
  const tracks = ctx.store.recents;
  return `
    <div class="page">
      ${header({ cover: `<span class="art swatch big">${icon('clock', 64)}</span>`, type: 'Your library', title: 'Recently played', sub: tracks.length ? `Your last ${plural(tracks.length, 'song')}` : '' })}
      ${tracks.length ? `
        <div class="actions">${entityPlay('history', 'all', 'Recently played', 'play-big', 26)}
          <button class="btn btn-danger" data-act="clear-history">Clear history</button></div>
        ${trackList(ctx, tracks, { key: 'history:all', label: 'Recently played' })}`
        : empty('Nothing played yet', 'Songs you play show up here so you can find them again.', findMusic)}
    </div>`;
}

export function album(ctx, { id }) {
  return `<div class="page">${ctx.slot(`album:${id}`, () => ctx.catalog.album(id), (a) => `
    ${header({
      cover: art(a.artwork, { size: 500, fallback: 'disc', eager: true }), type: 'Album', title: a.title,
      sub: [a.tracks[0]?.artistId ? `<a href="${link.artist(a.tracks[0].artistId)}">${esc(a.artist)}</a>` : esc(a.artist), a.year && esc(a.year), total(a.tracks)].filter(Boolean).join(' · '),
    })}
    <div class="actions">
      ${a.tracks.length ? `${entityPlay('album', id, a.title, 'play-big', 26)}${shuffle('album', id, a.title)}` : ''}
      <button class="btn" data-act="save-album" data-id="${esc(id)}" aria-pressed="${ctx.store.isAlbumSaved(id)}">${ctx.store.isAlbumSaved(id) ? `${icon('check', 18)}Saved` : `${icon('plus', 18)}Save album`}</button>
      ${a.tracks.length ? downloadEntityButton(ctx, { kind: 'album', id, name: a.title, tracks: a.tracks }) : ''}
    </div>
    ${a.tracks.length ? trackList(ctx, a.tracks, { key: `album:${id}`, label: a.title }, { cover: false, album: false })
      : empty('No songs listed', 'The catalog has this album but none of its songs.')}`, skeleton.page)}</div>`;
}

export function artist(ctx, { id }) {
  return `<div class="page">${ctx.slot(`artist:${id}`, () => ctx.catalog.artist(id), (a) => {
    const following = ctx.store.isFollowingArtist(a.id);
    return `
      ${header({ cover: art(a.artwork, { size: 500, cls: 'round', fallback: 'user', eager: true }), type: 'Artist', title: a.name, sub: esc(a.subscribers ?? ''), about: a.description ?? '', round: true })}
      <div class="actions">
        ${a.topTracks.length ? `${entityPlay('artist', id, a.name, 'play-big', 26)}${shuffle('artist', id, a.name)}` : ''}
        <button class="btn" data-act="follow-artist" data-id="${esc(id)}" aria-pressed="${following}">${following ? `${icon('check', 18)}Following` : 'Follow'}</button>
      </div>
      ${a.topTracks.length ? `<section class="section"><div class="section-head"><h2>Popular</h2></div>${trackList(ctx, a.topTracks.slice(0, 10), { key: `artist:${id}`, label: a.name })}</section>` : ''}
      ${a.albums.length ? shelf('Albums', a.albums.map((x) => albumCard(x, x.year ?? 'Album')).join('')) : ''}
      ${a.singles.length ? shelf('Singles and EPs', a.singles.map((x) => albumCard(x, x.year ?? 'Single')).join('')) : ''}`;
  }, skeleton.page)}</div>`;
}

const LIB_FILTERS = [['playlists', 'Playlists'], ['albums', 'Albums'], ['artists', 'Artists'], ['downloads', 'Downloads']];

export function libraryList(ctx) {
  const { store, state, route } = ctx;
  const f = state.libFilter;
  const here = `#/${route.name}${route.id ? `/${encodeURIComponent(route.id)}` : ''}`;
  const item = (href, cover, name, sub, source) => `
    <a class="lib-item" href="${href}" ${href === here ? 'aria-current="page"' : ''} data-source="${esc(source)}" title="${esc(name)}">
      ${cover}<span><b>${esc(name)}</b><small>${esc(sub)}</small></span></a>`;
  const lists = [];
  if (!f || f === 'downloads') {
    const count = ctx.downloads?.count ?? 0;
    const busy = ctx.downloads?.jobs.length ?? 0;
    lists.push(item('#/downloads', `<span class="art swatch">${icon('download', 24)}</span>`, 'Downloads',
      busy ? `${plural(count, 'song')} · ${plural(busy, 'downloading', 'downloading')}` : `${plural(count, 'song')} · plays offline`, 'downloads:all'));
  }
  if (!f || f === 'playlists') {
    lists.push(item('#/liked', likedArt(), 'Liked songs', plural(store.liked.size, 'song'), 'liked:songs'));
    [...store.playlists].reverse().forEach((p) => lists.push(item(link.playlist(p.id), playlistArt(p, { size: 96 }), p.name, `Playlist · ${plural(p.tracks.length, 'song')}`, `playlist:${p.id}`)));
  }
  if (!f || f === 'albums') store.savedAlbumList().forEach((a) => lists.push(item(link.album(a.id), art(a.artwork, { size: 96, fallback: 'disc' }), a.name, `Album · ${a.artist}`, `album:${a.id}`)));
  if (!f || f === 'artists') store.followedArtistList().reverse().forEach((a) => lists.push(item(link.artist(a.id), art(a.artwork, { size: 96, cls: 'round', fallback: 'user' }), a.name, 'Artist', `artist:${a.id}`)));
  const hint = {
    albums: 'Save an album from its page to keep it here.',
    artists: 'Follow an artist from their page to keep them here.',
  }[f];
  return `
    <div class="lib-head"><h2>Your library</h2>
      <button class="icon-btn" data-act="new-playlist" aria-label="Create playlist">${icon('plus', 20)}</button></div>
    <div class="chips" role="group" aria-label="Filter your library">${LIB_FILTERS.map(([value, label]) => `
      <button class="chip" data-act="lib-filter" data-value="${value}" aria-pressed="${f === value}">${label}</button>`).join('')}</div>
    <nav class="lib-list" aria-label="Your library">${lists.join('')}
      ${!lists.length && hint ? `<p class="nothing">${hint}</p>` : ''}
      ${(!f || f === 'playlists') && !store.playlists.length ? `<div class="lib-start"><b>Make your first playlist</b><p>Name it, then add songs from any song menu.</p><button class="btn btn-primary" data-act="new-playlist">Create playlist</button></div>` : ''}
    </nav>`;
}

export const library = (ctx) => `<div class="page library-page">${libraryList(ctx)}</div>`;
