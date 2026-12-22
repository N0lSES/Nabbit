// Stem separation's signal processing, with stand-in "models" (identity networks), so the STFT /
// iSTFT, chunking and overlap-add must give the mix back exactly.
const test = require('node:test');
const assert = require('node:assert');
const S = require('../lib/audio/stems');

function song(sec, seed = 1) {
  const n = Math.round(sec * S.SR), L = new Float32Array(n), R = new Float32Array(n);
  let r = seed;
  const rnd = () => ((r = (r * 1103515245 + 12345) % 2147483648) / 2147483648) - 0.5;
  for (let i = 0; i < n; i++) {
    const t = i / S.SR;
    L[i] = 0.4 * Math.sin(2 * Math.PI * 220 * t) + 0.2 * Math.sin(2 * Math.PI * 3150 * t) + 0.05 * rnd();
    R[i] = 0.3 * Math.sin(2 * Math.PI * 330 * t + 1) + 0.1 * Math.sin(2 * Math.PI * 61 * t) + 0.05 * rnd();
  }
  return [L, R];
}
const maxErr = (a, b, from = 0, to = a.length) => { let m = 0; for (let i = from; i < to; i++) m = Math.max(m, Math.abs(a[i] - b[i])); return m; };

test('FFT: radix-2, mixed radix (7680 = 15 × 512) and Bluestein sizes match a plain DFT', () => {
  for (const n of [16, 12, 30, 96, 15 * 8, 2 * 67]) {
    const re = new Float64Array(n), im = new Float64Array(n);
    for (let i = 0; i < n; i++) { re[i] = Math.sin(i * 1.3) + (i % 3); im[i] = Math.cos(i * 0.7); }
    const wr = [], wi = [];
    for (let k = 0; k < n; k++) {
      let a = 0, b = 0;
      for (let j = 0; j < n; j++) { const t = (-2 * Math.PI * j * k) / n; a += re[j] * Math.cos(t) - im[j] * Math.sin(t); b += re[j] * Math.sin(t) + im[j] * Math.cos(t); }
      wr.push(a); wi.push(b);
    }
    S.makeFft(n)(re, im);
    for (let k = 0; k < n; k++) { assert.ok(Math.abs(re[k] - wr[k]) < 1e-9 && Math.abs(im[k] - wi[k]) < 1e-9, `n=${n} k=${k}`); }
  }
});

test('Demucs: the spectrogram and its inverse give the segment back', () => {
  const [L, R] = song(S.DEMUCS.segment / S.SR);
  const { x, F, T } = S.demucsSpec(L, R);
  assert.deepStrictEqual([F, T], [2048, 336]);
  const [l2, r2] = S.demucsIspec(x, F, T);
  // Exact away from the segment's ends (htdemucs leaves the first and last two frames empty: its time
  // branch and the next segment's overlap cover them).
  const a = 4096, b = L.length - 4096;
  assert.ok(maxErr(L, l2, a, b) < 1e-3 && maxErr(R, r2, a, b) < 1e-3, `${maxErr(L, l2, a, b)} ${maxErr(R, r2, a, b)}`);
});

test('Demucs: segments overlap and add back up (waveform model, and htdemucs with both branches)', async () => {
  const [L, R] = song(20);
  // A waveform "model" giving the mix back as its one stem.
  const wave = await S.separateDemucs({ kind: 'wave', left: L, right: R, run: async (f) => ({ sources: { data: f.mix.data } }), names: ['all'] });
  assert.ok(maxErr(L, wave.stems.all[0]) < 1e-5 && maxErr(R, wave.stems.all[1]) < 1e-5);
  // htdemucs: x_out = x and xt_out = xt for one stem: the spectral and time branches each give the mix
  // back, so the stem is twice the mix (less the level offset, ~0 here).
  let calls = 0;
  const ht = await S.separateDemucs({ kind: 'htdemucs', left: L, right: R, overlap: 0.25,
    run: async (f) => { calls++; return { x_out: { data: f.x.data }, xt_out: { data: f.xt.data } }; } });
  assert.strictEqual(calls, S.segmentLayout(L.length, S.DEMUCS.segment, 0.25).count);
  assert.deepStrictEqual(ht.names, ['stem 1']);
  const [a, b] = ht.stems['stem 1'];
  let m = 0;
  for (let i = 4096; i < L.length - 4096; i++) m = Math.max(m, Math.abs(a[i] - 2 * L[i]), Math.abs(b[i] - 2 * R[i]));
  assert.ok(m < 2e-3, String(m));
});

