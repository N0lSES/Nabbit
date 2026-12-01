// Test helper: synthetic songs (chords, melody, bass and drums) in a known key and tempo.
// Synthetic songs: chords in a key with bass and drums at a tempo, optionally detuned.
function song({ sr = 22050, secs = 30, bpm = 120, tonic = 0, mode = 'major', cents = 0, prog, drums = true, seed = 1 }) {
  const x = new Float32Array(sr * secs);
  let r = seed; const rnd = () => ((r = (r * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const hz = (midi) => 440 * 2 ** ((midi - 69 + cents / 100) / 12);
  const major = [0, 2, 4, 5, 7, 9, 11], minor = [0, 2, 3, 5, 7, 8, 10];
  const sc = mode === 'major' ? major : minor;
  const harm = [0, 2, 3, 5, 7, 8, 11];
  const deg = (d, oct, h) => 48 + tonic + (h ? harm : sc)[d % 7] + 12 * (Math.floor(d / 7) + oct);
  prog = prog || (mode === 'major' ? [0, 4, 5, 3] : [0, 3, 4, 0]);
  const beat = 60 / bpm, bar = beat * 4;
  for (let b = 0; b * bar < secs; b++) {
    const root = prog[b % prog.length];
    const H = mode === 'minor' && root === 4; // V chord: raised 7th (harmonic minor)
    const notes = [deg(root, 0, H), deg(root + 2, 0, H), deg(root + 4, 0, H), deg(root, 1, H)];
    const start = b * bar;
    // chord (8 eighth-note stabs) + melody note from the scale
    for (let e = 0; e < 8; e++) {
      const t0 = start + (e * beat) / 2;
      const mel = deg(root + [0, 2, 4, 2, 1, 4, 3, 2][e], 1);
      for (const [m, amp] of [...notes.map((n) => [n, 0.12]), [mel, 0.1], [deg(root, -1), 0.2]]) {
        const f = hz(m);
        for (let i = Math.floor(t0 * sr); i < Math.min(x.length, (t0 + beat / 2) * sr); i++) {
          const t = i / sr - t0, env = Math.exp(-t * 4);
          let v = 0;
          for (let h = 1; h <= 4; h++) v += Math.sin(2 * Math.PI * f * h * t) / h;
          x[i] += amp * env * v;
        }
      }
    }
  }
  if (drums) for (let k = 0; k * beat < secs; k++) {
    const t0 = k * beat;
    for (let i = Math.floor(t0 * sr); i < Math.min(x.length, (t0 + 0.15) * sr); i++) {
      const t = i / sr - t0;
      x[i] += 0.8 * Math.exp(-t * 30) * Math.sin(2 * Math.PI * (50 + 100 * Math.exp(-t * 40)) * t);
    }
    if (k % 2) for (let i = Math.floor(t0 * sr); i < Math.min(x.length, (t0 + 0.08) * sr); i++) x[i] += 0.3 * Math.exp(-(i / sr - t0) * 50) * rnd();
    const h = t0 + beat / 2;
    for (let i = Math.floor(h * sr); i < Math.min(x.length, (h + 0.03) * sr); i++) x[i] += 0.12 * Math.exp(-(i / sr - h) * 120) * rnd();
  }
  let mx = 0; for (const v of x) mx = Math.max(mx, Math.abs(v));
  for (let i = 0; i < x.length; i++) x[i] /= mx;
  return x;
}
module.exports = { song };
