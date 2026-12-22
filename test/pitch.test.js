const test = require('node:test');
const assert = require('node:assert');
const { PitchShifter, fft } = require('../lib/audio/pitch');

const SR = 44100;
const sine = (f, n, a = 0.5) => Float32Array.from({ length: n }, (_, i) => a * Math.sin((2 * Math.PI * f * i) / SR));
function run(ps, x, block = 128) {
  const out = new Float32Array(x.length);
  for (let i = 0; i + block <= x.length; i += block) {
    const o = [new Float32Array(block), new Float32Array(block)];
    ps.process([x.subarray(i, i + block)], o);
    out.set(o[0], i);
  }
  return out;
}
// The strongest frequency, from an FFT of a stretch of the signal (with parabolic interpolation).
function peakHz(x, from, n = 16384) {
  const re = new Float64Array(n), im = new Float64Array(n);
  for (let i = 0; i < n; i++) re[i] = x[from + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));
  fft(re, im, false);
  let best = 1;
  const m = (k) => Math.hypot(re[k], im[k]);
  for (let k = 2; k < n / 2; k++) if (m(k) > m(best)) best = k;
  const a = m(best - 1), b = m(best), c = m(best + 1);
  return ((best + (0.5 * (a - c)) / (a - 2 * b + c)) * SR) / n;
}
const rms = (x, from, n) => { let s = 0; for (let i = from; i < from + n; i++) s += x[i] * x[i]; return Math.sqrt(s / n); };

test('pitch: the FFT and its inverse come back to the start', () => {
  const re = Float64Array.from({ length: 64 }, (_, i) => Math.sin(i) + (i % 5));
  const im = new Float64Array(64), orig = re.slice();
  fft(re, im, false); fft(re, im, true);
  for (let i = 0; i < 64; i++) assert.ok(Math.abs(re[i] / 64 - orig[i]) < 1e-9);
});

test('pitch: off passes straight through, no delay', () => {
  const ps = new PitchShifter(2);
  const x = sine(440, 4096);
  const y = run(ps, x);
  assert.deepStrictEqual(Array.from(y.subarray(0, 4096)), Array.from(x.subarray(0, 4096)));
});

test('pitch: on at 1, the same sound exactly, 2048 samples later', () => {
  const ps = new PitchShifter(2);
  ps.setOn(true);
  assert.strictEqual(ps.latency, 2048);
  const x = Float32Array.from({ length: 44100 }, (_, i) => Math.sin(i * 0.37) * 0.4 + Math.sin(i * 0.011) * 0.3);
  const y = run(ps, x);
  let err = 0;
  for (let i = 5000; i < 30000; i++) err = Math.max(err, Math.abs(y[i] - x[i - 2048]));
  assert.ok(err < 1e-5, `max difference ${err}`);
});

test('pitch: moves the pitch by whole semitones, up and down, keeping the level', () => {
  for (const st of [1, 2, -2, 5, -5, 8]) {
    const ps = new PitchShifter(2);
    ps.setOn(true);
    ps.ratio = 2 ** (st / 12);
    const f0 = 330, x = sine(f0, 44100 * 2);
    const y = run(ps, x);
    const f = peakHz(y, 20000), want = f0 * ps.ratio;
    const cents = 1200 * Math.log2(f / want);
    assert.ok(Math.abs(cents) < 10, `${st} st: ${f.toFixed(1)} Hz (want ${want.toFixed(1)}), ${cents.toFixed(1)} cents`);
    const lv = rms(y, 20000, 40000) / rms(x, 20000, 40000);
    assert.ok(lv > 0.75 && lv < 1.25, `${st} st level ${lv}`);
  }
});

