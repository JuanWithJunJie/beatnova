// Loptune app: vanilla JS, no framework. State, routing and painting live
// here; pages are in src/views, controls in src/actions.js, sound in
// src/player.

import { Queue } from './player/queue.js';
import { createPlayer } from './player/controller.js';
import { createDeck } from './player/deck.js';
import { saveSessionState, loadSessionState, sessionKey } from './session.js';
import { audiusProvider } from './providers/audius.js';
import { radioProvider } from './providers/radio.js';
import { NAME } from './brand.js';
import { moveSavedData } from './moved.js';
import { Store } from './store.js';
import { EventLog, eventsKey } from './events.js';
import { Profiles, libraryKey } from './profiles.js';
import { AUTH_CONFIG, isProviderConfigured } from './config/auth.js';
import { AUTH_PROVIDERS, buildAuthUrl, parseAuthCallback, fetchProfile, makeState } from './auth.js';
import { loadSettings, saveSettings, applySettings, resolveTheme, toggledTheme } from './customize.js';
import { fetchLrclibLyrics, activeLineIndex, karaokeLines, wordFill, breakLeft, LyricsShelf } from './lyrics.js';
import { createCatalog } from './catalog.js';
import { createActions, createSubmits, createInputs } from './actions.js';
import { $, $$, esc, fmtTime, plural } from './ui/html.js';
import { icon } from './ui/icons.js';
import { startBunny } from './ui/bunny.js';
import { toast, closeMenu, openDialog } from './ui/overlays.js';
import { shell, panel, stage, nowPlaying, profileButton, lyrics as lyricsHtml, lyricTools, singing } from './views/shell.js';
import { home, hero } from './views/home.js';
import { radio } from './views/radio.js';
import { sound } from './views/sound.js';
import { search, charts, genre } from './views/explore.js';
import { liked, playlist, history as historyPage, album, artist, library, libraryList, tableRows } from './views/collection.js';
import { downloads as downloadsPage } from './views/downloads.js';
import { createDownloads, indexedDbBackend, createAudioFetcher } from './downloads.js';
import { downloadButton, downloadEntityButton } from './ui/components.js';
import { settings as settingsPage } from './views/settings.js';
import { auth } from './views/auth.js';
import { buildActivity, createRpcUpdater, invokeRpc } from './rpc.js';

const VIEWS = { home, search, charts, genre, radio, sound, liked, playlist, history: historyPage, album, artist, library, downloads: downloadsPage, settings: settingsPage };
const LIBRARY_VIEWS = new Set(['liked', 'playlist', 'history', 'library', 'downloads']);
const TITLES = { home: 'Home', search: 'Explore', charts: 'Charts', liked: 'Liked songs', history: 'Recently played', library: 'Your library', downloads: 'Downloads', radio: 'Radio', sound: 'Your sound', settings: 'Settings' };

