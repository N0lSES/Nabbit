// YouTube Music search with full details (title, artists, album, year, duration, artwork).
// yt-dlp's search listing only carries each result's link (and a title for songs), so Nabbit asks
// YouTube Music's search endpoint directly, the same request yt-dlp makes (client "WEB_REMIX").
// The parser doesn't rely on exact positions in the response: it finds every result row and reads
// fields from the links' page types (artist / album) and the text patterns (duration, year).

const CLIENT = { clientName: 'WEB_REMIX', clientVersion: '1.20260707.12.00', clientNameId: '67' };
// Search filters (the "params" yt-dlp uses for each YouTube Music search section).
const PARAMS = {
  songs: 'EgWKAQIIAWoKEAoQAxAEEAkQBQ==',
  albums: 'EgWKAQIYAWoKEAoQAxAEEAkQBQ==',
  playlists: 'EgeKAQQoAEABagoQChADEAQQCRAF',
  artists: 'EgWKAQIgAWoKEAoQAxAEEAkQBQ==',
};

function searchRequest(query, type = 'songs') {
  return {
    url: 'https://music.youtube.com/youtubei/v1/search?prettyPrint=false',
    init: {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-YouTube-Client-Name': CLIENT.clientNameId,
        'X-YouTube-Client-Version': CLIENT.clientVersion,
        Origin: 'https://music.youtube.com',
        Referer: 'https://music.youtube.com/',
      },
      body: JSON.stringify({
        context: { client: { clientName: CLIENT.clientName, clientVersion: CLIENT.clientVersion, hl: 'en', gl: 'US' } },
        query: String(query).trim().slice(0, 200),
        params: PARAMS[type] || PARAMS.songs,
      }),
    },
  };
}

// Every musicResponsiveListItemRenderer anywhere in the response, in order.
function findRows(node, out = []) {
  if (Array.isArray(node)) {
    for (const x of node) findRows(x, out);
  } else if (node && typeof node === 'object') {
    if (node.musicResponsiveListItemRenderer) out.push(node.musicResponsiveListItemRenderer);
    for (const k of Object.keys(node)) if (k !== 'musicResponsiveListItemRenderer') findRows(node[k], out);
  }
  return out;
}

const runsOf = (col) => (col && col.musicResponsiveListItemFlexColumnRenderer && col.musicResponsiveListItemFlexColumnRenderer.text
  && col.musicResponsiveListItemFlexColumnRenderer.text.runs) || [];
const pageType = (run) => {
  const ep = run && run.navigationEndpoint && run.navigationEndpoint.browseEndpoint;
  return ep && ep.browseEndpointContextSupportedConfigs && ep.browseEndpointContextSupportedConfigs.browseEndpointContextMusicConfig
    && ep.browseEndpointContextSupportedConfigs.browseEndpointContextMusicConfig.pageType;
};
const isSeparator = (t) => /^\s*[•·|&,]\s*$/.test(t) || !String(t).trim();
const KIND_LABELS = ['song', 'video', 'album', 'single', 'ep', 'playlist', 'episode', 'podcast', 'artist', 'profile'];

