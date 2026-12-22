// The visualizers' pure parts (src/visualizer.js; tested in test/visualizer.test.js): parameter
// definitions and their values, and the sound in a shape that's easy to draw from.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.VisualizerCore = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  'use strict';
  const TYPES = ['range', 'int', 'color', 'toggle', 'select', 'search', 'image', 'readout'];
  const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

  /** A parameter's definition, filled in: { key, label, type, min, max, step, default, options, group, hint }. null if unusable. */
  function normParam(p) {
    if (!p || typeof p.key !== 'string' || !/^[\w-]{1,40}$/.test(p.key)) return null;
    const type = TYPES.includes(p.type) ? p.type : 'range';
    const out = { key: p.key, label: String(p.label || p.key), type, group: p.group ? String(p.group) : '', hint: p.hint ? String(p.hint) : '' };
    // keep: Reset all leaves it (the preset in use …); transient: not kept between visits (the
    // visualizer fills it in); folded: its group starts folded away.
    if (p.keep) out.keep = true;
    if (p.transient) out.transient = true;
    if (p.folded) out.folded = true;
    if (type === 'range' || type === 'int') {
      out.min = num(p.min, 0);
      out.max = num(p.max, type === 'int' ? 10 : 1);
      if (out.max < out.min) [out.min, out.max] = [out.max, out.min];
      out.step = num(p.step, type === 'int' ? 1 : (out.max - out.min) / 100);
      if (type === 'int') out.step = Math.max(1, Math.round(out.step));
      out.default = value(out, num(p.default, out.min));
    } else if (type === 'color') {
      out.default = /^#[0-9a-f]{6}$/i.test(p.default) ? p.default.toLowerCase() : '#ffffff';
    } else if (type === 'toggle') {
      out.default = !!p.default;
    } else if (type === 'image') {
      // A picture you choose (kept by Nabbit: its id), or '' for none / the visualizer's own choice.
      out.default = '';
      out.none = p.none ? String(p.none) : 'None';
    } else if (type === 'readout') {
      // Shown, not set: a live line the visualizer fills in (v.readout(key, text)). Never kept.
      out.default = '';
      out.transient = true;
    } else if (type === 'search') {
      // A long list to type into (presets …): any name is kept, even before the list is known.
      out.options = (Array.isArray(p.options) ? p.options : []).map(String);
      out.default = typeof p.default === 'string' ? p.default.slice(0, 300) : '';
    } else {
      out.options = (Array.isArray(p.options) ? p.options : []).map((o) => (o && typeof o === 'object' ? { value: String(o.value), label: String(o.label || o.value) } : { value: String(o), label: String(o) }));
      if (!out.options.length) return null;
      out.default = out.options.some((o) => o.value === String(p.default)) ? String(p.default) : out.options[0].value;
    }
    return out;
  }
  /** A value made fit for its parameter (clamped, rounded to its step, or its default). */
  function value(def, v) {
    switch (def.type) {
      case 'range': case 'int': {
        let n = Number(v);
        if (!Number.isFinite(n)) return def.default;
        n = Math.min(def.max, Math.max(def.min, n));
        if (def.type === 'int') return Math.round(n);
        if (def.step > 0) n = def.min + Math.round((n - def.min) / def.step) * def.step;
        return Math.min(def.max, Math.max(def.min, Number(n.toFixed(6))));
      }
      case 'color': return typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : def.default;
      case 'toggle': return typeof v === 'boolean' ? v : def.default;
      case 'search': return typeof v === 'string' ? v.slice(0, 300) : def.default;
      case 'readout': return typeof v === 'string' ? v.slice(0, 200) : '';
      case 'image': return typeof v === 'string' && /^([0-9a-f]{16}\.(png|jpg))?$/.test(v) ? v : def.default;
      default: return def.options.some((o) => o.value === String(v)) ? String(v) : def.default;
    }
  }
  /** The definitions (filled in; bad ones and repeated keys left out). */
  const normParams = (list) => {
    const seen = new Set();
    return (Array.isArray(list) ? list : []).map(normParam).filter((p) => p && !seen.has(p.key) && seen.add(p.key));
  };
  /** The values to use: what was saved where it still fits, the defaults for the rest. */
  function values(defs, saved) {
    const out = {};
    for (const d of defs) out[d.key] = !d.transient && saved && Object.prototype.hasOwnProperty.call(saved, d.key) ? value(d, saved[d.key]) : d.default;
    return out;
  }

  // The settings every visualizer gets (Parameters → Audio and Display).
  const COMMON = normParams([
    { key: 'gain', label: 'Sensitivity', type: 'range', min: 0.25, max: 4, step: 0.05, default: 1, group: 'Audio', hint: 'How strongly the sound moves things' },
    { key: 'smooth', label: 'Smoothing', type: 'range', min: 0, max: 0.95, step: 0.01, default: 0.7, group: 'Audio', hint: 'Higher: calmer, slower to react' },
    { key: 'beat', label: 'Beat threshold', type: 'range', min: 1.05, max: 2.5, step: 0.05, default: 1.35, group: 'Audio', hint: 'How far above its average the bass must jump to count as a beat' },
    { key: 'analyzer', label: 'Analyzer', type: 'select', options: [{ value: 'bank', label: 'Filter bank (detailed lows)' }, { value: 'fft', label: 'FFT (quick)' }], default: 'bank', group: 'Audio', hint: 'Filter bank: a filter every 1/12 octave or finer, so the bass has real detail. FFT: the plain spectrum, coarse below 200 Hz' },
    { key: 'bpo', label: 'Bands per octave', type: 'select', options: [{ value: '6', label: '6' }, { value: '12', label: '12' }, { value: '24', label: '24' }, { value: '36', label: '36' }], default: '12', group: 'Audio', hint: 'Filter bank: more is finer (each harmonic of a bass note shows: busier), fewer is calmer' },
    { key: 'release', label: 'Fall (ms)', type: 'int', min: 0, max: 500, step: 5, default: 90, group: 'Audio', hint: 'Filter bank: how long each band takes to fall (0: instant)' },
    { key: 'dbFloor', label: 'Range (dB)', type: 'int', min: 30, max: 100, step: 1, default: 60, group: 'Audio', hint: 'Filter bank: the quietest level shown' },
    { key: 'res', label: 'Resolution', type: 'select', options: [{ value: '0.5', label: '50%' }, { value: '0.75', label: '75%' }, { value: '1', label: '100%' }, { value: '2', label: 'Sharp (screen pixels)' }], default: '1', group: 'Display' },
    { key: 'fps', label: 'Frame rate', type: 'select', options: [{ value: '30', label: '30' }, { value: '60', label: '60' }, { value: '0', label: 'As fast as the screen' }], default: '0', group: 'Display' },
  ]);

  /** n bars from the spectrum (0 … 1 each, linear bins), spaced like you hear them (log), fmin … fmax Hz. */
  function logBins(spec, sampleRate, fftSize, n, fmin = 30, fmax = 16000, out = new Float32Array(n)) {
    const hz = sampleRate / fftSize, top = spec.length - 1;
    for (let i = 0; i < n; i++) {
      const f0 = fmin * (fmax / fmin) ** (i / n), f1 = fmin * (fmax / fmin) ** ((i + 1) / n);
      const a = Math.min(top, Math.max(1, Math.floor(f0 / hz))), b = Math.min(top, Math.max(a, Math.floor(f1 / hz)));
      let m = 0;
      for (let k = a; k <= b; k++) if (spec[k] > m) m = spec[k];
      out[i] = m;
    }
    return out;
  }
  /** The average of the spectrum between two frequencies (0 … 1). */
  function band(spec, sampleRate, fftSize, f0, f1) {
    const hz = sampleRate / fftSize, top = spec.length - 1;
    const a = Math.min(top, Math.max(1, Math.floor(f0 / hz))), b = Math.min(top, Math.max(a, Math.ceil(f1 / hz)));
    let s = 0;
    for (let k = a; k <= b; k++) s += spec[k];
    return s / (b - a + 1);
  }
  /** A beat finder: the bass against its recent average. step(bass, t seconds) → 0 (none) or how hard (> 0). */
  function beatFinder() {
    let avg = 0, last = -1;
    return {
      step(bass, t, threshold = 1.35) {
        const hit = bass > 0.08 && bass > avg * threshold && t - last > 0.18;
        avg = avg ? avg * 0.94 + bass * 0.06 : bass;
        if (!hit) return 0;
        last = t;
        return Math.min(1, (bass - avg) / Math.max(0.05, avg));
      },
    };
  }

  // ---- The filter bank: a band-pass filter every 1/bpo octave (constant Q), much finer in the low
  // end than an FFT (2048 points at 48 kHz: 23 Hz apart, so 30 … 120 Hz is four numbers). ----
  /** The bands: centres (Hz) and each one's biquad (RBJ band-pass, 0 dB at its centre). */
  function bankDesign(sr, bpo = 12, fmin = 20, fmax = 20000) {
    const f = [], b0 = [], b2 = [], a1 = [], a2 = [];
    const half = 2 ** (1 / (2 * bpo)), Q = 1 / (half - 1 / half);
    for (let k = 0; ; k++) {
      const fc = fmin * 2 ** (k / bpo);
      if (fc > fmax || fc > sr * 0.45) break;
      const w = (2 * Math.PI * fc) / sr, al = Math.sin(w) / (2 * Q), a0 = 1 + al;
      f.push(fc); b0.push(al / a0); b2.push(-al / a0); a1.push((-2 * Math.cos(w)) / a0); a2.push((1 - al) / a0);
    }
    return { freqs: Float32Array.from(f), b0: Float32Array.from(b0), b2: Float32Array.from(b2), a1: Float32Array.from(a1), a2: Float32Array.from(a2), Q };
  }
  /** n bars (fmin … fmax, log spaced) from the bank's levels: the average of the bands in each bar
   *  (not the loudest: one ringing band won't make a spike), or (a bar narrower than a band) the level
   *  between the two nearest, on a log-frequency line. */
  function bankBins(freqs, levels, n, fmin, fmax, out = new Float32Array(n)) {
    const m = freqs.length;
    if (!m) { out.fill(0); return out; }
    const lf = (x) => Math.log2(x);
    const at = (fz) => {
      if (fz <= freqs[0]) return levels[0];
      if (fz >= freqs[m - 1]) return levels[m - 1];
      let lo = 0, hi = m - 1;
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (freqs[mid] <= fz) lo = mid; else hi = mid; }
      const t = (lf(fz) - lf(freqs[lo])) / (lf(freqs[hi]) - lf(freqs[lo]));
      return levels[lo] + (levels[hi] - levels[lo]) * t;
    };
    let j = 0;
    for (let i = 0; i < n; i++) {
      const f0 = fmin * (fmax / fmin) ** (i / n), f1 = fmin * (fmax / fmin) ** ((i + 1) / n);
      while (j < m && freqs[j] < f0) j++;
      let sum = 0, cnt = 0;
      for (let q = j; q < m && freqs[q] < f1; q++) { sum += levels[q]; cnt++; }
      out[i] = cnt ? sum / cnt : at(Math.sqrt(f0 * f1));
    }
    return out;
  }
  /** The AudioWorklet that runs the bank (its source, for addModule): mono in, every ~1/60 s it posts
   *  each band's average level since (dB: mean square with a short attack and a set release). */
  function bankWorklet() {
    return `const bankDesign = ${bankDesign.toString()};
class NabbitBank extends AudioWorkletProcessor {
  constructor(o) { super(); this.set((o && o.processorOptions) || {}); this.port.onmessage = (e) => { if (e.data && e.data.stop) this.stopped = true; else this.set(e.data || {}); }; }
  set(o) {
    const d = bankDesign(sampleRate, o.bpo || 12, o.fmin || 20, o.fmax || 20000);
    this.d = d; const n = d.freqs.length;
    this.x1 = new Float32Array(n); this.x2 = new Float32Array(n); this.y1 = new Float32Array(n); this.y2 = new Float32Array(n);
    this.env = new Float32Array(n); this.peak = new Float32Array(n);
    this.ra = Math.exp(-1 / ((o.attack ?? 0.012) * sampleRate)); this.rr = (o.release ?? 0.08) > 0 ? Math.exp(-1 / ((o.release ?? 0.08) * sampleRate)) : 0; // 0: instant
    this.every = Math.round(sampleRate / 60); this.count = 0;
    this.port.postMessage({ freqs: d.freqs });
  }
  process(inputs) {
    if (this.stopped) return false; // closed: the audio thread lets it go
    const inp = inputs[0];
    if (!inp || !inp.length) return true;
    const L = inp[0], R = inp[1] || inp[0], len = L.length, d = this.d, n = d.freqs.length;
    const ra = this.ra, rr = this.rr, ia = 1 - ra, ir = 1 - rr;
    for (let k = 0; k < n; k++) {
      const b0 = d.b0[k], b2 = d.b2[k], a1 = d.a1[k], a2 = d.a2[k];
      let x1 = this.x1[k], x2 = this.x2[k], y1 = this.y1[k], y2 = this.y2[k], env = this.env[k], pk = this.peak[k];
      for (let i = 0; i < len; i++) {
        const x = (L[i] + R[i]) * 0.5;
        const y = b0 * x + b2 * x2 - a1 * y1 - a2 * y2;
        x2 = x1; x1 = x; y2 = y1; y1 = y;
        const e = y * y;
        env = e > env ? env * ra + e * ia : env * rr + e * ir;
        pk += env;
      }
      this.x1[k] = x1; this.x2[k] = x2; this.y1[k] = y1; this.y2[k] = y2; this.env[k] = env; this.peak[k] = pk;
    }
    this.count += len;
    if (this.count >= this.every) {
      const out = new Float32Array(n), c = this.count;
      this.count = 0;
      for (let k = 0; k < n; k++) { out[k] = 10 * Math.log10((this.peak[k] / c) * 2 + 1e-12); this.peak[k] = 0; }
      this.port.postMessage({ db: out }, [out.buffer]);
    }
    return true;
  }
}
registerProcessor('nabbit-bank', NabbitBank);`;
  }

  // ---- CAVA-style bars (after CAVA, the Cross-platform Audio Visualizer by Karl Stavestrand,
  // github.com/karlstav/cava, MIT licence; its method, written again here for Web Audio) ----
  // Linear magnitudes (not dB: a fundamental stays well above its harmonics), two FFTs (a long one for
  // the bass, where bins are far apart), every bar its own bins, weighted up the spectrum; then
  // gravity, "integral" noise reduction, automatic sensitivity and Monstercat smoothing.
  /** n bars from fmin … fmax: big / small are linear magnitude spectra (bin k = k·sr/fft), the big
   *  one used for bars below bassCut. Each bar gets at least one bin of its own. */
  function cavaBars(small, fftSmall, big, fftBig, sr, n, fmin, fmax, bassCut = 200, out = new Float32Array(n)) {
    let prevHiS = 1, prevHiB = 1;
    for (let i = 0; i < n; i++) {
      const f0 = fmin * (fmax / fmin) ** (i / n), f1 = fmin * (fmax / fmin) ** ((i + 1) / n);
      const useBig = !!big && f1 <= bassCut;
      const arr = useBig ? big : small, fft = useBig ? fftBig : fftSmall, hz = sr / fft, top = arr.length - 1;
      let lo = Math.max(1, Math.floor(f0 / hz)), hi = Math.max(1, Math.floor(f1 / hz));
      const prevHi = useBig ? prevHiB : prevHiS;
      if (lo < prevHi) lo = prevHi; // bars don't share bins (they'd move as one)
      if (hi <= lo) hi = lo + 1;
      lo = Math.min(lo, top); hi = Math.min(hi, top + 1);
      if (useBig) prevHiB = hi; else prevHiS = hi;
      let sum = 0;
      for (let k = lo; k < hi; k++) sum += arr[k];
      const cnt = Math.max(1, hi - lo), fc = Math.sqrt(f0 * f1);
      // CAVA's weighting: up the spectrum (music is loudest low) and even for wide and narrow bars.
      out[i] = (sum / cnt) * fc ** 0.85 / Math.log2(fft) * (useBig ? fftSmall / fftBig : 1) ** 0.5;
    }
    return out;
  }
  /** The smoothing after the bars: step(bars (raw), dt, o) → 0 … 1 in place. o: { noise (0 … 0.99,
   *  integral: higher calmer), gravity (fall speed), monstercat (0 off, 1 … 3 slope), waves (0 off, or
   *  the slope of the "waves" variant), autosens, sens }. */
  function cavaFilter() {
    let mem = null, peak = null, fall = null, prev = null, sens = 1, n = 0, init = true;
    return {
      get sens() { return sens; },
      step(bars, dt, o) {
        if (bars.length !== n) { n = bars.length; mem = new Float32Array(n); peak = new Float32Array(n); fall = new Float32Array(n); prev = new Float32Array(n); sens = 1; init = true; }
        const fm = Math.max(0.2, Math.min(4, dt * 66)); // CAVA's "framerate_mod" (66 / fps)
        const noise = Math.min(0.99, Math.max(0, o.noise));
        const gravMod = (fm ** 2.5) * 1.54 / Math.max(0.1, noise) * (o.gravity ?? 1);
        const intMod = fm ** 0.1;
        const k = (o.autosens ? sens : 1) * (o.sens ?? 1);
        let over = false, silent = true;
        for (let i = 0; i < n; i++) {
          let v = bars[i] * k;
          if (bars[i] > 1e-6) silent = false;
          // Gravity: falling, it drops from its last peak ever faster.
          if (v < prev[i] && noise > 0.1) {
            v = peak[i] * (1 - fall[i] * fall[i] * gravMod);
            if (v < 0) v = 0;
            fall[i] += 0.028;
          } else { peak[i] = v; fall[i] = 0; }
          prev[i] = v;
          // Integral: some of the last frames kept (noise reduction).
          v = mem[i] * noise * intMod + v;
          mem[i] = v;
          // (the integral raises the level by 1 / (1 − noise): brought back to scale)
          v *= 1 - noise;
          if (v > 1) { over = true; v = 1; }
          bars[i] = v;
        }
        // Automatic sensitivity: down quickly when a bar goes over the top, up slowly otherwise.
        // (At first it climbs fast, 10% a frame, till the first time a bar reaches the top: CAVA's start.)
        if (o.autosens) {
          if (over) { sens *= 1 - 0.02 * fm; init = false; }
          else if (!silent) sens *= 1 + (init ? 0.1 : 0.001) * fm;
          sens = Math.min(1e6, Math.max(1e-6, sens));
        }
        // Monstercat: each bar lifts its neighbours, less with each step away (a mountain, not a needle).
        // (Its slope is set for 32 bars: with more bars each step is smaller, so the shape stays the same.)
        const per = 32 / n;
        if (o.waves > 0) {
          for (let z = 0; z < n; z++) {
            for (let m = z - 1; m >= 0; m--) { const d = (z - m) * per, v = bars[z] - o.waves * 0.01 * d * d; if (v > bars[m]) bars[m] = v; }
            for (let m = z + 1; m < n; m++) { const d = (m - z) * per, v = bars[z] - o.waves * 0.01 * d * d; if (v > bars[m]) bars[m] = v; }
          }
        } else if (o.monstercat > 0) {
          const base = Math.max(1.0001, (o.monstercat * 1.5) ** per);
          for (let z = 0; z < n; z++) {
            let p = 1;
            for (let m = z - 1; m >= 0; m--) { p *= base; const v = bars[z] / p; if (v > bars[m]) bars[m] = v; else if (v < 1e-4) break; }
            p = 1;
            for (let m = z + 1; m < n; m++) { p *= base; const v = bars[z] / p; if (v > bars[m]) bars[m] = v; else if (v < 1e-4) break; }
          }
        }
        return bars;
      },
    };
  }

  // ---- Response (the visualizer's Response window, after the idea of Sound Keys): boxes drawn on the
  // spectrum; how much of a box the bars fill drives a setting. ----
  const RESP_FMIN = 20, RESP_FMAX = 20000;
  /** A range filled in and made safe. */
  function normRange(r) {
    const n = (v, d, lo, hi) => { const x = Number(v); return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d; };
    r = r || {};
    let lo = n(r.lo, 40, RESP_FMIN, RESP_FMAX), hi = n(r.hi, 120, RESP_FMIN, RESP_FMAX);
    if (hi < lo) [lo, hi] = [hi, lo];
    if (hi / lo < 1.02) hi = Math.min(RESP_FMAX, lo * 1.02);
    let yLo = n(r.yLo, 0.4, 0, 1), yHi = n(r.yHi, 0.9, 0, 1);
    if (yHi < yLo) [yLo, yHi] = [yHi, yLo];
    if (yHi - yLo < 0.02) yHi = Math.min(1, yLo + 0.02);
    return {
      on: r.on !== false, lo, hi, yLo, yHi,
      type: ['avg', 'peak', 'trigger', 'hit'].includes(r.type) ? r.type : 'avg',
      falloff: ['instant', 'linear', 'exp', 'integrate'].includes(r.falloff) ? r.falloff : 'instant',
      time: n(r.time, 0.4, 0.01, 10),
      // What it moves: a group of responses, each a setting and how (one box, many effects). An old
      // single one (target / mode / min / max on the box) becomes the first.
      outs: (Array.isArray(r.outs) ? r.outs : r.target != null ? [{ target: r.target, mode: r.mode, min: r.min, max: r.max }] : []).slice(0, 12).map((o) => normOut(o, n)),
      color: /^#[0-9a-f]{6}$/i.test(r.color) ? r.color : '#4caf50',
    };
  }
  function normOut(o, n) {
    o = o || {};
    return {
      on: o.on !== false,
      target: typeof o.target === 'string' ? o.target.slice(0, 40) : '',
      mode: ['add', 'set'].includes(o.mode) ? o.mode : 'add',
      min: n(o.min, 0, -1e6, 1e6), max: n(o.max, 1, -1e6, 1e6),
    };
  }
  /** The bars (n, log spaced RESP_FMIN … RESP_FMAX, 0 … 1) a range covers: [first, last + 1). */
  function rangeBars(r, n) {
    const span = Math.log(RESP_FMAX / RESP_FMIN);
    const i0 = Math.max(0, Math.min(n - 1, Math.floor((Math.log(r.lo / RESP_FMIN) / span) * n)));
    const i1 = Math.max(i0 + 1, Math.min(n, Math.ceil((Math.log(r.hi / RESP_FMIN) / span) * n)));
    return [i0, i1];
  }
  /** How full the box is now, 0 … 1: the average (or loudest) bar's height inside the box's levels;
   *  a trigger is 1 while any bar reaches into it. */
  function rangeFill(r, bars) {
    const [i0, i1] = rangeBars(r, bars.length);
    let sum = 0, top = 0;
    for (let i = i0; i < i1; i++) { sum += bars[i]; if (bars[i] > top) top = bars[i]; }
    if (r.type === 'trigger') return top >= r.yLo ? 1 : 0;
    const v = r.type === 'peak' ? top : sum / (i1 - i0);
    return Math.min(1, Math.max(0, (v - r.yLo) / (r.yHi - r.yLo)));
  }
  /** Hits only: how far the fill jumps above its own recent average (a kick, not the bass that's
   *  always there). → [output 0 … 1, the new average]. */
  function rangeHit(fill, avg, dt, window = 0.25) {
    const out = Math.min(1, Math.max(0, (fill - avg) / Math.max(0.1, 1 - avg)) * 2);
    return [out, avg + (fill - avg) * (1 - Math.exp(-dt / window))];
  }
  /** How it falls: step(fill, last, r, dt) → the output (0 … 1; growing without end for integrate). */
  function rangeFall(fill, last, r, dt) {
    if (r.falloff === 'integrate') return last + fill * dt;
    if (fill >= last || r.falloff === 'instant') return fill;
    if (r.falloff === 'linear') return Math.max(fill, last - dt / r.time);
    return Math.max(fill, last * Math.exp((-dt * 4.6) / r.time)); // ~1% left after its time
  }
  /** The output as the setting's value (min … max), or added to it. */
  const rangeOut = (r, out) => r.min + out * (r.max - r.min);

  return { TYPES, COMMON, normParam, normParams, value, values, logBins, band, beatFinder, bankDesign, bankBins, bankWorklet, cavaBars, cavaFilter, RESP_FMIN, RESP_FMAX, normRange, normOut: (o) => normOut(o, (v, d, lo, hi) => { const x = Number(v); return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d; }), rangeBars, rangeFill, rangeHit, rangeFall, rangeOut };
});
