const test = require('node:test');
const assert = require('node:assert');
const up = require('../lib/player/upcoming');

const A = '11111111-1111-1111-1111-111111111111', B = '22222222-2222-2222-2222-222222222222';

test('artist search and match', () => {
  assert.match(decodeURIComponent(up.artistSearchUrl(['The Band', 'Sa"m'])), /artist:"The Band" OR artist:"Sa\\"m"/);
  const json = { artists: [
    { id: A, name: 'Glass Harbor', score: 100 },
    { id: B, name: 'Glass Harbour Tribute', score: 90 },
    { id: B, name: 'Studio B', score: 40 },
  ] };
  const m = up.matchArtists(json, ['Glass Harbor', 'Studio B', 'Nobody']);
  assert.deepStrictEqual(m.get('glassharbor'), { id: A, name: 'Glass Harbor' });
  assert.strictEqual(m.has('studiob'), false); // score too low
  assert.strictEqual(m.has('nobody'), false);
});
test('releases url', () => {
  const u = decodeURIComponent(up.releasesUrl([A, 'x', B], '2026-11-11'));
  assert.match(u, new RegExp(`\\(arid:${A} OR arid:${B}\\) AND date:\\[2026-11-11 TO 2099-12-31\\] AND NOT status:bootleg`));
});
test('pick releases: one per group, upcoming soonest first, out after', () => {
  const rel = (id, rg, title, date, type = 'Album', sec = []) => ({ id, title, date, 'artist-credit': [{ name: 'Glass Harbor', artist: { id: A } }], 'release-group': { id: rg, 'primary-type': type, 'secondary-types': sec } });
  const json = { releases: [
    rel('r1', 'g1', 'Far Album', '2027-03-01'),
    rel('r2', 'g1', 'Far Album', '2027-02-14'),
    rel('r3', 'g2', 'Next Single', '2026-12-10', 'Single'),
    rel('r4', 'g3', 'Just Out', '2026-11-28', 'EP'),
    rel('r5', 'g4', 'Old', '2025-01-01'),
    rel('r6', 'g5', 'Best Of', '2027-01-01', 'Album', ['Compilation']),
    rel('r7', 'g6', 'Someday', '2027'),
    rel('r8', 'g7', 'Live Thing', '2026-12-20', 'Album', ['Live']),
  ] };
  const r = up.pickReleases(json, { today: '2026-12-02', from: '2026-11-11' });
  assert.deepStrictEqual(r.map((x) => x.title), ['Next Single', 'Live Thing', 'Far Album', 'Someday', 'Just Out']);
  assert.strictEqual(r.find((x) => x.title === 'Far Album').date, '2027-02-14');
  assert.strictEqual(r.find((x) => x.title === 'Just Out').out, true);
  assert.strictEqual(r.find((x) => x.title === 'Live Thing').kind, 'Album · Live');
  assert.match(r[0].cover, /release-group\/g2\/front-250$/);
});
test('this month without a day is not out yet', () => {
  const r = up.pickReleases({ releases: [{ id: 'r', title: 'T', date: '2026-12', 'release-group': { id: 'g' } }] }, { today: '2026-12-02', from: '2026-11-11' });
  assert.strictEqual(r[0].out, false);
});
test('watch news: announced once, out once', () => {
  const a = { rg: 'g1', out: false }, b = { rg: 'g2', out: true };
  let s = new Set();
  let r = up.watchNews([a, b], s);
  assert.deepStrictEqual(r.news.map((x) => x.kind), ['announced', 'out']);
  r = up.watchNews([a, b], r.seen);
  assert.strictEqual(r.news.length, 0);
  r = up.watchNews([{ ...a, out: true }], r.seen);
  assert.deepStrictEqual(r.news.map((x) => x.kind), ['out']);
});
test('when', () => {
  assert.strictEqual(up.when('2026-12-03', '2026-12-02'), 'tomorrow');
  assert.strictEqual(up.when('2026-12-12', '2026-12-02'), 'in 10 days');
  assert.strictEqual(up.when('2026-12-02', '2026-12-02'), 'out today');
  assert.strictEqual(up.when('2027-03', '2026-12-02'), 'March 2027');
  assert.strictEqual(up.when('2027-05-09', '2026-12-02'), 'May 9, 2027');
  assert.strictEqual(up.when('2026-11-28', '2026-12-02'), 'out 4 days ago');
});
