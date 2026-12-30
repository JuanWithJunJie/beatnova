// Beatnova app — vanilla JS, no framework. The interesting parts (queue,
// store, providers) are separate testable modules; this file is UI + wiring.

import { Queue } from './player/queue.js';
import { PlaybackGuard, isAutoplayBlock } from './player/playback-guard.js';
import { Store, playlistArtwork } from './store.js';
import { AUTH_CONFIG, isProviderConfigured } from './config/auth.js';
import { buildAuthUrl, parseAuthCallback, fetchProfile, makeGuestProfile, makeState, loadSession, saveSession, clearSession } from './auth.js';
import { ACCENTS, loadSettings, saveSettings, applySettings } from './customize.js';
import { fetchLrclibLyrics, parsePlainLyrics, activeLineIndex } from './lyrics.js';
import { itunesProvider } from './providers/itunes.js';
import { youtubeMusicProvider, isYtmEnabled, setYtmEnabled } from './providers/youtube-music.js';
import { localProvider, searchAll, getProvider } from './providers/index.js';
import logoUrl from '../assets/logo.svg';
import { icon } from './ui/icons.js';
import { paletteFromImage, FALLBACK_PALETTE } from './ui/cover-colors.js';
import { createVisualizer, BAR_COUNT } from './ui/visualizer.js';

