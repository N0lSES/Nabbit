const test = require('node:test');
const assert = require('node:assert');
const C = require('../lib/tools/compressor');

test('kinds of file', () => {
  assert.strictEqual(C.kindOf('C:\\a\\clip.MP4'), 'video');
  assert.strictEqual(C.kindOf('song.flac'), 'audio');
  assert.strictEqual(C.kindOf('IMG_2041.HEIC'), 'image');
  assert.strictEqual(C.kindOf('reaction.gif'), 'gif');
  assert.strictEqual(C.kindOf('contract.pdf'), 'pdf');
  assert.strictEqual(C.kindOf('notes.txt'), null);
});

test('video: size target and encoders', () => {
  // 10 MB over 60 s with 128k audio: (10·8000·0.96)/60 − 128 = 1152 kbit/s of video.
  assert.strictEqual(C.sizeBitrate(10, 60, 128), 1152);
  const four = C.sizePlan({ ...C.DEFAULTS.video, targetMB: 10 }, 60, { height: 2160, width: 3840, fps: 60 });
  assert.strictEqual(four.height, 900); // 1152 kbps of H.265: 4K60 → a 900p guess at 30 fps…
  assert.strictEqual(four.fps, 30);
  assert.deepStrictEqual(four.trial, [1440, 1080, 900, 720]); // …and these get trial-encoded and measured
  assert.deepStrictEqual(C.sizePlan({ ...C.DEFAULTS.video, targetMB: 25 }, 30, 1080).trial, []); // plenty of bits: no trial
  assert.strictEqual(C.sizePlan({ ...C.DEFAULTS.video, targetMB: 10 }, 60, 480).height, null); // already small
  assert.strictEqual(C.sizePlan({ ...C.DEFAULTS.video, targetMB: 10 }, 400, 1080).audioK, 32); // tight: audio shrinks
  assert.throws(() => C.sizePlan({ ...C.DEFAULTS.video, targetMB: 8 }, 3600, 1080), /Too long to fit in 8 MB/);
  const all = () => true;
  const cpuOnly = (e) => !/nvenc|amf/.test(e);
  assert.strictEqual(C.pickEncoder('h265', 'nvenc', all), 'hevc_nvenc');
  assert.strictEqual(C.pickEncoder('h265', 'nvenc', cpuOnly), 'libx265'); // no NVIDIA: falls back
  assert.strictEqual(C.pickEncoder('av1', 'cpu', (e) => e === 'libaom-av1'), 'libaom-av1');
  const s = { ...C.DEFAULTS.video, codec: 'h264', mode: 'size', targetMB: 10 };
  const p = C.videoPlan('in.mov', 'out.mp4', s, { duration: 60, hasAudio: true, audioCodec: 'aac', height: 1080, forceHeight: null }, all, 'log');
  assert.strictEqual(p.runs.length, 2); // two-pass x264
  assert.ok(p.runs[0].join(' ').includes('-b:v 1152k -maxrate 1728k -bufsize 3456k -pass 1') && p.runs[0].includes('-an') && p.runs[0].includes('aq-mode=3:aq-strength=0.8'));
  assert.ok(p.runs[1].join(' ').includes('-pass 2 -passlogfile log -c:a aac -b:a 128k'));
  const q = C.videoPlan('in.mov', 'out.mp4', { ...s, mode: 'quality', q: 62, height: 720, audio: 'keep' }, { duration: 60, hasAudio: true, audioCodec: 'aac' }, all, 'log');
  assert.strictEqual(q.runs.length, 1);
  const x5 = C.videoPlan('in.mov', 'o.mp4', { ...s, codec: 'h265' }, { duration: 60, hasAudio: false, height: 720 }, all, 'C:\\t\\pass');
  assert.ok(x5.runs[0].join(' ').includes('-preset slow') && x5.runs[0].join(' ').includes('yuv420p10le') && x5.runs[1].join(' ').includes('log-level=error:aq-mode=3:pass=2:stats=C\\:/t/pass.x265'));
  assert.ok(q.runs[0].join(' ').includes('scale=-2:720:flags=lanczos') && q.runs[0].join(' ').includes('-crf 24') && q.runs[0].join(' ').includes('-c:a copy'));
  const mute = C.videoPlan('in.mov', 'o.mp4', { ...s, mode: 'quality', audio: 'mute', codec: 'h265', hw: 'nvenc' }, { duration: 9, hasAudio: true }, all, 'l').runs[0].join(' ');
  assert.ok(mute.includes('hevc_nvenc') && mute.includes('-an') && !mute.includes('0:a:0'));
});

