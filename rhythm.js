// Audio Tools → Change pitch and tempo → Rhythm: changes to a song's timing that work on the whole song
// (rendered, not live). All are a "warp map": pieces of the song (between drum hits, or on the beat
// grid) put somewhere else, each stretched to its new length with its attack (the hit itself) left
// untouched, so drums stay sharp:
//  - Slice stretch: to a new BPM, the pieces between hits (onsets) stretched or squeezed to fit.
//  - Slice map: to a new BPM, the pieces just moved to their new places (not stretched): tight drum
//    loops, gaps when slower, cut tails when faster.
//  - Time shaper (apply, mode 'shaper'): the player's live curve (pitch.js TimeShaper: half-time,
//    tripletize, pitch, stutter …), for the export. halfTime() / tripletize() here are older kinds.
// Audio: planar Float32Arrays (one per channel) at sr. Written for Nabbit. No dependencies.
'use strict';

// ---------- A small FFT (power of two) ----------
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang), half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < half; k++) {
        const a = i + k, b = a + half;
        const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
      }
    }
  }
}

const monoOf = (ch) => { const n = ch[0].length, m = new Float32Array(n); for (const c of ch) for (let i = 0; i < n; i++) m[i] += c[i] / ch.length; return m; };

/** Where the hits are: spectral flux (rises in level, band by band) every 512 samples, peaks above a
 *  moving threshold, at least minGap seconds apart, each moved back to just before its rise. → samples. */
function onsets(ch, sr, { sensitivity = 1, minGap = 0.06 } = {}) {
  const x = monoOf(ch), N = 1024, H = 512, frames = Math.max(0, Math.floor((x.length - N) / H));
  const win = new Float64Array(N); for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
  const flux = new Float64Array(frames), level = new Float64Array(frames);
  let prev = new Float64Array(N / 2), loud = 0;
  const re = new Float64Array(N), im = new Float64Array(N);
  for (let f = 0; f < frames; f++) {
    let e = 0;
    for (let i = 0; i < N; i++) { const v = x[f * H + i]; re[i] = v * win[i]; im[i] = 0; e += v * v; }
    level[f] = Math.sqrt(e / N); if (level[f] > loud) loud = level[f];
    fft(re, im);
    const cur = new Float64Array(N / 2);
    let s = 0;
    for (let k = 1; k < N / 2; k++) { cur[k] = Math.log1p(100 * Math.hypot(re[k], im[k])); const d = cur[k] - prev[k]; if (d > 0) s += d; }
    flux[f] = s; prev = cur;
  }
  const out = [], gap = Math.round((minGap * sr) / H), W = 8;
  for (let f = 1; f < frames - 1; f++) {
    let mean = 0, c = 0;
    for (let j = Math.max(0, f - W); j <= Math.min(frames - 1, f + W); j++) { mean += flux[j]; c++; }
    mean /= c;
    // (Not in near-silence: 50 dB under the loudest frame.)
    if (level[f + 1] > loud * 0.003 && flux[f] > flux[f - 1] && flux[f] >= flux[f + 1] && flux[f] > mean * (1 + 0.6 / sensitivity) + 1e-3) {
      if (out.length && f - out[out.length - 1].f < gap) { if (flux[f] > out[out.length - 1].v) out[out.length - 1] = { f, v: flux[f] }; continue; }
      out.push({ f, v: flux[f] });
    }
  }
  // The exact spot: in and around the frame, where the level first reaches a fifth of the hit's
  // loudest, less a millisecond.
  return out.map(({ f }) => {
    const a = Math.max(0, f * H - H), b = Math.min(x.length - 64, f * H + N + H), E = 64;
    let mx = 0;
    const en = [];
    for (let i = a; i < b; i += 16) { let e = 0; for (let j = 0; j < E; j++) e += x[i + j] * x[i + j]; en.push(e); if (e > mx) mx = e; }
    let k = en.findIndex((e) => e >= mx * 0.2);
    if (k < 0) k = 0;
    return Math.max(0, a + k * 16 - Math.round(0.001 * sr));
  });
}