export function parseRoute(hash) {
  const [name, ...rest] = String(hash ?? '').replace(/^#\/?/, '').split('/');
  let id = rest.join('/');
  try { id = decodeURIComponent(id); } catch { /* keep it as typed */ }
  return Object.hasOwn(VIEWS, name) ? { name, id } : { name: 'home', id: '' };
}

export function startApp(root) {
  const storage = window.localStorage;
  moveSavedData(storage);
  const lightQuery = window.matchMedia('(prefers-color-scheme: light)');
  const stillQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  const freshTable = () => ({ filter: '', sort: 'added', source: [], meta: {} });

  const ctx = {
    store: new Store(storage, 'loptune.signed-out'),
    radio: radioProvider,
    shelf: new LyricsShelf(storage),
    events: new EventLog(storage, eventsKey('signed-out')),
    settings: loadSettings(storage),
    profiles: new Profiles(storage),
    catalog: createCatalog({ backup: audiusProvider }),
    authProviders: AUTH_PROVIDERS.filter((p) => isProviderConfigured(AUTH_CONFIG, p)),
    isDesktop: '__TAURI_INTERNALS__' in window,
    route: { name: 'home', id: '' },
    state: { panel: null, libFilter: null, searchFilter: 'all', table: freshTable(), lyrics: null, authCreate: false, authError: '', authDesktop: null, authUrl: '', karaoke: false, singLine: -1, storageEstimate: null },
    motionOk: () => ctx.settings.motion && !stillQuery.matches,
  };
  // Offline downloads: app-private storage only (IndexedDB), one
  // profile at a time, fetched through the playback stream paths.
  ctx.downloads = createDownloads({
    backend: indexedDbBackend(),
    fetchAudio: createAudioFetcher({ catalog: ctx.catalog }),
    onChange: (change) => ctx.downloadsChanged?.(change),
  });
  const applyLook = () => {
    applySettings(ctx.settings, document.documentElement, { prefersLight: lightQuery.matches });
    const label = `Switch to ${resolveTheme(ctx.settings.theme, lightQuery.matches) === 'dark' ? 'White' : 'Black'} theme`;
    $$('[data-act="toggle-theme"]', root).forEach((el) => { el.setAttribute('aria-label', label); el.title = label; });
    $$('[data-act="setting"][data-key="theme"]', root).forEach((el) =>
      el.setAttribute('aria-pressed', String(el.dataset.value === ctx.settings.theme)));
  };
  applyLook();
  lightQuery.addEventListener('change', applyLook);

  // Discord Rich Presence: desktop only, throttled, silent if Discord
  // is closed. Presence follows the loaded track; no track = cleared.
  const rpc = createRpcUpdater({ send: invokeRpc });
  const rpcUpdate = (force = false) => {
    if (!ctx.isDesktop) return;
    if (!ctx.settings.discordRpc) { rpc.clear(); return; }
    const track = ctx.player?.queue.current;
    rpc.update(track ? buildActivity({
      track, playing: ctx.player.isPlaying(),
      position: ctx.player.position(), duration: ctx.player.duration(),
    }) : null, { force });
  };

  const audio = createDeck();
  ctx.player = createPlayer({
    audio, queue: new Queue(), catalog: ctx.catalog, toast,
    getStore: () => ctx.store,
    getSettings: () => ctx.settings,
    getDownloads: () => ctx.downloads,
    hooks: {
      track: () => { paintTrack(); sync(); loadLyrics(); rpcUpdate(true); keepPlace(); },
      state: () => { sync(); rpcUpdate(); if (!player.isPlaying()) keepPlace(); },
      seek: () => { rpcUpdate(true); keepPlace(); },
      time: () => paintTime(),
      queue: () => { paintPanel(); keepPlace(); },
      volume: () => paintVolume(),
      recent: () => { if (ctx.route.name === 'history') ctx.render(); },
      event: (type, track, data) => ctx.events.record(type, { track, ...data }),
    },
  });
  const { player } = ctx;
  const { queue } = player;
  // ---------------- keeping things saved ----------------
  // The queue, the song and the second you are at, so coming back after
  // closing, reloading or logging out continues where you left off.
  let placeOn = false;
  function keepPlace() {
    if (placeOn) saveSessionState(storage, sessionKey(ctx.profiles.activeId), { queue, position: player.position(), source: player.source });
  }
  setInterval(() => { if (player.isPlaying()) keepPlace(); }, 5000);
  const saveAll = () => { keepPlace(); ctx.store.flush(); };
  window.addEventListener('pagehide', saveAll);
  document.addEventListener('visibilitychange', () => { if (document.hidden) saveAll(); });
  let warnedAt = 0;
  const onProblem = () => {
    if (Date.now() - warnedAt < 60000) return;
    warnedAt = Date.now();
    toast('This device is out of room, so new likes and playlists are not being saved. Download a backup in Settings, then free some space.');
  };
  // Another tab changed this library: take it over, or the older copy here
  // would overwrite it on the next like.
  window.addEventListener('storage', (e) => {
    if (!signedIn() || !e.newValue) return;
    if (e.key === ctx.store.key) { ctx.store.reload(); ctx.libraryChanged(); sync(); }
    if (e.key === ctx.events.key) ctx.events = new EventLog(storage, ctx.events.key);
  });

  const signedIn = () => Boolean(ctx.profiles.active) && Boolean($('#view', root));

  // ---------------- lists: which songs a row or card belongs to ----------------
  let lists = new Map();
  let listCount = 0;
  ctx.list = (tracks, meta = {}) => {
    listCount += 1;
    lists.set(`l${listCount}`, { tracks, meta });
    return `l${listCount}`;
  };
  ctx.getList = (id) => (id === 'queue'
    ? { tracks: queue.upcoming().map((i) => i.track), meta: {} }
    : lists.get(id));

  // ---------------- slots: parts of a page that load ----------------
  const resources = new Map(); // key -> { status, data, error, promise }
  const slots = new Map(); // key -> { load, paint, bones }
  ctx.fetch = (key, load) => {
    let entry = resources.get(key);
    if (!entry || entry.status === 'error') {
      entry = { status: 'loading' };
      entry.promise = load().then(
        (data) => { Object.assign(entry, { status: 'done', data }); return data; },
        (error) => { Object.assign(entry, { status: 'error', error }); throw error; },
      );
      resources.set(key, entry);
    }
    return entry.promise;
  };
  const slotHtml = (key) => {
    const { paint, bones } = slots.get(key);
    const entry = resources.get(key);
    if (entry.status === 'loading') return bones();
    if (entry.status === 'error') {
      return `<div class="load-error">${icon('alert', 28)}<p>${esc(entry.error?.message || 'This did not load.')}</p><button class="btn" data-act="retry" data-key="${esc(key)}">Try again</button></div>`;
    }
    return paint(entry.data);
  };
  function startSlot(key) {
    const { load } = slots.get(key);
    const repaint = () => {
      const el = slots.has(key) && $$('[data-slot]', root).find((s) => s.dataset.slot === key);
      if (el) { el.innerHTML = slotHtml(key); afterPaint(); }
    };
    if (resources.get(key)?.status === 'done') return;
    ctx.fetch(key, load).then(repaint, repaint);
  }
  ctx.slot = (key, load, paint, bones) => {
    slots.set(key, { load, paint, bones });
    startSlot(key);
    return `<div data-slot="${esc(key)}">${slotHtml(key)}</div>`;
  };
  ctx.retry = (key) => {
    startSlot(key);
    const el = $$('[data-slot]', root).find((s) => s.dataset.slot === key);
    if (el) el.innerHTML = slotHtml(key);
  };
  ctx.forgetCatalog = () => resources.clear();

  // ---------------- routing ----------------
  const scrolls = new Map();
  let shownHash = null;
  let forwardMove = false; // true when the listener opened a page, false on back/forward
  ctx.go = (hash, { replace = false } = {}) => {
    if (hash === window.location.hash) { ctx.render(); return; }
    forwardMove = true;
    if (replace) { window.history.replaceState(null, '', hash); onRoute(); }
    else window.location.hash = hash;
  };
  function onRoute() {
    if (!signedIn()) return;
    const { hash } = window.location;
    if (shownHash !== null) scrolls.set(shownHash, $('#main', root).scrollTop);
    const opened = forwardMove;
    forwardMove = false;
    shownHash = hash;
    ctx.route = parseRoute(hash);
    if (opened && ctx.route.name === 'artist' && ctx.route.id) {
      ctx.events.record('artist_view', { artistId: ctx.route.id });
    }
    ctx.state.table = freshTable();
    if (ctx.route.name !== 'search') ctx.state.searchFilter = 'all';
    if (ctx.route.name === 'downloads') {
      navigator.storage?.estimate?.()
        .then((estimate) => {
          ctx.state.storageEstimate = estimate;
          if (ctx.route.name === 'downloads') ctx.render();
        })
        .catch(() => {});
    }
    closeMenu();
    ctx.closeStage();
    ctx.render();
    const view = $('#view', root);
    $('#main', root).scrollTop = opened ? 0 : scrolls.get(hash) ?? 0;
    const input = $('#search', root);
    if (document.activeElement !== input) input.value = ctx.route.name === 'search' ? ctx.route.id : '';
    if (opened && !root.contains(document.activeElement)) view.focus({ preventScroll: true });
  }
  window.addEventListener('hashchange', onRoute);

  // ---------------- painting ----------------
  // Repainting replaces nodes, so put the keyboard focus back on the
  // same control afterwards.
  function keepingFocus(paint) {
    const el = document.activeElement;
    const data = el?.dataset ?? {};
    const selector = el?.id ? `#${CSS.escape(el.id)}`
      : data.act ? ['act', 'key', 'value', 'id'].filter((k) => data[k] !== undefined).map((k) => `[data-${k}="${CSS.escape(data[k])}"]`).join('') : null;
    paint();
    if (selector && !el.isConnected) $(selector, root)?.focus({ preventScroll: true });
  }

  ctx.render = () => {
    if (!signedIn()) return;
    lists = new Map();
    slots.clear();
    const { name, id } = ctx.route;
    keepingFocus(() => { $('#view', root).innerHTML = VIEWS[name](ctx, { id }); });
    const active = { genre: 'search' }[name] ?? name;
    $$('[data-nav]', root).forEach((a) => (a.dataset.nav === active ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
    paintLibrary();
    afterPaint();
  };

  function afterPaint() {
    sync();
    paintTitle();
  }

  function paintTitle() {
    const track = queue.current;
    document.title = track && player.isPlaying() ? `${track.title} · ${track.artist}`
      : `${TITLES[ctx.route.name] || $('#view h1', root)?.textContent || NAME} · ${NAME}`.replace(`${NAME} · ${NAME}`, NAME);
  }

  function paintLibrary() {
    keepingFocus(() => { $('#library', root).innerHTML = libraryList(ctx); });
  }
  ctx.libraryChanged = () => {
    if (!signedIn()) return;
    if (LIBRARY_VIEWS.has(ctx.route.name)) ctx.render();
    else { paintLibrary(); sync(); }
  };
  ctx.paintTable = () => { $('#table', root).innerHTML = tableRows(ctx); sync(); };
  ctx.queueChanged = () => { paintPanel(); sync(); };

  // Download progress ticks update buttons and bars in place, so a
  // long album download never repaints the page under the listener.
  // State changes (queued, done, failed, removed) repaint properly.
  function repaintButton(el, html) {
    const holder = document.createElement('div');
    holder.innerHTML = html;
    const fresh = holder.firstElementChild;
    if (!fresh) return;
    el.className = fresh.className;
    el.innerHTML = fresh.innerHTML;
    for (const name of ['aria-label', 'aria-pressed', 'title']) {
      if (fresh.hasAttribute(name)) el.setAttribute(name, fresh.getAttribute(name));
      else el.removeAttribute(name);
    }
    el.disabled = fresh.disabled;
  }
  function syncDownloadButtons() {
    $$('[data-dl]', root).forEach((el) => {
      repaintButton(el, downloadButton(ctx, { id: el.dataset.dl, title: el.dataset.title ?? '', live: el.dataset.live === 'true' }));
    });
    $$('[data-dl-entity]', root).forEach((el) => {
      const tracks = (el.dataset.dlIds ?? '').split(',').filter(Boolean).map((id) => ({ id }));
      if (tracks.length) {
        repaintButton(el, downloadEntityButton(ctx, {
          kind: el.dataset.type, id: el.dataset.id, name: el.dataset.name, tracks,
        }));
      }
    });
    $$('[data-dl-bar]', root).forEach((el) => {
      const job = ctx.downloads.jobOf(el.dataset.dlBar);
      const percent = job?.progress === null || job?.progress === undefined
        ? 0 : Math.floor(job.progress * 100);
      el.style.width = `${percent}%`;
      el.closest('[role="progressbar"]')?.setAttribute('aria-valuenow', String(percent));
    });
    $$('[data-dl-pct]', root).forEach((el) => {
      const job = ctx.downloads.jobOf(el.dataset.dlPct);
      if (job?.progress !== null && job?.progress !== undefined) {
        el.textContent = `${Math.floor(job.progress * 100)}%`;
      }
    });
  }
  ctx.downloadsChanged = ({ kind }) => {
    if (!signedIn()) return;
    if (kind === 'progress') { syncDownloadButtons(); return; }
    paintLibrary();
    if (['downloads', 'liked', 'playlist', 'album', 'library'].includes(ctx.route.name)) ctx.render();
    else { syncDownloadButtons(); if (ctx.state.panel) paintPanel(); sync(); }
  };

  function paintTrack() {
    if (!signedIn()) return;
    keepingFocus(() => $$('[data-now-playing]', root).forEach((el) => { el.innerHTML = nowPlaying(ctx); }));
    paintPanel();
    paintStage();
    if (ctx.route.name === 'home') $$('[data-hero]', root).forEach((el) => keepingFocus(() => { el.innerHTML = hero(ctx); }));
    paintTime();
    paintTitle();
  }

  function paintPanel() {
    const el = $('#panel', root);
    if (!el) return;
    el.hidden = !ctx.state.panel;
    $('#layout', root).classList.toggle('with-panel', Boolean(ctx.state.panel));
    const top = $('.panel-body', el)?.scrollTop ?? 0;
    keepingFocus(() => { el.innerHTML = ctx.state.panel ? panel(ctx) : ''; });
    const body = $('.panel-body', el);
    if (body) body.scrollTop = top;
    lyricLine = -1;
    paintLyricLine();
    sync();
  }
  const wideQuery = window.matchMedia('(min-width: 1181px)');
  ctx.setPanel = (tab) => {
    if (tab) ctx.closeStage();
    ctx.state.panel = tab;
    // Where the panel has its own column, it is remembered. Elsewhere it lies on top of the page.
    if (wideQuery.matches) ctx.settings = saveSettings(storage, { ...ctx.settings, panelOpen: Boolean(tab) });
    paintPanel(); if (tab === 'lyrics') { loadLyrics(); followWords(); }
  };

  // Everything that depends on play state, patched in place.
  function sync() {
    if (!signedIn()) return;
    const current = queue.current;
    const playing = player.isPlaying();
    const layout = $('#layout', root);
    root.classList.toggle('playing', playing);
    $$('[data-track]', layout).forEach((el) => {
      const on = el.dataset.track === current?.id;
      el.classList.toggle('is-current', on);
      el.classList.toggle('is-playing', on && playing);
    });
    $$('[data-source]', layout).forEach((el) => {
      const on = Boolean(current) && el.dataset.source === player.source?.key;
      el.classList.toggle('is-current', on);
      el.classList.toggle('is-playing', on && playing);
      if (el.dataset.name) el.setAttribute('aria-label', `${on && playing ? 'Pause' : 'Play'} ${el.dataset.name}`);
    });
    $$('[data-main-play]', root).forEach((el) => {
      el.classList.toggle('is-playing', playing);
      el.classList.toggle('is-loading', player.loading);
      el.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    });
    $('#stage', root)?.classList.toggle('is-playing', playing);
    $$('[data-like]', root).forEach((el) => {
      const on = ctx.store.isLiked(el.dataset.like);
      el.setAttribute('aria-pressed', on);
      el.setAttribute('aria-label', `${on ? 'Remove from' : 'Add to'} liked songs`);
    });
    const on = { shuffle: queue.shuffle, repeat: queue.repeat !== 'off', sleep: Boolean(player.sleep), queue: ctx.state.panel === 'queue', lyrics: ctx.state.panel === 'lyrics' };
    $$('[data-on]', root).forEach((el) => el.setAttribute('aria-pressed', on[el.dataset.on]));
    $$('[data-on="repeat"]', root).forEach((el) => el.classList.toggle('one', queue.repeat === 'one'));
    // With nothing loaded there is nothing to skip, so say so.
    $$('[data-act="next"], [data-act="prev"], [data-act="open-stage"], .extras [data-act="open-karaoke"]', root).forEach((el) => { el.disabled = !current; });
    if (playing) followWords();
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = playing ? 'playing' : current ? 'paused' : 'none';
    paintTitle();
  }
  ctx.sync = sync;

  let dragging = null; // seconds while the wave is held
  function paintTime() {
    const total = player.duration();
    const now = dragging ?? player.position();
    const live = Boolean(queue.current?.live);
    $$('[data-wave]', root).forEach((el) => {
      el.classList.toggle('live', live);
      el.style.setProperty('--p', `${total ? Math.min(100, (now / total) * 100) : 0}%`);
      el.setAttribute('aria-valuemax', Math.round(total));
      el.setAttribute('aria-valuenow', Math.round(now));
      el.setAttribute('aria-valuetext', `${fmtTime(now * 1000)} of ${fmtTime(total * 1000)}`);
    });
    $$('[data-now]', root).forEach((el) => { el.textContent = fmtTime(now * 1000); });
    $$('[data-total]', root).forEach((el) => { el.textContent = live ? 'Live' : fmtTime(total * 1000); });
    paintLyricLine();
  }

  function paintVolume() {
    const input = $('[data-input="volume"]', root);
    if (!input) return;
    const level = audio.muted ? 0 : ctx.store.volume;
    if (document.activeElement !== input || audio.muted) input.value = level;
    input.style.setProperty('--p', `${level * 100}%`);
    const button = $('[data-mute]', root);
    button.innerHTML = icon(level === 0 ? 'volumeX' : level < 0.5 ? 'volumeLow' : 'volume', 20);
    button.setAttribute('aria-label', audio.muted ? 'Unmute' : 'Mute');
    button.title = audio.muted ? 'Unmute' : 'Mute';
  }

  // ---------------- lyrics ----------------
  let lyricLine = -1;
  function loadLyrics(force = false) {
    const track = queue.current;
    const wanted = ctx.state.panel === 'lyrics' || $('#stage', root)?.open;
    if (!wanted) return;
    if (!force && track && ctx.state.lyrics?.id === track.id && ctx.state.lyrics.status !== 'error') return;
    if (!track || track.live) { ctx.state.lyrics = null; paintLyrics(); return; }
    const mine = { id: track.id, status: 'loading', shift: ctx.shelf.shift(track.id) };
    ctx.state.lyrics = mine;
    ctx.state.singLine = -1;
    const show = (found) => {
      if (ctx.state.lyrics !== mine) return;
      Object.assign(mine, found, found.synced ? { synced: karaokeLines(found.synced) } : {});
      paintLyrics();
    };
    const kept = ctx.shelf.get(track.id);
    if (kept) { show({ status: 'done', ...kept }); return; }
    paintLyrics();
    fetchLrclibLyrics({ title: track.title, artist: track.artist, durationMs: track.durationMs ?? player.duration() * 1000 })
      .catch(() => ({ failed: true }))
      .then(async (found) => {
        if (found?.synced || found?.plain) {
          const result = { synced: found.synced, plain: found.plain, source: 'LRCLIB', wordTimed: found.wordTimed, loose: found.loose };
          ctx.shelf.put(track.id, result);
          return { status: 'done', ...result };
        }
        const plain = await ctx.catalog.lyricsText(track);
        if (plain) return { status: 'done', plain, source: 'YouTube Music' };
        return { status: found?.failed ? 'error' : 'empty', instrumental: found?.instrumental };
      })
      .then(show);
  }
  ctx.loadLyrics = loadLyrics;
  const paintTools = () => $$('.lyric-tools', root).forEach((el) => keepingFocus(() => { el.outerHTML = lyricTools(ctx); }));
  function paintLyrics() {
    if (ctx.state.panel === 'lyrics') paintPanel();
    const el = $('#stage [data-lyrics]', root);
    if (el) el.innerHTML = lyricsHtml(ctx);
    const sing = $('#stage [data-sing]', root);
    if (sing) sing.innerHTML = singing(ctx);
    if ($('#stage', root)?.open) paintTools();
    lyricLine = -1;
    paintLyricLine();
  }
  ctx.shiftLyrics = (by) => {
    const l = ctx.state.lyrics;
    if (!l?.synced) return;
    l.shift = ctx.shelf.setShift(l.id, by ? l.shift + by : 0);
    paintTools();
    lyricLine = -1;
    paintLyricLine();
  };
  ctx.lowerVocals = (value) => { audio.lowerVocals(value); paintTools(); };
  const lyricTime = () => player.position() * 1000 - (ctx.state.lyrics?.shift ?? 0);

  function paintLyricLine() {
    const l = ctx.state.lyrics;
    if (!l?.synced || l.id !== queue.current?.id) return;
    // A line lights up a breath early, so there is time to read it.
    const index = activeLineIndex(l.synced, lyricTime() + 150);
    if (index !== lyricLine) {
      lyricLine = index;
      ctx.state.singLine = index;
      const sing = $('#stage [data-sing]', root);
      if (sing) sing.innerHTML = singing(ctx);
      $$('[data-lyrics]', root).forEach((box) => {
        $$('.line', box).forEach((el, i) => {
          el.classList.toggle('active', i === index);
          el.classList.toggle('past', i < index);
        });
        const line = $(`[data-line="${index}"]`, box);
        if (!line || box.matches(':hover')) return; // reading ahead: leave the scroll alone
        box.scrollTo({ top: line.offsetTop - box.clientHeight * 0.4, behavior: ctx.motionOk() ? 'smooth' : 'auto' });
      });
    }
    paintWords();
  }

  function paintWords() {
    const l = ctx.state.lyrics;
    const line = l?.synced?.[lyricLine];
    const t = lyricTime();
    if (line?.words.length) {
      $$('[data-lyrics] .line.active, [data-sing] .line.active', root).forEach((el) => {
        $$('.w', el).forEach((w, i) => { if (line.words[i]) w.style.setProperty('--f', `${(wordFill(line.words[i], t) * 100).toFixed(1)}%`); });
      });
    }
    paintJumper(line, t);
    const count = $('[data-count]', root);
    if (count && l?.synced) {
      const left = breakLeft(l.synced, t);
      count.hidden = left === null || !player.isPlaying();
      if (left !== null) $$('i', count).forEach((dot, i) => dot.classList.toggle('on', left > i * 1000));
    }
  }

  // Karaoke: Lop lands on each word as it is sung.
  let jumpedTo = '';
  function paintJumper(line, t) {
    const el = $('[data-jumper]', root);
    if (!el) return;
    const words = $$('[data-sing] .line.active .w', root);
    let at = line?.words.length ? line.words.findLastIndex((w) => w.timeMs <= t) : -1;
    el.hidden = !words.length || (at < 0 && !line?.words.length);
    if (el.hidden) { jumpedTo = ''; return; }
    at = Math.max(0, at);
    while (at > 0 && line.words[at - 1].joined) at -= 1; // syllables of one word are one jump
    const key = `${lyricLine}:${at}`;
    if (key === jumpedTo || !words[at]) return;
    jumpedTo = key;
    const box = el.parentElement.getBoundingClientRect(); const word = words[at].getClientRects()[0] ?? words[at].getBoundingClientRect();
    el.style.left = `${word.left - box.left + word.width / 2}px`;
    el.style.top = `${word.top - box.top + word.height * 0.13}px`; // her feet touch the letters
    el.classList.remove('jump');
    void el.offsetWidth;
    el.classList.add('jump');
  }

  // Sound position arrives four times a second, too coarse for words, so
  // while lyrics are on screen they follow every frame.
  let following = false;
  function followWords() {
    if (following) return;
    const step = () => {
      following = player.isPlaying() && !document.hidden && Boolean(ctx.state.lyrics?.synced) && (ctx.state.panel === 'lyrics' || Boolean($('#stage', root)?.open));
      if (!following) return;
      paintLyricLine();
      requestAnimationFrame(step);
    };
    step();
  }

  // ---------------- full screen player ----------------
  function paintStage() {
    jumpedTo = '';
    const el = $('#stage', root);
    if (!el?.open) return;
    if (!queue.current) { el.close(); return; }
    keepingFocus(() => { el.innerHTML = stage(ctx); });
    lyricLine = -1;
    paintTime();
  }
  ctx.openStage = ({ karaoke = false } = {}) => {
    const el = $('#stage', root);
    if (!queue.current) return;
    if (queue.current.live && karaoke) { toast('Live radio has no lyrics to sing along to.'); return; }
    ctx.state.karaoke = karaoke;
    el.classList.toggle('singing', karaoke);
    if (!el.open) el.showModal();
    paintStage();
    sync();
    paintTime();
    loadLyrics();
    followWords();
  };
  ctx.closeStage = () => $('#stage', root)?.close();

  // ---------------- settings and profiles ----------------
  ctx.updateSettings = (patch) => {
    ctx.settings = saveSettings(storage, { ...ctx.settings, ...patch });
    applyLook();
    if ('speed' in patch) player.setSpeed(ctx.settings.speed);
    if ('discordRpc' in patch) rpcUpdate(true);
    // Theme applies in place: no repaint, so music, scroll and focus stay.
    if (Object.keys(patch).every((key) => key === 'theme')) return;
    if ('sidebarCollapsed' in patch && ctx.route.name !== 'settings') return;
    ctx.render();
  };
  ctx.toggleTheme = () => ctx.updateSettings({ theme: toggledTheme(ctx.settings, lightQuery.matches) });
  ctx.recordSearch = (query) => {
    ctx.store.addSearch(query);
    if (String(query ?? '').trim()) ctx.events.record('search', { query });
  };
  ctx.profileChanged = () => { $('#profile-btn', root).innerHTML = profileButton(ctx.profiles.active); ctx.render(); };

  ctx.showAuth = ({ create = false, error = '' } = {}) => {
    Object.assign(ctx.state, { authCreate: create, authError: error });
    root.innerHTML = auth(ctx);
    document.title = NAME;
    if (create) $('#new-name', root)?.focus();
  };
  ctx.signOut = () => {
    saveAll();
    placeOn = false; // stopping must not erase the place just saved
    ctx.downloads.setProfile(null);
    player.stop();
    ctx.state.panel = null;
    ctx.closeStage();
    ctx.profiles.signOut();
    ctx.showAuth();
  };
  ctx.enter = ({ shelves = [] } = {}) => {
    const profile = ctx.profiles.active;
    placeOn = false;
    ctx.store = new Store(storage, libraryKey(profile.id), { onProblem });
    ctx.events = new EventLog(storage, eventsKey(profile.id));
    ctx.downloads.setProfile(profile.id);
    if (shelves.length) ctx.store.setShelves(shelves);
    Object.assign(ctx.state, { panel: wideQuery.matches && ctx.settings.panelOpen ? 'queue' : null, libFilter: null, lyrics: null, authError: '' });
    root.innerHTML = `${shell()}<dialog class="stage" id="stage" aria-label="Full screen player"></dialog>`;
    $('#profile-btn', root).innerHTML = profileButton(profile);
    applyLook();
    player.applyVolume();
    paintVolume();
    const main = $('#main', root);
    main.addEventListener('scroll', () => main.classList.toggle('scrolled', main.scrollTop > 40), { passive: true });
    paintTrack();
    shownHash = null;
    forwardMove = true;
    onRoute();
    const place = loadSessionState(storage, sessionKey(profile.id));
    if (place) player.prime(place.tracks, place.source, place);
    else player.prime(ctx.store.recents, { key: 'history:all', label: 'Recently played' });
    placeOn = true;
    // Ask the browser not to clear this site when space runs low.
    if ((!ctx.store.isEmpty || ctx.downloads.count) && !/Firefox/.test(navigator.userAgent)) navigator.storage?.persist?.().catch(() => {});
  };

  /** First time in with Discord: music saved under another profile here can come along. */
  function offerMusic() {
    if (!ctx.store.isEmpty) return;
    const me = ctx.profiles.active;
    const others = ctx.profiles.list.filter((p) => p.id !== me.id).map((p) => ({ p, has: ctx.profiles.count(p.id) })).filter(({ has }) => !has.empty);
    if (!others.length) return;
    openDialog({
      title: 'Bring your music along?', body: 'You already saved music on this device. Copy it into your Discord profile, and it stays with you each time you sign in here. Nothing is removed from the old profile.',
      choices: others.map(({ p, has }) => ({ value: p.id, label: p.name, note: `${plural(has.songs, 'liked song')}, ${plural(has.playlists, 'playlist')}` })),
      confirm: 'Bring it along', cancel: 'Start empty',
      onConfirm: ({ choice }) => {
        ctx.profiles.copyLibrary(choice, me.id);
        ctx.enter();
        toast('Your music is here.');
      },
    });
  }

  // ---------------- sign-in with Discord ----------------
  ctx.startOAuth = async (provider) => {
    const state = makeState();
    saveAll();
    sessionStorage.setItem('loptune.oauth', JSON.stringify({ provider, state }));
    if (!ctx.isDesktop) {
      window.location.href = buildAuthUrl(provider, {
        clientId: AUTH_CONFIG[provider].clientId, redirectUri: `${window.location.origin}/`, state,
      });
      return;
    }
    // Desktop: the provider cannot redirect back into the app window, so
    // sign-in opens in the system browser and the redirect link (which
    // carries the token) is pasted back here. The redirect URI is the
    // same loopback address registered for web dev; nothing needs to be
    // listening on it, the browser just shows it in the address bar.
    const url = buildAuthUrl(provider, {
      clientId: AUTH_CONFIG[provider].clientId, redirectUri: 'http://127.0.0.1:5173/', state,
    });
    Object.assign(ctx.state, { authDesktop: provider, authUrl: url, authError: '' });
    ctx.showAuth({ create: true });
    try {
      const { openUrl } = await import('@tauri-apps/plugin-opener');
      await openUrl(url);
    } catch { /* the sign-in link is on screen to copy by hand */ }
  };
  ctx.finishOAuthPaste = (text) => {
    const callback = parseAuthCallback(String(text ?? '').trim());
    if (!callback.accessToken && !callback.error) {
      ctx.showAuth({ create: true, error: 'That does not look like the sign-in link. Copy the whole address from your browser after signing in.' });
      return;
    }
    finishOAuth(callback);
  };
  async function finishOAuth({ accessToken, state, error }) {
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    let pending = null;
    try { pending = JSON.parse(sessionStorage.getItem('loptune.oauth') ?? 'null'); } catch { /* treated as a mismatch */ }
    sessionStorage.removeItem('loptune.oauth');
    if (error) return ctx.showAuth({ error: `Sign-in was not completed (${error}).` });
    if (!pending || pending.state !== state) return ctx.showAuth({ error: 'That sign-in link was not started here. Please try again.' });
    try {
      const profile = await fetchProfile(pending.provider, accessToken);
      // The token has done its job; it is never stored.
      ctx.profiles.add({ ...profile, id: `${pending.provider}:${profile.id}` });
      ctx.enter();
      offerMusic();
      return undefined;
    } catch {
      return ctx.showAuth({ error: 'Signed in, but your profile did not load. Please try again.' });
    }
  }

  // ---------------- events ----------------
  const actions = createActions(ctx);
  const submits = createSubmits(ctx);
  const inputs = createInputs(ctx);

  root.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (el && !el.disabled) { actions[el.dataset.act](el, e); return; }
    if (e.target.closest('a[href^="#/"]')) {
      forwardMove = true;
      ctx.closeStage();
      // Opening something from the results is what makes a search worth keeping.
      if (ctx.route.name === 'search' && ctx.route.id && e.target.closest('#view')) ctx.recordSearch(ctx.route.id);
    }
    // On touch, tapping anywhere on a row plays it.
    const row = e.target.closest('.row');
    if (row && !e.target.closest('a, button') && window.matchMedia('(hover: none)').matches) actions['play-list'](row, e);
  });
  root.addEventListener('dblclick', (e) => {
    const row = e.target.closest('.row');
    if (row && !e.target.closest('a, button')) { actions['play-list'](row, e); window.getSelection()?.removeAllRanges(); }
  });
  root.addEventListener('contextmenu', (e) => {
    const el = e.target.closest('[data-list]');
    if (!el || e.target.closest('input')) return;
    e.preventDefault();
    actions['track-menu'](el, e, { x: e.clientX, y: e.clientY });
  });
  root.addEventListener('submit', (e) => { e.preventDefault(); submits[e.target.dataset.submit]?.(e.target); });
  root.addEventListener('input', (e) => inputs[e.target.dataset.input]?.(e.target));
  root.addEventListener('change', (e) => inputs[e.target.dataset.change]?.(e.target));
  // Cover hosts answer "too many requests" when a full page of artwork
  // loads at once, so try again a little later. Until then, and if it never
  // loads, the icon behind the picture shows.
  const COVER_RETRIES = [1500, 5000, 12000];
  root.addEventListener('error', (e) => {
    const img = e.target;
    if (img.tagName !== 'IMG') return;
    const tries = Number(img.dataset.tries ?? 0);
    img.hidden = true;
    if (tries >= COVER_RETRIES.length) { img.remove(); return; }
    img.dataset.tries = tries + 1;
    setTimeout(() => {
      if (!img.isConnected) return;
      img.loading = 'eager'; // a hidden lazy image would never start
      img.src = img.src;
    }, COVER_RETRIES[tries] + Math.random() * 1500);
  }, true);
  root.addEventListener('load', (e) => { if (e.target.tagName === 'IMG') e.target.hidden = false; }, true);

  // Wave seek bar: pointer and keyboard.
  const waveSeconds = (el, x) => {
    const box = el.getBoundingClientRect();
    return Math.min(1, Math.max(0, (x - box.left) / box.width)) * player.duration();
  };
  root.addEventListener('pointerdown', (e) => {
    const el = e.target.closest('[data-wave]');
    if (!el || !queue.current || e.button !== 0) return;
    el.setPointerCapture(e.pointerId);
    dragging = waveSeconds(el, e.clientX);
    paintTime();
    const move = (ev) => { dragging = waveSeconds(el, ev.clientX); paintTime(); };
    const end = (ev) => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', end);
      el.removeEventListener('pointercancel', end);
      const to = dragging;
      dragging = null;
      if (ev.type === 'pointerup') player.seek(to);
      paintTime();
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  });

  // Drag to reorder the queue, or a playlist in its own order.
  let dragFrom = null;
  let dragKind = '.q-row';
  root.addEventListener('dragstart', (e) => {
    const row = e.target.closest?.('.q-row, .row[data-movable]');
    if (!row) return;
    dragKind = row.matches('.q-row') ? '.q-row' : '.row[data-movable]';
    dragFrom = Number(row.dataset.pos ?? row.dataset.index);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', '');
    row.classList.add('dragged');
  });
  root.addEventListener('dragover', (e) => {
    const row = e.target.closest?.(dragKind);
    if (dragFrom === null || !row) return;
    e.preventDefault();
    $$('.over', root).forEach((r) => r !== row && r.classList.remove('over'));
    row.classList.add('over');
  });
  root.addEventListener('drop', (e) => {
    const row = e.target.closest?.(dragKind);
    if (dragFrom === null || !row) return;
    e.preventDefault();
    const from = dragFrom;
    dragFrom = null;
    if (dragKind === '.q-row') { queue.move(from, Number(row.dataset.pos)); ctx.queueChanged(); keepPlace(); } else if (ctx.store.moveInPlaylist(ctx.state.table.meta.playlistId, from, Number(row.dataset.index))) ctx.libraryChanged();
  });
  root.addEventListener('dragend', () => { dragFrom = null; $$('.dragged, .over', root).forEach((r) => r.classList.remove('dragged', 'over')); });

  // Keep the list in SHORTCUTS (views/settings.js) in step with this.
  const SHIFT_KEYS = {
    ArrowRight: () => player.seek(player.position() + 10),
    ArrowLeft: () => player.seek(player.position() - 10),
    ArrowUp: () => player.setVolume(ctx.store.volume + 0.05),
    ArrowDown: () => player.setVolume(ctx.store.volume - 0.05),
  };
  const press = (act, value) => () => actions[act]({ dataset: { value } });
  const KEYS = {
    n: () => queue.current && player.next(),
    p: () => queue.current && player.prev(),
    m: press('mute'), s: press('shuffle'), r: press('repeat'),
    q: press('panel', 'queue'), y: press('panel', 'lyrics'), t: press('toggle-theme'),
    l: () => $('.player [data-like]', root)?.click(),
    f: () => ($('#stage', root).open && !ctx.state.karaoke ? ctx.closeStage() : ctx.openStage()),
    k: () => ($('#stage', root).open && ctx.state.karaoke ? ctx.closeStage() : ctx.openStage({ karaoke: true })),
    '/': () => { ctx.closeStage(); $('#search', root).focus(); $('#search', root).select(); },
    '?': () => ctx.go('#/settings/shortcuts'),
  };
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || $('dialog.dialog')) return;
    if (!signedIn()) {
      // T still switches Black/White on the login page.
      if (e.key.toLowerCase() === 't' && !e.target.matches?.('input, textarea, select, [contenteditable]')) {
        e.preventDefault();
        actions['toggle-theme']();
      }
      return;
    }
    const wave = e.target.closest?.('[data-wave]');
    if (wave && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
      e.preventDefault();
      player.seek(player.position() + (e.key === 'ArrowRight' ? 5 : -5));
      return;
    }
    if (e.target.matches?.('input, textarea, select, [contenteditable]')) {
      if (e.key === 'Enter' && e.target.id === 'search') ctx.recordSearch(e.target.value);
      return;
    }
    if (e.key === ' ') {
      if (e.target.closest?.('button, a')) return; // the focused control handles it
      e.preventDefault();
      actions.toggle();
      return;
    }
    const run = e.shiftKey && SHIFT_KEYS[e.key] ? SHIFT_KEYS[e.key] : KEYS[e.key.toLowerCase()];
    if (run) { e.preventDefault(); run(); }
  });

  // ---------------- start ----------------
  startBunny({ root, isPlaying: () => player.isPlaying(), motionOk: ctx.motionOk });
  const callback = parseAuthCallback(window.location.hash.startsWith('#/') ? '' : window.location.hash);
  if (callback.accessToken || callback.error) finishOAuth(callback);
  else if (ctx.profiles.active) ctx.enter();
  else ctx.showAuth();
}
