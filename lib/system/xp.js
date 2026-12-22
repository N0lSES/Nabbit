// XP and levels (Settings → Nabbit → Level). Earned by listening (a minute of music, a song heard
// through), using the tools (a finished conversion, download, stems …), coming back day after day (the
// streak) and milestones (once each). Every level brings a loot crate; a crate unlocks something from
// the approved catalog (cosmetics, pets) that you don't have yet. Earned only: nothing can be bought,
// and nothing in the window can hand out XP or unlocks (main.js keeps the books: userData/xp.json).
// Pure parts here (tested in test/xp.test.js).
'use strict';

const TOOL_XP = {
  download: 15, playlist: 30, album: 30, slsk: 15, 'slsk-batch': 30, quick: 10, thumbnail: 5,
  convert: 10, chain: 15, trim: 10, master: 20, compress: 10, stems: 25, pitchtempo: 15,
};
const DOWNLOADS = new Set(['download', 'playlist', 'album', 'slsk', 'slsk-batch', 'quick']);
// A day's most from each kind (so leaving music on all night or a pile of tiny jobs can't run away with it).
const CAP = { listen: 400, tool: 300 };

/** XP to go from level n to n + 1. */
const need = (n) => 100 + 50 * (n - 1);
/** Where total xp puts you: { level, into (XP into this level), need (for the next) }. */
function levelOf(xp) {
  let level = 1, left = Math.max(0, Math.floor(Number(xp) || 0));
  while (left >= need(level) && level < 999) { left -= need(level); level++; }
  return { level, into: left, need: need(level) };
}

// Milestones: once each. c: the counters (see fresh()).
const MILESTONES = [
  { id: 'song-1', name: 'First song', desc: 'Listen to a song all the way through', xp: 25, test: (c) => c.songs >= 1 },
  { id: 'song-100', name: 'Regular', desc: '100 songs listened to', xp: 100, test: (c) => c.songs >= 100 },
  { id: 'song-1000', name: 'Devoted', desc: '1,000 songs listened to', xp: 300, test: (c) => c.songs >= 1000 },
  { id: 'song-10000', name: 'Lifer', desc: '10,000 songs listened to', xp: 1000, test: (c) => c.songs >= 10000 },
  { id: 'hours-10', name: 'Ten hours in', desc: '10 hours of music', xp: 150, test: (c) => c.listenSec >= 36000 },
  { id: 'hours-100', name: 'Hundred hours', desc: '100 hours of music', xp: 500, test: (c) => c.listenSec >= 360000 },
  { id: 'job-1', name: 'Handy', desc: 'Finish your first job in the Toolbox', xp: 25, test: (c) => c.jobs >= 1 },
  { id: 'job-100', name: 'Workhorse', desc: '100 jobs done', xp: 200, test: (c) => c.jobs >= 100 },
  { id: 'dl-1', name: 'Collector', desc: 'Your first download', xp: 25, test: (c) => c.downloads >= 1 },
  { id: 'dl-100', name: 'Crate digger', desc: '100 downloads', xp: 200, test: (c) => c.downloads >= 100 },
  { id: 'stems-1', name: 'Pulled apart', desc: 'Split a song into stems', xp: 50, test: (c) => (c.byTool.stems || 0) >= 1 },
  { id: 'master-1', name: 'Mastered', desc: 'Master a song', xp: 50, test: (c) => (c.byTool.master || 0) >= 1 },
  { id: 'playlist-1', name: 'Curator', desc: 'Make a playlist', xp: 50, test: (c) => c.playlists >= 1 },
  { id: 'theme-1', name: 'Decorator', desc: 'Make a theme of your own', xp: 50, test: (c) => c.themes >= 1 },
  { id: 'streak-7', name: 'Week in a row', desc: 'A 7-day streak', xp: 150, test: (c) => c.streakBest >= 7 },
  { id: 'streak-30', name: 'Month in a row', desc: 'A 30-day streak', xp: 500, test: (c) => c.streakBest >= 30 },
];

function fresh() {
  return {
    xp: 0, crates: 0, day: '', today: { listen: 0, tool: 0 }, streak: { n: 0, best: 0, last: '' },
    c: { songs: 0, listenSec: 0, jobs: 0, downloads: 0, byTool: {}, playlists: 0, themes: 0, streakBest: 0 },
    done: [], log: [],
  };
}
/** A saved state, checked over (a hand-edited or broken file starts from what's sound). */
function clean(s) {
  const f = fresh();
  if (!s || typeof s !== 'object') return f;
  const num = (v) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.floor(Number(v)) : 0);
  const out = { ...f, xp: num(s.xp), crates: num(s.crates), day: typeof s.day === 'string' ? s.day : '' };
  out.today = { listen: num(s.today && s.today.listen), tool: num(s.today && s.today.tool) };
  out.streak = { n: num(s.streak && s.streak.n), best: num(s.streak && s.streak.best), last: typeof (s.streak && s.streak.last) === 'string' ? s.streak.last : '' };
  const c = s.c || {};
  out.c = { songs: num(c.songs), listenSec: num(c.listenSec), jobs: num(c.jobs), downloads: num(c.downloads), playlists: num(c.playlists), themes: num(c.themes), streakBest: num(c.streakBest), byTool: {} };
  for (const [k, v] of Object.entries(c.byTool || {})) if (TOOL_XP[k]) out.c.byTool[k] = num(v);
  out.done = Array.isArray(s.done) ? s.done.filter((x) => MILESTONES.some((m) => m.id === x)) : [];
  out.log = Array.isArray(s.log) ? s.log.slice(-30) : [];
  return out;
}
const dayBefore = (d) => { const t = new Date(`${d}T12:00:00Z`); t.setUTCDate(t.getUTCDate() - 1); return t.toISOString().slice(0, 10); };