const HOME_SECTIONS = [
  { title: 'Moroccan & Arabic', seed: 'Saad Lamjarred Moroccan' },
  { title: 'Trending Pop', seed: 'pop hits' },
  { title: 'Hip-Hop', seed: 'hip hop' },
  { title: 'Chill', seed: 'chill lofi' },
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

  const settings = loadSettings(window.localStorage);
  applySettings(settings, document.documentElement);
  let session = loadSession(window.localStorage);

  const state = {
    view: 'home', // home | search | trending | liked | playlist | local | artist | album
    playlistId: null,
    artistId: null,
    albumId: null,
    searchQuery: '',
    searchResults: [],
    searchArtists: [],
    searchAlbums: [],
    searchFilter: 'all',
    searchState: 'idle',
    homeSections: new Map(),
    homeFilter: 'all',
    trending: null, // null | 'loading' | 'error' | [{title,tracks}]
    artistPage: null,
    albumPage: null,
    queueOpen: false,
    lyricsOpen: false,
    settingsOpen: false,
    lyrics: null, // {trackId, status, synced, plain, source}
    isPlaying: false,
  };

  root.innerHTML = `
    <div class="blobs" aria-hidden="true">
      <div class="blob-layer blob-layer-a">${'<i class="blob"></i>'.repeat(4)}</div>
      <div class="blob-layer blob-layer-b">${'<i class="blob"></i>'.repeat(4)}</div>
    </div>
    <div class="layout" id="layout">
      <aside class="sidebar glass" id="sidebar"></aside>
      <div class="content-col">
        <header class="topbar glass">
          <label class="search-box">
            ${icon('search', 20)}
            <input id="search-input" type="search" placeholder="What do you want to play?" autocomplete="off" aria-label="Search" />
          </label>
          <div class="topbar-actions">
            <button class="icon-btn" id="settings-btn" title="Customize" aria-label="Customize">${icon('sliders')}</button>
            <button class="profile-chip" id="profile-chip" title="Profile" aria-label="Profile"></button>
          </div>
          <input id="file-input" type="file" accept="audio/*,.mp3,.m4a,.aac,.ogg,.opus,.wav,.flac,.webm" multiple hidden />
        </header>
        <main class="main glass" id="main"><div class="main-inner" id="view"></div></main>
      </div>
      <aside class="right-panel glass" id="right-panel" hidden></aside>
      <footer class="player glass" id="player"></footer>
    </div>
    <aside class="queue-drawer glass" id="queue-drawer" aria-label="Play queue"></aside>
    <aside class="settings-panel glass" id="settings-panel" aria-label="Customize Beatnova"></aside>
    <div class="drag-overlay" id="drag-overlay"><div class="inner">Drop audio files<small>Files stay on this device.</small></div></div>
    <div class="toasts" id="toasts"></div>
    <div id="auth-root"></div>
  `;

  const viewEl = $('#view', root);
  const sidebarEl = $('#sidebar', root);
  const playerEl = $('#player', root);
  const drawerEl = $('#queue-drawer', root);
  const rightEl = $('#right-panel', root);
  const settingsEl = $('#settings-panel', root);

  // ---------------- toasts / modal / menu ----------------
  let toastTimer = null;
  function toast(message) {
    // One toast at a time: replace, never stack (v0.3.0 stacked ~14).
    const box = $('#toasts', root);
    box.replaceChildren();
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = message;
    box.appendChild(el);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.remove(), 3200);
  }

  function openModal({ title, body, inputValue = '', descriptionValue = null, confirmLabel = 'Save', danger = false, onConfirm }) {
    closeModal();
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.id = 'modal-backdrop';
    backdrop.innerHTML = `
      <div class="modal glass" role="dialog" aria-modal="true">
        <h3>${esc(title)}</h3>
        ${body ? `<p>${esc(body)}</p>` : ''}
        ${inputValue !== null ? `<label class="field-label">Name</label><input type="text" id="modal-input" value="${esc(inputValue)}" maxlength="80" placeholder="Playlist name" />` : ''}
        ${descriptionValue !== null ? `<label class="field-label">Description (optional)</label><textarea id="modal-desc" maxlength="300" placeholder="What is this playlist for?">${esc(descriptionValue)}</textarea>` : ''}
        <div class="modal-actions">
          <button class="btn" data-act="cancel">Cancel</button>
          <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-act="confirm">${esc(confirmLabel)}</button>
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
      const desc = $('#modal-desc', backdrop)?.value.trim() ?? '';
      closeModal();
      onConfirm(value, desc);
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
    menu.className = 'menu glass';
    const playlistItems = store.playlists.length
      ? store.playlists.map((p) => `<button data-pl="${p.id}">${icon('music', 19)}${esc(p.name)}</button>`).join('')
      : '<div class="menu-label">No playlists yet</div>';
    menu.innerHTML = `
      <button data-act="play">${icon('play', 19)}Play now</button>
      <button data-act="next">${icon('next', 19)}Play next</button>
      <button data-act="queue">${icon('plus', 19)}Add to queue</button>
      <button data-act="like">${icon('heart', 19)}${store.isLiked(track.id) ? 'Remove from Liked' : 'Add to Liked'}</button>
      ${track.artistId ? `<button data-act="artist">${icon('user', 19)}Go to artist</button>` : ''}
      ${track.albumId ? `<button data-act="album">${icon('disc', 19)}Go to album</button>` : ''}
      <hr />
      <div class="menu-label">Add to playlist</div>
      ${playlistItems}
      <button data-act="new-playlist">${icon('plus', 19)}New playlist</button>
      ${playlistId ? `<hr /><button class="danger" data-act="remove-from-playlist">${icon('x', 19)}Remove from this playlist</button>` : ''}
      ${track.provider === 'local' && localProvider.byId.has(track.id) ? `<button class="danger" data-act="remove-local">${icon('x', 19)}Remove file from Beatnova</button>` : ''}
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
        toast(store.toggleLike(track) ? 'Added to Liked' : 'Removed from Liked');
        renderAll();
      }
      if (act === 'artist' && track.artistId) goArtist(track.artistId);
      if (act === 'album' && track.albumId) goAlbum(track.albumId);
      if (act === 'new-playlist') {
        openModal({
          title: 'Create playlist', body: '', inputValue: '', descriptionValue: '', confirmLabel: 'Create',
          onConfirm: (name, description) => {
            const playlist = store.createPlaylist(name, description);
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

  const playbackGuard = new PlaybackGuard();

  // ---------------- playback ----------------
  async function playCurrent() {
    const track = queue.current;
    if (!track) return;
    if (track.needsReAdd) {
      toast('That local file needs re-adding — drop it in again.');
      go('local');
      return;
    }
    updateBlobs(track);
    const provider = getProvider(track.provider) ?? itunesProvider;
    let url;
    try {
      url = await provider.getStreamUrl(track);
    } catch (err) {
      toast(err?.message ?? 'Could not play that track. Try again.');
      return;
    }
    if (!url) { toast('Could not play that track. Try again.'); return; }
    if (state.lyricsOpen) loadLyrics();
    if (audio.src !== url) audio.src = url;
    try {
      await audio.play();
      playbackGuard.reset();
      store.addRecent(track);
      updateMediaSession(track);
    } catch (err) {
      // Only autoplay-policy rejections are "blocked". Stream errors are
      // handled (and capped) by the audio error listener below.
      if (isAutoplayBlock(err)) toast('Playback was blocked — press play again');
    }
    renderPlayer();
    markPlayingRows();
  }

  function playTracks(tracks, startAt = 0) {
    playbackGuard.reset();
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
      toast('Pick a song first.');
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

  audio.addEventListener('play', () => { state.isPlaying = true; renderPlayer(); markPlayingRows(); updateHero(); updateBlobs(queue.current); visualizer.start(); });
  audio.addEventListener('pause', () => { state.isPlaying = false; renderPlayer(); markPlayingRows(); updateHero(); visualizer.stop(); });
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
    const maySkip = playbackGuard.recordFailure();
    if (maySkip && queue.length > 1) {
      toast('Could not play that track. Skipping…');
      nextTrack(true);
    } else {
      audio.pause();
      toast('Playback keeps failing — stopped skipping. Check your connection or pick another track.');
      renderPlayer(); markPlayingRows();
    }
  });
  audio.addEventListener('timeupdate', () => { updateSeek(); highlightLyrics(); });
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
      `linear-gradient(90deg, var(--accent) ${pct}%, var(--range-track) ${pct}%)`;
  }

  function markPlayingRows() {
    const currentId = queue.current?.id;
    viewEl.querySelectorAll('[data-track-id]').forEach((el) => {
      el.classList.toggle('playing', el.dataset.trackId === currentId);
    });
  }

  // ---------------- hero, blobs, visualizer ----------------
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  const visualizer = createVisualizer({
    audio,
    reducedMotion,
    getBars: () => [...viewEl.querySelectorAll('.ring-bar i')],
    getTitle: () => viewEl.querySelector('.hero-title'),
  });
  let blobLayer = 'a';
  let blobTrackId = null;
  async function updateBlobs(track) {
    const key = track?.id ?? 'none';
    if (key === blobTrackId) return;
    blobTrackId = key;
    const palette = track?.artwork ? await paletteFromImage(track.artwork) : [...FALLBACK_PALETTE];
    if (blobTrackId !== key) return; // song changed again mid-load
    const next = blobLayer === 'a' ? 'b' : 'a';
    root.querySelectorAll(`.blob-layer-${next} .blob`).forEach((blob, i) => {
      blob.style.background = `radial-gradient(circle at 35% 35%, ${palette[i % palette.length]}, transparent 68%)`;
    });
    root.querySelector(`.blob-layer-${next}`)?.classList.add('show');
    root.querySelector(`.blob-layer-${blobLayer}`)?.classList.remove('show');
    blobLayer = next;
  }
  root.querySelector('.blob-layer-a')?.classList.add('show');
  root.querySelectorAll('.blob-layer-a .blob').forEach((blob, i) => {
    blob.style.background = `radial-gradient(circle at 35% 35%, ${FALLBACK_PALETTE[i]}, transparent 68%)`;
  });

  function heroTrack() {
    return queue.current ?? store.recents.find((t) => !t.needsReAdd) ?? null;
  }
  function heroHtml() {
    const track = heroTrack();
    const isCurrent = track && queue.current?.id === track.id;
    const bars = Array.from({ length: BAR_COUNT }, (_, i) =>
      `<span class="ring-bar" style="transform:rotate(${(i / BAR_COUNT) * 360}deg)"><i></i></span>`).join('');
    return `
    <section class="hero glass" aria-label="Now playing">
      <div class="hero-copy">
        <div class="hero-eyebrow">${isCurrent ? 'Now playing' : track ? 'Jump back in' : 'Beatnova'}</div>
        <h1 class="hero-title" data-hero-title>${track ? esc(track.title) : 'Pick a song'}</h1>
        <div class="hero-artist">${track ? esc(track.artist) : 'Full songs, your library, your glass.'}${track ? ` ${badges(track)}` : ''}</div>
        <div class="hero-actions">
          <button class="btn btn-primary hero-play" data-hero-play aria-label="${isCurrent && state.isPlaying ? 'Pause' : 'Play'}">
            ${icon(isCurrent && state.isPlaying ? 'pause' : 'play', 20)}<span>${isCurrent && state.isPlaying ? 'Pause' : 'Play'}</span>
          </button>
          ${track?.artistId ? `<button class="btn" data-hero-artist>${icon('user', 18)} Artist</button>` : ''}
        </div>
      </div>
      <div class="vinyl-wrap ${isCurrent && state.isPlaying ? 'spinning' : ''}" aria-hidden="true">
        <div class="ring-bars">${bars}</div>
        <div class="vinyl">
          ${track?.artwork ? `<img class="vinyl-cover" src="${esc(track.artwork)}" alt="" />` : `<div class="vinyl-cover vinyl-cover-empty">${icon('music', 44)}</div>`}
          <span class="vinyl-hole"></span>
        </div>
      </div>
    </section>`;
  }
  let lastHeroTrackId = null;
  function bindHero() {
    const track = heroTrack();
    viewEl.querySelector('[data-hero-play]')?.addEventListener('click', () => {
      if (!track) { toast('Pick a song first.'); return; }
      if (queue.current?.id === track.id) togglePlay();
      else playTracks([track], 0);
    });
    viewEl.querySelector('[data-hero-artist]')?.addEventListener('click', () => goArtist(track.artistId));
    // Title slides up out of a blur when the song changes.
    const titleEl = viewEl.querySelector('[data-hero-title]');
    if (titleEl && track?.id !== lastHeroTrackId) {
      lastHeroTrackId = track?.id ?? null;
      if (!reducedMotion) {
        titleEl.classList.remove('title-in');
        void titleEl.offsetWidth;
        titleEl.classList.add('title-in');
      }
    }
    visualizer.refresh();
  }
  // Patch hero in place on play/pause/track change without rebuilding home.
  function updateHero() {
    const hero = viewEl.querySelector('.hero');
    if (!hero || state.view !== 'home') return;
    const tpl = document.createElement('template');
    tpl.innerHTML = heroHtml().trim();
    hero.replaceWith(tpl.content.firstElementChild);
    bindHero();
  }

  // Panel mouse light + cover tilt: pointer-tracked CSS vars, rAF-throttled.
  let pointerRaf = null;
  document.addEventListener('pointermove', (e) => {
    if (reducedMotion || pointerRaf != null) return;
    pointerRaf = requestAnimationFrame(() => {
      pointerRaf = null;
      const panel = e.target.closest?.('.glass');
      if (panel) {
        const r = panel.getBoundingClientRect();
        panel.style.setProperty('--mx', `${((e.clientX - r.left) / r.width) * 100}%`);
        panel.style.setProperty('--my', `${((e.clientY - r.top) / r.height) * 100}%`);
      }
      const tilt = e.target.closest?.('.card .art, .artist-tile img, .album-art-lg');
      viewEl.querySelectorAll('.tilting').forEach((el) => {
        if (el !== tilt) { el.classList.remove('tilting'); el.style.transform = ''; }
      });
      if (tilt) {
        const r = tilt.getBoundingClientRect();
        const rx = ((e.clientY - r.top) / r.height - 0.5) * -10;
        const ry = ((e.clientX - r.left) / r.width - 0.5) * 10;
        tilt.classList.add('tilting');
        tilt.style.transform = `perspective(700px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) scale(1.03)`;
      }
    });
  }, { passive: true });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) visualizer.stop();
    else visualizer.refresh();
  });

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
          <button class="row-play" data-row-play title="${isCurrent && state.isPlaying ? 'Pause' : 'Play'}" aria-label="${isCurrent && state.isPlaying ? 'Pause' : 'Play'} ${esc(track.title)}">${icon(isCurrent && state.isPlaying ? 'pause' : 'play', 20)}</button>
        </div>
        <div class="track-meta">
          <div class="track-title"><span>${esc(track.title)}</span>${badges(track)}${isCurrent && state.isPlaying ? '<span class="eq" aria-hidden="true"><i></i><i></i><i></i><i></i></span>' : ''}</div>
          <div class="track-artist">${track.artistId ? `<button class="artist-link" data-row-artist>${esc(track.artist)}</button>` : esc(track.artist)}</div>
        </div>
        ${showAlbum ? `<div class="track-album">${esc(track.album ?? '')}</div>` : '<div></div>'}
        <div class="track-duration">${track.isPreview ? '0:30' : fmtTime(track.durationMs)}</div>
        <div class="like-cell"><button class="icon-btn ${liked ? 'liked' : ''}" data-row-like title="${liked ? 'Remove from Liked' : 'Add to Liked'}" aria-label="${liked ? 'Remove from Liked' : 'Add to Liked'}">${icon('heart', 20)}</button></div>
        <div><button class="icon-btn" data-row-menu title="More actions" aria-label="More actions for ${esc(track.title)}">${icon('more', 20)}</button></div>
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
        toast(store.toggleLike(track) ? 'Added to Liked' : 'Removed from Liked');
        renderAll();
      });
      row.querySelector('[data-row-artist]')?.addEventListener('click', (e) => { e.stopPropagation(); goArtist(track.artistId); });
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
        <span class="card-play">${icon(isCurrent && state.isPlaying ? 'pause' : 'play', 18)}</span>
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
        <div class="big">${icon(big, 40)}</div>
        <h3>${esc(title)}</h3>
        <p>${esc(body)}</p>
        ${buttonLabel ? `<button class="btn btn-primary" data-empty-action="${action}">${esc(buttonLabel)}</button>` : ''}
      </div>`;
  }

  // ---------------- views ----------------
  function go(view, playlistId = null) {
    state.view = view;
    state.playlistId = playlistId;
    renderAll();
    $('#main', root).scrollTop = 0;
  }
  function goArtist(artistId) {
    if (!artistId) return;
    state.view = 'artist'; state.artistId = artistId; state.artistPage = 'loading';
    renderAll(); $('#main', root).scrollTop = 0;
    youtubeMusicProvider.getArtistPage(artistId)
      .then((page) => { if (state.artistId === artistId) { state.artistPage = page; if (state.view === 'artist') renderView(); } })
      .catch((err) => { if (state.artistId === artistId) { state.artistPage = { error: err.message }; if (state.view === 'artist') renderView(); } });
  }
  function goAlbum(albumId) {
    if (!albumId) return;
    state.view = 'album'; state.albumId = albumId; state.albumPage = 'loading';
    renderAll(); $('#main', root).scrollTop = 0;
    youtubeMusicProvider.getAlbumPage(albumId)
      .then((page) => { if (state.albumId === albumId) { state.albumPage = page; if (state.view === 'album') renderView(); } })
      .catch((err) => { if (state.albumId === albumId) { state.albumPage = { error: err.message }; if (state.view === 'album') renderView(); } });
  }

  function renderSidebar() {
    const nav = [
      ['home', 'home', 'Home'],
      ['search', 'search', 'Search'],
      ['trending', 'trending', 'Trending'],
      ['liked', 'heart', 'Liked Songs', store.liked.size],
      ['local', 'folder', 'Local Files', localProvider.tracks.length],
    ];
    sidebarEl.innerHTML = `
      <div class="brand"><img src="${logoUrl}" alt="Beatnova logo" /><div class="wordmark">Beatnova</div></div>
      ${nav.map(([view, iconName, label, count]) => `
        <button class="nav-item ${state.view === view ? 'active' : ''}" data-nav="${view}">
          <span class="nav-icon">${icon(iconName, 21)}</span><span class="nav-label">${label}</span>
          ${count ? `<span class="nav-count">${count}</span>` : ''}
        </button>`).join('')}
      <div class="sidebar-heading"><span class="sh-label">Your Library</span>
        <button id="new-playlist-btn" title="Create playlist" aria-label="Create playlist">${icon('plus', 20)}</button>
      </div>
      ${store.playlists.length
        ? store.playlists.map((p) => `
          <button class="playlist-link ${state.view === 'playlist' && state.playlistId === p.id ? 'active' : ''}" data-playlist="${p.id}">
            ${playlistArtwork(p) ? `<img class="pl-dot" src="${esc(playlistArtwork(p))}" alt="" style="object-fit:cover" />` : `<span class="pl-dot">${icon('music', 16)}</span>`}<span class="pl-name">${esc(p.name)}</span>
            <span class="nav-count">${p.tracks.length}</span>
          </button>`).join('')
        : '<div class="sidebar-empty">No playlists yet.<br />Use the plus button to make your first.</div>'}
      ${store.followedArtistList().length ? `<div class="sidebar-heading"><span class="sh-label">Following</span></div>
      ${store.followedArtistList().map((a) => `<button class="playlist-link" data-followed="${esc(a.id)}">${a.artwork ? `<img class="pl-dot" src="${esc(a.artwork)}" alt="" style="object-fit:cover;border-radius:999px" />` : `<span class="pl-dot">${icon('user', 16)}</span>`}<span class="pl-name">${esc(a.name)}</span></button>`).join('')}` : ''}
      <div class="sidebar-foot">
        <span class="foot-text">Free and open source.</span>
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
    sidebarEl.querySelectorAll('[data-followed]').forEach((btn) => {
      btn.onclick = () => goArtist(btn.dataset.followed);
    });
    $('#new-playlist-btn', sidebarEl).onclick = () => {
      openModal({
        title: 'Create playlist', body: '', inputValue: '', descriptionValue: '', confirmLabel: 'Create',
        onConfirm: (name, description) => {
          const playlist = store.createPlaylist(name, description);
          if (playlist) { toast(`Created “${name}”`); go('playlist', playlist.id); }
        },
      });
    };
    const ytmToggle = $('#ytm-toggle', sidebarEl);
    if (ytmToggle) ytmToggle.onchange = () => {
      setYtmEnabled(ytmToggle.checked);
      state.homeSections.clear();
      toast(ytmToggle.checked ? 'YouTube Music provider on' : 'YouTube Music provider off — previews and local files');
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
    const filters = [['all','All'],['music','Music'],['moroccan','Moroccan'],['chill','Chill']];
    const visibleSections = HOME_SECTIONS.filter((sec) =>
      state.homeFilter === 'all' || (state.homeFilter === 'moroccan' && sec.title.includes('Moroccan')) ||
      (state.homeFilter === 'chill' && sec.title === 'Chill') ||
      (state.homeFilter === 'music' && sec.title !== 'Chill'));
    const quick = (recents.length ? recents : (Array.isArray(state.homeSections.get(HOME_SECTIONS[0].title)) ? state.homeSections.get(HOME_SECTIONS[0].title) : [])).slice(0, 8);
    const shelfTracks = recents.length ? recents
      : (Array.isArray(state.homeSections.get(HOME_SECTIONS[0].title)) ? state.homeSections.get(HOME_SECTIONS[0].title) : []);
    const listSection = visibleSections.find((sec) => Array.isArray(state.homeSections.get(sec.title)) && state.homeSections.get(sec.title).length);
    const listTracks = listSection ? state.homeSections.get(listSection.title).slice(0, 8) : [];
    viewEl.innerHTML = `
      ${heroHtml()}
      <label class="search-box home-search">
        ${icon('search', 20)}
        <input id="home-search-input" type="search" placeholder="Search artists, albums, songs" autocomplete="off" aria-label="Search" />
      </label>
      <div class="chips">${filters.map(([f,label]) => `<button class="chip ${state.homeFilter===f?'active':''}" data-home-filter="${f}">${label}</button>`).join('')}</div>
      ${quick.length ? `<div class="quick-grid" data-quick>${quick.map((t,i) => `<button class="quick-pick" data-quick-index="${i}">${artHtml(t)}<span>${esc(t.title)} — ${esc(t.artist)}</span></button>`).join('')}</div>` : ''}
      ${shelfTracks.length ? `
        <section class="section">
          <div class="section-head"><h2>${recents.length ? 'Recently played' : esc(HOME_SECTIONS[0].title)}</h2>
            <button class="play-all" data-play-recents>${icon('play', 16)} Play all</button></div>
          <div class="shelf" data-recents>${shelfTracks.map((t, i) => cardHtml(t, i)).join('')}</div>
        </section>` : ''}
      ${listTracks.length ? `
        <section class="section">
          <div class="section-head"><h2>${esc(listSection.title)}</h2>
            <button class="play-all" data-play-home-list>${icon('play', 16)} Play all</button></div>
          <div class="track-list" data-home-list>${listTracks.map((t, i) => trackRow(t, i, listTracks)).join('')}</div>
        </section>` : ''}
      ${visibleSections.map((section) => {
        const data = state.homeSections.get(section.title);
        let body;
        if (!data || data === 'loading') {
          body = `<div class="skeleton-row shelf-skeleton">${'<div class="skeleton"></div>'.repeat(5)}</div>`;
        } else if (data === 'error') {
          body = `<div class="loading-note">Couldn't load this row — check your connection.
            <button class="play-all" data-retry="${esc(section.title)}">Retry</button></div>`;
        } else if (!data.length) {
          body = '<div class="loading-note">Nothing here right now.</div>';
        } else {
          body = `<div class="shelf" data-section="${esc(section.title)}">${data.map((t, i) => cardHtml(t, i)).join('')}</div>`;
        }
        return `
          <section class="section">
            <div class="section-head"><h2>${esc(section.title)}</h2>
              ${Array.isArray(data) && data.length ? `<button class="play-all" data-play-section="${esc(section.title)}">${icon('play', 16)} Play all</button>` : ''}
            </div>
            ${body}
          </section>`;
      }).join('')}`;

    bindHero();
    const homeSearch = $('#home-search-input', viewEl);
    homeSearch?.addEventListener('input', () => {
      searchInput.value = homeSearch.value;
      searchInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const homeList = $('[data-home-list]', viewEl);
    if (homeList && listTracks.length) bindTrackList(homeList, listTracks);
    $('[data-play-home-list]', viewEl)?.addEventListener('click', () => playTracks(listTracks, 0));
    viewEl.querySelectorAll('[data-home-filter]').forEach((b) => { b.onclick = () => { state.homeFilter = b.dataset.homeFilter; renderView(); }; });
    viewEl.querySelectorAll('[data-quick-index]').forEach((b) => { b.onclick = () => playTracks(quick, Number(b.dataset.quickIndex)); });
    if (shelfTracks.length) {
      bindCards($('[data-recents]', viewEl), shelfTracks);
      $('[data-play-recents]', viewEl).onclick = () => playTracks(shelfTracks, 0);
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
    const chips = [['all','All'],['songs','Songs'],['artists','Artists'],['albums','Albums']];
    let body;
    if (!state.searchQuery.trim()) {
      body = emptyState('search', 'Search', 'Artists, albums, songs, and your local files. Search a rapper by name to open their page.');
    } else if (state.searchState === 'loading') {
      body = `<div class="skeleton-list" aria-label="Searching">${'<div class="skeleton-line"><i></i><i></i><i></i></div>'.repeat(6)}</div>`;
    } else if (state.searchState === 'error') {
      body = emptyState('search', 'Search failed', 'The catalog provider did not answer. Check your connection and try again.', 'Try again', 'retry-search');
    } else if (!state.searchResults.length && !state.searchArtists.length && !state.searchAlbums.length) {
      body = emptyState('search', `No results for “${state.searchQuery}”`, 'Try another spelling.');
    } else {
      const f = state.searchFilter;
      const top = state.searchArtists[0];
      body = `
      ${f === 'all' && top ? `<div class="top-result">
          ${top.artwork ? `<img src="${esc(top.artwork)}" alt="" />` : `<div class="art-placeholder" style="width:96px;height:96px;border-radius:999px">${icon('user', 40)}</div>`}
          <div><div class="badge badge-ytm">Top result · Artist</div><h2>${esc(top.name)}</h2>
          <div class="hero-sub">${top.subscribers ? esc(top.subscribers) : 'Artist'}</div>
          <button class="btn btn-primary" data-open-artist="${esc(top.id)}">Open artist page</button></div>
        </div>` : ''}
      ${(f === 'all' || f === 'artists') && state.searchArtists.length ? `
        <section class="section"><div class="section-head"><h2>Artists</h2></div>
        <div class="result-artists">${state.searchArtists.map((a) => `
          <button class="artist-tile" data-open-artist="${esc(a.id)}">
            ${a.artwork ? `<img src="${esc(a.artwork)}" alt="" loading="lazy" />` : `<div class="art-placeholder">${icon('user', 40)}</div>`}
            <div class="card-title">${esc(a.name)}</div><div class="card-artist">Artist${a.subscribers ? ` · ${esc(a.subscribers)}` : ''}</div>
          </button>`).join('')}</div></section>` : ''}
      ${(f === 'all' || f === 'songs') && state.searchResults.length ? `
        <section class="section"><div class="section-head"><h2>Songs</h2></div>
        <div class="track-list" data-search-list>${state.searchResults.map((t, i) => trackRow(t, i, state.searchResults)).join('')}</div></section>` : ''}
      ${(f === 'all' || f === 'albums') && state.searchAlbums.length ? `
        <section class="section"><div class="section-head"><h2>Albums</h2></div>
        <div class="shelf">${state.searchAlbums.map((a) => `
          <button class="card" data-open-album="${esc(a.id)}">
            ${a.artwork ? `<img class="art" src="${esc(a.artwork)}" alt="" loading="lazy" />` : `<div class="art-placeholder">${icon('disc', 40)}</div>`}
            <div class="card-title">${esc(a.name)}</div><div class="card-artist">${esc(a.artist ?? '')}${a.year ? ` · ${esc(a.year)}` : ''}</div>
          </button>`).join('')}</div></section>` : ''}`;
    }
    viewEl.innerHTML = `
      <div class="chips">${chips.map(([f,label]) => `<button class="chip ${state.searchFilter===f?'active':''}" data-search-filter="${f}">${label}</button>`).join('')}</div>
      ${state.searchQuery ? `<p class="page-sub">Results for <b>“${esc(state.searchQuery)}”</b>.${state.searchErrors?.length ? `<br />${esc(state.searchErrors[0].message)}` : ''}</p>` : ''}
      ${body}`;
    const list = $('[data-search-list]', viewEl);
    if (list) bindTrackList(list, state.searchResults);
    viewEl.querySelectorAll('[data-search-filter]').forEach((b) => { b.onclick = () => { state.searchFilter = b.dataset.searchFilter; renderView(); }; });
    viewEl.querySelectorAll('[data-open-artist]').forEach((b) => { b.onclick = () => goArtist(b.dataset.openArtist); });
    viewEl.querySelectorAll('[data-open-album]').forEach((b) => { b.onclick = () => goAlbum(b.dataset.openAlbum); });
    bindEmptyActions();
  }

  function renderTrending() {
    if (state.trending === null) {
      state.trending = 'loading';
      youtubeMusicProvider.getTrending()
        .then((sections) => { state.trending = sections; if (state.view === 'trending') renderView(); })
        .catch((err) => { state.trending = { error: err.message }; if (state.view === 'trending') renderView(); });
    }
    let body;
    if (state.trending === 'loading') body = `<div class="skeleton-list">${'<div class="skeleton-line"><i></i><i></i><i></i></div>'.repeat(8)}</div>`;
    else if (state.trending?.error) body = emptyState('trending', 'Trending unavailable', state.trending.error, 'Try again', 'retry-trending');
    else if (!state.trending?.length) body = emptyState('trending', 'Nothing trending', 'Check back later.');
    else body = state.trending.map((sec, si) => `
      <section class="section"><div class="section-head"><h2>${esc(sec.title)}</h2>
        <button class="play-all" data-play-trending="${si}">${icon('play', 16)} Play all</button></div>
        <div class="track-list" data-trending-list="${si}">${sec.tracks.slice(0, 10).map((t, i) => trackRow(t, i, sec.tracks.slice(0, 10))).join('')}</div>
      </section>`).join('');
    viewEl.innerHTML = `<h1 class="page-title">Trending</h1><p class="page-sub">What people are playing right now, full songs first.</p>${body}`;
    if (Array.isArray(state.trending)) state.trending.forEach((sec, si) => {
      const list = viewEl.querySelector(`[data-trending-list="${si}"]`);
      if (list) bindTrackList(list, sec.tracks.slice(0, 10));
      viewEl.querySelector(`[data-play-trending="${si}"]`)?.addEventListener('click', () => playTracks(sec.tracks, 0));
    });
    bindEmptyActions();
  }

  function albumTiles(albums) {
    return `<div class="shelf">${albums.map((a) => `
      <button class="card" data-open-album="${esc(a.id)}">
        ${a.artwork ? `<img class="art" src="${esc(a.artwork)}" alt="" loading="lazy" />` : `<div class="art-placeholder">${icon('disc', 40)}</div>`}
        <div class="card-title">${esc(a.name)}</div><div class="card-artist">${a.year ? esc(a.year) : 'Album'}</div>
      </button>`).join('')}</div>`;
  }

  function renderArtist() {
    const page = state.artistPage;
    if (page === 'loading' || !page) { viewEl.innerHTML = `<div class="skeleton-list">${'<div class="skeleton-line"><i></i><i></i><i></i></div>'.repeat(6)}</div>`; return; }
    if (page.error) { viewEl.innerHTML = emptyState('user', 'Artist unavailable', page.error); return; }
    const following = store.isFollowingArtist(page.id);
    viewEl.innerHTML = `
      <div class="artist-hero">
        ${page.artwork ? `<img class="hero-photo" src="${esc(page.artwork)}" alt="" />` : `<div class="hero-photo" style="display:grid;place-items:center;color:var(--text-3)">${icon('user', 64)}</div>`}
        <div><div class="badge badge-ytm">Artist</div><h1>${esc(page.name)}</h1>
          <div class="hero-sub">${page.subscribers ? `${esc(page.subscribers)}<br />` : ''}${page.description ? esc(page.description.slice(0, 280)) : ''}</div>
          <div class="hero-actions">
            ${page.topTracks.length ? `<button class="btn btn-primary" data-play-artist>${icon('play', 18)} Play top tracks</button>` : ''}
            <button class="btn" data-follow-artist>${following ? 'Following' : 'Follow'}</button>
          </div></div>
      </div>
      ${page.topTracks.length ? `<section class="section"><div class="section-head"><h2>Top tracks</h2></div>
        <div class="track-list" data-artist-list>${page.topTracks.map((t, i) => trackRow(t, i, page.topTracks)).join('')}</div></section>` : ''}
      ${page.albums.length ? `<section class="section"><div class="section-head"><h2>Albums</h2></div>${albumTiles(page.albums)}</section>` : ''}
      ${page.singles.length ? `<section class="section"><div class="section-head"><h2>Singles & EPs</h2></div>${albumTiles(page.singles)}</section>` : ''}`;
    const list = $('[data-artist-list]', viewEl);
    if (list) bindTrackList(list, page.topTracks);
    $('[data-play-artist]', viewEl)?.addEventListener('click', () => playTracks(page.topTracks, 0));
    $('[data-follow-artist]', viewEl).onclick = () => {
      toast(store.toggleFollowArtist(page) ? `Following ${page.name}` : `Unfollowed ${page.name}`);
      renderAll();
    };
    viewEl.querySelectorAll('[data-open-album]').forEach((b) => { b.onclick = () => goAlbum(b.dataset.openAlbum); });
  }

  function renderAlbum() {
    const page = state.albumPage;
    if (page === 'loading' || !page) { viewEl.innerHTML = `<div class="skeleton-list">${'<div class="skeleton-line"><i></i><i></i><i></i></div>'.repeat(6)}</div>`; return; }
    if (page.error) { viewEl.innerHTML = emptyState('disc', 'Album unavailable', page.error); return; }
    viewEl.innerHTML = `
      <div class="artist-hero">
        ${page.artwork ? `<img class="album-art-lg" src="${esc(page.artwork)}" alt="" />` : `<div class="album-art-lg" style="display:grid;place-items:center;color:var(--text-3)">${icon('disc', 64)}</div>`}
        <div><div class="badge badge-ytm">Album</div><h1>${esc(page.title)}</h1>
          <div class="hero-sub">${esc(page.artist)}${page.year ? ` · ${esc(page.year)}` : ''} · ${page.tracks.length} tracks</div>
          <div class="hero-actions">
            ${page.tracks.length ? `<button class="btn btn-primary" data-play-album>${icon('play', 18)} Play</button><button class="btn" data-shuffle-album>${icon('shuffle', 18)} Shuffle</button>` : ''}
          </div></div>
      </div>
      ${page.tracks.length ? `<div class="track-list" data-album-list>${page.tracks.map((t, i) => trackRow(t, i, page.tracks)).join('')}</div>`
        : emptyState('disc', 'No tracks listed', 'This album returned no playable tracks.')}`;
    const list = $('[data-album-list]', viewEl);
    if (list) bindTrackList(list, page.tracks);
    $('[data-play-album]', viewEl)?.addEventListener('click', () => playTracks(page.tracks, 0));
    $('[data-shuffle-album]', viewEl)?.addEventListener('click', () => { queue.setShuffle(true); playTracks(page.tracks, Math.floor(Math.random() * page.tracks.length)); renderPlayer(); });
  }

  function renderLiked() {
    const tracks = store.likedTracks();
    viewEl.innerHTML = `
      <div class="playlist-hero">
        <div class="hero-art liked-art">${icon('heart', 64)}</div>
        <div>
          <h1>Liked Songs</h1>
          <div class="hero-sub">${tracks.length} song${tracks.length === 1 ? '' : 's'} · saved on this device</div>
          ${tracks.length ? `<div class="hero-actions">
            <button class="btn btn-primary" data-play-liked>${icon('play', 18)} Play</button>
            <button class="btn" data-shuffle-liked>${icon('shuffle', 18)} Shuffle play</button>
          </div>` : ''}
        </div>
      </div>
      ${tracks.length
        ? `<div class="track-list" data-liked-list>${tracks.map((t, i) => trackRow(t, i, tracks)).join('')}</div>`
        : emptyState('heart', 'No liked songs yet',
            'Songs you like are saved here, on this device.',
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
        ${playlistArtwork(playlist) ? `<img class="hero-art" src="${esc(playlistArtwork(playlist))}" alt="" style="object-fit:cover" />` : `<div class="hero-art">${icon('music', 64)}</div>`}
        <div>
          <h1>${esc(playlist.name)}</h1>
          ${playlist.description ? `<div class="hero-sub">${esc(playlist.description)}</div>` : ''}
          <div class="hero-sub">${tracks.length} song${tracks.length === 1 ? '' : 's'} · saved on this device</div>
          <div class="hero-actions">
            ${tracks.length ? `<button class="btn btn-primary" data-play-playlist>${icon('play', 18)} Play</button><button class="btn" data-shuffle-playlist>${icon('shuffle', 18)} Shuffle</button>` : ''}
            <button class="btn" data-rename-playlist>${icon('edit', 18)} Edit</button>
            <button class="btn" data-delete-playlist>${icon('trash', 18)} Delete</button>
          </div>
        </div>
      </div>
      ${tracks.length
        ? `<div class="track-list" data-playlist-list>${tracks.map((t, i) => trackRow(t, i, tracks, { playlistId: playlist.id })).join('')}</div>`
        : emptyState('music', 'This playlist is empty',
            'Search for a song, open its menu, and add it here.',
            'Search music', 'go-search')}`;
    const list = $('[data-playlist-list]', viewEl);
    if (list) bindTrackList(list, tracks, { playlistId: playlist.id });
    $('[data-play-playlist]', viewEl)?.addEventListener('click', () => playTracks(tracks, 0));
    $('[data-shuffle-playlist]', viewEl)?.addEventListener('click', () => { queue.setShuffle(true); playTracks(tracks, Math.floor(Math.random() * tracks.length)); renderPlayer(); });
    $('[data-rename-playlist]', viewEl).onclick = () => {
      openModal({
        title: 'Edit playlist', body: '', inputValue: playlist.name, descriptionValue: playlist.description ?? '', confirmLabel: 'Save',
        onConfirm: (name, description) => { store.updatePlaylist(playlist.id, { name, description }); renderAll(); },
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
      <p class="page-sub">Files play in full and stay on this device. After a reload, add them again — likes and playlists are kept.</p>
      <div class="dropzone" id="dropzone">
        <h3>Drop audio files here</h3>
        <p>MP3, M4A, FLAC, OGG, WAV. Files named “Artist - Title” are read automatically.</p>
        <button class="btn btn-primary" data-add-files>Choose files</button>
      </div>
      ${tracks.length ? `
        <section class="section">
          <div class="section-head"><h2>Your files</h2><span class="hint">${tracks.length} track${tracks.length === 1 ? '' : 's'}</span>
            <button class="play-all" data-play-local>${icon('play', 16)} Play all</button></div>
          <div class="track-list" data-local-list>${tracks.map((t, i) => trackRow(t, i, tracks)).join('')}</div>
        </section>`
        : emptyState('folder', 'No local files yet',
            'Add files above to play your own collection in full.')}`;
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
        if (action === 'retry-trending') { state.trending = null; renderView(); }
      };
    });
  }

  function renderView() {
    if (state.view === 'home') renderHome();
    else if (state.view === 'search') renderSearch();
    else if (state.view === 'trending') renderTrending();
    else if (state.view === 'artist') renderArtist();
    else if (state.view === 'album') renderAlbum();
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
          <button class="icon-btn ${liked ? 'liked' : ''}" id="np-like" title="${liked ? 'Remove from Liked' : 'Add to Liked'}" aria-label="${liked ? 'Remove from Liked' : 'Add to Liked'}">${icon('heart', 21)}</button>`
        : `
          <div class="thumb-placeholder">B</div>
          <div class="np-empty"><b>Nothing playing</b><br />Pick a song.</div>`}
      </div>
      <div class="controls">
        <div class="control-buttons">
          <button class="ctrl-btn ${queue.shuffle ? 'active' : ''}" id="btn-shuffle" title="Shuffle" aria-label="Shuffle">${icon('shuffle', 20)}</button>
          <button class="ctrl-btn" id="btn-prev" title="Previous" aria-label="Previous track">${icon('prev', 22)}</button>
          <button class="play-btn" id="btn-play" title="${state.isPlaying ? 'Pause' : 'Play'}" aria-label="${state.isPlaying ? 'Pause' : 'Play'}">${icon(state.isPlaying ? 'pause' : 'play', 24)}</button>
          <button class="ctrl-btn" id="btn-next" title="Next" aria-label="Next track">${icon('next', 22)}</button>
          <button class="ctrl-btn ${queue.repeat !== 'off' ? 'active' : ''}" id="btn-repeat" title="Repeat: ${queue.repeat}" aria-label="Repeat: ${queue.repeat}">
            ${icon('repeat', 20)}${queue.repeat === 'one' ? '<span class="repeat-one">1</span>' : ''}
          </button>
        </div>
        <div class="seek-row">
          <span class="time" id="time-current">0:00</span>
          <input class="seek" id="seek" type="range" min="0" max="0" step="0.1" value="0" aria-label="Seek" />
          <span class="time" id="time-total">${track ? (track.isPreview ? '0:30' : fmtTime(track.durationMs)) : '0:00'}</span>
        </div>
      </div>
      <div class="player-right">
        <button class="ctrl-btn ${state.lyricsOpen ? 'active' : ''}" id="btn-lyrics" title="Lyrics" aria-label="Lyrics">${icon('lyrics', 20)}</button>
        <button class="ctrl-btn ${state.queueOpen ? 'active' : ''}" id="btn-queue" title="Queue" aria-label="Queue">${icon('queue', 20)}</button>
        <div class="volume-wrap">
          <button class="ctrl-btn" id="btn-mute" title="Mute / unmute" aria-label="Mute or unmute">${icon(audio.muted || audio.volume === 0 ? 'volumeX' : 'volume', 20)}</button>
          <input id="volume" type="range" min="0" max="1" step="0.01" value="${audio.volume}" aria-label="Volume" />
        </div>
      </div>`;

    $('#btn-play', playerEl).onclick = togglePlay;
    $('#btn-next', playerEl).onclick = () => nextTrack(false);
    $('#btn-prev', playerEl).onclick = prevTrack;
    $('#btn-shuffle', playerEl).onclick = () => {
      queue.setShuffle(!queue.shuffle);
      toast(queue.shuffle ? 'Shuffle on' : 'Shuffle off');
      renderPlayer(); renderQueue();
    };
    $('#btn-repeat', playerEl).onclick = () => {
      toast(`Repeat: ${queue.cycleRepeat()}`);
      renderPlayer();
    };
    $('#btn-lyrics', playerEl).onclick = () => {
      state.lyricsOpen = !state.lyricsOpen;
      if (state.lyricsOpen) loadLyrics();
      renderRight(); renderPlayer();
    };
    $('#btn-queue', playerEl).onclick = () => {
      state.queueOpen = !state.queueOpen;
      renderQueue(); renderPlayer();
    };
    $('#np-like', playerEl)?.addEventListener('click', () => {
      if (!track) return;
      toast(store.toggleLike(track) ? 'Added to Liked' : 'Removed from Liked');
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
        <h3>Queue ${upcoming.length ? `<span class="queue-count">· ${upcoming.length}</span>` : ''}</h3>
        <div class="queue-head-actions">
          ${upcoming.length ? '<button class="btn queue-clear" id="queue-clear">Clear</button>' : ''}
          <button class="icon-btn" id="queue-close" title="Close queue" aria-label="Close queue">${icon('x', 20)}</button>
        </div>
      </div>
      <div class="queue-list">
        ${upcoming.length ? upcoming.map(({ track, pos, isCurrent }) => `
          <div class="queue-item ${isCurrent ? 'current' : ''}" data-pos="${pos}">
            ${artHtml(track)}
            <div class="q-meta">
              <div class="q-title">${esc(track.title)} ${isCurrent && state.isPlaying ? '<span class="eq" aria-hidden="true"><i></i><i></i><i></i><i></i></span>' : ''}</div>
              <div class="q-artist">${esc(track.artist)}${track.isPreview ? ' · 30s preview' : ''}</div>
            </div>
            <div class="queue-actions">
              <button data-q-up title="Move up" aria-label="Move up" ${pos === 0 ? 'disabled' : ''}>${icon('chevronUp', 18)}</button>
              <button data-q-down title="Move down" aria-label="Move down" ${pos === upcoming.length - 1 ? 'disabled' : ''}>${icon('chevronDown', 18)}</button>
            </div>
            <div class="queue-actions"><button data-q-remove title="Remove from queue" aria-label="Remove from queue">${icon('x', 18)}</button></div>
          </div>`).join('')
        : '<div class="queue-empty">Queue is empty.<br />Play something, or add tracks from a track menu.</div>'}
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

  function renderProfile() {
    const chip = $('#profile-chip', root);
    if (!chip) return;
    const profile = session?.profile;
    chip.innerHTML = profile
      ? `${profile.avatarUrl ? `<img class="avatar" src="${esc(profile.avatarUrl)}" alt="" />` : `<span class="avatar">${esc((profile.name || 'B').charAt(0).toUpperCase())}</span>`}<span class="profile-name">${esc(profile.name)}</span>`
      : '<span class="avatar">B</span><span class="profile-name">Sign in</span>';
    chip.onclick = () => { if (session) openProfileMenu(chip); else showAuth(); };
  }

  function openProfileMenu(anchor) {
    closeMenu();
    const menu = document.createElement('div');
    menu.className = 'menu glass';
    menu.innerHTML = `
      <div class="menu-label">${esc(session.profile.name)}${session.profile.email ? ` · ${esc(session.profile.email)}` : ''}</div>
      <div class="menu-label">${session.provider === 'guest' ? 'Guest profile (this device)' : `Signed in with ${esc(session.provider)}`}</div>
      <hr />
      <button data-act="customize">${icon('sliders', 19)}Customize</button>
      <button data-act="switch">${icon('switch', 19)}Switch account</button>
      <button class="danger" data-act="logout">${icon('logout', 19)}Log out</button>`;
    document.body.appendChild(menu);
    const rect = anchor.getBoundingClientRect();
    menu.style.top = `${rect.bottom + 6}px`;
    menu.style.left = `${Math.max(8, rect.right - menu.offsetWidth)}px`;
    openMenuEl = menu;
    menu.addEventListener('click', (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (!act) return;
      closeMenu();
      if (act === 'customize') { state.settingsOpen = true; renderSettings(); }
      if (act === 'switch') showAuth();
      if (act === 'logout') { session = null; clearSession(window.localStorage); renderProfile(); showAuth(); toast('Logged out'); }
    });
  }

  function showAuth(errorMessage = '') {
    const authRoot = $('#auth-root', root);
    const googleOk = isProviderConfigured(AUTH_CONFIG, 'google');
    const discordOk = isProviderConfigured(AUTH_CONFIG, 'discord');
    authRoot.innerHTML = `
      <div class="auth-screen">
        <div class="auth-card glass" role="dialog" aria-modal="true" aria-label="Sign in to Beatnova">
          <div class="brand"><img src="${logoUrl}" alt="" /><div class="wordmark">Beatnova</div></div>
          <h1>Feel the beat.</h1>
          <p class="auth-sub">Full songs, your playlists, your library — free and open source.</p>
          ${errorMessage ? `<div class="auth-error">${esc(errorMessage)}</div>` : ''}
          <button class="auth-btn" id="auth-google">${icon('globe', 20)} Continue with Google</button>
          <button class="auth-btn discord" id="auth-discord">${icon('gamepad', 20)} Continue with Discord</button>
          <div class="auth-divider">or</div>
          <input type="text" id="auth-guest-name" placeholder="Your name" maxlength="40" autocomplete="name" />
          <button class="auth-btn" id="auth-guest" style="background:var(--glass-active);color:var(--text)">Continue as guest</button>
          <p class="auth-note">${googleOk || discordOk
            ? 'Sign-in only reads your name, avatar, and email. Nothing leaves this device except the provider consent itself.'
            : 'Google/Discord sign-in needs your own OAuth client IDs (docs/auth.md). Guest works right now, fully.'}</p>
        </div>
      </div>`;
    const startOAuth = (provider) => {
      if (!isProviderConfigured(AUTH_CONFIG, provider)) {
        showAuth(`${provider === 'google' ? 'Google' : 'Discord'} sign-in is not configured yet — add your client ID in .env (see docs/auth.md), or continue as guest.`);
        return;
      }
      const stateValue = makeState();
      sessionStorage.setItem('beatnova.oauth', JSON.stringify({ provider, state: stateValue }));
      window.location.href = buildAuthUrl(provider, {
        clientId: AUTH_CONFIG[provider].clientId,
        redirectUri: `${window.location.origin}/`,
        state: stateValue,
      });
    };
    $('#auth-google', authRoot).onclick = () => startOAuth('google');
    $('#auth-discord', authRoot).onclick = () => startOAuth('discord');
    const guest = () => {
      const name = $('#auth-guest-name', authRoot).value.trim();
      session = saveSession(window.localStorage, { profile: makeGuestProfile(name), provider: 'guest' });
      hideAuth(); renderProfile();
      toast(`Welcome${name ? `, ${name}` : ''}`);
    };
    $('#auth-guest', authRoot).onclick = guest;
    $('#auth-guest-name', authRoot).addEventListener('keydown', (e) => { if (e.key === 'Enter') guest(); });
  }
  function hideAuth() { $('#auth-root', root).innerHTML = ''; }

  async function handleAuthCallback() {
    const { accessToken, state: stateValue, error } = parseAuthCallback(window.location.hash);
    if (!accessToken && !error) return false;
    history.replaceState(null, '', window.location.pathname + window.location.search);
    if (error) { showAuth(`Sign-in failed: ${error}`); return true; }
    let pending = null;
    try { pending = JSON.parse(sessionStorage.getItem('beatnova.oauth') ?? 'null'); } catch { /* ignore */ }
    sessionStorage.removeItem('beatnova.oauth');
    if (!pending || pending.state !== stateValue) { showAuth('Sign-in state mismatch — please try again.'); return true; }
    try {
      const profile = await fetchProfile(pending.provider, accessToken);
      session = saveSession(window.localStorage, { profile, provider: pending.provider, accessToken });
      hideAuth(); renderProfile();
      toast(`Welcome, ${profile.name}`);
    } catch (err) {
      showAuth(`Could not fetch your ${pending.provider} profile (${err.message}). Try again or continue as guest.`);
    }
    return true;
  }

  function renderSettings() {
    settingsEl.classList.toggle('open', state.settingsOpen);
    if (!state.settingsOpen) { settingsEl.innerHTML = ''; return; }
    const seg = (key, options) => `<div class="seg">${options.map(([v, label]) =>
      `<button data-setting="${key}" data-value="${v}" class="${String(settings[key]) === String(v) ? 'active' : ''}">${label}</button>`).join('')}</div>`;
    settingsEl.innerHTML = `
      <div class="queue-head" style="padding:0 0 4px"><h3>Customize</h3>
        <button class="icon-btn" id="settings-close" title="Close" aria-label="Close settings">${icon('x', 20)}</button></div>
      <div class="settings-group"><h4>Accent</h4>
        <div class="accent-row">${Object.entries(ACCENTS).map(([name, a]) =>
          `<button class="accent-swatch ${settings.accent === name ? 'active' : ''}" data-accent="${name}" title="${name}" style="background:${a.accent}"></button>`).join('')}</div>
      </div>
      <div class="settings-group"><h4>Theme</h4>${seg('theme', [['dark', 'Dark glass'], ['light', 'Light glass']])}</div>
      <div class="settings-group"><h4>Density</h4>${seg('density', [['comfortable', 'Comfortable'], ['compact', 'Compact']])}</div>
      <div class="settings-group"><h4>Glass</h4>
        <div class="settings-row"><span>Transparency</span>
          <input type="range" id="glass-range" min="0.4" max="0.95" step="0.01" value="${settings.glass}" aria-label="Glass opacity" /></div>
        <div class="settings-row"><span>Collapse sidebar</span>
          <input type="checkbox" id="sidebar-collapse" ${settings.sidebarCollapsed ? 'checked' : ''} style="accent-color:var(--accent);width:18px;height:18px" /></div>
        <div class="settings-row"><span>YouTube Music provider</span>
          <input type="checkbox" id="settings-ytm" ${isYtmEnabled() ? 'checked' : ''} style="accent-color:var(--accent);width:18px;height:18px" /></div>
      </div>
      <div class="settings-group"><h4>Account</h4>
        <div class="settings-row"><span>${session ? esc(session.profile.name) : 'Not signed in'}</span>
          <button class="btn" id="settings-account">${session ? 'Log out' : 'Sign in'}</button></div>
      </div>`;
    const update = (patch) => {
      Object.assign(settings, patch);
      saveSettings(window.localStorage, settings);
      applySettings(settings, document.documentElement);
      renderSettings();
    };
    $('#settings-close', settingsEl).onclick = () => { state.settingsOpen = false; renderSettings(); };
    settingsEl.querySelectorAll('[data-accent]').forEach((b) => { b.onclick = () => update({ accent: b.dataset.accent }); });
    settingsEl.querySelectorAll('[data-setting]').forEach((b) => { b.onclick = () => update({ [b.dataset.setting]: b.dataset.value }); });
    const glass = $('#glass-range', settingsEl);
    paintRange(glass);
    glass.addEventListener('input', () => { settings.glass = Number(glass.value); applySettings(settings, document.documentElement); paintRange(glass); });
    glass.addEventListener('change', () => saveSettings(window.localStorage, settings));
    $('#sidebar-collapse', settingsEl).onchange = (e) => update({ sidebarCollapsed: e.target.checked });
    $('#settings-ytm', settingsEl).onchange = (e) => {
      setYtmEnabled(e.target.checked);
      state.homeSections.clear(); state.trending = null;
      toast(e.target.checked ? 'YouTube Music provider on' : 'YouTube Music provider off');
      renderAll();
    };
    $('#settings-account', settingsEl).onclick = () => {
      state.settingsOpen = false; renderSettings();
      if (session) { session = null; clearSession(window.localStorage); renderProfile(); }
      showAuth();
    };
  }

  async function loadLyrics() {
    const track = queue.current;
    if (!track) { state.lyrics = null; renderRight(); return; }
    if (state.lyrics?.trackId === track.id && state.lyrics.status !== 'error') { renderRight(); return; }
    state.lyrics = { trackId: track.id, status: 'loading', synced: null, plain: null, source: null };
    renderRight();
    try {
      let result = await fetchLrclibLyrics({ title: track.title, artist: track.artist, durationMs: track.durationMs }).catch(() => null);
      if ((!result || (!result.synced && !result.plain)) && track.provider === 'ytmusic') {
        const text = await youtubeMusicProvider.getLyricsText(track.id).catch(() => null);
        if (text) result = { source: 'YouTube Music', synced: null, plain: text };
      }
      if (state.lyrics?.trackId !== track.id) return;
      state.lyrics = result && (result.synced || result.plain)
        ? { trackId: track.id, status: 'done', synced: result.synced, plain: result.plain, source: result.source === 'lrclib' ? 'LRCLIB' : result.source }
        : { trackId: track.id, status: 'empty', synced: null, plain: null, source: null };
    } catch {
      if (state.lyrics?.trackId === track.id) state.lyrics = { trackId: track.id, status: 'error', synced: null, plain: null, source: null };
    }
    renderRight();
  }

  function highlightLyrics() {
    if (!state.lyricsOpen || !state.lyrics?.synced) return;
    const idx = activeLineIndex(state.lyrics.synced, audio.currentTime * 1000);
    rightEl.querySelectorAll('.lyrics-line').forEach((el, i) => {
      const active = i === idx;
      if (active && !el.classList.contains('active')) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      el.classList.toggle('active', active);
    });
  }

  function renderRight() {
    const layout = $('#layout', root);
    layout.classList.toggle('has-right', state.lyricsOpen);
    rightEl.hidden = !state.lyricsOpen;
    if (!state.lyricsOpen) { rightEl.innerHTML = ''; return; }
    const track = queue.current;
    const lyr = state.lyrics;
    let lyricsBody;
    if (!track) lyricsBody = '<div class="lyrics-empty">Play a song to see its lyrics here.</div>';
    else if (!lyr || lyr.status === 'loading') lyricsBody = '<div class="lyrics-empty">Finding lyrics…</div>';
    else if (lyr.status === 'empty') lyricsBody = '<div class="lyrics-empty">No lyrics found for this track yet.</div>';
    else if (lyr.status === 'error') lyricsBody = '<div class="lyrics-empty">Lyrics failed to load. <button class="play-all" id="lyrics-retry" style="color:var(--accent-text);font-weight:600">Retry</button></div>';
    else if (lyr.synced) lyricsBody = lyr.synced.map((l) => `<div class="lyrics-line">${esc(l.text || '...')}</div>`).join('');
    else lyricsBody = `<div class="lyrics-plain">${esc(parsePlainLyrics(lyr.plain).join('\n'))}</div>`;
    rightEl.innerHTML = `
      <h3>Now playing</h3>
      ${track ? `${track.artwork ? `<img class="np-art" src="${esc(track.artwork)}" alt="" />` : '<div class="np-art" style="display:grid;place-items:center;font-size:48px;color:var(--text-3)">B</div>'}
        <div class="np-name">${esc(track.title)}</div>
        <div class="np-by">${track.artistId ? `<button class="artist-link" id="np-artist">${esc(track.artist)}</button>` : esc(track.artist)}</div>` : '<div class="lyrics-empty">Nothing playing yet.</div>'}
      <div class="lyrics">
        <div class="lyrics-head"><h3 style="margin:0">Lyrics</h3>${lyr?.source ? `<span class="lyrics-source">${esc(lyr.source)}</span>` : ''}</div>
        ${lyricsBody}
      </div>`;
    $('#np-artist', rightEl)?.addEventListener('click', () => goArtist(track.artistId));
    $('#lyrics-retry', rightEl)?.addEventListener('click', () => { state.lyrics = null; loadLyrics(); });
    highlightLyrics();
  }

  function renderAll() {
    renderSidebar();
    renderView();
    renderPlayer();
    renderQueue();
    renderProfile();
    renderRight();
  }

  // ---------------- search ----------------
  function mergeSearchSongs(merged, groupedSongs) {
    const local = merged.filter((t) => t.provider === 'local');
    const previews = merged.filter((t) => t.isPreview);
    const seen = new Set([...local, ...groupedSongs].map((t) => t.id));
    return [...local, ...groupedSongs, ...previews.filter((t) => !seen.has(t.id))];
  }
  let searchTimer = null;
  let searchAbort = null;
  async function runSearch(query) {
    state.searchQuery = query;
    if (!query.trim()) {
      state.searchResults = [];
      state.searchArtists = [];
      state.searchAlbums = [];
      state.searchState = 'idle';
      if (state.view === 'search') renderView();
      return;
    }
    state.searchState = 'loading';
    if (state.view === 'search') renderView();
    searchAbort?.abort();
    searchAbort = new AbortController();
    try {
      const [{ tracks, errors }, grouped] = await Promise.all([
        searchAll(query, { signal: searchAbort.signal }),
        youtubeMusicProvider.searchGrouped(query).catch(() => ({ artists: [], albums: [], songs: [] })),
      ]);
      if (state.searchQuery !== query) return;
      // Grouped songs are the accurate catalog order; merged list keeps
      // local files + preview fallback. Prefer grouped when present.
      state.searchResults = grouped.songs?.length ? mergeSearchSongs(tracks, grouped.songs) : tracks;
      state.searchArtists = grouped.artists ?? [];
      state.searchAlbums = grouped.albums ?? [];
      state.searchErrors = errors;
      state.searchState = state.searchResults.length || state.searchArtists.length || !errors.length ? 'done' : 'error';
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
      toast(`Added ${added.length} file${added.length === 1 ? '' : 's'}.`);
      go('local');
    } else {
      toast('No audio files in there — try MP3, FLAC, M4A…');
    }
  }

  $('#settings-btn', root).onclick = () => { state.settingsOpen = !state.settingsOpen; renderSettings(); };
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
  handleAuthCallback().then((handled) => {
    if (!handled && !session) showAuth();
  });
}
