// Stem separation's signal processing: everything around the neural network, which comes in as
// run(feeds) → outputs (onnxruntime in stems-worker.js; a stand-in in the tests). Three kinds of model:
//
//  - 'htdemucs': Demucs v4 (Hybrid Transformer Demucs) exported with the STFT / iSTFT left out, as in
//    the WebNN stem-separator export: inputs x (normalised complex-as-channels spectrogram) and xt
//    (normalised waveform), outputs x_out and xt_out, 7.8 s segments overlapped and cross-faded.
//  - 'wave': a Demucs export that takes and gives waveforms (input [1, 2, T], output [1, S, 2, T]).
//  - 'mdx': UVR's MDX-Net models: a spectrogram of n_fft bins (cut at dim_f) by dim_t frames in, the
//    primary stem's spectrogram out; the other stem is the mix minus it.
//
// Audio is 44.1 kHz stereo, as two Float32Arrays (left, right). No dependencies.
'use strict';
const crypto = require('crypto');

const SR = 44100;

// ---------- FFT (any even size: radix-2, or Bluestein's chirp-z for sizes like 7680) ----------
function fftPow2(n) {
  const levels = Math.log2(n) | 0;
  const rev = new Uint32Array(n);
  for (let i = 0; i < n; i++) { let r = 0, v = i; for (let b = 0; b < levels; b++) { r = (r << 1) | (v & 1); v >>= 1; } rev[i] = r; }
  const cos = new Float64Array(n / 2), sin = new Float64Array(n / 2);
  for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos((-2 * Math.PI * i) / n); sin[i] = Math.sin((-2 * Math.PI * i) / n); }
  // In place, forward (e^-i). re / im: Float64Array or Float32Array of length n.
  return function fft(re, im) {
    for (let i = 0; i < n; i++) {
      const j = rev[i];
      if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1, step = n / size;
      for (let s = 0; s < n; s += size) {
        for (let k = 0, t = 0; k < half; k++, t += step) {
          const a = s + k, b = a + half, wr = cos[t], wi = sin[t];
          const xr = wr * re[b] - wi * im[b], xi = wr * im[b] + wi * re[b];
          re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
        }
      }
    }
  };
}
const fftCache = new Map();
function makeFft(n) {
  if (fftCache.has(n)) return fftCache.get(n);
  let f;
  let p = 1;
  while (n % (p * 2) === 0) p *= 2;
  const m = n / p;
  if (m === 1) f = fftPow2(n);
  else if (m <= 64) {
    // n = m × 2^a (7680 = 15 × 512, 6144 = 3 × 2048): m FFTs of the interleaved parts, then combined:
    // X[k] = Σ_r W^(rk) Y_r[k mod p].
    const sub = fftPow2(p);
    const cos = new Float64Array(n), sin = new Float64Array(n);
    for (let j = 0; j < n; j++) { cos[j] = Math.cos((-2 * Math.PI * j) / n); sin[j] = Math.sin((-2 * Math.PI * j) / n); }
    const yr = Array.from({ length: m }, () => new Float64Array(p)), yi = Array.from({ length: m }, () => new Float64Array(p));
    f = function fft(re, im) {
      for (let r = 0; r < m; r++) {
        const a = yr[r], b = yi[r];
        for (let q = 0; q < p; q++) { a[q] = re[r + m * q]; b[q] = im[r + m * q]; }
        sub(a, b);
      }
      for (let k = 0, kp = 0; k < n; k++, kp = kp + 1 === p ? 0 : kp + 1) {
        let sr = yr[0][kp], si = yi[0][kp];
        for (let r = 1, t = k; r < m; r++) {
          const a = yr[r][kp], b = yi[r][kp], c = cos[t], d = sin[t];
          sr += c * a - d * b; si += c * b + d * a;
          t += k; if (t >= n) t -= n;
        }
        re[k] = sr; im[k] = si;
      }
    };
  } else {
    // X[k] = conj(w_k) Σ x_j conj(w_j) w_(k−j), w_k = e^(iπk²/n): a convolution, done with a
    // power-of-two FFT at least 2n − 1 long.
    let m = 1;
    while (m < 2 * n - 1) m <<= 1;
    const big = fftPow2(m);
    const wr = new Float64Array(n), wi = new Float64Array(n);
    for (let k = 0; k < n; k++) { const a = (Math.PI * ((k * k) % (2 * n))) / n; wr[k] = Math.cos(a); wi[k] = Math.sin(a); }
    const br = new Float64Array(m), bi = new Float64Array(m);
    br[0] = wr[0]; bi[0] = wi[0];
    for (let k = 1; k < n; k++) { br[k] = br[m - k] = wr[k]; bi[k] = bi[m - k] = wi[k]; }
    big(br, bi);
    const ar = new Float64Array(m), ai = new Float64Array(m);
    f = function fft(re, im) {
      ar.fill(0); ai.fill(0);
      for (let j = 0; j < n; j++) { ar[j] = re[j] * wr[j] + im[j] * wi[j]; ai[j] = im[j] * wr[j] - re[j] * wi[j]; }
      big(ar, ai);
      for (let k = 0; k < m; k++) { const r = ar[k] * br[k] - ai[k] * bi[k]; ai[k] = ar[k] * bi[k] + ai[k] * br[k]; ar[k] = r; }
      // Inverse by conjugation: ifft(z) = conj(fft(conj(z))) / m.
      for (let k = 0; k < m; k++) ai[k] = -ai[k];
      big(ar, ai);
      for (let k = 0; k < n; k++) {
        const cr = ar[k] / m, ci = -ai[k] / m;
        re[k] = cr * wr[k] + ci * wi[k]; im[k] = ci * wr[k] - cr * wi[k];
      }
    };
  }
  fftCache.set(n, f);
  return f;
}
const hann = (n) => { const w = new Float64Array(n); for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n); return w; }; // periodic