test('Demucs: 4 stems named as htdemucs names them; the instrumental is the rest summed', async () => {
  const [L, R] = song(3);
  const res = await S.separateDemucs({ kind: 'wave', left: L, right: R, run: async (f) => {
    const d = f.mix.data, o = new Float32Array(d.length * 4);
    for (let k = 0; k < 4; k++) for (let i = 0; i < d.length; i++) o[k * d.length + i] = d[i] / 4;
    return { sources: { data: o } };
  } });
  assert.deepStrictEqual(res.names, ['drums', 'bass', 'other', 'vocals']);
  const withInst = S.addInstrumental(res);
  // Each stem is a quarter of the mix around its level offset (demucs adds the mix's mean back to each).
  let mean = 0;
  for (let i = 0; i < L.length; i++) mean += (L[i] + R[i]) / 2;
  mean /= L.length;
  assert.ok(maxErr(withInst.stems.instrumental[0], L.map((v) => (v - mean) * 0.75 + 3 * mean)) < 1e-5);
});

test('MDX-Net: chunks of the spectrogram in and out give the mix back (n_fft 7680 and 6144)', async () => {
  const [L, R] = song(9);
  for (const params of [{ nFft: 7680, dimF: 3072, dimT: 8, compensate: 1, primary: 'Vocals' }, { nFft: 6144, dimF: 3072, dimT: 8, compensate: 1, primary: 'Instrumental' }]) {
    let shape = null;
    const res = await S.separateMdx({ params, left: L, right: R, run: async (f) => { shape = f.input.dims; return { output: { data: f.input.data } }; } });
    assert.deepStrictEqual(shape, [1, 4, 3072, 256]);
    assert.deepStrictEqual(res.names, [params.primary, S.secondaryOf(params.primary)]);
    // Everything below dim_f's cut-off (3072 of 3841 bins: ~17 kHz at 7680) comes through: the test
    // tones are all below it, so the primary is the mix and the secondary is (nearly) silent.
    const [pl, pr] = res.stems[params.primary];
    assert.ok(maxErr(L, pl, 0, L.length) < 0.05 && maxErr(R, pr) < 0.05, `${params.nFft}: ${maxErr(L, pl)}`);
    let rms = 0;
    for (let i = 0; i < L.length; i++) rms += L[i] - pl[i] === 0 ? 0 : (res.stems[S.secondaryOf(params.primary)][0][i]) ** 2;
    assert.ok(Math.sqrt(rms / L.length) < 0.03);
  }
});

test('Models: UVR hash, UVR table entries, and telling the kinds apart', () => {
  assert.strictEqual(S.uvrHash(Buffer.from('abc')), '900150983cd24fb0d6963f7d28e17f72');
  const big = Buffer.alloc(10000 * 1024 + 5, 7);
  assert.strictEqual(S.uvrHash(big), S.uvrHash(big.subarray(5)));
  assert.deepStrictEqual(S.mdxParamsFromUvr({ compensate: 1.035, mdx_dim_f_set: 2048, mdx_dim_t_set: 8, mdx_n_fft_scale_set: 6144, primary_stem: 'Vocals' }),
    { nFft: 6144, dimF: 2048, dimT: 8, compensate: 1.035, primary: 'Vocals', karaoke: false });
  assert.strictEqual(S.detectKind(['x', 'xt'], ['x_out', 'xt_out']), 'htdemucs');
  assert.strictEqual(S.detectKind(['mix'], ['sources']), 'wave');
  assert.strictEqual(S.detectKind(['input'], ['output']), 'mdx');
  assert.strictEqual(S.secondaryOf('Instrumental'), 'Vocals');
  const [l, r] = S.deinterleave(S.interleave(Float32Array.of(1, 2), Float32Array.of(3, 4)));
  assert.deepStrictEqual([...l, ...r], [1, 2, 3, 4]);
});
