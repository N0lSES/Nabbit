// The mini library (the play bar's button, or L): your songs in a panel pulled up from the play bar —
// search, sort, double-click (or Enter) plays from there, right-click for Play next / Add to queue. Its
// ⧉ moves it into a window of its own (popout.js) to keep on another screen, with the song playing and
// its buttons along the bottom there.
(() => {
  const $ = (id) => document.getElementById(id);
  const btn = $('lp-minilib');
  if (!btn || !window.Player) return;
  const ROW = 30; // px a row
  const clock = (s) => { s = Math.max(0, Math.round(Number(s) || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const norm = (x) => String(x || '').toLowerCase();
  const nameOf = (t) => t.title || String(t.path || '').split(/[\\/]/).pop().replace(/\.[^.]+$/, '');
  const SORTS = {
    artist: (a, b) => norm(a.albumArtist || a.artist).localeCompare(norm(b.albumArtist || b.artist)) || norm(a.album).localeCompare(norm(b.album)) || (a.disc || 0) - (b.disc || 0) || (a.track || 0) - (b.track || 0) || norm(nameOf(a)).localeCompare(norm(nameOf(b))),
    title: (a, b) => norm(nameOf(a)).localeCompare(norm(nameOf(b))),
    album: (a, b) => norm(a.album).localeCompare(norm(b.album)) || (a.disc || 0) - (b.disc || 0) || (a.track || 0) - (b.track || 0),
  };
  let w = null, d = null, all = [], shown = [], sel = -1, sortBy = 'artist', q = '', timer = 0, src = null, panel = false;
  try { sortBy = localStorage.getItem('nabbit.minilibSort') || 'artist'; } catch { /* default */ }
  if (!SORTS[sortBy]) sortBy = 'artist';

  const el = (tag, cls, text) => { const n = d.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  let ui = null;
  function build() {
    const root = el('div', panel ? 'ml ml-panel' : 'ml');
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-label', 'Mini library');
    const head = el('div', 'ml-head');
    const search = el('input', 'ml-q');
    search.type = 'search'; search.placeholder = 'Search your songs'; search.setAttribute('aria-label', 'Search your songs');
    const sort = el('select', 'ml-sort');
    sort.setAttribute('aria-label', 'Sort by');
    for (const [v, t] of [['artist', 'Artist'], ['album', 'Album'], ['title', 'Title']]) { const o = el('option', null, t); o.value = v; sort.append(o); }
    sort.value = sortBy;
    const count = el('span', 'ml-n');
    const pop = el('button', 'ml-b ml-pop');
    pop.type = 'button';
    pop.innerHTML = '<svg viewBox="0 0 24 24"><path d="M14 4h6v6M20 4l-8 8M18 14v6H4V6h6"/></svg>';
    pop.title = panel ? 'In a window of its own (another screen, …)' : 'Back on the play bar';
    pop.setAttribute('aria-label', pop.title);
    pop.onclick = () => (panel ? toWindow() : toPanel());
    head.append(search, sort, count, pop);
    const list = el('div', 'ml-list');
    list.tabIndex = 0;
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', 'Your songs');
    const spacer = el('div', 'ml-sp');
    list.append(spacer);
    const foot = el('div', 'ml-foot');
    const cover = el('div', 'ml-cover');
    const meta = el('div', 'ml-meta');
    const nt = el('b', 'ml-nt'), na = el('span', 'ml-na');
    meta.append(nt, na);
    const ctl = el('div', 'ml-ctl');
    const mk = (label, svg, id) => { const b = el('button', 'ml-b'); b.type = 'button'; b.setAttribute('aria-label', label); b.title = label; b.innerHTML = svg; b.onclick = () => { const m = $(id); if (m) m.click(); }; return b; };
    const prev = mk('Previous', '<svg viewBox="0 0 24 24"><path d="M6 5v14M18 5 9 12l9 7z"/></svg>', 'lp-prev');
    const play = mk('Play / pause', '<svg viewBox="0 0 24 24"><path class="pl" d="M8 5v14l11-7z"/><path class="pa" d="M8 5v14M16 5v14"/></svg>', 'lp-play');
    const next = mk('Next', '<svg viewBox="0 0 24 24"><path d="M18 5v14M6 5l9 7-9 7z"/></svg>', 'lp-next');
    ctl.append(prev, play, next);
    foot.append(cover, meta, ctl);
    root.append(head, list);
    if (!panel) root.append(foot); // (on the play bar, the bar is right there)
    d.body.append(root);
    ui = { root, search, sort, count, list, spacer, cover, nt, na, play };

    search.addEventListener('input', () => { q = search.value; filter(); });
    search.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); list.focus(); select(Math.max(0, sel)); }
      else if (e.key === 'Enter') { e.preventDefault(); playAt(sel >= 0 ? sel : 0); }
    });
    sort.addEventListener('change', () => { sortBy = sort.value; try { localStorage.setItem('nabbit.minilibSort', sortBy); } catch { /* not kept */ } filter(); });
    list.addEventListener('scroll', paintRows);
    list.addEventListener('click', (e) => { const r = e.target.closest('.ml-row'); if (r) select(Number(r.dataset.i)); });
    list.addEventListener('dblclick', (e) => { const r = e.target.closest('.ml-row'); if (r) playAt(Number(r.dataset.i)); });
    list.addEventListener('contextmenu', (e) => { const r = e.target.closest('.ml-row'); if (!r) return; e.preventDefault(); select(Number(r.dataset.i)); menu(e.clientX, e.clientY); });
    list.addEventListener('keydown', (e) => {
      const page = Math.max(1, Math.floor(list.clientHeight / ROW) - 1);
      const go = { ArrowDown: 1, ArrowUp: -1, PageDown: page, PageUp: -page }[e.key];
      if (go) { e.preventDefault(); select(Math.max(0, Math.min(shown.length - 1, (sel < 0 ? 0 : sel + go)))); }
      else if (e.key === 'Home') { e.preventDefault(); select(0); }
      else if (e.key === 'End') { e.preventDefault(); select(shown.length - 1); }
      else if (e.key === 'Enter') { e.preventDefault(); playAt(sel); }
      else if (e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey && e.key !== ' ') { search.focus(); }
    });
    root.addEventListener('keydown', (e) => { if (e.key === 'Escape' && panel && !d.querySelector('.ml-menu')) { e.preventDefault(); e.stopPropagation(); hide(); btn.focus(); } });
    if (!panel) {
      const dd = d;
      w.addEventListener('resize', paintRows);
      dd.addEventListener('pointerdown', (e) => { const m = dd.querySelector('.ml-menu'); if (m && !m.contains(e.target)) m.remove(); }, true);
    }
  }

  function filter() {
    const words = norm(q).split(/\s+/).filter(Boolean);
    shown = all.filter((t) => t.playable !== false && (!words.length || words.every((x) => norm(`${nameOf(t)} ${t.artist} ${t.album} ${t.albumArtist}`).includes(x))));
    shown.sort(SORTS[sortBy]);
    sel = shown.length ? 0 : -1;
    ui.count.textContent = `${shown.length.toLocaleString()} song${shown.length === 1 ? '' : 's'}`;
    ui.spacer.style.height = `${shown.length * ROW}px`;
    ui.list.scrollTop = 0;
    paintRows();
  }
  function paintRows() {
    if (!ui) return;
    const list = ui.list;
    for (const r of [...list.querySelectorAll('.ml-row')]) r.remove();
    const from = Math.max(0, Math.floor(list.scrollTop / ROW) - 4), to = Math.min(shown.length, Math.ceil((list.scrollTop + list.clientHeight) / ROW) + 4);
    const playing = window.Player.current;
    for (let i = from; i < to; i++) {
      const t = shown[i];
      const r = el('div', `ml-row${i === sel ? ' on' : ''}${playing && playing.path === t.path ? ' now' : ''}`);
      r.dataset.i = String(i);
      r.style.top = `${i * ROW}px`;
      r.setAttribute('role', 'option');
      r.setAttribute('aria-selected', String(i === sel));
      const a = el('span', 'ml-t', nameOf(t));
      const b = el('span', 'ml-a', [t.artist, t.album].filter(Boolean).join(' · '));
      const c = el('span', 'ml-d', t.duration ? clock(t.duration) : '');
      r.append(a, b, c);
      r.title = `${nameOf(t)}${t.artist ? ` — ${t.artist}` : ''}`;
      list.append(r);
    }
  }
  function select(i) {
    if (i < 0 || i >= shown.length) return;
    sel = i;
    const list = ui.list, top = i * ROW;
    if (top < list.scrollTop) list.scrollTop = top;
    else if (top + ROW > list.scrollTop + list.clientHeight) list.scrollTop = top + ROW - list.clientHeight;
    paintRows();
  }
  function playAt(i) { if (i >= 0 && shown[i]) window.Player.playTracks(shown, i); }
  function menu(x, y) {
    const old = d.querySelector('.ml-menu');
    if (old) old.remove();
    const t = shown[sel];
    if (!t) return;
    const m = el('div', 'lp-ctx ml-menu');
    const item = (label, fn) => { const b = el('button', 'lp-ctx-i', label); b.type = 'button'; b.onclick = () => { m.remove(); fn(); }; m.append(b); };
    item('Play', () => playAt(sel));
    item('Play next', () => window.Player.queueTracks([t], true));
    item('Add to queue', () => window.Player.queueTracks([t], false));
    d.body.append(m);
    m.style.left = `${Math.min(x, w.innerWidth - m.offsetWidth - 6)}px`;
    m.style.top = `${Math.min(y, w.innerHeight - m.offsetHeight - 6)}px`;
  }
  // The song playing, along the bottom (from the player's own bar).
  function paintNow() {
    if (!ui) return;
    ui.nt.textContent = ($('lp-np-title') || {}).textContent || 'Nothing playing';
    ui.na.textContent = ($('lp-np-artist') || {}).textContent || '';
    const c = $('lp-cover');
    const bgi = c ? getComputedStyle(c).backgroundImage : '';
    if (ui.cover.style.backgroundImage !== bgi) ui.cover.style.backgroundImage = bgi && bgi !== 'none' ? bgi : '';
    const playBtn = $('lp-play');
    ui.play.classList.toggle('playing', !!(playBtn && /pause/i.test(playBtn.getAttribute('aria-label') || '')));
  }
  async function refresh() {
    let list = [];
    try { list = await window.Player.libraryTracks(); } catch { list = []; }
    if (list === src && all.length) return;
    src = list;
    all = list.slice();
    if (ui) filter();
  }

  // ---------- On the play bar (a panel pulled up from it) ----------
  function placePanel() {
    if (!ui || !panel) return;
    const r = btn.getBoundingClientRect(), bar = document.getElementById('lp-bar').getBoundingClientRect();
    const width = Math.min(440, window.innerWidth - 16);
    ui.root.style.width = `${width}px`;
    ui.root.style.left = `${Math.round(Math.max(8, Math.min(window.innerWidth - width - 8, r.right - width + 40)))}px`;
    ui.root.style.bottom = `${Math.round(window.innerHeight - bar.top)}px`;
    ui.root.style.height = `${Math.round(Math.min(420, bar.top - 48))}px`;
  }
  const outside = (e) => {
    if (!panel || !ui) return;
    const m = d.querySelector('.ml-menu');
    if (m && !m.contains(e.target)) m.remove();
    if (ui.root.contains(e.target) || btn.contains(e.target) || e.target.closest('.ml-menu, .dd-pop')) return;
    hide();
  };
  async function start() {
    build();
    btn.setAttribute('aria-expanded', 'true');
    btn.classList.add('on');
    src = null;
    await refresh();
    if (!ui) return;
    if (panel) placePanel(); else paintNow();
    paintRows();
    ui.search.focus();
    clearInterval(timer);
    // The library changing (a scan, songs added) and the song playing, followed.
    timer = setInterval(() => { refresh(); if (!panel) paintNow(); paintRows(); }, 2000);
  }
  function show() {
    if (ui) { if (!panel && w) w.focus(); return; }
    panel = true; w = window; d = document;
    start();
  }
  function hide() {
    clearInterval(timer);
    const m = d && d.querySelector('.ml-menu');
    if (m) m.remove();
    if (panel && ui) ui.root.remove();
    else if (!panel && w && w !== window) window.NabbitPop.close('library', true);
    ui = null; w = d = null; panel = false;
    btn.setAttribute('aria-expanded', 'false');
    btn.classList.remove('on');
  }
  // ---------- In a window of its own (popout.js) ----------
  function toWindow() {
    const nw = window.NabbitPop && window.NabbitPop.open('library', { title: 'Nabbit · Library', width: 420, height: 640, onClose: () => { if (!panel) { clearInterval(timer); ui = null; w = d = null; btn.setAttribute('aria-expanded', 'false'); btn.classList.remove('on'); } } });
    if (!nw) return;
    const keep = { q, sel };
    if (ui) ui.root.remove();
    ui = null;
    panel = false; w = nw; d = nw.document;
    d.body.classList.add('ml-on');
    start().then(() => { if (ui && keep.q) { ui.search.value = keep.q; q = keep.q; filter(); } });
  }
  function toPanel() {
    if (panel) return;
    const keep = q;
    window.NabbitPop.close('library', true);
    ui = null;
    panel = true; w = window; d = document;
    start().then(() => { if (ui && keep) { ui.search.value = keep; q = keep; filter(); } });
  }
  document.addEventListener('pointerdown', outside, true);
  window.addEventListener('resize', () => { placePanel(); paintRows(); });
  document.addEventListener('nabbit-now', () => { if (!panel) paintNow(); paintRows(); });
  btn.addEventListener('click', () => (ui ? hide() : show()));
  // L: open / close it (not while typing).
  document.addEventListener('keydown', (e) => {
    if ((e.key !== 'l' && e.key !== 'L') || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    const t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || ''))) return;
    if (!document.body.classList.contains('mode-player')) return;
    e.preventDefault();
    if (ui) hide(); else show();
  });
})();
