'use strict';
const test = require('node:test');
const assert = require('node:assert');
const S = require('../lib/services/lastfm-sync');
const lfs = require('../lib/services/lastfm-stats');

test('last.fm sync: songs match written loosely', () => {
  const k = S.songKey('Daft Punk', 'Get Lucky');
  assert.strictEqual(S.songKey('daft punk', 'Get Lucky (feat. Pharrell Williams)'), k);
  assert.strictEqual(S.songKey('Daft Punk, Pharrell Williams', 'Get Lucky'), k);
  assert.strictEqual(S.songKey('Daft Punk feat. Pharrell', 'Get Lucky - Radio Edit'), k);
  assert.strictEqual(S.songKey('Beyoncé', 'Halo'), S.songKey('Beyonce', 'HALO'));
  assert.strictEqual(S.songKey('The Beatles', 'Let It Be - Remastered 2009'), S.songKey('The Beatles', 'Let It Be'));
  assert.strictEqual(S.songKey('Simon & Garfunkel', 'Mrs. Robinson'), S.songKey('Simon & Garfunkel', 'Mrs Robinson'));
  assert.notStrictEqual(S.songKey('Daft Punk', 'Get Lucky'), S.songKey('Daft Punk', 'Lose Yourself to Dance'));
  assert.strictEqual(S.songKey('', 'x'), '');
});

test('last.fm sync: loved tracks page', () => {
  const r = S.parseLoved({ lovedtracks: { track: [{ name: 'Halo', artist: { name: 'Beyoncé' }, date: { uts: '1700000000' } }, { name: '', artist: { name: 'x' } }], '@attr': { page: '1', totalPages: '3' } } });
  assert.deepStrictEqual(r.rows, [{ artist: 'Beyoncé', title: 'Halo', at: 1700000000000 }]);
  assert.strictEqual(r.pages, 3);
  assert.throws(() => S.parseLoved({ error: 6, message: 'No user' }), /No user/);
});

test('last.fm sync: loves both ways', () => {
  const lib = [
    { path: 'a', artist: 'A', title: 'One', loved: false }, // loved on Last.fm → loved here
    { path: 'b', artist: 'B', title: 'Two', loved: true }, // loved here only, new → sent
    { path: 'c', artist: 'C', title: 'Three', loved: true }, // was loved there, un-loved there → un-loved here
    { path: 'd', artist: 'D', title: 'Four', loved: true }, // loved both: nothing
    { path: 'e', artist: 'B', title: 'Two', loved: true }, // a second copy: sent once
  ];
  const k = (a, t) => S.songKey(a, t);
  const p = S.planLoves({ lib, lastfm: [k('A', 'One'), k('D', 'Four')], before: [k('C', 'Three'), k('D', 'Four')] });
  assert.deepStrictEqual(p.love, ['a']);
  assert.deepStrictEqual(p.unlove, ['c']);
  assert.deepStrictEqual(p.send.map((x) => x.title), ['Two']);
  assert.ok(p.known.includes(k('B', 'Two')) && p.known.includes(k('A', 'One')));
  // The first time (nothing remembered): loved here only is sent, never un-loved.
  const first = S.planLoves({ lib, lastfm: [] });
  assert.deepStrictEqual(first.unlove, []);
  assert.deepStrictEqual(first.send.map((x) => x.title), ['Two', 'Three', 'Four']);
});

test('last.fm sync: plays per song from the scrobble history', () => {
  const st = lfs.emptyStore('me');
  lfs.addRows(st, [
    { t: 100, artist: 'Daft Punk', album: '', track: 'Get Lucky', image: '' },
    { t: 200, artist: 'Daft Punk', album: '', track: 'Get Lucky (feat. Pharrell Williams)', image: '' },
    { t: 300, artist: 'Other', album: '', track: 'Song', image: '' },
  ]);
  const ix = S.playIndex(st);
  assert.deepStrictEqual(ix.get(S.songKey('Daft Punk', 'Get Lucky')), { n: 2, last: 200000 });
  assert.strictEqual(ix.get(S.songKey('Other', 'Song')).n, 1);
});

test('topSongs: most played first, songs written loosely counted together, some left out', () => {
  const st = { tracks: ['A\u0001One', 'B\u0001Two', 'a\u0001one (feat. X)'], albums: ['A\u0001Alb'], images: ['https://i/x.jpg'],
    rows: [[1, 0, 0, 0, 0], [2, 0, -1, 1, -1], [3, 0, -1, 2, -1], [4, 0, -1, 1, -1], [5, 0, -1, 1, -1]] };
  const top = S.topSongs(st, 10);
  assert.deepEqual(top.map((x) => [x.title, x.n]), [['Two', 3], ['One', 2]]);
  assert.equal(top[1].album, 'Alb');
  assert.equal(top[1].image, 'https://i/x.jpg');
  assert.deepEqual(S.topSongs(st, 10, (k) => k.startsWith('b')).map((x) => x.title), ['One']);
  assert.equal(S.topSongs(st, 1).length, 1);
});
