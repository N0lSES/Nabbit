'use strict';
const test = require('node:test');
const assert = require('node:assert');
const P = require('../src/eq-presets');
const M = require('../lib/audio/mastering');

test('eq presets: apply into the same bands, and know them again', () => {
  const bands = M.normalize(null).eq.bands;
  const same = bands;
  P.apply(bands, P.BUILT_IN.find((p) => p.name === 'Bass boost'));
  assert.strictEqual(bands, same);
  assert.strictEqual(bands[1].gain, 6);
  assert.strictEqual(P.match(bands, P.BUILT_IN), 'Bass boost');
  bands[3].gain += 1; // dragged by hand
  assert.strictEqual(P.match(bands, P.BUILT_IN), '');
  P.apply(bands, P.BUILT_IN.find((p) => p.name === 'Speech'));
  assert.ok(bands[0].on && bands[0].freq === 80);
  P.apply(bands, P.BUILT_IN[0]);
  assert.strictEqual(P.match(bands, P.BUILT_IN), 'Flat');
  assert.ok(!bands[0].on);
  // every built-in preset fits the EQ's ranges
  for (const p of P.BUILT_IN) { const b = P.bandsOf(p); assert.deepStrictEqual(M.normalize({ eq: { bands: b } }).eq.bands, b, p.name); }
});
test('eq presets: yours keep every band as it was', () => {
  const b = M.normalize(null).eq.bands;
  b[4].freq = 1500; b[4].gain = -3; b[4].q = 2;
  const mine = { name: 'Mine', bands: b.map((x) => ({ ...x })) };
  const t = P.apply(M.normalize(null).eq.bands, mine);
  assert.strictEqual(P.match(t, [mine]), 'Mine');
});
