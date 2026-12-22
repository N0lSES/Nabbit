// Last.fm stats (Player → Last.fm stats) and Hopped from Last.fm: your whole scrobble history, kept on
// this PC (main.js fetches it with user.getRecentTracks), worked out into charts, lists and records.
// Ideas after lastfm-stats-web (MIT); written fresh for Nabbit. Pure: no Electron, no files.

const DAY = 86400000;
const PLACEHOLDER = /2a96cbd8b46e442fc41c2b86b821562f/;

// ---------- The history, compact: string tables and parallel arrays ----------
/** An empty store for a user. */
function emptyStore(user) { return { v: 1, user, artists: [], albums: [], tracks: [], images: [], rows: [], newest: 0, oldest: 0, done: false, total: 0 }; }
/** user.getRecentTracks page → [{ t (seconds), artist, album, track, image }] (the "now playing" row left out). */
function parseRecent(json) {
  const r = json && json.recenttracks;
  if (!r) throw new Error((json && json.message) || 'Last.fm sent something unexpected.');
  const list = Array.isArray(r.track) ? r.track : r.track ? [r.track] : [];
  const out = [];
  for (const x of list) {
    if (!x || (x['@attr'] && x['@attr'].nowplaying)) continue;
    const t = Number(x.date && x.date.uts);
    if (!t) continue;
    const artist = (x.artist && (x.artist['#text'] || x.artist.name)) || '';
    const album = (x.album && x.album['#text']) || '';
    const img = (x.image || []).map((i) => i['#text']).filter((u) => /^https:/.test(u || '') && !PLACEHOLDER.test(u)).pop() || '';
    if (!artist || !x.name) continue;
    out.push({ t, artist, album, track: String(x.name), image: img });
  }
  const a = r['@attr'] || {};
  return { rows: out, page: Number(a.page) || 1, pages: Number(a.totalPages) || 1, total: Number(a.total) || 0 };
}
/** Adds scrobbles to the store (oldest first after; the same second + track twice is one). */
function addRows(store, rows) {
  const idx = (table, map, v) => { let i = map.get(v); if (i == null) { i = table.length; table.push(v); map.set(v, i); } return i; };
  const maps = store._maps || (store._maps = {
    artists: new Map(store.artists.map((v, i) => [v, i])), albums: new Map(store.albums.map((v, i) => [v, i])),
    tracks: new Map(store.tracks.map((v, i) => [v, i])), images: new Map(store.images.map((v, i) => [v, i])),
  });
  const seen = store._seen || (store._seen = new Set(store.rows.map((r) => `${r[0]}|${r[3]}`)));
  let added = 0;
  for (const s of rows) {
    const ai = idx(store.artists, maps.artists, s.artist);
    const ti = idx(store.tracks, maps.tracks, `${s.artist}\u0001${s.track}`);
    const k = `${s.t}|${ti}`;
    if (seen.has(k)) continue;
    seen.add(k);
    store.rows.push([s.t, ai, s.album ? idx(store.albums, maps.albums, `${s.artist}\u0001${s.album}`) : -1, ti, s.image ? idx(store.images, maps.images, s.image) : -1]);
    added++;
  }
  store.rows.sort((a, b) => a[0] - b[0]);
  if (store.rows.length) { store.oldest = store.rows[0][0]; store.newest = store.rows[store.rows.length - 1][0]; }
  return added;
}
/** The store as saved (no lookup maps). */
const toSave = (store) => { const { _maps, _seen, ...rest } = store; return rest; };

// ---------- Working it out ----------
const localDay = (ms) => { const d = new Date(ms); return Math.floor((ms - d.getTimezoneOffset() * 60000) / DAY); };
const dayIso = (day) => new Date(day * DAY).toISOString().slice(0, 10);
const monthKey = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const split = (s) => { const i = s.indexOf('\u0001'); return i < 0 ? ['', s] : [s.slice(0, i), s.slice(i + 1)]; };

/**
 * Everything for a range of time ({ from, to } in ms; to excluded; either may be null): numbers, top
 * lists, charts, records, streaks, discoveries and more.
 */
