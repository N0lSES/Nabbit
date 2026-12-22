// The Video section's streams, run for real with ffmpeg: is the picture in step with the sound?
// Test videos have a white flash and a beep at the same moments (every 4 s); each is streamed the way the
// app streams it (video-player.js: planStreams, trackArgs, the same ffmpeg jumps main.js runs), placed
// where the player places it, and the flashes and beeps found again: they must still line up.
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
const has = (e) => new RegExp(`\\s${e}\\s`).test(encoders);
const run = (cmd, args, o = {}) => execFileSync(cmd, args, { maxBuffer: 1 << 27, stdio: ['pipe', 'pipe', 'ignore'], ...o });

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nabbit-vsync-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

const EVERY = 4, LEN = 22, TOL = 0.045; // (about a frame at 24 fps)
const flashV = `testsrc2=s=320x180:r=24:d=${LEN},drawbox=x=0:y=0:w=iw:h=ih:color=white:t=fill:enable='lt(mod(t+0.001\\,${EVERY})\\,0.03)'`;
const beepA = (d = LEN, sr = 48000) => `aevalsrc='if(lt(mod(t\\,${EVERY})\\,0.03)\\,0.8*sin(2*PI*1000*t)\\,0)':s=${sr}:d=${d}`;
function make(name, vArgs, aArgs, { audio = beepA() } = {}) {
  const f = path.join(dir, name);
  run(FF, ['-v', 'error', '-y', '-f', 'lavfi', '-i', flashV, '-f', 'lavfi', '-i', audio, ...vArgs, ...aArgs, f]);
  return f;
}
const H264 = (g = 120) => ['-c:v', 'libx264', '-preset', 'ultrafast', '-g', String(g), '-bf', '3', '-pix_fmt', 'yuv420p'];

function info(file) {
  return V.probeInfo(JSON.parse(run(FP, ['-v', 'error', '-show_streams', '-show_format', '-show_chapters', '-of', 'json', file]).toString()), file);
}
// main.js's runs (vp-src), the same ffmpeg asks
function runs(file, inf) {
  return {
    keyframe: async (t) => { try { return V.keyframeOf(run(FF, V.keyframeArgs(file, t)).toString()); } catch { return null; } },
    audioStart: async (t) => { try { return V.keyframeOf(run(FF, V.audioStartArgs(file, t, 0)).toString()); } catch { return null; } },
    delay: async (t) => {
      const one = run(FF, V.delayProbeArgs(file, t, inf));
      return V.firstPts(run(FP, ['-v', 'error', '-i', 'pipe:0', '-select_streams', 'v:0', '-show_entries', 'packet=pts_time', '-of', 'csv=p=0'], { input: one }).toString());
    },
  };
}
// Streamed from T as the player gets it → { flashes, beeps } (times in the video, where the player shows / plays them)
async function stream(file, T, force = null) {
  const inf = info(file);
  const p = V.plan(inf, 0, {});
  if (force) { p.mode = force; p.audio = p.audio || V.plan({ ...inf, video: null, format: '' }, 0).audio || 'none'; }
  const pl = await V.planStreams(inf, p, T, 0, runs(file, inf));
  const out = { mode: p.mode, audio: p.audio, note: pl.note, flashes: [], beeps: [] };
  for (const tr of pl.tracks) {
    const o = path.join(dir, `out-${tr.kind}.mp4`);
    const args = V.trackArgs(file, p, tr.kind, tr.ss, 0, inf);
    args[args.length - 1] = o;
    run(FF, ['-y', ...args]);
    if (tr.kind === 'v') {
      const pts = run(FP, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'frame=best_effort_timestamp_time', '-of', 'csv=p=0', o]).toString().trim().split(/\s+/).map(Number);
      const raw = run(FF, ['-v', 'error', '-i', o, '-vf', 'scale=8:8,format=gray', '-fps_mode', 'passthrough', '-f', 'rawvideo', '-']);
      for (let i = 0; i < raw.length / 64; i++) {
        let s = 0;
        for (let j = 0; j < 64; j++) s += raw[i * 64 + j];
        if (s / 64 > 200) out.flashes.push(tr.offset + pts[i]);
      }
    } else {
      const raw = run(FF, ['-v', 'error', '-i', o, '-f', 's16le', '-ac', '1', '-ar', '48000', '-']);
      const x = new Int16Array(raw.buffer, raw.byteOffset, raw.length >> 1);
      let last = -1e9;
      for (let i = 0; i < x.length; i++) if (Math.abs(x[i]) > 8000 && i - last > 48000) { out.beeps.push(tr.offset + i / 48000); last = i; }
    }
  }
  return out;
}
// Every flash from T on has its beep (and is where it was in the file: a multiple of 4 s).
function inStep(r, T, label) {
  const fl = r.flashes.filter((t) => t >= T - 0.01);
  assert.ok(fl.length >= 2, `${label}: flashes seen (${r.note})`);
  for (const f of fl.slice(0, 4)) {
    const b = r.beeps.find((x) => Math.abs(x - f) < 1);
    // (the file's very first beep: some encoders (Opus) trim their start-up, cutting most of it off)
    if (b == null && f < 0.05) continue;
    assert.ok(b != null, `${label}: a beep with the flash at ${f.toFixed(3)} (${r.note})`);
    assert.ok(Math.abs(b - f) <= TOL, `${label}: picture and sound ${((b - f) * 1000).toFixed(0)} ms apart at ${f.toFixed(3)} (${r.note})`);
    const want = Math.round(f / EVERY) * EVERY;
    assert.ok(Math.abs(f - want) <= TOL, `${label}: the flash shows at ${f.toFixed(3)}, not ${want} (${r.note})`);
  }
}
const SEEKS = [0, 6.3, 9.97, 16.0]; // (the start, mid-way between keyframes, just before one, on one)
const need = (...e) => (!FF || !FP ? 'no ffmpeg' : e.find((x) => !has(x)) ? `ffmpeg without ${e.find((x) => !has(x))}` : false);

