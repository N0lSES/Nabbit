const test = require('node:test');
const assert = require('node:assert');
const P = require('../lib/audio/pitchtempo');

test('Pitch and tempo: the export filter', () => {
  assert.strictEqual(P.filter({}), '');
  assert.strictEqual(P.filter({ tempo: 1.1 }), 'atempo=1.1');
  assert.strictEqual(P.filter({ tempo: 3 }), 'atempo=2,atempo=1.5');
  assert.strictEqual(P.filter({ tempo: 0.3 }), 'atempo=0.5,atempo=0.6');
  // Pitch only: resampled up, then slowed back to the same tempo.
  assert.strictEqual(P.filter({ semis: 12, sr: 44100 }), 'asetrate=88200,aresample=44100,atempo=0.5');
  // Like a record: both together.
  assert.strictEqual(P.filter({ semis: 12, record: true, tempo: 3 }), 'asetrate=88200,aresample=44100');
  assert.strictEqual(P.filter({ semis: 2, tempo: 1.1, rubberband: true }), `rubberband=tempo=1.1:pitch=${+(2 ** (2 / 12)).toFixed(6)}:pitchq=quality`);
  // The chain gives the asked tempo: r × (t / r) = t.
  const f = P.filter({ semis: -3, tempo: 0.9 });
  const factors = f.split(',').filter((x) => x.startsWith('atempo=')).map((x) => Number(x.slice(7)));
  const r = 2 ** (-3 / 12);
  assert.ok(Math.abs(r * factors.reduce((a, b) => a * b, 1) - 0.9) < 1e-5);
  assert.strictEqual(P.label({ semis: 2, tempo: 1.1 }), '+2 st, 110 %');
  assert.strictEqual(P.label({ semis: -1.5 }), '−1.5 st');
  assert.strictEqual(P.label({ semis: 2, record: true }), '+2 st, speed');
});
