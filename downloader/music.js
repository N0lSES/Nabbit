// Music Downloader helpers: YouTube Music search, album format selection, track/disc numbering,
// cover art + lyrics embedding (ffmpeg), LRCLIB lyrics lookups and the yt-dlp output line format.
// Mostly pure functions so they can be unit-tested without a network.
const fs = require('fs');
const path = require('path');

// ---------- Search (yt-dlp's YouTube Music search URL; the #fragment picks the section) ----------
const SEARCH_SECTIONS = { songs: 'songs', albums: 'albums', playlists: 'community playlists' };
function searchUrl(query, type = 'songs') {
  const section = SEARCH_SECTIONS[type] || 'songs';
  return `https://music.youtube.com/search?q=${encodeURIComponent(query.trim())}#${encodeURIComponent(section)}`;
}

const pickThumb = (thumbs) => {
  const list = (thumbs || []).filter((t) => /^https:\/\//.test(t.url || ''));
  return list.length ? list[list.length - 1].url : null; // yt-dlp lists thumbnails smallest → largest
};
const artistOf = (e) => (Array.isArray(e.artists) && e.artists.length ? e.artists.join(', ')
  : e.artist || e.creator || e.uploader || e.channel || null);
const stripTopic = (s) => (s ? s.replace(/\s+-\s+Topic$/i, '') : s);
const NOT_ARTIST = /^(release|album|single|ep|playlist|music|youtube music|unknown|na)$/i;

// Search result entries (from `yt-dlp -J --flat-playlist`) → rows for the results list.
function searchResults(json, type) {
  return (json.entries || []).filter((e) => e && (e.url || e.id)).map((e) => ({
    type,
    title: e.title || (type === 'albums' ? 'Album (open to see details)' : type === 'playlists' ? 'Playlist (open to see details)' : 'Untitled'),
    artist: stripTopic(artistOf(e)),
    duration: Number(e.duration) || null,
    url: /^https?:\/\//.test(e.webpage_url || '') ? e.webpage_url : e.url && /^https?:\/\//.test(e.url) ? e.url
      : type === 'songs' ? `https://music.youtube.com/watch?v=${e.id}` : `https://music.youtube.com/playlist?list=${e.id}`,
    // yt-dlp's listing has no artwork; songs can use the video's own thumbnail.
    thumbnail: pickThumb(e.thumbnails) || (/^[\w-]{11}$/.test(e.id || '') ? `https://i.ytimg.com/vi/${e.id}/hqdefault.jpg` : null),
  }));
}

// SoundCloud falls back to the uploader's profile picture when a set or track has no artwork of its own.
const isAvatar = (u) => /\/avatars-/i.test(u || '');
const isYouTubeId = (id) => /^[\w-]{11}$/.test(id || '');

function trackUrl(e, json) {
  const u = e.webpage_url || e.url;
  if (typeof u === 'string' && /^https:\/\//.test(u)) return u.replace(/^https:\/\/(www\.)?youtube\.com\/watch/, /music\.youtube/.test(json.webpage_url || '') ? 'https://music.youtube.com/watch' : 'https://www.youtube.com/watch');
  if (isYouTubeId(e.id)) return `${/music\.youtube/.test(json.webpage_url || '') ? 'https://music.youtube.com' : 'https://www.youtube.com'}/watch?v=${e.id}`;
  return null;
}

// Whether a set is an album (its title is its songs' album) rather than a playlist: YouTube Music's
// album playlists (OLAK5uy_…, "Album - …"), and SoundCloud sets whose tracks are nearly all by the
// set's own artist. Likes, reposts, mixes and other people's playlists aren't.
function isRealAlbum(json, entries, artist) {
  const url = String(json.webpage_url || json.original_url || ''), id = String(json.id || '');
  if (/soundcloud\.com\/[^/]+\/(likes|reposts|tracks|popular-tracks|stream|albums)\b/i.test(url) || /\(Likes\)$|^Likes\b/i.test(json.title || '')) return false;
  if (/^RD|^LM$|^LL$|^WL$/.test(id) || /[?&]list=(RD|LM|LL|WL)/.test(url)) return false;
  if (json.album || /^OLAK5uy_/.test(id) || /[?&]list=OLAK5uy_/.test(url) || /^(Album|Single|EP)\s+-\s+/i.test(json.title || '')) return true;
  if (/soundcloud\.com\/[^/]+\/sets\//i.test(url)) {
    const norm = (x) => String(x || '').toLowerCase().replace(/\s+/g, ' ').trim();
    const a = norm(artist);
    if (!a || !entries.length) return false;
    return entries.filter((e) => norm(e.artist) === a).length / entries.length >= 0.8;
  }
  return false;
}

// Album / playlist (from `yt-dlp -J`, flat or full) → album view data.
function albumInfo(json) {
  const raw = (json.entries || []).filter(Boolean);
  const entries = raw.map((e, i) => ({
    index: i + 1, // 1-based position, used for --playlist-items and track numbers
    id: e.id,
    // The track's own page (for streaming): SoundCloud and full listings give it; YouTube flat entries give an id.
    url: trackUrl(e, json),
    title: e.title || e.track || `Track ${i + 1}`,
    artist: stripTopic(artistOf(e)),
    duration: Number(e.duration) || null,
    // The track's own picture (a playlist's tracks aren't its cover).
    thumbnail: (() => { const u = pickThumb(e.thumbnails) || e.thumbnail || null; return u && !isAvatar(u) ? u : isYouTubeId(e.id) ? `https://i.ytimg.com/vi/${e.id}/mqdefault.jpg` : null; })(),
  }));
  const title = (json.album || json.title || 'Album').replace(/^(Album|Single|EP)\s+-\s+/i, '');
  // Cover: YouTube album tracks use the album cover as their video thumbnail (the playlist's own
  // thumbnail is often a grey placeholder); mqdefault is 16:9 without black bars, so a square crop
  // shows just the cover. Elsewhere use the set's artwork, unless it's only the uploader's avatar —
  // then the first track that has real artwork.
  const setArt = pickThumb(json.thumbnails) || json.thumbnail || null;
  const trackArt = raw.map((e) => pickThumb(e.thumbnails) || e.thumbnail || null).filter(Boolean);
  const thumbnail = (raw[0] && isYouTubeId(raw[0].id) && /youtu/i.test(json.extractor || json.webpage_url || 'youtube')
    ? `https://i.ytimg.com/vi/${raw[0].id}/mqdefault.jpg` : null)
    || (setArt && !isAvatar(setArt) ? setArt : null)
    || trackArt.find((u) => !isAvatar(u))
    || setArt || trackArt[0] || null;
  const year = json.release_year || (raw[0] && raw[0].release_year) || null;
  // (YouTube Music album pages can name their uploader after the kind of release: "Release", "Album",
  // "Single", "EP". Not an artist: the songs' artist instead.)
  const real = (x) => (x && !NOT_ARTIST.test(String(x).trim()) ? x : null);
  // No album artist given: the songs' own. One artist on every song (features aside): them; songs by
  // different artists (a compilation): "Various Artists", so the album stays one album.
  const first = (a) => String(a).split(/\s*(?:,|;|&|\bfeat\.?|\bft\.?|\bfeaturing\b|\bx\b)\s*/i)[0].trim();
  const songArtists = entries.map((t) => real(t.artist)).filter(Boolean).map((a) => stripTopic(first(a)));
  const distinct = [...new Set(songArtists.map((a) => a.toLowerCase()))];
  const fromSongs = distinct.length > 1 ? 'Various Artists' : songArtists[0] || null;
  const artist = stripTopic(real(json.album_artist) || real(Array.isArray(json.album_artists) && json.album_artists[0])
    || real(artistOf(json)) || fromSongs);
  return {
    title,
    artist,
    // A real album (its name is the songs' album), not a playlist, likes or a mix.
    isAlbum: isRealAlbum(json, entries, artist),
    year: year ? String(year) : null, // (a playlist's modified date isn't a release year)
    thumbnail,
    count: entries.length,
    duration: entries.reduce((s, t) => s + (t.duration || 0), 0) || null,
    entries,
    webpageUrl: /^https?:\/\//.test(json.webpage_url || '') ? json.webpage_url : json.original_url,
  };
}

// A flat listing from some sites (SoundCloud sets) is only track links — no titles, lengths or
// artwork — so the album needs a full lookup. YouTube's flat listings already carry titles.
function needsFullListing(json) {
  const list = (json.entries || []).filter(Boolean);
  return list.length > 0 && list.some((e) => !e.title);
}
// Full-lookup args: skip asking SoundCloud for stream links (only the details are needed) and
// keep going past a track that's unavailable.
const FULL_LISTING_ARGS = ['--yes-playlist', '--ignore-errors', '--ignore-no-formats-error',
  '--extractor-args', 'soundcloud:formats=none'];

// ---------- Album format choice → yt-dlp format selector + step after downloading ----------
// choice: 'best:flac' | 'best:mp3' | 'orig:best' | 'orig:m4a' | 'orig:opus' | 'remux:aac' | 'remux:ogg' | 'convert:<ext>'
function albumFormat(choice) {
  const [kind, ext] = String(choice || 'orig:m4a').split(':');
  switch (`${kind}:${ext}`) {
    // Highest quality possible: the stream "OGG (remux)" uses (YouTube's Opus, 48 kHz), converted to
    // FLAC or MP3 320 kbps at its own sample rate, at most 48 kHz (main.js: post type "best").
    case 'best:flac': return { selector: 'ba[acodec=opus]/ba[acodec=vorbis]/ba', post: { type: 'best', ext: 'flac' } };
    case 'best:mp3': return { selector: 'ba[acodec=opus]/ba[acodec=vorbis]/ba', post: { type: 'best', ext: 'mp3' } };
    // The uploader's original file when the site offers one (SoundCloud tracks with downloads
    // enabled), else the best stream.
    case 'orig:best': return { selector: 'download/ba', post: null };
    case 'orig:m4a': return { selector: 'ba[ext=m4a]/ba', post: null };
    case 'orig:opus': return { selector: 'ba[acodec=opus]/ba', post: null };
    case 'remux:aac': return { selector: 'ba[ext=m4a]/ba[acodec^=mp4a]', post: { type: 'remux', ext: 'aac' } };
    case 'remux:ogg': return { selector: 'ba[acodec=opus]/ba[acodec=vorbis]', post: { type: 'remux', ext: 'ogg' } };
    default:
      if (kind === 'convert' && ['aac', 'mp3', 'ogg', 'flac', 'wav'].includes(ext)) {
        const preset = { aac: 'To Aac', mp3: 'To Mp3', ogg: 'To Ogg', flac: 'To Flac', wav: 'To Wav' }[ext];
        // Re-encode from the best source: the original file when offered.
        return { selector: 'download/ba/b', post: { type: 'convert', preset, ext } };
      }
      throw new Error(`Unknown album format: ${choice}`);
  }
}

// ---------- Tags (yt-dlp --parse-metadata → tags written by --embed-metadata) ----------
// Every music download:
//   Album artist  the uploader (channel), without YouTube's " - Topic"
//   Album         the site's album; else the album / playlist title (album downloads) or the track title
//   Track         "01", or the position in the album / playlist ("01", "02" …)
//   Disc          always "01"
//   Year          the release year (else the upload year), never a full date
//   Comment       removed (yt-dlp would put the page link there)
// "%(nabbit_none|01)s" is a template for the fixed text "01" (a missing field with a default).
// "<album>\t<title>" matching when the album is just the song's own name (a single, maybe "… - Single"):
// then the album fields are emptied, so no album tag is written.
const SINGLE_ALBUM_RULE = '%(album|)s\t%(track,title)s:(?i)^(?P<meta_album>)(?P<album>)(?P<nabbit_same>.+?)(?:\\s*[-–]\\s*(?:single|ep))?\t(?P=nabbit_same)$';

function musicTagArgs({ album = false } = {}) {
  return [
    // The album artist: the release's own, else the song's first artist; the uploader only when there's
    // neither (an auto-made "Release - Topic" channel isn't anyone, so it's last).
    '--parse-metadata', '%(album_artist,artists.0,artist,creator,uploader,channel)s:%(meta_album_artist)s',
    '--replace-in-metadata', 'meta_album_artist', ' - Topic$', '',
    '--replace-in-metadata', 'meta_album_artist', '^(?i:release|album|single|ep)$', '',
    // Album: an album download uses its album (or playlist) name. A song on its own keeps the album
    // only when it's on one; singles get none (no album, or an "album" named like the song).
    ...(album ? ['--parse-metadata', '%(album,playlist_title,title)s:%(meta_album)s'] : [
      '--parse-metadata', '%(album|)s:%(meta_album)s',
      '--parse-metadata', SINGLE_ALBUM_RULE,
    ]),
    '--parse-metadata', album ? '%(playlist_index|1)02d:%(meta_track)s' : '%(nabbit_none|01)s:%(meta_track)s',
    '--parse-metadata', '%(nabbit_none|01)s:%(meta_disc)s',
    // Year: just the year. yt-dlp otherwise writes the whole upload date (e.g. 20260227) into the
    // date tag for sites without a release year, like SoundCloud.
    '--parse-metadata', '%(release_year,release_date>%Y,upload_date>%Y|)s:%(meta_date)s',
    '--parse-metadata', ':(?P<meta_comment>)',
    '--parse-metadata', ':(?P<meta_purl>)',
  ];
}

// ---------- What yt-dlp reports per finished file (--print-to-file after_move:…) ----------
const PRINT_TEMPLATE = 'after_move:%(id)s\t%(artist,creator,uploader)s\t%(track,title)s\t%(album)s\t%(duration)s\t%(filepath)s';
function parsePrintLine(line) {
  const parts = line.split('\t');
  if (parts.length < 6) return null;
  const na = (v) => (v === 'NA' || v === '' ? null : v);
  const filepath = parts.slice(5).join('\t'); // a path can't contain a tab on Windows, but be safe
  return {
    id: na(parts[0]),
    artist: stripTopic(na(parts[1])),
    title: na(parts[2]),
    album: na(parts[3]),
    duration: Number(na(parts[4])) || null,
    filepath,
  };
}

// ---------- Lyrics (LRCLIB: https://lrclib.net, free and open) ----------
// "Song (Official Video) [HD]" → "Song"; keeps meaningful brackets such as (Remix) or (Live).
function cleanTitle(title) {
  return String(title || '')
    .replace(/\s*[([](?:[^)\]]*\b(?:official|video|audio|lyrics?|visuali[sz]er|hd|4k|mv|m\/v|explicit|clean)\b[^)\]]*)[)\]]/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}
