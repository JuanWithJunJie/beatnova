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
// Metadata tags ([ti:...], [ar:...], [offset:...]) are ignored; lines
// with a timestamp but no text are kept as empty-text entries so the
// UI can clear the current line during instrumental gaps.
export function parseLrc(text) {
  if (typeof text !== 'string' || !text) return [];
  const lines = [];
  for (const rawLine of text.split(/\r\n|\r|\n/)) {
    const stamps = [...rawLine.matchAll(TIMESTAMP_RE)];
    if (stamps.length === 0) continue;
    const lineText = rawLine
      .replace(TIMESTAMP_RE, '')
      .replace(INLINE_TAG_RE, '')
      .trim();
    for (const [, minutes, seconds, fraction] of stamps) {
      lines.push({ timeMs: timestampToMs(minutes, seconds, fraction), text: lineText });
    }
  }
  lines.sort((a, b) => a.timeMs - b.timeMs);
  return lines;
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
  const synced =
    typeof record.syncedLyrics === 'string' && record.syncedLyrics.trim()
      ? parseLrc(record.syncedLyrics)
      : null;
  let plain =
    typeof record.plainLyrics === 'string' && record.plainLyrics.trim()
      ? record.plainLyrics.trim()
      : null;
  if (!plain && synced?.length) {
    plain = synced.map((line) => line.text).filter(Boolean).join('\n') || null;
  }
  if (!synced?.length && !plain) {
    return record.instrumental
      ? { source: 'lrclib', synced: null, plain: null, instrumental: true }
      : null;
  }
  return { source: 'lrclib', synced: synced?.length ? synced : null, plain };
}

function pickBestSearchResult(results, { title, artist, durationSec }) {
  const candidates = (Array.isArray(results) ? results : [])
    .map((record) => ({ record, result: recordToResult(record) }))
    .filter(({ result }) => result && (result.synced || result.plain));
  if (candidates.length === 0) return null;

  const norm = (s) => String(s ?? '').trim().toLowerCase();
  const score = ({ record, result }) => {
    let value = 0;
    if (result.synced) value += 4;
    if (norm(record.trackName) === norm(title)) value += 2;
    if (norm(record.artistName) === norm(artist)) value += 2;
    if (durationSec && typeof record.duration === 'number') {
      // Closer duration wins; cap the penalty so it cannot outweigh
      // having synced lyrics and matching names.
      value -= Math.min(3, Math.abs(record.duration - durationSec) / 10);
    }
    return value;
  };
  candidates.sort((a, b) => score(b) - score(a));
  return candidates[0].result;
}

// Looks up lyrics on LRCLIB. Tries the exact /api/get match first
// (title + artist + duration in seconds), falls back to /api/search
// on a 404 or a lyric-less record. Returns
// { source: 'lrclib', synced: [...]|null, plain: string|null }
// (plus instrumental: true for instrumental tracks), or null when
// LRCLIB has nothing for the track. Non-404 HTTP errors throw.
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

  const getParams = new URLSearchParams({ track_name: trackName, artist_name: artistName });
  if (seconds) getParams.set('duration', String(seconds));
  const getRes = await fetchImpl(`${LRCLIB_BASE}/get?${getParams.toString()}`, {
    headers: { Accept: 'application/json' },
  });
  if (getRes.ok) {
    const result = recordToResult(await getRes.json());
    if (result) return result;
    // Record exists but carries no lyrics: fall through to search.
  } else if (getRes.status !== 404) {
    const err = new Error(`LRCLIB request failed (${getRes.status})`);
    err.status = getRes.status;
    throw err;
  }

  const searchParams = new URLSearchParams({ track_name: trackName, artist_name: artistName });
  const searchRes = await fetchImpl(`${LRCLIB_BASE}/search?${searchParams.toString()}`, {
    headers: { Accept: 'application/json' },
  });
  if (searchRes.status === 404) return null;
  if (!searchRes.ok) {
    const err = new Error(`LRCLIB search failed (${searchRes.status})`);
    err.status = searchRes.status;
    throw err;
  }
  return pickBestSearchResult(await searchRes.json(), {
    title: trackName,
    artist: artistName,
    durationSec: seconds,
  });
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