test('pitch: a chord stays a chord (each note moved)', () => {
  const ps = new PitchShifter(2);
  ps.setOn(true);
  ps.ratio = 2 ** (3 / 12);
  const n = 44100 * 2, x = new Float32Array(n);
  for (const f of [220, 277.18, 329.63]) { const s = sine(f, n, 0.25); for (let i = 0; i < n; i++) x[i] += s[i]; }
  const y = run(ps, x);
  // Strongest frequencies near each moved note.
  const N = 32768, re = new Float64Array(N), im = new Float64Array(N);
  for (let i = 0; i < N; i++) re[i] = y[20000 + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
  fft(re, im, false);
  const at = (hz) => { const k = Math.round((hz * N) / SR); let m = 0; for (let j = k - 3; j <= k + 3; j++) m = Math.max(m, Math.hypot(re[j], im[j])); return m; };
  const r = ps.ratio;
  for (const f of [220, 277.18, 329.63]) assert.ok(at(f * r) > 10 * at(f * Math.sqrt(r) * 0.97), `${f} moved`);
});

// ---------- WSOLA ----------
const { Wsola } = require('../lib/audio/pitch');
test('wsola: on at 1, the same sound exactly, 4096 samples later', () => {
  const ws = new Wsola(2);
  ws.setOn(true);
  assert.strictEqual(ws.latency, 4096);
  const x = Float32Array.from({ length: 44100 }, (_, i) => Math.sin(i * 0.37) * 0.4 + Math.sin(i * 0.011) * 0.3);
  const y = run(ws, x);
  let err = 0;
  for (let i = 6000; i < 40000; i++) err = Math.max(err, Math.abs(y[i] - x[i - 4096]));
  assert.ok(err < 1e-5, `max difference ${err}`);
});
test('wsola: moves the pitch by semitones, keeping the level and the length', () => {
  for (const st of [1, 2, -2, 5, -5, 7, -12, 12]) {
    const ws = new Wsola(2);
    ws.setOn(true);
    ws.ratio = 2 ** (st / 12);
    const f0 = 220, x = sine(f0, 44100 * 2);
    const y = run(ws, x);
    const got = peakHz(y, 20000), want = f0 * ws.ratio;
    assert.ok(Math.abs(1200 * Math.log2(got / want)) < 8, `${st} st: ${got.toFixed(1)} Hz, wanted ${want.toFixed(1)}`);
    const lv = rms(y, 20000, 30000) / rms(x, 20000, 30000);
    assert.ok(lv > 0.8 && lv < 1.2, `${st} st: level ${lv.toFixed(2)}`);
  }
});

// ---------- Pro, Mono, Resynth, Chord ----------
const { Psola, Resynth, makeEngine } = require('../lib/audio/pitch');
// A voice-like sound: a 150 Hz pulse train through two resonances (formants at 700 and 1200 Hz).
function vowel(f0, n) {
  const y = new Float32Array(n);
  const res = (f, bw) => { const r = Math.exp(-Math.PI * bw / SR), th = 2 * Math.PI * f / SR; return { a1: 2 * r * Math.cos(th), a2: -r * r, y1: 0, y2: 0 }; };
  const F = [res(700, 90), res(1200, 110)];
  let ph = 0;
  for (let i = 0; i < n; i++) {
    ph += f0 / SR; let x = 0; if (ph >= 1) { ph -= 1; x = 1; }
    let out = 0;
    for (const r of F) { const v = x + r.a1 * r.y1 + r.a2 * r.y2; r.y2 = r.y1; r.y1 = v; out += v; }
    y[i] = out * 0.05;
  }
  return y;
}
// Where the loudest resonance is (400–2000 Hz), from the average spectrum smoothed over ~150 Hz.
function formantHz(x, from, frames = 20) {
  const n = 4096, acc = new Float64Array(n / 2);
  for (let f = 0; f < frames; f++) {
    const re = new Float64Array(n), im = new Float64Array(n);
    for (let i = 0; i < n; i++) re[i] = x[from + f * 2048 + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));
    fft(re, im, false);
    for (let k = 0; k < n / 2; k++) acc[k] += Math.hypot(re[k], im[k]);
  }
  const bin = SR / n, w = Math.round(150 / bin);
  let best = 0, bv = -1;
  for (let k = Math.round(400 / bin); k < 2000 / bin; k++) { let s = 0; for (let j = k - w; j <= k + w; j++) s += acc[j]; if (s > bv) { bv = s; best = k; } }
  return best * bin;
}
test('pro: moves the pitch and keeps the formants where they were (formantRatio moves them on their own)', () => {
  const x = vowel(150, 44100 * 3);
  const f0 = formantHz(x, 30000);
  const run2 = (eng) => run(eng, x);
  const plain = makeEngine('pv'); plain.setOn(true); plain.ratio = 2 ** (7 / 12);
  const pro = makeEngine('pro'); pro.setOn(true); pro.ratio = 2 ** (7 / 12);
  const yPlain = run2(plain), yPro = run2(pro);
  assert.strictEqual(pro.latency, 4096);
  const fPlain = formantHz(yPlain, 30000), fPro = formantHz(yPro, 30000);
  assert.ok(Math.abs(fPro - f0) < 120, `pro formant ${fPro} vs ${f0}`);
  assert.ok(fPlain - f0 > 200, `plain formant should move up: ${fPlain} vs ${f0}`);
  const up = makeEngine('pro'); up.setOn(true); up.formantRatio = 2 ** (5 / 12);
  assert.ok(formantHz(run2(up), 30000) - f0 > 150, 'formants moved up on their own');
});
test('mono (PSOLA): moves a voice\'s pitch, formants kept', () => {
  const x = vowel(150, 44100 * 3);
  for (const st of [4, -4, 7]) {
    const m = new Psola(2); m.setOn(true); m.ratio = 2 ** (st / 12);
    const y = run(m, x);
    const got = peakHz(y, 40000, 32768), want = 150 * m.ratio;
    // The strongest harmonic is a multiple of the new pitch.
    const h = Math.round(got / want);
    assert.ok(h >= 1 && Math.abs(got / h - want) / want < 0.02, `${st} st: ${got.toFixed(1)} Hz, not a harmonic of ${want.toFixed(1)}`);
    assert.ok(Math.abs(formantHz(y, 40000) - formantHz(x, 40000)) < 150, `${st} st: formant moved`);
    const lv = rms(y, 40000, 40000) / rms(x, 40000, 40000);
    assert.ok(lv > 0.5 && lv < 1.6, `${st} st: level ${lv.toFixed(2)}`);
  }
});
test('resynth: a steady robot tone at the note asked, as loud as the input', () => {
  const x = vowel(150, 44100 * 2);
  const r = new Resynth(2); r.setOn(true); r.ratio = 2 ** (2 / 12);
  const y = run(r, x);
  const want = 130.81 * r.ratio;
  const got = peakHz(y, 30000, 32768), h = Math.round(got / want);
  assert.ok(h >= 1 && Math.abs(got / h - want) / want < 0.01, `${got} not a harmonic of ${want}`);
  const lv = rms(y, 30000, 40000) / rms(x, 30000, 40000);
  assert.ok(lv > 0.5 && lv < 2, `level ${lv.toFixed(2)}`);
});
// A sung-like note with vibrato (±6 % at 5.5 Hz) and a little breath noise.
function sung(f0, n) {
  const y = new Float32Array(n);
  const res = (f, bw) => { const r = Math.exp(-Math.PI * bw / SR), th = 2 * Math.PI * f / SR; return { a1: 2 * r * Math.cos(th), a2: -r * r, y1: 0, y2: 0 }; };
  const F = [res(700, 90), res(1200, 110), res(2600, 160)];
  let ph = 0, s = 7;
  for (let i = 0; i < n; i++) {
    const f = f0 * (1 + 0.06 * Math.sin((2 * Math.PI * 5.5 * i) / SR));
    ph += f / SR; let x = 0; if (ph >= 1) { ph -= 1; x = 1; }
    s = (s * 16807) % 2147483647; x += ((s / 2147483647) - 0.5) * 0.02;
    let out = 0;
    for (const r of F) { const v = x + r.a1 * r.y1 + r.a2 * r.y2; r.y2 = r.y1; r.y1 = v; out += v; }
    y[i] = out * 0.05;
  }
  return y;
}
// The pitch, frame by frame (zero-crossing-free: the YIN in pitch.js on a ring of the output).
function pitchTrack(y, from, to) {
  const R = 1 << 16, ring = new Float32Array(R), out = [];
  for (let i = from; i < to; i++) {
    ring[i & (R - 1)] = y[i];
    if ((i - from) % 1024 === 0 && i - from > 4096) { const e = yin(ring, R - 1, i + 1); out.push(e.voiced ? SR / e.period : 0); }
  }
  return out;
}
const { yin } = require('../lib/audio/pitch');
test('mono: follows a sung note with vibrato without octave jumps or dropouts', () => {
  const x = sung(150, 44100 * 4);
  for (const st of [3, -5, 7]) {
    const m = new Psola(2); m.setOn(true); m.ratio = 2 ** (st / 12);
    const y = run(m, x);
    const tr = pitchTrack(y, 20000, 170000), want = 150 * m.ratio;
    const bad = tr.filter((f) => !f || Math.abs(Math.log2(f / want)) > 0.15).length;
    assert.ok(bad <= tr.length * 0.05, `${st} st: ${bad} of ${tr.length} frames off (octave jump or lost): ${tr.map((f) => Math.round(f)).join(' ')}`);
  }
});
test('chord: each held note sung steadily from one voice (with vibrato in, steady notes out)', () => {
  const c = makeEngine('chord'); c.setOn(true);
  const notes = [220, 277.18, 329.63];
  c.targets = notes;
  const y = run(c, sung(150, 44100 * 3));
  const n = 32768, re = new Float64Array(n), im = new Float64Array(n);
  for (let i = 0; i < n; i++) re[i] = y[40000 + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));
  fft(re, im, false);
  const at = (hz) => { const k = Math.round(hz * n / SR); let m = 0; for (let j = k - 2; j <= k + 2; j++) m = Math.max(m, Math.hypot(re[j], im[j])); return m; };
  // Steady notes: each a sharp line (much stronger than 3 % off it, where vibrato would smear it).
  for (const f of notes) assert.ok(at(f) > 4 * at(f * 1.03) && at(f) > 4 * at(f * 0.97), `${f} Hz isn't a steady line`);
});

