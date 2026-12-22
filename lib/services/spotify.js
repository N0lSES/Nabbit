// Spotify in Player mode: your playlists, Liked Songs and saved albums (Spotify's Web API, with a Client ID
// of your own: Spotify only lets each developer app have a few users), and your mixes and the playlists
// you follow (read from the Spotify web player in your browser by the Nabbit extension, if you turn that
// on). Only names and song lists are read: Spotify's audio is never played or saved. Songs play from your
// own copy when you have it, else the same song from YouTube Music. Pure helpers here; main.js does the
// signing in and fetching, src/home-ui.js the screen.
const crypto = require('crypto');

const REDIRECT_PORT = 47816;
const REDIRECT = `http://127.0.0.1:${REDIRECT_PORT}/callback`;
const SCOPES = ['playlist-read-private', 'playlist-read-collaborative', 'user-library-read', 'user-read-private'];
const API = 'https://api.spotify.com/v1';
const LIKED = 'https://open.spotify.com/collection/tracks';

const b64url = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
/** PKCE (no client secret needed): → { verifier, challenge, state } */
function pkce() {
  const verifier = b64url(crypto.randomBytes(48));
  return { verifier, challenge: b64url(crypto.createHash('sha256').update(verifier).digest()), state: b64url(crypto.randomBytes(16)) };
}
const validClientId = (id) => /^[0-9a-f]{32}$/i.test(String(id || '').trim());
function authUrl(clientId, { challenge, state }) {
  const q = new URLSearchParams({ client_id: String(clientId).trim(), response_type: 'code', redirect_uri: REDIRECT, code_challenge_method: 'S256',
    code_challenge: challenge, state, scope: SCOPES.join(' ') });
  return `https://accounts.spotify.com/authorize?${q}`;
}
const tokenBody = (clientId, code, verifier) => new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT, client_id: clientId, code_verifier: verifier }).toString();
const refreshBody = (clientId, refresh) => new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refresh, client_id: clientId }).toString();

// ---------- Links ----------
const ID = /^[A-Za-z0-9]{10,40}$/;
/** 'https://open.spotify.com/playlist/<id>' (or spotify:playlist:<id>) → { type, id } | null. Liked Songs: { type: 'liked' }. */
function parseRef(s) {
  s = String(s || '');
  if (/^(?:https?:\/\/open\.spotify\.com\/collection\/tracks|spotify:(?:user:[^:]+:)?collection(?::tracks)?$)/.test(s)) return { type: 'liked' };
  const m = /^spotify:(track|album|playlist|artist):([A-Za-z0-9]+)$/.exec(s) || /open\.spotify\.com\/(?:intl-[\w-]+\/)?(?:embed\/)?(track|album|playlist|artist)\/([A-Za-z0-9]+)/.exec(s);
  return m && ID.test(m[2]) ? { type: m[1], id: m[2] } : null;
}
const urlOf = (type, id) => `https://open.spotify.com/${type}/${id}`;
const isTrackUrl = (u) => /^https:\/\/open\.spotify\.com\/track\/[A-Za-z0-9]+$/.test(String(u || ''));
/** Spotify's own playlists made for you (Daily Mix, Discover Weekly, Release Radar, Daylist, On Repeat…). */
const isSpotifyMade = (id) => /^37i9dQZ/.test(String(id || ''));
/** Made for you alone (Daily Mixes, Discover Weekly, Release Radar, On Repeat, daylist…), not Spotify's
 *  editorial playlists (37i9dQZF1DX…, This Is…). */
const isPersonalMix = (id) => /^37i9dQZ(F1E|EVX)/.test(String(id || ''));

