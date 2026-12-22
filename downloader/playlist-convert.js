// Playlist Converter (Converter → Playlists): a playlist from one place (a link to Spotify, Apple Music,
// YouTube Music, SoundCloud, Deezer, TIDAL…, one of your Nabbit playlists, or a pasted list of songs)
// made again somewhere else (YouTube Music, SoundCloud, a Nabbit playlist of your own files, or a file).
// Pure helpers here; main.js does the reading, matching and creating, src/playlist-convert.js the screen.

const YTM = 'https://music.youtube.com';

/** A pasted list → [{ title, artist }]. Lines like "Artist - Title", "Title by Artist", "Title\tArtist",
 *  CSV rows with a header (Title / Track / Name and Artist columns), numbered lines ("1. …"). */
function parseTextList(text) {
  const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return [];
  // CSV / TSV with a header row.
  const sep = lines[0].includes('\t') ? '\t' : lines[0].includes(',') ? ',' : null;
  if (sep && lines.length > 1) {
    const head = splitCsv(lines[0], sep).map((h) => h.toLowerCase().replace(/[^a-z ]/g, '').trim());
    const ti = head.findIndex((h) => /^(track name|track|title|song|name|song name)$/.test(h));
    const ai = head.findIndex((h) => /^(artist name|artist names|artists?|artist names?)$/.test(h));
    const al = head.findIndex((h) => /^(album name|album)$/.test(h));
    if (ti >= 0) {
      const cell = (v) => String(v == null ? '' : v).trim();
      return lines.slice(1).map((l) => splitCsv(l, sep)).map((c) => ({ title: cell(c[ti]), artist: ai >= 0 ? cell(String(c[ai] || '').split(/[;,]/)[0]) : '', album: al >= 0 ? cell(c[al]) : '' }))
        .filter((t) => t.title).slice(0, 10000);
    }
  }
  return lines.map((l) => l.replace(/^\s*(?:\d{1,4}[.)\]:]|[-*•])\s+/, '')).map((l) => {
    let m = /^(.+?)\t(.+)$/.exec(l);
    if (m) return { title: clean(m[1]), artist: clean(m[2]) };
    m = /^(.+?)\s+[-–—]\s+(.+)$/.exec(l);
    if (m) return { artist: clean(m[1]), title: clean(m[2]) };
    m = /^(.+?)\s+by\s+(.+)$/i.exec(l);
    if (m) return { title: clean(m[1]), artist: clean(m[2]) };
    return { title: clean(l), artist: '' };
  }).filter((t) => t.title && !/^https?:\/\//i.test(t.title)).slice(0, 10000);
}
const clean = (s) => String(s == null ? '' : s).replace(/^"|"$/g, '').replace(/""/g, '"').trim();
function splitCsv(line, sep) {
  if (sep === '\t') return line.split('\t');
  const out = [];
  let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true;
    else if (c === sep) { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out;
}

/** Whether the input is one link (else it's a list of songs). */
const isLink = (s) => /^https?:\/\/\S+$/i.test(String(s || '').trim());

/** A YouTube / YouTube Music video id from a link, or null. */
function videoIdOf(url) {
  const m = /(?:[?&]v=|youtu\.be\/|\/shorts\/)([\w-]{11})/.exec(String(url || ''));
  return m ? m[1] : null;
}

/** A song that comes with a link of its own, for where it's going (target): the row to use as it is, or null
 *  (look for it). A streamed playlist or a download takes YouTube Music's and SoundCloud's; an account, its own
 *  site's. Not SoundCloud's 30-second previews (snip): those are looked for elsewhere, to get the whole song. */
function ownRow(target, t) {
  const url = String((t && t.url) || '').trim();
  let u;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const host = u.hostname.toLowerCase(), id = /(^|\.)(youtube\.com|youtu\.be)$/.test(host) ? videoIdOf(url) : null;
  const part = u.pathname.split('/').filter(Boolean);
  const sc = !id && /^(www\.|m\.)?soundcloud\.com$/.test(host) && part.length === 2 && !/^(sets|tracks|albums|likes|reposts|popular-tracks|followers|following|comments)$/.test(part[1]) && !/^(discover|search|you|charts|stations|tags|pages|upload)$/.test(part[0]);
  if (!t.title || (!id && !sc) || (sc && t.snip)) return null;
  if (target !== 'stream' && target !== 'nabbit' && target !== (id ? 'ytmusic' : 'soundcloud')) return null;
  const num = Number(t.id) > 0 ? Number(t.id) : null;
  if (target === 'soundcloud' && !num) return null; // (adding it to an account takes its number)
  return { title: String(t.title).slice(0, 300), artist: String(t.artist || '').slice(0, 300), album: String(t.album || '').slice(0, 300), duration: Number(t.duration) || null,
    url: id ? `${YTM}/watch?v=${id}` : `https://soundcloud.com/${part[0]}/${part[1]}`, path: null, id: id || num, thumbnail: typeof t.thumbnail === 'string' ? t.thumbnail : null };
}

/** YouTube Music's own requests (as its web app makes them), built from a base request (ytmusic.browseRequest). */
function ytmCreateRequest(base, title, videoIds, privacy = 'PRIVATE', description = '') {
  const body = JSON.parse(base.init.body);
  delete body.browseId;
  Object.assign(body, { title: String(title || 'Playlist').slice(0, 150), description: String(description || '').slice(0, 300),
    privacyStatus: ['PRIVATE', 'UNLISTED', 'PUBLIC'].includes(privacy) ? privacy : 'PRIVATE', videoIds: (videoIds || []).slice(0, 200) });
  return { url: `${YTM}/youtubei/v1/playlist/create?prettyPrint=false`, init: { ...base.init, body: JSON.stringify(body) } };
}
function ytmAddRequest(base, playlistId, videoIds) {
  const body = JSON.parse(base.init.body);
  delete body.browseId;
  Object.assign(body, { playlistId: String(playlistId).replace(/^VL/, ''), actions: (videoIds || []).map((v) => ({ action: 'ACTION_ADD_VIDEO', addedVideoId: v, dedupeOption: 'DEDUPE_OPTION_SKIP' })) });
  return { url: `${YTM}/youtubei/v1/browse/edit_playlist?prettyPrint=false`, init: { ...base.init, body: JSON.stringify(body) } };
}
/** YouTube Music's "remove from playlist": pairs [{ videoId, setVideoId }] (setVideoId: the song's place
 *  in that playlist, from ytmSetIds). */
function ytmRemoveRequest(base, playlistId, pairs) {
  const body = JSON.parse(base.init.body);
  delete body.browseId;
  Object.assign(body, { playlistId: String(playlistId).replace(/^VL/, ''), actions: (pairs || []).map((p) => ({ action: 'ACTION_REMOVE_VIDEO', removedVideoId: p.videoId, setVideoId: p.setVideoId })) });
  return { url: `${YTM}/youtubei/v1/browse/edit_playlist?prettyPrint=false`, init: { ...base.init, body: JSON.stringify(body) } };
}
/** A playlist page (or its next pages) → Map(videoId → [setVideoId …]): where each song sits in it. */
function ytmSetIds(pages, out = new Map()) {
  const walk = (o, depth) => {
    if (!o || typeof o !== 'object' || depth > 40) return;
    if (Array.isArray(o)) { for (const x of o) walk(x, depth + 1); return; }
    const d = o.playlistItemData;
    if (d && d.videoId && d.playlistSetVideoId) { const l = out.get(d.videoId) || []; if (!l.includes(d.playlistSetVideoId)) l.push(d.playlistSetVideoId); out.set(d.videoId, l); }
    for (const k of Object.keys(o)) if (k !== 'playlistItemData') walk(o[k], depth + 1);
  };
  for (const p of Array.isArray(pages) ? pages : [pages]) walk(p, 0);
  return out;
}

// ---------- Keeping a made playlist in step (Player → a playlist → Sync) ----------
// A Nabbit playlist made again on YouTube Music or SoundCloud keeps a note of which of its songs went
// there as what ({ key (your file's path or the song's link) → the id there }); syncing adds the songs
// added here since, and takes off the ones taken off here (only ones Nabbit put there: songs you add
// there yourself stay). Songs that couldn't be found aren't looked for again for a week.
/** → { add: [track], remove: [{ key, id }], keep: n }. tracks: the playlist now ([{ key, … }]);
 *  link: { items: { key: id }, miss: { key: time } }. */
function syncPlan(tracks, link, now = Date.now()) {
  const items = (link && link.items) || {}, miss = (link && link.miss) || {};
  const here = new Set();
  const add = [];
  for (const t of tracks || []) {
    if (!t || !t.key || here.has(t.key)) continue;
    here.add(t.key);
    if (items[t.key]) continue;
    if (miss[t.key] && now - miss[t.key] < 7 * 864e5) continue;
    add.push(t);
  }
  const remove = Object.entries(items).filter(([k]) => !here.has(k)).map(([key, id]) => ({ key, id }));
  return { add, remove, keep: Object.keys(items).filter((k) => here.has(k)).length };
}

const ytmPlaylistUrl = (id) => `${YTM}/playlist?list=${String(id).replace(/^VL/, '')}`;

/** SoundCloud's "create playlist" body (as its web app sends it). */
function scCreateBody(title, trackIds, sharing = 'private') {
  return { playlist: { title: String(title || 'Playlist').slice(0, 100), sharing: sharing === 'public' ? 'public' : 'private', tracks: (trackIds || []).map(Number).filter((n) => n > 0).slice(0, 500), _resource_type: 'playlist' } };
}

// ---------- Files ----------
const line = (s) => String(s == null ? '' : s).replace(/[\r\n]+/g, ' ').trim();
const csvCell = (s) => { const v = line(s); return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; };
/** rows: [{ title, artist, album, duration, url, path }] (the matched songs, or the originals). */
function toM3U(name, rows) {
  const out = ['#EXTM3U', `#PLAYLIST:${line(name)}`];
  for (const r of rows || []) {
    const where = r.path || r.url;
    if (!where) continue;
    out.push(`#EXTINF:${Math.round(Number(r.duration) || -1)},${line([r.artist, r.title].filter(Boolean).join(' - '))}`, line(where));
  }
  return `${out.join('\r\n')}\r\n`;
}
function toCSV(rows) {
  const out = ['Title,Artist,Album,Length,Link'];
  for (const r of rows || []) out.push([r.title, r.artist, r.album, r.duration ? clock(r.duration) : '', r.url || r.path || ''].map(csvCell).join(','));
  return `${out.join('\r\n')}\r\n`;
}
function toText(rows) {
  return `${(rows || []).map((r) => line([r.artist, r.title].filter(Boolean).join(' - '))).filter(Boolean).join('\r\n')}\r\n`;
}
const clock = (s) => { s = Math.round(Number(s) || 0); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

// ---------- Your own files ----------
const norm = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .replace(/\s*[([][^)\]]*(?:remaster|version|edit|mix|live|mono|stereo|deluxe|bonus|explicit|feat\.?|ft\.?)[^)\]]*[)\]]/g, '')
  .replace(/\s+(?:feat\.?|ft\.?)\s.*$/, '').replace(/[^\p{L}\p{N}]+/gu, '');