test('in step: MP4, B-frames, AAC copied (streamed, not direct)', { skip: need('libx264', 'aac') }, async () => {
  const f = make('bf.mp4', H264(120), ['-c:a', 'aac', '-b:a', '128k']);
  for (const T of SEEKS) inStep(await stream(f, T, 'remux'), T, `remux from ${T}`);
});
test('in step: MKV, B-frames, Opus copied', { skip: need('libx264', 'libopus') }, async () => {
  const f = make('opus.mkv', H264(96), ['-c:a', 'libopus', '-b:a', '96k']);
  for (const T of SEEKS) { const r = await stream(f, T); assert.strictEqual(r.mode, 'remux'); inStep(r, T, `opus from ${T}`); }
});
test('in step: MKV, AC-3 converted to AAC', { skip: need('libx264', 'ac3') }, async () => {
  const f = make('ac3.mkv', H264(72), ['-c:a', 'ac3', '-b:a', '192k']);
  for (const T of SEEKS) { const r = await stream(f, T); assert.strictEqual(r.audio, 'aac'); inStep(r, T, `ac3 from ${T}`); }
});
test('in step: MP3 sound at 44.1 kHz converted', { skip: need('libx264', 'libmp3lame') }, async () => {
  const f = make('mp3.mkv', H264(48), ['-c:a', 'libmp3lame', '-b:a', '128k'], { audio: beepA(LEN, 44100) });
  for (const T of SEEKS) inStep(await stream(f, T), T, `mp3 from ${T}`);
});
test('in step: picture converted (HEVC this player can’t show), FLAC copied', { skip: need('libx265', 'flac') }, async () => {
  const f = make('hevc.mkv', ['-c:v', 'libx265', '-preset', 'ultrafast', '-x265-params', 'keyint=96:bframes=3:log-level=none', '-pix_fmt', 'yuv420p'], ['-c:a', 'flac']);
  for (const T of [0, 9.97, 13.0]) { const r = await stream(f, T); assert.strictEqual(r.mode, 'transcode'); inStep(r, T, `hevc from ${T}`); }
});
test('in step: converted with the sound copied (AAC)', { skip: need('libx264', 'aac') }, async () => {
  const f = path.join(dir, 'bf.mp4');
  if (!fs.existsSync(f)) make('bf.mp4', H264(120), ['-c:a', 'aac', '-b:a', '128k']);
  for (const T of [6.3, 13.0]) inStep(await stream(f, T, 'transcode'), T, `transcode from ${T}`);
});
test('in step: a gap in the sound (two episodes joined) stays a gap', { skip: need('libx264', 'ac3') }, async () => {
  // The sound stops for 2 s mid-way (no packets at all), the picture carries on.
  const a = make('a1.mkv', H264(48), ['-c:a', 'ac3', '-b:a', '192k']);
  const f = path.join(dir, 'gap.mkv');
  run(FF, ['-v', 'error', '-y', '-i', a, '-filter_complex', "[0:a]aselect='not(between(t\\,10\\,12))'[s]", '-map', '0:v', '-map', '[s]', '-c:v', 'copy', '-c:a', 'ac3', '-b:a', '192k', f]);
  const gaps = run(FP, ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'packet=pts_time', '-of', 'csv=p=0', f]).toString().trim().split(/\s+/).map(Number);
  const jump = gaps.some((t, i) => i && t - gaps[i - 1] > 1.5);
  if (!jump) return; // (this ffmpeg closed the gap when writing it: nothing to test here)
  for (const T of [6.3, 13.0]) inStep(await stream(f, T), T, `gap from ${T}`);
});
test('a copied sound track starts where it really starts (the jump lands early)', { skip: need('libx264', 'aac') }, async () => {
  const f = path.join(dir, 'bf.mp4');
  if (!fs.existsSync(f)) make('bf.mp4', H264(120), ['-c:a', 'aac', '-b:a', '128k']);
  const inf = info(f), p = { mode: 'remux', audio: 'copy' };
  const pl = await V.planStreams(inf, p, 9.3, 0, runs(f, inf));
  const a = pl.tracks.find((t) => t.kind === 'a');
  assert.ok(a.offset < a.ss, `placed before where it was asked from (${pl.note})`);
});
