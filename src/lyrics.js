// Lyrics: LRC parsing and LRCLIB lookup (https://lrclib.net, free,
// no API key). Pure/testable; fetch is injected.
//
// Synced lines are { timeMs, text } sorted by timeMs. Plain lyrics are
// an array of non-empty trimmed line strings.

const LRCLIB_BASE = 'https://lrclib.net/api';

// [mm:ss], [mm:ss.xx], [mm:ss.xxx] — also tolerates [mm:ss:xx].
const TIMESTAMP_RE = /\[(\d+):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
// Enhanced-LRC inline word timings like <00:12.34> are stripped.
const INLINE_TAG_RE = /<\d+:\d{1,2}(?:[.:]\d{1,3})?>/g;

function timestampToMs(minutes, seconds, fraction) {
  let ms = (Number(minutes) * 60 + Number(seconds)) * 1000;
  if (fraction) {
    // 1 digit = tenths, 2 = centiseconds, 3 = milliseconds.
    ms += Number(fraction) * 10 ** (3 - fraction.length);
  }
  return Math.round(ms);
}

// Parses LRC text into sorted [{ timeMs, text }]. A line with several
// timestamps yields one entry per timestamp (repeated chorus lines).
// [offset:+250] shifts everything, as players have done since the 90s:
// positive means earlier. Lines with a timestamp but no text are kept as
// empty-text entries so the UI can clear the line in instrumental gaps.
// Enhanced LRC (<mm:ss.xx> before each word) also yields `words`.
export function parseLrc(text) {
  if (typeof text !== 'string' || !text) return [];
  const offset = Number(/\[offset:\s*([+-]?\d+)\s*\]/i.exec(text)?.[1] ?? 0);
  const lines = [];
  for (const rawLine of text.split(/\r\n|\r|\n/)) {
    const stamps = [...rawLine.matchAll(TIMESTAMP_RE)];
    if (stamps.length === 0) continue;
    const body = rawLine.replace(TIMESTAMP_RE, '');
    const lineText = body.replace(INLINE_TAG_RE, '').replace(/\s+/g, ' ').trim();
    const words = stamps.length === 1 ? inlineWords(body, offset) : [];
    for (const [, minutes, seconds, fraction] of stamps) {
      const line = { timeMs: Math.max(0, timestampToMs(minutes, seconds, fraction) - offset), text: lineText };
      if (words.length) line.words = words;
      lines.push(line);
    }
  }
  lines.sort((a, b) => a.timeMs - b.timeMs);
  return lines;
}

function inlineWords(body, offset) {
  const words = [];
  const tags = [...body.matchAll(/<(\d+):(\d{1,2})(?:[.:](\d{1,3}))?>([^<]*)/g)];
  tags.forEach(([, m, s, f, text]) => {
    const timeMs = Math.max(0, timestampToMs(m, s, f) - offset);
    if (words.length) words.at(-1).endMs ??= timeMs;
    if (text.trim()) words.push({ text: text.trim(), timeMs });
  });
  return words;
}

// LRCLIB's word-timed format: a small, fixed subset of YAML.
//   lines:
//   - text: The line
//     start_ms: 1330
//     end_ms: 7270
//     words:
//     - text: The
//       start_ms: 1330
export function parseLyricsFile(text) {
  if (typeof text !== 'string' || !/^lines:/m.test(text)) return [];
  const value = (raw) => {
    const v = raw.trim();
    if (v.startsWith("'") && v.endsWith("'") && v.length > 1) return v.slice(1, -1).replaceAll("''", "'");
    if (v.startsWith('"')) { try { return JSON.parse(v); } catch { return v.slice(1, -1); } }
    return v;
  };
  const lines = [];
  let line = null;
  let item = null; // the line or word the next keys belong to
  let base = null; // indent of a line entry
  for (const raw of text.slice(text.search(/^lines:/m)).split(/\r?\n/).slice(1)) {
    const m = /^(\s*)(- )?(\w+):(.*)$/.exec(raw);
    if (!m) { if (raw.trim()) break; continue; }
    const [, indent, dash, key, rest] = m;
    if (!dash && indent.length === 0) break; // the next section
    if (dash) {
      base ??= indent.length;
      if (indent.length === base) { line = { text: '', timeMs: NaN, words: [] }; item = line; lines.push(line); } else if (line) { item = { text: '', timeMs: NaN }; line.words.push(item); }
    }
    if (!item) continue;
    if (key === 'text') item.text = value(rest);
    else if (key === 'start_ms') item.timeMs = Number(rest);
    else if (key === 'end_ms') item.endMs = Number(rest);
  }
  return lines.filter((l) => Number.isFinite(l.timeMs)).map(({ words, ...l }) => {
    const good = words.filter((w) => Number.isFinite(w.timeMs) && w.text.trim()).map((w) => ({ ...w, text: w.text.trim() }));
    return good.length ? { ...l, words: good } : l;
  }).sort((x, y) => x.timeMs - y.timeMs);
}

// Plain lyrics -> array of non-empty trimmed lines.
export function parsePlainLyrics(text) {
  if (typeof text !== 'string' || !text) return [];
  return text
    .split(/\r\n|\r|\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function recordToResult(record) {
  if (!record || typeof record !== 'object') return null;
  let synced = record.hasWordSync || /^\s+words:/m.test(record.lyricsfile ?? '') ? parseLyricsFile(record.lyricsfile) : [];
  if (!synced.some((l) => l.words)) {
    synced = typeof record.syncedLyrics === 'string' && record.syncedLyrics.trim() ? parseLrc(record.syncedLyrics) : [];
  }
  let plain =
    typeof record.plainLyrics === 'string' && record.plainLyrics.trim()
      ? record.plainLyrics.trim()
      : null;
  if (!plain && synced.length) {
    plain = synced.map((line) => line.text).filter(Boolean).join('\n') || null;
  }
  if (!synced.length && !plain) {
    return record.instrumental
      ? { source: 'lrclib', synced: null, plain: null, instrumental: true }
      : null;
  }
  return { source: 'lrclib', synced: synced.length ? synced : null, plain, ...(synced.some((l) => l.words) ? { wordTimed: true } : {}) };
}

const norm = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[’'`]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Titles from video sites carry extras that no lyrics database has. Pure. */
export function cleanTitle(title, artist = '') {
  let t = String(title ?? '').trim();
  const extra = 'official|officiel|video|clip|audio|lyrics?|paroles|visuali[sz]er|remaster(?:ed)?|hd|hq|4k|mv|m/v|explicit|clean|prod|feat\\.?|ft\\.?|with|full song|music video|from';
  t = t.replace(new RegExp(`\\s*[([](?=[^)\\]]*\\b(?:${extra})\\b)[^)\\]]*[)\\]]`, 'gi'), '');
  t = t.replace(/\s+-\s+(?:(?:\d{4}\s+)?remaster(?:ed)?(?:\s+\d{4})?|radio edit|single version|official.*)$/i, '').replace(/\s(?:feat|ft)\.?\s.*$/i, '').replace(/\s*\|.*$/, '');
  const dash = /^(.{2,60}?)\s+[-–—]\s+(.+)$/.exec(t);
  if (dash && artist && (norm(dash[1]).includes(norm(artist)) || norm(artist).includes(norm(dash[1])))) t = dash[2];
  return t.trim() || String(title ?? '').trim();
}
/** "A, B & C", "A x B", "A - Topic" -> "A". Pure. */
export const firstArtist = (artist) => String(artist ?? '').replace(/\s+-\s+topic$/i, '').split(/\s*(?:,|&|;|\bfeat\b\.?|\bft\b\.?|\s[xX×]\s)\s*/)[0].trim() || String(artist ?? '').trim();

// Lyrics timed for another cut of the song drift. A few seconds is a
// different fade-out; more than this is a different version.
const SAME_CUT = 4;

function pickBestSearchResult(results, { title, artist, durationSec }) {
  const candidates = (Array.isArray(results) ? results : [])
    .map((record) => ({ record, result: recordToResult(record) }))
    .filter(({ result }) => result && (result.synced || result.plain));
  const wanted = [norm(title), norm(cleanTitle(title, artist))];
  const by = norm(firstArtist(artist));
  const offBy = (record) => (durationSec && typeof record.duration === 'number' ? Math.abs(record.duration - durationSec) : 0);
  const score = ({ record, result }) => {
    let value = 0;
    if (result.synced) value += 4;
    if (result.wordTimed) value += 1.5;
    const name = norm(record.trackName);
    if (wanted.includes(name) || wanted.includes(norm(cleanTitle(record.trackName)))) value += 3;
    const who = norm(record.artistName);
    if (who && by && (who.includes(by) || by.includes(who))) value += 3; else if (by) value -= 4;
    const off = offBy(record);
    return value - (off <= 2 ? 0 : Math.min(6, off / 2));
  };
  const best = candidates.map((c) => ({ ...c, points: score(c) })).filter((c) => c.points > 0).sort((a, b) => b.points - a.points)[0];
  if (!best) return null;
  const off = offBy(best.record);
  return off > SAME_CUT ? { ...best.result, loose: true } : best.result;
}

// Looks up lyrics on LRCLIB: the exact match first (title + artist +
// duration), then a search with cleaned names, preferring the same cut of
// the song and word-by-word timing. Returns { source, synced|null,
// plain|null } plus wordTimed, loose (timed for another cut) or
// instrumental when they apply, or null when there is nothing.
export async function fetchLrclibLyrics(
  { title, artist, durationMs, durationSec } = {},
  fetchImpl = globalThis.fetch,
) {
  const trackName = typeof title === 'string' ? title.trim() : '';
  const artistName = typeof artist === 'string' ? artist.trim() : '';
  if (!trackName || !artistName) return null;
  if (typeof fetchImpl !== 'function') throw new TypeError('fetchLrclibLyrics: no fetch implementation available');

  const seconds =
    typeof durationSec === 'number' && Number.isFinite(durationSec) && durationSec > 0
      ? Math.round(durationSec)
      : typeof durationMs === 'number' && Number.isFinite(durationMs) && durationMs > 0
        ? Math.round(durationMs / 1000)
        : null;
  const ask = async (path, params, what) => {
    const res = await fetchImpl(`${LRCLIB_BASE}/${path}?${new URLSearchParams(params)}`, { headers: { Accept: 'application/json' } });
    if (res.status === 404) return null;
    if (!res.ok) throw Object.assign(new Error(`LRCLIB ${what} failed (${res.status})`), { status: res.status });
    return res.json();
  };

  const exact = recordToResult(await ask('get', { track_name: trackName, artist_name: artistName, ...(seconds ? { duration: String(seconds) } : {}) }, 'request'));
  if (exact?.wordTimed) return exact;
  const name = cleanTitle(trackName, artistName);
  const by = firstArtist(artistName);
  const target = { title: trackName, artist: artistName, durationSec: seconds };
  // The exact record may lack word timing that another record of the same
  // cut has, so search even when it was found. A failed search then costs nothing.
  let found = null;
  try {
    found = pickBestSearchResult(await ask('search', { track_name: name, artist_name: by }, 'search'), target);
    if (!found && !exact) found = pickBestSearchResult(await ask('search', { q: `${name} ${by}` }, 'search'), target);
  } catch (err) { if (!exact) throw err; }
  if (exact?.synced || (exact && !found?.synced)) return found?.wordTimed && !found.loose ? found : exact;
  return found ?? exact;
}

// Index of the line active at timeMs (last line with timeMs <= the
// given time), or -1 before the first line / for empty input.
// `lines` must be sorted by timeMs, as parseLrc returns.
export function activeLineIndex(lines, timeMs) {
  if (!Array.isArray(lines) || lines.length === 0) return -1;
  if (typeof timeMs !== 'number' || !Number.isFinite(timeMs)) return -1;
  let lo = 0;
  let hi = lines.length - 1;
  let answer = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].timeMs <= timeMs) {
      answer = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return answer;
}

// ---- karaoke ----

const syllables = (word) => Math.max(1, (word.toLowerCase().normalize('NFD').match(/[aeiouyàâéèêëîïôöûüœæ]+|[\u0600-\u06ff]{1,2}|[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af]/g) ?? []).length);

/**
 * Every line with words and an end, ready to light up. Real word times are
 * used when the source has them; otherwise a line's time is shared out by
 * syllables, and capped so a line before a long break is not sung in slow
 * motion. `real` says which it is. Pure.
 */
export function karaokeLines(lines) {
  return (lines ?? []).map((line, i) => {
    const next = lines[i + 1]?.timeMs ?? line.timeMs + 8000;
    if (!line.text) return { ...line, endMs: next, words: [], real: true };
    if (line.words) {
      const joined = joins(line);
      const words = line.words.map((w, k) => ({ ...w, ...(joined[k] ? { joined: true } : {}), endMs: Math.max(w.timeMs + 60, w.endMs ?? line.words[k + 1]?.timeMs ?? line.endMs ?? Math.min(next, w.timeMs + 900)) }));
      return { ...line, words, endMs: Math.max(line.endMs ?? 0, words.at(-1).endMs), real: true };
    }
    const parts = line.text.split(/\s+/).filter(Boolean);
    const weights = parts.map(syllables);
    const total = weights.reduce((a, b) => a + b, 0);
    const span = Math.max(300, Math.min((next - line.timeMs) * 0.94, total * 420 + 500));
    let at = line.timeMs;
    const words = parts.map((text, k) => { const w = { text, timeMs: Math.round(at) }; at += span * weights[k] / total; return { ...w, endMs: Math.round(at) }; });
    return { ...line, words, endMs: Math.round(at), real: false };
  });
}

/** How much of a word is sung at timeMs, from 0 to 1. */
/** Which timed pieces run straight into the next one: "e" + "nough". The line itself knows. */
function joins({ text, words }) {
  let at = 0;
  return words.map((w, i) => {
    const from = text.indexOf(w.text, at);
    if (from < 0) return false;
    at = from + w.text.length;
    return i < words.length - 1 && text.startsWith(words[i + 1].text, at);
  });
}

export const wordFill = (word, timeMs) => Math.min(1, Math.max(0, (timeMs - word.timeMs) / Math.max(1, word.endMs - word.timeMs)));

/** Milliseconds until the next sung line when there is a break of 3 s or more, else null. Pure. */
export function breakLeft(lines, timeMs) {
  const i = activeLineIndex(lines, timeMs);
  const now = lines[i];
  if (now?.text && timeMs < now.endMs) return null;
  const next = lines.slice(i + 1).find((l) => l.text);
  if (!next) return null;
  const from = now ? (now.text ? now.endMs : now.timeMs) : 0;
  return next.timeMs - from >= 3000 ? next.timeMs - timeMs : null;
}

// ---- kept on this device, so a song's words are instant next time ----

const SHELF_KEY = 'beatnova.lyrics.v1';
export class LyricsShelf {
  constructor(storage, { max = 60 } = {}) {
    this.storage = storage;
    this.max = max;
    try { this.data = JSON.parse(storage.getItem(SHELF_KEY) ?? 'null'); } catch { this.data = null; }
    if (!this.data?.songs || !this.data.shift) this.data = { songs: {}, shift: {} };
  }

  #save() {
    try { this.storage.setItem(SHELF_KEY, JSON.stringify(this.data)); } catch {
      // Lyrics can be fetched again; the library needs the room more.
      this.data.songs = {};
      try { this.storage.setItem(SHELF_KEY, JSON.stringify(this.data)); } catch { /* keep them for this run */ }
    }
  }

  get(id) { return this.data.songs[id]?.found ?? null; }

  put(id, found) {
    this.data.songs[id] = { at: Date.now(), found };
    const ids = Object.keys(this.data.songs);
    if (ids.length > this.max) ids.sort((a, b) => this.data.songs[a].at - this.data.songs[b].at).slice(0, ids.length - this.max).forEach((k) => delete this.data.songs[k]);
    this.#save();
  }

  /** The listener's own timing fix for a song, in ms. Positive = words come later. */
  shift(id) { return this.data.shift[id] ?? 0; }

  setShift(id, ms) {
    const clean = Math.max(-10000, Math.min(10000, Math.round(ms / 50) * 50));
    if (clean) this.data.shift[id] = clean; else delete this.data.shift[id];
    this.#save();
    return clean;
  }
}
