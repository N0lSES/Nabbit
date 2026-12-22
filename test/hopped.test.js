const test = require('node:test');
const assert = require('node:assert');
const H = require('../lib/player/hopped');

const at = (iso) => Date.parse(iso);
const E = (iso, s, title, artist, extra = {}) => ({ t: at(iso), s, title, artist, album: extra.album || '', genre: extra.genre || '', key: extra.key || `p:C:\\${title}.flac`, src: extra.src || 'local', thumb: extra.thumb || '' });

test('hopped: the year in numbers', () => {
  const list = [
    E('2026-01-03T23:30:00Z', 200, 'Neon Static', 'Studio B', { album: 'Night Drive', genre: 'Synthwave' }),
    E('2026-01-04T23:10:00Z', 200, 'Neon Static', 'Studio B, Guest', { album: 'Night Drive', genre: 'Synthwave' }),
    E('2026-01-05T22:40:00Z', 180, 'Overpass', 'Studio B', { album: 'Night Drive' }),
    E('2026-03-10T09:00:00Z', 240, 'Static Bloom', 'Hollow Arcade', { src: 'youtube', key: 'u:https://music.youtube.com/watch?v=abcdefghijk', thumb: 'https://x/y.jpg' }),
    { t: 'bad', s: 10, key: 'x' },
  ];
  const r = H.recap(list, { year: 2026, before: new Set(['hollow arcade']), now: at('2026-06-01T00:00:00Z'), tzOffsetMin: 0 });
  assert.equal(r.plays, 4);
  assert.equal(r.minutes, Math.round(820 / 60));
  assert.equal(r.songs, 3);
  assert.equal(r.artists, 2);
  assert.equal(r.newArtists, 1);
  assert.equal(r.soFar, true);
  assert.equal(r.topSongs[0].title, 'Neon Static');
  assert.equal(r.topSongs[0].plays, 2);
  assert.equal(r.topArtists[0].name, 'Studio B');
  assert.equal(r.topArtists[0].songs, 2);
  assert.equal(r.topAlbums[0].title, 'Night Drive');
  assert.equal(r.topGenres[0].name, 'Synthwave');
  assert.equal(r.months[0], Math.round(580 / 60));
  assert.equal(r.streak.days, 3);
  assert.equal(r.streak.from, '2026-01-03');
  assert.equal(r.first.title, 'Neon Static');
  assert.equal(r.sources.youtube, 4);
  assert.equal(r.busiestDay.date, '2026-03-10');
});

test('hopped: nothing played, and who you are', () => {
  const r = H.recap([], { year: 2025, now: at('2026-02-01T00:00:00Z') });
  assert.equal(r.plays, 0);
  assert.equal(r.soFar, false);
  const night = new Array(24).fill(0); night[23] = 50; night[1] = 30; night[14] = 10;
  assert.equal(H.persona(night).name, 'Night owl');
  assert.equal(H.persona(new Array(24).fill(0)), null);
  assert.equal(H.persona(new Array(24).fill(5)).name, 'All-day hopper');
  assert.equal(H.firstArtist('Studio B feat. Guest'), 'Studio B');
  assert.equal(H.clean({ t: 1, s: 0, key: 'x' }), null);
  assert.equal(H.clean({ t: 1, s: 40, key: 'x', thumb: 'file:///c.jpg' }).thumb, '');
});
