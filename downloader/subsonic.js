// Your own music server in Player mode (Player → My server): Navidrome, Gonic, Airsonic, Ampache,
// Jellyfin / Emby (with their Subsonic plugin), LMS and anything else that speaks the Subsonic API
// (or OpenSubsonic). Songs stream as they are on the server: FLAC stays lossless.
// Pure helpers here: addresses, sign-in, reading answers. main.js asks the server and streams.

const crypto = require('crypto');

const CLIENT = 'Nabbit';
const VERSION = '1.16.1';
// Nabbit's own addresses for the server's things (the real ones carry your sign-in, so the player and
// pages never see it): nabbit-server://song/<id>, …/album/<id>, …/artist/<id>, …/playlist/<id>; covers
// nbcover://art/<id>?size=<px>.
const SCHEME = 'nabbit-server://';
const isServerUrl = (u) => typeof u === 'string' && u.startsWith(SCHEME);
function parseServerUrl(u) {
  const m = /^nabbit-server:\/\/(song|album|artist|playlist)\/([^/?#]+)$/.exec(String(u || ''));
  return m ? { type: m[1], id: decodeURIComponent(m[2]) } : null;
}
const serverUrl = (type, id) => `${SCHEME}${type}/${encodeURIComponent(String(id))}`;
const coverUrl = (id, size = 300) => (id ? `nbcover://art/${encodeURIComponent(String(id))}?size=${size}` : null);

/** "music.home.lan:4533" → "http://music.home.lan:4533"; drops a trailing "/", "/rest" or "/app". */
function normalizeBase(input) {
  let s = String(input || '').trim();
  if (!s) throw new Error('Enter your server’s address.');
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(s) && !/^https?:\/\//i.test(s)) throw new Error('The address should start with http:// or https://');
  if (!/^https?:\/\//i.test(s)) s = `http://${s}`;
  let u;
  try { u = new URL(s); } catch { throw new Error('That isn’t a web address.'); }
  if (!/^https?:$/.test(u.protocol)) throw new Error('The address should start with http:// or https://');
  u.hash = ''; u.search = '';
  u.pathname = u.pathname.replace(/\/+(rest|app|web)?\/*$/i, '').replace(/\/+$/, '');
  return u.toString().replace(/\/+$/, '');
}

/** The sign-in part of every request: a salted token (the password never goes over the network), or
 *  the password hex-encoded for servers without token sign-in (LDAP, Jellyfin's plugin), or an
 *  OpenSubsonic API key. */
function authParams(acc, salt = crypto.randomBytes(8).toString('hex')) {
  const p = new URLSearchParams({ v: VERSION, c: CLIENT, f: 'json' });
  if (acc.apiKey) { p.set('apiKey', acc.apiKey); return p; }
  p.set('u', acc.user || '');
  if (acc.plain) p.set('p', `enc:${Buffer.from(String(acc.password || ''), 'utf8').toString('hex')}`);
  else { p.set('t', crypto.createHash('md5').update(String(acc.password || '') + salt).digest('hex')); p.set('s', salt); }
  return p;
}
function restUrl(acc, method, params = {}, salt) {
  const p = authParams(acc, salt);
  for (const [k, v] of Object.entries(params)) {
    if (v == null || v === '') continue;
    if (Array.isArray(v)) for (const x of v) p.append(k, String(x));
    else p.set(k, String(v));
  }
  return `${acc.base}/rest/${method}?${p}`;
}

/** The answer's body, or an Error with the server's message (code 40: wrong user or password; 41: token
 *  sign-in not supported; 70: not found). */
function body(json) {
  const r = json && json['subsonic-response'];
  if (!r) throw Object.assign(new Error("That doesn't look like a Subsonic server (no answer from /rest)."), { code: -1 });
  if (r.status !== 'ok') {
    const e = r.error || {};
    const msg = e.code === 40 ? 'Wrong user name or password.' : e.code === 41 ? 'This server doesn’t take token sign-in.' : e.code === 70 ? 'Not found on your server.' : (e.message || 'The server said no.');
    throw Object.assign(new Error(msg), { code: e.code });
  }
  return r;
}

// ---------- Its answers → Nabbit's rows and tiles (as YouTube Music's and SoundCloud's are) ----------
const arr = (x) => (Array.isArray(x) ? x : x ? [x] : []);
const yearOf = (x) => Number(x && (x.year || (x.originalReleaseDate && x.originalReleaseDate.year))) || null;
// Formats Chromium plays as they are; anything else (ALAC, APE, WavPack, DSD, WMA…) is converted by the server.
const PLAYABLE = new Set(['flac', 'mp3', 'ogg', 'oga', 'opus', 'm4a', 'mp4', 'aac', 'wav', 'webm']);
function song(s) {
  if (!s || !s.id || s.isVideo) return null;
  const suffix = String(s.suffix || '').toLowerCase();
  return {
    type: 'songs', provider: 'server',
    url: serverUrl('song', s.id),
    title: s.title || 'Untitled', artist: s.artist || s.displayArtist || null, album: s.album || null,
    duration: Number(s.duration) || null, thumbnail: coverUrl(s.coverArt || s.albumId),
    year: yearOf(s), trackNumber: Number(s.track) || null, disc: Number(s.discNumber) || null, genre: s.genre || null,
    albumUrl: s.albumId ? serverUrl('album', s.albumId) : null,
    artistLinks: s.artistId ? [{ name: s.artist, url: serverUrl('artist', s.artistId) }] : [],
    format: suffix || null, bitRate: Number(s.bitRate) || null, bitDepth: Number(s.bitDepth) || null, sampleRate: Number(s.samplingRate) || null,
    lossless: /^(flac|alac|wav|aiff?|ape|wv|dsf|dff)$/.test(suffix) || (suffix === 'm4a' && /alac/i.test(s.contentType || '')),
    starred: !!s.starred, id: s.id,
  };
}
function album(a) {
  if (!a || !a.id) return null;
  return {
    type: 'albums', provider: 'server', kind: 'Album',
    url: serverUrl('album', a.id), title: a.name || a.title || a.album || 'Album', artist: a.artist || a.displayArtist || null,
    artistLinks: a.artistId ? [{ name: a.artist, url: serverUrl('artist', a.artistId) }] : [],
    thumbnail: coverUrl(a.coverArt || a.id), year: yearOf(a), tracks: Number(a.songCount) || null, duration: Number(a.duration) || null, id: a.id,
  };
}
function artist(a) {
  if (!a || !a.id) return null;
  return { type: 'artists', provider: 'server', url: serverUrl('artist', a.id), title: a.name || 'Artist', subs: a.albumCount ? `${a.albumCount} album${a.albumCount === 1 ? '' : 's'}` : 'Artist',
    thumbnail: a.coverArt ? coverUrl(a.coverArt) : (a.artistImageUrl && /^https:/.test(a.artistImageUrl) ? a.artistImageUrl : null), id: a.id };
}
function playlist(p) {
  if (!p || !p.id) return null;
  return { type: 'playlists', provider: 'server', kind: 'Playlist', url: serverUrl('playlist', p.id), title: p.name || 'Playlist', note: p.owner || null,
    thumbnail: coverUrl(p.coverArt || null), tracks: Number(p.songCount) || null, duration: Number(p.duration) || null, id: p.id };
}
const songs = (list) => arr(list).map(song).filter(Boolean);
const albums = (list) => arr(list).map(album).filter(Boolean);

/** The real address of a song's audio. quality 'low': the server converts it to 128 kb/s MP3; else the
 *  file as it is (lossless stays lossless), converted only when the player can't play its format. */
function streamParams(s, quality) {
  const suffix = String((s && s.suffix) || '').toLowerCase();
  const alac = suffix === 'm4a' && /alac/i.test((s && s.contentType) || '');
  if (quality === 'low') return { format: 'mp3', maxBitRate: 128 };
  if (!suffix || (PLAYABLE.has(suffix) && !alac)) return { format: 'raw' };
  return { format: 'mp3', maxBitRate: 320 };
}

module.exports = { CLIENT, VERSION, SCHEME, isServerUrl, parseServerUrl, serverUrl, coverUrl, normalizeBase, authParams, restUrl, body, song, album, artist, playlist, songs, albums, streamParams, PLAYABLE };
