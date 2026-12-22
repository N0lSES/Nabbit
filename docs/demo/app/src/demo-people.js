window.DemoLib = {};
window.DemoLib.hopped = (() => { const module = { exports: {} }; 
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

return module.exports; })();
window.DemoLib.charts = (() => { const module = { exports: {} }; const require = () => window.DemoLib.hopped;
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

return module.exports; })();
// The interface demo's friends (made up), and a listening history for Hopped and the Charts, counted by
// Nabbit's own rules (lib/player/hopped.js and charts.js: window.DemoLib). Used by demo.js.
window.DemoPeople = ({ wait, listen }) => {
  const copy = (x) => JSON.parse(JSON.stringify(x));
  const now = Date.now(), DAY = 864e5, MIN = 6e4;

  // ---------- Friends ----------
  const friend = (id, name, online, lite, full, seen) => ({ id, name, online, since: full.since + 20 * DAY, seen: seen || now, unread: 0, lite: { join: true, req: true, ...lite }, full: { ...lite, ...full } });
  const friends = [
    friend('ada', 'Ada', true, { lv: 24, s: 'playing', t: 'Lighthouse Keeper', a: 'Glass Harbor', al: 'Tidewater', pos: 96, len: 288 }, { since: now - 210 * DAY, stats: { albums: 412, songs: 5230, bytes: 1.62e11, secs: 1.31e6 }, top: [{ n: 'Glass Harbor', plays: 61 }, { n: 'Neon Tide', plays: 38 }, { n: 'Studio B', plays: 22 }], playlists: [{ id: 'a1', name: 'Night bus', count: 48, collab: true }, { id: 'a2', name: 'Slow mornings', count: 31 }] }),
    friend('juno', 'Juno', true, { lv: 11, s: 'paused', t: 'Low Orbit', a: 'Hollow Arcade', al: 'Lantern Season', pos: 201, len: 294 }, { since: now - 65 * DAY, stats: { albums: 96, songs: 1204, bytes: 3.1e10, secs: 2.9e5 }, top: [{ n: 'Hollow Arcade', plays: 44 }, { n: 'Moth Radio', plays: 17 }], playlists: [{ id: 'j1', name: 'Boss fight', count: 27, collab: true }] }),
    friend('theo', 'Theo', false, { lv: 37 }, { since: now - 390 * DAY, stats: { albums: 1190, songs: 14870, bytes: 6.4e11, secs: 4.4e6 }, top: [{ n: 'Studio B', plays: 80 }], playlists: [] }, now - 5 * 36e5),
  ];
  friends[1].unread = 1;
  let n = 0, sheet = ''; // (sheet: your Nabbit, drawn by src/bot-look.js; the friends wear the same)
  const msg = (ago, me, d) => ({ id: `m${++n}`, at: now - ago * MIN, me, st: 'sent', re: {}, ...d });
  const chats = {
    ada: [msg(64, false, { text: 'have you heard the new Glass Harbor?' }), msg(62, true, { text: 'not yet, is it good' }), msg(61, false, { song: { t: 'Lighthouse Keeper', a: 'Glass Harbor', al: 'Tidewater' }, text: 'start here' }), msg(48, true, { emote: '🔥' })],
    juno: [msg(12, false, { text: 'join me later? doing a whole Hollow Arcade run' })], theo: [],
  };
  chats.ada[2].re = { me: '❤️' };
  const view = () => copy({ on: true, me: { code: 'DEMO-NABBIT' }, friends: friends.map((f) => ({ ...f, sheet })), incoming: [], outgoing: [], show: { hidden: [] } });
  const demoOnly = async () => ({ error: 'That works in Nabbit itself, not in the demo.' });

  // ---------- A year of listening ----------
  const SONGS = [['Studio B', 'Night Drive', '03', 'Neon Static', 290, 9], ['Hollow Arcade', 'Paper Planes', '02', 'Static Bloom', 187, 8], ['Glass Harbor', 'Tidewater', '02', 'Lighthouse Keeper', 288, 6], ['Hollow Arcade', 'Lantern Season', '03', 'Low Orbit', 294, 6], ['Studio B', 'Night Drive', '02', 'Overpass', 253, 5],
    ['Glass Harbor', 'Tidewater', '01', 'Low Tide', 251, 4], ['Hollow Arcade', 'Paper Planes', '03', 'Afterglow', 224, 4], ['Glass Harbor', 'Tidewater', '06', 'High Tide', 286, 3], ['Hollow Arcade', 'Lantern Season', '07', 'Driftwood', 292, 3], ['Studio B', 'Night Drive', '05', 'Outro (Morning)', 214, 2]];
  const GENRES = { 'Studio B': 'Synthwave', 'Hollow Arcade': 'Indie Rock', 'Glass Harbor': 'Ambient' };
  const bag = SONGS.flatMap((s) => Array(s[5]).fill(s));
  const yearNow = new Date().getFullYear();
  const history = (year) => {
    if (year > yearNow || year < yearNow - 1) return [];
    let x = year * 7919;
    const rnd = () => { x = (x * 1103515245 + 12345) % 2147483648; return x / 2147483648; };
    const out = [];
    for (let d = new Date(year, 0, 1); d.getFullYear() === year && d.getTime() < now; d = new Date(year, d.getMonth(), d.getDate() + 1)) {
      if (rnd() < 0.12) continue;
      for (let i = Math.floor(3 + rnd() * 14); i > 0; i--) {
        const [artist, album, nr, title, s] = bag[Math.floor(rnd() * bag.length)];
        const t = d.getTime() + (17 + rnd() * 6.5) * 36e5;
        if (t < now) out.push({ t, s, title, artist, album, genre: GENRES[artist], src: 'local', key: `p:C:\\Users\\you\\Music\\${artist}\\${album}\\${nr} ${title}.flac` });
      }
    }
    return out;
  };
  const Hopped = window.DemoLib && window.DemoLib.hopped, Charts = window.DemoLib && window.DemoLib.charts;

  return {
    friendsGet: async () => view(), friendsProfile: async (id) => { await wait(200); return copy(friends.find((f) => f.id === id).full); }, onFriends: listen('friends'), onFriendsChat: listen('friends-chat'),
    dbotLook: async (o) => { sheet = (o && o.sheet) || ''; return true; }, friendsShow: async () => view(),
    friendsMe: async () => ({ name: 'You', sheet, code: 'DEMO-NABBIT', lv: 18, s: 'playing', join: true, req: true, since: now - 300 * DAY, stats: { albums: 5, songs: 30, bytes: 9e8, secs: 7.4e5 }, top: [{ n: 'Studio B', plays: 34 }, { n: 'Hollow Arcade', plays: 29 }], playlists: [{ id: 'y1', name: 'Late Night Drive', count: 12 }] }),
    friendsChatGet: async (id) => { const f = friends.find((x) => x.id === id); f.unread = 0; return { msgs: copy(chats[id] || []), max: 500 }; },
    friendsChatSend: async (id, d) => { const m = msg(0, true, d); m.at = Date.now(); chats[id].push(m); return { msg: copy(m), queued: !friends.find((f) => f.id === id).online }; },
    friendsChatReact: async (id, mid, e) => { const m = chats[id].find((x) => x.id === mid); if (m) { if (e) m.re.me = e; else delete m.re.me; } return {}; }, friendsChatClear: async (id) => { chats[id] = []; return true; },
    friendsAdd: demoOnly, friendsJoin: demoOnly, friendsRequest: demoOnly, friendsPlPlay: demoOnly, friendsPlAdd: demoOnly, friendsCandidates: async () => [],
    friendsRemove: async (id) => { const i = friends.findIndex((f) => f.id === id); if (i >= 0) friends.splice(i, 1); return view(); }, friendsAnswer: async () => view(),
    histYears: async () => [yearNow, yearNow - 1], histRecap: async (year) => Hopped.recap(history(Number(year)), { year: Number(year) }),
    histCharts: async (year, month = null) => { const p = Charts.previous(year, month); return Charts.chart(Charts.inMonth(history(year), month), Charts.inMonth(history(p.year), p.month), { year, month }); },
  };
};
