// The Video section's playback plans (main.js runs them; src/video-player.js is the player).
// A file plays one of three ways:
//   direct    — the built-in player plays it as it is (MP4 / MOV / WebM with H.264, VP9, AV1 …);
//   remux     — ffmpeg repacks it as it plays (MKV, another audio track, AC3 / DTS sound), the picture
//               copied as it is: quick, no quality lost;
//   transcode — the built-in player can't show its picture (H.265 without support, 10-bit H.264, MPEG-2,
//               WMV, DivX …): ffmpeg converts it as it plays (heavier on the processor).
// Remuxed and transcoded streams start where you seek to (a remux at the keyframe just before it, so its
// clock is exact), so the player keeps an offset: the file's time = offset + where the stream is.

const LANG = { eng: 'English', jpn: 'Japanese', spa: 'Spanish', fre: 'French', fra: 'French', ger: 'German', deu: 'German', ita: 'Italian',
  por: 'Portuguese', rus: 'Russian', chi: 'Chinese', zho: 'Chinese', kor: 'Korean', ara: 'Arabic', hin: 'Hindi', dut: 'Dutch', nld: 'Dutch',
  pol: 'Polish', swe: 'Swedish', nor: 'Norwegian', dan: 'Danish', fin: 'Finnish', tur: 'Turkish', gre: 'Greek', ell: 'Greek', heb: 'Hebrew',
  tha: 'Thai', vie: 'Vietnamese', ind: 'Indonesian', may: 'Malay', msa: 'Malay', ukr: 'Ukrainian', cze: 'Czech', ces: 'Czech', hun: 'Hungarian', und: null };
const VIDEO_EXT = ['mp4', 'm4v', 'mkv', 'webm', 'mov', 'avi', 'wmv', 'flv', 'ts', 'm2ts', 'mts', 'mpg', 'mpeg', 'ogv', '3gp', 'vob', 'divx', 'f4v', 'asf'];
const SUB_EXT = ['srt', 'vtt', 'ass', 'ssa', 'sub'];
// Subtitles drawn as pictures (Blu-ray, DVD, DVB): not shown yet.
const PICTURE_SUBS = ['hdmv_pgs_subtitle', 'pgssub', 'dvd_subtitle', 'dvdsub', 'dvb_subtitle', 'dvbsub', 'xsub'];
// What the built-in player plays as it is (sound in any of these containers; pictures checked by codec).
const DIRECT_CONTAINERS = /(^|,)(mov|mp4|m4a|3gp|3g2|mj2|webm|matroska)(,|$)/; // (ffprobe names MP4 "mov,mp4,…" and WebM "matroska,webm")
const AUDIO_OK = ['aac', 'mp3', 'opus', 'vorbis', 'flac'];
// What a stream (fed to the player's Media Source as MP4) can carry as it is; the rest becomes AAC.
const STREAM_AUDIO = ['aac', 'opus', 'flac'];
// Sound that lost nothing: a song in one of these is passed on as FLAC, so it still hasn't.
const LOSSLESS = /^(alac|wavpack|ape|tta|tak|shorten|pcm_\w+)$/;

const num = (x) => { const n = Number(x); return Number.isFinite(n) ? n : null; };
const rate = (r) => { const [a, b] = String(r || '').split('/').map(Number); return a && b ? a / b : num(r); };
const langOf = (t) => (t && t.language ? (t.language in LANG ? LANG[t.language] : t.language) : null);

