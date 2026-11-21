// "Higher quality on YouTube Music": when a SoundCloud song or album is opened, look for the same
// release on YouTube Music and compare the best audio each site offers. Pure functions; main.js does
// the lookups (YouTube Music search, yt-dlp) and the renderer shows the notice.

// Words that differ between uploads of the same song and say nothing about which song it is.
const NOISE = /\b(official|audio|video|music|lyrics?|lyric|visuali[sz]er|hd|hq|4k|explicit|clean|remaster(ed)?|\d{4} remaster|topic|free download|out now)\b/g;

// "Song (feat. X) [Official Audio]" → "song"
function norm(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/\((?:feat|ft|with|prod)\.?[^)]*\)|\[(?:feat|ft|with|prod)\.?[^\]]*\]/g, ' ')
    .replace(/\b(?:feat|ft)\.?\s.*$/g, ' ')
    .replace(/[([](?:official|audio|video|lyric|visuali|free|out now|hd|hq)[^)\]]*[)\]]/g, ' ')
    .replace(/&/g, ' and ')
    .replace(NOISE, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}
const words = (s) => norm(s).split(' ').filter(Boolean);

// Share of the shorter name's words found in the other (0…1).
function similar(a, b) {
  const x = words(a);
  const y = words(b);
  if (!x.length || !y.length) return 0;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  const pool = [...long];
  let hit = 0;
  for (const w of short) {
    const i = pool.indexOf(w);
    if (i >= 0) { hit++; pool.splice(i, 1); }
  }
  // Penalise a much longer name ("Song" vs "Song (Extended Club Mix)"): a different version.
  return (hit / short.length) * Math.min(1, (short.length + 1) / long.length);
}

// SoundCloud titles often carry the artist: "Artist - Song". Split it off when it matches.
function splitTitle(title, artist) {
  const m = /^(.+?)\s+[-–—]\s+(.+)$/.exec(String(title || ''));
  if (m && artist && similar(m[1], artist) >= 0.5) return { artist: m[1], title: m[2] };
  if (m && !artist) return { artist: m[1], title: m[2] };
  return { artist, title };
}

/**
 * The YouTube Music search row that's the same release, or null.
 * want: { kind: 'track'|'album', title, artist, duration (s), count }
 * rows: ytmusic.parseSearch rows ({ title, artist, duration, tracks, url, kind })
 */
function pickMatch(rows, want) {
  const { title, artist } = splitTitle(want.title, want.artist);
  let best = null;
  for (const r of rows || []) {
    if (!r || !r.url || r.type === 'artists') continue;
    if (want.kind === 'track' && r.kind && !/^song$/i.test(r.kind)) continue; // a music video can be a different edit
    const t = similar(title, r.title);
    // The artist: from the row, else maybe in its title.
    const a = artist ? Math.max(similar(artist, r.artist || ''), similar(artist, r.title) * 0.8) : 0.5;
    if (t < 0.75 || a < 0.5) continue;
    if (want.kind === 'track' && want.duration && r.duration && Math.abs(want.duration - r.duration) > 4) continue;
    if (want.kind === 'album' && want.count && r.tracks && Math.abs(want.count - r.tracks) > 1) continue;
    const score = t * 2 + a + (want.duration && r.duration ? 1 - Math.abs(want.duration - r.duration) / 5 : 0);
    if (!best || score > best.score) best = { score, row: r };
  }
  return best ? best.row : null;
}

// The best audio a yt-dlp lookup offers → { abr (kbps), asr (Hz), codec, ext, original } or null.
// original: SoundCloud's uploaded file ("download" format) — full quality, so nothing beats it.
// preferOpus: YouTube's Opus (WebM) stream is its best audio (48 kHz) even when the AAC one lists a
// slightly higher bitrate, so it wins unless the other is clearly (16 kbps+) higher.
function bestAudio(json, { preferOpus = false } = {}) {
  const fmts = (json && json.formats) || [];
  if (fmts.some((f) => f.format_id === 'download')) {
    const f = fmts.find((x) => x.format_id === 'download');
    return { abr: null, asr: f.asr || null, codec: null, ext: f.ext || null, original: true };
  }
  let best = null;
  for (const f of fmts) {
    if (!f || (f.acodec && f.acodec === 'none')) continue;
    if (f.vcodec && f.vcodec !== 'none' && fmts.some((x) => x.vcodec === 'none')) continue; // audio-only when there are any
    const abr = Number(f.abr || f.tbr) || 0;
    if (!best || abr > best.abr || (abr === best.abr && (f.asr || 0) > (best.asr || 0))) {
      best = { abr, asr: Number(f.asr) || null, codec: codecName(f.acodec, f.ext), ext: f.ext || null, original: false };
    }
  }
  if (preferOpus && best && best.codec !== 'Opus') {
    let opus = null;
    for (const f of fmts) {
      if (!f || f.vcodec && f.vcodec !== 'none' || !/^opus/i.test(String(f.acodec || ''))) continue;
      const abr = Number(f.abr || f.tbr) || 0;
      if (!opus || abr > opus.abr) opus = { abr, asr: Number(f.asr) || null, codec: 'Opus', ext: f.ext || null, original: false };
    }
    if (opus && opus.abr >= best.abr - 16) best = opus;
  }
  if (best) best.abr = Math.round(best.abr) || null;
  return best;
}

function codecName(acodec, ext) {
  const c = String(acodec || '').toLowerCase();
  if (c.startsWith('opus')) return 'Opus';
  if (c.startsWith('mp4a') || c === 'aac') return 'AAC';
  if (c === 'mp3' || ext === 'mp3') return 'MP3';
  if (c.startsWith('vorbis')) return 'Vorbis';
  if (c.startsWith('flac')) return 'FLAC';
  return c ? c.toUpperCase() : null;
}

// Is YouTube Music's copy better than SoundCloud's? A higher bitrate (by a margin, so 128 vs 130
// doesn't count), or the same bitrate at a higher sample rate.
function isBetter(sc, yt) {
  if (!yt || !yt.abr) return false;
  if (!sc) return true;
  if (sc.original) return false;
  const s = sc.abr || 0;
  if (yt.abr >= s + 16) return true;
  return yt.abr >= s && (yt.asr || 0) > (sc.asr || 0);
}

// "48 kHz · 160 kbps Opus"
function qualityLabel(q) {
  if (!q) return '';
  if (q.original) return 'Original file';
  const khz = q.asr ? `${Math.round(q.asr / 100) / 10} kHz` : null;
  return [khz, q.abr ? `${q.abr} kbps` : null].filter(Boolean).join(' · ') + (q.codec ? ` ${q.codec}` : '');
}

module.exports = { norm, similar, splitTitle, pickMatch, bestAudio, isBetter, qualityLabel };
