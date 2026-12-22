const test = require('node:test');
const assert = require('node:assert');
const C = require('../lib/player/charts');

const at = (y, m, d = 5) => new Date(y, m, d, 12).getTime();
const play = (t, artist, title, album = 'LP') => ({ t, s: 200, title, artist, album, key: `${artist}|${title}`, src: 'local' });

test('charts: top songs, artists and albums for a month, with how they moved', () => {
  const oct = [play(at(2026, 9), 'A', 'One'), play(at(2026, 9), 'B', 'Two'), play(at(2026, 9), 'B', 'Two')];
  const nov = [play(at(2026, 10), 'A', 'One'), play(at(2026, 10), 'A', 'One'), play(at(2026, 10), 'A', 'One'), play(at(2026, 10), 'B', 'Two'), play(at(2026, 10), 'C', 'Three')];
  const all = [...oct, ...nov];
  const c = C.chart(C.inMonth(all, 10), C.inMonth(all, 9), { year: 2026, month: 10 });
  assert.deepStrictEqual(c.songs.map((s) => [s.title, s.rank, s.move]), [['One', 1, 1], ['Two', 2, -1], ['Three', 3, 'new']]);
  assert.deepStrictEqual(c.artists.map((a) => [a.name, a.move]), [['A', 1], ['B', -1], ['C', 'new']]);
  assert.strictEqual(c.plays, 5);
  assert.strictEqual(c.albums.length, 3);
});

test('charts: the period before', () => {
  assert.deepStrictEqual(C.previous(2026, 0), { year: 2025, month: 11 });
  assert.deepStrictEqual(C.previous(2026, 5), { year: 2026, month: 4 });
  assert.deepStrictEqual(C.previous(2026, null), { year: 2025, month: null });
  assert.strictEqual(C.inMonth([{ t: at(2026, 3) }, { t: at(2026, 4) }], 3).length, 1);
});