test('every engine takes every setting the player sends (as the worklet does) and keeps running', () => {
  for (const a of Object.keys(require('../lib/audio/pitch').ALGOS)) {
    const e = makeEngine(a);
    // What player-fx.js's pitch node does when it switches engine and when settings change.
    const extra = [{ formantRatio: 1, voices: null, targets: null, robotHz: 130.81 }, { formantRatio: 1.3, voices: [1, 1.5], targets: [220, 330], robotHz: 110 }, { formantRatio: 0.7, voices: null, targets: null, robotHz: 200 }];
    e.setOn(true);
    for (const x of extra) {
      e.formantRatio = x.formantRatio;
      if ('voices' in e) e.voices = x.voices;
      if ('targets' in e) e.targets = x.targets;
      if ('robotHz' in e) e.robotHz = x.robotHz;
      for (const r of [1, 1.2, 0.8]) {
        e.ratio = r;
        const y = run(e, sine(200, 6000));
        assert.ok(y.every(Number.isFinite), `${a}: bad samples`);
      }
    }
  }
});

test('live slicer: slice map keeps each hit as recorded; slice stretch fills the gaps; seeks and pauses are smooth', () => {
  const sr = 44100, beat = sr / 2, n = beat * 8, pcm = new Float32Array(n * 2);
  // A click (a decaying 1 kHz burst, 60 ms) on every beat, and a quiet tone underneath.
  for (let i = 0; i < n; i++) {
    const j = i % beat, v = (j < 0.06 * sr ? Math.exp(-j / (0.01 * sr)) * Math.sin((2 * Math.PI * 1000 * j) / sr) : 0) + 0.05 * Math.sin((2 * Math.PI * 220 * i) / sr);
    pcm[2 * i] = pcm[2 * i + 1] = v;
  }
  const cuts = Array.from({ length: 7 }, (_, k) => (k + 1) * beat);
  const run = (mode, rate, secs, seekAt) => {
    const s = new (require('../lib/audio/pitch').Slicer)(sr);
    s.setPcm(pcm); s.setSlices(cuts, mode); s.setClock(0, 0, rate, true);
    const B = 128, total = Math.round(secs * sr), L = new Float32Array(total), R = new Float32Array(total);
    for (let f = 0; f < total; f += B) {
      if (seekAt && f === Math.round(seekAt * sr / B) * B) s.setClock(2, f, rate, true);
      const oL = new Float32Array(B), oR = new Float32Array(B);
      s.process([], [oL, oR], f);
      L.set(oL.subarray(0, Math.min(B, total - f)), f);
    }
    return L;
  };
  const rms = (x, a, b) => { let e = 0; for (let i = a; i < b; i++) e += x[i] * x[i]; return Math.sqrt(e / (b - a)); };
  // Half speed, slice map: each beat now 1 s apart; the hit there, then silence (the slice ran out).
  const m = run('map', 0.5, 4);
  for (const x of m) assert.ok(Number.isFinite(x));
  assert.ok(rms(m, 2 * sr, 2 * sr + 0.03 * sr) > 0.2, 'the hit at 2 s');
  assert.ok(rms(m, 2.6 * sr, 2.95 * sr) < 1e-3, 'silence after the slice');
  // Slice stretch: the same hit, and the tone carries on between hits (no gap).
  const st = run('stretch', 0.5, 4);
  for (const x of st) assert.ok(Number.isFinite(x) && Math.abs(x) < 2);
  assert.ok(rms(st, 2 * sr, 2 * sr + 0.03 * sr) > 0.2);
  const mid = rms(st, 2.6 * sr, 2.95 * sr);
  assert.ok(mid > 0.02 && mid < 0.06, `the tone between hits (${mid})`);
  // Faster (1.5×) and a seek: no jumps bigger than the material has.
  const f = run('stretch', 1.5, 3, 1);
  let jump = 0; for (let i = 1; i < f.length; i++) jump = Math.max(jump, Math.abs(f[i] - f[i - 1]));
  assert.ok(jump < 0.5, `smooth (${jump})`);
});

