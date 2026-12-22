// The Effects panel's extra effects ("Add an effect"): Tape machine, Bitcrush and MP3 crunch. Added when
// you want them, so the panel stays short. Used in three places: the audio thread (player-fx.js's worklet:
// the sound), the page (their names, sliders and presets) and the tests.
//
// Each: { id, name, what, params: [{ key, label, min, max, step, default, unit } or { key, label, options,
// default }], presets: { name: { key: value } }, latency (samples), make(sampleRate) → { set(params),
// process(L, R, n) in place } }. Plug-ins' effects have the same shape (nabbit.effect), run in the plug-in.
//
// MP3 crunch is Poop Deck's (matt_404), made after ArdenButterfield's Maim plug-in: its own code, the same idea.
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make();
  else root.NabbitFxMore = make();
})(typeof globalThis !== 'undefined' ? globalThis : this, () => {
  'use strict';
  const TAU = Math.PI * 2;
  const pct = (key, label, def) => ({ key, label, min: 0, max: 100, step: 1, default: def, unit: '%' });
  // A steady random number source (Math.random would make every render differ).
  const noise = (seed) => { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; };

  // Past full volume: rounded off (a bent codec can throw a spike).
  const soft = (x) => Math.sign(x) * (1 + 0.15 * Math.tanh(Math.abs(x) - 1));

  // ---------- Tape machine: wow and flutter, saturation, a duller top, hiss ----------
  class Tape {
    constructor(sr) {
      this.sr = sr;
      this.N = 1 << Math.ceil(Math.log2(sr * 0.06));
      this.buf = [new Float32Array(this.N), new Float32Array(this.N)];
      this.w = 0; this.base = Math.round(sr * TAPE_BASE);
      this.p1 = 0; this.p2 = 0; this.p3 = 0; this.drift = 0; this.driftTo = 0; this.t = 0;
      this.lp = [0, 0]; this.lp2 = [0, 0]; this.hb = [0, 0]; this.nl = [0, 0]; this.dc = [0, 0];
      this.depth = 0; this.rnd = noise(7);
      this.set({});
    }
    set(p) {
      const v = (k, d) => Math.max(0, Math.min(1, (Number.isFinite(p[k]) ? p[k] : d) / 100));
      this.wob = v('wobble', 34); this.warm = v('warmth', 62); this.hiss = v('hiss', 12); this.mix = v('mix', 100);
      // An older tape: more off the top. (one-pole low-passes, two of them)
      const fc = 19000 * Math.pow(0.24, this.warm * 0.75 + this.wob * 0.25);
      this.a = 1 - Math.exp(-TAU * Math.min(fc, this.sr * 0.45) / this.sr);
      this.drive = 1 + this.warm * 3.2;
      // As loud as it came, near enough, for quiet and loud songs alike.
      const n0 = 0.75 / Math.tanh(this.drive * 0.75);
      this.norm = n0 * Math.pow(this.drive * n0, -0.75);
      this.hbA = 1 - Math.exp(-TAU * 110 / this.sr);
    }
    process(L, R, n) {
      const sr = this.sr, N = this.N, M = N - 1, ch = [L, R], w1 = TAU * 0.55 / sr, w2 = TAU * 6.3 / sr, w3 = TAU * 11.7 / sr, a = this.a;
      const want = this.wob * this.wob;
      for (let i = 0; i < n; i++) {
        this.depth += (want - this.depth) * 0.0004;
        this.p1 += w1; this.p2 += w2; this.p3 += w3;
        if (this.p1 > TAU) this.p1 -= TAU; if (this.p2 > TAU) this.p2 -= TAU; if (this.p3 > TAU) this.p3 -= TAU;
        if (--this.t <= 0) { this.driftTo = this.rnd() * 2 - 1; this.t = Math.floor(sr * (0.2 + this.rnd() * 0.5)); }
        this.drift += (this.driftTo - this.drift) * 0.00006;
        // seconds of delay: slow wow, quick flutter, and a wander
        const d = this.base + this.depth * sr * (0.0042 * Math.sin(this.p1) + 0.00022 * Math.sin(this.p2) + 0.00009 * Math.sin(this.p3) + 0.004 * this.drift);
        const at = this.w - d, f = Math.floor(at), fr = at - f, dry = (this.w - this.base) & M;
        for (let c = 0; c < 2; c++) {
          const b = this.buf[c];
          b[this.w & M] = ch[c][i];
          let x = b[f & M] * (1 - fr) + b[(f + 1) & M] * fr;
          this.hb[c] += (x - this.hb[c]) * this.hbA;
          x += this.hb[c] * this.warm * 0.35; // the head's bump in the bass
          const bias = 0.08 * this.warm;
          x = (Math.tanh((x + bias) * this.drive) - Math.tanh(bias * this.drive)) * this.norm;
          this.lp[c] += (x - this.lp[c]) * a;
          this.lp2[c] += (this.lp[c] - this.lp2[c]) * a;
          x = this.warm + this.wob > 0 ? this.lp2[c] : x;
          if (this.hiss) { const r = (this.rnd() - 0.5) * this.hiss * this.hiss * 0.05; this.nl[c] += (r - this.nl[c]) * 0.35; x += r - this.nl[c] * 0.6; }
          ch[c][i] = b[dry] * (1 - this.mix) + x * this.mix;
        }
        this.w = (this.w + 1) % (N * 1024);
      }
    }
  }
  const TAPE_BASE = 0.012;

  // ---------- Bitcrush: fewer bits, a lower sample rate ----------
  class Crush {
    constructor(sr) { this.sr = sr; this.ph = 1; this.h = [0, 0]; this.set({}); }
    set(p) {
      const v = (k, d) => (Number.isFinite(p[k]) ? p[k] : d);
      this.q = Math.pow(2, Math.max(1, Math.min(16, v('bits', 6))) - 1);
      this.step = Math.min(1, Math.max(500, v('rate', 11) * 1000) / this.sr);
      this.mix = Math.max(0, Math.min(1, v('mix', 100) / 100));
    }
    process(L, R, n) {
      const q = this.q, m = this.mix;
      for (let i = 0; i < n; i++) {
        this.ph += this.step;
        if (this.ph >= 1) { this.ph -= 1; this.h[0] = Math.round(L[i] * q) / q; this.h[1] = Math.round(R[i] * q) / q; }
        L[i] += (this.h[0] - L[i]) * m; R[i] += (this.h[1] - R[i]) * m;
      }
    }
  }

  // ---------- MP3 crunch: a lossy codec, bent ----------
  // MDCT frames (512), an encoder's bit budget, bands swapped, stuck frames, and packets lost as on a bad call.
  const M = 512;
  const EDGES = [0, 4, 8, 12, 16, 20, 24, 30, 36, 44, 52, 62, 74, 90, 110, 134, 162, 196, 238, 288, 342, 418, 576];
  class Codec {
    constructor(sr) {
      this.sr = sr; this.rnd = noise(1);
      const H = this.H = M / 2, f = (n) => new Float32Array(n);
      this.win = f(2 * M); for (let n = 0; n < 2 * M; n++) this.win[n] = Math.sin(Math.PI * (n + 0.5) / (2 * M));
      this.pre = f(2 * H); this.post = f(2 * H);
      for (let n = 0; n < H; n++) { const a = -Math.PI * (4 * n + 1) / (4 * M), b = -Math.PI * n / M; this.pre[2 * n] = Math.cos(a); this.pre[2 * n + 1] = Math.sin(a); this.post[2 * n] = Math.cos(b); this.post[2 * n + 1] = Math.sin(b); }
      this.rev = new Uint16Array(H); const bits = Math.log2(H);
      for (let i = 0; i < H; i++) { let r = 0; for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b); this.rev[i] = r; }
      this.tw = f(H); for (let i = 0; i < H / 2; i++) { this.tw[2 * i] = Math.cos(-TAU * i / H); this.tw[2 * i + 1] = Math.sin(-TAU * i / H); }
      this.re = f(H); this.im = f(H); this.X = f(M); this.Y = f(M); this.u = f(M); this.mag = f(M); this.tmp = f(M);
      this.ch = [0, 1].map(() => ({ inp: f(2 * M), ola: f(M), out: f(M), last: f(M), plc: 1 }));
      this.dry = [f(2 * M), f(2 * M)]; this.dp = 0;
      this.edges = EDGES.map((e) => Math.min(M, Math.round(e * M / 576 * 44100 / sr))); this.edges[this.edges.length - 1] = M;
      this.fill = 0; this.st = { f: 0, ph: 0, per: 1, lost: false, flip: false };
      this.swap = new Int16Array(EDGES.length); this.stuck = 0;
      this.set({});
    }
    set(p) {
      const v = (k, d) => (Number.isFinite(p[k]) ? p[k] : d);
      const k = Math.max(4, v('kbps', 24)) * (1 - 0.6 * v('squeeze', 30) / 100);
      const hz = k <= 8 ? 3000 : k <= 16 ? 5500 : k <= 24 ? 8000 : k <= 32 ? 11000 : k <= 48 ? 14000 : k <= 64 ? 15500 : k <= 96 ? 17000 : 19500;
      this.cut = Math.min(M, Math.round(hz / (this.sr / 2) * M));
      this.budget = k * 1000 * M / this.sr;
      this.bend = v('bend', 0) / 100; this.drop = v('stuck', 0) / 100; this.loss = v('loss', 0) / 100; this.mix = Math.max(0, Math.min(1, v('mix', 100) / 100));
    }
    fft() {
      const { H, re, im, rev, tw } = this;
      for (let i = 0; i < H; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
      for (let s = 2; s <= H; s <<= 1) {
        const h = s >> 1, step = H / s;
        for (let i = 0; i < H; i += s) for (let k = 0; k < h; k++) { const wr = tw[2 * k * step], wi = tw[2 * k * step + 1], a = i + k, b = a + h, xr = re[b] * wr - im[b] * wi, xi = re[b] * wi + im[b] * wr; re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi; }
      }
    }
    dct4(x, out) {
      const { H, re, im, pre, post } = this;
      for (let n = 0; n < H; n++) { const a = x[2 * n], b = x[M - 1 - 2 * n], c = pre[2 * n], s = pre[2 * n + 1]; re[n] = a * c - b * s; im[n] = a * s + b * c; }
      this.fft();
      for (let k = 0; k < H; k++) { const c = post[2 * k], s = post[2 * k + 1]; out[2 * k] = re[k] * c - im[k] * s; out[M - 1 - 2 * k] = -(re[k] * s + im[k] * c); }
    }
    frame(C) {
      const h = M / 2, x = C.inp, w = this.win, { u, X, Y } = this, o = C.ola, out = C.out, g = 2 / M;
      for (let n = 0; n < h; n++) {
        u[n] = -x[3 * h - 1 - n] * w[3 * h - 1 - n] - x[3 * h + n] * w[3 * h + n];
        u[h + n] = x[n] * w[n] - x[M - 1 - n] * w[M - 1 - n];
      }
      this.dct4(u, X); this.mangle(X, C); this.dct4(X, Y);
      for (let n = 0; n < h; n++) { out[n] = o[n] + Y[h + n] * g * w[n]; out[M - 1 - n] = o[M - 1 - n] - Y[h + n] * g * w[M - 1 - n]; }
      for (let n = 0; n < h; n++) { o[h - 1 - n] = -Y[n] * g * w[M + h - 1 - n]; o[h + n] = -Y[n] * g * w[M + h + n]; }
    }
    mangle(X, C) {
      const E = this.edges;
      // a lost packet: the last good frame again, fading and buzzing
      if (this.st.lost) { C.plc *= 0.55; const g = C.plc * (this.st.flip ? -1 : 1); for (let k = 0; k < M; k++) X[k] = C.last[k] * g; return; }
      C.plc = 1;
      if (this.stuck) { if (this.stuck === 1) X.set(C.last); else X.fill(0); return; }
      for (let k = this.cut; k < M; k++) X[k] = 0;
      // some bands take another band's notes
      if (this.bend) {
        this.tmp.set(X);
        let was = 0, is = 0;
        for (let k = 0; k < this.cut; k++) was += X[k] * X[k];
        for (let b = 0; b < E.length - 1; b++) {
          const s = this.swap[b]; if (!s) continue;
          const o = Math.abs(s) - 1, w = E[b + 1] - E[b], wo = E[o + 1] - E[o];
          if (wo > 0) for (let j = 0; j < w; j++) X[E[b] + j] = this.tmp[E[o] + Math.min(wo - 1, Math.floor(j * wo / w))] * Math.sign(s);
        }
        for (let k = this.cut; k < M; k++) X[k] = 0;
        // (a bass note spread over a wide band would be far louder than the song: no more than there was)
        for (let k = 0; k < this.cut; k++) is += X[k] * X[k];
        if (is > was) { const g = Math.sqrt(was / is); for (let k = 0; k < this.cut; k++) X[k] *= g; }
      }
      // as an MP3 encoder: one step size for the frame, found so it fits the bitrate
      const cut = this.cut, mag = this.mag;
      let top = 0;
      for (let k = 0; k < cut; k++) { mag[k] = Math.pow(Math.abs(X[k]), 0.75); if (mag[k] > top) top = mag[k]; }
      if (top > 1e-9) {
        const need = (s) => { const g = Math.pow(s, -0.75); let b = 0; for (let k = 0; k < cut; k++) { const q = Math.floor(mag[k] * g + 0.4054); b += q ? 31 - Math.clz32(q) + 2.5 : 0.25; } return b; };
        let lo = 1e-7, hi = Math.max(4, Math.pow(top, 4 / 3) * 2);
        for (let i = 0; i < 12; i++) { const mid = Math.sqrt(lo * hi); if (need(mid) > this.budget) lo = mid; else hi = mid; }
        const g = Math.pow(hi, -0.75);
        for (let k = 0; k < cut; k++) { const q = Math.floor(mag[k] * g + 0.4054); X[k] = q ? Math.sign(X[k]) * Math.pow(q, 4 / 3) * hi : 0; }
      }
      C.last.set(X);
    }
    // What goes wrong with the next frame (the same for left and right, so the middle stays in the middle).
    next() {
      const st = this.st;
      st.f++; st.flip = !st.flip;
      if (st.f % 2 === 0) {
        if (st.ph <= 0) { st.per = Math.max(4, Math.round((0.3 + this.rnd()) * this.sr / M)); st.ph = st.per; }
        st.ph -= 2;
        st.lost = this.loss > 0 && st.ph < st.per * (0.35 + this.loss * 0.5) && this.rnd() < this.loss;
      }
      this.stuck = this.drop && this.rnd() < this.drop * 0.5 ? (this.rnd() < 0.7 ? 1 : 2) : 0;
      if (st.f % 4 === 0) for (let b = 0; b < this.swap.length; b++) this.swap[b] = this.rnd() < this.bend * 0.5 ? (1 + Math.floor(this.rnd() * (EDGES.length - 1))) * (this.rnd() < 0.5 ? -1 : 1) : 0;
    }
    process(L, R, n) {
      const [A, B] = this.ch, m = this.mix, D = this.dry;
      for (let i = 0; i < n; i++) {
        const l = L[i], r = R[i], k = this.fill, dp = this.dp;
        A.inp[M + k] = l; B.inp[M + k] = r;
        // (what's mixed in waits as long as the codec takes)
        L[i] = D[0][dp] * (1 - m) + A.out[k] * m; R[i] = D[1][dp] * (1 - m) + B.out[k] * m;
        if (L[i] > 1 || L[i] < -1) L[i] = soft(L[i]);
        if (R[i] > 1 || R[i] < -1) R[i] = soft(R[i]);
        D[0][dp] = l; D[1][dp] = r; this.dp = (dp + 1) % (2 * M);
        if (++this.fill === M) { this.fill = 0; this.next(); for (const C of this.ch) { this.frame(C); C.inp.copyWithin(0, M); } }
      }
    }
  }

  const LIST = [
    { id: 'tape', name: 'Tape machine', what: 'Wobble, warmth and hiss', latency: (sr) => Math.round(sr * TAPE_BASE),
      params: [pct('wobble', 'Wobble', 34), pct('warmth', 'Warmth', 62), pct('hiss', 'Hiss', 12), pct('mix', 'Mix', 100)],
      presets: { New: { wobble: 8, warmth: 30, hiss: 0, mix: 100 }, Worn: { wobble: 34, warmth: 62, hiss: 12, mix: 100 }, Cassette: { wobble: 48, warmth: 74, hiss: 34, mix: 100 }, Broken: { wobble: 95, warmth: 88, hiss: 60, mix: 100 } },
      make: (sr) => new Tape(sr) },
    { id: 'crush', name: 'Bitcrush', what: 'Fewer bits, a lower sample rate', latency: () => 0,
      params: [{ key: 'bits', label: 'Bits', min: 1, max: 16, step: 0.5, default: 6, unit: '' }, { key: 'rate', label: 'Rate', min: 1, max: 48, step: 0.5, default: 11, unit: ' kHz' }, pct('mix', 'Mix', 100)],
      presets: { Sampler: { bits: 12, rate: 26, mix: 100 }, '8-bit': { bits: 8, rate: 11, mix: 100 }, Crunchy: { bits: 5, rate: 9, mix: 100 }, Destroyed: { bits: 2.5, rate: 4, mix: 100 } },
      make: (sr) => new Crush(sr) },
    { id: 'mp3', name: 'MP3 crunch', what: 'A bad MP3: swirly, underwater', latency: () => 2 * M,
      params: [{ key: 'kbps', label: 'Bitrate', min: 8, max: 128, step: 4, default: 24, unit: ' kbps' }, pct('squeeze', 'Squeeze', 30), pct('bend', 'Bend', 0), pct('stuck', 'Skips', 0), pct('loss', 'Dropouts', 0), pct('mix', 'Mix', 100)],
      presets: { 'Old download': { kbps: 48, squeeze: 10, bend: 0, stuck: 0, loss: 0, mix: 100 }, Underwater: { kbps: 20, squeeze: 40, bend: 0, stuck: 0, loss: 0, mix: 100 }, 'Bad call': { kbps: 16, squeeze: 20, bend: 0, stuck: 0, loss: 55, mix: 100 }, Haunted: { kbps: 32, squeeze: 20, bend: 45, stuck: 25, loss: 0, mix: 100 } },
      make: (sr) => new Codec(sr) },
  ];
  /** Values for an effect's params: what's given where it fits, their own otherwise. */
  function values(params, given) {
    const o = {};
    for (const p of params) {
      const v = given && given[p.key];
      if (p.options) o[p.key] = p.options.some((x) => x.value === v) ? v : p.default;
      else { const n = v === '' || v == null || typeof v === 'boolean' ? NaN : Number(v); o[p.key] = Number.isFinite(n) ? Math.max(p.min, Math.min(p.max, n)) : p.default; }
    }
    return o;
  }
  const str = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
  /** A plug-in's effect as it describes it → checked: { id, name, what, params, presets } (throws with what's wrong). */
  function readEffect(o) {
    if (!o || typeof o !== 'object') throw new Error('nabbit.effect needs { id, name, make }.');
    const id = str(o.id, 40);
    if (!/^[a-z0-9][\w-]*$/i.test(id)) throw new Error('An effect\'s id should be letters, numbers and dashes.');
    const params = [];
    for (const d of Array.isArray(o.params) ? o.params.slice(0, 16) : []) {
      const key = str(d && d.key, 40);
      if (!/^[\w-]+$/.test(key) || key === '__proto__' || params.some((x) => x.key === key)) continue;
      const p = { key, label: str(d.label, 30) || key };
      if (Array.isArray(d.options)) {
        p.options = d.options.slice(0, 40).map((x) => (x && typeof x === 'object' ? { value: str(x.value, 60), label: str(x.label ?? x.value, 60) } : { value: str(x, 60), label: str(x, 60) }));
        if (!p.options.length) continue;
        p.default = p.options.some((x) => x.value === String(d.default)) ? String(d.default) : p.options[0].value;
      } else {
        p.min = Number.isFinite(+d.min) ? +d.min : 0; p.max = Number.isFinite(+d.max) && +d.max > p.min ? +d.max : p.min + 100;
        p.step = +d.step > 0 ? +d.step : 1; p.unit = String(d.unit == null ? '' : d.unit).slice(0, 8);
        p.default = Math.max(p.min, Math.min(p.max, Number.isFinite(+d.default) ? +d.default : p.min));
      }
      params.push(p);
    }
    const presets = {};
    for (const [k, v] of Object.entries(o.presets && typeof o.presets === 'object' ? o.presets : {}).slice(0, 12)) { const n = str(k, 24); if (n && n !== '__proto__') presets[n] = values(params, v); }
    return { id, name: str(o.name, 40) || id, what: str(o.what || o.description, 80), params, presets };
  }
  const get = (id) => LIST.find((x) => x.id === id) || null;
  return { LIST, get, values, readEffect };
});
