// Last.fm and your library, kept in step (main.js runs it):
//   · loves both ways: a song you ♥ on Last.fm is loved here, one you ♥ here is loved there, and one
//     you un-♥ on Last.fm (that was loved there before) is un-loved here;
//   · plays: how often you've played each song and when you last did, from your scrobble history
//     (Player → Last.fm stats keeps it on this PC), for Local Files and the player.
// Songs are matched on artist and title written loosely (case, accents, "(feat. …)", "- Remastered",
// "&" / "and" and punctuation don't count). Pure: no Electron, no files, no network.

/** A song's match key: its first artist and its title, written loosely. */
function songKey(artist, title) {
  const loose = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
  const first = String(artist || '').split(/\s*(?:,|;|\/|\bfeat\.?|\bft\.?|\bfeaturing\b|\bwith\b| x | & )\s*/i)[0];
  const t = String(title || '')
    .replace(/\s*[([](?:feat|ft|with|prod)\b[^)\]]*[)\]]/gi, '') // (feat. …), [prod. …]
    .replace(/\s+(?:feat|ft)\.?\s.*$/i, '') // feat. … at the end
    .replace(/\s+-\s+(?:\d{4}\s+)?(?:remaster(?:ed)?|remix|mono|stereo|single version|radio edit)\b.*$/i, '') // - 2011 Remastered
    .replace(/\s*[([](?:\d{4}\s+)?remaster(?:ed)?(?:\s+\d{4})?[)\]]/gi, ''); // (Remastered 2009)
  const a = loose(first), b = loose(t);
  return a && b ? `${a}\u0001${b}` : '';
}

/** user.getLovedTracks page → { rows: [{ artist, title, at (ms) }], page, pages }. */
function parseLoved(json) {
  const l = json && json.lovedtracks;
  if (!l) throw new Error((json && json.message) || 'Last.fm sent something unexpected.');
  const list = Array.isArray(l.track) ? l.track : l.track ? [l.track] : [];
  const rows = list.map((x) => ({ artist: (x.artist && (x.artist.name || x.artist['#text'])) || '', title: String(x.name || ''), at: (Number(x.date && x.date.uts) || 0) * 1000 }))
    .filter((r) => r.artist && r.title);
  const a = l['@attr'] || {};
  return { rows, page: Number(a.page) || 1, pages: Number(a.totalPages) || 1 };
}

/**
 * What to change, both ways.
 * lib: [{ path, artist, title, loved }]; lastfm: keys loved on Last.fm now; before: keys that were loved
 * on Last.fm at the last sync (null the first time).
 * → { love: [path] (loved here now), unlove: [path], send: [{ artist, title, key }] (to love on Last.fm),
 *     known: [key] (to remember as "loved on Last.fm") }
 */
function planLoves({ lib, lastfm, before = null }) {
  const now = new Set(lastfm);
  const was = before ? new Set(before) : null;
  const love = [], unlove = [], send = [], sent = new Set();
  for (const t of lib) {
    const k = songKey(t.artist, t.title);
    if (!k) continue;
    if (now.has(k)) { if (!t.loved) love.push(t.path); continue; }
    if (!t.loved) continue;
    // Loved here, not on Last.fm: un-loved there since last time → un-love here; else → love it there.
    if (was && was.has(k)) unlove.push(t.path);
    else if (!sent.has(k)) { sent.add(k); send.push({ artist: t.artist, title: t.title, key: k }); }
  }
  return { love, unlove, send, known: [...new Set([...now, ...sent])] };
}

/**
 * Plays per song from a scrobble store (lastfm-stats.js): Map key → { n, last (ms) }.
 */
function playIndex(store) {
  const out = new Map();
  if (!store || !Array.isArray(store.rows)) return out;
  const keys = store.tracks.map((s) => { const i = s.indexOf('\u0001'); return i < 0 ? '' : songKey(s.slice(0, i), s.slice(i + 1)); });
  for (const r of store.rows) {
    const k = keys[r[3]];
    if (!k) continue;
    const o = out.get(k);
    if (o) { o.n++; if (r[0] * 1000 > o.last) o.last = r[0] * 1000; } else out.set(k, { n: 1, last: r[0] * 1000 });
  }
  return out;
}

/** Your most played songs from the history: [{ artist, title, album, image, n, last (ms) }], most
 *  played first (ties: played last first), at most limit. skip(key) leaves a song out. */
function topSongs(store, limit = 2000, skip = null) {
  const out = new Map();
  if (!store || !Array.isArray(store.rows)) return [];
  const split = (s) => { const i = String(s || '').indexOf('\u0001'); return i < 0 ? ['', String(s || '')] : [s.slice(0, i), s.slice(i + 1)]; };
  const keys = store.tracks.map((s) => { const [a, t] = split(s); return songKey(a, t); });
  for (const r of store.rows) {
    const k = keys[r[3]];
    if (!k || (skip && skip(k))) continue;
    let o = out.get(k);
    if (!o) {
      const [artist, title] = split(store.tracks[r[3]]);
      o = { artist, title, album: '', image: '', n: 0, last: 0 };
      out.set(k, o);
    }
    o.n++;
    const ms = r[0] * 1000;
    // Its album and picture as of the latest play that has them.
    if (ms >= o.last) {
      o.last = ms;
      if (r[2] >= 0 && store.albums && store.albums[r[2]]) o.album = split(store.albums[r[2]])[1];
      if (r[4] >= 0 && store.images && /^https:\/\//.test(store.images[r[4]] || '')) o.image = store.images[r[4]];
    }
  }
  return [...out.values()].sort((a, b) => (b.n - a.n) || (b.last - a.last)).slice(0, limit);
}

module.exports = { songKey, parseLoved, planLoves, playIndex, topSongs };