// Just the song's name, for looking its details up (lyrics, music video, the same song elsewhere): every
// bracketed part goes ("(feat. X)", "[prod. Y]", "(Official Video)", "{Remix}", "*SPED UP*"), and an
// unbracketed "ft. / feat. / prod. …" to the end. Nothing left: the title as it was.
function searchTitle(title) {
  const orig = String(title || '').trim();
  let t = orig, was;
  do { was = t; t = t.replace(/\s*(?:\([^()]*\)|\[[^[\]]*\]|\{[^{}]*\}|【[^【】]*】|\*[^*]+\*)/g, ' '); } while (t !== was);
  t = t.replace(/\s+(?:ft\.?|feat\.?|featuring|prod\.?(?:\s+by)?|produced\s+by|w\/)\s.*$/i, '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-–—:|~]+|[\s\-–—:|~]+$/g, '')
    .trim();
  return t || orig;
}
// When there's no artist field, "Artist - Song" titles carry it.
function guessArtistTitle(artist, title) {
  const t = cleanTitle(title);
  const m = /^(.+?)\s+[-–—]\s+(.+)$/.exec(t);
  // Channel names like "RickAstleyVEVO" or "Rick Astley Official": compare without spaces and labels.
  const norm = (x) => String(x || '').toLowerCase().replace(/vevo|official|records|music|topic|[\s\-_.]/g, '');
  if (m && (!artist || /vevo/i.test(artist) || /\b(records|music|official)\b/i.test(artist) || norm(artist) === norm(m[1]))) {
    return { artist: m[1].trim(), title: m[2].trim() };
  }
  return { artist: artist || null, title: t };
}

const LRCLIB = 'https://lrclib.net/api';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let lastLrclibCall = 0;

// Finds synced lyrics. fetchFn is injected (Electron's net.fetch in the app, a stub in tests).
// Requests are sequential with a 300 ms gap, and a 429 is retried once after Retry-After (+ jitter).
async function findLyrics(fetchFn, { artist, title, album, duration }, userAgent) {
  const who = guessArtistTitle(artist, title);
  who.title = searchTitle(who.title);
  if (!who.artist || !who.title) return null;
  const headers = { 'User-Agent': userAgent };
  const call = async (url) => {
    const wait = 300 - (Date.now() - lastLrclibCall);
    if (wait > 0) await sleep(wait);
    lastLrclibCall = Date.now();
    let res = await fetchFn(url, { headers });
    if (res.status === 429) {
      const after = (Number(res.headers.get('retry-after')) || 5) * 1000;
      await sleep(after * (1 + Math.random() * 0.3));
      lastLrclibCall = Date.now();
      res = await fetchFn(url, { headers });
    }
    return res;
  };
  const q = new URLSearchParams({ artist_name: who.artist, track_name: who.title });
  if (album) q.set('album_name', album);
  if (duration) q.set('duration', String(Math.round(duration)));
  let res = await call(`${LRCLIB}/get?${q}`);
  if (res.ok) {
    const rec = await res.json();
    if (rec.instrumental) return { instrumental: true };
    if (rec.syncedLyrics || rec.plainLyrics) return { synced: rec.syncedLyrics || null, plain: rec.plainLyrics || null };
  }
  // No exact match: searches, each looser than the last, until one has a result that fits (its length
  // within 3 s; the looser ones also need the artist to match, however it's written: "A + B", "A, B",
  // "A x B", "A feat. B"). Synced lyrics are preferred over plain among those that fit.
  const wantArtists = splitArtistNames(who.artist);
  // "Artist - Song" left in the title (the uploader isn't the artist): searched as that too.
  const dashed = [who.title, searchTitle(cleanTitle(title))].find((x) => /\s[-–—]\s/.test(x)) || null;
  const song = dashed ? dashed.split(/\s[-–—]\s/).pop() : who.title;
  const tries = [
    { params: { artist_name: who.artist, track_name: who.title }, needArtist: false },
    { params: { q: `${who.artist} ${who.title}` }, needArtist: true },
    ...(dashed ? [{ params: { q: dashed.replace(/\s[-–—]\s/, ' ') }, needArtist: false, byTitle: true }] : []),
    { params: { track_name: who.title }, needArtist: true },
  ];
  for (const t of tries) {
    res = await call(`${LRCLIB}/search?${new URLSearchParams(t.params)}`);
    if (!res.ok) continue;
    const list = await res.json();
    const fits = (Array.isArray(list) ? list : []).filter((r) => (r.syncedLyrics || r.plainLyrics)
      && (!duration || !r.duration || Math.abs(r.duration - duration) <= 3)
      && (!t.needArtist || artistMatches(wantArtists, r.artistName))
      && (!t.byTitle || sameWords(r.trackName, song)));
    const hit = fits.find((r) => r.syncedLyrics) || fits[0];
    if (hit) return { synced: hit.syncedLyrics || null, plain: hit.plainLyrics || null };
  }
  return null;
}
// Lower case, accents and punctuation gone.
const normName = (x) => String(x || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
// "A + B", "A, B & C", "A x B", "A feat. B" → ['a', 'b', 'c'].
function splitArtistNames(a) {
  return String(a || '').split(/\s*(?:,|&|\+|\/|;|\s+x\s+|\s+and\s+|\s+with\s+|\bfeat\.?|\bft\.?|\bfeaturing)\s*/i).map(normName).filter(Boolean);
}
// Any of the artists wanted among the result's (or the whole names alike without spaces).
function artistMatches(want, got) {
  const have = splitArtistNames(got), squash = (x) => x.replace(/ /g, '');
  if (!want.length || !have.length) return false;
  return want.some((w) => have.some((h) => h === w || squash(h) === squash(w) || (w.length > 3 && (h.includes(w) || w.includes(h)))));
}
// Same title, ignoring brackets, case and punctuation.
const sameWords = (a, b) => normName(searchTitle(a)) === normName(searchTitle(b));

// ---------- Cover art + lyrics embedding ----------
const COVER_FORMATS = ['mp3', 'm4a', 'mp4', 'flac', 'ogg', 'opus']; // .aac / .wav / .webm can't hold cover art
const LYRICS_TAG_FORMATS = ['m4a', 'mp4', 'flac', 'ogg', 'opus'];

// FLAC/Vorbis METADATA_BLOCK_PICTURE (base64) for embedding cover art in OGG / Opus.
function pictureBlock(jpeg, width, height) {
  const mime = Buffer.from('image/jpeg');
  const desc = Buffer.from('Cover');
  const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return b; };
  return Buffer.concat([
    u32(3), // front cover
    u32(mime.length), mime, u32(desc.length), desc,
    u32(width), u32(height), u32(24), u32(0), u32(jpeg.length), jpeg,
  ]).toString('base64');
}

/**
 * ffmpeg arguments that copy `input` to `output` adding cover art and/or lyrics tags.
 * cover: { file, width, height, data } (JPEG) or null. lyrics: string or null.
 */
function embedArgs(input, output, ext, cover, lyrics, metaFile = null) {
  // OGG / Opus: the cover tag (METADATA_BLOCK_PICTURE) is far too long for a Windows command line, so
  // main.js writes every tag + the cover + lyrics to an ffmetadata file and it's applied from there.
  if (metaFile && (ext === 'ogg' || ext === 'opus')) {
    return ['-hide_banner', '-nostdin', '-y', '-i', input, '-f', 'ffmetadata', '-i', metaFile,
      '-map', '0:a', '-c', 'copy', '-map_metadata:s:a:0', '1', output];
  }
  const args = ['-hide_banner', '-nostdin', '-y', '-i', input];
  const coverOk = cover && COVER_FORMATS.includes(ext);
  const attach = coverOk && !['ogg', 'opus'].includes(ext);
  if (attach) args.push('-i', cover.file);
  args.push('-map', '0:a');
  if (attach) args.push('-map', '1:0', '-disposition:v:0', 'attached_pic', '-metadata:s:v', 'title=Album cover', '-metadata:s:v', 'comment=Cover (front)');
  args.push('-c', 'copy');
  if (coverOk && !attach) args.push('-metadata:s:a:0', `METADATA_BLOCK_PICTURE=${pictureBlock(cover.data, cover.width, cover.height)}`);
  if (lyrics && LYRICS_TAG_FORMATS.includes(ext)) {
    // OGG/Opus keep tags on the audio stream, FLAC as file-level Vorbis comments, MP4 maps "lyrics" to ©lyr.
    if (ext === 'ogg' || ext === 'opus') args.push('-metadata:s:a:0', `LYRICS=${lyrics}`);
    else if (ext === 'flac') args.push('-metadata', `LYRICS=${lyrics}`);
    else args.push('-metadata', `lyrics=${lyrics}`);
  }
  if (ext === 'mp3') args.push('-id3v2_version', '3');
  if (ext === 'm4a' || ext === 'mp4') args.push('-movflags', '+faststart');
  args.push(output);
  return args;
}

// ---------- MP3 lyrics (ID3v2 USLT) ----------
// ffmpeg can't write a real USLT frame (it stores "lyrics" as a TXXX text frame players ignore), so
// MP3 lyrics go into the ID3v2.3 tag here: any old lyrics frames are dropped and one USLT frame
// (UTF-16, language "eng") is added. Synced LRC text keeps its [mm:ss.xx] stamps, which players that
// show synced lyrics read. Returns the new file contents, or null if the tag can't be edited safely.
function utf16(text) { return Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(String(text), 'utf16le')]); }
function usltFrame(lyrics) {
  const body = Buffer.concat([Buffer.from([1]), Buffer.from('eng', 'latin1'), utf16(''), Buffer.from([0, 0]), utf16(lyrics)]);
  const head = Buffer.alloc(10);
  head.write('USLT', 0, 'latin1');
  head.writeUInt32BE(body.length, 4);
  return Buffer.concat([head, body]);
}
const syncsafe = (b, o) => ((b[o] & 0x7f) << 21) | ((b[o + 1] & 0x7f) << 14) | ((b[o + 2] & 0x7f) << 7) | (b[o + 3] & 0x7f);
function syncsafeBytes(n) { return Buffer.from([(n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f]); }
function id3SetLyrics(file, lyrics) {
  if (!lyrics) return file;
  let frames = [], audio = file;
  if (file.length >= 10 && file.toString('latin1', 0, 3) === 'ID3') {
    const ver = file[3], flags = file[5];
    if (ver !== 3 || flags & 0xc0) return null; // only plain ID3v2.3 (what ffmpeg writes here)
    const size = syncsafe(file, 6);
    let o = 10;
    const end = Math.min(file.length, 10 + size);
    while (o + 10 <= end) {
      const id = file.toString('latin1', o, o + 4);
      if (!/^[A-Z0-9]{4}$/.test(id)) break; // padding
      const len = file.readUInt32BE(o + 4);
      if (o + 10 + len > end) return null;
      const frame = file.subarray(o, o + 10 + len);
      // Drop old lyrics: USLT, and the TXXX:USLT / TXXX:LYRICS text frames ffmpeg writes.
      const txxx = id === 'TXXX' && /^(USLT|LYRICS|UNSYNCEDLYRICS)$/i.test(txxxName(frame));
      if (id !== 'USLT' && !txxx) frames.push(frame);
      o += 10 + len;
    }
    audio = file.subarray(10 + size);
  }
  frames.push(usltFrame(lyrics));
  const body = Buffer.concat([...frames, Buffer.alloc(1024)]); // a little padding for later edits
  const head = Buffer.concat([Buffer.from('ID3', 'latin1'), Buffer.from([3, 0, 0]), syncsafeBytes(body.length)]);
  return Buffer.concat([head, body, audio]);
}
function txxxName(frame) {
  const enc = frame[10], b = frame.subarray(11);
  if (enc === 0 || enc === 3) { const z = b.indexOf(0); return b.toString(enc ? 'utf8' : 'latin1', 0, z < 0 ? b.length : z); }
  let z = 0;
  while (z + 1 < b.length && (b[z] || b[z + 1])) z += 2;
  const t = b.subarray(0, z);
  return t[0] === 0xfe && t[1] === 0xff ? Buffer.from(t.subarray(2)).swap16().toString('utf16le') : t.toString('utf16le').replace(/^﻿/, '');
}

// ---------- Zip packaging (store, no compression: audio is already compressed) ----------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf, crc = 0) {
  let c = crc ^ 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// Writes a zip of `files` ([{ path, name }]) to `out`. Files are read one at a time.
function writeZip(files, out) {
  const fd = fs.openSync(out, 'w');
  const central = [];
  let offset = 0;
  const write = (buf) => { fs.writeSync(fd, buf); offset += buf.length; };
  try {
    for (const f of files) {
      const data = fs.readFileSync(f.path);
      const name = Buffer.from(f.name.replace(/\\/g, '/'), 'utf8');
      if (offset + data.length + 30 + name.length > 0xfffffffe) throw new Error('The album is too large for a zip file (over 4 GB). Use "Folder" instead.');
      const crc = crc32(data);
      const st = fs.statSync(f.path).mtime;
      const time = (st.getHours() << 11) | (st.getMinutes() << 5) | Math.floor(st.getSeconds() / 2);
      const date = ((st.getFullYear() - 1980) << 9) | ((st.getMonth() + 1) << 5) | st.getDate();
      const local = Buffer.alloc(30);
      local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); // UTF-8 names
      local.writeUInt16LE(0, 8); local.writeUInt16LE(time, 10); local.writeUInt16LE(date, 12);
      local.writeUInt32LE(crc, 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22);
      local.writeUInt16LE(name.length, 26); local.writeUInt16LE(0, 28);
      const at = offset;
      write(local); write(name); write(data);
      const c = Buffer.alloc(46);
      c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8);
      c.writeUInt16LE(0, 10); c.writeUInt16LE(time, 12); c.writeUInt16LE(date, 14); c.writeUInt32LE(crc, 16);
      c.writeUInt32LE(data.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(name.length, 28);
      c.writeUInt32LE(at, 42);
      central.push(Buffer.concat([c, name]));
    }
    const cdStart = offset;
    for (const c of central) write(c);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(central.length, 8); end.writeUInt16LE(central.length, 10);
    end.writeUInt32LE(offset - cdStart, 12); end.writeUInt32LE(cdStart, 16);
    write(end);
  } finally {
    fs.closeSync(fd);
  }
}

// Windows-safe folder / file name.
const safeName = (s, fallback = 'Album') =>
  String(s || '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '').replace(/[. ]+$/, '').trim().slice(0, 120) || fallback;

module.exports = {
  SINGLE_ALBUM_RULE,
  searchUrl, searchResults, albumInfo, needsFullListing, FULL_LISTING_ARGS, albumFormat, musicTagArgs, PRINT_TEMPLATE, parsePrintLine,
  isRealAlbum, searchTitle, cleanTitle, guessArtistTitle, findLyrics, COVER_FORMATS, embedArgs, pictureBlock, crc32, writeZip, safeName, id3SetLyrics,
};
