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

// lang: { hl, gl } to search as someone in that language would (Japanese titles in Japanese).
function searchRequest(query, type = 'songs', lang = null) {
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
        context: { client: { clientName: CLIENT.clientName, clientVersion: CLIENT.clientVersion, hl: (lang && lang.hl) || 'en', gl: (lang && lang.gl) || 'US' } },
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

// Marked explicit on YouTube Music (its "E" badge beside the title or under it).
// (looked for anywhere in the row: where it sits differs between search, playlists, albums and homes)
const explicitOf = (r) => { try { return !!r && /MUSIC_EXPLICIT_BADGE|"label":"Explicit"/.test(JSON.stringify(r)); } catch { return false; } };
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
    ...(explicitOf(r) ? { explicit: true } : {}),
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
    ...(explicitOf(t) ? { explicit: true } : {}),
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
  const sections = parseSections(json);
  return { provider: 'ytmusic', name, subs: [subs, monthly].filter(Boolean).join(' · ') || null, description: desc ? desc.trim() : null, thumbnail, sections };
}
// A browse page's shelves (song rows) and carousels / grids (rows or tiles) → sections, in order.
function parseSections(json) {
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
  for (const grid of findAll(json && json.contents, 'gridRenderer')) {
    const tiles = (grid.items || []).filter((c) => c.musicTwoRowItemRenderer).map((c) => parseTile(c.musicTwoRowItemRenderer)).filter(Boolean);
    const head = grid.header && Object.values(grid.header)[0];
    if (tiles.length) sections.push({ title: textOf(head && head.title) || 'Playlists', kind: 'tiles', items: tiles });
  }
  return sections;
}

