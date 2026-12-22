// Other versions (Player → beside the song, right of the BPM / key line): YouTube Music's Related tab is
// searched (Other performances first, then the rest) for the same song by the same artist done another
// way: acoustic, live, remix, instrumental … A button says what's there ("Acoustic version", or
// "Alt version"); playing one of those, a second button goes back to the Original version (searched
// for on YouTube Music when Related doesn't have it). Remasters and official / lyric videos count as the same version. It plays it, or with more than one, lists them to pick from.
(() => {
  // ---------- Matching (pure; tested in test/alt-versions.test.js) ----------
  const TAGS = [
    ['Acoustic', /\b(acoustic|unplugged|stripped)\b/i],
    ['Live', /\b(live|in concert|session)\b/i],
    ['Radio edit', /\bradio (edit|version)\b/i],
    ['Remix', /\b(remix|rmx|mix|vip|bootleg|flip)\b/i],
    ['Instrumental', /\b(instrumental|karaoke|backing track)\b/i],
    ['Slowed', /\b(slowed|reverb)\b/i],
    ['Sped up', /\b(sped[\s-]?up|nightcore)\b/i],
    ['Piano', /\bpiano\b/i],
    ['Orchestral', /\b(orchestral|symphonic|orchestra)\b/i],
    ['Demo', /\bdemo\b/i],
  ];
  // The words after the song's name ("(Acoustic)", "- Live at Wembley", "[Remix]") are where the version is.
  const extra = (title) => {
    const s = String(title || '');
    const parts = [...s.matchAll(/[([]([^)\]]*)[)\]]/g)].map((m) => m[1]);
    const dash = s.match(/\s[-–—|]\s(.+)$/);
    if (dash) parts.push(dash[1]);
    return parts.join(' ');
  };
  const tagOf = (title) => { const x = extra(title); for (const [name, re] of TAGS) if (re.test(x)) return name; return ''; };
  const fold = (s) => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
  // The song's own name: brackets, "- …" and "feat. …" taken off.
  const plain = (title) => String(title || '').replace(/[([][^)\]]*[)\]]/g, ' ').replace(/\s[-–—|]\s.*$/, ' ').replace(/\b(feat|ft|featuring)\b\.?.*$/i, ' ').replace(/\s+/g, ' ').trim();
  const base = (title) => fold(plain(title));
  const artistsOf = (s) => String(s || '').split(/\s*(?:;|,|&|\bx\b|\bfeat\.?|\bft\.?|\bwith\b|\band\b)\s*/i).map(fold).filter(Boolean);
  const sameArtist = (item, now) => {
    const want = new Set(artistsOf(now));
    if (!want.size) return false;
    const names = [...artistsOf(item.artist), ...((item.artistLinks || []).flatMap((a) => artistsOf(a.name)))];
    if (names.some((n) => want.has(n))) return true;
    // Video tiles often carry the channel in their note ("Drowning Pool · 1.2M views").
    return !names.length && artistsOf(String(item.note || '').split(' · ')[0]).some((n) => want.has(n));
  };
  const vidOf = (u) => { const m = String(u || '').match(/[?&]v=([\w-]{11})/); return m ? m[1] : ''; };
  // → [{ ...item, tag }] — other versions of now's song (by its artist), Other performances first.
  function findVersions(sections, now, nowVid) {
    const b = base(now.title), mine = tagOf(now.title);
    if (!b) return [];
    const order = [...(sections || [])].sort((x, y) => (/other (performances|versions)/i.test(y.title) ? 1 : 0) - (/other (performances|versions)/i.test(x.title) ? 1 : 0));
    const out = [], seen = new Set(nowVid ? [nowVid] : []);
    for (const s of order) {
      for (const t of s.items || []) {
        if (t.type !== 'songs' || !t.url) continue;
        const v = vidOf(t.url) || t.url;
        if (seen.has(v)) continue;
        if (base(t.title) !== b || !sameArtist(t, now.artist)) continue;
        const tag = tagOf(t.title) || (/\b(live|acoustic)\b/i.test(t.note || '') ? tagOf(`(${t.note})`) : '');
        if (tag === mine) continue; // the same version (another upload of it)
        seen.add(v);
        out.push({ ...t, tag: tag || (mine ? 'Original' : 'Alt') });
      }
    }
    return out;
  }
  // A search result that is now's song, as first released: same name, same artist, no version words.
  const isOriginal = (row, now) => !!row && !!row.url && base(row.title) === base(now.title) && !tagOf(row.title) && sameArtist(row, now.artist);
  const label = (list) => {
    if (!list.length) return '';
    const first = list.find((x) => x.tag === 'Acoustic') || (list.length === 1 ? list[0] : null);
    const name = first && first.tag !== 'Alt' ? `${first.tag} version` : 'Alt version';
    return list.length > 1 ? `${name} +${list.length - 1}` : name;
  };
  const api = { tagOf, base, plain, sameArtist, findVersions, isOriginal, label };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof document === 'undefined') return;

  // ---------- The button ----------
  const $ = (id) => document.getElementById(id);
  const h = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter((k) => k != null && k !== '')); return n; };
  const clock = (s) => { s = Math.round(Number(s) || 0); return s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : ''; };
  const asItem = (t) => (typeof playItem === 'function' ? playItem(t) : t);
  const btn = $('lp-np-alt'), orig = $('lp-np-orig');
  if (!btn || !orig) return;
  let shownFor = '', seq = 0, list = [], original = null, menu = null;
  const hide = () => { btn.classList.add('hidden'); btn.textContent = ''; orig.classList.add('hidden'); list = []; original = null; closeMenu(); };
  orig.onclick = (e) => { e.stopPropagation(); if (!original) return; closeMenu(); const t = asItem(original); window.Player.play(t, [t], 0); };
  function closeMenu() { if (menu) { menu.remove(); menu = null; btn.setAttribute('aria-expanded', 'false'); } }
  const play = (t) => { closeMenu(); const q = list.map(asItem); const i = Math.max(0, list.indexOf(t)); window.Player.play(q[i], q, i); };
  btn.onclick = (e) => {
    e.stopPropagation();
    if (!list.length) return;
    if (list.length === 1) { play(list[0]); return; }
    if (menu) { closeMenu(); return; }
    menu = h('div', { className: 'lp-alt-menu', role: 'menu' });
    for (const t of list) {
      const it = h('button', { type: 'button', className: 'lp-alt-item', role: 'menuitem', title: `Play ${t.title}` },
        h('b', { textContent: t.tag }), h('span', { textContent: t.title }), h('i', { textContent: clock(t.duration) }));
      it.onclick = (ev) => { ev.stopPropagation(); play(t); };
      if (window.StreamMenu) window.StreamMenu.attach(it, t, list);
      menu.append(it);
    }
    btn.parentElement.append(menu);
    btn.setAttribute('aria-expanded', 'true');
  };
  document.addEventListener('click', (e) => { if (menu && !menu.contains(e.target)) closeMenu(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });

  async function check() {
    const P = window.Player, id = (P && P.songId) || '';
    if (id === shownFor) return;
    shownFor = id;
    hide();
    const now = (P && P.nowInfo) || null;
    if (!id || !now || !now.title || !window.api || !window.api.ytmRelated || (window.NabbitLite && window.NabbitLite.dataSaver)) return; // Data saver: not looked up
    const my = ++seq;
    await new Promise((r) => setTimeout(r, 1200)); // not for songs skipped straight past
    if (my !== seq) return;
    let r;
    try { r = await window.api.ytmRelated({ url: now.url || '', title: now.title, artist: String(now.artist || '').split(/\s*;\s*/)[0], duration: now.duration || 0 }); } catch { return; }
    if (my !== seq || !r || !r.sections) return;
    const artist = now.artist || (r.matched && r.matched.artist) || '';
    const found = findVersions(r.sections, { title: now.title, artist }, r.videoId || vidOf(now.url));
    original = found.find((x) => x.tag === 'Original') || null;
    list = found.filter((x) => x !== original);
    // Playing another version and Related hasn't the original: YouTube Music is searched for it.
    if (!original && tagOf(now.title) && window.api.musicFindYtm) {
      const row = await window.api.musicFindYtm({ kind: 'track', title: plain(now.title), artist: String(artist).split(/\s*;\s*/)[0], ytmOnly: true }).catch(() => null);
      if (my !== seq) return;
      if (isOriginal(row, { title: now.title, artist })) original = { ...row, type: 'songs', tag: 'Original' };
    }
    if (original) {
      orig.title = `Play “${original.title}”${original.artist ? ` by ${original.artist}` : ''}`;
      orig.classList.remove('hidden');
    }
    orig.parentElement.classList.toggle('both', !!(original && list.length));
    if (!list.length) return;
    // " version" is dropped with both buttons up, so the BPM / key beside them isn't cut short.
    const text = label(list), cut = text.match(/^(.*?)( version)(.*)$/);
    btn.textContent = '';
    if (cut) btn.append(cut[1], h('span', { className: 'lp-v', textContent: cut[2] }), cut[3]); else btn.textContent = text;
    btn.title = list.length === 1 ? `Play “${list[0].title}”` : `${list.length} other versions by ${String(artist).split(/\s*;\s*/)[0]}`;
    btn.classList.remove('hidden');
  }
  setInterval(check, 800);
  window.AltVersions = api;
})();
