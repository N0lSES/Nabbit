// av-align.js: a song lined up with its music video's sound (a different intro, a skit, a cut).
const test = require('node:test');
const assert = require('node:assert');
const A = require('../lib/audio/av-align.js');

const rate = 11025;
let seed = 1;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
// Note-like tones with clicks, different for every seed.
function synth(sec, s0) {
  seed = s0;
  const x = new Float32Array(Math.round(sec * rate));
  for (let t = 0; t < x.length;) {
    const len = Math.round(rate * (0.25 + rnd() * 0.5));
    const f1 = 110 * 2 ** (Math.floor(rnd() * 24) / 12), f2 = f1 * 1.5, f3 = 220 * 2 ** (Math.floor(rnd() * 24) / 12);
    for (let i = 0; i < len && t + i < x.length; i++) {
      const e = Math.exp(-i / (rate * 0.15));
      x[t + i] = 0.3 * e * (Math.sin((2 * Math.PI * f1 * i) / rate) + 0.5 * Math.sin((2 * Math.PI * f2 * i) / rate) + 0.4 * Math.sin((2 * Math.PI * f3 * i) / rate)) + (i < 200 ? (rnd() - 0.5) * 0.5 : 0);
    }
    t += len;
  }
  return x;
}
const cat = (...a) => { const o = new Float32Array(a.reduce((s, x) => s + x.length, 0)); let p = 0; for (const x of a) { o.set(x, p); p += x.length; } return o; };
const song = synth(40, 42);

test('a video with its own intro and a skit in the middle', () => {
  const video = cat(synth(6, 7), song.subarray(0, 20 * rate), synth(4, 99), song.subarray(20 * rate), synth(3, 5)).map((v) => v * 0.7);
  const m = A.align(song, video, rate);
  assert.ok(m.ok, JSON.stringify(m));
  assert.strictEqual(m.segs.length, 2);
  assert.ok(Math.abs(A.videoTime(m, 10) - 16) < 0.06, String(A.videoTime(m, 10)));
  assert.ok(Math.abs(A.videoTime(m, 30) - 40) < 0.06, String(A.videoTime(m, 30)));
});

test('a video that cut part of the song: the video waits', () => {
  const video = cat(song.subarray(0, 15 * rate), song.subarray(25 * rate));
  const m = A.align(song, video, rate);
  assert.ok(m.ok);
  assert.ok(typeof A.videoTime(m, 20) === 'object', 'holds in the cut part');
  assert.ok(Math.abs(A.videoTime(m, 30) - 20) < 0.06, String(A.videoTime(m, 30)));
});

test('another song: not lined up', () => {
  const m = A.align(song, synth(45, 1234), rate);
  assert.strictEqual(m.ok, false);
});
