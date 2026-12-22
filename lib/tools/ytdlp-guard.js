// yt-dlp's daily update, with a way back (main.js: ytDlpSelfUpdate, ytDlpTimed). Before updating, the
// copy in use is kept (yt-dlp.prev.exe). Every song lookup is timed; after an update, the new version's
// first lookups are compared with the old one's. Clearly slower (or failing where the old one worked):
// the old copy goes back in, the new one is kept as yt-dlp-latest.exe, and updates wait a few days
// (a later release usually sorts it out). Pure decisions here (tested in test/ytdlp-guard.test.js).

const KEEP = 30;        // lookups remembered per version
const TRIAL = 6;        // lookups the new version gets before it's judged
const SLOWER = 1.5;     // this many times the old one's typical time …
const MARGIN = 1500;    // … and at least this many ms more, counts as slower
const HOLD_DAYS = 3;    // after going back, no update for this long

const median = (a) => { if (!a.length) return 0; const s = a.slice().sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/** A fresh state, or the one kept, tidied. */
function clean(st) {
  const o = st && typeof st === 'object' ? st : {};
  const arr = (x) => (Array.isArray(x) ? x.filter((n) => Number.isFinite(n) && n >= 0).slice(-KEEP) : []);
  return {
    id: typeof o.id === 'string' ? o.id : '',                 // the version in use (size:mtime of the file)
    ms: arr(o.ms),                                             // its lookups' times
    fails: Math.max(0, Number(o.fails) || 0),                  // its failed lookups (since it came in)
    oks: Math.max(0, Number(o.oks) || 0),
    prev: o.prev && typeof o.prev === 'object' ? { id: String(o.prev.id || ''), ms: arr(o.prev.ms) } : null, // before the update
    trial: !!o.trial,                                          // the new version is being judged
    holdUntil: Number(o.holdUntil) || 0,                       // no updates before then
    rolledBack: o.rolledBack && typeof o.rolledBack === 'object' ? o.rolledBack : null,
  };
}

/** A lookup finished (ok or not) with the version `id`: → the new state. */
function record(st, id, ms, ok) {
  st = clean(st);
  if (st.id !== id) { // a different file than last noted (updated by hand, or first run): start its list
    if (st.id && st.ms.length && !st.trial) st.prev = { id: st.id, ms: st.ms.slice() };
    st.id = id; st.ms = []; st.fails = 0; st.oks = 0;
  }
  if (ok) { st.ms = [...st.ms, Math.round(ms)].slice(-KEEP); st.oks++; } else st.fails++;
  return st;
}

/** Just updated from the version that was `oldId`: → the state, judging the new one from now. */
function updated(st, newId) {
  st = clean(st);
  return { ...st, prev: { id: st.id, ms: st.ms.slice() }, id: newId, ms: [], fails: 0, oks: 0, trial: true };
}

/**
 * During a trial: 'keep' (it's fine: the trial ends), 'rollback' (clearly worse), or 'wait' (not enough
 * lookups yet). Slower: its median over the old one's by SLOWER× and MARGIN ms. Worse: most of its first
 * lookups failing while the old one's worked.
 */
function judge(st) {
  st = clean(st);
  if (!st.trial || !st.prev) return 'keep';
  const tried = st.ms.length + st.fails;
  if (st.fails >= 3 && st.fails > st.ms.length && st.prev.ms.length >= 3) return 'rollback';
  if (st.ms.length < TRIAL) return tried >= TRIAL * 3 ? 'keep' : 'wait';
  if (st.prev.ms.length < 3) return 'keep'; // nothing to compare with
  const now = median(st.ms), was = median(st.prev.ms);
  return now > was * SLOWER && now - was > MARGIN ? 'rollback' : 'keep';
}

/** After going back: the state (the old version in use again, updates held off). */
function rolledBack(st, now = Date.now()) {
  st = clean(st);
  const back = st.prev || { id: '', ms: [] };
  return { ...st, rolledBack: { at: now, from: st.id, msNew: median(st.ms), msOld: median(back.ms) }, id: back.id, ms: back.ms.slice(), fails: 0, oks: 0, prev: null, trial: false, holdUntil: now + HOLD_DAYS * 86400000 };
}

const mayUpdate = (st, now = Date.now()) => !clean(st).trial && now >= clean(st).holdUntil;

module.exports = { KEEP, TRIAL, SLOWER, MARGIN, HOLD_DAYS, median, clean, record, updated, judge, rolledBack, mayUpdate };