/** The best song of yours for want ({ title, artist, duration }) among tracks (library objects), or null. */
function matchLocal(want, tracks) {
  const t = norm(want.title), a = norm(String(want.artist || '').split(/,|&| x /i)[0]);
  if (!t) return null;
  let best = null;
  for (const x of tracks || []) {
    if (!x || !x.path || norm(x.title) !== t) continue;
    const xa = norm(x.artist) + norm(x.albumArtist);
    let score = 1;
    if (a) { if (xa.includes(a) || (norm(x.artist) && a.includes(norm(x.artist)))) score += 2; else continue; }
    if (want.duration && x.duration) { const d = Math.abs(want.duration - x.duration); if (d > 15) continue; score += 1 - d / 15; }
    if (!best || score > best.score) best = { score, x };
  }
  return best ? best.x : null;
}

/** Your songs most like want (for picking by hand): up to n library objects, best first. q: words typed instead. */
function nearLocal(want, tracks, n = 8, q = '') {
  const words = (x) => String(x || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1);
  const tw = q ? words(q) : words(want.title), aw = q ? [] : words(String(want.artist || '').split(/,|&| x /i)[0]);
  if (!tw.length) return [];
  const out = [];
  for (const x of tracks || []) {
    if (!x || !x.path) continue;
    const xt = new Set(words(x.title)), xa = new Set([...words(x.artist), ...words(x.albumArtist)]);
    const all = q ? new Set([...xt, ...xa, ...words(x.album)]) : xt;
    const hit = tw.filter((w) => all.has(w)).length;
    if (!hit) continue;
    let score = hit / tw.length + (norm(x.title) === norm(want.title) ? 1 : 0);
    if (aw.length) score += aw.filter((w) => xa.has(w)).length / aw.length;
    if (!q && want.duration && x.duration) score += Math.max(0, 1 - Math.abs(want.duration - x.duration) / 30) * 0.5;
    out.push({ score, x });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, n).map((o) => o.x);
}

module.exports = { ownRow, parseTextList, nearLocal, isLink, videoIdOf, ytmCreateRequest, ytmAddRequest, ytmRemoveRequest, ytmSetIds, syncPlan, ytmPlaylistUrl, scCreateBody, toM3U, toCSV, toText, matchLocal, norm };