// ---------- Web API answers → Nabbit's rows ----------
const str = (x, n = 300) => String(x == null ? '' : x).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);
// The picture nearest 640 px (Spotify lists them big to small; some have no sizes).
function bestImage(list) {
  const imgs = (Array.isArray(list) ? list : []).filter((i) => i && /^https:\/\//.test(i.url || ''));
  if (!imgs.length) return null;
  const sized = imgs.filter((i) => i.width);
  if (!sized.length) return imgs[0].url;
  return sized.slice().sort((a, b) => Math.abs(a.width - 640) - Math.abs(b.width - 640))[0].url;
}
/** A Web API track → { url, title, artist, artistLinks, album, thumbnail, duration } (null if it can't play: local files, podcasts). */
function apiTrack(t) {
  if (!t || t.type === 'episode' || t.is_local || !ID.test(t.id || '')) return null;
  const artists = (t.artists || []).map((a) => str(a && a.name, 120)).filter(Boolean);
  return { url: urlOf('track', t.id), title: str(t.name), artist: artists.join(', '), artistLinks: artists.map((name) => ({ name })),
    album: t.album ? str(t.album.name) || null : null, thumbnail: t.album ? bestImage(t.album.images) : null,
    duration: t.duration_ms ? Math.round(t.duration_ms / 1000) : null, isrc: (t.external_ids && t.external_ids.isrc) || null, ...(t.explicit === true ? { explicit: true } : {}) };
}
/** GET /playlists/{id}/items (or the old /tracks) page → rows. */
const playlistItems = (json) => ((json && json.items) || []).map((x) => apiTrack(x && (x.item || x.track))).filter(Boolean);
/** GET /me/tracks page → rows. */
const savedTracks = (json) => ((json && json.items) || []).map((x) => apiTrack(x && x.track)).filter(Boolean);
/** GET /me/playlists page → tiles. */
function apiPlaylists(json, meId) {
  return ((json && json.items) || []).filter((p) => p && ID.test(p.id || '')).map((p) => {
    const n = (p.items && p.items.total) != null ? p.items.total : (p.tracks && p.tracks.total);
    const mine = !!(p.owner && meId && p.owner.id === meId) || !!p.collaborative;
    return { type: 'playlists', url: urlOf('playlist', p.id), title: str(p.name) || 'Playlist', kind: isSpotifyMade(p.id) ? 'Mix' : 'Playlist',
      note: p.owner && !mine ? str(p.owner.display_name || p.owner.id, 80) : '', thumbnail: bestImage(p.images), tracks: n || null, mine };
  });
}
/** GET /me/albums page → tiles (with their songs, so opening one needs no more asking). */
function apiAlbums(json) {
  return ((json && json.items) || []).map((x) => x && x.album).filter((a) => a && ID.test(a.id || '')).map((a) => {
    const artist = (a.artists || []).map((x) => str(x && x.name, 120)).filter(Boolean).join(', ');
    const pic = bestImage(a.images);
    const songs = ((a.tracks && a.tracks.items) || []).map((t) => apiTrack({ ...t, album: { name: a.name, images: a.images } })).filter(Boolean);
    return { type: 'albums', url: urlOf('album', a.id), title: str(a.name) || 'Album', kind: a.album_type === 'single' ? 'Single' : a.album_type === 'compilation' ? 'Compilation' : 'Album',
      artist, thumbnail: pic, year: /^\d{4}/.test(a.release_date || '') ? Number(a.release_date.slice(0, 4)) : null, tracks: (a.tracks && a.tracks.total) || songs.length || null,
      songs: songs.length && (!a.tracks || !a.tracks.total || songs.length >= a.tracks.total) ? songs : null };
  });
}
/** GET /search?type=track,album,playlist → { sections } as the Player's tabs show them (Songs, Albums,
 *  Playlists). Albums here are simplified (no songs: opening one asks for them). */
function searchSections(json, meId) {
  const sections = [];
  const songs = ((json && json.tracks && json.tracks.items) || []).map(apiTrack).filter(Boolean).map((t) => ({ ...t, type: 'songs' }));
  if (songs.length) sections.push({ title: 'Songs', kind: 'songs', items: songs });
  const albums = ((json && json.albums && json.albums.items) || []).filter((a) => a && ID.test(a.id || '')).map((a) => ({
    type: 'albums', url: urlOf('album', a.id), title: str(a.name) || 'Album', kind: a.album_type === 'single' ? 'Single' : a.album_type === 'compilation' ? 'Compilation' : 'Album',
    artist: (a.artists || []).map((x) => str(x && x.name, 120)).filter(Boolean).join(', '), thumbnail: bestImage(a.images),
    year: /^\d{4}/.test(a.release_date || '') ? Number(a.release_date.slice(0, 4)) : null, tracks: a.total_tracks || null }));
  if (albums.length) sections.push({ title: 'Albums', kind: 'tiles', items: albums });
  const pls = apiPlaylists({ items: ((json && json.playlists && json.playlists.items) || []).filter(Boolean) }, meId);
  if (pls.length) sections.push({ title: 'Playlists', kind: 'tiles', items: pls });
  return { sections };
}
/** GET /albums/{id}/tracks page (simplified tracks: no album) → rows. */
const albumTracks = (json, album) => ((json && json.items) || []).map((t) => apiTrack({ ...t, album })).filter(Boolean);

// ---------- From the web player (the browser extension) ----------
// What the extension sends: { lists: [{ uri, type, title, thumbnail, owner, shelf, library }],
// tracks: { <container uri>: { items: [track], total, complete } } }. Everything is checked and trimmed
// here: it came from a web page.
function cleanWebTrack(t) {
  const ref = parseRef(t && t.uri);
  if (!ref || ref.type !== 'track') return null;
  const artists = (Array.isArray(t.artists) ? t.artists : []).map((a) => str(a, 120)).filter(Boolean).slice(0, 8);
  const d = Number(t.duration);
  return { url: urlOf('track', ref.id), title: str(t.title) || 'Song', artist: artists.join(', '), artistLinks: artists.map((name) => ({ name })),
    album: str(t.album) || null, thumbnail: /^https:\/\/[\w.-]*(scdn\.co|spotifycdn\.com)\//.test(t.thumbnail || '') ? str(t.thumbnail, 400) : null,
    duration: d > 0 && d < 36000 ? Math.round(d) : null, ...(t.explicit === true ? { explicit: true } : {}) };
}
function cleanWebList(l) {
  const ref = parseRef(l && l.uri);
  if (!ref || !['playlist', 'album'].includes(ref.type)) return null;
  return { uri: `spotify:${ref.type}:${ref.id}`, type: ref.type, id: ref.id, title: str(l.title) || (ref.type === 'album' ? 'Album' : 'Playlist'),
    thumbnail: /^https:\/\/[\w.-]*(scdn\.co|spotifycdn\.com)\//.test(l.thumbnail || '') ? str(l.thumbnail, 400) : null,
    owner: str(l.owner, 80), artist: str(l.artist, 160), shelf: str(l.shelf, 80), library: !!l.library };
}
const MAX_TRACKS = 10000;
/** The kept web-player data with a new report merged in. store: { at, lists: {uri: list}, tracks: {uri: {items, total, complete, at}} } */
function mergeWeb(store, payload, now = Date.now()) {
  const out = { at: store && store.at || 0, lists: { ...((store && store.lists) || {}) }, tracks: { ...((store && store.tracks) || {}) }, libraryAt: (store && store.libraryAt) || 0 };
  const p = payload || {};
  const lists = (Array.isArray(p.lists) ? p.lists : []).slice(0, 2000).map(cleanWebList).filter(Boolean);
  // A report from the home page and your library: what's no longer there goes (your mixes change).
  if (p.library && lists.length) {
    for (const [k, v] of Object.entries(out.lists)) if (v.library || v.shelf) delete out.lists[k];
    out.libraryAt = now;
  }
  for (const l of lists) {
    const old = out.lists[l.uri] || {};
    out.lists[l.uri] = { ...old, ...Object.fromEntries(Object.entries(l).filter(([, v]) => v !== '' && v != null)), library: l.library || (!p.library && !!old.library), seen: now };
  }
  const tr = p.tracks && typeof p.tracks === 'object' ? p.tracks : {};
  for (const [uri, v] of Object.entries(tr).slice(0, 50)) {
    const ref = uri === 'liked' ? { type: 'liked' } : parseRef(uri); // ('liked': Liked Songs, as the reader keeps it)
    if (!ref || !['playlist', 'album', 'liked'].includes(ref.type) || !v || !Array.isArray(v.items)) continue;
    const key = ref.type === 'liked' ? 'liked' : `spotify:${ref.type}:${ref.id}`;
    const items = v.items.slice(0, MAX_TRACKS).map(cleanWebTrack).filter(Boolean);
    if (!items.length) continue;
    const old = out.tracks[key];
    // A whole list replaces what was kept; a first page only fills in a list not kept whole yet.
    // ex: read since Nabbit keeps whether a song is explicit (older lists are read again: main.js spFresh)
    if (v.complete || !old || !old.complete) out.tracks[key] = { items, total: Number(v.total) || null, complete: !!v.complete, at: now, ex: 1 };
  }
  out.at = now;
  return out;
}

// ---------- The tab's home ----------
const MIX_SHELF = /made for|mixes|your top|daily mix|discover|release radar|on repeat|repeat rewind|daylist|blend|radar/i;
/**
 * The home's sections from what's known.
 * api: { playlists: [tile], albums: [tile], liked: [row] } | null; web: mergeWeb's store | null.
 */
function homeSections(api, web) {
  const sections = [];
  const lists = Object.values((web && web.lists) || {});
  const tileOf = (l) => ({ type: l.type === 'album' ? 'albums' : 'playlists', url: urlOf(l.type, l.id), title: l.title, kind: l.type === 'album' ? 'Album' : isSpotifyMade(l.id) ? 'Mix' : 'Playlist',
    note: l.type === 'album' ? '' : (isSpotifyMade(l.id) ? '' : l.owner), artist: l.artist || '', thumbnail: l.thumbnail,
    tracks: (web.tracks[l.uri] && web.tracks[l.uri].total) || null });
  // Your mixes: Spotify's own playlists made for you (from the home page's shelves).
  const mixes = lists.filter((l) => l.type === 'playlist' && (isPersonalMix(l.id) || (isSpotifyMade(l.id) && (l.library || MIX_SHELF.test(l.shelf || '')))));
  const mixIds = new Set(mixes.map((l) => l.id));
  if (mixes.length) sections.push({ title: 'Made for you', kind: 'tiles', items: mixes.map(tileOf) });
  // Liked Songs: a tile (it opens like a playlist), and the latest ones to play straight away.
  const webLiked = web && web.tracks && web.tracks.liked;
  const liked = (api && api.liked && api.liked.length ? api.liked : null) || (webLiked && webLiked.items) || null;
  const pls = [];
  const seen = new Set();
  if (liked || (api && api.connected) || (web && web.libraryAt)) pls.push({ type: 'playlists', url: LIKED, title: 'Liked Songs', kind: 'Playlist', note: '', thumbnail: null, tracks: (api && api.likedTotal) || (webLiked && webLiked.total) || (liked && liked.length) || null, liked: true });
  for (const t of (api && api.playlists) || []) { const id = parseRef(t.url).id; if (seen.has(id)) continue; seen.add(id); pls.push(t); }
  for (const l of lists) if (l.type === 'playlist' && l.library && !seen.has(l.id)) { seen.add(l.id); pls.push(tileOf(l)); }
  if (pls.length) sections.push({ title: 'Your playlists', kind: 'tiles', items: pls });
  if (liked && liked.length) sections.push({ title: 'Liked Songs', kind: 'songs', items: liked.slice(0, 40).map((t) => ({ ...t, type: 'songs' })) });
  const albums = [];
  const seenA = new Set();
  for (const t of (api && api.albums) || []) { const id = parseRef(t.url).id; if (!seenA.has(id)) { seenA.add(id); albums.push(t); } }
  for (const l of lists) if (l.type === 'album' && l.library && !seenA.has(l.id)) { seenA.add(l.id); albums.push(tileOf(l)); }
  if (albums.length) sections.push({ title: 'Saved albums', kind: 'tiles', items: albums.map(({ songs, ...t }) => t) });
  // Other shelves from the home page (playlists Spotify picked, recently played…), by shelf.
  const shelves = new Map();
  for (const l of lists) {
    if (l.library || !l.shelf || mixIds.has(l.id) || seen.has(l.id) || seenA.has(l.id)) continue;
    if (!shelves.has(l.shelf)) shelves.set(l.shelf, []);
    shelves.get(l.shelf).push(tileOf(l));
  }
  for (const [title, items] of [...shelves].slice(0, 8)) if (items.length) sections.push({ title, kind: 'tiles', items: items.slice(0, 24) });
  return sections;
}

module.exports = { REDIRECT, REDIRECT_PORT, SCOPES, API, LIKED, pkce, validClientId, authUrl, tokenBody, refreshBody, parseRef, urlOf, isTrackUrl, isSpotifyMade, isPersonalMix,
  bestImage, apiTrack, playlistItems, savedTracks, apiPlaylists, apiAlbums, albumTracks, searchSections, cleanWebTrack, cleanWebList, mergeWeb, homeSections };