// ---------- Your account (Player → YouTube Music home) ----------
// Signed-in requests: the cookies of your sign-in (in Nabbit's sign-in window's storage) and the
// "SAPISIDHASH" YouTube's own web app sends with them: SHA-1 of "<time> <SAPISID> <origin>".
const ORIGIN = 'https://music.youtube.com';
// A song's details (the player request, as the web app makes it): what kind of upload it is.
function playerRequest(videoId) {
  const req = browseRequest('x');
  const body = JSON.parse(req.init.body);
  delete body.browseId;
  body.videoId = String(videoId);
  return { url: 'https://music.youtube.com/youtubei/v1/player?prettyPrint=false', init: { ...req.init, body: JSON.stringify(body) } };
}
// ---------- Songs by id (Google Takeout gives only ids) ----------
// YouTube Music's own "get_queue": the songs for up to 50 ids at once, as its queue shows them.
function queueRequest(videoIds) {
  const req = browseRequest('x');
  const body = JSON.parse(req.init.body);
  delete body.browseId;
  body.videoIds = (Array.isArray(videoIds) ? videoIds : []).filter((x) => /^[\w-]{11}$/.test(x)).slice(0, 50);
  return { url: 'https://music.youtube.com/youtubei/v1/music/get_queue?prettyPrint=false', init: { ...req.init, body: JSON.stringify(body) } };
}
/** get_queue's answer → Map(videoId → { title, artist, artistLinks, album, albumUrl, duration, thumbnail }). */
function parseQueue(json) {
  const out = new Map();
  for (const q of (json && json.queueDatas) || []) {
    const c = q && q.content;
    const r = c && (c.playlistPanelVideoRenderer || (c.playlistPanelVideoWrapperRenderer && c.playlistPanelVideoWrapperRenderer.primaryRenderer && c.playlistPanelVideoWrapperRenderer.primaryRenderer.playlistPanelVideoRenderer));
    if (!r || !/^[\w-]{11}$/.test(r.videoId || '')) continue;
    const runs = (r.longBylineText && r.longBylineText.runs) || (r.shortBylineText && r.shortBylineText.runs) || [];
    const artistLinks = [];
    let album = null, albumUrl = null;
    for (const run of runs) {
      const pt = pageType(run);
      const id = run.navigationEndpoint && run.navigationEndpoint.browseEndpoint && run.navigationEndpoint.browseEndpoint.browseId;
      if ((pt === 'MUSIC_PAGE_TYPE_ARTIST' || pt === 'MUSIC_PAGE_TYPE_USER_CHANNEL') && id) artistLinks.push({ name: String(run.text || '').trim(), url: artistUrl(id) });
      else if (pt === 'MUSIC_PAGE_TYPE_ALBUM' && id) { album = String(run.text || '').trim(); albumUrl = `https://music.youtube.com/browse/${id}`; }
    }
    // No linked artist: the first words before " • ".
    const plain = runs.map((x) => x.text).join('').split(' • ')[0].trim();
    const thumbs = (r.thumbnail && r.thumbnail.thumbnails) || [];
    out.set(r.videoId, {
      title: textOf(r.title).trim(), artist: artistLinks.length ? artistLinks.map((a) => a.name).join(', ') : plain || null, artistLinks, album, albumUrl,
      duration: toSeconds(textOf(r.lengthText)) || null, thumbnail: bigArt(thumbs.length ? thumbs[thumbs.length - 1].url : null),
      ...(explicitOf(r) ? { explicit: true } : {}),
    });
  }
  return out;
}
/** → { video (a music video or someone's upload, not the album track), type, title, artist, duration } or null. */
function parsePlayer(json) {
  const d = json && json.videoDetails;
  if (!d) return null;
  const type = String(d.musicVideoType || '');
  return { type, video: /_(OMV|UGC|OFFICIAL_SOURCE_MUSIC|PODCAST_EPISODE)$/.test(type) && !/_ATV$/.test(type), title: d.title || '', artist: String(d.author || '').replace(/\s*-\s*Topic$/i, '').replace(/VEVO$/i, '').trim(), duration: Number(d.lengthSeconds) || 0 };
}
// The signed-in header, as the web app sends it: SAPISIDHASH, plus the 1P and 3P hashes when those
// cookies are there (keys: a SAPISID string, or { sapisid, p1, p3 }).
function authHeaders(keys, now = Date.now()) {
  const k = typeof keys === 'string' ? { sapisid: keys } : (keys || {});
  const ts = Math.floor(now / 1000);
  const h = (v) => `${ts}_${require('crypto').createHash('sha1').update(`${ts} ${v} ${ORIGIN}`).digest('hex')}`;
  const parts = [`SAPISIDHASH ${h(k.sapisid || k.p3 || k.p1)}`];
  if (k.p1) parts.push(`SAPISID1PHASH ${h(k.p1)}`);
  if (k.p3) parts.push(`SAPISID3PHASH ${h(k.p3)}`);
  return { Authorization: parts.join(' '), 'X-Goog-AuthUser': '0', 'X-Origin': ORIGIN };
}
// Whether YouTube answered as signed in: its responses say so (responseContext → logged_in 1 / 0).
// null when the answer doesn't say.
function loggedIn(json) {
  for (const s of (json && json.responseContext && json.responseContext.serviceTrackingParams) || []) {
    for (const p of s.params || []) if (p.key === 'logged_in') return p.value === '1';
  }
  return null;
}
// Who's signed in (the account menu, as the web app asks).
function accountMenuRequest() {
  const req = browseRequest('x');
  const body = JSON.parse(req.init.body);
  delete body.browseId;
  return { url: 'https://music.youtube.com/youtubei/v1/account/account_menu?prettyPrint=false', init: { ...req.init, body: JSON.stringify(body) } };
}
function parseAccount(json) {
  const h = findKey(json, ['activeAccountHeaderRenderer']);
  if (!h) return null;
  return { name: textOf(h.accountName).trim() || null, avatar: (() => { const l = (h.accountPhoto && h.accountPhoto.thumbnails) || []; return l.length ? l[l.length - 1].url : null; })() };
}
const uniqRows = (rows) => { const seen = new Set(); return rows.filter((r) => r && r.url && !seen.has(r.url) && seen.add(r.url)); };
/** Your home from the browse pages → { sections }: YouTube Music's own home shelves (Quick picks,
 *  Listen again, Mixed for you …), then recently played, liked songs and your playlists. */