/** An event → the new state and what it brought: { state, gained: [{ xp, why }], levels (levels gained),
 *  milestones: [names] }. today: the local day (2026-12-02). Events:
 *  { kind: 'listen', s (seconds heard), whole (heard enough to count as a play) } ·
 *  { kind: 'tool', type, files } · { kind: 'playlist' } · { kind: 'theme' } · { kind: 'open' } (just here today). */
function apply(state, ev, today) {
  const s = clean(state);
  const gained = [], milestones = [];
  const before = levelOf(s.xp).level;
  const give = (xp, why) => { xp = Math.max(0, Math.floor(xp)); if (!xp) return; s.xp += xp; gained.push({ xp, why }); };
  // A new day: the caps start over, and the streak goes on (yesterday too) or starts again.
  if (s.day !== today) {
    s.day = today;
    s.today = { listen: 0, tool: 0 };
    if (s.streak.last !== today) {
      s.streak.n = s.streak.last === dayBefore(today) ? s.streak.n + 1 : 1;
      s.streak.last = today;
      s.streak.best = Math.max(s.streak.best, s.streak.n);
      s.c.streakBest = s.streak.best;
      give(20 + 5 * Math.min(s.streak.n - 1, 10), s.streak.n > 1 ? `Day ${s.streak.n} in a row` : 'Back today');
    }
  }
  const capped = (kind, xp) => { const room = Math.max(0, CAP[kind] - s.today[kind]); const x = Math.min(room, Math.floor(xp)); s.today[kind] += x; return x; };
  if (ev && ev.kind === 'listen') {
    const sec = Math.max(0, Math.min(3600, Math.floor(Number(ev.s) || 0)));
    s.c.listenSec += sec;
    if (ev.whole) s.c.songs++;
    give(capped('listen', sec / 60 + (ev.whole ? 2 : 0)), 'Listening');
  } else if (ev && ev.kind === 'tool' && TOOL_XP[ev.type]) {
    s.c.jobs++;
    s.c.byTool[ev.type] = (s.c.byTool[ev.type] || 0) + 1;
    if (DOWNLOADS.has(ev.type)) s.c.downloads += Math.max(1, Math.min(500, Number(ev.files) || 1));
    give(capped('tool', TOOL_XP[ev.type]), 'Toolbox');
  } else if (ev && ev.kind === 'playlist') s.c.playlists++;
  else if (ev && ev.kind === 'theme') s.c.themes++;
  for (const m of MILESTONES) {
    if (s.done.includes(m.id) || !m.test(s.c)) continue;
    s.done.push(m.id);
    milestones.push(m.name);
    give(m.xp, `Milestone: ${m.name}`);
  }
  const levels = levelOf(s.xp).level - before;
  s.crates += Math.max(0, levels);
  if (gained.length) s.log = [...s.log, ...gained.map((g) => ({ ...g, at: today }))].slice(-30);
  return { state: s, gained, levels, milestones };
}

// Loot crates: weights by rarity.
const RARITY = { common: 60, rare: 30, epic: 10 };
/** Opens a crate: one of pool (things you don't have: [{ id, rarity }]), picked by rarity (rnd: 0–1).
 *  → { state, item } (item null, and the crate kept, when there's nothing left to unlock). */
function openCrate(state, pool, rnd = Math.random()) {
  const s = clean(state);
  const list = (pool || []).filter((p) => p && p.id);
  if (s.crates < 1 || !list.length) return { state: s, item: null };
  const w = list.map((p) => RARITY[p.rarity] || RARITY.common);
  let r = Math.min(0.999999, Math.max(0, rnd)) * w.reduce((a, b) => a + b, 0), i = 0;
  while (r >= w[i] && i < list.length - 1) { r -= w[i]; i++; }
  s.crates--;
  return { state: s, item: list[i] };
}
/** What the window shows. */
function view(state) {
  const s = clean(state);
  return {
    xp: s.xp, ...levelOf(s.xp), crates: s.crates, streak: s.streak.n, best: s.streak.best,
    today: s.today, caps: CAP, counters: s.c,
    milestones: MILESTONES.map(({ test, ...m }) => ({ ...m, done: s.done.includes(m.id) })),
    log: s.log.slice(-10).reverse(),
  };
}

module.exports = { TOOL_XP, CAP, RARITY, MILESTONES, need, levelOf, fresh, clean, apply, openCrate, view };
