// Trimmer: the pure parts (no Electron, no files): reading ffprobe's answers, segment maths, keyframes,
// the waveform, and the ffmpeg arguments for each cut. main.js runs ffprobe / ffmpeg with these.
//
// Cut modes
//   keyframe  Lossless and fast: streams are copied. A cut can only start on a keyframe, so each
//             segment starts at the keyframe at or before its start (the screen shows where).
//   exact     Re-encodes the segment: starts and ends on the exact frame. Slower; quality stays high
//             (x264 CRF 18 / VP9 / the audio format's own encoder).

const AUDIO_ONLY_EXTS = ['mp3', 'm4a', 'aac', 'flac', 'wav', 'ogg', 'oga', 'opus', 'wma', 'aiff', 'aif', 'ape', 'm4b'];
// Containers ffmpeg can re-encode into here; anything else (AVI, WMV, FLV, MPG …) becomes MP4 in exact mode.
const EXACT_EXTS = ['mp4', 'mov', 'mkv', 'webm', 'm4v', 'mp3', 'm4a', 'aac', 'flac', 'wav', 'ogg', 'opus'];

const num = (v) => (v == null || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
const fps = (r) => {
  const m = /^(\d+)\/(\d+)$/.exec(String(r || ''));
  return m && Number(m[2]) ? Number(m[1]) / Number(m[2]) : num(r);
};
const LANG = { eng: 'en', spa: 'es', fre: 'fr', fra: 'fr', ger: 'de', deu: 'de', ita: 'it', jpn: 'ja', kor: 'ko', por: 'pt', rus: 'ru', chi: 'zh', zho: 'zh', und: null };

/**
 * ffprobe -show_streams -show_format JSON → what the Trimmer shows.
 * → { duration, size, format, fps, width, height, hasVideo, tracks: [{ index, type, codec, label, lang, on, cover }] }
 */
function parseProbe(json) {
  const streams = (json && json.streams) || [];
  const format = (json && json.format) || {};
  const tracks = [];
  const count = { video: 0, audio: 0, subtitle: 0 };
  let main = null;
  for (const s of streams) {
    const type = s.codec_type;
    if (!['video', 'audio', 'subtitle'].includes(type)) continue; // data / attachments aren't offered
    const cover = type === 'video' && !!(s.disposition && s.disposition.attached_pic);
    const tags = s.tags || {};
    const lang = tags.language in LANG ? LANG[tags.language] : tags.language || null;
    const codec = String(s.codec_name || '?').toUpperCase().replace('H264', 'H.264').replace('HEVC', 'H.265');
    const n = ++count[type];
    let label;
    if (cover) label = 'Cover art';
    else if (type === 'video') label = `V${count.video > 1 ? n : ''} · ${codec}${s.height ? ` ${s.height}p` : ''}`;
    else if (type === 'audio') label = `A${n} · ${codec}${lang ? ` ${lang}` : ''}${tags.title ? ` ${tags.title}` : ''}`;
    else label = `S${n} · ${codec}${lang ? ` ${lang}` : ''}${tags.title ? ` ${tags.title}` : ''}`;
    // On by default: the first video, every audio track, the cover. Subtitles: the first one.
    const on = cover || type === 'audio' || (type === 'video' && !main) || (type === 'subtitle' && n === 1);
    tracks.push({ index: s.index, type, codec, label, lang, on, cover });
    if (type === 'video' && !cover && !main) main = s;
  }
  return {
    duration: num(format.duration) || Math.max(0, ...streams.map((s) => num(s.duration) || 0)),
    size: num(format.size),
    format: format.format_name || null,
    fps: main ? fps(main.avg_frame_rate) || fps(main.r_frame_rate) || 30 : null,
    width: main ? main.width || null : null,
    height: main ? main.height || null : null,
    hasVideo: !!main,
    tracks,
  };
}

// ffprobe "-show_entries packet=pts_time,flags -of csv=p=0" on the video stream → keyframe times (sorted).
function parseKeyframes(text) {
  const out = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    const [t, flags] = line.split(',');
    if (flags && flags.includes('K')) { const v = Number(t); if (Number.isFinite(v)) out.push(v); }
  }
  return out.sort((a, b) => a - b);
}

// The keyframe at or before t (dir -1) / after t (dir 1); null when there's none that way.
function keyframeNear(kfs, t, dir) {
  if (!kfs || !kfs.length) return null;
  if (dir < 0) { let best = null; for (const k of kfs) { if (k <= t + 1e-6) best = k; else break; } return best; }
  for (const k of kfs) if (k > t + 1e-6) return k;
  return null;
}

// Keyframe mode with a video track: each segment starts on the keyframe at or before its start (the
// only place a stream copy can begin). Seeking to exactly that keyframe keeps the length right.
function keyframeStarts(segs, kfs) {
  if (!kfs || !kfs.length) return segs;
  return segs.map(([a, b]) => { const k = keyframeNear(kfs, a + 1e-3, -1); return [k == null ? a : k, b]; });
}

