const test = require('node:test');
const assert = require('node:assert');
const xp = require('../lib/system/xp');

test('levels', () => {
  assert.deepStrictEqual(xp.levelOf(0), { level: 1, into: 0, need: 100 });
  assert.deepStrictEqual(xp.levelOf(99), { level: 1, into: 99, need: 100 });
  assert.deepStrictEqual(xp.levelOf(100), { level: 2, into: 0, need: 150 });
  assert.deepStrictEqual(xp.levelOf(260), { level: 3, into: 10, need: 200 });
});
test('first event of the day starts the streak', () => {
  let r = xp.apply(null, { kind: 'open' }, '2026-12-01');
  assert.deepStrictEqual(r.gained, [{ xp: 20, why: 'Back today' }]);
  r = xp.apply(r.state, { kind: 'open' }, '2026-12-01');
  assert.strictEqual(r.gained.length, 0);
  r = xp.apply(r.state, { kind: 'open' }, '2026-12-02');
  assert.deepStrictEqual(r.gained, [{ xp: 25, why: 'Day 2 in a row' }]);
  r = xp.apply(r.state, { kind: 'open' }, '2026-12-05');
  assert.strictEqual(r.state.streak.n, 1);
  assert.strictEqual(r.state.streak.best, 2);
});
test('listening: a minute an XP, a song through 2 more, capped a day', () => {
  let r = xp.apply(null, { kind: 'open' }, '2026-12-01');
  r = xp.apply(r.state, { kind: 'listen', s: 240, whole: true }, '2026-12-01');
  assert.deepStrictEqual(r.gained, [{ xp: 6, why: 'Listening' }, { xp: 25, why: 'Milestone: First song' }]);
  let s = r.state;
  for (let i = 0; i < 200; i++) s = xp.apply(s, { kind: 'listen', s: 600 }, '2026-12-01').state;
  assert.strictEqual(s.today.listen, 400);
  assert.ok(s.c.listenSec >= 36000);
  assert.ok(s.done.includes('hours-10'));
});
test('tools, downloads, milestones; unknown tools ignored', () => {
  let r = xp.apply(null, { kind: 'tool', type: 'stems' }, '2026-12-01');
  assert.deepStrictEqual(r.gained.map((g) => g.why), ['Back today', 'Toolbox', 'Milestone: Handy', 'Milestone: Pulled apart']);
  r = xp.apply(r.state, { kind: 'tool', type: 'album', files: 12 }, '2026-12-01');
  assert.strictEqual(r.state.c.downloads, 12);
  r = xp.apply(r.state, { kind: 'tool', type: 'hack' }, '2026-12-01');
  assert.strictEqual(r.gained.length, 0);
});
test('level ups give crates; crates open by rarity and keep when empty', () => {
  let r = xp.apply({ xp: 95 }, { kind: 'open' }, '2026-12-01');
  assert.strictEqual(r.levels, 1);
  assert.strictEqual(r.state.crates, 1);
  let o = xp.openCrate(r.state, []);
  assert.strictEqual(o.item, null);
  assert.strictEqual(o.state.crates, 1);
  const pool = [{ id: 'a', rarity: 'common' }, { id: 'b', rarity: 'epic' }];
  assert.strictEqual(xp.openCrate(r.state, pool, 0).item.id, 'a');
  o = xp.openCrate(r.state, pool, 0.99);
  assert.strictEqual(o.item.id, 'b');
  assert.strictEqual(o.state.crates, 0);
  assert.strictEqual(xp.openCrate(o.state, pool, 0).item, null);
});
test('clean drops junk', () => {
  const s = xp.clean({ xp: -5, crates: 'x', done: ['song-1', 'nope'], c: { byTool: { stems: 2, evil: 9 } } });
  assert.strictEqual(s.xp, 0);
  assert.deepStrictEqual(s.done, ['song-1']);
  assert.deepStrictEqual(s.c.byTool, { stems: 2 });
});
