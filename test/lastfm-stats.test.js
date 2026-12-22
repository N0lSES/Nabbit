const test = require('node:test');
const assert = require('node:assert');
const L = require('../lib/services/lastfm-stats');

const page = (rows, p = 1, pages = 1) => ({ recenttracks: { '@attr': { page: String(p), totalPages: String(pages), total: String(rows.length) }, track: rows } });
const row = (t, artist, name, album = '', img = '') => ({ name, artist: { '#text': artist }, album: { '#text': album }, date: { uts: String(t) }, image: [{ '#text': img }] });

test('last.fm stats: pages into the store', () => {
  const r = L.parseRecent(page([{ name: 'Now', artist: { '#text': 'X' }, '@attr': { nowplaying: 'true' } }, row(100, 'Studio B', 'Neon Static', 'Night Drive', 'https://lastfm/i/2a96cbd8b46e442fc41c2b86b821562f.png'), row(50, 'Studio B', 'Overpass', 'Night Drive', 'https://lastfm/i/real.jpg')], 1, 3));
  assert.equal(r.rows.length, 2);
  assert.equal(r.rows[0].image, '');
  assert.equal(r.pages, 3);
  const st = L.emptyStore('me');
  assert.equal(L.addRows(st, r.rows), 2);
  assert.equal(L.addRows(st, r.rows), 0); // the same scrobbles again
  assert.equal(st.oldest, 50);
  assert.equal(st.newest, 100);
  const saved = JSON.parse(JSON.stringify(L.toSave(st)));
  assert.equal(saved._maps, undefined);
  assert.throws(() => L.parseRecent({ error: 6, message: 'User not found' }), /User not found/);
});

test('last.fm stats: the numbers', () => {
  const st = L.emptyStore('me');
  const D = 86400;
  const base = Date.UTC(2025, 0, 6, 12) / 1000; // a Monday, noon
  const rows = [];
  // Three days in a row of Studio B, then a fourth day with Glass Harbor twice.
  for (let d = 0; d < 3; d++) for (let i = 0; i < 3; i++) rows.push({ t: base + d * D + i * 200, artist: 'Studio B', track: i === 0 ? 'Neon Static' : 'Overpass', album: 'Night Drive', image: '' });
  rows.push({ t: base + 5 * D, artist: 'Glass Harbor', track: 'High Tide', album: 'Glass Harbor', image: '' }, { t: base + 5 * D + 100, artist: 'Glass Harbor', track: 'High Tide', album: '', image: '' });
  L.addRows(st, rows);
  const s = L.stats(st, { now: Date.UTC(2026, 5, 1) });
  assert.equal(s.scrobbles, 11);
  assert.equal(s.artists, 2);
  assert.equal(s.topArtists[0].name, 'Studio B');
  assert.equal(s.topTracks[0].name, 'Overpass');
  assert.equal(s.topAlbums[0].name, 'Night Drive');
  assert.equal(s.dayStreak.days, 3);
  assert.equal(s.eddington, 3); // 3 days with 3 or more
  assert.equal(s.bestDay.plays, 3);
  assert.equal(s.artistStreak.plays, 9);
  assert.equal(s.trackStreak.plays, 2);
  assert.equal(s.sessions.count, 4);
  assert.equal(s.discoveries.length, 1);
  assert.equal(s.punchcard.flat().reduce((a, b) => a + b, 0), 11);
  const y = L.stats(st, { from: Date.UTC(2025, 0, 10), to: Date.UTC(2025, 0, 20), now: Date.UTC(2026, 5, 1) });
  assert.equal(y.scrobbles, 2);
  assert.equal(y.discoveries.length, 0); // only 2 plays
  assert.deepStrictEqual(L.years(st), [2025]);
  const h = L.hoppedEntries(st, 2025, (a, t) => (t === 'High Tide' ? 300 : 0));
  assert.equal(h.length, 11);
  assert.equal(h.find((e) => e.title === 'High Tide').s, 300);
  assert.equal(h[0].s, 210);
  assert.equal(L.stats(st, { from: Date.UTC(2030, 0, 1) }).empty, true);
});

test('last.fm stats: top artists since a time, from what\'s kept', () => {
  const S = require('../lib/services/lastfm-stats'), st = S.emptyStore('me');
  S.addRows(st, [[100, 'A'], [200, 'B'], [300, 'B'], [400, 'A'], [500, 'A']].map(([t, artist]) => ({ t, artist, track: 'x', album: '', image: '' })));
  assert.deepStrictEqual(S.topArtists(st).map((a) => [a.name, a.plays]), [['A', 3], ['B', 2]]);
  assert.deepStrictEqual(S.topArtists(st, 300000).map((a) => [a.name, a.plays]), [['A', 2], ['B', 1]]);
});
