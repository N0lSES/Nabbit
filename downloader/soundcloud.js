// SoundCloud search with full details (title, artist, length, artwork, release year, track count).
// SoundCloud's public web app searches through api-v2.soundcloud.com with the "client_id" that its own
// page scripts carry (the same id yt-dlp reads). Nabbit finds that id the same way, then asks the
// search endpoints for tracks, albums or playlists. Pure functions here; main.js does the fetching.

const API = 'https://api-v2.soundcloud.com/';
const ENDPOINTS = { songs: 'search/tracks', albums: 'search/albums', playlists: 'search/playlists_without_albums', artists: 'search/users' };
const KINDS = { album: 'Album', ep: 'EP', single: 'Single', compilation: 'Compilation' };

// The page's script bundles (newest last), where the client_id lives.
function scriptUrls(html) {
  return [...String(html).matchAll(/<script[^>]+src="(https:\/\/a-v2\.sndcdn\.com\/assets\/[^"]+\.js)"/g)].map((m) => m[1]);
}
function clientIdFrom(js) {
  const m = String(js).match(/client_id\s*[:=]\s*["']([0-9a-zA-Z]{32})["']/);
  return m ? m[1] : null;
}

function searchUrl(query, type, clientId, limit = 20) {
  const url = new URL(API + (ENDPOINTS[type] || ENDPOINTS.songs));
  url.searchParams.set('q', String(query).trim().slice(0, 200));
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('limit', String(limit));
  url.searchParams.set('offset', '0');
  url.searchParams.set('linked_partitioning', '1');
  url.searchParams.set('app_locale', 'en');
  return url.toString();
}

// "…-large.jpg" (100 px) → "…-t500x500.jpg"; a "{size}" template (SoundCloud's mixes) filled in too.
const bigArt = (u) => (typeof u === 'string' && /^https:\/\//.test(u)
  ? u.replace(/\{size\}|%7Bsize%7D/gi, 't500x500').replace(/-(large|t\d+x\d+|crop|badge|small|tiny|mini)\.(jpg|png)(\?.*)?$/i, '-t500x500.$2') : null);
const yearOf = (...dates) => {
  for (const d of dates) {
    const m = /^(\d{4})-/.exec(d || '');
    if (m) return m[1];
  }
  return null;
};
const artistOf = (item) => {
  const user = item.user || {};
  const name = user.username || null;
  return {
    artist: name,
    artistLinks: name && /^https:\/\//.test(user.permalink_url || '') ? [{ name, url: user.permalink_url }] : [],
  };
};

// "12345" → "12.3K followers"
function followers(n) {
  n = Number(n);
  if (!Number.isFinite(n) || n < 0) return null;
  const short = n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(n >= 1e4 ? 0 : 1)}K` : String(n);
  return `${short.replace(/\.0([KM])$/, '$1')} follower${n === 1 ? '' : 's'}`;
}

function parseRow(item, type) {
  if (!item || !/^https:\/\/soundcloud\.com\//.test(item.permalink_url || '')) return null;
  if (type === 'artists') {
    const name = item.username || item.full_name;
    if (!name) return null;
    return { provider: 'soundcloud', type, kind: 'Artist', title: name, artist: name, url: item.permalink_url,
      subs: followers(item.followers_count), thumbnail: bigArt(item.avatar_url) };
  }
  const base = { provider: 'soundcloud', type, title: item.title || 'Untitled', url: item.permalink_url, ...artistOf(item) };
  if (type === 'songs') {
    const meta = item.publisher_metadata || {};
    return {
      ...base,
      kind: 'Song',
      id: Number(item.id) || null,
      snip: item.policy === 'SNIP' || undefined, // a 30-second preview only (SoundCloud Go+)
      explicit: meta.explicit === true || undefined, // (its label marked it explicit)
      album: meta.album_title || null,
      albumUrl: null,
      year: yearOf(item.release_date, item.display_date, item.created_at),
      duration: Math.round((item.full_duration || item.duration || 0) / 1000) || null,
      // A track without artwork shows the uploader's picture on SoundCloud too.
      thumbnail: bigArt(item.artwork_url) || bigArt(item.user && item.user.avatar_url),
      // Its waveform (SoundCloud's picture of it; main.js reads the heights: sc-wave)
      wave: /^https:\/\/(wave|wavis)\.sndcdn\.com\//.test(item.waveform_url || '') ? item.waveform_url : undefined,
    };
  }
  const firstArt = (item.tracks || []).map((t) => t && t.artwork_url).find(Boolean);
  return {
    ...base,
    kind: KINDS[String(item.set_type || '').toLowerCase()] || (type === 'albums' ? 'Album' : 'Playlist'),
    // An album's release date; a playlist's creation date isn't a release year.
    year: type === 'albums' ? yearOf(item.release_date, item.display_date, item.published_at) : null,
    tracks: Number(item.track_count) || null,
    duration: Math.round((item.duration || 0) / 1000) || null,
    // The set's own artwork, else its first track's — never the uploader's profile picture.
    thumbnail: bigArt(item.artwork_url) || bigArt(firstArt),
  };
}

function parseSearch(json, type) {
  return ((json && json.collection) || []).map((item) => parseRow(item, type)).filter(Boolean);
}

// ---------- Artist pages ----------
// soundcloud.com/<user> → the user object (api-v2 "resolve").
function resolveUrl(permalink, clientId) {
  const url = new URL(API + 'resolve');
  url.searchParams.set('url', permalink);
  url.searchParams.set('client_id', clientId);
  return url.toString();
}
// The sections of an artist page, in order, with the search type their items parse as.
const ARTIST_SECTIONS = [
  { key: 'top', title: 'Popular tracks', path: 'toptracks', type: 'songs', limit: 10 },
  { key: 'albums', title: 'Albums', path: 'albums', type: 'albums', limit: 24 },
  { key: 'tracks', title: 'Latest tracks', path: 'tracks', type: 'songs', limit: 20 },
  { key: 'playlists', title: 'Playlists', path: 'playlists_without_albums', type: 'playlists', limit: 24 },
];
function userSectionUrl(userId, section, clientId) {
  const url = new URL(`${API}users/${encodeURIComponent(userId)}/${section.path}`);
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('limit', String(section.limit));
  url.searchParams.set('linked_partitioning', '1');
  url.searchParams.set('app_locale', 'en');
  return url.toString();
}
// Is this link an artist's profile (soundcloud.com/<user>, not a track or set)?
const isProfileUrl = (u) => /^https:\/\/(www\.|m\.)?soundcloud\.com\/[\w-]+\/?(\?.*)?$/i.test(String(u || ''))
  && !/^https:\/\/[^/]+\/(discover|search|you|stream|charts|upload|pages|terms-of-use|imprint)\b/i.test(String(u));

/** user + { key: api-v2 json } → { name, subs, description, thumbnail, sections } (same shape as YouTube Music's). */
function parseArtist(user, lists = {}) {
  const sections = [];
  for (const sec of ARTIST_SECTIONS) {
    const items = parseSearch(lists[sec.key], sec.type);
    // "Latest tracks" repeats "Popular tracks" for small artists: keep only new ones.
    const seen = new Set(sections.filter((x) => x.kind === 'songs').flatMap((x) => x.items.map((i) => i.url)));
    const fresh = sec.type === 'songs' ? items.filter((i) => !seen.has(i.url)) : items;
    if (fresh.length) sections.push({ title: sec.title, kind: sec.type === 'songs' ? 'songs' : 'tiles', items: fresh });
  }
  const place = [user.city, user.country_code].filter(Boolean).join(', ');
  return {
    provider: 'soundcloud',
    name: user.username || user.full_name || 'Artist',
    subs: [followers(user.followers_count), user.track_count ? `${user.track_count} tracks` : null, place || null].filter(Boolean).join(' · ') || null,
    description: user.description ? String(user.description).trim() : null,
    thumbnail: bigArt(user.avatar_url),
    url: user.permalink_url,
    sections,
  };
}

// ---------- Your account (Player → SoundCloud home) ----------
// Signed-in api-v2 calls: the same client_id, plus your own sign-in ("OAuth <token>", from SoundCloud's
// own sign-in page in Nabbit's window). Only your account's own lists are read; streams still play the
// usual way (yt-dlp, never Go+).
function apiUrl(path, clientId, params = {}) {
  const url = new URL(API + String(path).replace(/^\//, ''));
  url.searchParams.set('client_id', clientId);
  for (const [k, v] of Object.entries({ linked_partitioning: '1', app_locale: 'en', ...params })) if (v != null) url.searchParams.set(k, String(v));
  return url.toString();
}
// A set (playlist / album) or one of SoundCloud's own mixes ("system playlists": Weekly Wave, Daily
// Drops, your stations) → a tile row.
function rowFromSet(p) {
  if (!p) return null;
  // Recently played and the picks also hold artists (their profiles) and single tracks.
  if (p.kind === 'user') {
    const name = p.username || p.full_name;
    return name && /^https:\/\/soundcloud\.com\//.test(p.permalink_url || '')
      ? { provider: 'soundcloud', type: 'artists', kind: 'Artist', title: name, artist: name, url: p.permalink_url, subs: followers(p.followers_count), thumbnail: bigArt(p.avatar_url), arts: [bigArt(p.avatar_url), p.avatar_url].filter(Boolean) }
      : null;
  }
  if (p.kind === 'track') { const t = parseRow(p, 'songs'); return t ? { ...t, arts: artsOf(p) } : null; }
  if (p.kind === 'system-playlist' || /^soundcloud:system-playlists:/.test(p.urn || '')) {
    const url = /^https:\/\/soundcloud\.com\//.test(p.permalink_url || '') ? p.permalink_url : null;
    if (!url && !p.urn) return null;
    const arts = artsOf(p);
    return { provider: 'soundcloud', type: 'playlists', kind: 'Mix', title: p.title || p.short_title || 'Mix', url, urn: p.urn || null,
      artist: (p.user && p.user.username) || 'SoundCloud', artistLinks: [], thumbnail: arts[0] || null, arts,
      tracks: Array.isArray(p.tracks) ? p.tracks.length || null : null, sub: p.short_description || p.description || null };
  }
  if (!p.title && !p.permalink_url) return null;
  const row = parseRow(p, p.is_album || ['album', 'ep', 'single', 'compilation'].includes(String(p.set_type || '').toLowerCase()) ? 'albums' : 'playlists');
  if (!row) return null;
  const arts = artsOf(p);
  return { ...row, id: p.id || null, thumbnail: row.thumbnail || arts[0] || null, arts };
}
// Every picture that could stand for it, best first: its own artwork (500 px, then as given), the
// mix's made-up one, then its first tracks' artwork (never an uploader's avatar, unless it's a person).
function artsOf(p) {
  const list = [p.artwork_url, p.calculated_artwork_url, ...((Array.isArray(p.tracks) ? p.tracks : []).slice(0, 4).map((t) => t && t.artwork_url))]
    .filter((u) => typeof u === 'string' && /^https:\/\//.test(u) && !/\/avatars-/.test(u));
  return [...new Set(list.flatMap((u) => [bigArt(u), u.replace(/\{size\}|%7Bsize%7D/gi, 'large')]).filter(Boolean))];
}
const uniqBy = (rows, key = (r) => r.url || r.urn) => { const seen = new Set(); return rows.filter((r) => { const k = r && key(r); if (!k || seen.has(k)) return false; seen.add(k); return true; }); };
/** Your SoundCloud home from the api-v2 answers → { sections: [{ title, kind: 'songs' | 'tiles', items }] }.
 *  j: { selections (mixed-selections), stream, history (play-history/tracks), likes (track_likes), library (me/library/all) } */
function parseHome(j = {}) {
  const sections = [];
  const coll = (x) => (x && Array.isArray(x.collection) ? x.collection : []);
  // SoundCloud's picks for you, in its own order ("Made for you", "Your stations", "More of what you like" …).
  for (const sel of coll(j.selections)) {
    const items = uniqBy(coll(sel.items).map(rowFromSet).filter(Boolean));
    if (items.length) sections.push({ title: sel.title || 'For you', kind: 'tiles', items, sub: sel.description || null });
  }
  const picks = sections.slice();
  const songs = (list, pick) => uniqBy(list.map(pick).filter(Boolean).map((t) => parseRow(t, 'songs')).filter(Boolean));
  const feed = songs(coll(j.stream), (x) => (/^track/.test(x.type || 'track') ? x.track : null)).slice(0, 30);
  if (feed.length) sections.push({ title: 'From your feed', kind: 'songs', items: feed });
  const feedSets = uniqBy(coll(j.stream).map((x) => (/^playlist/.test(x.type || '') ? rowFromSet(x.playlist) : null)).filter(Boolean));
  if (feedSets.length) sections.push({ title: 'New sets in your feed', kind: 'tiles', items: feedSets });
  const hist = songs(coll(j.history), (x) => x.track).slice(0, 30);
  if (hist.length) sections.push({ title: 'Recently played', kind: 'songs', items: hist });
  const likes = songs(coll(j.likes), (x) => x.track);
  if (likes.length) sections.push({ title: 'Your likes', kind: 'songs', items: likes });
  const lib = uniqBy(coll(j.library).map((x) => rowFromSet(x.playlist || x.system_playlist)).filter(Boolean));
  if (lib.length) sections.push({ title: 'Your playlists and albums', kind: 'tiles', items: lib });
  // The SoundCloud tab's own pages (Home, Feed, Library: src/sc-tab.js).
  // Home: SoundCloud's picks and what you played lately.
  // Feed: who posted or reposted what, newest first.
  const feedPosts = [];
  for (const x of coll(j.stream)) {
    const type = String(x.type || '');
    const repost = /repost/.test(type);
    const item = /^track/.test(type) ? (x.track ? parseRow(x.track, 'songs') : null) : /^playlist/.test(type) ? rowFromSet(x.playlist) : null;
    if (!item) continue;
    const u = x.user || (x.track || x.playlist || {}).user || {};
    feedPosts.push({ repost, at: x.created_at || null, by: { name: u.username || u.full_name || item.artist || '', url: /^https:\/\/soundcloud\.com\//.test(u.permalink_url || '') ? u.permalink_url : null, avatar: bigArt(u.avatar_url) }, item });
  }
  const isAlbum = (r) => r.type === 'albums';
  const follows = uniqBy(coll(j.followings).map((u) => parseRow(u, 'artists')).filter(Boolean));
  const tabs = {
    home: { picks, history: hist },
    feed: feedPosts.slice(0, 60),
    library: { likes, playlists: lib.filter((r) => !isAlbum(r)), albums: lib.filter(isAlbum), history: hist, following: follows },
  };
  return { sections, tabs };
}
/** A set's tracks: those that came whole, and the ids still to look up (api-v2 sends only the first few whole). */
function setTracks(set) {
  const tracks = (set && Array.isArray(set.tracks)) ? set.tracks : [];
  return { whole: tracks.filter((t) => t && t.permalink_url), missing: tracks.filter((t) => t && t.id && !t.permalink_url).map((t) => t.id) };
}

// ---------- Comments (read only; Player → Comments, when YouTube has none) ----------
// SoundCloud's comments sit at a moment in the track (timestamp, in ms). Newest first, a page at a time.
function commentsUrl(trackId, clientId, limit = 50) {
  return apiUrl(`tracks/${encodeURIComponent(trackId)}/comments`, clientId, { threaded: 0, filter_replies: 0, limit, offset: 0 });
}
// "next_href" pages (only SoundCloud's own API, with the client_id put back).
function nextCommentsUrl(href, clientId) {
  let u;
  try { u = new URL(String(href)); } catch { return null; }
  if (u.protocol !== 'https:' || u.hostname !== 'api-v2.soundcloud.com' || !/^\/tracks\/\d+\/comments$/.test(u.pathname)) return null;
  u.searchParams.set('client_id', clientId);
  return u.toString();
}
function ago(when, now = Date.now()) {
  const t = Date.parse(String(when || '').replace(/^(\d{4})\/(\d\d)\/(\d\d) /, '$1-$2-$3T').replace(/ ([+-]\d{4})$/, '$1'));
  if (!Number.isFinite(t)) return '';
  const s = Math.max(0, (now - t) / 1000);
  for (const [n, w] of [[31536000, 'year'], [2592000, 'month'], [604800, 'week'], [86400, 'day'], [3600, 'hour'], [60, 'minute']]) {
    if (s >= n) { const k = Math.floor(s / n); return `${k} ${w}${k === 1 ? '' : 's'} ago`; }
  }
  return 'just now';
}
// → { comments: [{ id, author, avatar, channelUrl, text, time, at (s into the track), likes, replies }], next }
function parseComments(json, now = Date.now()) {
  const comments = ((json && json.collection) || []).filter((c) => c && c.body).map((c) => ({
    id: String(c.id || ''),
    author: (c.user && (c.user.username || c.user.full_name)) || '',
    avatar: c.user && c.user.avatar_url ? String(c.user.avatar_url).replace(/-large\./, '-t200x200.') : null,
    channelUrl: (c.user && c.user.permalink_url) || null,
    text: String(c.body),
    time: ago(c.created_at, now),
    at: Number.isFinite(Number(c.timestamp)) && c.timestamp != null ? Math.round(Number(c.timestamp) / 1000) : null,
    likes: '', replies: 0, repliesToken: null, pinned: false, creator: false, hearted: false,
  }));
  return { comments, next: (json && json.next_href) ? `sc:${json.next_href}` : null };
}

module.exports = { commentsUrl, nextCommentsUrl, parseComments, ago, apiUrl, rowFromSet, artsOf, parseHome, setTracks, ENDPOINTS, scriptUrls, clientIdFrom, searchUrl, bigArt, parseRow, parseSearch,
  resolveUrl, ARTIST_SECTIONS, userSectionUrl, isProfileUrl, parseArtist, followers };