// ffprobe's JSON (-show_streams -show_format -show_chapters) → what the player needs.
function probeInfo(json, file = '') {
  const streams = (json && json.streams) || [];
  const fmt = (json && json.format) || {};
  let video = null;
  const audio = [], subs = [];
  for (const s of streams) {
    const tags = s.tags || {}, disp = s.disposition || {};
    if (s.codec_type === 'video' && !disp.attached_pic && !video) {
      video = { codec: s.codec_name || '?', profile: s.profile || '', level: num(s.level) || 0, pix: s.pix_fmt || '', width: s.width || 0, height: s.height || 0,
        sar: /^\d+:\d+$/.test(s.sample_aspect_ratio || '') && !/^0:/.test(s.sample_aspect_ratio) ? s.sample_aspect_ratio : '1:1',
        fps: rate(s.avg_frame_rate) || rate(s.r_frame_rate) || 0, rotate: rotationOf(s) };
    } else if (s.codec_type === 'audio') {
      audio.push({ n: audio.length, codec: s.codec_name || '?', profile: s.profile || '', lang: langOf(tags), title: tags.title || '', ch: s.channels || 0, def: !!disp.default, ...(num(s.sample_rate) ? { rate: num(s.sample_rate) } : {}) });
    } else if (s.codec_type === 'subtitle') {
      subs.push({ n: subs.length, codec: s.codec_name || '?', lang: langOf(tags), title: tags.title || '', def: !!disp.default, forced: !!disp.forced,
        picture: PICTURE_SUBS.includes(s.codec_name) });
    }
  }
  const chapters = ((json && json.chapters) || []).map((c) => ({ start: num(c.start_time) || 0, end: num(c.end_time) || 0, title: (c.tags && c.tags.title) || '' }))
    .filter((c) => c.end > c.start);
  return {
    file,
    format: fmt.format_name || '',
    duration: num(fmt.duration) || Math.max(0, ...streams.map((s) => num(s.duration) || 0)),
    size: num(fmt.size) || 0,
    title: (fmt.tags && fmt.tags.title) || '',
    video, audio, subs, chapters,
  };
}
function rotationOf(s) {
  const t = s.tags && num(s.tags.rotate);
  if (t) return t;
  const sd = (s.side_data_list || []).find((d) => d.rotation != null);
  return sd ? num(sd.rotation) || 0 : 0;
}

// Can the built-in player show this picture? caps: what this computer's player says it can (hevc, av1).
function pictureOk(v, caps = {}) {
  if (!v) return true; // (sound only)
  const c = v.codec, tenBit = /10|12/.test(v.pix);
  if (c === 'h264') return !tenBit && !/4:4:4|High 10|High 4:2:2/i.test(v.profile);
  if (c === 'hevc') return !!caps.hevc;
  if (c === 'av1') return caps.av1 !== false;
  if (c === 'vp9') return true;
  if (c === 'vp8') return true;
  return false;
}
// How this file plays, with sound track a (its number among the audio tracks).
function plan(info, a = 0, caps = {}) {
  const tr = info.audio[a] || null;
  const soundOk = !tr || AUDIO_OK.includes(tr.codec);
  const au = tr ? (STREAM_AUDIO.includes(tr.codec) ? 'copy' : !info.video && LOSSLESS.test(tr.codec) ? 'flac' : 'aac') : 'none';
  if (!pictureOk(info.video, caps)) return { mode: 'transcode', audio: au };
  const container = (DIRECT_CONTAINERS.test(info.format) && !/matroska/.test(info.format)) || (/webm/.test(info.format) && /\.webm$/i.test(info.file));
  // (straight from the file: only its first sound track, in a container the player reads)
  if (container && soundOk && a === 0) return { mode: 'direct' };
  return { mode: 'remux', audio: au };
}