// An artist's page link (channel ids start "UC"; other artist pages are /browse/<id>).
const artistUrl = (id) => (/^UC[\w-]{22}$/.test(id) ? `https://music.youtube.com/channel/${id}` : `https://music.youtube.com/browse/${id}`);
// The browse id in an artist link, or null.
function artistId(url) {
  const m = /^https:\/\/music\.youtube\.com\/(?:channel|browse)\/([\w-]{10,64})(?:[/?#]|$)/.exec(String(url || ''));
  return m ? m[1] : null;
}

function toSeconds(text) {
  if (!/^\d{1,2}(:\d{2}){1,2}$/.test(text)) return null;
  return text.split(':').reduce((acc, v) => acc * 60 + Number(v), 0);
}

// Bigger artwork: Google image URLs carry a size suffix (=w60-h60-…); YouTube thumbnails are fine as they are.
function bigArt(url) {
  if (!url) return null;
  if (/googleusercontent\.com|ggpht\.com/.test(url)) return url.replace(/=w\d+-h\d+[^&?#]*$/, '=w544-h544-l90-rj');
  return url;
}

function parseRow(r, type) {
  const cols = r.flexColumns || [];
  const title = runsOf(cols[0]).map((x) => x.text).join('').trim();
  const meta = cols.slice(1).flatMap(runsOf);
  const artists = [];
  let album = null;
  let albumUrl = null; // the album's page (opens in Nabbit's album view)
  let duration = null;
  let year = null;
  let kind = null;
  let tracks = null;
  let subs = null; // "1.2M subscribers" (artist rows)
  const plain = []; // unlinked text, e.g. "Various Artists" or an uploader name
  const artistLinks = []; // [{ name, url }] for artists that have a page
  meta.forEach((run, i) => {
    const t = String(run.text || '').trim();
    const pt = pageType(run);
    if (pt === 'MUSIC_PAGE_TYPE_ARTIST' || pt === 'MUSIC_PAGE_TYPE_USER_CHANNEL') {
      artists.push(t);
      const id = run.navigationEndpoint.browseEndpoint.browseId;
      if (id && !artistLinks.some((a) => a.name === t)) {
        artistLinks.push({ name: t, url: artistUrl(id) });
      }
    }
    else if (pt === 'MUSIC_PAGE_TYPE_ALBUM') {
      album = t;
      const id = run.navigationEndpoint.browseEndpoint.browseId;
      if (id) albumUrl = `https://music.youtube.com/browse/${id}`;
    }
    else if (toSeconds(t) != null) duration = toSeconds(t);
    else if (/^\d{4}$/.test(t)) year = t;
    else if (/^[\d,.]+\s*(songs?|tracks?)$/i.test(t)) tracks = parseInt(t.replace(/[^\d]/g, ''), 10);
    else if (i === 0 && KIND_LABELS.includes(t.toLowerCase())) kind = t;
    else if (/\b(subscribers?|monthly audience|monthly listeners)$/i.test(t)) subs = t;
    else if (!pt && !isSeparator(t) && !/\b(views?|plays?|likes?)$/i.test(t)) plain.push(t);
  });
  if (!artists.length && plain.length) artists.push(plain[0]);
  const thumbs = (r.thumbnail && r.thumbnail.musicThumbnailRenderer && r.thumbnail.musicThumbnailRenderer.thumbnail
    && r.thumbnail.musicThumbnailRenderer.thumbnail.thumbnails) || [];
  const videoId = (r.playlistItemData && r.playlistItemData.videoId)
    || (r.overlay && JSON.stringify(r.overlay).match(/"videoId":"([\w-]{11})"/)?.[1]) || null;
  const browseId = r.navigationEndpoint && r.navigationEndpoint.browseEndpoint && r.navigationEndpoint.browseEndpoint.browseId;
  let url = null;
  if (type === 'artists' && browseId) {
    if (!title) return null;
    return {
      type, kind: 'Artist', title, artist: title, subs, url: artistUrl(browseId),
      thumbnail: bigArt(thumbs.length ? thumbs[thumbs.length - 1].url : null),
    };
  }
  if (type === 'songs' && videoId) url = `https://music.youtube.com/watch?v=${videoId}`;
  else if (browseId && /^VL/.test(browseId)) url = `https://music.youtube.com/playlist?list=${browseId.slice(2)}`;
  else if (browseId) url = `https://music.youtube.com/browse/${browseId}`;
  else if (videoId) url = `https://music.youtube.com/watch?v=${videoId}`;
  if (!url || !title) return null;
  return {
    type,
    kind: kind || (type === 'albums' ? 'Album' : type === 'playlists' ? 'Playlist' : 'Song'),
    title,
    artist: artists.length ? [...new Set(artists)].join(', ') : null,
    artistLinks,
    album,
    albumUrl,
    year,
    tracks,
    duration,
    thumbnail: bigArt(thumbs.length ? thumbs[thumbs.length - 1].url : null)
      || (videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : null),
    url,
  };
}

function parseSearch(json, type) {
  return findRows(json).map((r) => parseRow(r, type)).filter(Boolean);
}

// ---------- Artist pages ----------
// The same "browse" request YouTube Music's own web app makes to open an artist's page.
function browseRequest(browseId) {
  const req = searchRequest('', 'songs');
  const body = JSON.parse(req.init.body);
  delete body.query; delete body.params;
  body.browseId = String(browseId);
  return { url: 'https://music.youtube.com/youtubei/v1/browse?prettyPrint=false', init: { ...req.init, body: JSON.stringify(body) } };
}

const textOf = (t) => (t && (t.simpleText || (t.runs || []).map((r) => r.text).join(''))) || '';
const lastThumb = (o) => {
  const list = (o && o.musicThumbnailRenderer && o.musicThumbnailRenderer.thumbnail && o.musicThumbnailRenderer.thumbnail.thumbnails)
    || (o && o.croppedSquareThumbnailRenderer && o.croppedSquareThumbnailRenderer.thumbnail && o.croppedSquareThumbnailRenderer.thumbnail.thumbnails) || [];
  return list.length ? list[list.length - 1].url : null;
};
// First value found under any of these keys, anywhere below node.
function findKey(node, keys, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 12) return undefined;
  for (const k of keys) if (node[k] !== undefined) return node[k];
  for (const v of Object.values(node)) {
    const f = findKey(v, keys, depth + 1);
    if (f !== undefined) return f;
  }
  return undefined;
}
function findAll(node, key, out = [], depth = 0) {
  if (!node || typeof node !== 'object' || depth > 14) return out;
  if (Array.isArray(node)) { for (const x of node) findAll(x, key, out, depth + 1); return out; }
  if (node[key]) out.push(node[key]);
  for (const [k, v] of Object.entries(node)) if (k !== key) findAll(v, key, out, depth + 1);
  return out;
}

// A tile in a carousel (album, single, video, playlist or artist).
function parseTile(t) {
  const title = textOf(t.title).trim();
  const nav = t.navigationEndpoint || ((t.title && t.title.runs && t.title.runs[0]) || {}).navigationEndpoint || {};
  const browse = nav.browseEndpoint;
  const watch = nav.watchEndpoint;
  const pt = browse && browse.browseEndpointContextSupportedConfigs && browse.browseEndpointContextSupportedConfigs.browseEndpointContextMusicConfig
    && browse.browseEndpointContextSupportedConfigs.browseEndpointContextMusicConfig.pageType;
  const sub = (t.subtitle && t.subtitle.runs) || [];
  const words = sub.map((r) => String(r.text || '').trim()).filter((x) => x && !isSeparator(x));
  const kindWord = words.find((w) => KIND_LABELS.includes(w.toLowerCase()));
  const year = words.find((w) => /^\d{4}$/.test(w)) || null;
  const thumbnail = bigArt(lastThumb(t.thumbnailRenderer));
  if (!title) return null;
  if (browse && (pt === 'MUSIC_PAGE_TYPE_ARTIST' || pt === 'MUSIC_PAGE_TYPE_USER_CHANNEL')) {
    return { type: 'artists', kind: 'Artist', title, artist: title, subs: words.find((w) => /subscribers?|monthly/i.test(w)) || null, url: artistUrl(browse.browseId), thumbnail };
  }
  let url = null;
  let type = 'albums';
  if (browse && /^VL/.test(browse.browseId)) { url = `https://music.youtube.com/playlist?list=${browse.browseId.slice(2)}`; type = 'playlists'; }
  else if (browse && browse.browseId) url = `https://music.youtube.com/browse/${browse.browseId}`;
  else if (watch && watch.videoId) { url = `https://music.youtube.com/watch?v=${watch.videoId}`; type = 'songs'; }
  if (!url) return null;
  const artists = sub.filter((r) => /ARTIST|USER_CHANNEL/.test(pageType(r) || '')).map((r) => ({ name: r.text, url: artistUrl(r.navigationEndpoint.browseEndpoint.browseId) }));
  return {
    type,
    kind: kindWord || (type === 'playlists' ? 'Playlist' : type === 'songs' ? (pt ? 'Song' : 'Video') : 'Album'),
    title,
    artist: artists.length ? artists.map((a) => a.name).join(', ') : null,
    artistLinks: artists,
    year,
    note: words.filter((w) => w !== kindWord && w !== year && !artists.some((a) => a.name === w)).join(' · ') || null,
    thumbnail,
    url,
  };
}

/**
 * An artist page → { name, subs, description, thumbnail, sections: [{ title, kind: 'songs'|'tiles', items }] }.
 * Songs are search-style rows; tiles are albums / singles / videos / playlists / artists.
 */
function parseArtist(json) {
  const header = (json && json.header && Object.values(json.header)[0]) || {};
  const name = textOf(header.title).trim();
  const subs = textOf(findKey(header, ['longSubscriberCountText', 'subscriberCountText'])) || null;
  const monthly = textOf(header.monthlyListenerCount) || null;
  const desc = textOf(header.description) || textOf((findAll(json, 'musicDescriptionShelfRenderer')[0] || {}).description) || null;
  const thumbnail = bigArt(lastThumb(header.thumbnail || header.foregroundThumbnail));
  const sections = [];
  const shelves = findAll(json && json.contents, 'musicShelfRenderer');
  for (const shelf of shelves) {
    const items = (shelf.contents || []).map((c) => c.musicResponsiveListItemRenderer && parseRow(c.musicResponsiveListItemRenderer, 'songs')).filter(Boolean);
    if (items.length) sections.push({ title: textOf(shelf.title) || 'Songs', kind: 'songs', items });
  }
  for (const car of findAll(json && json.contents, 'musicCarouselShelfRenderer')) {
    const head = car.header && (car.header.musicCarouselShelfBasicHeaderRenderer || Object.values(car.header)[0]);
    const title = textOf(head && head.title);
    const rows = (car.contents || []).filter((c) => c.musicResponsiveListItemRenderer).map((c) => parseRow(c.musicResponsiveListItemRenderer, 'songs')).filter(Boolean);
    const tiles = (car.contents || []).filter((c) => c.musicTwoRowItemRenderer).map((c) => parseTile(c.musicTwoRowItemRenderer)).filter(Boolean);
    if (rows.length) sections.push({ title: title || 'Songs', kind: 'songs', items: rows });
    if (tiles.length) sections.push({ title: title || 'More', kind: 'tiles', items: tiles });
  }
  return { provider: 'ytmusic', name, subs: [subs, monthly].filter(Boolean).join(' · ') || null, description: desc ? desc.trim() : null, thumbnail, sections };
}

module.exports = { searchRequest, parseSearch, bigArt, PARAMS, CLIENT, browseRequest, parseArtist, parseTile, artistId, artistUrl };