function stats(store, { from = null, to = null, now = Date.now() } = {}) {
  const rows = store.rows;
  const lo = from == null ? 0 : lowerBound(rows, from / 1000), hi = to == null ? rows.length : lowerBound(rows, to / 1000);
  const R = rows.slice(lo, hi);
  const art = store.artists, alb = store.albums, trk = store.tracks, img = store.images;
  const out = { user: store.user, from, to, scrobbles: R.length, since: store.oldest ? store.oldest * 1000 : null, synced: store.newest ? store.newest * 1000 : null };
  if (!R.length) return { ...out, empty: true };
  // When each artist and track was first heard (all of history, so "new" means new to you).
  const firstArtist = new Map(), firstTrack = new Map();
  for (const r of rows) { if (!firstArtist.has(r[1])) firstArtist.set(r[1], r[0]); if (!firstTrack.has(r[3])) firstTrack.set(r[3], r[0]); }

  const cA = new Map(), cAl = new Map(), cT = new Map(), days = new Map(), months = new Map(), punch = Array.from({ length: 7 }, () => new Array(24).fill(0));
  const artistDays = new Map(); // "day|artist" → n
  const pic = new Map(); // artist / album → an image
  for (const r of R) {
    const ms = r[0] * 1000, d = new Date(ms);
    cA.set(r[1], (cA.get(r[1]) || 0) + 1);
    if (r[2] >= 0) cAl.set(r[2], (cAl.get(r[2]) || 0) + 1);
    cT.set(r[3], (cT.get(r[3]) || 0) + 1);
    const day = localDay(ms);
    days.set(day, (days.get(day) || 0) + 1);
    const mk = monthKey(ms);
    months.set(mk, (months.get(mk) || 0) + 1);
    punch[d.getDay()][d.getHours()]++;
    const k = `${day}|${r[1]}`;
    artistDays.set(k, (artistDays.get(k) || 0) + 1);
    if (r[4] >= 0) { if (!pic.has(`a${r[1]}`)) pic.set(`a${r[1]}`, img[r[4]]); if (r[2] >= 0 && !pic.has(`l${r[2]}`)) pic.set(`l${r[2]}`, img[r[4]]); if (!pic.has(`t${r[3]}`)) pic.set(`t${r[3]}`, img[r[4]]); }
  }
  const top = (map, n) => [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
  out.artists = cA.size; out.albums = cAl.size; out.tracks = cT.size; out.days = days.size;
  const spanDays = Math.max(1, Math.round(((to || now) - (from || R[0][0] * 1000)) / DAY));
  out.perDay = Math.round((R.length / spanDays) * 10) / 10;
  out.topArtists = top(cA, 50).map(([i, n]) => ({ name: art[i], plays: n, image: pic.get(`a${i}`) || '' }));
  out.topAlbums = top(cAl, 50).map(([i, n]) => { const [a, b] = split(alb[i]); return { name: b, artist: a, plays: n, image: pic.get(`l${i}`) || '' }; });
  out.topTracks = top(cT, 50).map(([i, n]) => { const [a, b] = split(trk[i]); return { name: b, artist: a, plays: n, image: pic.get(`t${i}`) || '' }; });
  // Per month (or per year over five years), the punchcard, new artists per month.
  const mkeys = [...months.keys()].sort();
  const byYear = mkeys.length > 60;
  const series = new Map();
  for (const k of mkeys) { const key = byYear ? k.slice(0, 4) : k; series.set(key, (series.get(key) || 0) + months.get(k)); }
  out.timeline = { by: byYear ? 'year' : 'month', labels: [...series.keys()], values: [...series.values()] };
  out.punchcard = punch;
  const disc = new Map();
  for (const [ai, t] of firstArtist) { const ms = t * 1000; if ((from != null && ms < from) || (to != null && ms >= to)) continue; const key = byYear ? monthKey(ms).slice(0, 4) : monthKey(ms); disc.set(key, (disc.get(key) || 0) + 1); }
  out.discovery = { labels: out.timeline.labels, values: out.timeline.labels.map((l) => disc.get(l) || 0) };
  // Your artist of each month.
  const perMonth = new Map();
  for (const r of R) { const k = monthKey(r[0] * 1000); if (!perMonth.has(k)) perMonth.set(k, new Map()); const m = perMonth.get(k); m.set(r[1], (m.get(r[1]) || 0) + 1); }
  out.monthArtists = [...perMonth.entries()].sort((a, b) => b[0].localeCompare(a[0])).slice(0, 36).map(([k, m]) => { const [i, n] = top(m, 1)[0]; return { month: k, name: art[i], plays: n, share: Math.round((n / [...m.values()].reduce((x, y) => x + y, 0)) * 100) }; });
  // Records.
  const bestDay = [...days.entries()].sort((a, b) => b[1] - a[1])[0];
  out.bestDay = { date: dayIso(bestDay[0]), plays: bestDay[1] };
  const weeks = new Map();
  for (const [d, n] of days) { const w = d - ((new Date(d * DAY).getUTCDay() + 6) % 7); weeks.set(w, (weeks.get(w) || 0) + n); }
  const bw = [...weeks.entries()].sort((a, b) => b[1] - a[1])[0];
  out.bestWeek = { from: dayIso(bw[0]), plays: bw[1] };
  const bad = [...artistDays.entries()].sort((a, b) => b[1] - a[1])[0];
  out.artistDay = { date: dayIso(Number(bad[0].split('|')[0])), name: art[Number(bad[0].split('|')[1])], plays: bad[1] };
  // Eddington number: E days with at least E scrobbles.
  const dv = [...days.values()].sort((a, b) => b - a);
  let e = 0;
  while (e < dv.length && dv[e] >= e + 1) e++;
  out.eddington = e;
  // Streaks: days in a row, the same artist in a row, the same song in a row.
  const ds = [...days.keys()].sort((a, b) => a - b);
  let run = 1, best = { len: 1, end: ds[0] };
  for (let i = 1; i < ds.length; i++) { run = ds[i] === ds[i - 1] + 1 ? run + 1 : 1; if (run > best.len) best = { len: run, end: ds[i] }; }
  out.dayStreak = { days: best.len, from: dayIso(best.end - best.len + 1), to: dayIso(best.end) };
  const today = localDay(now);
  let cur = 0;
  if (to == null) { const set = new Set(ds); for (let d = set.has(today) ? today : today - 1; set.has(d); d--) cur++; }
  out.currentStreak = cur;
  const runOf = (col) => { let b = { len: 0 }, n = 0; for (let i = 0; i < R.length; i++) { n = i && R[i][col] === R[i - 1][col] ? n + 1 : 1; if (n > b.len) b = { len: n, idx: R[i][col], at: R[i][0] * 1000 }; } return b; };
  const sa = runOf(1), st = runOf(3);
  out.artistStreak = { name: art[sa.idx], plays: sa.len, date: dayIso(localDay(sa.at)) };
  const [stA, stN] = split(trk[st.idx]);
  out.trackStreak = { name: stN, artist: stA, plays: st.len, date: dayIso(localDay(st.at)) };
  // Listening sessions: scrobbles less than 30 minutes apart.
  let sessions = 0, longest = { plays: 0 }, sStart = 0, sN = 0;
  for (let i = 0; i < R.length; i++) {
    if (i === 0 || R[i][0] - R[i - 1][0] > 1800) { if (sN > longest.plays) longest = { plays: sN, start: sStart, end: R[i - 1] ? R[i - 1][0] : sStart }; sessions++; sStart = R[i][0]; sN = 0; }
    sN++;
  }
  if (sN > longest.plays) longest = { plays: sN, start: sStart, end: R[R.length - 1][0] };
  out.sessions = { count: sessions, longest: { plays: longest.plays, date: dayIso(localDay(longest.start * 1000)), hours: Math.round(((longest.end - longest.start) / 3600) * 10) / 10 } };
  // Latest discoveries: artists first heard most recently (in range), with a few plays.
  out.discoveries = [...cA.entries()].filter(([i]) => { const ms = firstArtist.get(i) * 1000; return (from == null || ms >= from) && (to == null || ms < to); })
    .filter(([, n]) => n >= 3).sort((a, b) => firstArtist.get(b[0]) - firstArtist.get(a[0])).slice(0, 15)
    .map(([i, n]) => ({ name: art[i], plays: n, first: dayIso(localDay(firstArtist.get(i) * 1000)), image: pic.get(`a${i}`) || '' }));
  // Golden oldies: artists you've known for 3+ years, played in the range's last 90 days.
  const end = (to || now) / 1000, recentFrom = end - 90 * 86400;
  const recent = new Map();
  for (let i = R.length - 1; i >= 0 && R[i][0] >= recentFrom; i--) recent.set(R[i][1], (recent.get(R[i][1]) || 0) + 1);
  out.goldenOldies = [...recent.entries()].filter(([i]) => end - firstArtist.get(i) > 3 * 365 * 86400).sort((a, b) => b[1] - a[1]).slice(0, 10)
    .map(([i, n]) => ({ name: art[i], plays: n, since: new Date(firstArtist.get(i) * 1000).getFullYear() }));
  // Climbers and fallers: artist ranks now against the same length of time before.
  if (from != null) {
    const len = (to || now) - from;
    const prevLo = lowerBound(rows, (from - len) / 1000), prev = new Map();
    for (let i = prevLo; i < lo; i++) prev.set(rows[i][1], (prev.get(rows[i][1]) || 0) + 1);
    const rank = (m) => new Map([...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 200).map(([i], k) => [i, k + 1]));
    const rNow = rank(cA), rPrev = rank(prev);
    const moves = [...rNow.entries()].filter(([i]) => rPrev.has(i)).map(([i, r]) => ({ name: art[i], now: r, before: rPrev.get(i), change: rPrev.get(i) - r }));
    out.climbers = moves.filter((m) => m.change > 0).sort((a, b) => b.change - a.change).slice(0, 8);
    out.fallers = moves.filter((m) => m.change < 0).sort((a, b) => a.change - b.change).slice(0, 8);
    out.newInTop = [...rNow.entries()].filter(([i, r]) => r <= 50 && !rPrev.has(i)).slice(0, 10).map(([i, r]) => ({ name: art[i], now: r }));
  }
  // Every year: artists you scrobbled in every whole year you've been on Last.fm.
  const firstYear = new Date(store.oldest * 1000).getFullYear(), lastYear = new Date(now).getFullYear() - 1;
  if (lastYear - firstYear >= 1) {
    const years = new Map();
    for (const r of rows) { const y = new Date(r[0] * 1000).getFullYear(); if (y < firstYear || y > lastYear) continue; if (!years.has(r[1])) years.set(r[1], new Set()); years.get(r[1]).add(y); }
    const need = lastYear - firstYear + 1;
    out.everyYear = { from: firstYear, to: lastYear, artists: [...years.entries()].filter(([, s]) => s.size === need).map(([i]) => i).sort((a, b) => (cA.get(b) || 0) - (cA.get(a) || 0)).slice(0, 20).map((i) => art[i]) };
  }
  // On this day: what you first heard on today's date in other years.
  const md = (ms) => { const d = new Date(ms); return `${d.getMonth()}-${d.getDate()}`; };
  const todayMd = md(now), thisYear = new Date(now).getFullYear();
  out.onThisDay = [...firstArtist.entries()].filter(([, t]) => md(t * 1000) === todayMd && new Date(t * 1000).getFullYear() < thisYear)
    .map(([i, t]) => ({ name: art[i], year: new Date(t * 1000).getFullYear() })).sort((a, b) => a.year - b.year).slice(0, 12);
  return out;
}
function lowerBound(rows, t) { let a = 0, b = rows.length; while (a < b) { const m = (a + b) >> 1; if (rows[m][0] < t) a = m + 1; else b = m; } return a; }

/** A year of scrobbles as Hopped history lines (Last.fm has no lengths: 3½ minutes each, unless known). */
function hoppedEntries(store, year, lengthOf = () => 0) {
  const from = new Date(year, 0, 1).getTime() / 1000, to = new Date(year + 1, 0, 1).getTime() / 1000;
  const out = [];
  for (let i = lowerBound(store.rows, from); i < store.rows.length && store.rows[i][0] < to; i++) {
    const r = store.rows[i];
    const [artist, track] = split(store.tracks[r[3]]);
    const album = r[2] >= 0 ? split(store.albums[r[2]])[1] : '';
    out.push({ t: r[0] * 1000, s: lengthOf(artist, track) || 210, title: track, artist, album, key: `lf:${r[3]}`, src: 'lastfm', thumb: r[4] >= 0 ? store.images[r[4]] : '' });
  }
  return out;
}
/** Your most played artists since a time (ms; 0: ever), most first: [{ name, plays, url }]. (Nabbit Holes, when
 *  Last.fm won't say itself.) */
function topArtists(store, since = 0, limit = 40) {
  const n = new Map();
  for (let i = since ? lowerBound(store.rows, since / 1000) : 0; i < store.rows.length; i++) n.set(store.rows[i][1], (n.get(store.rows[i][1]) || 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([i, plays]) => ({ name: store.artists[i], plays, url: null })).filter((a) => a.name);
}
/** The years with scrobbles, newest first. */
function years(store) {
  if (!store.rows.length) return [];
  const a = new Date(store.oldest * 1000).getFullYear(), b = new Date(store.newest * 1000).getFullYear();
  const out = [];
  for (let y = b; y >= a; y--) out.push(y);
  return out;
}
/** Artists heard before a year (lower case), for Hopped's "new to you". */
function artistsBefore(store, year) {
  const to = new Date(year, 0, 1).getTime() / 1000, set = new Set();
  for (let i = 0; i < store.rows.length && store.rows[i][0] < to; i++) set.add(String(store.artists[store.rows[i][1]]).toLowerCase());
  return set;
}

module.exports = { emptyStore, parseRecent, addRows, toSave, stats, hoppedEntries, topArtists, years, artistsBefore, lowerBound };