// A streamed video plays as two streams, its picture and its sound, each fed to the player in its own
// buffer at exactly the time in the file it starts at (so the two can't slip against each other: no
// shared start to get wrong). planStreams works out where each starts and where it goes; trackArgs is
// each one's ffmpeg (fragmented MP4, about a second a piece, on stdout).
const AAC_PRIMING = 1024 / 48000; // (an AAC encoder's lead-in: its sound plays that much late unless placed earlier)
function trackArgs(file, p, kind, ss = 0, a = 0, info = null) {
  const args = ['-hide_banner', '-nostdin', '-v', 'error'];
  if (ss > 0) args.push('-ss', ss.toFixed(3));
  args.push('-i', file);
  if (kind === 'v') {
    args.push('-map', '0:v:0', '-an', '-sn', '-dn', '-map_chapters', '-1', '-map_metadata', '-1');
    if (p.mode === 'transcode') {
      // (no bigger than 1080p, so it keeps up as it plays; no B-frames: it starts right on time)
      args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-g', '48', '-bf', '0');
      if (info && info.video && info.video.height > 1080) args.push('-vf', 'scale=-2:1080');
    } else {
      args.push('-c:v', 'copy');
      // The pixel shape the file's container says (an MKV can correct what's in the picture's own data,
      // and that's what players go by): written into the picture's data, or the player stretches it.
      const v = info && info.video, bsf = v && { h264: 'h264_metadata', hevc: 'hevc_metadata' }[v.codec];
      if (bsf && v.sar) args.push('-bsf:v', `${bsf}=sample_aspect_ratio=${v.sar.replace(':', '/')}`);
    }
  } else {
    args.push('-map', `0:a:${a}`, '-vn', '-sn', '-dn', '-map_chapters', '-1', '-map_metadata', '-1');
    const own = info && info.audio && info.audio[a];
    // (AAC from a .ts comes in broadcast wrapping, ADTS, which MP4 doesn't take: unwrapped; any other AAC goes through as it is)
    if (p.audio === 'copy') args.push('-c:a', 'copy', ...(own && own.codec === 'aac' ? ['-bsf:a', 'aac_adtstoasc'] : []));
    // (aresample async: a gap in the sound (two episodes joined, a cut) kept as silence by the file's
    // clock: re-encoding would otherwise close it up, and everything after would run early)
    else {
      // (one channel stays one: made into two, it comes out 3 dB quieter)
      const tr = (info && info.audio && info.audio[a]) || {}, ch = String(tr.ch === 1 ? 1 : 2);
      // (its own rate, halved until the player takes it: 192 kHz → 96)
      let hz = tr.rate || 48000;
      while (hz > 96000) hz /= 2;
      if (p.audio === 'flac') args.push('-c:a', 'flac', '-compression_level', '2', '-ac', ch, '-ar', String(Math.round(hz)), '-strict', '-2');
      else args.push('-c:a', 'aac', '-b:a', '192k', '-ac', ch, '-ar', '48000', '-af', 'aresample=async=1:first_pts=0');
    }
  }
  // (delay_moov: AAC in ADTS only says what it is with its first frame, and a start written before that leaves it out:
  // the player can't read it. No edit list with it: where the stream goes is the player's own offset)
  const late = kind === 'a' && p.audio === 'copy' && ((info && info.audio && info.audio[a]) || {}).codec === 'aac';
  args.push('-movflags', `frag_keyframe+empty_moov+default_base_moof${late ? '+delay_moov' : ''}`, ...(late ? ['-use_editlist', '0'] : []), '-frag_duration', '1000000', '-f', 'mp4', 'pipe:1');
  return args;
}
// Where a streamed video's picture and sound start, from the time T asked:
//   converted: both from T (the conversion starts exactly there);
//   repacked:  the picture from T (ffmpeg starts it at a keyframe before T: run.keyframe says which, K;
//              and it comes out run.delay later than that, B-frames), the sound from K, so the two are
//              loaded over the same stretch.
// run: { keyframe(t) → K | null, delay(t) → seconds } (main.js runs ffmpeg for them).
// → { mode, tracks: [{ kind: 'v' | 'a', ss, offset (where the player puts its start), mime }], note }
async function planStreams(info, p, T, a, run) {
  const tracks = [], mimes = trackMimes(info, p, a), hasA = !!info.audio[a] && p.audio !== 'none';
  const aLead = p.audio === 'aac' ? AAC_PRIMING : 0;
  // A copied sound track isn't cut where it's asked to start: ffmpeg keeps every packet from where the
  // jump landed (for a file with a picture: by its keyframe, often seconds earlier), so where it really
  // starts is asked (run.audioStart: its first packet's time). Converted sound starts exactly there.
  const aAt = async (ss) => {
    if (p.audio !== 'copy' || !run.audioStart) return ss - aLead;
    const A = await run.audioStart(ss);
    return A != null && A <= ss + 0.1 && A > ss - 120 ? A : ss;
  };
  if (!info.video) return { mode: p.mode, tracks: hasA ? [{ kind: 'a', ss: T, offset: await aAt(T), mime: mimes.a }] : [], note: 'sound only' };
  if (p.mode === 'transcode') {
    tracks.push({ kind: 'v', ss: T, offset: T, mime: mimes.v });
    if (hasA) tracks.push({ kind: 'a', ss: T, offset: await aAt(T), mime: mimes.a });
    return { mode: p.mode, tracks, note: `both from ${T.toFixed(3)}${hasA && p.audio === 'copy' ? ` · sound really from ${tracks[1].offset.toFixed(3)}` : ''}` };
  }
  let K = await run.keyframe(T);
  const found = K != null && K <= T + 0.1 && K > T - 120; // (a file's first frame can be a hair after 0)
  if (!found) K = T;
  const d = Math.max(0, Math.min(2, (await run.delay(T)) || 0));
  tracks.push({ kind: 'v', ss: T, offset: K - d, mime: mimes.v });
  if (hasA) tracks.push({ kind: 'a', ss: K, offset: await aAt(K), mime: mimes.a });
  return { mode: p.mode, tracks, note: `asked ${T.toFixed(3)} · picture's keyframe ${found ? K.toFixed(3) : '? (taken as asked)'} · its delay ${d.toFixed(3)} · sound from ${K.toFixed(3)}${hasA ? ` (really ${tracks[1].offset.toFixed(3)})` : ''}` };
}
// For measuring a repack's picture delay: its first frame alone, repacked (then firstPts on it).
function delayProbeArgs(file, ss = 0, info = null) {
  const args = ['-hide_banner', '-nostdin', '-v', 'error'];
  if (ss > 0) args.push('-ss', ss.toFixed(3));
  args.push('-i', file, '-map', '0:v:0', '-c:v', 'copy', '-frames:v', '1');
  const v = info && info.video, bsf = v && { h264: 'h264_metadata', hevc: 'hevc_metadata' }[v.codec];
  if (bsf && v.sar) args.push('-bsf:v', `${bsf}=sample_aspect_ratio=${v.sar.replace(':', '/')}`);
  args.push('-movflags', 'frag_keyframe+empty_moov+default_base_moof', '-f', 'mp4', 'pipe:1');
  return args;
}
// Where ffmpeg itself starts a copied picture when asked to start at ss (the keyframe it lands on):
// its first frame, with the file's own timestamps (-copyts), as framecrc text (keyframeOf reads it).
// The sound is then started at exactly that point, so the two begin together.
const keyframeArgs = (file, ss) => ['-hide_banner', '-nostdin', '-v', 'error', '-copyts', '-start_at_zero', '-ss', ss.toFixed(3), '-i', file, '-map', '0:v:0', '-c', 'copy', '-frames:v', '1', '-f', 'framecrc', '-'];
// Where a copied sound track really starts when asked to start at ss: its first packet, the same way.
const audioStartArgs = (file, ss, a = 0) => ['-hide_banner', '-nostdin', '-v', 'error', '-copyts', '-start_at_zero', ...(ss > 0 ? ['-ss', ss.toFixed(3)] : []), '-i', file, '-map', `0:a:${a}`, '-c', 'copy', '-frames:a', '1', '-f', 'framecrc', '-'];
// framecrc → the first frame's time (pts, in its timebase), or null.
function keyframeOf(text) {
  const tb = /#tb 0: (\d+)\/(\d+)/.exec(String(text));
  const line = String(text).split(/\r?\n/).find((l) => /^\s*0,/.test(l));
  if (!tb || !line) return null;
  const pts = Number(line.split(',')[2]);
  return Number.isFinite(pts) ? (pts * Number(tb[1])) / Number(tb[2]) : null;
}
// ffprobe's "pts_time" lines → the first, or 0.
const firstPts = (csv) => { const n = num(String(csv).split(/\r?\n/)[0]); return n != null && n > 0 ? n : 0; };

