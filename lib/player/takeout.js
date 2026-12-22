// Google Takeout → Nabbit (Player → YouTube Music → Import from Google Takeout; main.js takeout-import).
// From the "YouTube and YouTube Music" part of a Takeout export:
//   playlists/*.csv                      your playlists: one CSV each, of video ids (two layouts, old and new)
//   music (library and uploads)/music library songs.csv   your YouTube Music library songs, with names
//   history/watch-history.json           what you played (YouTube Music's entries only; .html isn't read)
// Pure reading here (tested in test/takeout.test.js); main.js finds the files and fills in songs' names.
'use strict';

/** CSV text → rows of fields (quotes, doubled quotes, commas and line breaks inside quotes). */
function csv(text) {
  const s = String(text || '').replace(/^﻿/, '');
  const rows = [];
  let row = [], f = '', q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') { if (s[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c;
      continue;
    }
    if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(f); f = '';
      rows.push(row); row = [];
    } else f += c;
  }
  if (f !== '' || row.length) { row.push(f); rows.push(row); }
  return rows.map((r) => r.map((x) => x.trim()));
}
const VID = /^[\w-]{11}$/;
const songUrl = (id) => `https://music.youtube.com/watch?v=${id}`;

/**
 * One playlist CSV → { name, ids: [videoId …] } or null (not a playlist's list).
 * New layout: "Video ID,Playlist Video Creation Timestamp" then rows. Old: the playlist's details
 * (Playlist ID, …, Title, …), a blank line, then "Video ID,Time Added" and rows.
 * fileName names it (Takeout calls them "<name>-videos.csv", or "<name>.csv" before).
 */
function playlistCsv(text, fileName = '') {
  const rows = csv(text);
  let name = String(fileName).split(/[\\/]/).pop().replace(/\.csv$/i, '').replace(/-videos$/i, '').trim();
  let head = rows.findIndex((r) => /^video id$/i.test(r[0] || ''));
  if (head < 0) return null;
  // Old layout: the title from its details block.
  const meta = rows.findIndex((r) => /^playlist id$/i.test(r[0] || ''));
  if (meta >= 0 && meta < head && rows[meta + 1]) {
    const t = rows[meta].findIndex((x) => /^title$/i.test(x));
    if (t >= 0 && rows[meta + 1][t]) name = rows[meta + 1][t];
  }
  const ids = [];
  for (const r of rows.slice(head + 1)) { const id = (r[0] || '').trim(); if (VID.test(id) && !ids.includes(id)) ids.push(id); }
  return ids.length ? { name: name || 'Playlist', ids } : null;
}

/** playlists.csv (the playlists' details, new layout) → Map(playlist id → title). Not needed for names
 *  (the files are named), kept for the playlists Takeout names by id. */
function playlistNames(text) {
  const rows = csv(text);
  const h = rows[0] || [];
  const id = h.findIndex((x) => /^playlist id$/i.test(x)), title = h.findIndex((x) => /^playlist title/i.test(x));
  const out = new Map();
  if (id < 0 || title < 0) return out;
  for (const r of rows.slice(1)) if (r[id] && r[title]) out.set(r[id], r[title]);
  return out;
}

/** "music library songs.csv" → [{ id, title, album, artist }] (your library's songs, named). */
function librarySongs(text) {
  const rows = csv(text);
  const h = (rows[0] || []).map((x) => x.toLowerCase());
  const col = (re) => h.findIndex((x) => re.test(x));
  const id = col(/^video id$/), title = col(/song title|^title$/), album = col(/album title|^album$/);
  const artists = h.map((x, i) => (/^artist name/.test(x) || /^artist$/.test(x) ? i : -1)).filter((i) => i >= 0);
  if (id < 0) return [];
  const out = [];
  for (const r of rows.slice(1)) {
    if (!VID.test(r[id] || '')) continue;
    out.push({ id: r[id], title: title >= 0 ? r[title] || '' : '', album: album >= 0 ? r[album] || '' : '', artist: artists.map((i) => r[i]).filter(Boolean).join(', ') });
  }
  return out;
}

/**
 * watch-history.json → YouTube Music plays: [{ id, title, artist, at (ms) }], oldest first.
 * Its entries: { header: "YouTube Music", title: "Watched <song>", titleUrl, subtitles: [{ name }], time }.
 */
function musicHistory(json) {
  const list = Array.isArray(json) ? json : [];
  const out = [];
  for (const e of list) {
    if (!e || !/youtube music/i.test(String(e.header || '')) || !e.titleUrl) continue;
    const m = /[?&]v=([\w-]{11})/.exec(String(e.titleUrl));
    const at = Date.parse(e.time || '');
    if (!m || !Number.isFinite(at)) continue;
    const title = String(e.title || '').replace(/^(watched|listened to)\s+/i, '').trim();
    const sub = Array.isArray(e.subtitles) && e.subtitles[0] ? String(e.subtitles[0].name || '') : '';
    out.push({ id: m[1], title, artist: sub.replace(/\s+-\s+Topic$/i, '').trim(), at });
  }
  return out.sort((a, b) => a.at - b.at);
}

/**
 * Plays → Nabbit's plays store entries: { <key "u:url">: { n, last, hits: [day …] (≤ 60), item } }.
 * known: Map(id → { title, artist, album, thumbnail, duration }) to name them.
 */
function playsFrom(history, known = new Map()) {
  const out = {};
  for (const p of history) {
    const url = songUrl(p.id);
    const k = `u:${url}`;
    const o = out[k] || (out[k] = { n: 0, last: 0, hits: [], item: null });
    o.n++;
    o.last = Math.max(o.last, p.at);
    const day = Math.floor(p.at / 86400000);
    if (o.hits[o.hits.length - 1] !== day) o.hits.push(day);
    if (o.hits.length > 60) o.hits = o.hits.slice(-60);
    const kn = known.get(p.id) || {};
    o.item = { url, title: kn.title || p.title || '', artist: kn.artist || p.artist || '', album: kn.album || '', thumbnail: kn.thumbnail || '', duration: kn.duration || 0, stream: true };
  }
  return out;
}

/** The file paths worth reading among a Takeout's (or a folder's): → { playlists: [path], meta, library, history }. */
function pickFiles(paths) {
  const out = { playlists: [], meta: null, library: null, history: null };
  for (const p of paths) {
    const n = String(p).replace(/\\/g, '/');
    const base = n.split('/').pop().toLowerCase();
    if (/\/history\/watch-history\.json$/i.test(n) || base === 'watch-history.json') out.history = p;
    else if (/music library songs\.csv$/i.test(base) || /music-library-songs\.csv$/i.test(base)) out.library = p;
    else if (/\/playlists\//i.test(n) && base === 'playlists.csv') out.meta = p;
    else if (/\/playlists\//i.test(n) && base.endsWith('.csv')) out.playlists.push(p);
  }
  return out;
}

module.exports = { csv, playlistCsv, playlistNames, librarySongs, musicHistory, playsFrom, pickFiles, songUrl, VID };
