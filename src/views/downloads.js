// Downloads: songs kept inside Loptune for offline listening.
// They live in the app's own storage on this device only — never in
// the device downloads folder or files, and there is no way to export
// or share the audio. Removing a download here frees its space.

import { esc, plural } from '../ui/html.js';
import { icon } from '../ui/icons.js';
import { art, header, trackList, empty, entityPlay, playlistArt, likedArt } from '../ui/components.js';
import { fmtBytes } from '../downloads.js';
import { NAME } from '../brand.js';

const GROUP_LABELS = { album: 'Albums', playlist: 'Playlists', liked: 'Liked songs' };

function jobRow(ctx, job) {
  const { track } = job;
  const percent = job.progress === null ? null : Math.floor(job.progress * 100);
  const state = job.state === 'downloading'
    ? `Downloading${percent === null ? '' : ` · <span data-dl-pct="${esc(track.id)}">${percent}%</span>`}${job.total ? ` of ${fmtBytes(job.total)}` : ''}`
    : job.state === 'queued' ? 'Waiting in the download queue'
      : esc(job.error ?? 'That download failed.');
  return `
    <div class="dl-job" data-track="${esc(track.id)}">
      ${art(track.artwork, { size: 96, cls: 'row-art', fallback: 'music' })}
      <div class="row-main"><div class="row-title">${esc(track.title)}</div>
        <div class="row-sub">${esc(track.artist)}</div>
        <div class="dl-state">${state}</div>
        ${job.state === 'downloading' ? `<div class="dl-bar" role="progressbar" aria-label="Downloading ${esc(track.title)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent ?? 0}"><i data-dl-bar="${esc(track.id)}" style="width:${percent ?? 0}%"></i></div>` : ''}
      </div>
      ${job.state === 'failed'
        ? `<button class="btn" data-act="download-retry" data-value="${esc(track.id)}">${icon('download', 18)}Try again</button>`
        : `<button class="btn" data-act="download-cancel" data-value="${esc(track.id)}">Cancel</button>`}
    </div>`;
}

function groupSection(ctx, kind, entries) {
  if (!entries.length) return '';
  return `<section class="section"><div class="section-head"><h2>${GROUP_LABELS[kind]}</h2></div>
    ${entries.map((group) => {
      const cover = kind === 'liked' ? likedArt()
        : kind === 'playlist'
          ? playlistArt({ tracks: group.tracks }, { size: 96 })
          : art(group.tracks[0]?.artwork, { size: 96, fallback: 'disc' });
      const busy = group.jobs.length
        ? ` · ${plural(group.jobs.length, 'song')} still downloading` : '';
      return `
      <div class="dl-group">
        <div class="dl-group-head">${cover}
          <div class="row-main"><div class="row-title">${esc(group.name || GROUP_LABELS[kind])}</div>
            <div class="row-sub">${plural(group.tracks.length, 'song')} · ${fmtBytes(group.bytes)}${busy}</div></div>
          ${group.tracks.length ? entityPlay('download-group', `${kind}:${group.id}`, group.name || GROUP_LABELS[kind], 'icon-btn', 20) : ''}
          <button class="icon-btn" data-act="download-group-remove" data-type="${kind}" data-id="${esc(group.id)}" data-name="${esc(group.name || GROUP_LABELS[kind])}" aria-label="Remove the ${esc(group.name || GROUP_LABELS[kind])} download" title="Remove this download">${icon('trash', 18)}</button>
        </div>
        ${group.tracks.length ? trackList(ctx, group.tracks, { key: `download-group:${kind}:${group.id}`, label: group.name || GROUP_LABELS[kind] }) : ''}
      </div>`;
    }).join('')}
  </section>`;
}

export function downloads(ctx) {
  const dl = ctx.downloads;
  const songs = dl?.tracks() ?? [];
  const jobs = dl?.jobs ?? [];
  const groups = dl?.groups() ?? [];
  const used = dl?.totalBytes() ?? 0;
  const estimate = ctx.state.storageEstimate;
  const room = estimate?.quota
    ? ` · ${fmtBytes(Math.max(0, estimate.quota - (estimate.usage ?? 0)))} still free for ${NAME} on this device`
    : '';
  const findMusic = '<a class="btn btn-primary" href="#/search">Find music</a>';
  return `
    <div class="page">
      ${header({
        cover: `<span class="art swatch big">${icon('download', 64)}</span>`,
        type: 'Your library', title: 'Downloads',
        sub: songs.length || jobs.length
          ? `${plural(songs.length, 'song')} · ${fmtBytes(used)} used${room}` : '',
      })}
      <p class="note dl-note">Downloads stay inside ${NAME} on this device, for offline listening in the app. They are not put in your device files or downloads folder, and they cannot be exported or shared. Removing a download here frees its space. A library backup does not include downloaded songs.</p>
      ${songs.length ? `
        <div class="actions">
          ${entityPlay('downloads', 'all', 'Downloads', 'play-big', 26)}
          <button class="icon-btn" data-act="shuffle-entity" data-type="downloads" data-id="all" data-name="Downloads" aria-label="Shuffle Downloads">${icon('shuffle')}</button>
          <button class="btn btn-danger" data-act="downloads-remove-all">${icon('trash', 18)}Remove all downloads</button>
        </div>` : ''}
      ${jobs.length ? `<section class="section"><div class="section-head"><h2>Downloading</h2></div>
        ${jobs.map((job) => jobRow(ctx, job)).join('')}</section>` : ''}
      ${!songs.length && !jobs.length
        ? empty('No downloads yet', 'Press the download button on any song, album, playlist or your liked songs, and it will play here with no network.', findMusic)
        : ''}
      ${['album', 'playlist', 'liked'].map((kind) => groupSection(ctx, kind, groups.filter((g) => g.kind === kind))).join('')}
      ${songs.length ? `<section class="section"><div class="section-head"><h2>Songs</h2></div>
        ${trackList(ctx, songs, { key: 'downloads:all', label: 'Downloads' })}</section>` : ''}
    </div>`;
}
