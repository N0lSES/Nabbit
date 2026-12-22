// The Video section with real files and ffmpeg: the picture's shape kept, each way of streaming giving
// what it says it gives, subtitles and chapters read, and the MV badge's moving-pictures check.
// Skipped when ffmpeg isn't there (or lacks an encoder a case needs).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const V = require('../lib/video/video-player.js');

const bin = (mod, name) => {
  try { const m = require(mod); const p = typeof m === 'string' ? m : m.path; if (p && fs.existsSync(p)) return p; } catch { /* not installed */ }
  try { execFileSync(name, ['-version'], { stdio: 'ignore' }); return name; } catch { return null; }
};
const FF = bin('ffmpeg-static', 'ffmpeg');
const FP = bin('ffprobe-static', 'ffprobe');
const encoders = (() => { try { return execFileSync(FF, ['-hide_banner', '-encoders'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString(); } catch { return ''; } })();
const need = (...e) => (!FF || !FP ? 'no ffmpeg' : e.find((x) => !new RegExp(`\\s${x}\\s`).test(encoders)) ? `ffmpeg without ${e.find((x) => !new RegExp(`\\s${x}\\s`).test(encoders))}` : false);
const run = (cmd, args, o = {}) => execFileSync(cmd, args, { maxBuffer: 1 << 27, stdio: ['pipe', 'pipe', 'ignore'], ...o });

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nabbit-vreal-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
const probe = (file) => JSON.parse(run(FP, ['-v', 'error', '-show_streams', '-show_format', '-show_chapters', '-of', 'json', file]).toString());
const info = (file) => V.probeInfo(probe(file), file);
const x264 = ['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p'];
function streamTo(file, p, kind, ss = 0) {
  const o = path.join(dir, `s-${kind}.mp4`);
  const args = V.trackArgs(file, p, kind, ss, 0, info(file));
  args[args.length - 1] = o;
  run(FF, ['-y', ...args]);
  return o;
}

test('an MKV whose container corrects the pixel shape keeps it when streamed', { skip: need('libx264') }, () => {
  // Square pixels in the picture's own data, 4:3 pixels (wide) by the container: players go by the container.
  const raw = path.join(dir, 'sq.mp4'), f = path.join(dir, 'wide.mkv');
  run(FF, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=480x360:r=24:d=3', ...x264, raw]);
  run(FF, ['-v', 'error', '-y', '-i', raw, '-c', 'copy', '-aspect', '16:9', f]);
  const inf = info(f);
  assert.strictEqual(inf.video.sar, '4:3', 'the container says 4:3 pixels');
  const o = streamTo(f, { mode: 'remux', audio: 'none' }, 'v');
  // (what the player goes by: the picture's own data, read alone without any container around it)
  const es = path.join(dir, 'wide.h264');
  run(FF, ['-v', 'error', '-y', '-i', o, '-c', 'copy', '-f', 'h264', es]);
  const s = probe(es).streams[0];
  assert.strictEqual(s.sample_aspect_ratio, '4:3', 'the stream keeps it (written into the picture\'s data)');
  assert.strictEqual(s.display_aspect_ratio, '16:9');
});

test('each way of streaming gives the codecs it tells the player', { skip: need('libx264', 'ac3', 'libopus', 'libvpx-vp9') }, () => {
  const ac3 = path.join(dir, 'ac3.mkv'), opus = path.join(dir, 'opus.webm');
  run(FF, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=24:d=3', '-f', 'lavfi', '-i', 'sine=d=3', ...x264, '-c:a', 'ac3', ac3]);
  run(FF, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=24:d=3', '-f', 'lavfi', '-i', 'sine=d=3', '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', '-c:a', 'libopus', opus]);
  const cases = [[ac3, null], [ac3, 'transcode'], [opus, 'remux'], [opus, 'transcode']];
  for (const [f, force] of cases) {
    if (!fs.existsSync(f)) continue;
    const inf = info(f), p = V.plan(inf, 0, { vp9: true });
    if (force) { p.mode = force; p.audio = p.audio || V.plan({ ...inf, video: null, format: '' }, 0).audio; }
    const m = V.trackMimes(inf, p, 0);
    const vs = probe(streamTo(f, p, 'v')).streams[0], as = probe(streamTo(f, p, 'a')).streams[0];
    const vWant = { avc1: 'h264', hvc1: 'hevc', vp09: 'vp9', av01: 'av1' }[/codecs="(\w+)/.exec(m.v)[1]];
    const aWant = { 'mp4a.40.2': 'aac', 'mp4a.40.5': 'aac', opus: 'opus', flac: 'flac' }[/codecs="([\w.]+)/.exec(m.a)[1]];
    assert.strictEqual(vs.codec_name, vWant, `${path.basename(f)} ${p.mode}: picture`);
    assert.strictEqual(as.codec_name, aWant, `${path.basename(f)} ${p.mode}: sound`);
    if (p.mode === 'transcode') assert.ok(!(vs.has_b_frames > 0), 'converted: no B-frames (starts right on time)');
  }
});

test('subtitles: in the file (SRT, ASS) and beside it, read as cues with the right times', { skip: need('libx264') }, () => {
  const srt = path.join(dir, 'movie.en.srt'), ass = path.join(dir, 'x.ass'), f = path.join(dir, 'movie.mkv');
  fs.writeFileSync(srt, '1\n00:00:01,000 --> 00:00:02,500\nHello <b>there</b>\n\n2\n00:00:03,250 --> 00:00:04,000\nSecond line\nand more\n');
  fs.writeFileSync(ass, '[Script Info]\nScriptType: v4.00+\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Default,Arial,20,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,2,0,2,10,10,10,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:02.00,0:00:03.00,Default,,0,0,0,,{\\i1}Styled{\\i0} text\n');
  run(FF, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=24:d=5', '-i', srt, '-i', ass, '-map', '0', '-map', '1', '-map', '2', ...x264, '-c:s', 'copy', '-metadata:s:s:0', 'language=eng', f]);
  const inf = info(f);
  assert.strictEqual(inf.subs.length, 2);
  assert.strictEqual(inf.subs[0].lang, 'English');
  const read = (args) => V.parseVtt(run(FF, ['-hide_banner', '-nostdin', '-v', 'error', ...args, '-f', 'webvtt', 'pipe:1']).toString());
  const s0 = read(['-i', f, '-map', '0:s:0']);
  assert.deepStrictEqual(s0.map((c) => [c.start, c.end]), [[1, 2.5], [3.25, 4]]);
  assert.strictEqual(s0[0].text, 'Hello <b>there</b>');
  assert.strictEqual(s0[1].text, 'Second line\nand more');
  const s1 = read(['-i', f, '-map', '0:s:1']);
  assert.deepStrictEqual(s1.map((c) => [c.start, c.end, c.text.replace(/<\/?i>/g, '')]), [[2, 3, 'Styled text']]);
  const side = read(['-i', srt]);
  assert.strictEqual(side.length, 2);
});

test('chapters are read with their names and times', { skip: need('libx264') }, () => {
  const meta = path.join(dir, 'ch.txt'), f = path.join(dir, 'ch.mkv');
  fs.writeFileSync(meta, ';FFMETADATA1\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=0\nEND=2000\ntitle=Opening\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=2000\nEND=5000\ntitle=Part Two\n');
  run(FF, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=24:d=5', '-i', meta, '-map_metadata', '1', '-map_chapters', '1', ...x264, f]);
  const ch = info(f).chapters;
  assert.strictEqual(ch.length, 2);
  assert.strictEqual(ch[1].title, 'Part Two');
  assert.ok(Math.abs(ch[1].start - 2) < 0.01);
  // (streamed copies carry no chapters of their own: the player has them from the file)
  const s = probe(streamTo(f, { mode: 'remux', audio: 'none' }, 'v'));
  assert.strictEqual((s.chapters || []).length, 0);
});

test('the MV badge: a still picture isn’t a music video, a moving one is', { skip: need('libx264') }, () => {
  const mk = (name, src, extra = []) => { const f = path.join(dir, name); run(FF, ['-v', 'error', '-y', '-f', 'lavfi', '-i', src, ...x264, ...extra, f]); return f; };
  const moves = (f) => { let r = V.motionOf(run(FF, V.motionArgs(f))); if (r.frames < 4) r = V.motionOf(run(FF, V.motionArgs(f, true))); return r.verdict; };
  assert.strictEqual(moves(mk('still.mp4', 'testsrc=s=640x360:r=24:d=40,trim=end_frame=1,loop=loop=-1:size=1,trim=duration=40', ['-g', '240', '-tune', 'stillimage'])), false, 'a still (the cover)');
  assert.strictEqual(moves(mk('black.mp4', 'color=c=black:s=640x360:r=24:d=40', ['-g', '240'])), false, 'black');
  assert.strictEqual(moves(mk('moving.mp4', 'testsrc2=s=640x360:r=24:d=40', ['-g', '48'])), true, 'a moving video');
  assert.strictEqual(moves(mk('clip.mp4', 'testsrc2=s=480x640:r=30:d=8', ['-g', '300'])), true, 'a short loop (one keyframe: checked every 2 s instead)');
});
