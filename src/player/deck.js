// Two audio elements that act as one. Songs from hosts that allow it (CORS)
// play through the "open" element, which can be processed: that is how the
// vocals are lowered. Everything else plays through the plain one, because
// once an element is processed, a host that does not allow it goes silent.

const FORWARD = ['volume', 'muted', 'currentTime', 'src', 'playbackRate', 'defaultPlaybackRate', 'preload'];
const READ = ['paused', 'ended', 'duration', 'error', 'readyState'];

export function createDeck(make = () => new Audio(), AudioContextImpl = globalThis.AudioContext) {
  const plain = make();
  const open = make();
  open.crossOrigin = 'anonymous';
  let on = plain;
  let ready = 0;
  let graph = null;
  let lowered = false;

  const deck = {
    addEventListener(type, fn) { for (const el of [plain, open]) el.addEventListener(type, (e) => { if (el === on) fn(e); }); },
    getAttribute: (name) => on.getAttribute(name),
    removeAttribute: (name) => on.removeAttribute(name),
    load: () => on.load(),
    play: () => { graph?.context.resume?.(); return on.play(); },
    pause: () => on.pause(),
    /** Run once the song that is loading can be moved, unless another one replaces it. */
    whenReady(fn) {
      const mine = ++ready; const el = on;
      el.addEventListener('loadedmetadata', () => { if (mine === ready && el === on) fn(); }, { once: true });
    },
    /** Pick the element for the next song. */
    use(processable) {
      const next = processable ? open : plain;
      if (next === on) return;
      const old = on;
      on = next; // first, so the old one's last events are ignored
      for (const key of ['volume', 'muted']) next[key] = old[key];
      old.pause();
      old.removeAttribute('src');
      old.load();
    },
    get canLowerVocals() { return on === open && Boolean(AudioContextImpl); },
    get vocalsLowered() { return lowered; },
    lowerVocals(value) {
      lowered = Boolean(value);
      if (lowered && !graph && AudioContextImpl) graph = buildGraph(new AudioContextImpl(), open);
      graph?.set(lowered);
      return lowered;
    },
  };
  for (const key of FORWARD) Object.defineProperty(deck, key, { get: () => on[key], set: (v) => { on[key] = v; } });
  for (const key of READ) Object.defineProperty(deck, key, { get: () => on[key] });
  return deck;
}

// Lead vocals usually sit in the middle of a stereo mix. Left minus right
// removes the middle; the bass sits there too, so it is added back.
function buildGraph(context, element) {
  const source = context.createMediaElementSource(element);
  const gain = (value) => { const g = context.createGain(); g.gain.value = value; return g; };
  const dry = gain(1); const wet = gain(0);
  const split = context.createChannelSplitter(2); const merge = context.createChannelMerger(2);
  const minus = gain(-1); const side = gain(0.9); const bass = context.createBiquadFilter(); const bassLevel = gain(0.8);
  bass.type = 'lowpass'; bass.frequency.value = 140;
  source.connect(dry).connect(context.destination);
  source.connect(split);
  split.connect(side, 0); split.connect(minus, 1); minus.connect(side);
  source.connect(bass).connect(bassLevel);
  for (const node of [side, bassLevel]) { node.connect(merge, 0, 0); node.connect(merge, 0, 1); }
  merge.connect(wet).connect(context.destination);
  context.resume?.();
  return {
    context,
    set(value) {
      const t = context.currentTime;
      dry.gain.setTargetAtTime(value ? 0 : 1, t, 0.05);
      wet.gain.setTargetAtTime(value ? 1 : 0, t, 0.05);
    },
  };
}
