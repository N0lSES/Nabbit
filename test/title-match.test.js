// Is this file that film or show (lib/video/title-match.js)? And a film's name from its file or its folder.
const test = require('node:test');
const assert = require('node:assert');
const T = require('../lib/video/title-match.js');
const { movieOf } = require('../lib/video/video-player.js');

test('titles: the same one however it\'s written', () => {
  for (const [a, b] of [['Rocky II', 'Rocky 2'], ['Amélie', 'Amelie'], ['Spider-Man: No Way Home', 'Spider Man No Way Home'], ['The Lord of the Rings', 'Lord of the Rings'], ['Fast & Furious', 'Fast and Furious'], ['Ocean’s Eleven', 'Oceans Eleven'], ['Dune: Part Two', 'Dune Part II'], ['千と千尋の神隠し', '千と千尋の神隠し']]) assert.strictEqual(T.norm(a), T.norm(b), `${a} / ${b}`);
  for (const [a, b] of [['千と千尋の神隠し', '七人の侍'], ['Rocky', 'Rocky II'], ['V for Vendetta', '5 for Vendetta'], ['The I in Me', 'The 1 in Me']]) assert.notStrictEqual(T.norm(a), T.norm(b), `${a} / ${b}`);
  assert.ok(T.norm('The') && T.norm('It'), 'a title that\'s only an article is still one');
});

test('titles: found by name and year; the exact name first; a missing subtitle only in the same year', () => {
  const ix = T.index([{ title: 'Dune', year: 2021, f: 1 }, { title: 'Dune', year: 1984, f: 2 }, { title: 'Mission Impossible - Fallout', year: 2018, f: 3 }, { title: 'The Office (US)', f: 4 }, { title: 'It', year: 2017, f: 5 }, { title: '七人の侍', year: 1954, f: 6 }]);
  const f = (n, y) => (T.find(ix, n, y) || {}).f;
  assert.deepStrictEqual([f('Dune', 1984), f('Dune', 2021), f('Dune: Part One', 2021), f('Dune: Part Two', 2024)], [2, 1, 1, undefined]);
  assert.strictEqual(f('Mission: Impossible – Fallout', 2018), 3);
  assert.strictEqual(f('The Office', 2005), 4);
  assert.strictEqual(f(['Seven Samurai', '七人の侍'], 1954), 6, 'by its original title');
  assert.strictEqual(f('It Comes at Night', 2017), undefined, 'a short name isn\'t stretched');
  assert.strictEqual(f('Something Else', 1954), undefined);
});

test('films: named by their folder when the file isn\'t', () => {
  assert.deepStrictEqual(movieOf('D:\\Films\\Exit 47 (2025)\\exit.47.mkv'), { title: 'Exit 47', year: 2025 });
  assert.deepStrictEqual(movieOf('D:\\Films\\Exit 47 (2025) [1080p]\\Exit 47.mkv'), { title: 'Exit 47', year: 2025 });
  assert.strictEqual(movieOf('D:\\Films\\Exit 47 (2025)\\exit 47 trailer.mkv'), null);
  assert.strictEqual(movieOf('D:\\Films\\Exit 47 (2025)\\Interview.mkv'), null);
  assert.strictEqual(movieOf('D:\\Holiday (2019)\\beach.mp4'), null);
});
