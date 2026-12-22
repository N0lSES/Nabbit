// Rhythm: hits found where they are, and moved where the tempo / swing puts them, still sharp.
const test = require('node:test');
const assert = require('node:assert');
const R = require('../lib/audio/rhythm');

const SR = 44100;
// A drum loop: a hit (noise burst, 80 ms decay) every `every` seconds from `start`.
function drums(sec, every, start = 0.1, seed = 3) {
  const n = Math.round(sec * SR), x = new Float32Array(n);
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647) - 0.5;
  for (let t = start; t < sec - 0.1; t += every) {
    const a = Math.round(t * SR);
    for (let i = 0; i < 0.08 * SR && a + i < n; i++) x[a + i] += rnd() * 1.6 * Math.exp(-i / (0.02 * SR));
  }
  return [x, x.slice()];
}
const near = (list, t, tol) => list.some((v) => Math.abs(v - t) <= tol);

test('rhythm: the hits are found (within 12 ms)', () => {
  const ch = drums(4, 0.25);
  const on = R.onsets(ch, SR);
  const want = []; for (let t = 0.1; t < 3.9; t += 0.25) want.push(t * SR);
  assert.ok(Math.abs(on.length - want.length) <= 1, `${on.length} hits, wanted ${want.length}`);
  for (const w of want) assert.ok(near(on, w, 0.012 * SR), `missed the hit at ${(w / SR).toFixed(2)} s`);
});

test('rhythm: WSOLA stretch keeps the pitch and makes the length asked', () => {
  const n = SR * 2, x = Float32Array.from({ length: n }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 330 * i) / SR));
  const [y] = R.stretch([x], 0, n, Math.round(n * 1.5));
  assert.strictEqual(y.length, Math.round(n * 1.5));
  // Zero crossings per second: the same pitch.
  let z = 0; for (let i = 20000; i < 100000; i++) if (y[i - 1] < 0 && y[i] >= 0) z++;
  const hz = z / (80000 / SR);
  assert.ok(Math.abs(hz - 330) < 6, `${hz.toFixed(1)} Hz`);
});

test('rhythm: slice stretch / slice map to a new BPM put each hit at its new time, still sharp', () => {
  const ch = drums(4, 0.5); // 120 BPM
  for (const map of [false, true]) {
    const out = R.sliceTempo(ch, SR, 120 / 96, { map }); // to 96 BPM: 1.25× longer
    assert.strictEqual(out[0].length, Math.round(ch[0].length * 1.25));
    const on = R.onsets(out, SR);
    for (let t = 0.6; t < 3.5; t += 0.5) assert.ok(near(on, t * 1.25 * SR, 0.015 * SR), `${map ? 'map' : 'stretch'}: no hit at ${(t * 1.25).toFixed(2)} s`);
    // The hits as loud and sharp as before (the attack isn't stretched).
    const peak = (x, a) => { let m = 0; for (let i = a; i < a + 0.01 * SR; i++) m = Math.max(m, Math.abs(x[i])); return m; };
    const a0 = Math.round(1.1 * SR), a1 = Math.round(1.1 * 1.25 * SR);
    assert.ok(peak(out[0], a1 - 200) > 0.6 * peak(ch[0], a0 - 200), 'hit got softer');
  }
});

test('rhythm: half-time doubles the length, hits twice as far apart', () => {
  const ch = drums(3, 0.25);
  const out = R.halfTime(ch, SR);
  assert.strictEqual(out[0].length, ch[0].length * 2);
  const on = R.onsets(out, SR);
  for (let t = 0.35; t < 2.8; t += 0.25) assert.ok(near(on, t * 2 * SR, 0.015 * SR), `no hit at ${(t * 2).toFixed(2)} s`);
});

test('rhythm: tripletize moves the off-beat eighths to two thirds of the beat', () => {
  // Eighths at 120 BPM (a beat is 0.5 s): hits on the beat and halfway.
  const ch = drums(4, 0.25, 0);
  const out = R.tripletize(ch, SR, { bpm: 120, offset: 0 });
  assert.strictEqual(out[0].length, ch[0].length);
  const on = R.onsets(out, SR);
  for (let b = 1; b < 7; b++) {
    assert.ok(near(on, b * 0.5 * SR, 0.015 * SR), `beat ${b} moved`);
    assert.ok(near(on, (b * 0.5 + 0.5 * 2 / 3) * SR, 0.015 * SR), `off-beat after beat ${b} not at 2/3`);
  }
});

const { SHAPES } = require('../lib/audio/pitch');
const shapeOf = (name, extra = {}) => ({ ...SHAPES[name], ...extra });
// Frequency from zero crossings over [a, b) seconds.
function hzAt(x, a, b) { let z = 0; const i0 = Math.round(a * SR), i1 = Math.round(b * SR); for (let i = i0 + 1; i < i1; i++) if (x[i - 1] < 0 && x[i] >= 0) z++; return z / (b - a); }