/** Time-stretch (WSOLA) of a stretch of audio to outLen samples (pitch kept). */
function stretch(ch, from, to, outLen, monoAll = null) {
  const C = ch.length, inLen = to - from, out = ch.map(() => new Float32Array(outLen));
  if (outLen <= 0) return out;
  if (inLen <= 0) return out;
  const G = Math.min(2048, 1 << Math.floor(Math.log2(Math.max(64, Math.min(inLen, outLen) / 2)))), Hs = G / 2, W = Math.round(G / 4);
  const factor = outLen / inLen, Ha = Hs / factor;
  if (inLen < G * 2 || outLen < G) { // too short to stretch: as it is, cut or padded
    for (let c = 0; c < C; c++) out[c].set(ch[c].subarray(from, from + Math.min(inLen, outLen)));
    return out;
  }
  const win = new Float64Array(G); for (let i = 0; i < G; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / G);
  const norm = new Float64Array(outLen + G), acc = ch.map(() => new Float64Array(outLen + G));
  const M = monoAll || monoOf(ch.map((x) => x.subarray(0, Math.min(x.length, to + G))));
  const mono = (i) => M[i] || 0;
  let prevSrc = from;
  for (let k = 0, t = 0; t < outLen; k++, t += Hs) {
    const nominal = from + Math.round(k * Ha);
    let src = nominal;
    if (k > 0) {
      // Best match for the natural continuation: every 8th offset, then the 15 around the best.
      const cont = prevSrc + Hs, len = Hs >> 3;
      const score = (d) => {
        const a = nominal + d;
        if (a < from || a + G > to) return -2;
        let xy = 0, xx = 0, yy = 0;
        for (let i = 0; i < len; i++) { const u = mono(a + i * 8), v = mono(cont + i * 8); xy += u * v; xx += u * u; yy += v * v; }
        return xx > 1e-12 && yy > 1e-12 ? xy / Math.sqrt(xx * yy) : (d === 0 ? 0 : -1);
      };
      let best = 0, bs = score(0);
      for (let d = -W; d <= W; d += 8) { const v = score(d); if (v > bs) { bs = v; best = d; } }
      const c0 = best;
      for (let d = c0 - 7; d <= c0 + 7; d++) { const v = score(d); if (v > bs) { bs = v; best = d; } }
      src = nominal + best;
    }
    src = Math.max(from, Math.min(to - G, src));
    for (let c = 0; c < C; c++) { const a = acc[c], x = ch[c]; for (let i = 0; i < G; i++) a[t + i] += x[src + i] * win[i]; }
    for (let i = 0; i < G; i++) norm[t + i] += win[i];
    prevSrc = src;
  }
  for (let c = 0; c < C; c++) for (let i = 0; i < outLen; i++) out[c][i] = norm[i] > 1e-3 ? acc[c][i] / norm[i] : acc[c][i];
  return out;
}

/** Renders a warp map: pieces { from, to (source samples), at, len (output samples) } into a new buffer
 *  outLen long. Each piece: its first attack seconds as they are, the rest stretched to fill (map:
 *  nothing stretched, cut or followed by silence). Short crossfades between pieces. */
