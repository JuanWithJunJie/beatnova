import { esc } from '../ui/html.js';
import { icon } from '../ui/icons.js';
import { RADIO_STYLES } from '../providers/radio.js';
import { COUNTRIES } from '../catalog.js';
import { header, trackList, skeleton, empty } from '../ui/components.js';

/** #/radio, #/radio/jazz, #/radio/in:ma, #/radio/find:words */
export function radio(ctx, { id }) {
  const wanted = id || 'lofi';
  const country = /^in:([a-z]{2})$/.exec(wanted)?.[1] ?? null;
  const words = /^find:(.+)$/.exec(wanted)?.[1] ?? null;
  const style = RADIO_STYLES.find(([tag]) => tag === wanted);
  const label = words ? `“${words}”` : country ? COUNTRIES[country] ?? country.toUpperCase() : style?.[1] ?? wanted;
  const load = () => (words ? ctx.radio.find(words) : country ? ctx.radio.country(country) : ctx.radio.style(wanted));
  const meta = { key: `radio:${wanted}`, label: `Radio: ${label}` };
  return `
    <div class="page">
      ${header({ cover: `<span class="art swatch big">${icon('radio', 64)}</span>`, type: 'Live now', title: 'Radio', sub: 'Thousands of stations from around the world, most listened to first' })}
      <div class="actions">
        <form class="find" data-submit="radio-find">${icon('search', 16)}<input name="q" type="search" placeholder="Find a station" value="${esc(words ?? '')}" aria-label="Find a station" /></form>
        <label class="select"><span>Country</span><select data-change="radio-country"><option value="">Anywhere</option>${Object.entries(COUNTRIES).map(([c, name]) =>
          `<option value="${c}" ${c === country ? 'selected' : ''}>${name}</option>`).join('')}</select></label></div>
      <div class="chips" role="group" aria-label="Styles">${RADIO_STYLES.map(([tag, name]) => `
        <a class="chip" href="#/radio/${tag}" ${tag === wanted ? 'aria-current="page"' : ''}>${name}</a>`).join('')}</div>
      <section class="section"><div class="section-head"><h2>${esc(label)}</h2></div>
        ${ctx.slot(meta.key, load, (stations) => (stations.length ? trackList(ctx, stations, meta, { album: false })
          : empty('radio', 'No stations here', 'Try another style, country or name.')), skeleton.rows)}</section>
    </div>`;
}
