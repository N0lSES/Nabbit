// Settings, easier to find your way around: a rail of categories on the left with a search box, and
// each section folded to one line (its name and what's in it) that opens with a click. Searching looks
// through every category at once and opens what matches. The sections themselves are the same
// (index.html, renderer.js): this only arranges them. Remembers the category and the open sections.
'use strict';
(function () {
  const panel = document.getElementById('settings');
  if (!panel) return;
  const CATS = [
    { id: 'general', name: 'General', hint: 'Account, startup, updates, window', titles: ['Account', 'Startup', 'Updates', 'Window'] },
    { id: 'look', name: 'Look & Nabbit', hint: 'Theme, accent, your Nabbit', titles: ['Appearance', 'Plug-ins & themes', 'Nabbit'] },
    { id: 'play', name: 'Playback', hint: 'Loudness, streaming, mini player', titles: ['Loudness', 'Streaming', 'Mini player & song popup', 'In-game overlay', 'Game playlists'] },
    { id: 'connect', name: 'Connections', hint: 'Discord, stream widget, Last.fm, lights', titles: ['Discord', 'Stream widget', 'Last.fm', 'Remote access', 'Share links', 'Lights & screens', 'Browser extension'] },
    { id: 'files', name: 'Files & downloads', hint: 'Where things go, Soulseek', titles: ['Where results go', 'Downloads', 'Video Downloader', 'Soulseek', 'Converter', 'File Explorer'] },
  ];
  // One line under each section's name: what you'll find in it.
  const ABOUT = {
    Account: 'Your Nabbit login, what\'s connected, the lock',
    'Remote access': 'Nabbit\'s own Tailscale: no app needed',
    Startup: 'Start with Windows, start in the tray',
    Updates: 'New versions, one click to install',
    Window: 'The tray, media keys',
    Appearance: 'Light or dark, accent colour, pixel font, effects',
    'Plug-ins & themes': 'Add-ons and themes you installed',
    Nabbit: 'His look, singing, comments, voice',
    'File Explorer': 'The right-click menu in File Explorer',
    Loudness: 'Even out loudness, output limiter',
    'Game playlists': 'A playlist that plays when a game starts',
    'Mini player & song popup': 'The desktop mini player, the popup on media keys',
    'Lights & screens': 'SteelSeries screens, SignalRGB, OpenRGB',
    Streaming: 'YouTube Music, SoundCloud and your server',
    'Last.fm': 'Scrobbling, your key',
    'Share links': 'Links that let friends listen',
    Discord: 'What your Discord status shows',
    'Stream widget': 'Your dancing Nabbit for OBS',
    'In-game overlay': 'The player over your game, on a shortcut',
    'Where results go': 'Nabbit folders, one folder, or next to the original',
    Downloads: 'Downloads and the Downloader',
    'Video Downloader': 'SponsorBlock, chapters, pauses, copied links',
    Soulseek: 'Your account, sharing, what to look for',
    Converter: 'Converting files',
    'Browser extension': 'Send links from your browser',
  };
  const KEY = 'nabbit.settings.nav';
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { saved = {}; }
  const keep = () => { try { localStorage.setItem(KEY, JSON.stringify({ cat, open: [...open] })); } catch { /* not kept */ } };
  let cat = CATS.some((c) => c.id === saved.cat) ? saved.cat : 'general';
  const open = new Set(Array.isArray(saved.open) ? saved.open : []);
  let query = '';

  const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const all = [...panel.querySelectorAll('.set-group')].filter((g) => g.parentElement.closest('.set-group') === null);
  if (!all.length) return;

  // ----- The sections: a header button (name, what's in it, ▸) over the rest, which folds -----
  const sections = all.map((g) => {
    const h2 = g.querySelector(':scope > h2');
    const title = h2 ? h2.textContent.trim() : '';
    const c = CATS.find((x) => x.titles.includes(title)) || CATS[0];
    const body = h('div', 'st-body');
    body.id = `st-body-${Math.random().toString(36).slice(2, 8)}`;
    for (const n of [...g.childNodes]) if (n !== h2) body.append(n);
    const head = h('button', 'st-fold');
    head.type = 'button';
    head.setAttribute('aria-controls', body.id);
    const txt = h('span', 'st-fold-t');
    txt.append(h('span', 'st-fold-name', title), h('span', 'st-fold-where', ''), h('span', 'st-fold-about', ABOUT[title] || ''));
    head.append(h('span', 'st-fold-chev', '▸'), txt);
    if (h2) { h2.classList.add('st-fold-h'); h2.textContent = ''; h2.append(head); g.prepend(h2); } else g.prepend(head);
    g.append(body);
    g.classList.add('st-sec');
    const s = { g, title, cat: c, body, head, text: '' };
    head.addEventListener('click', () => {
      if (query) return; // while searching, what matches stays open
      if (open.has(title)) open.delete(title); else open.add(title);
      keep();
      paint();
    });
    return s;
  });
  // What a search looks through: each section's words (its name, its labels and notes).
  const words = (s) => (s.text = s.text || `${s.title} ${ABOUT[s.title] || ''} ${s.body.textContent}`.toLowerCase().replace(/\s+/g, ' '));

  // ----- The layout: the rail (search + categories) beside the sections -----
  const wrap = h('div', 'st-shell');
  const rail = h('nav', 'st-rail');
  rail.setAttribute('aria-label', 'Settings categories');
  const findL = h('label', 'st-rail-l', '■ Find a setting');
  const find = h('input', 'st-find');
  find.type = 'search'; find.id = 'st-find'; find.placeholder = 'Discord, accent, folders…';
  findL.htmlFor = 'st-find';
  const catL = h('div', 'st-rail-l', '■ Categories');
  const catBox = h('div', 'st-cats');
  const btns = CATS.map((c) => {
    const b = h('button', 'st-cat');
    b.type = 'button';
    const t = h('span', 'st-cat-t');
    t.append(h('span', 'st-cat-n', c.name), h('span', 'st-cat-h', c.hint));
    b.append(t, h('span', 'st-cat-c', String(sections.filter((s) => s.cat === c).length)));
    const go = () => { cat = c.id; query = ''; find.value = ''; keep(); paint(); main.scrollTop = 0; panel.scrollTop = 0; };
    b.addEventListener('click', () => {
      go();
      // Back / forward: each category of Settings.
      if (window.Nav) window.Nav.record(`settings:${c.id}`, () => { const t = document.querySelector('.tab[data-tool="settings"]'); if (t && !t.classList.contains('active')) { if (window.Player && window.Player.toToolbox) window.Player.toToolbox(); t.click(); } go(); });
    });
    catBox.append(b);
    return b;
  });
  rail.append(findL, find, catL, catBox);
  const main = h('div', 'st-main');
  const top = h('div', 'st-top');
  const head = h('div', 'st-top-t');
  const kicker = h('span', 'st-kicker', '');
  const title = h('h2', 'st-cat-title', '');
  head.append(kicker, title);
  const acts = h('div', 'st-top-b');
  const openAll = h('button', 'ghost small', 'Open all');
  const foldAll = h('button', 'ghost small', 'Fold all');
  openAll.type = foldAll.type = 'button';
  openAll.addEventListener('click', () => { for (const s of sections) if (s.cat.id === cat) open.add(s.title); keep(); paint(); });
  foldAll.addEventListener('click', () => { for (const s of sections) if (s.cat.id === cat) open.delete(s.title); keep(); paint(); });
  acts.append(openAll, foldAll);
  top.append(head, acts);
  const none = h('p', 'hint st-none hidden', '');
  main.append(top, none);
  all[0].before(wrap);
  // In each category, in its own order (Discord first among Connections, and so on).
  const rank = (x) => CATS.indexOf(x.cat) * 100 + Math.max(0, x.cat.titles.indexOf(x.title));
  for (const s of [...sections].sort((a, b) => rank(a) - rank(b))) main.append(s.g);
  wrap.append(rail, main);

  function paint() {
    const q = query.trim().toLowerCase();
    let shown = 0;
    for (const s of sections) {
      const vis = q ? words(s).includes(q) : s.cat.id === cat;
      const isOpen = q ? vis : open.has(s.title);
      s.g.classList.toggle('st-hide', !vis);
      s.g.classList.toggle('st-open', isOpen);
      s.body.hidden = !isOpen;
      s.head.setAttribute('aria-expanded', String(isOpen));
      s.head.querySelector('.st-fold-where').textContent = q && vis ? ` · in ${s.cat.name}` : '';
      if (vis) shown++;
    }
    btns.forEach((b, i) => { const on = !q && CATS[i].id === cat; b.classList.toggle('on', on); b.setAttribute('aria-current', on ? 'true' : 'false'); });
    const c = CATS.find((x) => x.id === cat);
    kicker.textContent = q ? 'Search' : `■ ${sections.filter((s) => s.cat === c).length} sections`;
    title.textContent = q ? `“${query.trim()}”` : c.name;
    acts.classList.toggle('hidden', !!q);
    none.classList.toggle('hidden', !(q && !shown));
    none.textContent = q && !shown ? `No setting matches “${query.trim()}”.` : '';
  }
  find.addEventListener('input', () => { query = find.value; paint(); });
  find.addEventListener('keydown', (e) => { if (e.key === 'Escape' && find.value) { e.stopPropagation(); find.value = ''; query = ''; paint(); } });

  // Somewhere in the app sends you to a setting (it scrolls to it): its category
  // shows and its section opens first.
  function reveal(el) {
    const s = sections.find((x) => x.g === el || x.g.contains(el));
    if (!s) return;
    let changed = false;
    if (!query && s.cat.id !== cat) { cat = s.cat.id; changed = true; }
    if (!query && !open.has(s.title)) { open.add(s.title); changed = true; }
    if (query && s.g.classList.contains('st-hide')) { query = ''; find.value = ''; cat = s.cat.id; open.add(s.title); changed = true; }
    if (changed) { keep(); paint(); }
  }
  const into = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = function (...a) { if (panel.contains(this)) reveal(this); return into.apply(this, a); };
  // Ctrl+F in Settings: the search box.
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f' && panel.classList.contains('active') && panel.offsetParent) { e.preventDefault(); find.focus(); find.select(); }
  });
  paint();
  window.SettingsNav = { reveal, show: (id) => { cat = id; query = ''; find.value = ''; keep(); paint(); } };
})();
