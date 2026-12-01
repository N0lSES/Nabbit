// The first drop of a song: a buildup where the bass falls away (a breakdown, a riser) for a couple of
// seconds, then the bass and the whole sound come slamming back. Fed the low end and the overall level
// (0 … 1 each) every ~50 ms; says true once, at the drop, per song. Loads as a CommonJS module (tests)
// and as window.NabbitDrop (the page).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NabbitDrop = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  /**
   * A new detector. o: { minSong (s before a drop can count, default 8), breakdown (s of thin bass, 1.5) }.
   * feed(bass, level, t) → true at the drop (t: seconds into the song). reset() for a new song.
   */
  function create(o = {}) {
    const MIN_SONG = o.minSong != null ? o.minSong : 8, NEED = o.breakdown != null ? o.breakdown : 1.5;
    let slow = 0, fast = 0, lastT = null, thinFor = 0, thinSum = 0, thinN = 0, before = 0, armed = false, graceUntil = 0, fired = false;
    function reset() { slow = 0; fast = 0; lastT = null; thinFor = 0; thinSum = 0; thinN = 0; before = 0; armed = false; graceUntil = 0; fired = false; }
    function feed(bass, level, t) {
      if (fired || !(bass >= 0) || !(level >= 0) || !(t >= 0)) return false;
      const dt = lastT == null ? 0.05 : Math.max(0, Math.min(0.5, t - lastT));
      if (lastT != null && t < lastT - 1) { reset(); } // sought back: start over
      lastT = t;
      // The song's usual bass (over ~6 s) and the bass right now (~0.15 s).
      const ks = 1 - Math.exp(-dt / 6), kf = 1 - Math.exp(-dt / 0.15);
      fast += (bass - fast) * kf;
      if (!armed) slow += (bass - slow) * ks;
      // Thin: the bass well under the usual, but the song's still going (not a fade to silence).
      const thin = slow > 0.12 && fast < slow * 0.45 && level > 0.06;
      if (thin) {
        if (thinFor === 0) before = slow;
        thinFor += dt; thinSum += fast; thinN++;
        if (thinFor >= NEED && t >= MIN_SONG) { armed = true; graceUntil = t + 1.2; }
      } else if (armed) {
        // Back: a real drop if it comes back hard (well over the breakdown, near the song's usual).
        const low = thinN ? thinSum / thinN : 0;
        if (fast > Math.max(low * 2.2, before * 0.8, 0.2)) { fired = true; return true; }
        if (t > graceUntil) { armed = false; thinFor = 0; thinSum = 0; thinN = 0; }
      } else { thinFor = Math.max(0, thinFor - dt * 2); if (thinFor === 0) { thinSum = 0; thinN = 0; } }
      if (armed && thin) graceUntil = t + 1.2;
      return false;
    }
    return { feed, reset, get fired() { return fired; } };
  }
  /**
   * Bar by bar (when the beat is known): every beat, how loud it is (the bass and the whole sound), and
   * the bar before it (its last 4 beats). When the bar was thin (well under the song's fullest bars: a
   * breakdown, a buildup) and the next beat comes in loud — the bass back hard, as loud as the song
   * gets — that's the drop: true, a moment into that beat (on its downbeat). Once per song.
   * feed(bass, level, t, beat) with beat { n (beats so far), ph (0..1 through it) }; o: { minSong (8 s) }.
   */
  function createBars(o = {}) {
    const MIN_SONG = o.minSong != null ? o.minSong : 8;
    let beats = [], cur = null, fullBass = 0, fullAll = 0, fired = false, checked = -1;
    function reset() { beats = []; cur = null; fullBass = 0; fullAll = 0; fired = false; checked = -1; }
    const mean = (xs, k) => xs.reduce((s, b) => s + b[k], 0) / xs.length;
    function feed(bass, level, t, beat) {
      if (fired || !beat || !(bass >= 0) || !(level >= 0)) return false;
      const n = beat.n;
      if (cur && (n < cur.n || n > cur.n + 8)) { const f = fired; reset(); fired = f; } // sought: start over
      if (!cur || n !== cur.n) {
        if (cur && cur.c) {
          const b = { n: cur.n, bass: cur.b / cur.c, all: cur.a / cur.c };
          beats.push(b);
          if (beats.length > 64) beats.shift();
          // The song's fullest bars so far (a bar's average, kept slowly falling so a loud intro fades).
          if (beats.length >= 4) {
            const bar = beats.slice(-4);
            fullBass = Math.max(fullBass * 0.995, mean(bar, 'bass'));
            fullAll = Math.max(fullAll * 0.995, mean(bar, 'all'));
          }
        }
        cur = { n, b: 0, a: 0, c: 0 };
      }
      cur.b += bass; cur.a += level; cur.c++;
      // A moment into the beat (enough to hear its kick): is this where it gets loud?
      if (beat.ph < 0.12 || beat.ph > 0.5 || checked === n || t < MIN_SONG || beats.length < 8) return false;
      checked = n;
      const prev = beats.slice(-4);
      if (prev.length < 4 || prev[3].n !== n - 1) return false;
      const pb = mean(prev, 'bass'), pa = mean(prev, 'all'), hb = cur.b / cur.c, ha = cur.a / cur.c;
      const thinBefore = pb < fullBass * 0.6 || pa < fullAll * 0.6;
      const loudNow = hb > Math.max(pb * 1.7, pb + 0.15, 0.3) && hb >= fullBass * 0.8 && ha >= pa * 1.1;
      if (thinBefore && loudNow) { fired = true; return true; }
      return false;
    }
    return { feed, reset, get fired() { return fired; } };
  }
  /**
   * The drops in a whole song, from its audio (main.js runs this with the DJ analysis): mono samples x
   * at rate, and the song's beat grid (bpm, offset: the first beat, s). Listens to the low end (under
   * ~120 Hz: the kick and the bass line):
   *   kicks   where the low end jumps up sharply (a rise of 3 dB or more within 30 ms), at least 0.1 s apart
   *   beats   for each beat of the grid: was there a kick on it, and how much bass between the kicks
   * (The grid's phase is moved onto the kicks; a drop's time is its kick's.)
 * A drop is a beat with a kick where the 2 bars before had (almost) no kick or bass, and the 2 bars
   * from it have a kick on (nearly) every beat and the bass as full as the song gets.
   * → [{ t (s, the drop's beat), s (how big: the bass after over before) }], earliest first (≤ 8).
   */
  function findDrops(x, rate, bpm, offset = 0) {
    if (!x || !x.length || !(rate > 0) || !(bpm >= 40 && bpm <= 260)) return [];
    // The low end: two one-pole low-passes at ~120 Hz, its energy every 10 ms.
    const hop = Math.max(1, Math.round(rate / 100)), nf = Math.floor(x.length / hop), k = 1 - Math.exp((-2 * Math.PI * 120) / rate);
    const e = new Float32Array(nf);
    let a = 0, b = 0;
    for (let f = 0; f < nf; f++) {
      let s = 0;
      for (let i = f * hop, end = i + hop; i < end; i++) { a += k * (x[i] - a); b += k * (a - b); s += b * b; }
      e[f] = s / hop;
    }
    const db = (v) => 10 * Math.log10(v + 1e-10);
    // Kicks: the low end up 3 dB or more on the last 30 ms, at its sharpest point, 0.1 s apart.
    let peakE = 0;
    for (let f = 0; f < nf; f++) if (e[f] > peakE) peakE = e[f];
    const floor = peakE * 0.003; // 25 dB under the loudest: not just noise getting louder
    const rise = new Float32Array(nf);
    for (let f = 3; f < nf; f++) rise[f] = Math.max(0, db(e[f]) - Math.min(db(e[f - 1]), db(e[f - 2]), db(e[f - 3])));
    const kick = new Uint8Array(nf);
    let lastKick = -1e9;
    for (let f = 3; f < nf - 3; f++) {
      if (rise[f] < 3 || rise[f] < rise[f - 1] || rise[f] < rise[f + 1]) continue;
      const after = Math.max(e[f], e[f + 1], e[f + 2]);
      if (after < floor || f - lastKick < 0.1 * (rate / hop)) continue;
      kick[f] = 1; lastKick = f;
    }
    // Each beat: a kick within 70 ms of it, and the bass under it (its average energy).
    const P = 60 / bpm, dur = x.length / rate, fps = rate / hop, near = Math.round(0.07 * fps);
    // The grid lined up with the kicks: the tempo's first beat can sit on the off-beat (hi-hats), so
    // the phase where the most kicks fall on the beat (10 ms steps) is used instead.
    // (Weighted by how hard each one hits, so off-beat bass notes don't pull it over.)
    const kicks = [];
    for (let f = 0; f < nf; f++) if (kick[f]) kicks.push([f / fps, rise[f]]);
    if (kicks.length >= 16) {
      const start = ((offset % P) + P) % P;
      let best = -1, bestPh = start;
      for (let s = 0; s < P; s += 0.01) {
        const ph = (start + s) % P;
        let n = 0;
        for (const [t, w] of kicks) { const d = (((t - ph) % P) + P) % P; if (d < 0.04 || P - d < 0.04) n += w; }
        if (n > best + 1e-9) { best = n; bestPh = ph; }
      }
      offset = bestPh;
    }
    const i0 = Math.ceil((0 - offset) / P);
    const beats = [];
    for (let i = i0; offset + i * P < dur - P; i++) {
      const t = offset + i * P, f0 = Math.round(t * fps), f1 = Math.round((t + P) * fps);
      let hit = 0, at = t;
      for (let f = Math.max(0, f0 - near); f <= Math.min(nf - 1, f0 + near); f++) if (kick[f]) { hit = 1; at = f / fps; break; }
      let s = 0, c = 0;
      // The bass under it: between the kicks (the beat's second half, where the kick has died away),
      // so a build with the kick but no bass line doesn't count as full.
      for (let f = Math.max(0, Math.round(f0 + (f1 - f0) * 0.45)); f < Math.min(nf, f1); f++) { s += e[f]; c++; }
      beats.push({ t: at, hit, bass: c ? s / c : 0 });
    }
    if (beats.length < 24) return [];
    const sorted = beats.map((q) => q.bass).sort((p, q) => p - q);
    const full = sorted[Math.floor(sorted.length * 0.85)] || 0;
    if (!(full > 0)) return [];
    const out = [];
    for (let i = 8; i + 8 <= beats.length; i++) {
      const q = beats[i];
      if (q.t < 8 || !q.hit || q.bass < full * 0.5) continue;
      let kb = 0, ka = 0, bb = 0, ba = 0;
      for (let j = i - 8; j < i; j++) { kb += beats[j].hit; bb += beats[j].bass; }
      for (let j = i; j < i + 8; j++) { ka += beats[j].hit; ba += beats[j].bass; }
      bb /= 8; ba /= 8;
      if (ka < 6 || ba < full * 0.6) continue;
      if (!(kb <= 2 || bb <= ba * 0.3)) continue;
      out.push({ t: Math.round(q.t * 1000) / 1000, s: Math.round((ba / Math.max(bb, full * 0.01)) * 10) / 10 });
      if (out.length >= 8) break;
      i += 15; // the next one's at least 4 bars on
    }
    return out;
  }
  return { create, createBars, findDrops };
});
