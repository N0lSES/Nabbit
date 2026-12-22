const test = require('node:test');
const assert = require('node:assert');
const A = require('../lib/audio/analyzer');
const { song } = require('./synth');

test('key, tempo and tuning of synthetic songs', () => {
  for (const c of [{ bpm: 113, tonic: 8, mode: 'major', name: 'Ab Major' }, { bpm: 140, tonic: 7, mode: 'minor', name: 'G Minor' },
    { bpm: 100, tonic: 5, mode: 'major', cents: -15, name: 'F Major', hz: 436.2 }]) {
    const r = A.analyze(song({ ...c, secs: 24 }), 22050);
    assert.strictEqual(r.key.name, c.name);
    assert.strictEqual(r.tempo.bpm, c.bpm);
    if (c.hz) assert.ok(Math.abs(r.key.tuningHz - c.hz) < 1, `tuning ${r.key.tuningHz}`);
  }
});

test('Camelot codes, relative keys, scales, names', () => {
  assert.strictEqual(A.camelot(0, 'major'), '8B');
  assert.strictEqual(A.camelot(9, 'minor'), '8A');
  assert.strictEqual(A.camelot(8, 'major'), '4B');
  assert.strictEqual(A.camelot(5, 'minor'), '4A');
  assert.strictEqual(A.camelot(7, 'major'), '9B');
  assert.deepStrictEqual(A.scaleNotes(5, 'minorPentatonic'), [5, 8, 10, 0, 3]);
  assert.strictEqual(A.noteName(8, 'major'), 'Ab');
  assert.strictEqual(A.noteName(1, 'minor'), 'C#');
  assert.strictEqual(A.tempo(new Float32Array(22050), 22050), null); // 1 s: too short
});