test('images, audio, GIF, PDF', () => {
  assert.strictEqual(C.imageOutExt('a.HEIC', { format: 'keep' }), 'jpg');
  assert.strictEqual(C.imageOutExt('a.png', { format: 'keep' }), 'png');
  assert.strictEqual(C.outExt('a.png', 'image', { format: 'webp' }), 'webp');
  const jpg = C.imageArgs('a.heic', 'a_small.jpg', { q: 75, format: 'keep', maxSide: 2560 }).join(' ');
  assert.ok(jpg.includes('-q:v 9') && jpg.includes('min(2560,iw)') && jpg.includes('-map_metadata -1'));
  assert.ok(C.imageArgs('a.png', 'b.png', { q: 60, format: 'keep' }).join(' ').includes('palettegen=max_colors=256'));
  assert.strictEqual(C.audioOutExt('a.wav', { format: 'keep' }), 'mp3');
  assert.strictEqual(C.audioOutExt('a.m4a', { format: 'keep' }), 'm4a');
  const mp3 = C.audioArgs('a.flac', 'a_small.mp3', { kbps: 128, mono: true }, { hasCover: true }).join(' ');
  assert.ok(mp3.includes('-c:a libmp3lame -b:a 128k -ac 1') && mp3.includes('attached_pic'));
  assert.strictEqual(C.outExt('r.gif', 'gif', { toMp4: true }), 'mp4');
  assert.ok(C.gifArgs('r.gif', 'r_small.gif', { colors: 64, fps: 15 }).join(' ').includes('fps=15,split') );
  assert.ok(C.pdfArgs('a.pdf', 'b.pdf', { preset: 'screen' }).includes('-dPDFSETTINGS=/screen'));
  // Estimates never exceed the original.
  const v = { kind: 'video', size: 50e6, duration: 60, width: 1920, height: 1080 };
  assert.strictEqual(C.estimate(v, { ...C.DEFAULTS.video, mode: 'size', targetMB: 10 }), 9.8e6);
  assert.ok(C.estimate({ kind: 'audio', size: 40e6, duration: 240 }, { kbps: 128 }) < 4e6);
});

test('fun mode: crushed video, images and audio', () => {
  const v = C.videoPlan('in.mov', 'o.mp4', { ...C.DEFAULTS.video, mode: 'fun', fun: { crush: 100, res: 1, audio: 0 } }, { duration: 5, hasAudio: true }, () => true, 'l');
  const a = v.runs[0].join(' ');
  assert.ok(a.includes('-crf 51') && a.includes('-maxrate 8k') && a.includes('max(16,trunc(iw*0.01/2)*2)') && a.includes('flags=neighbor'));
  assert.ok(a.includes('acrusher=bits=4') && a.includes('-ar 8000 -ac 1') && a.includes('-b:a 8k'));
  assert.deepStrictEqual(C.funSize(1920, 1080, 25), [480, 270]);
  assert.deepStrictEqual(C.funSize(1920, 1080, 1), [20, 16]); // never below 16 px
  assert.strictEqual(C.outExt('a.png', 'image', { mode: 'fun' }), 'jpg');
  assert.ok(C.imageArgs('a.png', 'a.jpg', { mode: 'fun', fun: { crush: 100, res: 100 } }).join(' ').includes('-q:v 69 -qmin 69 -qmax 69'));
  assert.strictEqual(C.outExt('a.flac', 'audio', { mode: 'fun' }), 'mp3');
  const au = C.audioArgs('a.flac', 'a.mp3', { mode: 'fun', fun: { crush: 0, audio: 100 } }).join(' ');
  assert.ok(au.includes('-b:a 128k') && !au.includes('acrusher') && !au.includes('-ac 1'));
  assert.ok(C.estimate({ kind: 'video', size: 1e9, duration: 60, width: 1920, height: 1080 }, { mode: 'fun', fun: { crush: 90, res: 10, audio: 10 } }) < 5e5);
});
