const test = require('node:test');
const assert = require('node:assert');
const { makeLimiter } = require('../src/limiter-dsp');

const run = (lim, L, R, block = 128) => { for (let i = 0; i < L.length; i += block) lim.process(L.subarray(i, i + block), R.subarray(i, i + block), Math.min(block, L.length - i)); };

test('limiter: never past the ceiling', () => {
  const sr = 48000, lim = makeLimiter(sr);
  lim.set({ on: true, ceiling: -1, release: 50 });
  const N = sr * 2, L = new Float32Array(N), R = new Float32Array(N);
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (let i = 0; i < N; i++) { const s = Math.sin(i * 0.05) * 0.8 + rnd() * 0.3; L[i] = s * (i % 9000 < 300 ? 4 : 1); R[i] = rnd() * 1.6; }
  run(lim, L, R);
  const c = 10 ** (-1 / 20);
  let max = 0; for (let i = 0; i < N; i++) max = Math.max(max, Math.abs(L[i]), Math.abs(R[i]));
  assert.ok(max <= c + 1e-6, `peak ${max} > ${c}`);
  assert.ok(lim.reduction() < -3);
});

test('limiter: quiet sound passes unchanged (just delayed); off passes straight through', () => {
  const sr = 48000, lim = makeLimiter(sr);
  lim.set({ on: true, ceiling: -1 });
  const N = 4000, L = new Float32Array(N), R = new Float32Array(N);
  for (let i = 0; i < N; i++) { L[i] = Math.sin(i * 0.01) * 0.5; R[i] = -L[i]; }
  const inL = L.slice();
  run(lim, L, R);
  const d = lim.latency;
  for (let i = d; i < N; i++) assert.ok(Math.abs(L[i] - inL[i - d]) < 1e-6, `at ${i}`);
  assert.equal(Math.round(lim.reduction() * 100) / 100, 0);
  const off = makeLimiter(sr), A = new Float32Array([2, -3, 0.5]), B = new Float32Array([1, 1, 1]);
  off.process(A, B, 3);
  assert.deepEqual([...A], [2, -3, 0.5]);
});

test('limiter: releases back up after a peak', () => {
  const sr = 48000, lim = makeLimiter(sr);
  lim.set({ on: true, ceiling: -6, release: 20 });
  const N = sr, L = new Float32Array(N), R = new Float32Array(N);
  for (let i = 0; i < N; i++) { L[i] = R[i] = i < 2000 ? 1 : 0.3; }
  run(lim, L, R);
  // Long after the loud part, the quiet sound is back to (almost) its own level.
  assert.ok(Math.abs(L[N - 1] - 0.3) < 0.003, String(L[N - 1]));
});
