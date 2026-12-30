// Beatnova app — vanilla JS, no framework. The interesting parts (queue,
// store, providers) are separate testable modules; this file is UI + wiring.

import { Queue } from './player/queue.js';
import { Store } from './store.js';
import { itunesProvider } from './providers/itunes.js';
import { youtubeMusicProvider, isYtmEnabled, setYtmEnabled } from './providers/youtube-music.js';
import { localProvider, searchAll, getProvider } from './providers/index.js';
import logoUrl from '../assets/logo.svg';

const HOME_SECTIONS = [
  { title: 'Moroccan & Arabic', hint: 'From home, with love', seed: 'Saad Lamjarred Moroccan' },
  { title: 'Trending Pop', hint: 'What everyone is playing', seed: 'pop hits' },
  { title: 'Hip-Hop Heat', hint: 'Turn it up', seed: 'hip hop' },
  { title: 'Chill Nova', hint: 'Slow down, float', seed: 'chill lofi' },
];

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function fmtTime(ms) {
  if (ms == null || !Number.isFinite(ms)) return '--:--';
  const total = Math.round(ms / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export function startApp(root) {
  const store = new Store(window.localStorage);
  const queue = new Queue();
  const audio = new Audio();
  audio.volume = store.volume;
  audio.preload = 'auto';

  const state = {
    view: 'home', // home | search | liked | playlists | playlist | local
    playlistId: null,
    searchQuery: '',
    searchResults: [],
    searchState: 'idle', // idle | loading | done | error
    homeSections: new Map(), // title -> tracks | 'loading' | 'error'
    queueOpen: false,
    isPlaying: false,
  };

  root.innerHTML = `
    <div class="layout">
      <aside class="sidebar" id="sidebar"></aside>
      <main class="main" id="main">
        <div class="topbar">
          <label class="search-box">
            <span>⌕</span>
            <input id="search-input" type="search" placeholder="Search songs, artists, your files…" autocomplete="off" />
          </label>
          <div class="spacer"></div>
          <button class="btn" id="add-files-btn" title="Add your own audio files">＋ <span>Add files</span></button>
          <input id="file-input" type="file" accept="audio/*,.mp3,.m4a,.aac,.ogg,.opus,.wav,.flac,.webm" multiple hidden />
        </div>
        <div class="main-inner" id="view"></div>
      </main>
      <footer class="player" id="player"></footer>
    </div>
    <aside class="queue-drawer" id="queue-drawer" aria-label="Play queue"></aside>
    <div class="drag-overlay" id="drag-overlay"><div class="inner">Drop your music 🎵<small>Files stay on your device. Full playback, no upload.</small></div></div>
    <div class="toasts" id="toasts"></div>
  `;

  const viewEl = $('#view', root);
  const sidebarEl = $('#sidebar', root);
  const playerEl = $('#player', root);
  const drawerEl = $('#queue-drawer', root);

  // ---------------- toasts / modal / menu ----------------
  function toast(message) {
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = message;
    $('#toasts', root).appendChild(el);
    setTimeout(() => el.remove(), 3200);
  }

  function openModal({ title, body, inputValue = '', confirmLabel = 'Save', danger = false, onConfirm }) {
    closeModal();
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.id = 'modal-backdrop';
    backdrop.innerHTML = `
      <div class="modal" role="dialog" aria-modal="true">
        <h3>${esc(title)}</h3>
        ${body ? `<p>${esc(body)}</p>` : ''}
        ${inputValue !== null ? `<input type="text" id="modal-input" value="${esc(inputValue)}" maxlength="80" />` : ''}
        <div class="modal-actions">
          <button class="btn" data-act="cancel">Cancel</button>
          <button class="btn ${danger ? '' : 'btn-gradient'}" data-act="confirm" ${danger ? 'style="background:#ff4757;color:#fff"' : ''}>${esc(confirmLabel)}</button>
        </div>
      </div>`;
    document.body.appendChild(backdrop);
    const input = $('#modal-input', backdrop);
    if (input) { input.focus(); input.select(); }
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop) closeModal(); });
    $('[data-act="cancel"]', backdrop).onclick = closeModal;
    $('[data-act="confirm"]', backdrop).onclick = () => {
      const value = input ? input.value.trim() : true;
      if (input && !value) { input.focus(); return; }
      closeModal();
      onConfirm(value);
    };
    if (input) input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') $('[data-act="confirm"]', backdrop).click();
      if (e.key === 'Escape') closeModal();
    });
  }
  function closeModal() { $('#modal-backdrop')?.remove(); }

  let openMenuEl = null;
  function closeMenu() { openMenuEl?.remove(); openMenuEl = null; }
  document.addEventListener('click', (e) => {
    if (openMenuEl && !openMenuEl.contains(e.target)) closeMenu();
  });

  function trackMenu(anchorBtn, track, { playlistId = null } = {}) {
    closeMenu();
    const menu = document.createElement('div');
    menu.className = 'menu';
    const playlistItems = store.playlists.length
      ? store.playlists.map((p) => `<button data-pl="${p.id}">♫&ensp;${esc(p.name)}</button>`).join('')
      : '<div class="menu-label">No playlists yet</div>';
    menu.innerHTML = `
      <button data-act="play">▶&ensp;Play now</button>
      <button data-act="next">⏭&ensp;Play next</button>
      <button data-act="queue">＋&ensp;Add to queue</button>
      <button data-act="like">${store.isLiked(track.id) ? '♥&ensp;Remove from Liked' : '♡&ensp;Add to Liked'}</button>
      <hr />
      <div class="menu-label">Add to playlist</div>
      ${playlistItems}
      <button data-act="new-playlist">＋&ensp;New playlist…</button>
      ${playlistId ? `<hr /><button class="danger" data-act="remove-from-playlist">✕&ensp;Remove from this playlist</button>` : ''}
      ${track.provider === 'local' && localProvider.byId.has(track.id) ? `<button class="danger" data-act="remove-local">✕&ensp;Remove file from Beatnova</button>` : ''}
    `;
    document.body.appendChild(menu);
    const rect = anchorBtn.getBoundingClientRect();
    menu.style.top = `${Math.min(rect.bottom + 6, window.innerHeight - menu.offsetHeight - 12)}px`;
    menu.style.left = `${Math.max(8, Math.min(rect.right - menu.offsetWidth, window.innerWidth - menu.offsetWidth - 12))}px`;
    openMenuEl = menu;

    menu.addEventListener('click', (e) => {
      const plBtn = e.target.closest('[data-pl]');
      if (plBtn) {
        const added = store.addToPlaylist(plBtn.dataset.pl, track);
        toast(added ? `Added to ${store.getPlaylist(plBtn.dataset.pl)?.name}` : 'Already in that playlist');
        closeMenu();
        renderSidebar();
        return;
      }
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (!act) return;
      closeMenu();
      if (act === 'play') playTracks([track], 0);
      if (act === 'next') { queue.playNext(track); toast('Playing next'); renderQueue(); renderPlayer(); }
      if (act === 'queue') { queue.add(track); toast('Added to queue'); renderQueue(); renderPlayer(); }
      if (act === 'like') {
        toast(store.toggleLike(track) ? 'Added to Liked ♥' : 'Removed from Liked');
        renderAll();
      }
      if (act === 'new-playlist') {
        openModal({
          title: 'New playlist', body: '', inputValue: '', confirmLabel: 'Create',
          onConfirm: (name) => {
            const playlist = store.createPlaylist(name);
            if (playlist) { store.addToPlaylist(playlist.id, track); toast(`Created “${name}”`); renderSidebar(); }
          },
        });
      }
      if (act === 'remove-from-playlist') {
        store.removeFromPlaylist(playlistId, track.id);
        toast('Removed from playlist');
        renderAll();
      }
      if (act === 'remove-local') {
        localProvider.removeTrack(track.id);
        toast('File removed from Beatnova');
        renderAll();
      }
    });
  }

  // ---------------- playback ----------------
  async function playCurrent() {
    const track = queue.current;
    if (!track) return;
    if (track.needsReAdd) {
      toast('That local file needs re-adding — drop it in again 🎵');
      go('local');
      return;
    }
    const provider = getProvider(track.provider) ?? itunesProvider;
    let url;
    try {
      url = await provider.getStreamUrl(track);
    } catch (err) {
      toast(err?.message ?? 'That track went supernova. Try again.');
      return;
    }
    if (!url) { toast('That track went supernova. Try again.'); return; }
    if (audio.src !== url) audio.src = url;
    try {
      await audio.play();
      store.addRecent(track);
      updateMediaSession(track);
    } catch {
      toast('Playback was blocked — press play again');
    }
    renderPlayer();
    markPlayingRows();
  }

  function playTracks(tracks, startAt = 0) {
    const playable = tracks.filter((t) => !t.needsReAdd);
    if (!playable.length) {
      toast('Nothing playable here yet — local files need re-adding');
      return;
    }
    const startTrack = tracks[startAt];
    const startIndex = Math.max(0, playable.indexOf(startTrack));
    queue.set(playable, startIndex);
    playCurrent();
    renderQueue();
  }

  function togglePlay() {
    if (!queue.current) {
      // Nothing queued: play recents or first home section as a starter.
      const starter = store.recents.filter((t) => !t.needsReAdd);
      if (starter.length) { playTracks(starter, 0); return; }
      toast('Pick a song first 🎵');
      return;
    }
    if (audio.paused) playCurrent();
    else { audio.pause(); renderPlayer(); markPlayingRows(); }
  }

  function nextTrack(auto = false) {
    const next = queue.next({ auto });
    if (next) playCurrent();
    else { audio.pause(); audio.currentTime = 0; state.isPlaying = false; }
    renderPlayer();
    renderQueue();
    markPlayingRows();
  }

  function prevTrack() {
    if (audio.currentTime > 3) { audio.currentTime = 0; return; }
    queue.prev();
    playCurrent();
    renderPlayer();
    renderQueue();
    markPlayingRows();
  }

  function updateMediaSession(track) {
    if (!('mediaSession' in navigator)) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title,
      artist: track.artist,
      album: track.album || 'Beatnova',
      artwork: track.artwork ? [{ src: track.artwork, sizes: '400x400', type: 'image/jpeg' }] : [],
    });
    navigator.mediaSession.setActionHandler('play', () => audio.play());
    navigator.mediaSession.setActionHandler('pause', () => audio.pause());
    navigator.mediaSession.setActionHandler('nexttrack', () => nextTrack(false));
    navigator.mediaSession.setActionHandler('previoustrack', () => prevTrack());
  }

  audio.addEventListener('play', () => { state.isPlaying = true; renderPlayer(); markPlayingRows(); });
  audio.addEventListener('pause', () => { state.isPlaying = false; renderPlayer(); markPlayingRows(); });
  audio.addEventListener('ended', () => nextTrack(true));
  let streamRetriedId = null;
  audio.addEventListener('error', async () => {
    const track = queue.current;
    // Stream URLs expire: refetch once before giving up on the track.
    if (track?.provider === 'ytmusic' && streamRetriedId !== track.id) {
      streamRetriedId = track.id;
      try {
        const url = await youtubeMusicProvider.getStreamUrl(track, { forceRefresh: true });
        audio.src = url;
        await audio.play();
        return;
      } catch { /* fall through to skip */ }
    }
    if (track) toast('That track went supernova. Skipping…');
    if (queue.length > 1) nextTrack(true);
  });
  audio.addEventListener('timeupdate', updateSeek);
  audio.addEventListener('loadedmetadata', () => {
    const track = queue.current;
    if (track && track.provider === 'local' && Number.isFinite(audio.duration)) {
      track.durationMs = Math.round(audio.duration * 1000);
    }
    updateSeek();
  });

  function updateSeek() {
    const seek = $('#seek', playerEl);
    if (!seek || document.activeElement === seek) return;
    const duration = audio.duration || 0;
    seek.max = String(duration || 0);
    seek.value = String(audio.currentTime || 0);
    paintRange(seek);
    const cur = $('#time-current', playerEl);
    const tot = $('#time-total', playerEl);
    if (cur) cur.textContent = fmtTime(audio.currentTime * 1000);
    if (tot) tot.textContent = duration ? fmtTime(duration * 1000) : fmtTime(queue.current?.durationMs);
  }

  function paintRange(input) {
    const max = Number(input.max) || 1;
    const pct = Math.min(100, Math.max(0, (Number(input.value) / max) * 100));
    input.style.background =
      `linear-gradient(90deg, #ff2e88, #ff6a00 ${pct}%, var(--surface-raised) ${pct}%)`;
  }

  function markPlayingRows() {
    const currentId = queue.current?.id;
    viewEl.querySelectorAll('[data-track-id]').forEach((el) => {
      el.classList.toggle('playing', el.dataset.trackId === currentId);
    });
  }

  // ---------------- shared track UI ----------------
  function badges(track) {
    if (track.needsReAdd) return '<span class="badge badge-readd">Re-add file</span>';
    if (track.isPreview) return '<span class="badge badge-preview">30s preview</span>';
    if (track.provider === 'ytmusic') return '<span class="badge badge-ytm">YouTube Music · full</span>';
    if (track.provider === 'local') return '<span class="badge badge-local">Local · full</span>';
    return '';
  }

  function artHtml(track, cls = 'thumb') {
    if (track.artwork) return `<img class="${cls}" src="${esc(track.artwork)}" alt="" loading="lazy" />`;
    const letter = esc((track.title || 'B').trim().charAt(0).toUpperCase() || 'B');
    return `<div class="${cls === 'art' ? 'art-placeholder' : 'thumb-placeholder'}">${letter}</div>`;
  }

  function trackRow(track, index, list, { playlistId = null, showAlbum = true } = {}) {
    const liked = store.isLiked(track.id);
    const isCurrent = queue.current?.id === track.id;
    return `
      <div class="track-row ${isCurrent ? 'playing' : ''}" data-track-id="${esc(track.id)}" data-index="${index}">
        <div class="thumb-wrap">
          ${artHtml(track)}
          <button class="row-play" data-row-play title="Play">${isCurrent && state.isPlaying ? '❚❚' : '▶'}</button>
        </div>
        <div class="track-meta">
          <div class="track-title"><span>${esc(track.title)}</span>${badges(track)}${isCurrent && state.isPlaying ? '<span class="eq"><i></i><i></i><i></i></span>' : ''}</div>
          <div class="track-artist">${esc(track.artist)}</div>
        </div>
        ${showAlbum ? `<div class="track-album">${esc(track.album ?? '')}</div>` : '<div></div>'}
        <div class="track-duration">${track.isPreview ? '0:30' : fmtTime(track.durationMs)}</div>
        <div class="like-cell"><button class="icon-btn ${liked ? 'liked' : ''}" data-row-like title="${liked ? 'Remove from Liked' : 'Add to Liked'}">${liked ? '♥' : '♡'}</button></div>
        <div><button class="icon-btn" data-row-menu title="More actions">⋯</button></div>
      </div>`;
  }

  function bindTrackList(container, list, { playlistId = null } = {}) {
    container.querySelectorAll('.track-row').forEach((row) => {
      const track = list[Number(row.dataset.index)];
      if (!track) return;
      const play = () => {
        if (queue.current?.id === track.id) togglePlay();
        else playTracks(list, Number(row.dataset.index));
      };
      row.addEventListener('dblclick', play);
      row.querySelector('[data-row-play]').addEventListener('click', play);
      row.querySelector('[data-row-like]')?.addEventListener('click', () => {
        toast(store.toggleLike(track) ? 'Added to Liked ♥' : 'Removed from Liked');
        renderAll();
      });
      row.querySelector('[data-row-menu]').addEventListener('click', (e) => {
        e.stopPropagation();
        trackMenu(e.currentTarget, track, { playlistId });
      });
    });
  }

  function cardHtml(track, index) {
    const isCurrent = queue.current?.id === track.id;
    return `
      <button class="card ${isCurrent ? 'playing' : ''}" data-track-id="${esc(track.id)}" data-card-index="${index}">
        ${artHtml(track, 'art')}
        <span class="card-play">${isCurrent && state.isPlaying ? '❚❚' : '▶'}</span>
        <div class="card-title">${esc(track.title)}</div>
        <div class="card-artist">${esc(track.artist)} ${track.isPreview ? '· 30s preview' : ''}</div>
      </button>`;
  }

  function bindCards(container, list) {
    container.querySelectorAll('[data-card-index]').forEach((card) => {
      card.addEventListener('click', () => {
        const track = list[Number(card.dataset.cardIndex)];
        if (queue.current?.id === track.id) togglePlay();
        else playTracks(list, Number(card.dataset.cardIndex));
      });
    });
  }

  function emptyState(big, title, body, buttonLabel = '', action = '') {
    return `
      <div class="empty-state">
        <div class="big">${big}</div>
        <h3>${esc(title)}</h3>
        <p>${esc(body)}</p>
        ${buttonLabel ? `<button class="btn btn-gradient" data-empty-action="${action}">${esc(buttonLabel)}</button>` : ''}
      </div>`;
  }

  // ---------------- views ----------------
  function go(view, playlistId = null) {
    state.view = view;
    state.playlistId = playlistId;
    renderAll();
    $('#main', root).scrollTop = 0;
  }

  function renderSidebar() {
    const nav = [
      ['home', '⌂', 'Home'],
      ['search', '⌕', 'Search'],
      ['liked', '♥', 'Liked Songs', store.liked.size],
      ['local', '▤', 'Local Files', localProvider.tracks.length],
    ];
    sidebarEl.innerHTML = `
      <div class="brand">
        <img src="${logoUrl}" alt="Beatnova logo" />
        <div>
          <div class="wordmark">Beat<span class="nova">nova</span></div>
          <div class="tagline">Feel the beat. Own the music.</div>
        </div>
      </div>
      ${nav.map(([view, icon, label, count]) => `
        <button class="nav-item ${state.view === view ? 'active' : ''}" data-nav="${view}">
          <span class="nav-icon">${icon}</span><span class="nav-label">${label}</span>
          ${count ? `<span class="nav-count">${count}</span>` : ''}
        </button>`).join('')}
      <div class="sidebar-heading">Playlists
        <button id="new-playlist-btn" title="New playlist">＋</button>
      </div>
      ${store.playlists.length
        ? store.playlists.map((p) => `
          <button class="playlist-link ${state.view === 'playlist' && state.playlistId === p.id ? 'active' : ''}" data-playlist="${p.id}">
            <span class="pl-dot">♫</span><span class="pl-name">${esc(p.name)}</span>
            <span class="nav-count">${p.tracks.length}</span>
          </button>`).join('')
        : '<div class="sidebar-empty">No playlists yet.<br />Hit ＋ to make your first.</div>'}
      <div class="sidebar-foot">
        <b>Free &amp; open source.</b><br />
        Full songs via YouTube Music where available, previews as fallback, your files always in full.
        <label class="ytm-toggle">
          <input type="checkbox" id="ytm-toggle" ${isYtmEnabled() ? 'checked' : ''} />
          <span>YouTube Music provider</span>
        </label>
      </div>`;
    sidebarEl.querySelectorAll('[data-nav]').forEach((btn) => {
      btn.onclick = () => go(btn.dataset.nav);
    });
    sidebarEl.querySelectorAll('[data-playlist]').forEach((btn) => {
      btn.onclick = () => go('playlist', btn.dataset.playlist);
    });
    $('#new-playlist-btn', sidebarEl).onclick = () => {
      openModal({
        title: 'New playlist', body: '', inputValue: '', confirmLabel: 'Create',
        onConfirm: (name) => {
          const playlist = store.createPlaylist(name);
          if (playlist) { toast(`Created “${name}”`); go('playlist', playlist.id); }
        },
      });
    };
    const ytmToggle = $('#ytm-toggle', sidebarEl);
    if (ytmToggle) ytmToggle.onchange = () => {
      setYtmEnabled(ytmToggle.checked);
      state.homeSections.clear();
      toast(ytmToggle.checked ? 'YouTube Music provider on 🎵' : 'YouTube Music provider off — previews + local files');
      renderAll();
      if (state.searchQuery.trim()) runSearch(state.searchQuery);
    };
  }

  async function loadHomeSection(section) {
    if (state.homeSections.has(section.title)) return;
    state.homeSections.set(section.title, 'loading');
    try {
      // Full songs first (YouTube Music), previews as honest fallback.
      let tracks = [];
      if (isYtmEnabled() && youtubeMusicProvider.availability().available) {
        tracks = await youtubeMusicProvider.homeSection(section.seed, { limit: 12 }).catch(() => []);
      }
      if (!tracks.length) tracks = await itunesProvider.homeSection(section.seed, { limit: 12 });
      state.homeSections.set(section.title, tracks);
    } catch {
      state.homeSections.set(section.title, 'error');
    }
    if (state.view === 'home') renderView();
  }

  function renderHome() {
    const recents = store.recents.slice(0, 12);
    viewEl.innerHTML = `
      <h1 class="page-title">Feel the beat. <span style="background:var(--gradient);-webkit-background-clip:text;background-clip:text;color:transparent">Own the music.</span></h1>
      <p class="page-sub">Free, open-source, no ads, no account. <b>Full songs</b> via
      YouTube Music where available, honest <b>30-second previews</b> as fallback,
      and your own files always in full.</p>
      ${recents.length ? `
        <section class="section">
          <div class="section-head"><h2>Recently played</h2>
            <button class="play-all" data-play-recents>▶ Play all</button></div>
          <div class="card-row" data-recents>${recents.map((t, i) => cardHtml(t, i)).join('')}</div>
        </section>` : ''}
      ${HOME_SECTIONS.map((section) => {
        const data = state.homeSections.get(section.title);
        let body;
        if (!data || data === 'loading') {
          body = `<div class="skeleton-row">${'<div class="skeleton"></div>'.repeat(5)}</div>`;
        } else if (data === 'error') {
          body = `<div class="loading-note">Couldn't load this row — check your connection.
            <button class="play-all" data-retry="${esc(section.title)}">Retry</button></div>`;
        } else if (!data.length) {
          body = '<div class="loading-note">Nothing here right now.</div>';
        } else {
          body = `<div class="card-row" data-section="${esc(section.title)}">${data.map((t, i) => cardHtml(t, i)).join('')}</div>`;
        }
        return `
          <section class="section">
            <div class="section-head"><h2>${esc(section.title)}</h2><span class="hint">${esc(section.hint)}</span>
              ${Array.isArray(data) && data.length ? `<button class="play-all" data-play-section="${esc(section.title)}">▶ Play all</button>` : ''}
            </div>
            ${body}
          </section>`;
      }).join('')}`;

    if (recents.length) {
      bindCards($('[data-recents]', viewEl), recents);
      $('[data-play-recents]', viewEl).onclick = () => playTracks(recents, 0);
    }
    HOME_SECTIONS.forEach((section) => {
      const data = state.homeSections.get(section.title);
      if (Array.isArray(data)) {
        const row = viewEl.querySelector(`[data-section="${CSS.escape(section.title)}"]`);
        if (row) bindCards(row, data);
        const playAll = viewEl.querySelector(`[data-play-section="${CSS.escape(section.title)}"]`);
        if (playAll) playAll.onclick = () => playTracks(data, 0);
      } else if (data === 'error') {
        const retry = viewEl.querySelector(`[data-retry="${CSS.escape(section.title)}"]`);
        if (retry) retry.onclick = () => { state.homeSections.delete(section.title); loadHomeSection(section); renderView(); };
      } else {
        loadHomeSection(section);
      }
    });
  }

  function renderSearch() {
    let body;
    if (!state.searchQuery.trim()) {
      body = emptyState('⌕', 'Search Beatnova',
        'Songs, artists, albums — plus your own local files. Full songs via YouTube Music where available; previews are badged.');
    } else if (state.searchState === 'loading') {
      body = '<div class="loading-note">Searching the nova…</div>';
    } else if (state.searchState === 'error') {
      body = emptyState('💥', 'That search went supernova',
        'The catalog provider did not answer. Check your connection and try again.', 'Try again', 'retry-search');
    } else if (!state.searchResults.length) {
      body = emptyState('🌌', `Nothing found for “${state.searchQuery}”`,
        'Try another spelling, or drop the file in yourself for full playback.', 'Add your files', 'add-files');
    } else {
      body = `<div class="track-list" data-search-list>
        ${state.searchResults.map((t, i) => trackRow(t, i, state.searchResults)).join('')}
      </div>`;
    }
    viewEl.innerHTML = `
      <h1 class="page-title">Search</h1>
      <p class="page-sub">${state.searchQuery
        ? `Results for <b>“${esc(state.searchQuery)}”</b> — <span class="badge badge-ytm">YouTube Music · full</span> plays in full, <span class="badge badge-preview">30s preview</span> is a preview.${state.searchErrors?.length ? `<br />${esc(state.searchErrors[0].message)}` : ''}`
        : 'Type above to search. Your local files are searched too.'}</p>
      ${body}`;
    const list = $('[data-search-list]', viewEl);
    if (list) bindTrackList(list, state.searchResults);
    bindEmptyActions();
  }

  function renderLiked() {
    const tracks = store.likedTracks();
    viewEl.innerHTML = `
      <div class="playlist-hero">
        <div class="hero-art">♥</div>
        <div>
          <h1>Liked Songs</h1>
          <div class="hero-sub">${tracks.length} song${tracks.length === 1 ? '' : 's'} · saved on this device</div>
          ${tracks.length ? `<div class="hero-actions">
            <button class="btn btn-gradient" data-play-liked>▶ Play</button>
            <button class="btn" data-shuffle-liked>⤨ Shuffle play</button>
          </div>` : ''}
        </div>
      </div>
      ${tracks.length
        ? `<div class="track-list" data-liked-list>${tracks.map((t, i) => trackRow(t, i, tracks)).join('')}</div>`
        : emptyState('♥', 'No liked songs yet',
            'Tap the heart on any track and it lives here — your library, owned by you, no account needed.',
            'Find music', 'go-search')}`;
    const list = $('[data-liked-list]', viewEl);
    if (list) bindTrackList(list, tracks);
    $('[data-play-liked]', viewEl)?.addEventListener('click', () => playTracks(tracks, 0));
    $('[data-shuffle-liked]', viewEl)?.addEventListener('click', () => {
      queue.setShuffle(true);
      playTracks(tracks, Math.floor(Math.random() * tracks.length));
      renderPlayer();
    });
    bindEmptyActions();
  }

  function renderPlaylist() {
    const playlist = store.getPlaylist(state.playlistId);
    if (!playlist) { go('home'); return; }
    const tracks = playlist.tracks;
    viewEl.innerHTML = `
      <div class="playlist-hero">
        <div class="hero-art">♫</div>
        <div>
          <h1>${esc(playlist.name)}</h1>
          <div class="hero-sub">${tracks.length} song${tracks.length === 1 ? '' : 's'} · saved on this device</div>
          <div class="hero-actions">
            ${tracks.length ? '<button class="btn btn-gradient" data-play-playlist>▶ Play</button>' : ''}
            <button class="btn" data-rename-playlist>✎ Rename</button>
            <button class="btn" data-delete-playlist>✕ Delete</button>
          </div>
        </div>
      </div>
      ${tracks.length
        ? `<div class="track-list" data-playlist-list>${tracks.map((t, i) => trackRow(t, i, tracks, { playlistId: playlist.id })).join('')}</div>`
        : emptyState('♫', 'This playlist is empty',
            'Search for a song, hit ⋯, and add it here. Or drop your own files in Local Files.',
            'Search music', 'go-search')}`;
    const list = $('[data-playlist-list]', viewEl);
    if (list) bindTrackList(list, tracks, { playlistId: playlist.id });
    $('[data-play-playlist]', viewEl)?.addEventListener('click', () => playTracks(tracks, 0));
    $('[data-rename-playlist]', viewEl).onclick = () => {
      openModal({
        title: 'Rename playlist', body: '', inputValue: playlist.name, confirmLabel: 'Rename',
        onConfirm: (name) => { store.renamePlaylist(playlist.id, name); renderAll(); },
      });
    };
    $('[data-delete-playlist]', viewEl).onclick = () => {
      openModal({
        title: `Delete “${playlist.name}”?`, body: 'The playlist goes away. The songs themselves stay in your library.',
        inputValue: null, confirmLabel: 'Delete', danger: true,
        onConfirm: () => { store.deletePlaylist(playlist.id); toast('Playlist deleted'); go('home'); },
      });
    };
    bindEmptyActions();
  }

  function renderLocal() {
    const tracks = localProvider.tracks;
    viewEl.innerHTML = `
      <h1 class="page-title">Local Files</h1>
      <p class="page-sub">Your music, full playback, nothing uploaded. Files live in this
      session — after a reload, drop them in again and Beatnova remembers your likes and playlists.</p>
      <div class="dropzone" id="dropzone">
        <div class="big">🎵</div>
        <h3>Drop audio files here</h3>
        <p>MP3, M4A, FLAC, OGG, WAV and friends. Name files “Artist - Title” and Beatnova reads it.</p>
        <button class="btn btn-gradient" data-add-files>Choose files</button>
      </div>
      ${tracks.length ? `
        <section class="section">
          <div class="section-head"><h2>Your files</h2><span class="hint">${tracks.length} track${tracks.length === 1 ? '' : 's'}</span>
            <button class="play-all" data-play-local>▶ Play all</button></div>
          <div class="track-list" data-local-list>${tracks.map((t, i) => trackRow(t, i, tracks)).join('')}</div>
        </section>`
        : emptyState('▤', 'No local files yet',
            'This is where Beatnova is already a full player: your own collection, no previews, no limits.')}`;
    const zone = $('#dropzone', viewEl);
    zone.querySelector('[data-add-files]').onclick = () => $('#file-input', root).click();
    zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('dragging'); });
    zone.addEventListener('dragleave', () => zone.classList.remove('dragging'));
    zone.addEventListener('drop', (e) => {
      e.preventDefault();
      zone.classList.remove('dragging');
      addLocalFiles(e.dataTransfer.files);
    });
    const list = $('[data-local-list]', viewEl);
    if (list) bindTrackList(list, tracks);
    $('[data-play-local]', viewEl)?.addEventListener('click', () => playTracks(tracks, 0));
    fillLocalDurations(tracks);
  }

  // Read durations for local files once, without disturbing playback.
  function fillLocalDurations(tracks) {
    tracks.filter((t) => t.durationMs == null && t.streamUrl).forEach((track) => {
      const probe = new Audio();
      probe.preload = 'metadata';
      probe.src = track.streamUrl;
      probe.addEventListener('loadedmetadata', () => {
        if (Number.isFinite(probe.duration)) {
          track.durationMs = Math.round(probe.duration * 1000);
          if (state.view === 'local') renderView();
        }
      }, { once: true });
    });
  }

  function bindEmptyActions() {
    viewEl.querySelectorAll('[data-empty-action]').forEach((btn) => {
      btn.onclick = () => {
        const action = btn.dataset.emptyAction;
        if (action === 'go-search') { go('search'); $('#search-input', root).focus(); }
        if (action === 'add-files') $('#file-input', root).click();
        if (action === 'retry-search') runSearch(state.searchQuery);
      };
    });
  }

  function renderView() {
    if (state.view === 'home') renderHome();
    else if (state.view === 'search') renderSearch();
    else if (state.view === 'liked') renderLiked();
    else if (state.view === 'playlist') renderPlaylist();
    else if (state.view === 'local') renderLocal();
    markPlayingRows();
  }

  // ---------------- player bar + queue drawer ----------------
  function renderPlayer() {
    const track = queue.current;
    const liked = track ? store.isLiked(track.id) : false;
    playerEl.innerHTML = `
      <div class="now-playing">
        ${track ? `
          ${artHtml(track)}
          <div class="np-meta">
            <div class="np-title">${esc(track.title)}</div>
            <div class="np-artist">${esc(track.artist)} ${badges(track)}</div>
          </div>
          <button class="icon-btn ${liked ? 'liked' : ''}" id="np-like" title="${liked ? 'Remove from Liked' : 'Add to Liked'}">${liked ? '♥' : '♡'}</button>`
        : `
          <div class="thumb-placeholder">B</div>
          <div class="np-empty"><b style="color:var(--text)">Nothing playing</b><br />Pick a song and explode.</div>`}
      </div>
      <div class="controls">
        <div class="control-buttons">
          <button class="ctrl-btn ${queue.shuffle ? 'active' : ''}" id="btn-shuffle" title="Shuffle">⤨</button>
          <button class="ctrl-btn" id="btn-prev" title="Previous">⏮</button>
          <button class="play-btn" id="btn-play" title="${state.isPlaying ? 'Pause' : 'Play'}">${state.isPlaying ? '❚❚' : '▶'}</button>
          <button class="ctrl-btn" id="btn-next" title="Next">⏭</button>
          <button class="ctrl-btn ${queue.repeat !== 'off' ? 'active' : ''}" id="btn-repeat" title="Repeat: ${queue.repeat}">
            ↻${queue.repeat === 'one' ? '<span class="repeat-one">1</span>' : ''}
          </button>
        </div>
        <div class="seek-row">
          <span class="time" id="time-current">0:00</span>
          <input class="seek" id="seek" type="range" min="0" max="0" step="0.1" value="0" aria-label="Seek" />
          <span class="time" id="time-total">${track ? (track.isPreview ? '0:30' : fmtTime(track.durationMs)) : '0:00'}</span>
        </div>
      </div>
      <div class="player-right">
        <button class="ctrl-btn ${state.queueOpen ? 'active' : ''}" id="btn-queue" title="Queue">☰</button>
        <div class="volume-wrap">
          <button class="ctrl-btn" id="btn-mute" title="Mute / unmute">${audio.muted || audio.volume === 0 ? '🔇' : '🔊'}</button>
          <input id="volume" type="range" min="0" max="1" step="0.01" value="${audio.volume}" aria-label="Volume" />
        </div>
      </div>`;

    $('#btn-play', playerEl).onclick = togglePlay;
    $('#btn-next', playerEl).onclick = () => nextTrack(false);
    $('#btn-prev', playerEl).onclick = prevTrack;
    $('#btn-shuffle', playerEl).onclick = () => {
      queue.setShuffle(!queue.shuffle);
      toast(queue.shuffle ? 'Shuffle on ⤨' : 'Shuffle off');
      renderPlayer(); renderQueue();
    };
    $('#btn-repeat', playerEl).onclick = () => {
      toast(`Repeat: ${queue.cycleRepeat()}`);
      renderPlayer();
    };
    $('#btn-queue', playerEl).onclick = () => {
      state.queueOpen = !state.queueOpen;
      renderQueue(); renderPlayer();
    };
    $('#np-like', playerEl)?.addEventListener('click', () => {
      if (!track) return;
      toast(store.toggleLike(track) ? 'Added to Liked ♥' : 'Removed from Liked');
      renderAll();
    });
    const seek = $('#seek', playerEl);
    seek.addEventListener('input', () => {
      paintRange(seek);
      $('#time-current', playerEl).textContent = fmtTime(Number(seek.value) * 1000);
    });
    seek.addEventListener('change', () => { audio.currentTime = Number(seek.value); });
    const volume = $('#volume', playerEl);
    paintRange(volume);
    volume.addEventListener('input', () => {
      audio.volume = Number(volume.value);
      audio.muted = false;
      store.setVolume(audio.volume);
      paintRange(volume);
    });
    $('#btn-mute', playerEl).onclick = () => { audio.muted = !audio.muted; renderPlayer(); };
    updateSeek();
  }

  function renderQueue() {
    drawerEl.classList.toggle('open', state.queueOpen);
    const upcoming = queue.upcoming();
    drawerEl.innerHTML = `
      <div class="queue-head">
        <h3>Queue ${upcoming.length ? `<span style="color:var(--text-muted);font-size:14px">· ${upcoming.length}</span>` : ''}</h3>
        <div>
          ${upcoming.length ? '<button class="btn" id="queue-clear" style="padding:7px 14px;font-size:13px">Clear</button>' : ''}
          <button class="icon-btn" id="queue-close" title="Close queue">✕</button>
        </div>
      </div>
      <div class="queue-list">
        ${upcoming.length ? upcoming.map(({ track, pos, isCurrent }) => `
          <div class="queue-item ${isCurrent ? 'current' : ''}" data-pos="${pos}">
            ${artHtml(track)}
            <div style="min-width:0">
              <div class="q-title">${esc(track.title)} ${isCurrent && state.isPlaying ? '<span class="eq"><i></i><i></i><i></i></span>' : ''}</div>
              <div class="q-artist">${esc(track.artist)}${track.isPreview ? ' · 30s preview' : ''}</div>
            </div>
            <div class="queue-actions">
              <button data-q-up title="Move up" ${pos === 0 ? 'disabled style="opacity:.3"' : ''}>↑</button>
              <button data-q-down title="Move down" ${pos === upcoming.length - 1 ? 'disabled style="opacity:.3"' : ''}>↓</button>
            </div>
            <div class="queue-actions"><button data-q-remove title="Remove from queue">✕</button></div>
          </div>`).join('')
        : '<div class="queue-empty">Queue is empty.<br />Play something, or add tracks with ⋯ → Add to queue.</div>'}
      </div>`;
    $('#queue-close', drawerEl).onclick = () => { state.queueOpen = false; renderQueue(); renderPlayer(); };
    $('#queue-clear', drawerEl)?.addEventListener('click', () => {
      const current = queue.current;
      queue.clear();
      if (current) queue.set([current], 0);
      renderQueue(); renderPlayer();
      toast('Queue cleared');
    });
    drawerEl.querySelectorAll('.queue-item').forEach((item) => {
      const pos = Number(item.dataset.pos);
      item.addEventListener('dblclick', () => {
        queue.index = pos;
        playCurrent(); renderQueue(); renderPlayer();
      });
      item.querySelector('[data-q-up]')?.addEventListener('click', () => { queue.move(pos, pos - 1); renderQueue(); });
      item.querySelector('[data-q-down]')?.addEventListener('click', () => { queue.move(pos, pos + 1); renderQueue(); });
      item.querySelector('[data-q-remove]')?.addEventListener('click', () => {
        const wasCurrent = pos === queue.index;
        queue.removeAt(pos);
        if (wasCurrent) {
          if (queue.current) playCurrent();
          else { audio.pause(); audio.removeAttribute('src'); }
        }
        renderQueue(); renderPlayer(); markPlayingRows();
      });
    });
  }

  function renderAll() {
    renderSidebar();
    renderView();
    renderPlayer();
    renderQueue();
  }

  // ---------------- search ----------------
  let searchTimer = null;
  let searchAbort = null;
  async function runSearch(query) {
    state.searchQuery = query;
    if (!query.trim()) {
      state.searchResults = [];
      state.searchState = 'idle';
      if (state.view === 'search') renderView();
      return;
    }
    state.searchState = 'loading';
    if (state.view === 'search') renderView();
    searchAbort?.abort();
    searchAbort = new AbortController();
    try {
      const { tracks, errors } = await searchAll(query, { signal: searchAbort.signal });
      if (state.searchQuery !== query) return;
      state.searchResults = tracks;
      state.searchErrors = errors;
      state.searchState = tracks.length || !errors.length ? 'done' : 'error';
    } catch (err) {
      if (err?.name === 'AbortError') return;
      state.searchState = 'error';
    }
    if (state.view === 'search') renderView();
  }

  const searchInput = $('#search-input', root);
  searchInput.addEventListener('input', () => {
    const query = searchInput.value;
    if (state.view !== 'search') { state.view = 'search'; renderSidebar(); }
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => runSearch(query), 350);
    state.searchQuery = query;
    renderView();
  });
  searchInput.addEventListener('focus', () => {
    if (state.view !== 'search') go('search');
  });

  // ---------------- local files ----------------
  function addLocalFiles(fileList) {
    const files = [...(fileList ?? [])];
    if (!files.length) return;
    const added = localProvider.addFiles(files);
    if (added.length) {
      toast(`Added ${added.length} file${added.length === 1 ? '' : 's'} 🎵 Full playback, all yours.`);
      go('local');
    } else {
      toast('No audio files in there — try MP3, FLAC, M4A…');
    }
  }

  $('#add-files-btn', root).onclick = () => $('#file-input', root).click();
  $('#file-input', root).addEventListener('change', (e) => {
    addLocalFiles(e.target.files);
    e.target.value = '';
  });

  let dragDepth = 0;
  window.addEventListener('dragenter', (e) => {
    if (![...(e.dataTransfer?.types ?? [])].includes('Files')) return;
    dragDepth += 1;
    $('#drag-overlay', root).classList.add('show');
  });
  window.addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) $('#drag-overlay', root).classList.remove('show');
  });
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    dragDepth = 0;
    $('#drag-overlay', root).classList.remove('show');
    addLocalFiles(e.dataTransfer.files);
  });

  // ---------------- keyboard shortcuts ----------------
  document.addEventListener('keydown', (e) => {
    const target = e.target;
    const typing = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target.isContentEditable;
    if (typing) return;
    if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
    else if (e.key === 'ArrowRight') { audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + 10); }
    else if (e.key === 'ArrowLeft') { audio.currentTime = Math.max(0, audio.currentTime - 10); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); audio.volume = Math.min(1, audio.volume + 0.05); store.setVolume(audio.volume); renderPlayer(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); audio.volume = Math.max(0, audio.volume - 0.05); store.setVolume(audio.volume); renderPlayer(); }
    else if (e.key.toLowerCase() === 'n') nextTrack(false);
    else if (e.key.toLowerCase() === 'p') prevTrack();
    else if (e.key.toLowerCase() === 'q') { state.queueOpen = !state.queueOpen; renderQueue(); renderPlayer(); }
    else if (e.key === '/') { e.preventDefault(); searchInput.focus(); }
    else if (e.key === 'Escape') { closeMenu(); closeModal(); }
  });

  renderAll();
}