// Reflect padding as torch does it (the edge sample isn't repeated).
function padReflect(x, left, right) {
  const n = x.length, out = new Float32Array(left + n + right);
  out.set(x, left);
  for (let i = 0; i < left; i++) out[left - 1 - i] = x[Math.min(n - 1, i + 1)];
  for (let i = 0; i < right; i++) out[left + n + i] = x[Math.max(0, n - 2 - i)];
  return out;
}

// One STFT frame of two real channels at once (packed as L + iR into one complex FFT), windowed.
// → half spectra (bins 0..n/2) of each, written by put(bin, lr, li, rr, ri).
function framePair(fft, win, n, L, R, start, re, im, put) {
  for (let i = 0; i < n; i++) { re[i] = L[start + i] * win[i]; im[i] = R[start + i] * win[i]; }
  fft(re, im);
  for (let k = 0; k <= n / 2; k++) {
    const j = (n - k) % n;
    // X_L = (Z[k] + conj Z[n−k]) / 2, X_R = (Z[k] − conj Z[n−k]) / 2i
    put(k, (re[k] + re[j]) / 2, (im[k] - im[j]) / 2, (im[k] + im[j]) / 2, (re[j] - re[k]) / 2);
  }
}
// The inverse: half spectra of two channels (get(bin) → [lr, li, rr, ri]) → two real frames in re / im.
function unframePair(fft, n, re, im, get) {
  for (let k = 0; k <= n / 2; k++) {
    const [lr, li, rr, ri] = get(k);
    // Z = X_L + i X_R
    re[k] = lr - ri; im[k] = li + rr;
    if (k > 0 && k < n / 2) { re[n - k] = lr + ri; im[n - k] = rr - li; } // conj(X_L) + i conj(X_R)
  }
  // ifft(Z) = conj(fft(conj Z)) / n: real part → L, imaginary → R.
  for (let i = 0; i < n; i++) im[i] = -im[i];
  fft(re, im);
  for (let i = 0; i < n; i++) { re[i] /= n; im[i] = -im[i] / n; }
}

// mean and unbiased std of the values (as torch.std).
function stats(arrs) {
  let n = 0, s = 0;
  for (const a of arrs) { n += a.length; for (let i = 0; i < a.length; i++) s += a[i]; }
  const mean = s / n;
  let q = 0;
  for (const a of arrs) for (let i = 0; i < a.length; i++) { const d = a[i] - mean; q += d * d; }
  return { mean, std: Math.sqrt(q / Math.max(1, n - 1)) };
}

