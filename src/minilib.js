// The mini library (the play bar's button, or L): your songs in the player's right-hand panel (over the
// song playing; pulled up from the play bar when that panel is hidden) — search, sort (by artist or
// album: in album sections), click (or Enter) plays from there, a section's heading plays its album,
// right-click for Play next / Add to queue. Its ⧉ moves it into a window of its own (popout.js) to keep
// on another screen, with the song playing and its buttons along the bottom there.
(() => {
  const $ = (id) => document.getElementById(id);
  const btn = $('lp-minilib');
  if (!btn || !window.Player) return;
  const ROW = 36, HEAD = 40; // px a song, an album's heading
  const clock = (s) => { s = Math.max(0, Math.round(Number(s) || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const norm = (x) => String(x || '').toLowerCase();
  const nameOf = (t) => t.title || String(t.path || '').split(/[\\/]/).pop().replace(/\.[^.]+$/, '');
  // A song's folder (as on disk), and the name of it and of the one it's in.
  const dirOf = (t) => String(t.path || '').replace(/[\\/][^\\/]*$/, '');
  const leaf = (p) => String(p || '').split(/[\\/]/).filter(Boolean).pop() || p;
  const fileName = (t) => String(t.path || '').split(/[\\/]/).pop();
  const SORTS = {
    // By folder (the default): folders in order, then disc, track number and file name within one.
    folder: (a, b) => dirOf(a).toLowerCase().localeCompare(dirOf(b).toLowerCase(), undefined, { numeric: true }) || (a.disc || 0) - (b.disc || 0) || (a.track || 0) - (b.track || 0)
      || fileName(a).localeCompare(fileName(b), undefined, { numeric: true }),
    artist: (a, b) => norm(a.albumArtist || a.artist).localeCompare(norm(b.albumArtist || b.artist)) || norm(a.album).localeCompare(norm(b.album)) || (a.disc || 0) - (b.disc || 0) || (a.track || 0) - (b.track || 0) || norm(nameOf(a)).localeCompare(norm(nameOf(b))),
    title: (a, b) => norm(nameOf(a)).localeCompare(norm(nameOf(b))),
    album: (a, b) => norm(a.album).localeCompare(norm(b.album)) || (a.disc || 0) - (b.disc || 0) || (a.track || 0) - (b.track || 0),
  };
  let w = null, d = null, all = [], shown = [], sel = -1, sortBy = 'folder', q = '', timer = 0, src = null, panel = false, side = false, dock = null;
  // The list as drawn: album headings and songs, each with its top (px); live: index → row on screen.
  let items = [], tops = [0], songAt = [], live = new Map();
  const pics = new Map(); // an album (or a song) → its cover's address ('' none), Promise while asked
  // (a new name for the setting: everyone starts on Folder, the new default)
  try { sortBy = localStorage.getItem('nabbit.minilibSort2') || 'folder'; } catch { /* default */ }
  if (!SORTS[sortBy]) sortBy = 'folder';

  const el = (tag, cls, text) => { const n = d.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  let ui = null;
  function build() {
    const root = el('div', panel ? (side ? `ml ml-panel ml-side${dock ? ' ml-dock' : ''}` : 'ml ml-panel') : 'ml');
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-label', 'Mini library');
    const head = el('div', 'ml-head');
    const search = el('input', 'ml-q');
    search.type = 'search'; search.placeholder = 'Search'; search.setAttribute('aria-label', 'Search your songs');
    const sort = el('select', 'ml-sort');
    sort.setAttribute('aria-label', 'Sort by');
    for (const [v, t] of [['folder', 'Folder'], ['artist', 'Artist'], ['album', 'Album'], ['title', 'Title']]) { const o = el('option', null, t); o.value = v; sort.append(o); }
    sort.value = sortBy;
    const count = el('span', 'ml-n');
    const pop = el('button', 'ml-b ml-pop');
    pop.type = 'button';
    pop.innerHTML = '<svg viewBox="0 0 24 24"><path d="M14 4h6v6M20 4l-8 8M18 14v6H4V6h6"/></svg>';
    pop.title = panel ? 'In a window of its own (another screen, …)' : 'Back in the player';
    pop.setAttribute('aria-label', pop.title);
    pop.onclick = () => (panel ? toWindow() : toPanel());
    // ◎ the song playing: scrolled to and picked out.
    const jump = el('button', 'ml-b ml-pop ml-jump');
    jump.type = 'button'; jump.title = 'Go to the song playing'; jump.setAttribute('aria-label', jump.title);
    jump.innerHTML = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.2" class="dot"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>';
    jump.onclick = () => { if (!jumpToNow()) jump.animate([{ transform: 'translateX(-3px)' }, { transform: 'translateX(3px)' }, { transform: 'none' }], { duration: 200 }); };
    head.append(search, sort, count, jump, pop);
    if (panel && side) {
      const x = el('button', 'ml-b ml-pop ml-x');
      x.type = 'button'; x.title = 'Close (L)'; x.setAttribute('aria-label', 'Close the mini library');
      x.innerHTML = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>';
      x.onclick = () => { hide(); btn.focus(); };
      head.append(x);
    }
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
    const host = panel && side ? dock || document.getElementById('lp-now') : d.body;
    host.append(root);
    ui = { root, search, sort, count, list, spacer, cover, nt, na, play };
    if (dock) { dock.classList.add('has-ml'); placeDock(); }

    search.addEventListener('input', () => { q = search.value; filter(); });
    search.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); list.focus(); select(Math.max(0, sel)); }
      else if (e.key === 'Enter') { e.preventDefault(); playAt(sel >= 0 ? sel : 0); }
    });
    sort.addEventListener('change', () => { sortBy = sort.value; try { localStorage.setItem('nabbit.minilibSort2', sortBy); } catch { /* not kept */ } filter(); });
    list.addEventListener('scroll', paintRows);
    // A click plays from that song; an album's heading plays the album.
    list.addEventListener('click', (e) => {
      const h = e.target.closest('.ml-h');
      if (h) { const k = Number(h.dataset.k); const songs = []; for (let j = k + 1; j < items.length && !items[j].h; j++) songs.push(items[j].t); if (songs.length) window.Player.playTracks(songs, 0); return; }
      const r = e.target.closest('.ml-row');
      if (r) { sel = Number(r.dataset.i); playAt(sel); paintRows(); }
    });
    list.addEventListener('contextmenu', (e) => { const r = e.target.closest('.ml-row'); if (!r) return; e.preventDefault(); select(Number(r.dataset.i)); menu(e.clientX, e.clientY); });
    list.addEventListener('keydown', (e) => {
      const page = Math.max(1, Math.floor(list.clientHeight / ROW) - 2);
      const go = { ArrowDown: 1, ArrowUp: -1, PageDown: page, PageUp: -page }[e.key];
      if (go) { e.preventDefault(); select(Math.max(0, Math.min(shown.length - 1, (sel < 0 ? 0 : sel + go)))); }
      else if (e.key === 'Home') { e.preventDefault(); select(0); }
      else if (e.key === 'End') { e.preventDefault(); select(shown.length - 1); }
      else if (e.key === 'Enter') { e.preventDefault(); playAt(sel); }
      else if (e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey && e.key !== ' ') { search.focus(); }
    });
    root.addEventListener('keydown', (e) => { if (e.key === 'Escape' && panel && !d.querySelector('.ml-menu')) { e.preventDefault(); e.stopPropagation(); hide(); btn.focus(); } });
    // In the right-hand panel: L and the play bar's keys still reach the player.
    if (panel && side) root.addEventListener('keydown', (e) => { if (e.target === search) return; if ((e.key === 'l' || e.key === 'L') && !e.ctrlKey && !e.altKey) { e.preventDefault(); e.stopPropagation(); hide(); btn.focus(); } });
    if (!panel) {
      const dd = d;
      w.addEventListener('resize', paintRows);
      dd.addEventListener('pointerdown', (e) => { const m = dd.querySelector('.ml-menu'); if (m && !m.contains(e.target)) m.remove(); }, true);
    }
  }

  // An album's sections: by artist, then album (or album, then artist); by title, no sections.
  const groupOf = (t) => (sortBy === 'folder' ? `d:${dirOf(t).toLowerCase()}` : `${norm(t.albumArtist || t.artist)}|${norm(t.album)}`);
  function filter() {
    const words = norm(q).split(/\s+/).filter(Boolean);
    shown = all.filter((t) => t.playable !== false && (!words.length || words.every((x) => norm(`${nameOf(t)} ${t.artist} ${t.album} ${t.albumArtist}`).includes(x))));
    shown.sort(SORTS[sortBy]);
    items = []; songAt = []; tops = [0];
    let last = null;
    shown.forEach((t, i) => {
      if (sortBy !== 'title') {
        const g = groupOf(t);
        if (g !== last) { last = g; items.push({ h: true, t }); tops.push(tops[tops.length - 1] + HEAD); }
      }
      songAt[i] = items.length;
      items.push({ t, i });
      tops.push(tops[tops.length - 1] + ROW);
    });
    sel = shown.length ? 0 : -1;
    ui.count.textContent = `${shown.length.toLocaleString()} song${shown.length === 1 ? '' : 's'}`;
    ui.spacer.style.height = `${tops[tops.length - 1]}px`;
    for (const r of live.values()) r.remove();
    live = new Map();
    ui.list.scrollTop = 0;
    paintRows();
  }
  // The first item whose bottom is past y.
  function itemAt(y) {
    let lo = 0, hi = items.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (tops[m + 1] <= y) lo = m + 1; else hi = m; }
    return lo;
  }
  function cover(box, t) {
    // One cover per album (asked once, from its first song shown): songs without an album, their own.
    const k = sortBy === 'folder' ? `f:${dirOf(t).toLowerCase()}` : t.album ? `a:${groupOf(t)}` : `p:${t.path || ''}`;
    // (a row is made before it goes into the list: a cover already known is put on it then)
    const put = (u) => { if (u) { box.style.backgroundImage = `url("${u}")`; box.classList.add('pic'); } };
    const v = pics.get(k);
    if (typeof v === 'string' && v) { put(v); return; }
    if (v === '') pics.delete(k); // none last time: asked again (the player says when to really ask)
    if (!v) pics.set(k, Promise.resolve(window.Player.cover(t)).then((u) => { pics.set(k, u || ''); return u || ''; }).catch(() => { pics.set(k, ''); return ''; }));
    pics.get(k).then(put);
  }
  function makeRow(k) {
    const it = items[k];
    const t = it.t;
    if (it.h) {
      const r = el('div', 'ml-h');
      r.dataset.k = String(k);
      const c = el('span', 'ml-c');
      cover(c, t);
      const tx = el('span', 'ml-ht');
      // A folder: its name, and the folder it's in; an album: its name, artist and year.
      if (sortBy === 'folder') {
        const dir = dirOf(t);
        tx.append(el('b', null, leaf(dir)), el('span', null, leaf(dir.replace(/[\\/][^\\/]*$/, ''))));
        r.title = `Play this folder\n${dir}`;
      } else {
        tx.append(el('b', null, t.album || 'Unknown album'), el('span', null, [t.albumArtist || t.artist, Number(t.year) > 0 ? String(t.year) : ''].filter(Boolean).join(' · ')));
        r.title = `Play ${t.album || 'this album'}`;
      }
      r.append(c, tx);
      return r;
    }
    const r = el('div', 'ml-row');
    r.dataset.i = String(it.i);
    r.setAttribute('role', 'option');
    // Under its album's heading (which has the cover): the track number; sorted by title, its cover.
    let c;
    if (sortBy === 'title') { c = el('span', 'ml-c'); cover(c, t); }
    else c = el('span', 'ml-c ml-n', t.track ? String(t.track) : '');
    const tx = el('span', 'ml-tx');
    // In an album's section: its artist only when it isn't the album's.
    const sub = sortBy === 'title' ? [t.artist, t.album] : [t.artist && t.artist !== (t.albumArtist || t.artist) ? t.artist : null];
    tx.append(el('span', 'ml-t', nameOf(t)));
    const subText = sub.filter(Boolean).join(' · ');
    if (subText) tx.append(el('span', 'ml-a', subText));
    // Explicit: "E" in front of the artist (or the title, when the artist isn't shown).
    if (t.explicit) { const e = el('span', 'exb', 'E'); e.title = 'Explicit'; e.setAttribute('aria-label', 'Explicit'); (tx.querySelector('.ml-a') || tx.querySelector('.ml-t')).prepend(e); }
    r.append(c, tx, el('span', 'ml-d', t.duration ? clock(t.duration) : ''));
    r.title = `${nameOf(t)}${t.artist ? ` — ${t.artist}` : ''}${t.album ? `\n${t.album}` : ''}`;
    return r;
  }
  // Only the rows on screen are in the page; ones still on screen stay as they are (a click lands).
  function paintRows() {
    if (!ui) return;
    const list = ui.list;
    const from = items.length ? Math.max(0, itemAt(list.scrollTop) - 4) : 0;
    const to = items.length ? Math.min(items.length, itemAt(list.scrollTop + list.clientHeight) + 5) : 0;
    for (const [k, r] of live) if (k < from || k >= to) { r.remove(); live.delete(k); }
    const playing = window.Player.current, on = !!window.Player.isPlaying;
    for (let k = from; k < to; k++) {
      let r = live.get(k);
      if (!r) { r = makeRow(k); r.style.top = `${tops[k]}px`; live.set(k, r); list.append(r); }
      const it = items[k];
      if (it.h) continue;
      r.classList.toggle('on', it.i === sel);
      const now = !!(playing && playing.path === it.t.path);
      r.classList.toggle('now', now);
      r.classList.toggle('going', now && on);
      // The song playing: bars bouncing over its cover (still while paused).
      const c = r.querySelector('.ml-c'); // (the cover, or the track number)
      let eq = c && c.querySelector('.ml-eq');
      if (now && c && !eq) { eq = el('b', 'ml-eq'); // (not a span: a cover's spans are hidden once its picture is in)
        eq.append(el('i'), el('i'), el('i')); c.append(eq); }
      else if (!now && eq) eq.remove();
      r.setAttribute('aria-selected', String(it.i === sel));
    }
  }
  // The song playing in the list (if it's in it): picked out, in the middle → whether it was found.
  function jumpToNow() {
    const p = window.Player.current;
    const i = p && p.path ? shown.findIndex((t) => t.path === p.path) : -1;
    if (i < 0 || !ui) return false;
    sel = i;
    const k = songAt[i];
    ui.list.scrollTop = Math.max(0, tops[k] - (ui.list.clientHeight - ROW) / 2);
    paintRows();
    return true;
  }
  function select(i) {
    if (i < 0 || i >= shown.length) return;
    sel = i;
    const list = ui.list, k = songAt[i], top = tops[k];
    // (its album's heading kept in sight above the first song)
    const above = items[k - 1] && items[k - 1].h ? HEAD : 0;
    if (top - above < list.scrollTop) list.scrollTop = top - above;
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
    const again = !!src;
    src = list;
    all = list.slice();
    if (!ui) return;
    // The library changed while it's open: where you were is kept.
    const top = ui.list.scrollTop, keep = shown[sel];
    filter();
    if (again) { ui.list.scrollTop = top; const i = keep ? shown.indexOf(keep) : -1; if (i >= 0) sel = i; paintRows(); }
  }

  // ---------- On the play bar (a panel pulled up from it) ----------
  function placePanel() {
    if (!ui || !panel || side) return;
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
    if (side) return; // (in the right-hand panel it stays until closed)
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
    jumpToNow(); // opened where the song playing is
    ui.search.focus();
    clearInterval(timer);
    // The library changing (a scan, songs added) and the song playing, followed.
    timer = setInterval(() => { refresh(); if (!panel) paintNow(); paintRows(); }, 2000);
  }
  function show() {
    if (ui) { if (!panel && w) w.focus(); return; }
    panel = true; w = window; d = document;
    dock = overlay();
    side = !!dock || sideFree();
    start();
  }
  // Full-screen lyrics or the visualizer over the app (in this window): it docks on their right side,
  // above the play bar, and what they show moves over to make room.
  const overlay = () => document.querySelector('body.fsl-on > .fsl, body.vis-on > .vis');
  function placeDock() {
    if (!ui || !dock) return;
    const bar = dock.querySelector(':scope > .lp-bar');
    ui.root.style.bottom = `${bar ? bar.offsetHeight : 0}px`;
  }
  // The lyrics or the visualizer opened or closed while it's showing: it moves to where it belongs now.
  new MutationObserver(() => {
    if (!ui || !panel) return;
    const want = overlay();
    if (want === dock && (!dock || dock.isConnected)) { placeDock(); return; }
    const keep = q;
    hide();
    show();
    if (keep) setTimeout(() => { if (ui) { ui.search.value = keep; q = keep; filter(); } }, 50);
  }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  // The right-hand panel (the song playing) is on screen: the mini library goes there.
  const sideFree = () => { const n = document.getElementById('lp-now'); return !!(n && n.offsetWidth > 0 && n.offsetHeight > 0); };
  function hide() {
    clearInterval(timer);
    const m = d && d.querySelector('.ml-menu');
    if (m) m.remove();
    if (panel && ui) ui.root.remove();
    if (dock) { dock.classList.remove('has-ml'); dock = null; }
    else if (!panel && w && w !== window) window.NabbitPop.close('library', true);
    for (const r of live.values()) r.remove();
    live = new Map();
    ui = null; w = d = null; panel = false; side = false;
    btn.setAttribute('aria-expanded', 'false');
    btn.classList.remove('on');
  }
  // ---------- In a window of its own (popout.js) ----------
  function toWindow() {
    const nw = window.NabbitPop && window.NabbitPop.open('library', { title: 'Nabbit · Library', width: 420, height: 640, onClose: () => { if (!panel) { clearInterval(timer); ui = null; w = d = null; btn.setAttribute('aria-expanded', 'false'); btn.classList.remove('on'); } } });
    if (!nw) return;
    const keep = { q, sel };
    if (ui) ui.root.remove();
    ui = null; live = new Map();
    if (dock) { dock.classList.remove('has-ml'); dock = null; }
    panel = false; side = false; w = nw; d = nw.document;
    d.body.classList.add('ml-on');
    start().then(() => { if (ui && keep.q) { ui.search.value = keep.q; q = keep.q; filter(); } });
  }
  function toPanel() {
    if (panel) return;
    const keep = q;
    window.NabbitPop.close('library', true);
    ui = null; live = new Map();
    panel = true; w = window; d = document; dock = overlay(); side = !!dock || sideFree();
    start().then(() => { if (ui && keep) { ui.search.value = keep; q = keep; filter(); } });
  }
  document.addEventListener('pointerdown', outside, true);
  window.addEventListener('resize', () => {
    // The right-hand panel came or went (the window's width): the mini library follows.
    if (dock) { placeDock(); paintRows(); return; }
    if (ui && panel && side !== sideFree()) { const keep = q; hide(); show(); if (keep) setTimeout(() => { if (ui) { ui.search.value = keep; q = keep; filter(); } }, 50); return; }
    placePanel(); paintRows();
  });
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
