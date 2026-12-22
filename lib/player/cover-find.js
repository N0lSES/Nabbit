// Find a new cover (Player → right-click a song's cover → Find a new cover…; src/cover-finder.js).
// Covers from iTunes (Apple's search), Deezer, the Cover Art Archive (by way of MusicBrainz) and YouTube
// Music, each at its biggest; the one you pick goes into the song's file (or every song of its album,
// and its folder). Pure parts here (tested in test/cover-find.test.js); main.js fetches and writes.
'use strict';

const enc = encodeURIComponent;
const clean = (s) => String(s || '').replace(/\s*[([](?:deluxe|remaster(?:ed)?|expanded|bonus|special|anniversary)[^)\]]*[)\]]/gi, '').trim();
/** What to search for: "artist album", else "artist title". */
function query({ artist, album, title }) {
  const a = String(artist || '').split(/\s*(?:;|,|&| feat\.? | ft\.? | x )\s*/i)[0].trim();
  return [a, clean(album) || clean(title)].filter(Boolean).join(' ').slice(0, 200);
}
const itunesUrl = (q) => `https://itunes.apple.com/search?term=${enc(q)}&entity=album&limit=12`;
const deezerUrl = (q) => `https://api.deezer.com/search/album?q=${enc(q)}&limit=12`;

/** iTunes' answer → covers. Its pictures come in any size you ask for (up to the original). */
function fromItunes(j) {
  return (j && Array.isArray(j.results) ? j.results : []).filter((r) => r.artworkUrl100).map((r) => ({
    source: 'iTunes', title: r.collectionName || '', artist: r.artistName || '', year: String(r.releaseDate || '').slice(0, 4),
    thumb: r.artworkUrl100.replace(/\/\d+x\d+bb\./, '/300x300bb.'), full: r.artworkUrl100.replace(/\/\d+x\d+bb\./, '/3000x3000bb.'),
  }));
}
/** Deezer's answer → covers (1000 × 1000 at most). */
function fromDeezer(j) {
  return (j && Array.isArray(j.data) ? j.data : []).filter((r) => r.cover_xl || r.cover_big).map((r) => ({
    source: 'Deezer', title: r.title || '', artist: (r.artist && r.artist.name) || '', year: '',
    thumb: r.cover_medium || r.cover_big || r.cover_xl, full: r.cover_xl || r.cover_big,
  }));
}
/** MusicBrainz release groups → their covers at the Cover Art Archive (some have none: those don't load). */
function fromMusicBrainz(j) {
  return (j && Array.isArray(j['release-groups']) ? j['release-groups'] : []).filter((r) => r.id && Number(r.score) >= 70).map((r) => ({
    source: 'MusicBrainz', title: r.title || '', artist: (r['artist-credit'] || []).map((a) => `${a.name}${a.joinphrase || ''}`).join(''), year: String(r['first-release-date'] || '').slice(0, 4),
    thumb: `https://coverartarchive.org/release-group/${r.id}/front-250`, full: `https://coverartarchive.org/release-group/${r.id}/front`,
  }));
}
/** SoundCloud albums and songs (parseSearch rows) → covers. Their artwork comes as "-t500x500"; the
 *  "-original" upload is bigger (alt: the 500 px one, if the original isn't there). Uploaders'
 *  profile pictures (shown for songs without artwork) are left out. */
function fromSoundcloud(rows) {
  return (rows || []).filter((r) => r.thumbnail && !/\/avatars-/.test(r.thumbnail)).map((r) => ({
    source: 'SoundCloud', title: r.title || '', artist: r.artist || '', year: String(r.year || ''),
    thumb: r.thumbnail, full: r.thumbnail.replace(/-t500x500\./, '-original.'), alt: r.thumbnail,
  }));
}
/** Google Images: its page lists each result as its thumbnail (gstatic) then the picture itself, with
 *  their sizes: ["thumb",h,w],["full",h,w]. Small ones (under 300 px) are left out. */