// ---------- Demucs: segments, overlapped and cross-faded ----------
const DEMUCS = { segment: 343980, nfft: 4096, hop: 1024 }; // 7.8 s, as trained
const DEMUCS_STEMS = { 4: ['drums', 'bass', 'other', 'vocals'], 6: ['drums', 'bass', 'other', 'vocals', 'guitar', 'piano'] };

// Where segments start (every hop), for a song n samples long.
function segmentLayout(n, seg, overlap) {
  const ov = Math.round(seg * overlap), hop = seg - ov;
  const count = Math.max(1, Math.ceil((n - ov) / hop));
  return { count, hop, ov };
}
// Ramps up over the overlap, flat in the middle, ramps down (the overlap-add divides by the sum).
function segmentWeights(seg, ov) {
  const w = new Float32Array(seg);
  for (let i = 0; i < seg; i++) w[i] = ov ? Math.min(1, (i + 1) / ov, (seg - i) / ov) : 1;
  return w;
}

// htdemucs's _spec for one segment (planar L, R of `seg` samples) → the model's x: [4, F, T]
// channels [L re, L im, R re, R im], torch.stft(normalized=True) after demucs's own reflect pad.
function demucsSpec(L, R, seg = DEMUCS.segment) {
  const { nfft, hop } = DEMUCS, F = nfft / 2, T = Math.ceil(seg / hop);
  const pad = (hop / 2) * 3;
  // Two reflect pads one after the other (demucs's, then stft's center=True), as torch does them.
  const pl = padReflect(padReflect(L, pad, pad + T * hop - seg), nfft / 2, nfft / 2);
  const pr = padReflect(padReflect(R, pad, pad + T * hop - seg), nfft / 2, nfft / 2);
  const fft = makeFft(nfft), win = hann(nfft), scale = 1 / Math.sqrt(nfft);
  const re = new Float64Array(nfft), im = new Float64Array(nfft);
  const x = new Float32Array(4 * F * T), C = F * T;
  for (let t = 0; t < T; t++) {
    framePair(fft, win, nfft, pl, pr, (t + 2) * hop, re, im, (k, lr, li, rr, ri) => {
      if (k >= F) return; // the top bin is dropped
      const o = k * T + t;
      x[o] = lr * scale; x[C + o] = li * scale; x[2 * C + o] = rr * scale; x[3 * C + o] = ri * scale;
    });
  }
  return { x, F, T };
}
// htdemucs's _ispec for one stem: spec [4, F, T] (as above) → planar L, R of `seg` samples.
function demucsIspec(spec, F, T, seg = DEMUCS.segment) {
  const { nfft, hop } = DEMUCS, C = F * T, pad = (hop / 2) * 3;
  const frames = T + 4; // two empty frames each side; the top bin comes back as zero
  const raw = (frames - 1) * hop + nfft;
  const outL = new Float64Array(raw), outR = new Float64Array(raw), wsum = new Float64Array(raw);
  const fft = makeFft(nfft), win = hann(nfft), scale = Math.sqrt(nfft);
  const re = new Float64Array(nfft), im = new Float64Array(nfft);
  const zero = [0, 0, 0, 0];
  for (let f = 0; f < frames; f++) {
    const t = f - 2;
    if (t >= 0 && t < T) {
      unframePair(fft, nfft, re, im, (k) => {
        if (k >= F) return zero;
        const o = k * T + t;
        return [spec[o], spec[C + o], spec[2 * C + o], spec[3 * C + o]];
      });
      for (let i = 0; i < nfft; i++) { outL[f * hop + i] += re[i] * win[i] * scale; outR[f * hop + i] += im[i] * win[i] * scale; }
    }
    for (let i = 0; i < nfft; i++) wsum[f * hop + i] += win[i] * win[i];
  }
  const L = new Float32Array(seg), R = new Float32Array(seg), off = nfft / 2 + pad;
  for (let i = 0; i < seg; i++) { const w = wsum[off + i] > 1e-8 ? wsum[off + i] : 1; L[i] = outL[off + i] / w; R[i] = outR[off + i] / w; }
  return [L, R];
}

