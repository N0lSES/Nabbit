const test = require('node:test');
const assert = require('node:assert');
const D = require('../lib/audio/drop-detect');
const P = require('../lib/player/player-core');

// A song: bass at b for each [seconds, b] part, fed every 50 ms; when it fires (s) or null.
function run(parts, d = D.create()) {
  let t = 0;
  for (const [len, b, lvl = 0.4] of parts) for (let i = 0; i < len / 0.05; i++) { t += 0.05; if (d.feed(b, lvl, t)) return Math.round(t * 10) / 10; }
  return null;
}

test('drop: a breakdown then the bass back hard fires once, at the drop', () => {
  const at = run([[20, 0.6], [4, 0.05], [5, 0.7]]);
  assert.ok(at >= 24 && at <= 24.3, String(at)); // within a few frames of it
  const d = D.create();
  run([[20, 0.6], [4, 0.05], [5, 0.7]], d);
  assert.strictEqual(d.fired, true);
  assert.strictEqual(run([[5, 0.05], [5, 0.7], [4, 0.05], [3, 0.7]], d), null); // only the first
});

test('drop: no breakdown, too short a dip, a fade out or too early: none', () => {
  assert.strictEqual(run([[40, 0.6]]), null);
  assert.strictEqual(run([[20, 0.6], [0.6, 0.05], [5, 0.7]]), null);
  assert.strictEqual(run([[20, 0.6], [4, 0.05, 0.01], [5, 0.7, 0.01]]), null); // the song stopped, not a breakdown
  assert.strictEqual(run([[3, 0.6], [2, 0.05], [5, 0.7]]), null); // in the first seconds
  assert.strictEqual(run([[20, 0.6], [4, 0.05], [5, 0.2]]), null); // came back weak
});

test('drop: seeking back starts over', () => {
  const d = D.create();
  assert.ok(run([[20, 0.6], [4, 0.05], [5, 0.7]], d));
  d.reset();
  assert.strictEqual(d.fired, false);
});

test('playlists keep their own effects (and drop them)', () => {
  const pl = P.newPlaylist('A', []);
  const fx = { on: { eq: true }, eq: { bands: [] } };
  const a = P.setFx(pl, fx, 5);
  assert.deepStrictEqual(a.fx, fx);
  assert.strictEqual(a.changed, 5);
  assert.deepStrictEqual(P.normalizePlaylists([a])[0].fx, fx);
  assert.strictEqual('fx' in P.setFx(a, null), false);
  assert.strictEqual('fx' in P.normalizePlaylists([{ ...pl, fx: [1] }])[0], false);
  assert.strictEqual('fx' in P.normalizePlaylists([{ ...pl, fx: { x: 'y'.repeat(30000) } }])[0], false);
});

// Bar by bar: parts of [beats, bass, level] at bpm, fed every 30 ms with the beat; when it fires (s) or null.
function bars(parts, bpm = 128, d = D.createBars()) {
  const per = 60 / bpm; let t = 0;
  for (const [nb, b, l = 0.5] of parts) {
    const end = t + nb * per;
    for (; t < end; t += 0.03) { const x = t / per; if (d.feed(b, l, t, { n: Math.floor(x), ph: x - Math.floor(x) })) return Math.round(t * 100) / 100; }
  }
  return null;
}

test('drop by bars: a thin bar or more, then the next beat loud: thrown on that beat', () => {
  const per = 60 / 128;
  const at = bars([[32, 0.6], [16, 0.1, 0.35], [16, 0.7]]);
  assert.ok(at >= 48 * per && at <= 48.5 * per, `${at} vs ${48 * per}`); // within the drop's first half beat
  assert.ok(bars([[32, 0.6], [8, 0.15, 0.45], [16, 0.75]], 174)); // fast, a short build
});

test('drop by bars: steady, a quiet ending, a weak return or too early: none', () => {
  assert.strictEqual(bars([[96, 0.6]]), null);
  assert.strictEqual(bars([[32, 0.6], [16, 0.05, 0.05]]), null);
  assert.strictEqual(bars([[32, 0.6], [16, 0.1, 0.35], [16, 0.25]]), null);
  assert.strictEqual(bars([[4, 0.6], [4, 0.1], [16, 0.7]]), null); // the first seconds
  const d = D.createBars();
  assert.ok(bars([[32, 0.6], [16, 0.1, 0.35], [16, 0.7]], 128, d));
  assert.strictEqual(d.fired, true); // once per song
});

// A made-up song at 22,050 Hz: parts of [bars, kick?, bass?] at 128 BPM, with hi-hats and a pad all
// through (the breakdown keeps them), kicks a 55 Hz thump on each beat, bass a 45 Hz line ducking
// under each kick and swelling back (sidechained, as in most dance music).
function song(parts, bpm = 128, rate = 22050) {
  const P = 60 / bpm, beats = parts.reduce((s, p) => s + p[0] * 4, 0), x = new Float32Array(Math.ceil((beats * P + 1) * rate));
  let n = 0, seed = 1;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (let i = 0; i < x.length; i++) x[i] = 0.05 * Math.sin((2 * Math.PI * 440 * i) / rate) + 0.02 * rnd(); // the pad and some noise
  for (const [bars, k, b] of parts) for (let q = 0; q < bars * 4; q++, n++) {
    const s0 = Math.round(n * P * rate);
    for (let i = 0; i < P * rate && s0 + i < x.length; i++) {
      const t = i / rate;
      if (k) x[s0 + i] += 0.8 * Math.exp(-t * 18) * Math.sin(2 * Math.PI * (55 + 80 * Math.exp(-t * 40)) * t);
      if (b) x[s0 + i] += 0.25 * Math.min(1, t / (P / 2)) * Math.sin(2 * Math.PI * 45 * (s0 + i) / rate); // sidechained under the kick
      if (i < rate * 0.01) x[s0 + i + Math.round(P * rate / 2)] += 0.1 * rnd(); // a hat on the off-beat
    }
  }
  return x;
}

test('drops from the audio: the kick and bass back after a breakdown, on the beat', () => {
  const P = 60 / 128;
  const d = D.findDrops(song([[8, 1, 1], [4, 0, 0], [8, 1, 1]]), 22050, 128, 0);
  assert.strictEqual(d.length, 1);
  assert.ok(Math.abs(d[0].t - 48 * P) < 0.01, `${d[0].t} vs ${48 * P}`);
  // A build with the kick but no bass, then the drop: still found, on its beat.
  const d2 = D.findDrops(song([[8, 1, 1], [4, 0, 0], [4, 1, 0], [8, 1, 1]]), 22050, 128, 0);
  assert.ok(d2.length >= 1 && Math.abs(d2[0].t - 64 * P) < 0.01, JSON.stringify(d2));
});

test('drops from the audio: steady all the way, or no grid: none', () => {
  assert.deepStrictEqual(D.findDrops(song([[20, 1, 1]]), 22050, 128, 0), []);
  assert.deepStrictEqual(D.findDrops(song([[8, 1, 1], [4, 0, 0], [8, 1, 1]]), 22050, 0, 0), []);
  assert.deepStrictEqual(D.findDrops(song([[8, 1, 1], [12, 0, 0]]), 22050, 128, 0), []); // it just ends quieter
});

test('drops from the audio: a grid on the off-beat is lined up with the kicks', () => {
  const P = 60 / 128;
  const d = D.findDrops(song([[8, 1, 1], [4, 0, 0], [4, 1, 0], [8, 1, 1]]), 22050, 128, P / 2);
  assert.ok(d.length >= 1 && Math.abs(d[0].t - 64 * P) < 0.02, JSON.stringify(d));
});