function parseHome({ home, history, liked, playlists } = {}) {
  const sections = home ? parseSections(home) : [];
  const songs = (j) => uniqRows(j ? parseSearch(j, 'songs') : []);
  const hist = songs(history).slice(0, 30);
  if (hist.length) sections.push({ title: 'Recently played', kind: 'songs', items: hist });
  const likes = songs(liked);
  if (likes.length) sections.push({ title: 'Liked songs', kind: 'songs', items: likes });
  const mine = uniqRows(playlists ? findAll(playlists.contents || playlists, 'musicTwoRowItemRenderer').map(parseTile).filter(Boolean) : []);
  if (mine.length) sections.push({ title: 'Your playlists', kind: 'tiles', items: mine });
  return { sections };
}
// A playlist's or album's page id from its link (playlist?list=X → VLX; browse/MPREb… as it is).
function browseIdOf(url) {
  const u = String(url || '');
  const list = /[?&]list=([\w-]+)/.exec(u);
  if (list) return `VL${list[1]}`;
  const b = /\/browse\/([\w-]+)/.exec(u);
  return b ? b[1] : null;
}
// A playlist's songs come 100 at a time: the rest is asked for with a continuation token, at the end
// of the playlist's own shelf (not the page's: that one loads "Suggestions" and the like).
function setContinuation(json) {
  // The "load more" item at the end of the list. Its token sits in continuationCommand, which YouTube
  // has moved about (straight in the endpoint, in a button, or inside a commandExecutorCommand's list).
  const tokenOf = (items) => {
    const c = (items || []).map((x) => x && x.continuationItemRenderer).find(Boolean);
    if (!c) return null;
    const cmd = findKey(c, ['continuationCommand']);
    if (cmd && cmd.token) return cmd.token;
    const nd = findKey(c, ['nextContinuationData']);
    return (nd && nd.continuation) || null;
  };
  const shelf = findKey(json, ['musicPlaylistShelfRenderer', 'musicPlaylistShelfContinuation']);
  if (shelf) {
    const t = tokenOf(shelf.contents);
    if (t) return t;
    const old = (shelf.continuations || []).map((c) => c && c.nextContinuationData && c.nextContinuationData.continuation).find(Boolean);
    if (old) return old;
  }
  for (const a of (json && json.onResponseReceivedActions) || []) {
    const t = tokenOf(a && a.appendContinuationItemsAction && a.appendContinuationItemsAction.continuationItems);
    if (t) return t;
  }
  return null;
}
/** The next part of a playlist. legacy: the older form (the token in the address). */
function continuationRequest(token, legacy = false) {
  const req = browseRequest('x');
  const body = JSON.parse(req.init.body);
  delete body.browseId;
  if (legacy) {
    const t = encodeURIComponent(token);
    return { url: `https://music.youtube.com/youtubei/v1/browse?ctoken=${t}&continuation=${t}&type=next&prettyPrint=false`, init: { ...req.init, body: JSON.stringify(body) } };
  }
  body.continuation = String(token);
  return { url: req.url, init: { ...req.init, body: JSON.stringify(body) } };
}
// The songs in one page of a playlist: from its own shelf when there is one (not the suggestions under it).
function setRows(json) {
  const shelf = findKey(json, ['musicPlaylistShelfRenderer', 'musicPlaylistShelfContinuation']);
  const actions = ((json && json.onResponseReceivedActions) || []).map((a) => a && a.appendContinuationItemsAction).filter(Boolean);
  const from = shelf || (actions.length ? actions : json);
  return parseSearch(from, 'songs');
}
/** How many songs a playlist's page says it has ("250 songs • 15+ hours"), or null. */
function setCount(json) {
  const head = findKey(json, ['musicResponsiveHeaderRenderer', 'musicDetailHeaderRenderer']) || {};
  const text = [textOf(head.secondSubtitle), textOf(head.subtitle)].join(' ');
  const m = /([\d.,\s]+)\s*(songs|tracks|videos|titres|canciones|lieder|brani|músicas)\b/i.exec(text);
  const n = m ? Number(m[1].replace(/[^\d]/g, '')) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
}
/** A playlist's / album's page → its songs, filling an album's artist and picture from its header.
 *  more: the songs of the pages after it (continuations), filled the same way. */
function parseSetPage(json, more = []) {
  const rows = uniqRows([...setRows(json), ...more.flatMap(setRows)]);
  const head = findKey(json, ['musicResponsiveHeaderRenderer', 'musicDetailHeaderRenderer']) || {};
  const artist = textOf(head.straplineTextOne) || null;
  const pic = bigArt(lastThumb(head.thumbnail && (head.thumbnail.musicThumbnailRenderer ? head.thumbnail : head.thumbnail)));
  const album = textOf(head.title) || null;
  const isAlbum = /MPREb_/.test(JSON.stringify(head).slice(0, 4000)) || /\b(Album|Single|EP)\b/.test(textOf(head.subtitle));
  return rows.map((r) => ({ ...r, artist: r.artist || artist, thumbnail: r.thumbnail || pic, album: r.album || (isAlbum ? album : null) }));
}

