const test = require('node:test');
const assert = require('node:assert');
const T = require('../lib/tools/trimmer');

test('reads the tracks from ffprobe', () => {
  const p = T.parseProbe({
    format: { duration: '252.36', size: '486000000', format_name: 'mov,mp4,m4a' },
    streams: [
      { index: 0, codec_type: 'video', codec_name: 'h264', width: 1920, height: 1080, avg_frame_rate: '30000/1001' },
      { index: 1, codec_type: 'audio', codec_name: 'aac', tags: { language: 'eng' } },
      { index: 2, codec_type: 'audio', codec_name: 'aac', tags: { language: 'eng', title: 'Commentary' } },
      { index: 3, codec_type: 'subtitle', codec_name: 'mov_text', tags: { language: 'eng' } },
      { index: 4, codec_type: 'data', codec_name: 'bin_data' },
    ],
  });
  assert.strictEqual(p.duration, 252.36);
  assert.strictEqual(Math.round(p.fps * 100) / 100, 29.97);
  assert.ok(p.hasVideo);
  assert.deepStrictEqual(p.tracks.map((t) => t.label), ['V · H.264 1080p', 'A1 · AAC en', 'A2 · AAC en Commentary', 'S1 · MOV_TEXT en']);
  assert.deepStrictEqual(p.tracks.map((t) => t.on), [true, true, true, true]);
  // An MP3 with cover art: no "video", the cover is a track of its own.
  const a = T.parseProbe({ format: { duration: '200' }, streams: [{ index: 0, codec_type: 'audio', codec_name: 'mp3' }, { index: 1, codec_type: 'video', codec_name: 'mjpeg', disposition: { attached_pic: 1 } }] });
  assert.ok(!a.hasVideo);
  assert.deepStrictEqual(a.tracks.map((t) => t.label), ['A1 · MP3', 'Cover art']);
});

test('keyframes and segments', () => {
  const kfs = T.parseKeyframes('0.000000,K__\n0.033367,___\n2.002000,K__\n4.004000,K_\n');
  assert.deepStrictEqual(kfs, [0, 2.002, 4.004]);
  assert.strictEqual(T.keyframeNear(kfs, 3, -1), 2.002);
  assert.strictEqual(T.keyframeNear(kfs, 3, 1), 4.004);
  assert.strictEqual(T.keyframeNear(kfs, 2.002, -1), 2.002);
  assert.strictEqual(T.keyframeNear(kfs, 5, 1), null);
  assert.deepStrictEqual(T.cleanSegments([[50, 40], [-3, 10], [100, 100.01], [200, 999]], 252), [[0, 10], [40, 50], [200, 252]]);
  assert.deepStrictEqual(T.invertSegments([[12, 48.5], [40, 60], [180, 221]], 252), [[0, 12], [60, 180], [221, 252]]);
  assert.deepStrictEqual(T.invertSegments([[0, 252]], 252), []);
});

test('ffmpeg arguments for a cut', () => {
  const tracks = [{ index: 0, type: 'video' }, { index: 2, type: 'audio' }, { index: 3, type: 'subtitle' }];
  const copy = T.cutArgs({ input: 'in.mp4', start: 12, end: 48.5, mode: 'keyframe', tracks, ext: 'mp4', out: 'out.mp4' });
  assert.deepStrictEqual(copy.slice(3, 9), ['-ss', '12.000', '-i', 'in.mp4', '-t', '36.500']);
  assert.ok(copy.join(' ').includes('-map 0:0 -map 0:2 -map 0:3 -c copy -map_metadata 0'));
  assert.deepStrictEqual(T.keyframeStarts([[3.1, 7.5], [12, 16]], [0, 2, 4, 12]), [[2, 7.5], [12, 16]]);
  const exact = T.cutArgs({ input: 'in.webm', start: 1, end: 2, mode: 'exact', tracks, ext: 'webm', out: 'o.webm' }).join(' ');
  assert.ok(exact.includes('-c:0 libvpx-vp9') && exact.includes('-c:1 libopus') && exact.includes('-c:2 webvtt'));
  // AVI can't be re-encoded into here: exact mode makes MP4; a subtitle goes to mov_text.
  assert.strictEqual(T.outputExt('.avi', 'exact'), 'mp4');
  assert.strictEqual(T.outputExt('.avi', 'keyframe'), 'avi');
  const mp3 = T.cutArgs({ input: 'a.mp3', start: 0, end: 5, mode: 'exact', tracks: [{ index: 0, type: 'audio' }, { index: 1, type: 'video', cover: true }], ext: 'mp3', out: 'o.mp3' }).join(' ');
  assert.ok(mp3.includes('-c:0 libmp3lame -q:a 2 -c:1 copy'));
  assert.strictEqual(T.concatList(["C:\\a b\\it's.mp4"]), "file 'C:/a b/it'\\''s.mp4'\n");
  assert.strictEqual(T.toSeconds('00:01:12.480'), 72.48);
  assert.strictEqual(T.toSeconds('1:12'), 72);
  assert.strictEqual(T.toSeconds('abc'), null);
});

test('waveform peaks', () => {
  const b = Buffer.alloc(8);
  b.writeInt16LE(16384, 0); b.writeInt16LE(-32768, 2); b.writeInt16LE(0, 4); b.writeInt16LE(3277, 6);
  assert.deepStrictEqual(T.peaks(b, 2), [1, 0.1]);
});
