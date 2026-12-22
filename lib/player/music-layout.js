// Where a downloaded song goes in the music folder: <Music folder>\<Artist>\<Album (Year)>\<file>, or
// <Artist>\<file> when it isn't on an album (a single named after itself counts as no album). The
// artist is the album artist (else the first of the song's artists); everything comes from its tags.
const path = require('path');

const AUDIO = ['flac', 'mp3', 'm4a', 'aac', 'alac', 'ogg', 'oga', 'opus', 'wav', 'aif', 'aiff', 'wv', 'ape', 'wma', 'mka', 'dsf'];
const isAudio = (f) => AUDIO.includes(path.extname(String(f)).slice(1).toLowerCase());

// A folder name Windows accepts: no \ / : * ? " < > |, no trailing dots or spaces, not CON / NUL / COM1…
function folderName(s, max = 80) {
  let n = String(s || '').replace(/[\x00-\x1f<>:"/\\|?*]/g, ' ').replace(/\s+/g, ' ').trim();
  n = n.slice(0, max).replace(/[. ]+$/, '').trim();
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(n)) n = `${n}_`;
  return n;
}

const noTopic = (s) => String(s || '').replace(/\s+-\s+Topic$/i, '').trim();
// A song's artists, "A, B", "A feat. B", "A ft. B", "A; B", "A / B" → "A" ("Simon & Garfunkel" stays
// whole, and so does a name with a comma in it: "Tyler, The Creator", "Earth, Wind & Fire"). YouTube's
// "Artist - Topic" channels lose the " - Topic".
const COMMA_NAMES = /^(tyler, the creator|earth, wind & fire|crosby, stills, nash(?: & young)?|emerson, lake & palmer|blood, sweat & tears|peter, paul and mary)\b/i;
function firstArtist(s) {
  const a = noTopic(s);
  const keep = COMMA_NAMES.exec(a);
  if (keep) return keep[0];
  // (", The …" is the second half of a name, not another artist.)
  return a.split(/\s*(?:;|,(?!\s*the\s)|\s\/\s|\s(?:feat\.?|ft\.?|featuring|with)\s)\s*/i)[0].trim();
}

// The album artist, however the tagger spelled it (FLAC/Ogg ALBUMARTIST or "ALBUM ARTIST", MP3 TPE2,
// iTunes aART, WMA WM/AlbumArtist): the whole name, never split (it's the release's artist).
const ALBUM_ARTIST_KEYS = ['album_artist', 'albumartist', 'album artist', 'album-artist', 'wm/albumartist', 'tpe2', 'aart', 'albumartists', 'band'];
// (Not an artist: a kind of release, as YouTube's auto-made "Release - Topic" channel leaves behind.)
const NOT_ARTIST = /^(release|album|single|ep|playlist|music|unknown|unknown artist|na)$/i;
function albumArtistOf(tags) {
  for (const k of ALBUM_ARTIST_KEYS) {
    const v = noTopic(tags && tags[k]);
    if (NOT_ARTIST.test(v)) continue;
    if (v) return v.split(/\s*;\s*|\u0000/)[0].trim(); // (several values: the first)
  }
  return '';
}

const norm = (s) => String(s || '').toLowerCase().replace(/\(.*?\)|\[.*?\]/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// tags: lower-case keys (ffprobe's format and stream tags). albumArtist: the album artist another song
// of the same album has, for one that lacks it. → { artist, album } folder names, or null when the
// song has no artist to file it under.
function placeOf(tags, fileName = '', albumArtist = '') {
  const t = tags || {};
  const artist = folderName(albumArtistOf(t) || noTopic(albumArtist) || firstArtist(t.artist || t.performer || ''));
  if (!artist) return null;
  const title = t.title || path.parse(String(fileName)).name;
  const albumRaw = String(t.album || '').trim();
  // (YouTube Music gives a single the song's own name as its album: no folder for that.)
  const single = !albumRaw || norm(albumRaw) === norm(title) || /^(singles?|unknown album)$/i.test(albumRaw);
  const year = (/\b(1[89]\d\d|20\d\d)\b/.exec(String(t.date || t.year || t.originaldate || '')) || [])[1];
  const album = single ? '' : folderName(year && !albumRaw.includes(year) ? `${albumRaw} (${year})` : albumRaw);
  return { artist, album };
}

// The folder a song belongs in.
function dirFor(root, tags, fileName, albumArtist = '') {
  const p = placeOf(tags, fileName, albumArtist);
  if (!p) return null;
  return p.album ? path.join(root, p.artist, p.album) : path.join(root, p.artist);
}

// A playlist as an .m3u8 (UTF-8) in <root>\Playlists, each song's path relative to it.
function m3u8(listFile, songs) {
  const lines = ['#EXTM3U'];
  for (const s of songs) {
    const rel = path.relative(path.dirname(listFile), s.path);
    lines.push(`#EXTINF:${Math.round(s.duration) || -1},${[s.artist, s.title].filter(Boolean).join(' - ') || path.parse(s.path).name}`, rel);
  }
  return `${lines.join('\r\n')}\r\n`;
}

// Inside root (and not in its Playlists folder): only those are filed.
function inside(root, file) {
  const rel = path.relative(root, file);
  return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel) && !/^playlists[\\/]/i.test(rel);
}

// Songs read together (a download, a folder): an album's songs share one album artist, so one that
// lacks the tag takes it from the others (same album name, same folder they came from).
// items: [{ file, tags }] → Map(file → album artist for it)
function sharedAlbumArtists(items) {
  const byAlbum = new Map();
  const key = (it) => `${path.dirname(it.file).toLowerCase()}|${norm(it.tags && it.tags.album)}`;
  for (const it of items) {
    if (!it.tags || !norm(it.tags.album)) continue;
    const aa = albumArtistOf(it.tags);
    if (aa && !byAlbum.has(key(it))) byAlbum.set(key(it), aa);
  }
  const out = new Map();
  for (const it of items) { const aa = byAlbum.get(key(it)); if (aa) out.set(it.file, aa); }
  return out;
}

module.exports = { AUDIO, isAudio, folderName, firstArtist, albumArtistOf, sharedAlbumArtists, placeOf, dirFor, m3u8, inside };