/** Separates with a Demucs model. kind 'htdemucs' (x / xt in, x_out / xt_out out) or 'wave'.
 *  run(feeds) → { name: { data: Float32Array, dims } }. → { names, stems: { name: [L, R] } } */
async function separateDemucs({ kind, run, left, right, overlap = 0.25, onProgress, names: wantNames, io = {} }) {
  const n = left.length, seg = io.segment || DEMUCS.segment;
  // Like demucs's separate: the whole song normalised by the mono mix's level first.
  const mono = new Float32Array(n);
  for (let i = 0; i < n; i++) mono[i] = (left[i] + right[i]) / 2;
  const ref = stats([mono]), rs = ref.std || 1;
  const { count, hop, ov } = segmentLayout(n, seg, overlap);
  const w = segmentWeights(seg, ov), total = new Float32Array(n);
  let names = wantNames || null, out = null;
  for (let s = 0; s < count; s++) {
    const start = s * hop, end = Math.min(n, start + seg);
    const L = new Float32Array(seg), R = new Float32Array(seg);
    for (let i = start; i < end; i++) { L[i - start] = (left[i] - ref.mean) / rs; R[i - start] = (right[i] - ref.mean) / rs; }
    let sources; // [stem][ch] Float32Array(seg)
    if (kind === 'htdemucs') {
      const { x, F, T } = demucsSpec(L, R, seg);
      const xs = stats([x]);
      for (let i = 0; i < x.length; i++) x[i] = (x[i] - xs.mean) / (1e-5 + xs.std);
      const xt = new Float32Array(2 * seg); xt.set(L, 0); xt.set(R, seg);
      const ts = stats([xt]);
      for (let i = 0; i < xt.length; i++) xt[i] = (xt[i] - ts.mean) / (1e-5 + ts.std);
      const res = await run({ [io.x || 'x']: { data: x, dims: [1, 4, F, T] }, [io.xt || 'xt']: { data: xt, dims: [1, 2, seg] } });
      const xo = res[io.xOut || 'x_out'].data, to = res[io.xtOut || 'xt_out'].data;
      const S = Math.round(to.length / (2 * seg));
      names = names || DEMUCS_STEMS[S] || Array.from({ length: S }, (_, i) => `stem ${i + 1}`);
      sources = [];
      const C = 4 * F * T;
      for (let k = 0; k < S; k++) {
        const spec = new Float32Array(C);
        for (let i = 0; i < C; i++) spec[i] = xo[k * C + i] * xs.std + xs.mean;
        const [sl, sr] = demucsIspec(spec, F, T, seg);
        for (let i = 0; i < seg; i++) {
          sl[i] += to[(k * 2) * seg + i] * ts.std + ts.mean;
          sr[i] += to[(k * 2 + 1) * seg + i] * ts.std + ts.mean;
        }
        sources.push([sl, sr]);
      }
    } else {
      const mix = new Float32Array(2 * seg); mix.set(L, 0); mix.set(R, seg);
      const res = await run({ [io.mix || 'mix']: { data: mix, dims: [1, 2, seg] } });
      const o = (res[io.out] || Object.values(res)[0]).data;
      const S = Math.round(o.length / (2 * seg));
      names = names || DEMUCS_STEMS[S] || Array.from({ length: S }, (_, i) => `stem ${i + 1}`);
      sources = [];
      for (let k = 0; k < S; k++) sources.push([o.slice(k * 2 * seg, k * 2 * seg + seg), o.slice(k * 2 * seg + seg, (k + 1) * 2 * seg)]);
    }
    if (!out) out = sources.map(() => [new Float32Array(n), new Float32Array(n)]);
    for (let k = 0; k < sources.length; k++) {
      const [ol, or] = out[k], [sl, sr] = sources[k];
      for (let i = start; i < end; i++) { const g = w[i - start]; ol[i] += sl[i - start] * g; or[i] += sr[i - start] * g; }
    }
    for (let i = start; i < end; i++) total[i] += w[i - start];
    if (onProgress) onProgress((s + 1) / count);
  }
  const stems = {};
  out.forEach(([ol, or], k) => {
    for (let i = 0; i < n; i++) { const t = total[i] || 1; ol[i] = (ol[i] / t) * rs + ref.mean; or[i] = (or[i] / t) * rs + ref.mean; }
    stems[names[k]] = [ol, or];
  });
  return { names, stems };
}