test('time shaper: flat is the song as it is', () => {
  const x = Float32Array.from({ length: SR * 2 }, (_, i) => Math.sin(i * 0.05) * 0.5);
  const [y] = R.apply([x, x.slice()], SR, { mode: 'shaper', shape: shapeOf('flat'), bpm: 120 });
  let e = 0; for (let i = 0; i < x.length; i++) e = Math.max(e, Math.abs(y[i] - x[i]));
  assert.ok(e < 1e-6, String(e));
});

test('time shaper: half-time (smooth) slows each bar to ¾: pitch and tempo together', () => {
  // A 440 Hz tone at 120 BPM (a bar is 2 s): inside each bar it comes out at 330 Hz.
  const x = Float32Array.from({ length: SR * 6 }, (_, i) => Math.sin((2 * Math.PI * 440 * i) / SR) * 0.5);
  const [y] = R.apply([x, x.slice()], SR, { mode: 'shaper', shape: shapeOf('halftime'), bpm: 120 });
  for (const bar of [1, 2]) { const hz = hzAt(y, bar * 2 + 0.2, bar * 2 + 1.8); assert.ok(Math.abs(hz - 330) < 4, `bar ${bar}: ${hz} Hz`); }
});

test('time shaper: pitch (a quarter) and tape stop slow it down too; steps leave the pitch alone', () => {
  const x = Float32Array.from({ length: SR * 4 }, (_, i) => Math.sin((2 * Math.PI * 440 * i) / SR) * 0.5);
  const [p] = R.apply([x, x.slice()], SR, { mode: 'shaper', shape: shapeOf('pitch'), bpm: 120 });
  assert.ok(Math.abs(hzAt(p, 1.02, 1.48) - 220) < 6, 'pitch preset: an octave down');
  const [t] = R.apply([x, x.slice()], SR, { mode: 'shaper', shape: shapeOf('tapestop'), bpm: 120 });
  assert.ok(hzAt(t, 2.0, 2.4) > hzAt(t, 3.5, 3.9) + 100, 'tape stop: slowing down through the bar');
  const [s] = R.apply([x, x.slice()], SR, { mode: 'shaper', shape: shapeOf('halftime', { steps: true }), bpm: 120 });
  assert.ok(Math.abs(hzAt(s, 2.2, 3.8) - 440) < 8, 'steps: the pitch stays');
});

test('time shaper: tripletize (smooth) turns each beat\'s first three sixteenths into triplets', () => {
  const ch = drums(4, 0.125, 0); // sixteenths at 120 BPM (a beat is 0.5 s)
  const out = R.apply(ch, SR, { mode: 'shaper', shape: shapeOf('tripletize'), bpm: 120 });
  const on = R.onsets(out, SR);
  for (let b = 1; b < 7; b++) for (const k of [0, 1, 2]) assert.ok(near(on, (b + k / 3) * 0.5 * SR, 0.015 * SR), `beat ${b}: no hit at ${k}/3`);
});

test('time shaper: stutter repeats the first quarter of each beat', () => {
  const ch = drums(3, 0.5, 0); // a hit on every beat
  const out = R.apply(ch, SR, { mode: 'shaper', shape: shapeOf('stutter'), bpm: 120 });
  const on = R.onsets(out, SR);
  for (let k = 4; k < 20; k++) assert.ok(near(on, k * 0.125 * SR, 0.012 * SR), `no repeat at ${(k * 0.125).toFixed(3)} s`);
});

test('slices as FL Studio finds them: the file\'s markers (on the beat), the grid, or the hits', () => {
  // A WAV with three cue points (slice markers) at 0, 22050 and 44100 samples, 44.1 kHz.
  const fmt = Buffer.alloc(24); fmt.write('fmt ', 0); fmt.writeUInt32LE(16, 4); fmt.writeUInt16LE(1, 8); fmt.writeUInt16LE(2, 10); fmt.writeUInt32LE(44100, 12);
  const cue = Buffer.alloc(8 + 4 + 3 * 24); cue.write('cue ', 0); cue.writeUInt32LE(4 + 3 * 24, 4); cue.writeUInt32LE(3, 8);
  [0, 22050, 44100].forEach((x, i) => cue.writeUInt32LE(x, 12 + i * 24 + 20));
  const head = Buffer.alloc(12); head.write('RIFF', 0); head.write('WAVE', 8);
  assert.deepStrictEqual(R.wavMarkers(Buffer.concat([head, fmt, cue])), [0, 0.5, 1]);
  const ch = [new Float32Array(SR * 2)];
  // Markers 10 ms off the beat (120 BPM: sixteenths every 0.125 s) are put on it; ones far off stay.
  assert.deepStrictEqual(R.cutsFor(ch, SR, { bpm: 120, offset: 0, markers: [0.51, 0.81, 1.2] }), [0.5 * SR, 0.81 * SR, 1.2 * SR].map(Math.round));
  assert.strictEqual(R.cutsFor(ch, SR, { bpm: 120, offset: 0, cutBy: 'grid' }).length, 15);
  assert.strictEqual(R.cutsFor(ch, SR, { bpm: 120, offset: 0 }), null); // no markers: the hits, found on the fly
});