function render(ch, pieces, outLen, { mode = 'stretch', sr = 44100, attack = 0.025 } = {}) {
  const C = ch.length, out = ch.map(() => new Float32Array(outLen)), X = Math.round(0.004 * sr), M = mode === 'map' ? null : monoOf(ch);
  for (const p of pieces) {
    const len = Math.max(0, Math.min(p.len, outLen - p.at));
    if (len <= 0) continue;
    const srcLen = p.to - p.from;
    let seg;
    if (mode === 'map' || Math.abs(len - srcLen) < 2) {
      seg = ch.map((x) => { const s = new Float32Array(len + X); s.set(x.subarray(p.from, p.from + Math.min(srcLen + X, len + X))); return s; });
      // Faster than the original: its tail cut (with a fade); slower: silence after it.
      if (srcLen > len) for (const s of seg) for (let i = 0; i < X; i++) s[len - X + i] *= 1 - i / X;
    } else {
      const keep = Math.min(Math.round(attack * sr), srcLen, len);
      const rest = stretch(ch, p.from + keep, Math.min(ch[0].length, p.to + X), len - keep + X, M);
      seg = ch.map((x, c) => {
        const s = new Float32Array(len + X);
        s.set(x.subarray(p.from, p.from + keep + X), 0);
        // The stretched rest crossfaded in after the untouched attack.
        for (let i = 0; i < rest[c].length && keep + i < s.length; i++) {
          const fade = i < X ? i / X : 1;
          s[keep + i] = (i < X ? s[keep + i] * (1 - fade) : 0) + rest[c][i] * fade;
        }
        return s;
      });
    }
    // Into the output, fading in over X (it overlaps the previous piece's tail, which fades out).
    for (let c = 0; c < C; c++) {
      const s = seg[c], o = out[c];
      for (let i = 0; i < s.length && p.at + i < outLen; i++) {
        const fin = i < X && p.at > 0 ? i / X : 1, fout = i >= len ? 1 - (i - len) / X : 1;
        o[p.at + i] += s[i] * fin * Math.max(0, fout);
      }
    }
  }
  return out;
}

// Pieces between cut points (sample positions), mapped by f(sourceTime) → output time.
function piecesFrom(cuts, n, map) {
  const pts = [0, ...cuts.filter((c) => c > 0 && c < n), n];
  const out = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const at = Math.round(map(pts[i])), end = Math.round(map(pts[i + 1]));
    if (end > at) out.push({ from: pts[i], to: pts[i + 1], at, len: end - at });
  }
  return out;
}

/** Slice stretch / slice map to a new tempo: factor = old BPM / new BPM (> 1: slower, longer). */
function sliceTempo(ch, sr, factor, { map = false, cuts = null, sensitivity = 1 } = {}) {
  const n = ch[0].length, hits = cuts || onsets(ch, sr, { sensitivity });
  const outLen = Math.round(n * factor);
  return render(ch, piecesFrom(hits, n, (t) => t * factor), outLen, { mode: map ? 'map' : 'stretch', sr });
}

/** Half-time: half the tempo, cut at the hits, the pitch kept. */
const halfTime = (ch, sr, o = {}) => sliceTempo(ch, sr, 2, o);

/** Tripletize: on the beat grid (bpm, first beat at offset seconds), each beat's (or each half beat's,
 *  for sixteenths) first half stretched to two thirds and the second half squeezed into the last third. */
function tripletize(ch, sr, { bpm, offset = 0, sixteenths = false, amount = 1 } = {}) {
  const n = ch[0].length;
  if (!(bpm > 0)) throw new Error('Tripletize needs the song\'s tempo.');
  const unit = (60 / bpm) * (sixteenths ? 0.5 : 1) * sr; // the stretch that's swung (a beat, or half a beat)
  const first = Math.round(offset * sr) % Math.round(unit);
  const swing = 0.5 + (2 / 3 - 0.5) * Math.max(0, Math.min(1, amount));
  const cuts = [];
  for (let t = first; t < n; t += unit) { cuts.push(Math.round(t)); cuts.push(Math.round(t + unit / 2)); }
  const map = (t) => {
    if (t < first) return t;
    const k = Math.floor((t - first) / unit), u = (t - first - k * unit) / unit;
    const v = u < 0.5 ? (u / 0.5) * swing : swing + ((u - 0.5) / 0.5) * (1 - swing);
    return first + (k + v) * unit;
  };
  return render(ch, piecesFrom(cuts, n, map), n, { mode: 'stretch', sr });
}