// Each stream's type for the player's Media Source: { v, a }.
function trackMimes(info, p, a = 0) {
  const v = info.video, hex = (n) => Math.max(0, Math.min(255, n)).toString(16).toUpperCase().padStart(2, '0');
  let vc = null;
  if (v && p.mode === 'transcode') vc = 'avc1.640033';
  else if (v) {
    const ten = /10/.test(v.pix);
    if (v.codec === 'h264') vc = `avc1.${({ Baseline: '42E0', 'Constrained Baseline': '42E0', Main: '4D40', Extended: '58A0' }[v.profile] || '6400')}${hex(v.level || 40)}`;
    else if (v.codec === 'hevc') vc = `hvc1.${ten ? '2.4' : '1.6'}.L${v.level || 120}.B0`;
    else if (v.codec === 'vp9') vc = ten ? 'vp09.02.40.10' : 'vp09.00.40.08';
    else if (v.codec === 'av1') vc = ten ? 'av01.0.08M.10' : 'av01.0.08M.08';
    else if (v.codec === 'vp8') vc = 'vp8';
    else vc = 'avc1.640033';
  }
  const tr = info.audio[a];
  let ac = null;
  if (tr && p.audio === 'aac') ac = 'mp4a.40.2';
  else if (tr && p.audio === 'flac') ac = 'flac';
  else if (tr && p.audio === 'copy') ac = { aac: /HE/.test(tr.profile) ? 'mp4a.40.5' : 'mp4a.40.2', opus: 'opus', flac: 'flac' }[tr.codec] || 'mp4a.40.2';
  return { v: vc ? `video/mp4; codecs="${vc}"` : null, a: ac ? `audio/mp4; codecs="${ac}"` : null };
}