// ---------- MDX-Net (UVR) ----------
// params: { nFft, dimF, dimT (frames, or UVR's power of two: 8 → 256), hop (1024), compensate, primary }
function mdxShape(p) {
  const nFft = p.nFft, dimF = p.dimF, dimT = p.dimT > 16 ? p.dimT : 2 ** (p.dimT || 8), hop = p.hop || 1024;
  const chunk = hop * (dimT - 1), trim = nFft / 2, gen = chunk - 2 * trim;
  return { nFft, dimF, dimT, hop, chunk, trim, gen, bins: nFft / 2 + 1 };
}
/** → { names: [primary, secondary], stems }. run(feeds) with the input named io.input (default 'input'). */
async function separateMdx({ params, run, left, right, onProgress, io = {} }) {
  const { nFft, dimF, dimT, hop, chunk, trim, gen } = mdxShape(params);
  if (!(gen > 0) || dimF > nFft / 2 + 1) throw new Error('These MDX-Net settings don\'t fit together (n_fft, dim_f, dim_t).');
  const n = left.length, pad = gen - (n % gen);
  // The mix with trim samples of silence before and pad + trim after, cut into chunks every gen samples.
  const len = trim + n + pad + trim;
  const ml = new Float32Array(len), mr = new Float32Array(len);
  ml.set(left, trim); mr.set(right, trim);
  const fft = makeFft(nFft), win = hann(nFft);
  const re = new Float64Array(nFft), im = new Float64Array(nFft);
  const C = dimF * dimT;
  const outL = new Float32Array(n + pad), outR = new Float32Array(n + pad);
  const chunks = Math.ceil((n + pad) / gen);
  const comp = params.compensate || 1;
  for (let c = 0, i = 0; i < n + pad; c++, i += gen) {
    // torch.stft(center=True, reflect) of the chunk: frames every hop over the chunk padded by nFft/2.
    const cl = padReflect(ml.subarray(i, i + chunk), nFft / 2, nFft / 2);
    const cr = padReflect(mr.subarray(i, i + chunk), nFft / 2, nFft / 2);
    const x = new Float32Array(4 * C);
    for (let t = 0; t < dimT; t++) {
      framePair(fft, win, nFft, cl, cr, t * hop, re, im, (k, lr, li, rr, ri) => {
        if (k >= dimF) return;
        const o = k * dimT + t;
        x[o] = lr; x[C + o] = li; x[2 * C + o] = rr; x[3 * C + o] = ri;
      });
    }
    const res = await run({ [io.input || 'input']: { data: x, dims: [1, 4, dimF, dimT] } });
    const y = (res[io.output] || Object.values(res)[0]).data;
    // iSTFT (center=True): overlap-add the frames, divide by the window's energy, drop nFft/2 each end.
    const raw = (dimT - 1) * hop + nFft;
    const yl = new Float64Array(raw), yr = new Float64Array(raw), ws = new Float64Array(raw);
    const zero = [0, 0, 0, 0];
    for (let t = 0; t < dimT; t++) {
      unframePair(fft, nFft, re, im, (k) => {
        if (k >= dimF) return zero;
        const o = k * dimT + t;
        return [y[o], y[C + o], y[2 * C + o], y[3 * C + o]];
      });
      for (let j = 0; j < nFft; j++) { yl[t * hop + j] += re[j] * win[j]; yr[t * hop + j] += im[j] * win[j]; ws[t * hop + j] += win[j] * win[j]; }
    }
    // Samples trim .. chunk − trim of the chunk are this chunk's gen samples.
    for (let j = 0; j < gen && i + j < n + pad; j++) {
      const s = nFft / 2 + trim + j, w = ws[s] > 1e-8 ? ws[s] : 1;
      outL[i + j] = (yl[s] / w) * comp; outR[i + j] = (yr[s] / w) * comp;
    }
    if (onProgress) onProgress((c + 1) / chunks);
  }
  const pl = outL.slice(0, n), pr = outR.slice(0, n);
  const sl = new Float32Array(n), sr = new Float32Array(n);
  for (let k = 0; k < n; k++) { sl[k] = left[k] - pl[k]; sr[k] = right[k] - pr[k]; }
  const primary = params.primary || 'Vocals';
  const secondary = secondaryOf(primary);
  return { names: [primary, secondary], stems: { [primary]: [pl, pr], [secondary]: [sl, sr] } };
}
// UVR's pairs: what's left when the primary stem is taken out.
function secondaryOf(primary) {
  const p = String(primary).toLowerCase();
  return { vocals: 'Instrumental', instrumental: 'Vocals', other: 'No Other', bass: 'No Bass', drums: 'No Drums',
    reverb: 'No Reverb', 'no reverb': 'Reverb', echo: 'No Echo', noise: 'No Noise', crowd: 'No Crowd', guitar: 'No Guitar', piano: 'No Piano' }[p] || `No ${primary}`;
}

