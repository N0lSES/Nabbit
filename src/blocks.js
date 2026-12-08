// Songs you've disliked and artists you've blocked (👎 by the ♥, or the right-click menus). A disliked
// song is skipped when it comes up and never picked for you (radio, DJ, recommendations); a blocked
// artist's songs (theirs, and ones they're featured on) are skipped and hidden from search, Nabbit
// Home, Related and Nabbit Holes. Kept on this PC; Settings → Disliked & blocked undoes them.
//   Blocks.disliked(t), .dislike(t, on), .artistBlocked(name), .block(name, on), .blockedBy(t) → the
//   blocked artist's name or '', .hides(t) (either), .songs(), .artists(), .on(fn).
(() => {
  const KS = 'nabbit.dislikes', KA = 'nabbit.blockedArtists';
  const read = (k) => { try { return JSON.parse(localStorage.getItem(k) || '{}') || {}; } catch { return {}; } };
  let songs = read(KS), artists = read(KA);
  const subs = new Set();
  const tell = () => { for (const f of subs) { try { f(); } catch { /* one listener */ } } };
  const save = () => { try { localStorage.setItem(KS, JSON.stringify(songs)); localStorage.setItem(KA, JSON.stringify(artists)); } catch { /* not kept */ } };
  // Names compared loosely (case, accents, punctuation).
  const normA = (x) => String(x || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N}]+/gu, '');
  const songKey = (t) => (window.Loves ? window.Loves.keyOf(t) : `${normA(t && t.artist)}|${normA(t && t.title)}`);
  // Everyone on a song: its linked artists, else its artist line split ("A, B & C feat. D").
  function namesOf(t) {
    if (!t) return [];
    const out = [];
    for (const a of t.artistLinks || []) if (a && a.name) out.push(a.name);
    const split = (x) => String(x || '').split(/\s*(?:;|,|&|\/| x | feat\.?| ft\.?| featuring | with | and )\s*/i);
    // The whole names too ("Earth, Wind & Fire", "Simon and Garfunkel"), as well as the pieces.
    for (const s of [t.artist, t.albumArtist]) { if (String(s || '').trim()) out.push(String(s).trim()); for (const n of split(s)) if (n.trim()) out.push(n.trim()); }
    // Features named in the title: "Song (feat. B & C)", "Song [ft. B]", "Song feat. B", "Song - with B".
    const title = String(t.title || '');
    const feats = [];
    for (const m of title.matchAll(/[([]\s*(?:feat\.?|ft\.?|featuring|with)\s+([^)\]]+)[)\]]/gi)) feats.push(m[1]);
    const bare = /\s(?:feat\.?|ft\.?|featuring)\s+([^([\]]+)$/i.exec(title.replace(/\s*[([][^)\]]*[)\]]\s*/g, ' ').trim());
    if (bare) feats.push(bare[1]);
    for (const f of feats) { if (f.trim()) out.push(f.trim()); for (const n of split(f)) if (n.trim()) out.push(n.trim()); }
    // Each name once.
    const seen = new Set();
    return out.filter((n) => { const k = normA(n); if (!k || seen.has(k)) return false; seen.add(k); return true; });
  }
  // The artists to offer in a menu: the song's own and its features, each once, without breaking up a
  // band's name (no splitting on "and" / "&").
  function menuNames(t) {
    if (!t) return [];
    const cut = (x) => String(x || '').split(/\s*(?:;|,(?! the\b)| x | feat\.?| ft\.?| featuring | with )\s*/i);
    const out = [];
    if ((t.artistLinks || []).length) for (const a of t.artistLinks) out.push(a.name); else for (const n of cut(t.artist)) out.push(n);
    const title = String(t.title || '');
    for (const m of title.matchAll(/[([]\s*(?:feat\.?|ft\.?|featuring|with)\s+([^)\]]+)[)\]]/gi)) for (const n of String(m[1]).split(/\s*(?:,|&| and )\s*/i)) out.push(n);
    const seen = new Set();
    return out.map((n) => String(n || '').trim()).filter((n) => { const k = normA(n); if (!k || seen.has(k)) return false; seen.add(k); return true; }).slice(0, 4);
  }
  const disliked = (t) => { const k = t && t.title ? songKey(t) : ''; return !!(k && songs[k]); };
  function dislike(t, on) {
    const k = t && t.title ? songKey(t) : '';
    if (!k) return false;
    if (on) songs[k] = { key: k, title: t.title || '', artist: t.artist || '', url: t.url || '', path: t.stream ? '' : t.path || '', at: Date.now() };
    else delete songs[k];
    save(); tell();
    return !!on;
  }
  const artistBlocked = (name) => { const k = normA(name); return !!(k && artists[k]); };
  function block(name, on) {
    const k = normA(name);
    if (!k) return false;
    if (on) artists[k] = { name: String(name).trim(), at: Date.now() };
    else delete artists[k];
    save(); tell();
    return !!on;
  }
  function blockedBy(t) {
    if (!t) return '';
    // An artist's own tile (search, Nabbit Home): its name.
    if (t.type === 'artists' || t.kind === 'Artist') { const n = t.title || t.name; if (n && artistBlocked(n)) return n; }
    for (const n of namesOf(t)) if (artistBlocked(n)) return (artists[normA(n)] || {}).name || n;
    return '';
  }
  // (AI music set to be hidden counts too: ai-tags.js)
  const hides = (t) => disliked(t) || !!blockedBy(t) || !!(window.AiTags && window.AiTags.hides(t));
  const sorted = (o) => Object.values(o).sort((a, b) => (b.at || 0) - (a.at || 0));
  window.Blocks = {
    disliked, dislike, artistBlocked, block, blockedBy, hides, namesOf, menuNames,
    songs: () => sorted(songs), artists: () => sorted(artists),
    on: (f) => { subs.add(f); return () => subs.delete(f); },
  };

  // ---------- Settings → Disliked & blocked ----------
  const box = document.getElementById('st-blocks');
  if (!box) return;
  const h = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  function paint() {
    box.textContent = '';
    const list = (title, rows, empty, undo, label) => {
      box.append(h('h3', 'set-sub', `${title} (${rows.length})`));
      if (!rows.length) { box.append(h('p', 'hint small', empty)); return; }
      const ul = h('ul', 'bl-list');
      for (const r of rows) {
        const li = h('li', 'bl-row');
        li.append(h('span', 'bl-name', label(r)));
        const b = h('button', 'ghost bl-undo', 'Undo');
        b.type = 'button';
        b.onclick = () => undo(r);
        li.append(b);
        ul.append(li);
      }
      box.append(ul);
    };
    list('Disliked songs', window.Blocks.songs(), 'None. Press 👎 next to a song’s ♥ to skip it from then on.', (r) => { delete songs[r.key]; save(); tell(); }, (r) => `${r.title}${r.artist ? ` · ${r.artist}` : ''}`);
    list('Blocked artists', window.Blocks.artists(), 'None. Right-click a song → Block artist to hide everything by them.', (r) => block(r.name, false), (r) => r.name);
  }
  subs.add(paint);
  paint();
})();
