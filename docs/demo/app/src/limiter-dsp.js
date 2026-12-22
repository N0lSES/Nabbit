// The output limiter (Player → Effects → Output limiter): the last thing before the volume, so no
// effect, EQ boost or ReplayGain lift can push the sound past its ceiling. A look-ahead brickwall:
// every sample is held back ~1.5 ms while the gain it needs is worked out, so the gain is already down
// when a peak arrives — no overshoot, no clicks.
//   the gain each sample needs (ceiling / its peak, at most 1)
//   → the lowest over the look-ahead window
//   → eased back up at the release speed (never above what's needed)
//   → averaged over the window (smooth, and still ≤ what each sample needs)
// makeLimiter is self-contained: player-fx.js puts its source in the audio worklet as it is.
(function (root) {
  function makeLimiter(sr) {
    const L = Math.max(16, Math.round(sr * 0.0015)); // look-ahead, in samples
    const xl = new Float32Array(L), xr = new Float32Array(L); // the held-back sound
    const mv = new Float64Array(L), mi = new Int32Array(L); // the window's lowest: a queue of rising values
    const box = new Float64Array(L); // the eased gains, for the average
    let n = 0, qh = 0, qt = 0, rel = 1, sum = L, ceil = 10 ** (-1 / 20), relC = 1 - Math.exp(-1 / (0.08 * sr)), on = false, low = 1;
    box.fill(1);
    const lim = {
      latency: L - 1,
      set(o) {
        if (!o) return;
        if ('ceiling' in o) ceil = 10 ** (Math.min(0, Math.max(-24, Number(o.ceiling) || 0)) / 20);
        if ('release' in o) relC = 1 - Math.exp(-1 / (Math.min(2, Math.max(0.005, (Number(o.release) || 80) / 1000)) * sr));
        if ('on' in o && !!o.on !== on) { on = !!o.on; lim.reset(); }
      },
      reset() { xl.fill(0); xr.fill(0); box.fill(1); n = 0; qh = qt = 0; rel = 1; sum = L; low = 1; },
      // How far the gain went down since last asked (dB, ≤ 0), then starts again.
      reduction() { const db = 20 * Math.log10(Math.max(1e-6, low)); low = 1; return db; },
      process(Lc, Rc, count) {
        if (!on) return;
        for (let i = 0; i < count; i++) {
          const a = Lc[i], b = Rc[i];
          const pk = Math.max(Math.abs(a), Math.abs(b));
          const need = pk > ceil ? ceil / pk : 1;
          // The window's lowest need (a queue kept in rising order; old ones leave from the front).
          while (qt > qh && mi[qh % L] <= n - L) qh++; // left the window
          while (qt > qh && mv[(qt - 1) % L] >= need) qt--;
          mv[qt % L] = need; mi[qt % L] = n; qt++;
          const m = mv[qh % L];
          // Down at once, back up at the release speed.
          rel = m < rel ? m : rel + (m - rel) * relC;
          const p = n % L;
          sum += rel - box[p]; box[p] = rel;
          if ((n & 4095) === 0) { sum = 0; for (let k = 0; k < L; k++) sum += box[k]; } // no drift
          const g = Math.min(1, sum / L);
          if (g < low) low = g;
          // Out: the sample from L−1 ago (the oldest held), at the gain; the newest goes in its place.
          const q = (p + 1) % L;
          let ol = xl[q] * g, or = xr[q] * g;
          // A last guard against rounding (never really reached).
          if (ol > ceil) ol = ceil; else if (ol < -ceil) ol = -ceil;
          if (or > ceil) or = ceil; else if (or < -ceil) or = -ceil;
          xl[p] = a; xr[p] = b;
          Lc[i] = ol; Rc[i] = or;
          n++;
        }
      },
    };
    return lim;
  }
  const api = { makeLimiter };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.NabbitLimiter = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