// The time shaper, as the player runs it live (pitch.js TimeShaper), for the export: the song's time is
// simply its sample count. shape: { points, curves, cycle, steps }.
function shaped(ch, sr, shape, grid) {
  const { TimeShaper } = require('./pitch');
  const ts = new TimeShaper(ch.length, sr);
  ts.grid = { bpm: grid.bpm, offset: grid.offset || 0 };
  ts.setShape(shape);
  ts.setClock(0, 0, 1);
  const n = ch[0].length, B = 512, out = ch.map(() => new Float32Array(n));
  for (let i = 0; i < n; i += B) {
    const len = Math.min(B, n - i), ins = ch.map((x) => x.subarray(i, i + len)), outs = ch.map(() => new Float32Array(len));
    ts.process(ins, outs, i);
    for (let c = 0; c < ch.length; c++) out[c].set(outs[c], i);
  }
  return out;
}

/** Where the slices start (samples), as in FL Studio: the slice markers saved in the file when there are
 *  some (markers: seconds), assumed to be on the beat, so each is moved onto the nearest sixteenth of the
 *  grid if it's within 30 ms of one; the beat grid itself (every sixteenth, cutBy 'grid'); else the
 *  hits found on the fly (null: sliceTempo looks for them). */
function cutsFor(ch, sr, o) {
  const n = ch[0].length, step = 60 / o.bpm / 4, off = o.offset || 0;
  if (o.cutBy === 'grid') {
    const out = [];
    for (let t = off - Math.floor(off / step) * step; t * sr < n; t += step) if (t > 0) out.push(Math.round(t * sr));
    return out;
  }
  if (Array.isArray(o.markers) && o.markers.length && o.cutBy !== 'hits') {
    return o.markers.map((t) => {
      const g = off + Math.round((t - off) / step) * step;
      return Math.round((Math.abs(g - t) <= 0.03 ? g : t) * sr);
    }).filter((x) => x > 0 && x < n).sort((a, b) => a - b);
  }
  return null;
}

/** WAV slice markers: the 'cue ' chunk's points (as FL Studio, Edison and ACID save slices). buf: the
 *  file (or its start); → seconds, or [] when there are none. */
function wavMarkers(buf) {
  if (!buf || buf.length < 12 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') return [];
  let sr = 0, at = 12;
  const pts = [];
  while (at + 8 <= buf.length) {
    const id = buf.toString('ascii', at, at + 4), size = buf.readUInt32LE(at + 4), body = at + 8;
    if (id === 'fmt ' && body + 8 <= buf.length) sr = buf.readUInt32LE(body + 4);
    if (id === 'cue ' && body + 4 <= buf.length) {
      const k = buf.readUInt32LE(body);
      for (let i = 0; i < k && body + 4 + (i + 1) * 24 <= buf.length; i++) pts.push(buf.readUInt32LE(body + 4 + i * 24 + 20));
    }
    at = body + size + (size & 1);
  }
  return sr > 0 ? [...new Set(pts)].sort((a, b) => a - b).map((x) => x / sr) : [];
}

/** The rhythm change asked for. o: { mode: 'slice' | 'slicemap' | 'half' | 'triplet', bpm, offset,
 *  targetBpm, sixteenths, amount, sensitivity }. → channels. */
function apply(ch, sr, o = {}) {
  if (o.mode === 'shaper' || o.mode === 'half' || o.mode === 'triplet') {
    if (!(o.bpm > 0)) throw new Error('This needs the song\'s tempo.');
    const { SHAPES } = require('./pitch');
    const shape = o.mode === 'shaper' ? o.shape : o.mode === 'half' ? SHAPES.halftime : SHAPES.tripletize;
    return shaped(ch, sr, shape, o);
  }
  if (o.mode === 'slice' || o.mode === 'slicemap') {
    if (!(o.bpm > 0) || !(o.targetBpm > 0)) throw new Error('Slice stretch needs the song\'s tempo and the tempo to go to.');
    return sliceTempo(ch, sr, o.bpm / o.targetBpm, { map: o.mode === 'slicemap', sensitivity: o.sensitivity || 1, cuts: cutsFor(ch, sr, o) });
  }
  return ch;
}

module.exports = { onsets, stretch, render, piecesFrom, sliceTempo, halfTime, tripletize, shaped, cutsFor, wavMarkers, apply };