// ffprobe's answer for "the keyframe at or before ss" (-read_intervals ss%+#40 … packet=pts_time,flags:
// the jump lands on it, so it's the first keyframe listed) → its time, or ss when there's none.
function keyframeAt(csv, ss) {
  for (const line of String(csv).split(/\r?\n/)) {
    const [t, flags] = line.split(',');
    const n = num(t);
    if (n != null && /K/.test(flags || '')) return Math.min(n, ss);
  }
  return ss;
}

// WebVTT → cues [{ start, end, text }] (the tags kept: <i>, <b>, <u>; the rest dropped).
function parseVtt(text) {
  const cues = [];
  const ts = (s) => { const m = /(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})/.exec(s); return m ? (Number(m[1] || 0) * 3600) + Number(m[2]) * 60 + Number(m[3]) + Number(m[4].padEnd(3, '0')) / 1000 : null; };
  const blocks = String(text || '').replace(/\r/g, '').split(/\n{2,}/);
  for (const b of blocks) {
    const lines = b.split('\n');
    const i = lines.findIndex((l) => l.includes('-->'));
    if (i < 0) continue;
    const [a, z] = lines[i].split('-->');
    const start = ts(a), end = ts(z);
    if (start == null || end == null || end <= start) continue;
    const body = lines.slice(i + 1).join('\n').replace(/<(?!\/?(i|b|u)>)[^>]*>/g, '').replace(/\{\\[^}]*\}/g, '').trim();
    const text = cleanBidi(body);
    if (text) cues.push({ start, end, text });
  }
  return cues.sort((x, y) => x.start - y.start);
}
// Some subtitles (Amazon's, often) wrap every English line in right-to-left marks, made for players
// that ignore them: shown as they are, a line reads "?Aren't you Patrick Star-", its ? . - flipped to
// the wrong ends. Lines with no right-to-left letters (Hebrew, Arabic…) lose those marks.
const RTL_LETTER = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/;
const BIDI_MARK = /[\u200E\u200F\u202A-\u202E\u2066-\u2069\u061C]/g;
function cleanBidi(text) {
  return String(text).split('\n').map((l) => (RTL_LETTER.test(l) ? l : l.replace(BIDI_MARK, ''))).join('\n').trim();
}

