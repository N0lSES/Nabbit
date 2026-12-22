const test = require('node:test');
const assert = require('node:assert');
const M = require('../lib/audio/mastering');

const SR = 48000;
// Stereo test signal: a few tones and a little noise, different in each channel.
function signal(secs, amp = 0.3) {
  const n = Math.round(secs * SR);
  const L = new Float32Array(n), R = new Float32Array(n);
  let seed = 1;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const base = Math.sin(2 * Math.PI * 110 * t) * 0.5 + Math.sin(2 * Math.PI * 440 * t) * 0.3 + rnd() * 0.1;
    L[i] = amp * (base + 0.2 * Math.sin(2 * Math.PI * 1500 * t));
    R[i] = amp * (base - 0.2 * Math.sin(2 * Math.PI * 1500 * t));
  }
  return { L, R, n };
}
const run = (chain, L, R, block = 517) => { for (let i = 0; i < L.length; i += block) { const e = Math.min(L.length, i + block); chain.process(L.subarray(i, e), R.subarray(i, e), e - i); } };
const maxDiff = (a, b, from, lat) => { let m = 0; for (let i = from; i < a.length; i++) m = Math.max(m, Math.abs(a[i] - b[i - lat])); return m; };
const rms = (x, from = 0) => { let s = 0; for (let i = from; i < x.length; i++) s += x[i] * x[i]; return Math.sqrt(s / (x.length - from)); };

test('all stages off: the input, delayed by the latency', () => {
  const { L, R } = signal(1);
  const l = L.slice(), r = R.slice();
  const c = new M.Chain(SR, { on: { stereo: false, spectral: false, eq: false, clip: false } });
  run(c, l, r);
  assert.strictEqual(c.latency, 2048);
  assert.ok(maxDiff(l, L, c.latency, c.latency) < 1e-6);
  assert.ok(maxDiff(r, R, c.latency, c.latency) < 1e-6);
});

test('spectral stage with nothing to compress rebuilds the input (output gain 0 dB)', () => {
  const { L, R } = signal(1, 0.0001); // every bin far under the -50 dB threshold
  const l = L.slice(), r = R.slice();
  const c = new M.Chain(SR, { on: { stereo: false, spectral: true, eq: false, clip: false }, spectral: { output: 0 } });
  run(c, l, r);
  const err = maxDiff(l, L, 3 * 2048, 2048);
  assert.ok(err < 1e-8, `error ${err}`);
});

test('spectral stage pulls loud bins down; output gain lifts only the compressed half', () => {
  const { L, R } = signal(2, 0.5);
  const a = [L.slice(), R.slice()], b = [L.slice(), R.slice()];
  run(new M.Chain(SR, { on: { stereo: false, spectral: true, eq: false, clip: false }, spectral: { output: 0 } }), ...a);
  run(new M.Chain(SR, { on: { stereo: false, spectral: true, eq: false, clip: false }, spectral: { output: 20 } }), ...b);
  const from = SR; // after the envelopes settle
  const dry = rms(L, from), out0 = rms(a[0], from), out20 = rms(b[0], from);
  // Half dry, half squashed: a little over -6 dB of the original.
  assert.ok(out0 < dry * 0.6 && out0 > dry * 0.45, `${out0} vs ${dry}`);
  // +20 dB on the squashed half only: far less than +20 dB overall.
  const up = 20 * Math.log10(out20 / out0);
  assert.ok(up > 0.5 && up < 8, `+${up.toFixed(2)} dB`);
});

test('the preset values from the plugin', () => {
  const d = M.DEFAULTS.spectral;
  assert.deepStrictEqual([d.window, d.overlap, d.attack, d.release, d.downThreshold, d.downRatio, d.downKnee, d.upRatio, d.upRolloff, d.link],
    [2048, 16, 150, 300, -50, 500, 6, 1, 0.75, 0.8]);
  assert.strictEqual(d.output, 10); // Amount: 10 dB (the preset had 10.03)
  assert.ok(Math.abs(d.mix - 0.49932587) < 1e-9);
});

test('stereo: width 0 makes mono, mid 0 leaves only the sides, pan moves the balance', () => {
  const L = Float32Array.from([1, 0.5, -0.2]), R = Float32Array.from([0, 0.5, 0.4]);
  let l = L.slice(), r = R.slice();
  M.stereoStage(l, r, 3, { mid: 100, width: 0, pan: 0 });
  for (let i = 0; i < 3; i++) assert.ok(Math.abs(l[i] - r[i]) < 1e-7);
  l = L.slice(); r = R.slice();
  M.stereoStage(l, r, 3, { mid: 0, width: 100, pan: 0 });
  for (let i = 0; i < 3; i++) assert.ok(Math.abs(l[i] + r[i]) < 1e-7);
  l = L.slice(); r = R.slice();
  M.stereoStage(l, r, 3, { mid: 100, width: 100, pan: 100 });
  for (let i = 0; i < 3; i++) { assert.ok(l[i] === 0); assert.ok(Math.abs(r[i] - R[i]) < 1e-7); }
});

test('clipper: never above the ceiling, unity for quiet signals, harder with more input', () => {
  const x = new Float32Array(1000).map((_, i) => Math.sin(i / 10));
  const quiet = [x.map((v) => v * 0.01)];
  M.clipStage(quiet, 1000, { input: 0, ceiling: 0, output: 0 });
  assert.ok(Math.abs(quiet[0][5] - x[5] * 0.01) < 1e-5);
  const a = [x.slice()], b = [x.slice()];
  const ra = M.clipStage(a, 1000, { input: 8, ceiling: 0, output: 0 });
  const rb = M.clipStage(b, 1000, { input: 15, ceiling: 0, output: 0 });
  assert.ok(Math.max(...a[0].map(Math.abs)) <= 1 + 1e-6);
  assert.ok(rb > ra && ra > 0);
});

test('EQ: flat by default; a bell boosts its own frequency by its gain', () => {
  const d = M.normalize({});
  assert.ok(Math.abs(M.eqResponse(d.eq.bands, 1000, SR)) < 1e-9);
  d.eq.bands[4].gain = 6;
  assert.ok(Math.abs(M.eqResponse(d.eq.bands, d.eq.bands[4].freq, SR) - 6) < 0.01);
  d.eq.bands[0].on = true; d.eq.bands[0].freq = 100;
  assert.ok(M.eqResponse(d.eq.bands, 25, SR) < -40); // 24 dB / octave, two octaves down
});

test('settings are clamped to the slider ranges', () => {
  const s = M.normalize({ spectral: { output: 99 }, clip: { input: -5 }, stereo: { width: 'x', pan: -300 } });
  assert.strictEqual(s.spectral.output, 20);
  assert.strictEqual(s.clip.input, 0);
  assert.strictEqual(s.stereo.width, 100);
  assert.strictEqual(s.stereo.pan, -100);
  assert.strictEqual(M.normalize({}).spectral.output, 10);
  assert.strictEqual(M.normalize({}).clip.input, 8);
});