// ---------- Models ----------
// UVR knows its MDX-Net models by a hash of the file's last 10,000 KiB (the whole file if smaller).
function uvrHash(buf) {
  const tail = buf.length > 10000 * 1024 ? buf.subarray(buf.length - 10000 * 1024) : buf;
  return crypto.createHash('md5').update(tail).digest('hex');
}
// UVR's table entry → our params.
function mdxParamsFromUvr(e) {
  if (!e || !e.mdx_n_fft_scale_set || !e.mdx_dim_f_set) return null;
  return { nFft: Number(e.mdx_n_fft_scale_set), dimF: Number(e.mdx_dim_f_set), dimT: Number(e.mdx_dim_t_set || 8),
    compensate: Number(e.compensate) || 1, primary: e.primary_stem || 'Vocals', karaoke: !!e.is_karaoke };
}
// What kind of model an ONNX file is, from its input / output names.
function detectKind(inputs = [], outputs = []) {
  const ins = inputs.map(String), outs = outputs.map(String);
  if (ins.length === 2 && ins.includes('x') && ins.includes('xt')) return 'htdemucs';
  if (ins.length === 1 && (/mix|wav|audio/i.test(ins[0]) || outs.some((o) => /source|stem/i.test(o)))) return 'wave';
  if (ins.length === 1) return 'mdx';
  return null;
}

// Interleaved f32 (what ffmpeg -f f32le -ac 2 gives) ↔ planar L, R.
function deinterleave(buf) {
  const f = new Float32Array(buf.buffer, buf.byteOffset, Math.floor(buf.byteLength / 4));
  const n = f.length >> 1, L = new Float32Array(n), R = new Float32Array(n);
  for (let i = 0; i < n; i++) { L[i] = f[2 * i]; R[i] = f[2 * i + 1]; }
  return [L, R];
}
function interleave(L, R) {
  const f = new Float32Array(L.length * 2);
  for (let i = 0; i < L.length; i++) { f[2 * i] = L[i]; f[2 * i + 1] = R[i]; }
  return Buffer.from(f.buffer);
}

// Extra stems made from the model's: the instrumental (everything but the vocals) for Demucs.
function addInstrumental(res) {
  const v = Object.keys(res.stems).find((k) => /^vocals$/i.test(k));
  if (!v || res.names.some((k) => /instrumental/i.test(k))) return res;
  const n = res.stems[v][0].length, L = new Float32Array(n), R = new Float32Array(n);
  for (const k of res.names) if (k !== v) { const [a, b] = res.stems[k]; for (let i = 0; i < n; i++) { L[i] += a[i]; R[i] += b[i]; } }
  return { names: [...res.names, 'instrumental'], stems: { ...res.stems, instrumental: [L, R] } };
}

module.exports = { SR, DEMUCS, DEMUCS_STEMS, makeFft, padReflect, demucsSpec, demucsIspec, separateDemucs, separateMdx, mdxShape,
  secondaryOf, uvrHash, mdxParamsFromUvr, detectKind, deinterleave, interleave, addInstrumental, segmentLayout, segmentWeights };
