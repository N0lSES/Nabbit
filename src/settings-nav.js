// Settings: a window over everything (the app dimmed and blurred behind it), not a page of the Toolbox.
// Four categories on the left (General, Look, Music, Downloads) and a search box; each category is a few
// short outlined lists, one row per setting, with the switch, dropdown or button on the right. The big
// sections (Keyboard shortcuts, Nabbit, Soulseek, Last.fm…) are one row with › that opens them as a
// page of their own. The settings themselves are the same (index.html, renderer.js and the rest): this
// only arranges them, by their headings. Remembers the category.
'use strict';
(function () {
  const panel = document.getElementById('settings');
  if (!panel) return;
  // Each category: its sections; a section shows groups (the old sections) in one list, and pages
  // (old sections opened on their own, from a › row).
  const CATS = [
    { id: 'general', name: 'General', hint: 'Account, startup, backup, keys', sections: [
      { name: 'Account', groups: ['Account'] },
      { name: 'Startup', groups: ['Startup', 'Start page'] },
      { name: 'Updates & backup', groups: ['Updates', 'Backup'] },
      { name: 'Window & keys', groups: ['Window'], pages: ['Keyboard shortcuts'] },
      { name: 'Remote & extension', pages: ['Remote access', 'Browser extension', 'Opening files', 'File Explorer'] },
    ] },
    { id: 'look', name: 'Look', hint: 'Theme, glow, Nabbit, plug-ins', sections: [
      { name: 'Appearance', groups: ['Appearance'] },
      { name: 'Nabbit', pages: ['Nabbit'] },
      { name: 'Themes, plug-ins & lights', pages: ['Plug-ins & themes', 'Lights & screens', 'Stream widget'] },
    ] },
    { id: 'music', name: 'Music', hint: 'Playback, streaming, lyrics, sharing', sections: [
      { name: 'Playback', groups: ['Loudness', 'Crossfade'], pages: ['Mini player & song popup', 'In-game overlay', 'Game playlists'] },
      { name: 'Streaming', groups: ['Streaming'] },
      { name: 'Lyrics & song ID', groups: ['Lyrics translation', 'Song identification'] },
      { name: 'What you hear', groups: ['AI music blocker'], pages: ['Disliked & blocked'] },
      { name: 'Sharing', pages: ['Last.fm', 'Discord', 'Discord bot', 'Share links'] },
    ] },
    { id: 'downloads', name: 'Downloads', hint: 'Folders, downloaders, Soulseek', sections: [
      { name: 'Where files go', groups: ['Where results go', 'Downloads'] },
      { name: 'Video Downloader', groups: ['Video Downloader'] },
      { name: 'Converter', groups: ['Converter'] },
      { name: 'Soulseek', pages: ['Soulseek'] },
    ] },
  ];
  // One line under a page's row (and found by search): what's in it.
  const ABOUT = {
    'Keyboard shortcuts': 'Play / pause, next, volume, love, what\'s this song…',
    'Remote access': 'Nabbit\'s own Tailscale: no app needed',
    'Browser extension': 'Send links from your browser',
    'Opening files': 'Nabbit as the default app for music and videos',
    'File Explorer': 'The right-click menu in File Explorer',
    Nabbit: 'His look, singing, comments, voice',
    'Plug-ins & themes': 'Add-ons and themes you installed',
    'Lights & screens': 'SteelSeries screens, SignalRGB, OpenRGB',
    'Stream widget': 'Your dancing Nabbit for OBS',
    'Mini player & song popup': 'The desktop mini player, the popup on media keys',
    'In-game overlay': 'The player over your game, on a shortcut',
    'Game playlists': 'A playlist that plays when a game starts',
    'Disliked & blocked': 'Songs you disliked, artists you blocked',
    'Last.fm': 'Scrobbling, your key',
    Discord: 'What your Discord status shows',
    'Discord bot': 'Your own Nabbit bot in your servers: now playing, commands',
    'Share links': 'Links that let friends listen',
    Soulseek: 'Your account, sharing, what to look for',
  };
  const KEY = 'nabbit.settings.nav';
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { saved = {}; }
  let cat = CATS.some((c) => c.id === saved.cat) ? saved.cat : 'general';
  let page = null; // the group open as a page, or null
  let query = '';
  const keep = () => { try { localStorage.setItem(KEY, JSON.stringify({ cat })); } catch { /* not kept */ } };
  const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  // ---------- The old sections, by their headings ----------
  const groups = [...panel.querySelectorAll('.set-group')].filter((g) => g.parentElement.closest('.set-group') === null).map((g) => {
    const h2 = g.querySelector(':scope > h2');
    const title = h2 ? h2.textContent.trim() : '';
    if (h2) h2.classList.add('sg-gh');
    g.classList.add('sg-g');
    return { g, title, h2, text: '' };
  });
  if (!groups.length) return;
  const byTitle = new Map(groups.map((x) => [x.title, x]));
  // Anything not placed above (a plug-in's section, a new one): General, as pages.
  const placed = new Set(CATS.flatMap((c) => c.sections.flatMap((s) => [...(s.groups || []), ...(s.pages || [])])));
  const extra = groups.filter((x) => !placed.has(x.title)).map((x) => x.title);
  if (extra.length) CATS[0].sections.push({ name: 'More', pages: extra });

  // ---------- The window ----------
  const modal = h('div', 'set-modal hidden');
  modal.id = 'set-modal';
  const backdrop = h('div', 'set-backdrop');
  const win = h('div', 'set-win');
  win.setAttribute('role', 'dialog');
  win.setAttribute('aria-modal', 'true');
  win.setAttribute('aria-label', 'Settings');
  modal.append(backdrop, win);
  document.body.append(modal);

  const head = h('header', 'set-head');
  const t1 = h('h1', 'set-h1', 'Settings');
  const sub = h('span', 'set-saved', 'Saved as you change them');
  const findL = h('label', 'set-find');
  findL.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>';
  const find = h('input');
  find.type = 'search'; find.id = 'st-find'; find.placeholder = 'Find a setting…';
  find.setAttribute('aria-label', 'Find a setting');
  const kbd = h('kbd', '', 'Ctrl F');
  findL.append(find, kbd);
  const close = h('button', 'set-close');
  close.type = 'button';
  close.setAttribute('aria-label', 'Close settings (Esc)');
  close.innerHTML = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M1 1l10 10M11 1L1 11"/></svg><span>Esc</span>';
  head.append(t1, sub, findL, close);

  const body = h('div', 'set-body');
  const rail = h('nav', 'set-rail');
  rail.setAttribute('aria-label', 'Settings categories');
  const btns = CATS.map((c) => {
    const b = h('button', 'set-cat');
    b.type = 'button';
    const t = h('span', 'set-cat-t');
    t.append(h('b', '', c.name), h('i', '', c.hint));
    b.append(h('span', 'set-cat-mark'), t);
    b.addEventListener('click', () => { cat = c.id; page = null; query = ''; find.value = ''; keep(); paint(); body.scrollTop = 0; });
    rail.append(b);
    return b;
  });
  const ver = h('button', 'set-ver', ''); // (a click: what's new in it)
  ver.type = 'button'; ver.title = "What's new in this version"; ver.addEventListener('click', () => { if (window.WhatsNew) window.WhatsNew.show(); });
  rail.append(ver);
  const appVer = document.getElementById('app-version');
  const paintVer = () => { ver.textContent = appVer ? `Nabbit ${appVer.textContent.trim().replace(/^v/i, '')}` : ''; };

  const shell = h('div', 'set-shell');
  shell.append(rail, body);
  win.append(head, shell);
  // The settings panel's own top (its kicker, title and note) isn't needed in here.
  for (const n of panel.querySelectorAll(':scope > .hud-tag, :scope > .hud-title, :scope > .hint')) n.classList.add('hidden');
  panel.classList.add('set-panel');
  body.append(panel);

  // ---------- Each category's lists ----------
  const store = h('div', 'hidden'); // pages' groups while closed
  panel.append(store);
  const catViews = new Map();
  const sectionsOf = new Map(); // group → its section
  for (const c of CATS) {
    const v = h('div', 'set-catview');
    v.append(h('h2', 'set-title', c.name));
    for (const s of c.sections) {
      s.cat = c;
      s.gs = (s.groups || []).map((t) => byTitle.get(t)).filter(Boolean);
      s.ps = (s.pages || []).map((t) => byTitle.get(t)).filter(Boolean);
      if (!s.gs.length && !s.ps.length) continue;
      const sec = h('section', 'sg');
      sec.append(h('h3', 'sg-h', s.name));
      s.list = h('div', 'sg-list');
      s.rows = s.ps.map((x) => {
        const r = h('button', 'sg-page');
        r.type = 'button';
        const t = h('span', 'sg-page-t');
        t.append(h('b', '', x.title), h('i', '', ABOUT[x.title] || ''));
        r.append(t, h('span', 'sg-chev', '›'));
        r.addEventListener('click', () => openPage(x));
        return r;
      });
      for (const x of s.gs) sectionsOf.set(x, s);
      for (const x of s.ps) { sectionsOf.set(x, s); x.isPage = true; store.append(x.g); }
      s.many = s.gs.length > 1;
      sec.append(s.list);
      v.append(sec);
    }
    catViews.set(c.id, v);
    panel.append(v);
  }
  // A page: ‹ back, its name, its settings in one list.
  const pageView = h('div', 'set-pageview hidden');
  const back = h('button', 'set-back');
  back.type = 'button';
  const pageTitle = h('h2', 'set-title', '');
  const pageAbout = h('p', 'set-about', '');
  const pageList = h('div', 'sg-list');
  pageView.append(back, pageTitle, pageAbout, pageList);
  back.addEventListener('click', () => { page = null; paint(); });
  // Search results: every match, in its own list, with where it lives.
  const results = h('div', 'set-results hidden');
  panel.append(pageView, results);

  // Search hits: the rows that have the words (the rest of their section dimmed).
  function unmark() { for (const n of panel.querySelectorAll('.sg-hit, .sg-miss')) n.classList.remove('sg-hit', 'sg-miss'); }
  function mark(x, q) {
    const rows = [...x.g.children].filter((n) => n !== x.h2 && !n.classList.contains('hidden'));
    const hit = rows.filter((n) => n.textContent.toLowerCase().replace(/\s+/g, ' ').includes(q));
    // (Found by the section's name, not a row: the whole section shows as it is.)
    if (!hit.length) return null;
    for (const n of rows) n.classList.add(hit.includes(n) ? 'sg-hit' : 'sg-miss');
    // A note under a row goes with it.
    for (const n of hit) { const nx = n.nextElementSibling; if (nx && nx.classList.contains('hint')) { nx.classList.remove('sg-miss'); nx.classList.add('sg-hit'); } const pv = n.previousElementSibling; if (n.classList.contains('hint') && pv && pv !== x.h2) { pv.classList.remove('sg-miss'); pv.classList.add('sg-hit'); } }
    return hit[0];
  }
  function home() {
    unmark();
    // Every group back where it lives.
    for (const c of CATS) for (const s of c.sections) {
      if (!s.list) continue;
      for (const x of s.gs) { x.g.classList.toggle('sg-many', s.many && x.title !== s.name); s.list.append(x.g); }
      for (const r of s.rows) s.list.append(r);
      for (const x of s.ps) store.append(x.g);
    }
  }
  const words = (x) => (x.text = x.text || `${x.title} ${ABOUT[x.title] || ''} ${x.g.textContent}`.toLowerCase().replace(/\s+/g, ' '));
  const nameOf = (x) => { const s = sectionsOf.get(x); return s ? `${s.cat.name} · ${s.name}` : x.title; };

  function paint() {
    const q = query.trim().toLowerCase();
    home();
    for (const [id, v] of catViews) v.classList.toggle('hidden', !!q || !!page || id !== cat);
    pageView.classList.toggle('hidden', !page || !!q);
    results.classList.toggle('hidden', !q);
    if (page && !q) {
      const s = sectionsOf.get(page);
      back.textContent = `‹ ${s ? s.cat.name : 'Back'}`;
      pageTitle.textContent = page.title;
      pageAbout.textContent = ABOUT[page.title] || '';
      page.g.classList.remove('sg-many');
      pageList.append(page.g);
    }
    if (q) {
      results.textContent = '';
      results.append(h('h2', 'set-title', `“${query.trim()}”`));
      let n = 0, first = null;
      for (const x of groups) {
        if (!words(x).includes(q)) continue;
        n++;
        const hit = mark(x, q);
        if (!first) first = hit;
        const sec = h('section', 'sg');
        sec.append(h('h3', 'sg-h', nameOf(x)));
        const l = h('div', 'sg-list');
        x.g.classList.add('sg-many');
        l.append(x.g);
        sec.append(l);
        results.append(sec);
      }
      if (!n) results.append(h('p', 'set-none', `No setting matches “${query.trim()}”.`));
      if (first) requestAnimationFrame(() => { const r = first.getBoundingClientRect(), b = body.getBoundingClientRect(); if (r.top < b.top || r.bottom > b.bottom) body.scrollTop += r.top - b.top - 80; });
    }
    const curCat = page ? (sectionsOf.get(page) || {}).cat : CATS.find((c) => c.id === cat);
    btns.forEach((b, i) => { const on = !q && curCat === CATS[i]; b.classList.toggle('on', on); b.setAttribute('aria-current', on ? 'page' : 'false'); });
  }
  function openPage(x) {
    page = x;
    const s = sectionsOf.get(x);
    if (s) cat = s.cat.id;
    keep();
    paint();
    body.scrollTop = 0;
  }
  let findTimer = 0;
  find.addEventListener('input', () => { clearTimeout(findTimer); findTimer = setTimeout(() => { query = find.value; paint(); body.scrollTop = 0; }, 120); });
  find.addEventListener('keydown', (e) => { if (e.key === 'Escape' && find.value) { e.stopPropagation(); e.preventDefault(); find.value = ''; query = ''; paint(); } });

  // ---------- Open / close ----------
  // The Settings button (and anything that clicks it) opens the window; whatever you were on stays as
  // it was underneath (the Toolbox tool, or Player mode).
  const tab = document.querySelector('.tab[data-tool="settings"]');
  let before = null, lastFocus = null;
  const remember = () => { before = { tab: document.querySelector('.tab.active:not([data-tool="settings"])'), panel: document.querySelector('.panel.active:not(#settings)') }; };
  if (tab) {
    tab.addEventListener('click', () => { if (modal.classList.contains('hidden')) remember(); }, true);
    // (after renderer.js's own tab switching and the listeners that refresh what Settings shows)
    setTimeout(() => tab.addEventListener('click', () => show()), 0);
  }
  function show() {
    if (before) {
      if (tab) tab.classList.remove('active');
      if (before.tab) before.tab.classList.add('active');
      if (before.panel) before.panel.classList.add('active');
    }
    panel.classList.add('active');
    if (!modal.classList.contains('hidden')) return;
    lastFocus = document.activeElement;
    paintVer();
    modal.classList.remove('hidden');
    document.documentElement.classList.add('set-open');
    paint();
    requestAnimationFrame(() => modal.classList.add('in'));
  }
  function hide() {
    if (modal.classList.contains('hidden')) return;
    modal.classList.remove('in');
    modal.classList.add('hidden');
    document.documentElement.classList.remove('set-open');
    panel.classList.remove('active');
    if (tab) tab.classList.remove('active');
    if (lastFocus && lastFocus.focus && document.contains(lastFocus)) { try { lastFocus.focus({ preventScroll: true }); } catch { /* gone */ } }
  }
  close.addEventListener('click', hide);
  backdrop.addEventListener('mousedown', hide);
  document.addEventListener('keydown', (e) => {
    if (modal.classList.contains('hidden')) return;
    if (e.key === 'Escape' && !e.defaultPrevented) {
      const t = e.target;
      // (a box you're typing in, a shortcut being set: Esc leaves it first)
      if (t && t !== find && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) && !/^(checkbox|radio|range|button)$/.test(t.type)) { t.blur(); return; }
      if (page && !query) { page = null; paint(); return; }
      hide();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); find.focus(); find.select(); }
  });

  // Somewhere in the app sends you to a setting (it scrolls to it): the window opens on it.
  function reveal(el) {
    const x = groups.find((y) => y.g === el || y.g.contains(el));
    if (!x) return;
    if (modal.classList.contains('hidden')) { remember(); show(); }
    const s = sectionsOf.get(x);
    query = ''; find.value = '';
    if (s) cat = s.cat.id;
    page = x.isPage ? x : null;
    keep();
    paint();
  }
  const into = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = function (...a) { if (panel.contains(this)) reveal(this); return into.apply(this, a); };
  // ---------- New since your last version: a “New” tag until you've seen it ----------
  // Ids of new sections (or of a new setting's control). Seen once its category (or page) has been
  // shown and you move on; kept on this PC.
  const NEW = ['st-dbot', 'st-sid', 'st-backup', 'st-startpage', 'st-cf', 'st-glow', 'st-ai', 'st-blocks-group', 'st-lyrtr', 'st-gkeys'];
  const SEEN = 'nabbit.settings.seen';
  let seen = new Set();
  try { seen = new Set(JSON.parse(localStorage.getItem(SEEN) || '[]')); } catch { seen = new Set(); }
  const newOf = new Map(); // id → { cat, tag }
  const tag = () => h('span', 'set-new', 'New');
  for (const id of NEW) {
    if (seen.has(id)) continue;
    const n = document.getElementById(id);
    if (!n || !panel.contains(n)) continue;
    const x = groups.find((y) => y.g === n) || groups.find((y) => y.g.contains(n));
    if (!x) continue;
    const s = sectionsOf.get(x);
    if (!s) continue;
    let t = tag();
    if (x.g === n) {
      if (x.isPage) { const r = s.rows[s.ps.indexOf(x)]; if (r) r.querySelector('.sg-page-t b').append(t); }
      else if (s.many && x.h2) x.h2.append(t);
      else { const hh = s.list.parentElement.querySelector('.sg-h'); if (hh) hh.insertBefore(t, null); }
    } else {
      // A new setting in an old section: on its row.
      let row = n;
      while (row.parentElement && row.parentElement !== x.g) row = row.parentElement;
      const ctl = row.querySelector(':scope > select, :scope > .dd, :scope > input:not([type=checkbox])');
      if (ctl) row.insertBefore(t, ctl); else row.append(t);
    }
    newOf.set(id, { cat: s.cat.id, page: x.isPage ? x : null, t });
  }
  // Their count on each category.
  const catNew = new Map();
  // Mark all as read: every New tag goes at once.
  const readAll = h('button', 'set-readall', 'Mark all as read');
  readAll.type = 'button';
  readAll.title = 'Take the New tags off everything';
  readAll.addEventListener('click', () => { onScreen = [...newOf.keys()]; noteSeen(); });
  rail.insertBefore(readAll, ver);
  function paintNew() {
    readAll.classList.toggle('hidden', !newOf.size);
    for (const b of btns) { const o = b.querySelector('.set-new'); if (o) o.remove(); }
    CATS.forEach((c, i) => { const k = [...newOf.values()].filter((v) => v.cat === c.id).length; if (k) btns[i].querySelector('.set-cat-t b').append(h('span', 'set-new', k > 1 ? `${k} new` : 'New')); });
  }
  // What's on screen now counts as seen once you move on (another category, a page, or closing).
  let onScreen = [];
  function noteSeen() {
    if (!onScreen.length) return;
    for (const id of onScreen) { seen.add(id); const v = newOf.get(id); if (v) { v.t.remove(); newOf.delete(id); } }
    onScreen = [];
    try { localStorage.setItem(SEEN, JSON.stringify([...seen])); } catch { /* next time */ }
    paintNew();
  }
  function trackSeen() {
    if (modal.classList.contains('hidden') || query) return;
    const now = [...newOf].filter(([, v]) => (page ? v.page === page : v.cat === cat && !v.page)).map(([id]) => id);
    if (now.join() !== onScreen.join()) { noteSeen(); onScreen = now; }
  }
  const paint0 = paint;
  paint = function () { paint0(); trackSeen(); };
  const hide0 = hide;
  hide = function () { noteSeen(); hide0(); };
  close.removeEventListener('click', hide0);
  close.addEventListener('click', () => hide());
  backdrop.removeEventListener('mousedown', hide0);
  backdrop.addEventListener('mousedown', () => hide());
  paintNew();
  paint();
  window.SettingsNav = { reveal, open: () => { remember(); show(); }, close: hide, show: (id) => { cat = id; page = null; query = ''; find.value = ''; keep(); remember(); show(); paint(); } };
})();
