// Loved streamed songs (♥ on a song from YouTube Music, SoundCloud, Spotify …): your files keep their own
// ♥ in the library; these are kept here (by artist and title, so the same song from another place is
// loved too), and sent to Last.fm as a love when Settings → Last.fm says so.
// Loves.has(t), Loves.toggle(t) → on, Loves.set(t, on), Loves.list() (newest first), Loves.on(fn).
(() => {
  const KEY = 'nabbit.lovedSongs';
  let map = {};
  try { map = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { map = {}; }
  const subs = new Set();
  const tell = (k, on) => { for (const f of subs) { try { f(k, on); } catch { /* one listener */ } } };
  // batch(fn): many changes at once (a SoundCloud sync), told once at the end as '*'.
  let hold = 0, held = false;
  function batch(fn) { hold++; try { return fn(); } finally { if (!--hold && held) { held = false; tell('*', true); } } }
  const norm = (x) => String(x || '').toLowerCase().replace(/\s*[([].*$/, '').replace(/[^\p{L}\p{N}]+/gu, '');
  const firstArtist = (t) => String((t.artistLinks && t.artistLinks[0] && t.artistLinks[0].name) || t.artist || '').split(/\s*(?:,|&| x | feat\.?| ft\.?)\s*/i)[0];
  const keyOf = (t) => (t && t.title ? `${norm(firstArtist(t))}|${norm(t.title)}` : '');
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(map)); } catch { /* not kept */ } };
  function has(t) { const k = keyOf(t); return !!(k && map[k]); }
  // quiet: from SoundCloud's own likes (src/sc-sync.js): not sent back to it, nor to Last.fm one by one.
  function set(t, on, { quiet = false } = {}) {
    const k = keyOf(t);
    if (!k || !!map[k] === !!on) return !!map[k];
    if (on) map[k] = { url: t.url || '', title: t.title || '', artist: t.artist || '', artistLinks: t.artistLinks || [], album: t.album || '', albumUrl: t.albumUrl || '', thumbnail: t.thumbnail || '', duration: t.duration || 0, ...(t.provider === 'soundcloud' && Number(t.id) > 0 ? { id: Number(t.id) } : {}), at: Number(t.lovedAt) || Date.now() };
    else delete map[k];
    save();
    if (!quiet && window.ScSync) window.ScSync.loved(t, !!on);
    if (!quiet && window.api && window.api.lastfmLove) window.api.lastfmLove({ title: t.title, artist: firstArtist(t), album: t.album || '' }, !!on).catch(() => {});
    if (hold) held = true; else tell(k, !!on);
    return !!on;
  }
  const toggle = (t) => set(t, !has(t));
  const get = (t) => { const k = keyOf(t); return (k && map[k]) || null; };
  const list = () => Object.values(map).sort((a, b) => (b.at || 0) - (a.at || 0));
  window.Loves = { has, get, set, toggle, list, batch, keyOf, on: (f) => { subs.add(f); return () => subs.delete(f); } };
})();

// Stars for streamed songs (your files keep theirs in the library): by artist and title like loves,
// with the song's details so "4 stars and up" can list and play it.
// StreamRatings.get(t) → 0–5, .set(t, n), .list() (best first), .on(fn).
(() => {
  const KEY = 'nabbit.streamRatings';
  let map = {};
  try { map = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { map = {}; }
  const subs = new Set();
  const keyOf = (t) => (window.Loves ? window.Loves.keyOf(t) : '');
  const get = (t) => { const k = keyOf(t); return (k && map[k] && map[k].rating) || 0; };
  function set(t, n) {
    const k = keyOf(t);
    if (!k) return 0;
    n = Math.max(0, Math.min(5, Math.round(Number(n) || 0)));
    if (n) map[k] = { url: t.url || '', title: t.title || '', artist: t.artist || '', artistLinks: t.artistLinks || [], album: t.album || '', albumUrl: t.albumUrl || '', thumbnail: t.thumbnail || '', duration: t.duration || 0, rating: n, at: Date.now() };
    else delete map[k];
    try { localStorage.setItem(KEY, JSON.stringify(map)); } catch { /* not kept */ }
    for (const f of subs) { try { f(k, n); } catch { /* one listener */ } }
    return n;
  }
  const list = () => Object.values(map).sort((a, b) => (b.rating - a.rating) || ((b.at || 0) - (a.at || 0)));
  window.StreamRatings = { get, set, list, on: (f) => { subs.add(f); return () => subs.delete(f); } };
})();
