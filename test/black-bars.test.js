// Black bars in a video's own picture (lib/video/black-bars.js).
const test = require('node:test');
const assert = require('node:assert');
const B = require('../lib/video/black-bars.js');
const W = 320, H = 180;
// a frame: the picture in a box, black around it
const frame = (x0, y0, x1, y1, v = 120) => { const b = Buffer.alloc(W * H, 2); for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) b[y * W + x] = v; return B.blackLines(b, W, H); };
const many = (n, ...a) => Array.from({ length: n }, () => frame(...a));

test('a 4:3 picture in a 16:9 file: its side bars', () => {
  const r = B.barsOf(many(10, 40, 0, 280, H), W, H);
  assert.deepStrictEqual(r, { l: 40 / W, r: 40 / W, t: 0, b: 0 });
});
test('a wide film with bars above and below', () => {
  const r = B.barsOf(many(10, 0, 22, W, 158), W, H);
  assert.deepStrictEqual([r.l, r.r, r.t, r.b], [0, 0, 22 / H, 22 / H]);
});
test('one scene that fills the frame, even a dim one: nothing trimmed', () => {
  assert.deepStrictEqual(B.barsOf([...many(12, 40, 0, 280, H), frame(0, 0, W, H, 40)], W, H), { l: 0, r: 0, t: 0, b: 0 });
});
test('dark scenes and titles on black change nothing', () => {
  const r = B.barsOf([...many(6, 40, 0, 280, H), null, null, frame(120, 80, 200, 100), frame(100, 60, 220, 120)], W, H);
  assert.strictEqual(r.l, 40 / W);
  assert.strictEqual(r.t, 0);
});
test('only titles on black: no bars made up', () => {
  assert.deepStrictEqual(B.barsOf([frame(120, 80, 200, 100), frame(100, 60, 220, 120), frame(60, 40, 260, 90), frame(140, 50, 180, 150), null], W, H), { l: 0, r: 0, t: 0, b: 0 });
});
test('a wide bar on one side only is part of the scene; thin edges needn\'t match', () => {
  assert.deepStrictEqual(B.barsOf(many(10, 60, 0, W, H), W, H), { l: 0, r: 0, t: 0, b: 0 });
  assert.deepStrictEqual(B.barsOf(many(10, 2, 0, W - 1, H), W, H), { l: 2 / W, r: 1 / W, t: 0, b: 0 });
});
test('a few bright specks in the bars don\'t hide them', () => {
  const b = Buffer.alloc(W * 1000, 2);
  for (let y = 0; y < 1000; y++) for (let x = 40; x < 280; x++) b[y * W + x] = 120;
  b[5 * W + 3] = 200;
  assert.strictEqual(B.blackLines(b, W, 1000).l, 40);
});
