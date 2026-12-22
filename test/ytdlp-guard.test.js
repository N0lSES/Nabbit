const test = require('node:test');
const assert = require('node:assert');
const G = require('../lib/tools/ytdlp-guard');

const run = (st, id, times) => { for (const ms of times) st = G.record(st, id, ms, true); return st; };

test('yt-dlp guard: a clearly slower update goes back; a fine one stays', () => {
  let st = run(null, 'old', [2000, 2200, 1900, 2100, 2050]);
  assert.equal(G.judge(st), 'keep'); // no trial
  st = G.updated(st, 'new');
  assert.equal(st.trial, true);
  assert.equal(G.mayUpdate(st), false);
  st = run(st, 'new', [5200, 4800, 5100]);
  assert.equal(G.judge(st), 'wait');
  st = run(st, 'new', [5000, 4900, 5300]);
  assert.equal(G.judge(st), 'rollback');
  const back = G.rolledBack(st, 1000);
  assert.equal(back.trial, false);
  assert.equal(back.id, 'old');
  assert.equal(back.rolledBack.msNew, 5050);
  assert.equal(G.mayUpdate(back, 1000 + 86400000), false);
  assert.equal(G.mayUpdate(back, 1000 + 4 * 86400000), true);
  // About the same (or a bit slower, under the margin): kept.
  let ok = G.updated(run(null, 'a', [2000, 2000, 2000]), 'b');
  ok = run(ok, 'b', [2600, 2500, 2700, 2400, 2600, 2500]);
  assert.equal(G.judge(ok), 'keep');
});

test('yt-dlp guard: failing where the old one worked goes back; nothing to compare with stays', () => {
  let st = G.updated(run(null, 'old', [1500, 1600, 1400]), 'new');
  for (let i = 0; i < 3; i++) st = G.record(st, 'new', 0, false);
  assert.equal(G.judge(st), 'rollback');
  let fresh = G.updated(G.clean(null), 'new');
  fresh = run(fresh, 'new', [9000, 9000, 9000, 9000, 9000, 9000]);
  assert.equal(G.judge(fresh), 'keep');
  assert.equal(G.median([3, 1, 2, 10]), 2.5);
});
