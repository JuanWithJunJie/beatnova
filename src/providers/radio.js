// Live radio through Radio Browser, a free community directory of stations.
// Stations are tracks with live: true, so liking, playlists and the queue
// all work with them.

const HOSTS = ['https://de1.api.radio-browser.info', 'https://de2.api.radio-browser.info', 'https://fi1.api.radio-browser.info'];
export const RADIO_STYLES = Object.freeze([
  ['lofi', 'Lofi'], ['jazz', 'Jazz'], ['chillout', 'Chill'], ['classical', 'Classical'], ['pop', 'Pop'], ['rap', 'Rap'], ['rock', 'Rock'], ['electronic', 'Electronic'],
  ['house', 'House'], ['ambient', 'Ambient'], ['soul', 'Soul'], ['reggae', 'Reggae'], ['latin', 'Latin'], ['arabic', 'Arabic'], ['rai', 'Raï'], ['amazigh', 'Amazigh'], ['chaabi', 'Chaabi'], ['quran', 'Quran'], ['news', 'News'],
]);
export const isRadio = (id) => String(id ?? '').startsWith('radio:');

/** A directory entry as a track, or null when the app cannot play it. Pure. */
export function parseStation(s) {
  if (!s?.stationuuid || s.hls || !/^https:\/\//.test(s.url_resolved ?? '')) return null;
  const title = String(s.name ?? '').trim().split(/\s*\|\|?\s*/)[0].slice(0, 80);
  if (!title) return null;
  return {
    id: `radio:${s.stationuuid}`, provider: 'radio', live: true, title, artist: (s.country || 'Live radio').replace(/^The /, ''), artistId: null,
    album: '', albumId: null, artwork: /^https:\/\//.test(s.favicon ?? '') ? s.favicon : null, durationMs: null, streamUrl: s.url_resolved, isPreview: false,
    note: [s.codec, s.bitrate ? `${s.bitrate} kbps` : ''].filter(Boolean).join(' '), clicks: s.clickcount ?? 0,
  };
}

export function createRadio({ fetchImpl = (...a) => globalThis.fetch(...a) } = {}) {
  const get = async (params) => {
    let last;
    for (const host of HOSTS) {
      try {
        const res = await fetchImpl(`${host}/json/stations/search?${new URLSearchParams({ hidebroken: 'true', is_https: 'true', order: 'clickcount', reverse: 'true', limit: '60', ...params })}`, { signal: AbortSignal.timeout(9000) });
        if (res.ok) return await res.json();
        last = new Error(String(res.status));
      } catch (err) { last = err; }
    }
    throw Object.assign(new Error('The radio directory is not answering. Try again.'), { cause: last });
  };
  const clean = (lists, limit) => {
    const seen = new Set();
    return lists.flat().map(parseStation).filter((t) => t && !seen.has(t.title.toLowerCase()) && seen.add(t.title.toLowerCase())).sort((a, b) => b.clicks - a.clicks).slice(0, limit);
  };
  return {
    id: 'radio', name: 'Live radio',
    async style(tag, limit = 40) { return clean([await get({ tag })], limit); },
    async country(code, limit = 40) { return clean([await get({ countrycode: code.toUpperCase() })], limit); },
    async find(query, limit = 40) { return clean(await Promise.all([get({ name: query }), get({ tag: query })]), limit); },
  };
}
export const radioProvider = createRadio();
