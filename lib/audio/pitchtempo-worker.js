// Audio Tools → Change pitch and tempo: the offline render (a worker thread of the main process), for
// the rhythm modes and for the engines ffmpeg doesn't have (Pro, Mono, Resynth, Chord). The same code
// as the live preview (pitch.js, rhythm.js), so the export sounds like what you heard.
// In (workerData): { inFile, outFile (raw interleaved stereo f32), sr, rhythm, tempo, record, engine,
// semis, formantRatio, voices, robotHz, force }. Out: { progress } messages, then { done } or { error }.
'use strict';
const { parentPort, workerData: o } = require('worker_threads');
const fs = require('fs');
const P = require('./pitch');
const R = require('./rhythm');

function deinterleave(buf) {
  const f = new Float32Array(buf.buffer, buf.byteOffset, Math.floor(buf.byteLength / 4));
  const n = f.length >> 1, L = new Float32Array(n), Rr = new Float32Array(n);
  for (let i = 0; i < n; i++) { L[i] = f[2 * i]; Rr[i] = f[2 * i + 1]; }
  return [L, Rr];
}
// Like a record: read faster or slower (pitch and tempo together), cubic.
function resample(ch, r) {
  const n = ch[0].length, m = Math.floor(n / r);
  return ch.map((x) => {
    const y = new Float32Array(m);
    for (let i = 0; i < m; i++) {
      const p = i * r, k = Math.floor(p), f = p - k;
      const a = x[k - 1] || 0, b = x[k] || 0, c = x[k + 1] || 0, d = x[k + 2] || 0;
      y[i] = b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
    }
    return y;
  });
}

try {
  const sr = o.sr || 44100;
  let ch = deinterleave(fs.readFileSync(o.inFile));
  // Only where the slices are (for the live slicer): the file's markers, the grid or the hits.
  if (o.cutsOnly) {
    const r = o.rhythm || {};
    const cuts = R.cutsFor(ch, sr, r) || R.onsets(ch, sr, { sensitivity: r.sensitivity || 1 });
    parentPort.postMessage({ done: true, cuts: Array.from(cuts) });
    return;
  }
  const tell = (p) => parentPort.postMessage({ progress: Math.max(0, Math.min(1, p)) });
  tell(0.05);
  // 1. Rhythm (the timing).
  if (o.rhythm && o.rhythm.mode) ch = R.apply(ch, sr, o.rhythm);
  tell(0.35);
  const r = 2 ** ((Number(o.semis) || 0) / 12);
  if (o.record) {
    // 2. Like a record: pitch and tempo together.
    if (Math.abs(r - 1) > 1e-6) ch = resample(ch, r);
  } else {
    // 2. Tempo (pitch kept), unless the rhythm mode already set it.
    const t = Number(o.tempo) || 1;
    if (Math.abs(t - 1) > 1e-6 && !(o.rhythm && o.rhythm.mode)) ch = R.stretch(ch, 0, ch[0].length, Math.round(ch[0].length / t));
    tell(0.55);
    // 3. Pitch, with the engine picked (the same code the player runs).
    if (Math.abs(r - 1) > 1e-6 || o.force) {
      const e = P.makeEngine(o.engine || 'pv', 2, sr);
      e.ratio = r;
      e.formantRatio = Number(o.formantRatio) || 1;
      if ('voices' in e) e.voices = Array.isArray(o.voices) && o.voices.length ? o.voices : null;
      if ('targets' in e) e.targets = Array.isArray(o.targets) && o.targets.length ? o.targets : null;
      if ('robotHz' in e && o.robotHz) e.robotHz = o.robotHz;
      e.setOn(true);
      const n = ch[0].length, lat = e.latency, B = 128, outL = new Float32Array(n), outR = new Float32Array(n);
      const inL = new Float32Array(B), inR = new Float32Array(B), oL = new Float32Array(B), oR = new Float32Array(B);
      // Fed the song and then its delay's worth of silence; the first `lat` samples out are dropped.
      for (let i = 0; i < n + lat; i += B) {
        for (let j = 0; j < B; j++) { const k = i + j; inL[j] = k < n ? ch[0][k] : 0; inR[j] = k < n ? ch[1][k] : 0; }
        e.process([inL, inR], [oL, oR]);
        for (let j = 0; j < B; j++) { const k = i + j - lat; if (k >= 0 && k < n) { outL[k] = oL[j]; outR[k] = oR[j]; } }
        if ((i & 0x3ffff) === 0) tell(0.55 + (0.4 * i) / (n + lat));
      }
      ch = [outL, outR];
    }
  }
  const n = ch[0].length, f = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { f[2 * i] = ch[0][i]; f[2 * i + 1] = ch[1][i]; }
  fs.writeFileSync(o.outFile, Buffer.from(f.buffer));
  parentPort.postMessage({ done: true, samples: n });
} catch (e) {
  parentPort.postMessage({ error: e && e.message ? e.message : String(e) });
}