// When a seek bar preview is taken: n of them across the video.
function thumbTimes(duration) {
  const n = Math.max(12, Math.min(120, Math.round(duration / 10)));
  return Array.from({ length: n }, (_, i) => ((i + 0.5) * duration) / n);
}

// "1:02:03" / "4:05"
const clock = (s) => {
  s = Math.max(0, Math.floor(s || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`;
};


// ---------- Moving pictures (the MV badge) ----------
// Does a video really move, or is it a still (the cover with the song under it, "official audio")?
// Its keyframes only (nothing else decoded), each shrunk to 32 × 18 grey; frames compared one to the next.
// A still differs by ~0 (encoder noise), a real video by 3 and up, a slideshow ~6 (counted as moving).
// Few keyframes (a short clip): every 2 seconds of the first 2 minutes instead.
const MOTION_W = 32, MOTION_H = 18, MOTION_PX = MOTION_W * MOTION_H;
function motionArgs(file, dense = false) {
  return ['-hide_banner', '-nostdin', '-v', 'error', ...(dense ? [] : ['-skip_frame', 'nokey']), '-i', file, ...(dense ? ['-t', '120'] : []), '-map', '0:v:0',
    '-vf', `${dense ? 'fps=1/2,' : ''}scale=${MOTION_W}:${MOTION_H},format=gray`, '-fps_mode', 'passthrough', '-frames:v', '80', '-f', 'rawvideo', 'pipe:1'];
}
// raw grey frames → { frames, moving: share of pairs that changed, verdict: true | false | null (too few to tell) }
function motionOf(buf, { step = 1.5, share = 0.25 } = {}) {
  const n = Math.floor((buf ? buf.length : 0) / MOTION_PX);
  let pairs = 0, moved = 0;
  for (let i = 1; i < n; i++) {
    let s = 0;
    for (let j = 0; j < MOTION_PX; j++) s += Math.abs(buf[i * MOTION_PX + j] - buf[(i - 1) * MOTION_PX + j]);
    pairs++;
    if (s / MOTION_PX > step) moved++;
  }
  return { frames: n, moving: pairs ? moved / pairs : 0, verdict: pairs < 2 ? null : moved / pairs >= share };
}

// ---------- Episodes and shows ----------
// What a video file is, from its name (and its folders): an episode of a show (season, number, title) or
// not. "Show (1999) - S02E07-E08 - Title (1080p …)", "Show.S05E09.Title.1080p…", "Show 2x07", "Show -
// 07 [group]", "Season 2/Episode 7"… The show's name: what's before the episode's number, else its folder.
const QUALITY = /\b(2160p|1080p|720p|480p|4k|uhd|web-?dl|web-?rip|webrip|bluray|blu-ray|bdrip|brrip|hdtv|dvdrip|x26[45]|h\.?26[45]|hevc|avc|10bit|8bit|hdr|dv|aac|ac3|eac3|dts|ddp?5\.1|amzn|nf|dsnp|hmax|atvp|repack|proper|remux)\b/i;
const naturalCmp = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
const cleanName = (x) => String(x).replace(/\[[^\]]*\]/g, ' ').replace(/[._]+/g, ' ').replace(/\s+/g, ' ').trim();
const noYear = (x) => x.replace(/\(\s*(19|20)\d\d\s*\)/g, ' ').replace(/\s+(19|20)\d\d$/g, '').replace(/\s+/g, ' ').trim();
const showKey = (x) => noYear(x).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
function cutTitle(x) {
  let t = cleanName(x).replace(/^[\s\-–—:.]+/, '');
  const q = t.search(/\(|\[/);
  if (q >= 0) t = t.slice(0, q);
  const m = QUALITY.exec(t);
  if (m) t = t.slice(0, m.index);
  return t.replace(/[\s\-–—:.]+$/, '').trim();
}
function episodeOf(file) {
  const parts = String(file).split(/[\\/]/).filter(Boolean);
  const base = parts.pop() || '', name = base.replace(/\.[^.]+$/, '');
  const parent = parts[parts.length - 1] || '', grand = parts[parts.length - 2] || '';
  const folderSeason = (() => { const m = /\bseason\s*(\d{1,3})\b|^s(\d{1,2})$|\bS(\d{1,2})\b(?!E)/i.exec(parent); return m ? Number(m[1] || m[2] || m[3]) : null; })();
  const pats = [
    [/\bS(\d{1,2})[\s._-]*E(\d{1,3})(?:[\s._-]*-?[\s._-]*E?(\d{1,3})(?!\d))?/i, (m) => [Number(m[1]), Number(m[2]), m[3] ? Number(m[3]) : null]],
    [/\b(\d{1,2})x(\d{2,3})\b/i, (m) => [Number(m[1]), Number(m[2]), null]],
    [/\bseason\s*(\d{1,2})\D{0,6}?episode\s*(\d{1,3})/i, (m) => [Number(m[1]), Number(m[2]), null]],
    [/\b(?:episode|ep)[\s._]*(\d{1,3})\b/i, (m) => [folderSeason || 1, Number(m[1]), null]],
    [/\s-\s(\d{1,3})(?:v\d)?(?=\s|$|\s*[([])/, (m) => [folderSeason || 1, Number(m[1]), null]],
  ];
  const cleaned = cleanName(name);
  for (const [re, get] of pats) {
    const m = re.exec(cleaned);
    if (!m) continue;
    const [season, ep, ep2] = get(m);
    let show = cleaned.slice(0, m.index).replace(/[\s\-–—:.]+$/, '').trim();
    if (!show) show = cleanName(folderSeason != null || /^(season|specials?)\b/i.test(parent) ? grand : parent);
    // (a folder named like the episode's own: "Show S02 (1080p …)" — its name up to the season)
    show = cutTitle(show.replace(/\bS\d{1,2}\b.*$/i, '').replace(/\bseason\s*\d+.*$/i, '')) || show;
    return { show: noYear(show), key: showKey(show), season, ep, ep2, title: cutTitle(cleaned.slice(m.index + m[0].length)) };
  }
  return null;
}
// Files (as the sidebar has them: { file, name, … }) → shows (2 or more episodes, or 1 in a season folder)
// and everything else. Shows by name; seasons and episodes in order.
function groupShows(files) {
  const by = new Map(), rest = [];
  for (const f of files) {
    const e = episodeOf(f.file);
    if (!e) { rest.push(f); continue; }
    if (!by.has(e.key)) by.set(e.key, { key: e.key, name: e.show, eps: [] });
    by.get(e.key).eps.push({ ...f, ...e });
  }
  const shows = [];
  for (const s of by.values()) {
    if (s.eps.length < 2) { rest.push(...s.eps.map(({ show, key, season, ep, ep2, title, ...f }) => f)); continue; }
    s.eps.sort((a, b) => a.season - b.season || a.ep - b.ep || naturalCmp(a.name, b.name));
    const seasons = new Map();
    for (const e of s.eps) { if (!seasons.has(e.season)) seasons.set(e.season, []); seasons.get(e.season).push(e); }
    shows.push({ key: s.key, name: s.name, count: s.eps.length, seasons: [...seasons].map(([n, eps]) => ({ n, eps })) });
  }
  shows.sort((a, b) => naturalCmp(a.name, b.name));
  return { shows, rest };
}
const { norm } = require('./title-match');
// A film, by its name: "Some Movie (2010)", "Some.Movie.2010.1080p.BluRay", "Some Movie [2010]" → { title, year };
// else null. (An episode, a year alone, or a name that's only a date isn't one.)
function movieOf(file) {
  const parts = String(file || '').split(/[\\/]/), name = parts.pop().replace(/\.[^.]+$/, '');
  if (episodeOf(file)) return null;
  const own = movieNamed(name);
  if (own) return own;
  // The folder's name, when it's a film's ("Some Movie (2010)\\some movie.mkv") and the file's is the same one's
  // (not its trailers and extras).
  const up = /^(.+?)[\s._-]*[([]((?:19[2-9]|20[0-9])\d)[)\]]/.exec(parts.pop() || ''), up2 = up && movieNamed(`${up[1]} (${up[2]})`);
  return up2 && (norm(name).startsWith(norm(up2.title)) || /^(movie|film|main)$/i.test(name)) && !/\b(trailer|sample|extras?|featurette|behind the scenes|deleted)\b/i.test(name) ? up2 : null;
}
function movieNamed(name) {
  const RELEASE = /^(?:(?:\d{3,4}p|4k|uhd|hdr\d*|dv|bluray|blu ray|bdrip|brrip|web ?dl|webrip|web|hdtv|dvdrip|remux|x26[45]|h ?26[45]|hevc|av1|aac\d?(?: \d)?|ac3|dts(?: hd)?|ddp?\d?(?: \d)?|atmos|truehd|10bit|extended|unrated|remastered|directors cut|imax|proper|repack|multi|subs?|[\[\]()-]|\w+-\w+)(?:\s+|$))+$/i;
  const dotted = !/\s/.test(name) && /\./.test(name);
  let best = null;
  // (the year: in brackets, or followed by release words, or a dotted release name; the last such one)
  for (const m of name.matchAll(/([([]?)((?:19[2-9]|20[0-9])\d)([)\]]?)(?=[\s._-]|$)/g)) {
    const year = Number(m[2]);
    if (year > new Date().getFullYear() + 1 || !m.index) continue;
    const title = name.slice(0, m.index).replace(/[._]+/g, ' ').replace(/\s+/g, ' ').replace(/[\s-]+$/, '').trim();
    const after = name.slice(m.index + m[0].length).replace(/[._]+/g, ' ').trim();
    const bracketed = !!(m[1] && m[3]);
    if (!title || (/^\d+$/.test(title) && !bracketed)) continue;
    if (after && !RELEASE.test(after)) continue;
    if (!bracketed && !after && !dotted) continue;
    best = { title, year };
  }
  return best;
}
// Videos in one folder in watching order: episodes by season and number, the rest by name (numbers as numbers).
function watchOrder(files) {
  const key = (f) => { const e = episodeOf(typeof f === 'string' ? f : f.file); return e ? [0, e.season, e.ep] : [1, 0, 0]; };
  const nm = (f) => String(typeof f === 'string' ? f : f.file).split(/[\\/]/).pop();
  return files.slice().sort((a, b) => { const x = key(a), y = key(b); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2] || naturalCmp(nm(a), nm(b)); });
}
const epLabel = (e) => (e ? `S${String(e.season).padStart(2, '0')}E${String(e.ep).padStart(2, '0')}${e.ep2 ? `-E${String(e.ep2).padStart(2, '0')}` : ''}` : '');

module.exports = { episodeOf, movieOf, groupShows, watchOrder, epLabel, naturalCmp, motionArgs, motionOf, audioStartArgs, cleanBidi, VIDEO_EXT, SUB_EXT, PICTURE_SUBS, AAC_PRIMING, probeInfo, pictureOk, plan, trackMimes, trackArgs, planStreams, delayProbeArgs, firstPts, keyframeArgs, keyframeOf, keyframeAt, parseVtt, thumbTimes, clock };
