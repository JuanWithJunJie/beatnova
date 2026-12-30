// Ring-of-bars visualizer around the vinyl record + bass title stretch.
//
// Playback correctness beats visuals: routing an <audio> element
// through MediaElementSource silences cross-origin streams that lack
// CORS headers (googlevideo, iTunes previews). So the analyser is
// connected ONLY when the current source is same-origin or a blob:
// URL (local files). Everything else uses simulated motion derived
// from time — looks alive, can never break or mute playback.

export const BAR_COUNT = 96;

// True only when connecting an AnalyserNode cannot silence playback.
export function isAnalyserSafe(src, origin) {
  if (!src) return false;
  if (src.startsWith('blob:') || src.startsWith('data:')) return true;
  try {
    return new URL(src, origin).origin === origin;
  } catch {
    return false;
  }
}

// Simulated bar heights in [0.08, 1]: layered sines per bar so the ring
// ripples like a spectrum instead of pulsing uniformly. Pure + tested.
export function simulatedBars(count, timeMs, intensity = 1) {
  const t = timeMs / 1000;
  const bars = new Array(count);
  for (let i = 0; i < count; i += 1) {
    const phase = (i / count) * Math.PI * 2;
    const v =
      0.45 +
      0.28 * Math.sin(t * 2.1 + phase * 3) +
      0.18 * Math.sin(t * 3.7 + phase * 7 + 1.3) +
      0.12 * Math.sin(t * 6.3 + i * 1.7);
    bars[i] = Math.max(0.08, Math.min(1, v * intensity));
  }
  return bars;
}

// Bass level in [0, 1] from simulated time or an analyser byte array.
export function simulatedBass(timeMs) {
  const t = timeMs / 1000;
  return Math.max(0, Math.min(1, 0.5 + 0.5 * Math.sin(t * 4.2) * Math.sin(t * 1.3 + 0.6)));
}

export function analyserBass(bytes) {
  if (!bytes?.length) return 0;
  const bins = Math.max(1, Math.floor(bytes.length * 0.08));
  let sum = 0;
  for (let i = 0; i < bins; i += 1) sum += bytes[i];
  return Math.min(1, sum / bins / 255);
}

// Map analyser frequency bytes onto `count` bars (log-ish spread so
// bass does not hog the whole ring).
export function barsFromAnalyser(bytes, count = BAR_COUNT) {
  const bars = new Array(count).fill(0.08);
  if (!bytes?.length) return bars;
  for (let i = 0; i < count; i += 1) {
    const frac = i / count;
    const idx = Math.min(bytes.length - 1, Math.floor(Math.pow(frac, 1.6) * bytes.length));
    bars[i] = Math.max(0.08, Math.min(1, bytes[idx] / 255));
  }
  return bars;
}

// Drives bar elements + a --bass CSS var on the title element via rAF.
// Pauses when not playing, when the tab is hidden, or when elements
// leave the DOM (home re-render). Call refresh() after re-rendering
// the hero so it rebinds to the new nodes.
export function createVisualizer({ audio, getBars, getTitle, reducedMotion = false }) {
  let raf = null;
  let audioCtx = null;
  let analyser = null;
  let sourceNode = null;
  let smoothed = new Array(BAR_COUNT).fill(0.08);
  let bassSmooth = 0;

  function ensureAnalyser() {
    if (analyser || reducedMotion) return analyser;
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    if (!isAnalyserSafe(audio.currentSrc || audio.src, origin)) return null;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      audioCtx = audioCtx ?? new Ctx();
      if (!sourceNode) {
        sourceNode = audioCtx.createMediaElementSource(audio);
        analyser = audioCtx.createAnalyser();
        analyser.fftSize = 512;
        analyser.smoothingTimeConstant = 0.78;
        sourceNode.connect(analyser);
        analyser.connect(audioCtx.destination);
      }
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    } catch {
      analyser = null; // simulated fallback; playback untouched
    }
    return analyser;
  }

  function frame(now) {
    raf = null;
    if (audio.paused || document.hidden) return;
    const bars = getBars();
    if (!bars.length) return;
    let targets;
    let bass;
    const node = ensureAnalyser();
    if (node) {
      const bytes = new Uint8Array(node.frequencyBinCount);
      node.getByteFrequencyData(bytes);
      targets = barsFromAnalyser(bytes, bars.length);
      bass = analyserBass(bytes);
    } else {
      targets = simulatedBars(bars.length, now);
      bass = simulatedBass(now);
    }
    for (let i = 0; i < bars.length; i += 1) {
      smoothed[i] += (targets[i] - smoothed[i]) * 0.35;
      bars[i].style.transform = `scaleY(${smoothed[i].toFixed(3)})`;
    }
    bassSmooth += (bass - bassSmooth) * 0.3;
    const title = getTitle();
    if (title) title.style.setProperty('--bass', bassSmooth.toFixed(3));
    raf = requestAnimationFrame(frame);
  }

  function start() {
    if (reducedMotion || raf != null) return;
    raf = requestAnimationFrame(frame);
  }
  function stop() {
    if (raf != null) cancelAnimationFrame(raf);
    raf = null;
    const title = getTitle();
    if (title) title.style.setProperty('--bass', '0');
  }

  return { start, stop, refresh: () => { if (!audio.paused) start(); } };
}