test('time shaper one-shot (DJ brake): nothing before from, one cycle from there, then silence', () => {
  const { delayAt, SHAPES, TimeShaper } = require('../lib/audio/pitch');
  const g = { bpm: 120, offset: 0.1, from: 10, once: true }, sh = { ...SHAPES.tapestop, cycle: 4 };
  assert.strictEqual(delayAt(9.9, sh, g), 0);
  assert.ok(delayAt(11, sh, g) > 0 && delayAt(11.9, sh, g) > delayAt(11, sh, g));
  assert.strictEqual(delayAt(12.01, sh, g), -1);
  // Without once it repeats, counted from `from`.
  assert.ok(Math.abs(delayAt(12.5, sh, { ...g, once: false }) - delayAt(10.5, sh, g)) < 1e-9);
  // In the shaper: sound until the stop has run, then silence, never NaN.
  const sr = 8000, ts = new TimeShaper(2, sr);
  ts.grid = { bpm: 120, offset: 0, from: 1, once: true }; ts.setShape(sh); ts.setClock(0, 0, 1);
  const B = 128, out = [];
  for (let f = 0; f < sr * 4; f += B) {
    const x = [new Float32Array(B).fill(0.5), new Float32Array(B).fill(0.5)], o = [new Float32Array(B), new Float32Array(B)];
    ts.process(x, o, f); out.push(...o[0]);
  }
  for (const v of out) assert.ok(Number.isFinite(v));
  assert.ok(Math.abs(out[Math.round(0.5 * sr)] - 0.5) < 1e-3, 'untouched before');
  assert.ok(Math.abs(out[Math.round(3.5 * sr)]) < 1e-3, 'silent after the stop');
});
