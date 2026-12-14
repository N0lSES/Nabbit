const test = require('node:test');
const assert = require('node:assert');
const ITEMS = require('../src/room-data.js');

test('room furniture: starters, the rest by rarity for loot crates, every piece drawable', () => {
  const starters = Object.keys(ITEMS).filter((k) => ITEMS[k].starter);
  assert.ok(starters.includes('bed') && starters.includes('window'));
  for (const [k, d] of Object.entries(ITEMS)) {
    assert.ok(d.name, k);
    if (!d.starter) assert.ok(['common', 'rare', 'epic'].includes(d.rarity), `${k} rarity`);
    if (d.wall) { assert.ok(['window', 'clock', 'poster'].includes(d.kind), k); assert.ok(d.w >= 1 && d.w <= 3, k); continue; }
    assert.ok(d.w >= 1 && d.d >= 1 && Array.isArray(d.boxes) && d.boxes.length, k);
    for (const b of d.boxes) {
      assert.strictEqual(b.length, 7, k);
      const [x, y, , w, dd] = b;
      assert.ok(x >= 0 && y >= 0 && x + w <= d.w * 56 && y + dd <= d.d * 56, `${k}: a box past its footprint`);
      assert.match(b[6], /^#[0-9a-f]{6}$/i, k);
    }
  }
  for (const k of ['clock', 'poster']) assert.ok(!ITEMS[k].starter, `${k} comes from crates`);
});
