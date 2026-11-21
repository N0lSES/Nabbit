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

// "…-large.jpg" (100 px) → "…-t500x500.jpg".
const bigArt = (u) => (typeof u === 'string' && /^https:\/\//.test(u) ? u.replace(/-(large|t\d+x\d+|crop|badge|small|tiny|mini)\.(jpg|png)(\?.*)?$/i, '-t500x500.$2') : null);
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
      album: meta.album_title || null,
      albumUrl: null,
      year: yearOf(item.release_date, item.display_date, item.created_at),
      duration: Math.round((item.full_duration || item.duration || 0) / 1000) || null,
      // A track without artwork shows the uploader's picture on SoundCloud too.
      thumbnail: bigArt(item.artwork_url) || bigArt(item.user && item.user.avatar_url),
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

module.exports = { ENDPOINTS, scriptUrls, clientIdFrom, searchUrl, bigArt, parseRow, parseSearch,
  resolveUrl, ARTIST_SECTIONS, userSectionUrl, isProfileUrl, parseArtist, followers };
