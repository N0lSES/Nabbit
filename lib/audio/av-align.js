// Lines a song (your file) up with its music video's sound, written for Nabbit from textbook methods (no
// third-party code), so the video plays in step with your file even when it has a different intro, a
// skit in the middle, a cut-down edit or a longer outro.
//   1. Features, 10 a second, for both: a chroma (the 12 notes) and the loudness in 12 bands, each
//      z-scored over the track (so a frame is compared by its shape, not how loud the track is).
//   2. A local alignment (Smith–Waterman) of the two frame sequences: matching frames score their
//      similarity minus a threshold, skipping a stretch of either one costs a little a frame. The best
//      path is how the two line up, with jumps where one has a part the other hasn't.
//   3. The path cut into straight runs (the same offset), each run's offset refined to the hundredth of
//      a second by lining the two onset envelopes (100 a second) up, and runs with the same offset joined.
// align(song, video, rate) → { segs: [{ a0, a1, v0 }] (song time a in [a0, a1) plays with video time
//   v0 + (a - a0)), coverage (the share of the song matched, 0–1), score (the matched frames' mean
//   similarity, 0–1), ok (good enough to use) }.
// videoTime(map, a) → the video's time for song time a, or { hold } between runs (the video waits there).
// Loads in Node (main.js runs it in a worker thread; tests) and as a plain script.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.AvAlign = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  function fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
      for (let i = 0; i < n; i += len) {
        let cr = 1, ci = 0;
        for (let k = 0; k < len / 2; k++) {
          const a = i + k, b = a + len / 2;
          const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
          re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
          const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
        }
      }
    }
  }
  const hann = (n) => { const w = new Float32Array(n); for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)); return w; };

  // Magnitude spectra, one per hop: calls fn(frameIndex, mag) (mag: Float32Array of n / 2).
  function spectra(x, n, hop, fn) {
    const w = hann(n), re = new Float32Array(n), im = new Float32Array(n), mag = new Float32Array(n / 2);
    const frames = Math.max(0, Math.floor((x.length - n) / hop) + 1);
    for (let f = 0; f < frames; f++) {
      const o = f * hop;
      for (let i = 0; i < n; i++) { re[i] = x[o + i] * w[i]; im[i] = 0; }
      fft(re, im);
      for (let k = 0; k < n / 2; k++) mag[k] = Math.hypot(re[k], im[k]);
      fn(f, mag);
    }
    return frames;
  }

  // 1. The frames to compare: 24 numbers each (12 notes, 12 bands), z-scored per dimension, then unit length.
  const FPS = 10, D = 24;
  function features(x, rate) {
    const n = 4096, hop = Math.round(rate / FPS);
    const frames = Math.max(0, Math.floor((x.length - n) / hop) + 1);
    const out = new Float32Array(frames * D);
    const binHz = rate / n;
    const pc = new Int8Array(n / 2).fill(-1), band = new Int8Array(n / 2).fill(-1);
    for (let k = 1; k < n / 2; k++) {
      const hz = k * binHz;
      if (hz >= 55 && hz <= 4000) pc[k] = ((Math.round(12 * Math.log2(hz / 440)) % 12) + 12) % 12;
      if (hz >= 40 && hz <= 10000) band[k] = Math.min(11, Math.floor((12 * Math.log(hz / 40)) / Math.log(10000 / 40)));
    }
    spectra(x, n, hop, (f, mag) => {
      const o = f * D;
      for (let k = 1; k < n / 2; k++) {
        const m = mag[k];
        if (pc[k] >= 0) out[o + pc[k]] += m;
        if (band[k] >= 0) out[o + 12 + band[k]] += m * m;
      }
      let s = 0;
      for (let i = 0; i < 12; i++) s += out[o + i];
      for (let i = 0; i < 12; i++) out[o + i] = s > 0 ? out[o + i] / s : 0;
      for (let i = 12; i < D; i++) out[o + i] = Math.log10(1e-9 + out[o + i]);
    });
    // z-score each dimension over the track, then each frame to unit length
    for (let d = 0; d < D; d++) {
      let m = 0, v = 0;
      for (let f = 0; f < frames; f++) m += out[f * D + d];
      m /= frames || 1;
      for (let f = 0; f < frames; f++) { const z = out[f * D + d] - m; v += z * z; }
      const sd = Math.sqrt(v / (frames || 1)) || 1;
      for (let f = 0; f < frames; f++) out[f * D + d] = (out[f * D + d] - m) / sd;
    }
    for (let f = 0; f < frames; f++) {
      let s = 0;
      for (let d = 0; d < D; d++) s += out[f * D + d] ** 2;
      s = Math.sqrt(s) || 1;
      for (let d = 0; d < D; d++) out[f * D + d] /= s;
    }
    return { frames, f: out };
  }

  // Onset strength (spectral flux), 100 a second: for the fine offsets.
  function onsets(x, rate) {
    const n = 1024, hop = Math.round(rate / 100);
    let prev = null;
    const env = [];
    spectra(x, n, hop, (f, mag) => {
      let s = 0;
      if (prev) for (let k = 1; k < n / 2; k++) { const dv = Math.log1p(mag[k]) - Math.log1p(prev[k]); if (dv > 0) s += dv; }
      env.push(s);
      prev = Float32Array.from(mag);
    });
    const e = Float32Array.from(env);
    let m = 0;
    for (const v of e) m += v;
    m /= e.length || 1;
    for (let i = 0; i < e.length; i++) e[i] = Math.max(0, e[i] - m);
    return e;
  }

  // 2. Smith–Waterman over the frames: the best-scoring path (matched frames: sim − THR; a skipped frame: −GAP).
  const THR = 0.35, GAP = 0.25;
  function localAlign(A, B) {
    const n = A.frames, m = B.frames;
    if (!n || !m) return { path: [], score: 0 };
    const back = new Uint8Array(n * m); // 0 stop, 1 diagonal, 2 up (skip a song frame), 3 left (skip a video frame)
    let prev = new Float32Array(m + 1), cur = new Float32Array(m + 1);
    let best = 0, bi = -1, bj = -1;
    for (let i = 0; i < n; i++) {
      cur[0] = 0;
      const ao = i * D;
      for (let j = 0; j < m; j++) {
        const bo = j * D;
        let sim = 0;
        for (let d = 0; d < D; d++) sim += A.f[ao + d] * B.f[bo + d];
        const dg = prev[j] + sim - THR, up = prev[j + 1] - GAP, lf = cur[j] - GAP;
        let v = 0, how = 0;
        if (dg > v) { v = dg; how = 1; }
        if (up > v) { v = up; how = 2; }
        if (lf > v) { v = lf; how = 3; }
        cur[j + 1] = v;
        back[i * m + j] = how;
        if (v > best) { best = v; bi = i; bj = j; }
      }
      [prev, cur] = [cur, prev];
    }
    // back from the best cell: the matched frame pairs, in order
    const path = [];
    let i = bi, j = bj;
    while (i >= 0 && j >= 0) {
      const how = back[i * m + j];
      if (!how) break;
      if (how === 1) { path.push([i, j]); i--; j--; } else if (how === 2) i--; else j--;
    }
    path.reverse();
    return { path, score: best };
  }

  // 3a. The matched pairs cut into runs of one offset (j − i), short wobbles smoothed over.
  function runsOf(path) {
    const runs = [];
    for (const [i, j] of path) {
      const off = j - i, r = runs[runs.length - 1];
      if (r && Math.abs(off - r.off) <= 1 && i - r.i1 <= 3) { r.i1 = i; r.n++; } else runs.push({ i0: i, i1: i, off, n: 1 });
    }
    return runs.filter((r) => r.n >= 20); // 2 s at least
  }
  // 3b. A run's offset to the hundredth: the shift (in 10 ms steps, ±0.3 s around it) that lines the onsets up best.
  function refine(ea, ev, a0, a1, offS) {
    const s0 = Math.max(0, Math.round(a0 * 100)), s1 = Math.min(ea.length, Math.round(a1 * 100));
    let bestK = 0, best = -Infinity;
    for (let k = -30; k <= 30; k++) {
      const sh = Math.round(offS * 100) + k;
      let s = 0;
      for (let t = s0; t < s1; t++) { const u = t + sh; if (u >= 0 && u < ev.length) s += ea[t] * ev[u]; }
      if (s > best) { best = s; bestK = k; }
    }
    return Math.round(offS * 100 + bestK) / 100;
  }

  function align(song, video, rate) {
    const A = features(song, rate), B = features(video, rate);
    const { path } = localAlign(A, B);
    const ea = onsets(song, rate), ev = onsets(video, rate);
    let sum = 0;
    for (const [i, j] of path) { let s = 0; for (let d = 0; d < D; d++) s += A.f[i * D + d] * B.f[j * D + d]; sum += s; }
    const runs = runsOf(path);
    const segs = [];
    for (const r of runs) {
      const a0 = r.i0 / FPS, a1 = (r.i1 + 1) / FPS;
      const off = refine(ea, ev, a0, a1, r.off / FPS);
      const last = segs[segs.length - 1];
      if (last && Math.abs(last.v0 - last.a0 - off) < 0.03 && a0 - last.a1 < 2) last.a1 = a1;
      else segs.push({ a0, a1, v0: a0 + off });
    }
    // Runs a moment apart in the song (the frames around a jump don't match cleanly) meet halfway.
    for (let k = 1; k < segs.length; k++) {
      const p = segs[k - 1], q = segs[k];
      if (q.a0 - p.a1 > 0 && q.a0 - p.a1 < 1.5) { const mid = (p.a1 + q.a0) / 2; q.v0 -= q.a0 - mid; q.a0 = mid; p.a1 = mid; }
    }
    // The first run reaches back to the song's start, the last to its end, where the video has them.
    const songLen = song.length / rate, vidLen = video.length / rate;
    if (segs.length) {
      const f = segs[0], back = Math.min(f.a0, f.v0);
      f.a0 -= back; f.v0 -= back;
      const l = segs[segs.length - 1];
      l.a1 = Math.min(songLen, l.a1 + Math.max(0, Math.min(songLen - l.a1, vidLen - (l.v0 + (l.a1 - l.a0)))));
    }
    let covered = 0;
    for (const s of segs) covered += s.a1 - s.a0;
    const coverage = songLen ? Math.min(1, covered / songLen) : 0;
    const score = path.length ? sum / path.length : 0;
    return { segs: segs.map((s) => ({ a0: +s.a0.toFixed(2), a1: +s.a1.toFixed(2), v0: +s.v0.toFixed(2) })), coverage: +coverage.toFixed(3), score: +score.toFixed(3), ok: coverage >= 0.5 && score >= 0.65 };
  }

  // The video's time for song time a: in a run, by its offset; between runs (the song has a part the
  // video hasn't), { hold: the video time where the last run ended }; before the first, its start.
  function videoTime(map, a) {
    const segs = (map && map.segs) || [];
    if (!segs.length) return a;
    for (const s of segs) if (a >= s.a0 && a < s.a1) return s.v0 + (a - s.a0);
    let held = null;
    for (const s of segs) if (s.a1 <= a) held = s.v0 + (s.a1 - s.a0);
    return { hold: held == null ? segs[0].v0 : held };
  }

  return { align, videoTime, features, onsets, FPS };
});
