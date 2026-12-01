// Hopped {year} (Player → Nabbit Home): your year in music, from what you played in Nabbit.
// main.js keeps the history (<userData>/history/<year>.jsonl, a line per song you listened to for 30
// seconds or more); this works out the recap from it. Pure: no Electron, no files.

const DAY = 86400000;
// The first artist of "A, B & C feat. D".
const firstArtist = (s) => String(s || '').split(/\s*(?:,|;|&|\+| x | feat\.?| ft\.?| featuring | with )\s*/i)[0].trim();
const SOURCES = ['local', 'youtube', 'soundcloud', 'server', 'lastfm'];

/** One history line, checked: { t (ms), s (seconds listened), title, artist, album, genre, key, src, thumb, item } or null. */
function clean(e) {
  if (!e || typeof e !== 'object') return null;
  const t = Number(e.t), s = Number(e.s);
  if (!Number.isFinite(t) || !Number.isFinite(s) || s < 1 || s > 6 * 3600) return null;
  const str = (v, n = 300) => (typeof v === 'string' ? v.slice(0, n) : '');
  const key = str(e.key, 2000);
  if (!key) return null;
  return {
    t, s: Math.round(s), title: str(e.title) || 'Untitled', artist: str(e.artist), album: str(e.album), genre: str(e.genre, 80), key,
    src: SOURCES.includes(e.src) ? e.src : 'local', thumb: typeof e.thumb === 'string' && /^(https:|nbcover:)/.test(e.thumb) ? e.thumb.slice(0, 2000) : '',
    seeded: !!e.seeded,
  };
}

/**
 * The recap for a year: entries (that year's lines), before (artist names heard in earlier years, lower
 * case), now (ms; the year so far when it's this year).
 */
