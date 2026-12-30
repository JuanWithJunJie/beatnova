// Playback controller: audio element + queue + everything around a song
// (full-version lookup, retries, fades, sleep timer, media keys).
// No DOM rendering here; the UI listens through `hooks`.

import { PlaybackGuard, isAutoplayBlock } from './playback-guard.js';

export function createPlayer({ audio, queue, catalog, getStore, getSettings, toast, hooks }) {
  const guard = new PlaybackGuard();
  let loadToken = 0;
  let loadedId = null; // track the audio element currently holds
  let loading = false;
  let retriedId = null;
  let previewToastId = null;
  let gain = 1;
  let sleep = null; // null | 'track' | { until }
  let source = null; // { key, label } of what started the queue
  let extending = false;

  const isPlaying = () => !audio.paused && !audio.ended;

  function applyVolume() {
    audio.volume = Math.min(1, Math.max(0, getStore().volume * gain));
  }

  function setLoading(value) {
    loading = value;
    hooks.state();
  }

  async function resolve(track, forceRefresh) {
    const full = await catalog.findFull(track).catch(() => null);
    const wanted = full ? { ...track, full } : track;
    try {
      const url = await catalog.streamUrl(wanted, { forceRefresh });
      if (url) return { url, full };
    } catch (err) {
      // The full version would not open: the preview is still playable.
      if (!full || !track.streamUrl) throw err;
    }
    if (full && track.streamUrl) return { url: track.streamUrl, full: null };
    throw new Error('Could not open that song.');
  }

  /** Load the current queue entry and play it. */
  async function load({ forceRefresh = false } = {}) {
    const track = queue.current;
    if (!track) return;
    const token = ++loadToken;
    audio.pause();
    loadedId = null;
    loading = true;
    hooks.track();
    let resolved;
    try {
      resolved = await resolve(track, forceRefresh);
    } catch (err) {
      if (token === loadToken) fail(err?.message);
      return;
    }
    if (token !== loadToken) return; // another song was picked meanwhile
    const previewOnly = Boolean(track.isPreview && !resolved.full);
    queue.patchCurrent({ full: resolved.full ?? undefined, previewOnly });
    // Never silently play a 30-second preview under a full-length
    // duration: say so once per track when the full version failed.
    if (previewOnly && previewToastId !== track.id) {
      previewToastId = track.id;
      toast('Full version unavailable right now — playing the 30-second preview.');
    }
    gain = getSettings().fade ? 0 : 1;
    applyVolume();
    audio.src = resolved.url;
    audio.defaultPlaybackRate = getSettings().speed;
    audio.playbackRate = getSettings().speed;
    loadedId = track.id;
    try {
      await audio.play();
      if (token !== loadToken) return;
      guard.reset();
      getStore().addRecent(track);
      hooks.event?.('play_started', track);
      updateMediaSession();
      hooks.recent();
    } catch (err) {
      if (token !== loadToken) return;
      // Stream errors arrive on the audio 'error' event, handled below.
      if (isAutoplayBlock(err)) toast('Your browser paused playback. Press play again.');
    }
    if (token === loadToken) { loading = false; hooks.track(); }
  }

  function fail(message) {
    loading = false;
    const maySkip = guard.recordFailure();
    if (maySkip && queue.index < queue.length - 1) {
      toast('Could not play that song. Skipping to the next one.');
      next({ auto: true });
      return;
    }
    audio.pause();
    toast(message || 'Playback keeps failing. Check your connection or pick another song.');
    hooks.state();
  }

  // A song left behind unfinished is a skip; how far in matters, so the
  // listening log gets the position it was left at.
  function noteSkip() {
    const track = queue.current;
    if (track && loadedId === track.id) {
      hooks.event?.('skip', track, { listenedMs: Math.round(audio.currentTime * 1000) });
    }
  }

  function play(tracks, startAt = 0, from = null) {
    if (!tracks?.length) return;
    if (queue.current && tracks[startAt]?.id !== queue.current.id) noteSkip();
    guard.reset();
    source = from;
    queue.set(tracks, startAt);
    hooks.queue();
    load();
  }

  function toggle() {
    if (!queue.current) return;
    if (isPlaying()) { audio.pause(); return; }
    if (loading) return;
    if (loadedId === queue.current.id && !audio.error) audio.play().catch(() => {});
    else { guard.reset(); load(); }
  }

  async function next({ auto = false } = {}) {
    if (auto && sleep === 'track') {
      setSleep(null);
      toast('Sleep timer finished. Good night.');
      hooks.state();
      return;
    }
    const last = queue.current;
    if (!auto) noteSkip();
    if (queue.next({ auto })) { hooks.queue(); load(); return; }
    if (getSettings().autoplay && last && !extending) {
      extending = true;
      const more = await catalog.similar(last, new Set(queue.items.map((t) => t.id))).catch(() => []);
      extending = false;
      if (queue.current !== last) return; // the listener chose something else
      if (more.length) {
        more.forEach((t) => queue.add(t));
        queue.next();
        hooks.queue();
        load();
        return;
      }
    }
    audio.pause();
    if (Number.isFinite(audio.duration)) audio.currentTime = 0;
    hooks.state();
  }

  function prev() {
    if (audio.currentTime > 3 || queue.index <= 0) { seek(0); return; }
    noteSkip();
    queue.prev();
    hooks.queue();
    load();
  }

  function jump(pos) {
    if (pos < 0 || pos >= queue.length) return;
    if (pos !== queue.index) noteSkip();
    guard.reset();
    queue.index = pos;
    hooks.queue();
    load();
  }

  function removeAt(pos) {
    const wasCurrent = pos === queue.index;
    queue.removeAt(pos);
    if (wasCurrent) {
      if (queue.current) load();
      else stop();
    }
    hooks.queue();
  }

  function stop() {
    loadToken += 1;
    loading = false;
    loadedId = null;
    source = null;
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    queue.clear();
    hooks.track();
    hooks.queue();
  }

  function duration() {
    if (loadedId && Number.isFinite(audio.duration) && audio.duration > 0) return audio.duration;
    const track = queue.current;
    if (!track) return 0;
    if (track.previewOnly) return track.previewSeconds ?? 30;
    return (track.full?.durationMs ?? track.durationMs ?? 0) / 1000;
  }

  function seek(seconds) {
    if (!loadedId || !Number.isFinite(audio.duration)) return;
    audio.currentTime = Math.min(audio.duration, Math.max(0, seconds));
    hooks.time();
  }

  function setVolume(value) {
    audio.muted = false;
    getStore().setVolume(value);
    applyVolume();
    hooks.volume();
  }

  function setSleep(value) {
    sleep = typeof value === 'number' ? { until: Date.now() + value * 60000 } : value;
    hooks.state();
  }

  // One slow tick covers fades and the sleep timer.
  setInterval(() => {
    if (sleep?.until && Date.now() >= sleep.until) {
      sleep = null;
      audio.pause();
      toast('Sleep timer finished. Good night.');
      hooks.state();
    }
    const fade = getSettings().fade;
    let wanted = 1;
    if (fade && isPlaying() && Number.isFinite(audio.duration)) {
      const span = Math.min(fade, audio.duration / 4);
      wanted = Math.min(1, audio.currentTime / span + 0.05, (audio.duration - audio.currentTime) / span);
    }
    if (Math.abs(wanted - gain) > 0.005) { gain = Math.max(0, wanted); applyVolume(); }
  }, 80);

  function updateMediaSession() {
    if (!('mediaSession' in navigator) || !queue.current) return;
    const track = queue.current;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title,
      artist: track.artist,
      album: track.album || 'Beatnova',
      artwork: track.artwork ? [{ src: track.artwork }] : [],
    });
  }
  if ('mediaSession' in navigator) {
    const on = (action, handler) => {
      try { navigator.mediaSession.setActionHandler(action, handler); } catch { /* not supported here */ }
    };
    on('play', toggle);
    on('pause', () => audio.pause());
    on('nexttrack', () => next());
    on('previoustrack', prev);
    on('seekto', (e) => seek(e.seekTime));
  }

  audio.addEventListener('play', hooks.state);
  audio.addEventListener('playing', () => { if (loading) setLoading(false); });
  audio.addEventListener('pause', hooks.state);
  audio.addEventListener('timeupdate', hooks.time);
  audio.addEventListener('durationchange', hooks.time);
  audio.addEventListener('ended', () => {
    if (queue.current) {
      hooks.event?.('play_completed', queue.current, {
        listenedMs: Math.round((Number.isFinite(audio.duration) ? audio.duration : audio.currentTime) * 1000),
      });
    }
    next({ auto: true });
  });
  audio.addEventListener('error', () => {
    const track = queue.current;
    if (!track || !audio.getAttribute('src')) return;
    const usesFull = track.provider === 'ytmusic' || track.full;
    // Stream URLs expire: refetch once before giving up on the song.
    if (usesFull && retriedId !== track.id) {
      retriedId = track.id;
      load({ forceRefresh: true });
      return;
    }
    fail();
  });

  return {
    audio, queue, play, toggle, next, prev, jump, removeAt, stop, seek, duration, setVolume, setSleep, applyVolume,
    isPlaying,
    get loading() { return loading; },
    get sleep() { return sleep; },
    get source() { return source; },
    position: () => (loadedId ? audio.currentTime : 0),
    /** Line up songs without starting, so Play resumes where you left off. */
    prime(tracks, from) {
      if (!tracks.length) return;
      queue.set(tracks, 0);
      source = from;
      hooks.track();
      hooks.queue();
    },
    toggleMute() { audio.muted = !audio.muted; hooks.volume(); },
    setSpeed(speed) { audio.defaultPlaybackRate = speed; audio.playbackRate = speed; },
  };
}