// ---------- Related (the player's "Related" tab, as the web app shows it) ----------
// The "next" request (what plays after a song): its tabs hold the Related page's browse id (MPTRt_…).
function nextRequest(videoId) {
  const req = browseRequest('x');
  const body = JSON.parse(req.init.body);
  delete body.browseId;
  Object.assign(body, { videoId: String(videoId), isAudioOnly: true, enablePersistentPlaylistPanel: true, tunerSettingValue: 'AUTOMIX_SETTING_NORMAL' });
  return { url: 'https://music.youtube.com/youtubei/v1/next?prettyPrint=false', init: { ...req.init, body: JSON.stringify(body) } };
}
// ---------- Song radio ----------
// YouTube Music's radio from a song (what it plays on after it: "RDAMVM" + its id), as the watch page's
// up-next list.
function radioRequest(videoId) {
  const req = nextRequest(videoId);
  const body = JSON.parse(req.init.body);
  Object.assign(body, { playlistId: `RDAMVM${videoId}`, params: 'wAEB' });
  return { url: req.url, init: { ...req.init, body: JSON.stringify(body) } };
}
/** The radio's answer → [{ url, title, artist, artistLinks, album, albumUrl, duration, thumbnail }] in
 *  order, the song it was started from left out. */
function parseRadio(json, seedId = '') {
  const datas = [];
  for (const panel of findAll(json, 'playlistPanelRenderer')) for (const c of panel.contents || []) datas.push({ content: c });
  const songs = parseQueue({ queueDatas: datas });
  const out = [];
  for (const [id, x] of songs) if (id !== seedId) out.push({ url: `https://music.youtube.com/watch?v=${id}`, ...x });
  return out;
}
function relatedBrowseId(json) {
  for (const tab of findAll(json, 'tabRenderer')) {
    const id = tab.endpoint && tab.endpoint.browseEndpoint && tab.endpoint.browseEndpoint.browseId;
    if (id && /^MPTRt_/.test(id)) return id;
  }
  return null;
}
/** The Related page → sections in its own order: { title, kind: 'songs' | 'tiles' | 'about', items | text }
 *  ("You might also like", "Recommended playlists", "Other performances", "Similar artists",
 *  "More from …", "About the artist"). */
function parseRelated(json) {
  const out = [];
  const list = findAll(json && json.contents, 'sectionListRenderer')[0];
  for (const c of (list && list.contents) || []) {
    const car = c.musicCarouselShelfRenderer;
    if (car) {
      const head = car.header && (car.header.musicCarouselShelfBasicHeaderRenderer || Object.values(car.header)[0]);
      const title = textOf(head && head.title).trim();
      const rows = (car.contents || []).filter((x) => x.musicResponsiveListItemRenderer).map((x) => parseRow(x.musicResponsiveListItemRenderer, 'songs')).filter(Boolean);
      const tiles = (car.contents || []).filter((x) => x.musicTwoRowItemRenderer).map((x) => parseTile(x.musicTwoRowItemRenderer)).filter(Boolean);
      if (rows.length) out.push({ title: title || 'You might also like', kind: 'songs', items: rows });
      if (tiles.length) out.push({ title: title || 'More', kind: 'tiles', items: tiles });
      continue;
    }
    const d = c.musicDescriptionShelfRenderer;
    if (d) {
      const text = textOf(d.description).trim();
      if (text) out.push({ title: textOf(d.header).trim() || 'About the artist', kind: 'about', text, subtitle: textOf(d.subheader).trim() || null });
    }
  }
  return out;
}

module.exports = { radioRequest, parseRadio, queueRequest, parseQueue, searchRequest, parseSearch, bigArt, PARAMS, CLIENT, browseRequest, parseArtist, parseTile, artistId, artistUrl, nextRequest, relatedBrowseId, parseRelated,
  parseSections, authHeaders, loggedIn, accountMenuRequest, playerRequest, parsePlayer, parseAccount, parseHome, browseIdOf, parseSetPage, setContinuation, continuationRequest, setCount };
