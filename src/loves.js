// Loved streamed songs (♥ on a song from YouTube Music, SoundCloud, Spotify …): your files keep their own
// ♥ in the library; these are kept here (by artist and title, so the same song from another place is
// loved too), and sent to Last.fm as a love when Settings → Last.fm says so.
// Loves.has(t), Loves.toggle(t) → on, Loves.set(t, on), Loves.list() (newest first), Loves.on(fn).
(() => {
  const KEY = 'nabbit.lovedSongs';
  let map = {};
  try { map = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { map = {}; }
  const subs = new Set();
  const norm = (x) => String(x || '').toLowerCase().replace(/\s*[([].*$/, '').replace(/[^\p{L}\p{N}]+/gu, '');
  const firstArtist = (t) => String((t.artistLinks && t.artistLinks[0] && t.artistLinks[0].name) || t.artist || '').split(/\s*(?:,|&| x | feat\.?| ft\.?)\s*/i)[0];
  const keyOf = (t) => (t && t.title ? `${norm(firstArtist(t))}|${norm(t.title)}` : '');
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(map)); } catch { /* not kept */ } };
  function has(t) { const k = keyOf(t); return !!(k && map[k]); }
  function set(t, on) {
    const k = keyOf(t);
    if (!k || !!map[k] === !!on) return !!map[k];
    if (on) map[k] = { url: t.url || '', title: t.title || '', artist: t.artist || '', artistLinks: t.artistLinks || [], album: t.album || '', albumUrl: t.albumUrl || '', thumbnail: t.thumbnail || '', duration: t.duration || 0, at: Date.now() };
    else delete map[k];
    save();
    if (window.api && window.api.lastfmLove) window.api.lastfmLove({ title: t.title, artist: firstArtist(t), album: t.album || '' }, !!on).catch(() => {});
    for (const f of subs) { try { f(k, !!on); } catch { /* one listener */ } }
    return !!on;
  }
  const toggle = (t) => set(t, !has(t));
  const list = () => Object.values(map).sort((a, b) => (b.at || 0) - (a.at || 0));
  window.Loves = { has, set, toggle, list, keyOf, on: (f) => { subs.add(f); return () => subs.delete(f); } };
})();