const googleUrl = (q) => `https://www.google.com/search?q=${enc(q)}&udm=2&hl=en`;
function fromGoogle(html) {
  const out = [], seen = new Set();
  const str = (x) => { try { return JSON.parse(`"${x}"`); } catch { return null; } };
  const re = /\["(https:\/\/encrypted-tbn\d\.gstatic\.com\/images\?[^"]+)",\d+,\d+\],\["(https?:\/\/[^"]+)",(\d+),(\d+)\]/g;
  for (let m; (m = re.exec(String(html || ''))) && out.length < 24;) {
    const thumb = str(m[1]), full = str(m[2]), hgt = Number(m[3]), wid = Number(m[4]);
    if (!thumb || !full || !/^https:/.test(full) || seen.has(full) || Math.min(hgt, wid) < 300) continue;
    seen.add(full);
    let site = '';
    try { site = new URL(full).hostname.replace(/^www\./, ''); } catch { /* none */ }
    out.push({ source: 'Google', title: site, artist: '', year: `${wid} × ${hgt}`, thumb, full, w: wid, h: hgt });
  }
  return out;
}
/** MusicBrainz search for your own words (not "artist album"). */
const mbTextUrl = (q) => `https://musicbrainz.org/ws/2/release-group?query=${enc(String(q).replace(/[\\+\-&|!(){}[\]^"~*?:/]/g, ' '))}&fmt=json&limit=8`;
const mbUrl = ({ artist, album, title }) => {
  const a = String(artist || '').split(/\s*(?:;|,|&| feat\.? )\s*/i)[0].trim(), t = clean(album) || clean(title);
  const q = `releasegroup:"${t.replace(/"/g, '')}"${a ? ` AND artist:"${a.replace(/"/g, '')}"` : ''}`;
  return `https://musicbrainz.org/ws/2/release-group?query=${enc(q)}&fmt=json&limit=8`;
};
/** YouTube Music album rows → covers (Google's pictures take a size in their address). */
function fromYtm(rows) {
  return (rows || []).filter((r) => r.thumbnail).map((r) => {
    const big = /=w\d+-h\d+/.test(r.thumbnail) ? r.thumbnail.replace(/=w\d+-h\d+[^&?]*/, '=w1200-h1200-l90-rj') : r.thumbnail;
    return { source: 'YouTube Music', title: r.title || '', artist: r.artist || '', year: String(r.year || ''), thumb: r.thumbnail, full: big };
  });
}
/** All of them, the ones whose title and artist match first, without repeats. */
function rank(list, want) {
  const n = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '');
  const al = n(clean(want.album) || clean(want.title)), ar = n(String(want.artist || '').split(/\s*(?:;|,|&)\s*/)[0]);
  const score = (c) => (al && n(clean(c.title)) === al ? 2 : al && n(c.title).includes(al) ? 1 : 0) + (ar && n(c.artist).includes(ar) ? 1 : 0);
  const seen = new Set();
  return list.map((c, i) => ({ c, i, s: score(c) })).sort((a, b) => b.s - a.s || a.i - b.i).map((x) => x.c)
    .filter((c) => { if (!c.full || seen.has(c.full)) return false; seen.add(c.full); return true; });
}

/** ffmpeg's arguments to put cover (a JPEG) into a song as its front cover, keeping everything else
 *  (other pictures too; drop: the stream numbers of the old front cover). null for formats that can't
 *  hold a picture (Ogg, Opus, WAV, AIFF …: the folder's picture is used for those). */
function embedArgs(input, cover, output, { keptPictures = 0, drop = [] } = {}) {
  const ext = String(output).toLowerCase().split('.').pop();
  if (!['mp3', 'flac', 'm4a', 'mp4', 'aac', 'alac'].includes(ext)) return null;
  const args = ['-v', 'error', '-y', '-i', input, '-i', cover, '-map', '0'];
  for (const d of drop) args.push('-map', `-0:${d}`);
  args.push('-map', '1', '-c', 'copy', '-map_metadata', '0', '-disposition:v', 'attached_pic',
    `-metadata:s:v:${keptPictures}`, 'title=Front cover', `-metadata:s:v:${keptPictures}`, 'comment=Cover (front)');
  if (ext === 'mp3') args.push('-id3v2_version', '3');
  args.push(output);
  return args;
}

module.exports = { query, itunesUrl, deezerUrl, mbUrl, mbTextUrl, googleUrl, fromGoogle, fromSoundcloud, fromItunes, fromDeezer, fromMusicBrainz, fromYtm, rank, embedArgs };
