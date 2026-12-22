const test = require('node:test');
const assert = require('node:assert');
const BD = require('../src/badge-dance');
const gif = require('../lib/social/badge-gif');

test('every style loops with whole frames', () => {
  for (const s of BD.STYLES) {
    const l = BD.loop(s, 120);
    assert.strictEqual(l.frames.length, BD.LOOP[s].beats * BD.LOOP[s].perBeat);
    assert.ok(l.frames.every((f) => ['stand', 'nod', 'step'].includes(f.key)));
    assert.ok(Math.abs(l.ms - 500 / BD.LOOP[s].perBeat) < 1e-9);
  }
});
test('down on the beat', () => {
  assert.strictEqual(BD.pose('groove', 0, 0).key, 'nod');
  assert.strictEqual(BD.pose('groove', 0, 0.5).key, 'stand');
  assert.strictEqual(BD.pose('twostep', 1, 0.5).flip, true);
});
test('tempo buckets', () => {
  assert.strictEqual(BD.bucket(123), 125);
  assert.strictEqual(BD.bucket(20), 60);
  assert.strictEqual(BD.bucket(999), 200);
});
test('asleep loops', () => {
  assert.strictEqual(BD.sleep(7).z, 1);
  assert.strictEqual(BD.sleep(0).key, 'sleep');
});
test('gif: header, size, frames, loop', () => {
  const f = new Uint8Array(48 * 48).map((_, i) => i % 3);
  const b = gif.encode({ w: 48, h: 48, pal: ['#ffffff', '#ff0000'], frames: [f, f, f], delays: [10, 10, 10], scale: 2 });
  assert.strictEqual(b.slice(0, 6).toString(), 'GIF89a');
  assert.strictEqual(b.readUInt16LE(6), 96);
  assert.ok(b.includes(Buffer.from('NETSCAPE2.0')));
  assert.strictEqual(b[b.length - 1], 0x3b);
  let n = 0; for (let i = 0; i < b.length - 1; i++) if (b[i] === 0x21 && b[i + 1] === 0xf9) n++;
  assert.ok(n >= 3);
});
