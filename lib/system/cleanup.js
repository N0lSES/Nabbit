// Library cleanup (Player → Local Files → Clean up): copies of the same song, and songs missing their
// details. Pure: main.js reads the library and does the recycling and tag writing.

const norm = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .replace(/\s*[([][^)\]]*(?:remaster(?:ed)?|explicit|clean|album version|single version|official audio|lyrics?)[^)\]]*[)\]]/g, '')
  .replace(/[^\p{L}\p{N}]+/gu, '');
const firstArtist = (s) => String(s || '').split(/\s*(?:,|;|&|\+| x | feat\.?| ft\.?| featuring )\s*/i)[0];
const LOSSLESS = new Set(['FLAC', 'ALAC', 'WAV', 'AIFF', 'APE', 'WAVPACK', 'PCM_S16LE', 'PCM_S24LE', 'PCM_S32LE', 'PCM_S16BE', 'PCM_S24BE']);
const isLossless = (t) => LOSSLESS.has(String(t.codec || '').toUpperCase()) || /^(flac|wav|aiff?|ape|wv)$/i.test(t.ext || '');

/** How good a copy is: lossless first, then bit depth and sample rate, bitrate, a cover, your rating. */
function quality(t, u = {}) {
  let q = 0;
  if (isLossless(t)) q += 100000 + (Number(t.bits) || 16) * 1000 + Math.min(384, (Number(t.rate) || 44100) / 1000) * 10;
  else q += Math.min(2000, Number(t.kbps) || 0) * 10;
  if (t.hasCover) q += 50;
  if (t.hasLyrics) q += 10;
  if (t.album) q += 5;
  if (u.loved) q += 30;
  q += (Number(u.rating) || 0) * 5;
  return q;
}
/** A copy's quality, as words: "FLAC 24-bit / 96 kHz", "MP3 320 kbps". */
function qualityText(t) {
  const c = String(t.codec || t.ext || '').toUpperCase().replace(/^PCM_.*/, 'WAV');
  if (isLossless(t)) return [c, t.bits ? `${t.bits}-bit` : '', t.rate ? `${Math.round(t.rate / 100) / 10} kHz` : ''].filter(Boolean).join(' · ');
  return [c === 'AAC' && /m4a/i.test(t.ext || '') ? 'AAC' : c, t.kbps ? `${t.kbps} kbps` : ''].filter(Boolean).join(' · ');
}

/**
 * Copies of the same song: the same title and (first) artist, and lengths within 4 seconds (a live or
 * extended version isn't a copy). → [{ title, artist, files: [track + { quality, best }] }], the best
 * copy first, groups with the most copies first.
 */
function findDupes(tracks, user = {}) {
  const groups = new Map();
  for (const t of tracks || []) {
    if (!t || !t.path || t.hasVideo) continue;
    const k = `${norm(firstArtist(t.artist || t.albumArtist))}|${norm(t.title)}`;
    if (k.endsWith('|') || k.startsWith('|')) continue;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(t);
  }
  const out = [];
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    // Within a title: copies are those of about the same length.
    const sorted = list.slice().sort((a, b) => (a.duration || 0) - (b.duration || 0));
    let cur = [sorted[0]];
    const flush = () => {
      if (cur.length < 2) return;
      const files = cur.map((t) => ({ ...t, quality: quality(t, user[t.path] || {}), qualityText: qualityText(t) })).sort((a, b) => b.quality - a.quality || (b.size || 0) - (a.size || 0));
      files.forEach((f, i) => { f.best = i === 0; });
      out.push({ title: files[0].title, artist: firstArtist(files[0].artist || files[0].albumArtist), files });
    };
    for (let i = 1; i < sorted.length; i++) {
      const a = sorted[i - 1].duration || 0, b = sorted[i].duration || 0;
      if (Math.abs(b - a) <= 4 || !a || !b) cur.push(sorted[i]);
      else { flush(); cur = [sorted[i]]; }
    }
    flush();
  }
  return out.sort((a, b) => b.files.length - a.files.length || a.artist.localeCompare(b.artist) || a.title.localeCompare(b.title));
}

/** Songs missing details: no artist, no album, no cover. → { noArtist, noAlbum, noCover } (paths). */
function missing(tracks) {
  const out = { noArtist: [], noAlbum: [], noCover: [] };
  for (const t of tracks || []) {
    if (!t || !t.path || t.hasVideo) continue;
    if (!String(t.artist || '').trim()) out.noArtist.push(t.path);
    if (!String(t.album || '').trim()) out.noAlbum.push(t.path);
    if (!t.hasCover) out.noCover.push(t.path);
  }
  return out;
}

/** After recycling copies: playlists pointing at them point at the kept one (once each). */
function repointPlaylists(playlists, gone, keep) {
  const g = new Set(gone);
  return (playlists || []).map((pl) => {
    if (!pl || !Array.isArray(pl.items) || !pl.items.some((p) => g.has(p))) return pl;
    const items = [];
    for (const p of pl.items) { const q = g.has(p) ? keep : p; if (q === keep && items.includes(keep)) continue; items.push(q); }
    return { ...pl, items };
  });
}

// Tag fields Nabbit edits, as ffmpeg's -metadata names.
const TAG_FIELDS = { title: 'title', artist: 'artist', albumArtist: 'album_artist', album: 'album', year: 'date', genre: 'genre', track: 'track', disc: 'disc' };
/** ffmpeg arguments that write tags (copying everything else, cover included) into out. Only the fields given change. */
function tagArgs(input, out, tags) {
  const meta = [];
  for (const [k, name] of Object.entries(TAG_FIELDS)) {
    if (!(k in tags)) continue;
    let v = tags[k] == null ? '' : String(tags[k]).replace(/[\r\n]+/g, ' ').trim().slice(0, 500);
    if ((k === 'year' || k === 'track' || k === 'disc') && v && !/^\d{1,4}(\/\d{1,4})?$/.test(v)) continue;
    // The file's own tags, and the audio stream's (where Ogg / Opus keep theirs).
    meta.push('-metadata', `${name}=${v}`, '-metadata:s:a:0', `${name}=${v}`);
  }
  return ['-hide_banner', '-nostdin', '-v', 'error', '-y', '-i', input, '-map', '0', '-c', 'copy', '-map_metadata', '0', ...meta, out];
}

module.exports = { findDupes, missing, quality, qualityText, isLossless, repointPlaylists, tagArgs, TAG_FIELDS, norm };
