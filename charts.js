// Charts (Player → Nabbit Home → Charts): your top songs, artists and albums for a month or a year,
// with how each moved since the period before (up, down, new). From your Nabbit history or Last.fm.
const hopped = require('./hopped');

/** The period before: the month before (December of last year for January), or the year before. */
function previous(year, month) { return month == null ? { year: year - 1, month: null } : month === 0 ? { year: year - 1, month: 11 } : { year, month: month - 1 }; }
/** Entries in a month (0–11) of their year, by this PC's clock; month null: all of them. */
function inMonth(entries, month) { return month == null ? entries : entries.filter((e) => e && new Date(e.t).getMonth() === month); }
const songKey = (s) => `${String(hopped.firstArtist(s.artist) || '').toLowerCase()}|${String(s.title || '').toLowerCase()}`;
const albumKey = (a) => `${String(a.artist || '').toLowerCase()}|${String(a.title || '').toLowerCase()}`;
const artistKey = (a) => String(a.name || '').toLowerCase();

/**
 * entries / before: the period's plays and the period before's (Hopped's entries). →
 * { year, month, plays, minutes, songs: [...{ rank, move: number|'new' }], artists: [...], albums: [...] }.
 * move: places up (+) or down (−) since the period before; 'new' when it wasn't in that chart.
 */
function chart(entries, before, { year, month = null, n = 25 } = {}) {
  const r = hopped.recap(entries, { year, n });
  const p = hopped.recap(before || [], { year, n: 200 });
  const ranks = (list, key) => new Map(list.map((x, i) => [key(x), i + 1]));
  const ps = ranks(p.topSongs, songKey), pa = ranks(p.topArtists, artistKey), pb = ranks(p.topAlbums, albumKey);
  const mark = (list, prev, key) => list.map((x, i) => { const was = prev.get(key(x)); return { ...x, rank: i + 1, move: was ? was - (i + 1) : 'new' }; });
  return {
    year, month, plays: r.plays, minutes: r.minutes,
    songs: mark(r.topSongs, ps, songKey), artists: mark(r.topArtists, pa, artistKey), albums: mark(r.topAlbums, pb, albumKey),
  };
}

module.exports = { chart, previous, inMonth };
