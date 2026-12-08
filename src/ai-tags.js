// AI music: an "AI" tag beside songs (and artists) on Zoundhub's list of artists with signs of AI-made
// music (main.js: ai-list, fetched once a day). A list of signals, not proof, so any artist can be marked
// "Not AI" (right-click), which takes the tag off for you. Settings → AI music blocker: tag only (the default),
// or also skip their songs when they come up, or skip and hide them from search and recommendations.
//   AiTags.of(t) → the artist on the list ({ name, score }) or null; .artist(name) the same for a name;
//   .badge(doc?) → a tag element; .mark(el, t) / .markArtist(el, name) add one; .skips(t), .hides(t);
//   .notAi(name, on); .on(fn).
(() => {
  const NOT = 'nabbit.notAi', MODE = 'nabbit.aiMode';
  const normA = (x) => String(x || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N}]+/gu, '');
  let list = new Map(), at = 0;
  let notAi = new Set();
  try { notAi = new Set(JSON.parse(localStorage.getItem(NOT) || '[]')); } catch { notAi = new Set(); }
  let mode = 'tag';
  try { mode = localStorage.getItem(MODE) || 'tag'; } catch { /* default */ }
  if (!['off', 'tag', 'skip', 'hide'].includes(mode)) mode = 'tag';
  const subs = new Set();
  const tell = () => { for (const f of subs) { try { f(); } catch { /* one listener */ } } };

  function artist(name) {
    if (mode === 'off') return null;
    const k = normA(name);
    if (!k || notAi.has(k)) return null;
    return list.get(k) || null;
  }
  // The names on a song: its linked artists, its artist line whole and split ("A, B feat. C"), and
  // features in its title, without breaking a band's name on "and" / "&" (blocks.js: menuNames).
  function namesOf(t) {
    if (!t) return [];
    const out = [];
    if (t.artist) out.push(t.artist);
    if (t.albumArtist) out.push(t.albumArtist);
    if (window.Blocks && window.Blocks.menuNames) out.push(...window.Blocks.menuNames(t));
    else for (const a of t.artistLinks || []) out.push(a.name);
    return out;
  }
  function of(t) {
    if (!t || mode === 'off' || !list.size) return null;
    if (t.type === 'artists' || t.kind === 'Artist') return artist(t.title || t.name);
    for (const n of namesOf(t)) { const a = artist(n); if (a) return a; }
    return null;
  }
  function badge(doc = document, a = null) {
    const b = doc.createElement('span');
    b.className = 'ai-tag';
    b.textContent = 'AI';
    b.title = `${a ? `${a.name} is` : 'On'} on Zoundhub's list of artists with signs of AI-made music${a && a.score ? ` (score ${Math.round(a.score)})` : ''}. It can be wrong: right-click the song → Not AI to take the tag off.`;
    return b;
  }
  // A tag after el's text (once).
  function put(el, a) {
    if (!el) return;
    const old = el.querySelector(':scope > .ai-tag');
    if (!a) { if (old) old.remove(); return; }
    if (!old) el.append(badge(el.ownerDocument || document, a));
  }
  const mark = (el, t) => put(el, of(t));
  const markArtist = (el, name) => put(el, artist(name));
  const skips = (t) => (mode === 'skip' || mode === 'hide') && !!of(t);
  const hides = (t) => mode === 'hide' && !!of(t);
  function setNotAi(name, on) {
    const k = normA(name);
    if (!k) return;
    if (on) notAi.add(k); else notAi.delete(k);
    try { localStorage.setItem(NOT, JSON.stringify([...notAi])); } catch { /* not kept */ }
    tell();
  }
  function setMode(m) {
    if (!['off', 'tag', 'skip', 'hide'].includes(m)) return;
    mode = m;
    try { localStorage.setItem(MODE, m); } catch { /* not kept */ }
    tell();
  }
  async function load(refresh = false) {
    if (!window.api || !window.api.aiList) return;
    const r = await window.api.aiList({ refresh });
    if (!r) return;
    list = new Map();
    for (const a of r.artists || []) { const k = normA(a.name); if (k && !list.has(k)) list.set(k, a); }
    at = r.at || 0;
    tell();
  }
  window.AiTags = {
    of, artist, badge, mark, markArtist, skips, hides, namesOf,
    notAi: setNotAi, isNotAi: (name) => notAi.has(normA(name)), notAiList: () => [...notAi],
    get mode() { return mode; }, setMode, load,
    get count() { return list.size; }, get at() { return at; },
    on: (f) => { subs.add(f); return () => subs.delete(f); },
  };
  load().catch(() => {});
  if (window.api && window.api.onAiListChanged) window.api.onAiListChanged(() => load().catch(() => {}));

  // ---------- Settings → AI music ----------
  const sel = document.getElementById('st-ai-mode'), stat = document.getElementById('st-ai-stat'), upd = document.getElementById('st-ai-upd'), nots = document.getElementById('st-ai-not');
  if (!sel) return;
  const paint = () => {
    sel.value = mode;
    const d = at ? new Date(at) : null;
    stat.textContent = list.size ? `${list.size.toLocaleString()} artists on the list · updated ${d ? d.toLocaleDateString() : '—'} (it updates itself once a day)` : 'The list hasn’t been fetched yet.';
    nots.textContent = '';
    const names = [...notAi];
    if (!names.length) return;
    nots.append(Object.assign(document.createElement('span'), { className: 'hint small', textContent: `Marked Not AI: ` }));
    for (const k of names) {
      const a = list.get(k);
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'chip ai-not-chip';
      b.textContent = `${a ? a.name : k} ✕`;
      b.title = 'Tag them again';
      b.onclick = () => setNotAi(k, false);
      nots.append(b);
    }
  };
  sel.addEventListener('change', () => setMode(sel.value));
  upd.addEventListener('click', async () => {
    upd.disabled = true; stat.textContent = 'Updating…';
    try { await load(true); } catch (e) { stat.textContent = `Couldn't update: ${String((e && e.message) || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')}`; upd.disabled = false; return; }
    upd.disabled = false; paint();
  });
  subs.add(paint);
  paint();
})();
