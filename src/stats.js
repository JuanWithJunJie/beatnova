// "Your sound": what the listening log says about a stretch of time.
// Pure; works on the events of src/events.js and never leaves the device.

const DAY = 86400000;
const dayOf = (at) => { const d = new Date(at); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };

export function soundOf(events, { now = Date.now(), days = 30 } = {}) {
  const since = days ? now - days * DAY : 0;
  const heard = (events ?? []).filter((e) => e.track && e.at >= since && ['play_completed', 'skip'].includes(e.type) && e.listenedMs > 0);
  const tally = (key, make) => {
    const map = new Map();
    for (const e of heard) { const k = key(e); if (!k) continue; const x = map.get(k) ?? { ...make(e), ms: 0, plays: 0 }; x.ms += e.listenedMs; if (e.type === 'play_completed') x.plays += 1; map.set(k, x); }
    return [...map.values()].sort((a, b) => b.ms - a.ms);
  };
  const hours = Array(24).fill(0);
  for (const e of heard) hours[new Date(e.at).getHours()] += e.listenedMs;
  const played = new Set((events ?? []).filter((e) => e.type === 'play_started' || e.type === 'play_completed').map((e) => dayOf(e.at)));
  let streak = 0;
  let day = dayOf(now);
  if (!played.has(day)) day = dayOf(day - DAY / 2); // today is not over yet
  while (played.has(day)) { streak += 1; day = dayOf(day - DAY / 2); }
  const perDay = new Map();
  for (const e of heard) perDay.set(dayOf(e.at), (perDay.get(dayOf(e.at)) ?? 0) + e.listenedMs);
  const best = [...perDay].sort((a, b) => b[1] - a[1])[0];
  return {
    ms: heard.reduce((n, e) => n + e.listenedMs, 0),
    finished: heard.filter((e) => e.type === 'play_completed').length,
    songs: tally((e) => e.track.id, (e) => ({ track: e.track })),
    artists: tally((e) => e.track.artist, (e) => ({ name: e.track.artist, id: e.track.artistId ?? null, artwork: e.track.artwork ?? null })),
    hours, streak, bestDay: best ? { at: best[0], ms: best[1] } : null,
    peakHour: heard.length ? hours.indexOf(Math.max(...hours)) : null,
  };
}