// Segments: sorted by start, clamped to [0, duration], empty ones dropped. Each is [start, end].
function cleanSegments(segs, duration) {
  return (segs || [])
    .map(([a, b]) => [Math.max(0, Math.min(a, b)), Math.min(duration, Math.max(a, b))])
    .filter(([a, b]) => b - a >= 0.05)
    .sort((x, y) => x[0] - y[0]);
}

// "Cut away": the parts between the segments (overlaps merged).
function invertSegments(segs, duration) {
  const merged = [];
  for (const [a, b] of cleanSegments(segs, duration)) {
    const last = merged[merged.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b); else merged.push([a, b]);
  }
  const out = [];
  let at = 0;
  for (const [a, b] of merged) { if (a - at >= 0.05) out.push([at, a]); at = b; }
  if (duration - at >= 0.05) out.push([at, duration]);
  return out;
}

// Raw signed 16-bit mono samples → `bins` peak levels (0…1), for the timeline's waveform.
function peaks(buf, bins) {
  const n = Math.floor(buf.length / 2);
  const out = new Array(bins).fill(0);
  if (!n) return out;
  const per = n / bins;
  for (let b = 0; b < bins; b++) {
    let max = 0;
    const from = Math.floor(b * per);
    const to = Math.min(n, Math.max(from + 1, Math.floor((b + 1) * per)));
    for (let i = from; i < to; i++) { const v = Math.abs(buf.readInt16LE(i * 2)); if (v > max) max = v; }
    out[b] = Math.round((max / 32768) * 1000) / 1000;
  }
  return out;
}

// The output's extension: the input's, except exact mode into a container we don't encode to.
function outputExt(inputExt, mode) {
  const e = String(inputExt || '').replace(/^\./, '').toLowerCase() || 'mp4';
  return mode === 'exact' && !EXACT_EXTS.includes(e) ? 'mp4' : e;
}

// Encoders for exact mode, by output container.
function encoders(ext) {
  const video = ext === 'webm'
    ? ['libvpx-vp9', '-crf', '32', '-b:v', '0', '-row-mt', '1', '-deadline', 'good', '-cpu-used', '4']
    : ['libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p'];
  const audio = { webm: ['libopus', '-b:a', '160k'], ogg: ['libopus', '-b:a', '160k'], opus: ['libopus', '-b:a', '160k'],
    mp3: ['libmp3lame', '-q:a', '2'], flac: ['flac'], wav: ['pcm_s16le'] }[ext] || ['aac', '-b:a', '192k'];
  const sub = { mp4: 'mov_text', mov: 'mov_text', m4v: 'mov_text', mkv: 'copy', webm: 'webvtt' }[ext] || null;
  return { video, audio, sub };
}

/**
 * ffmpeg arguments for one cut.
 * o: { input, start, end, mode: 'keyframe'|'exact', tracks: [probe track …] (the ones to keep), ext, out }
 */
function cutArgs(o) {
  const length = Math.max(0.05, o.end - o.start);
  const args = ['-hide_banner', '-nostdin', '-y', '-ss', o.start.toFixed(3), '-i', o.input, '-t', length.toFixed(3)];
  const enc = encoders(o.ext);
  let outIndex = 0;
  const codec = [];
  for (const t of o.tracks) {
    if (o.mode === 'exact' && t.type === 'subtitle' && !enc.sub) continue; // this container can't hold it
    args.push('-map', `0:${t.index}`);
    if (o.mode === 'exact') {
      if (t.type === 'video') codec.push(`-c:${outIndex}`, ...(t.cover ? ['copy'] : enc.video));
      else if (t.type === 'audio') codec.push(`-c:${outIndex}`, ...enc.audio);
      else codec.push(`-c:${outIndex}`, enc.sub);
    }
    outIndex++;
  }
  if (o.mode === 'exact') args.push(...codec);
  // Stream copy. ffmpeg's own timestamp handling is left on: "-avoid_negative_ts make_zero" shifts every
  // track when a subtitle cue began before the cut, so audio and video would start late.
  else args.push('-c', 'copy');
  // Keep the file's tags (title, artist …); chapters would point at the wrong times, so they're dropped.
  args.push('-map_metadata', '0', '-map_chapters', '-1');
  if (['mp4', 'mov', 'm4v', 'm4a'].includes(o.ext)) args.push('-movflags', '+faststart');
  args.push(o.out);
  return args;
}

// The concat demuxer's list file for joining parts (paths quoted for ffmpeg).
function concatList(files) {
  return files.map((f) => `file '${String(f).replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n') + '\n';
}

// "00:01:12.480" / "1:12.48" / "72.48" → seconds; null when it isn't a time.
function toSeconds(text) {
  const parts = String(text || '').trim().split(':');
  if (!parts.length || parts.length > 3 || parts.some((p) => !/^\d+(\.\d+)?$/.test(p))) return null;
  return parts.reduce((s, p) => s * 60 + Number(p), 0);
}

module.exports = { parseProbe, parseKeyframes, keyframeNear, keyframeStarts, cleanSegments, invertSegments, peaks, outputExt, encoders, cutArgs, concatList, toSeconds, AUDIO_ONLY_EXTS };