function recap(entries, { year, before = new Set(), now = Date.now(), tzOffsetMin = null, n = null } = {}) {
  const list = (entries || []).map(clean).filter(Boolean).sort((a, b) => a.t - b.t);
  // The listener's clock: a Date whose UTC fields read as local time (this PC's zone, or the offset given).
  const off = (t) => (tzOffsetMin == null ? new Date(t).getTimezoneOffset() : tzOffsetMin);
  const local = (t) => new Date(t - off(t) * 60000);
  const out = {
    year, soFar: new Date(now).getFullYear() === year, minutes: 0, plays: list.length, songs: 0, artists: 0, newArtists: 0,
    topSongs: [], topArtists: [], topAlbums: [], topGenres: [], months: new Array(12).fill(0), hours: new Array(24).fill(0), weekdays: new Array(7).fill(0),
    busiestDay: null, streak: null, first: null, sources: Object.fromEntries(SOURCES.map((k) => [k, 0])), persona: null, seeded: list.some((e) => e.seeded),
  };
  if (!list.length) return out;
  const songs = new Map(), artists = new Map(), albums = new Map(), genres = new Map(), days = new Map();
  for (const e of list) {
    const m = e.s / 60;
    out.minutes += m;
    const d = local(e.t);
    out.months[d.getUTCMonth()] += m;
    if (!e.seeded) { out.hours[d.getUTCHours()] += m; out.weekdays[d.getUTCDay()] += m; }
    out.sources[e.src] += m;
    const dayKey = Math.floor((e.t - off(e.t) * 60000) / DAY);
    days.set(dayKey, (days.get(dayKey) || 0) + m);
    const s = songs.get(e.key) || { key: e.key, title: e.title, artist: e.artist, album: e.album, thumb: e.thumb, src: e.src, plays: 0, minutes: 0 };
    s.plays++; s.minutes += m; if (!s.thumb && e.thumb) s.thumb = e.thumb;
    songs.set(e.key, s);
    const name = firstArtist(e.artist);
    if (name) {
      const k = name.toLowerCase();
      const a = artists.get(k) || { name, plays: 0, minutes: 0, thumb: '', songs: new Set() };
      a.plays++; a.minutes += m; a.songs.add(e.key); if (!a.thumb && e.thumb) a.thumb = e.thumb;
      artists.set(k, a);
    }
    if (e.album) {
      const k = `${e.album.toLowerCase()}|${name.toLowerCase()}`;
      const al = albums.get(k) || { title: e.album, artist: name, plays: 0, minutes: 0, thumb: '' };
      al.plays++; al.minutes += m; if (!al.thumb && e.thumb) al.thumb = e.thumb;
      albums.set(k, al);
    }
    if (e.genre) { const g = e.genre.trim(); const k = g.toLowerCase(); const x = genres.get(k) || { name: g, minutes: 0 }; x.minutes += m; genres.set(k, x); }
  }
  const top = (map, n, by = 'minutes') => [...map.values()].sort((a, b) => b[by] - a[by] || b.plays - a.plays).slice(0, n);
  out.minutes = Math.round(out.minutes);
  out.songs = songs.size;
  out.artists = artists.size;
  out.newArtists = [...artists.keys()].filter((k) => !before.has(k)).length;
  // (n: how many of each, for the charts; Hopped's own: 25 songs, 10 artists, 5 albums.)
  out.topSongs = top(songs, n || 25, 'plays').map((s) => ({ ...s, minutes: Math.round(s.minutes) }));
  out.topArtists = top(artists, n || 10).map((a) => ({ name: a.name, plays: a.plays, minutes: Math.round(a.minutes), songs: a.songs.size, thumb: a.thumb }));
  out.topAlbums = top(albums, n || 5).map((a) => ({ ...a, minutes: Math.round(a.minutes) }));
  out.topGenres = top(genres, 5).map((g) => ({ name: g.name, minutes: Math.round(g.minutes) }));
  out.months = out.months.map(Math.round);
  out.hours = out.hours.map(Math.round);
  out.weekdays = out.weekdays.map(Math.round);
  for (const k of SOURCES) out.sources[k] = Math.round(out.sources[k]);
  // The busiest day, and the longest run of days in a row with music.
  let best = null;
  for (const [d, m] of days) if (!best || m > best.m) best = { d, m };
  out.busiestDay = { date: new Date(best.d * DAY).toISOString().slice(0, 10), minutes: Math.round(best.m) };
  const sorted = [...days.keys()].sort((a, b) => a - b);
  let run = { len: 1, from: sorted[0] }, longest = { len: 1, from: sorted[0], to: sorted[0] };
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] === sorted[i - 1] + 1) run.len++; else run = { len: 1, from: sorted[i] };
    if (run.len > longest.len) longest = { len: run.len, from: run.from, to: sorted[i] };
  }
  out.streak = { days: longest.len, from: new Date(longest.from * DAY).toISOString().slice(0, 10), to: new Date(longest.to * DAY).toISOString().slice(0, 10) };
  out.daysWithMusic = days.size;
  const f = list.find((e) => !e.seeded) || list[0];
  out.first = { title: f.title, artist: f.artist, key: f.key, date: local(f.t).toISOString().slice(0, 10), thumb: f.thumb };
  out.persona = persona(out.hours);
  return out;
}

/** When you listen most → a name for it (null without enough timed plays). */
function persona(hours) {
  const total = hours.reduce((a, b) => a + b, 0);
  if (total < 30) return null;
  const part = (from, to) => { let n = 0; for (let h = from; h !== to; h = (h + 1) % 24) n += hours[h]; return n / total; };
  const parts = [
    { name: 'Night owl', note: 'Most of your listening was after 10 pm.', v: part(22, 4) },
    { name: 'Early bird', note: 'You start your days with music: most of it before noon.', v: part(5, 12) },
    { name: 'Afternoon hopper', note: 'Your music peaks in the afternoon.', v: part(12, 17) },
    { name: 'Evening listener', note: 'Evenings are when the music comes on.', v: part(17, 22) },
  ];
  const top = parts.sort((a, b) => b.v - a.v)[0];
  if (top.v < 0.33) return { name: 'All-day hopper', note: 'Music all day long, no favourite time.' };
  return { name: top.name, note: top.note };
}

module.exports = { recap, clean, persona, firstArtist, SOURCES };
