// DRM-protected music services (Spotify, Apple Music, TIDAL, Deezer, Amazon Music, Qobuz…): yt-dlp
// refuses them and Nabbit never tries to get around DRM. Instead it reads what the link is (song,
// album or playlist: titles, artists, lengths) from the service's public page or API, and main.js finds
// the same music on YouTube Music. Pure parsing here; main.js does the fetching.

const SITES = [
  [/(^|\.)spotify\.com$/i, 'Spotify'],
  [/(^|\.)(music|itunes)\.apple\.com$/i, 'Apple Music'],
  [/(^|\.)tidal\.com$/i, 'TIDAL'],
  [/(^|\.)deezer\.(com|page\.link)$/i, 'Deezer'],
  [/(^|\.)music\.amazon\.[a-z.]+$/i, 'Amazon Music'],
  [/(^|\.)qobuz\.com$/i, 'Qobuz'],
  [/(^|\.)napster\.com$/i, 'Napster'],
  [/(^|\.)pandora\.com$/i, 'Pandora'],
  [/(^|\.)music\.yandex\.[a-z]+$/i, 'Yandex Music'],
];
function siteName(url) {
  let host = '';
  try { host = new URL(url).hostname; } catch { return null; }
  const hit = SITES.find(([re]) => re.test(host));
  return hit ? hit[1] : null;
}
/** What a link points at, from its address: 'track' | 'album' | 'playlist' | null. */
function kindFromUrl(url) {
  const u = String(url);
  if (/[?&]i=\d+/.test(u) || /\/(track|song)s?\//i.test(u)) return 'track';
  if (/\/album\//i.test(u)) return 'album';
  if (/\/playlist\//i.test(u)) return 'playlist';
  return null;
}
const decode = (s) => String(s || '').replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
// ISO 8601 "PT3M15S" / "P0DT0H3M15S" → seconds
function isoSeconds(s) {
  const m = /^P(?:\d+D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/i.exec(String(s || '').trim());
  return m ? Math.round((Number(m[1]) || 0) * 3600 + (Number(m[2]) || 0) * 60 + (Number(m[3]) || 0)) || null : null;
}
const names = (x) => (Array.isArray(x) ? x : x ? [x] : []).map((a) => (typeof a === 'string' ? a : a && a.name)).filter(Boolean);

/**
 * → { kind: 'track' | 'album' | 'playlist', title, artist, duration?, thumbnail?, tracks?: [{ title, artist, duration }] }
 */
function parseSpotify(html, type) {
  const m = /<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/.exec(html);
  if (!m) throw new Error("Couldn't read the Spotify page.");
  const e = (((((JSON.parse(m[1]).props || {}).pageProps || {}).state || {}).data) || {}).entity;
  if (!e) throw new Error("Couldn't read the Spotify page.");
  const artistOf = (x) => names(x.artists).join(', ') || x.subtitle || '';
  const img = (e.visualIdentity && e.visualIdentity.image && e.visualIdentity.image[0] && e.visualIdentity.image[0].url)
    || (e.coverArt && e.coverArt.sources && e.coverArt.sources[0] && e.coverArt.sources[0].url) || null;
  const tracks = (e.trackList || []).map((t) => {
    const id = (/^spotify:track:([A-Za-z0-9]+)$/.exec(t.uri || '') || [])[1];
    return { title: t.title || t.name, artist: (t.subtitle || artistOf(t)).split(/,\s*/)[0], artists: String(t.subtitle || artistOf(t) || ''), duration: t.duration ? Math.round(t.duration / 1000) : null, ...(id ? { id } : {}) };
  });
  if (type === 'track') return { kind: 'track', title: e.name || e.title, artist: artistOf(e).split(/,\s*/)[0], duration: e.duration ? Math.round(e.duration / 1000) : null, thumbnail: img };
  return { kind: type === 'album' ? 'album' : 'playlist', title: e.name || e.title, artist: type === 'album' ? artistOf(e).split(/,\s*/)[0] : '', thumbnail: img, tracks };
}

/** Deezer's public API (api.deezer.com/<type>/<id>). */
function parseDeezer(json, type) {
  if (json && json.error) throw new Error(json.error.message || 'Deezer doesn\'t have that.');
  if (type === 'track') return { kind: 'track', title: json.title, artist: json.artist && json.artist.name, duration: json.duration || null, thumbnail: json.album && json.album.cover_xl };
  const tracks = ((json.tracks && json.tracks.data) || []).map((t) => ({ title: t.title, artist: t.artist && t.artist.name, duration: t.duration || null }));
  return { kind: type === 'album' ? 'album' : 'playlist', title: json.title, artist: type === 'album' ? json.artist && json.artist.name : '',
    thumbnail: json.cover_xl || json.picture_xl || null, tracks };
}

/**
 * Any other service's page: schema.org JSON-LD (Apple Music has it), then Open Graph tags
 * ("Song by Artist", music:musician, music:duration).
 */
function parsePage(html, url) {
  const kindHint = kindFromUrl(url);
  for (const m of html.matchAll(/<script[^>]+type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)) {
    let data;
    try { data = JSON.parse(m[1]); } catch { continue; }
    for (const d of [].concat(data['@graph'] || data)) {
      const t = String(d['@type'] || '');
      if (/MusicRecording/i.test(t)) {
        return { kind: 'track', title: decode(d.name), artist: names(d.byArtist)[0] || '', duration: isoSeconds(d.duration), thumbnail: [].concat(d.image || [])[0] || null };
      }
      if (/MusicAlbum|MusicPlaylist/i.test(t)) {
        const tracks = [].concat(d.track || d.tracks || []).map((x) => (x.item || x)).map((x) => ({ title: decode(x.name), artist: names(x.byArtist)[0] || names(d.byArtist)[0] || '', duration: isoSeconds(x.duration) }));
        if (kindHint === 'track' && tracks.length) continue; // an album page opened at one song: look for the song
        return { kind: /Album/i.test(t) ? 'album' : 'playlist', title: decode(d.name), artist: names(d.byArtist)[0] || '', thumbnail: [].concat(d.image || [])[0] || null, tracks };
      }
    }
  }
  const meta = (p) => { const r = new RegExp(`<meta[^>]+(?:property|name)="${p}"[^>]+content="([^"]*)"`, 'i').exec(html) || new RegExp(`<meta[^>]+content="([^"]*)"[^>]+(?:property|name)="${p}"`, 'i').exec(html); return r ? decode(r[1]) : ''; };
  let title = meta('og:title') || meta('twitter:title');
  if (!title) throw new Error("Couldn't read what this link is.");
  let artist = meta('music:musician_description') || '';
  // "Song by Artist", "Song - song and lyrics by Artist", "Album - Album by Artist"
  const by = /^(.*?)(?:\s+-\s+(?:song|single|album|ep)(?:\s+and\s+lyrics)?)?\s+by\s+(.+?)(?:\s+(?:on|\|)\s+.*)?$/i.exec(title)
    || /^(.*?)\s+by\s+(.+?)(?:\s+(?:on|\|)\s+.*)?$/i.exec(meta('og:description') || '');
  if (by) { title = by[1].trim(); artist = artist || by[2].trim(); }
  const type = meta('og:type');
  const kind = /song|track/i.test(type) ? 'track' : /album/i.test(type) ? 'album' : /playlist/i.test(type) ? 'playlist' : kindHint || 'track';
  return { kind, title, artist, duration: Number(meta('music:duration')) || null, thumbnail: meta('og:image') || null, tracks: [] };
}

module.exports = { siteName, kindFromUrl, isoSeconds, parseSpotify, parseDeezer, parsePage };
