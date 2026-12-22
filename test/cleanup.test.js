const test = require('node:test');
const assert = require('node:assert');
const C = require('../lib/system/cleanup');

const T = (path, o) => ({ path, title: 'Neon Static', artist: 'Studio B', album: 'Night Drive', duration: 273, ext: 'mp3', codec: 'MP3', kbps: 320, hasCover: true, size: 10, ...o });

test('cleanup: copies of a song, best first', () => {
  const tracks = [
    T('a.mp3', { kbps: 192 }),
    T('b.flac', { ext: 'flac', codec: 'FLAC', bits: 24, rate: 96000, kbps: 2500 }),
    T('c.mp3', { title: 'Neon Static (2019 Remaster)', artist: 'Studio B feat. Guest', duration: 275 }),
    T('d.mp3', { duration: 410 }), // the extended mix: not a copy
    T('e.mp3', { title: 'Overpass' }),
    T('v.mp4', { hasVideo: true }),
  ];
  const g = C.findDupes(tracks, { 'a.mp3': { loved: true } });
  assert.equal(g.length, 1);
  assert.deepStrictEqual(g[0].files.map((f) => f.path), ['b.flac', 'c.mp3', 'a.mp3']);
  assert.equal(g[0].files[0].best, true);
  assert.equal(g[0].files[0].qualityText, 'FLAC · 24-bit · 96 kHz');
  assert.equal(g[0].files[1].qualityText, 'MP3 · 320 kbps');
});

test('cleanup: missing details, playlists moved to the kept copy, tag writing', () => {
  const m = C.missing([T('a', { artist: '' }), T('b', { album: ' ', hasCover: false }), T('c', {})]);
  assert.deepStrictEqual(m, { noArtist: ['a'], noAlbum: ['b'], noCover: ['b'] });
  const pls = C.repointPlaylists([{ id: 1, items: ['x', 'gone1', 'keep', 'gone2'] }, { id: 2, items: ['y'] }], ['gone1', 'gone2'], 'keep');
  assert.deepStrictEqual(pls[0].items, ['x', 'keep']);
  assert.deepStrictEqual(pls[1].items, ['y']);
  const a = C.tagArgs('in.flac', 'out.flac', { title: 'New\nTitle', year: 'soon', track: '3/12', genre: null });
  assert.ok(a.includes('title=New Title'));
  assert.ok(!a.some((x) => /^date=/.test(x)));
  assert.ok(a.includes('track=3/12'));
  assert.ok(a.includes('genre='));
  assert.ok(!a.some((x) => /^artist=/.test(x)));
  assert.equal(a[a.length - 1], 'out.flac');
});
