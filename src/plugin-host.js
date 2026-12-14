// Plug-ins, the rest of what they can do (extensions-ui.js runs them; extensions.js lists the permissions).
// Each plug-in is still a worker of its own with no page, files or network of its own: everything below
// happens here, on its behalf, and only with the permission it asked for and you allowed.
//
//   player   the music: play, pause, seek, volume, the queue, play your songs; 'time' each second
//   library  your music library and playlists (read)
//   video    the video player: what's on, pause, seek, open one of your videos; 'video' events
//   ui       buttons on the play bar and the video bar, items in a song's right-click menu, keyboard
//            shortcuts, windows of its own (HTML with forms, or a canvas it draws on), dialogs
//   style    CSS of its own over Nabbit's look (nothing from the internet in it)
//   audio    the music's spectrum, loudness and beat, up to 30 times a second
//   files    open a file you pick, save one where you say
//   clipboard   copy text;   links   open a web page in your browser;   notify   messages and notifications
//   (no permission) app: which section is showing; bus: messages between plug-ins; settings: its own
//   settings (plugin.json "settings"), shown under it in Settings → Plug-ins & themes.
(() => {
  const api = window.api;
  const $ = (id) => document.getElementById(id);
  const h = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter((k) => k != null && k !== '' && k !== false)); return n; };
  const toast = (t) => { if (window.Player && window.Player.toast) window.Player.toast(t); };
  const list = () => (window.NabbitPlugins ? window.NabbitPlugins.running : new Map());
  const has = (p, perm) => p && p.manifest && p.manifest.permissions.includes(perm);
  const send = (p, name, data) => { try { p.worker.postMessage({ t: 'event', name, data }); } catch { /* stopped */ } };
  const each = (perm, name, data) => { for (const [, p] of list()) if (!perm || has(p, perm)) send(p, name, data); };
  const num = (v, lo, hi, d = 0) => { const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
  const str = (v, n) => String(v == null ? '' : v).slice(0, n);

  // What each plug-in has added (taken away when it stops): id → { buttons, menus, keys, windows, style, watch }
  const added = new Map();
  const mine = (id) => { if (!added.has(id)) added.set(id, { buttons: new Map(), menus: new Map(), keys: new Map(), windows: new Map(), style: null, watch: 0 }); return added.get(id); };

  // ---------- HTML from a plug-in: plain tags and simple forms, nothing that runs ----------
  const TAGS = new Set(['P', 'B', 'I', 'U', 'S', 'EM', 'STRONG', 'MARK', 'H1', 'H2', 'H3', 'H4', 'UL', 'OL', 'LI', 'BR', 'SPAN', 'DIV', 'SECTION', 'BUTTON', 'A', 'IMG', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TD', 'TH', 'CODE', 'SMALL', 'HR', 'PRE', 'BLOCKQUOTE', 'DETAILS', 'SUMMARY', 'PROGRESS', 'METER', 'LABEL', 'INPUT', 'SELECT', 'OPTION', 'TEXTAREA', 'FIELDSET', 'LEGEND']);
  const INPUTS = new Set(['text', 'number', 'range', 'checkbox', 'radio', 'color', 'search', 'date', 'time']);
  // Its own look: a few safe properties in style="" (no url(), no positions outside its box).
  const STYLE_OK = /^(color|background(-color)?|font-(size|weight|style|family)|text-(align|decoration|transform)|letter-spacing|line-height|margin(-(top|bottom|left|right))?|padding(-(top|bottom|left|right))?|border(-(top|bottom|left|right))?(-(color|width|style|radius))?|border-radius|width|height|max-width|max-height|min-width|min-height|display|flex(-(direction|wrap|grow|shrink|basis))?|gap|align-items|justify-content|grid-template-columns|opacity|white-space|overflow|vertical-align)$/;
  function cleanStyle(s) {
    return String(s || '').split(';').map((d) => d.split(':')).filter((kv) => kv.length === 2 && STYLE_OK.test(kv[0].trim().toLowerCase()) && !/url\s*\(|expression|javascript:|@|\\/i.test(kv[1])).map(([k, v]) => `${k.trim()}: ${v.trim().slice(0, 120)}`).join('; ');
  }
  function clean(html, onAction) {
    const doc = new DOMParser().parseFromString(`<div>${String(html || '').slice(0, 300000)}</div>`, 'text/html');
    const walk = (node) => {
      for (const c of [...node.childNodes]) {
        if (c.nodeType === 3) continue;
        if (c.nodeType !== 1 || !TAGS.has(c.tagName)) { if (c.nodeType === 1 && !/^(SCRIPT|STYLE|IFRAME|OBJECT|EMBED|LINK|META|FORM|BASE|SVG|MATH|TEMPLATE)$/.test(c.tagName)) { walk(c); c.replaceWith(...c.childNodes); } else c.remove(); continue; }
        const g = (a) => c.getAttribute(a);
        const keep = {};
        if (c.tagName === 'A' && /^https:\/\//i.test(g('href') || '')) keep.href = g('href');
        if (c.tagName === 'IMG' && /^(https:|data:image\/(png|jpe?g|gif|webp);)/i.test(g('src') || '')) { keep.src = g('src'); if (g('alt')) keep.alt = str(g('alt'), 200); }
        if (g('data-action')) keep['data-action'] = str(g('data-action'), 60);
        if (g('data-field')) keep['data-field'] = str(g('data-field'), 60).replace(/[^\w.-]/g, '');
        if (g('style')) { const st = cleanStyle(g('style')); if (st) keep.style = st; }
        if (g('class')) { const cl = g('class').split(/\s+/).filter((x) => /^(ghost|primary|small|hint|muted)$/.test(x)).join(' '); if (cl) keep.class = cl; }
        if (g('title')) keep.title = str(g('title'), 200);
        if (/^(INPUT|SELECT|TEXTAREA|OPTION|PROGRESS|METER)$/.test(c.tagName)) {
          for (const a of ['value', 'min', 'max', 'step', 'placeholder', 'rows', 'name', 'low', 'high', 'optimum']) if (g(a) != null) keep[a] = str(g(a), 2000);
          for (const a of ['checked', 'selected', 'disabled', 'multiple']) if (c.hasAttribute(a)) keep[a] = '';
          if (c.tagName === 'INPUT') keep.type = INPUTS.has((g('type') || 'text').toLowerCase()) ? (g('type') || 'text').toLowerCase() : 'text';
        }
        if (c.tagName === 'TD' || c.tagName === 'TH') for (const a of ['colspan', 'rowspan']) if (/^\d{1,2}$/.test(g(a) || '')) keep[a] = g(a);
        for (const a of [...c.attributes]) c.removeAttribute(a.name);
        for (const [k, v] of Object.entries(keep)) c.setAttribute(k, v);
        if (c.tagName === 'BUTTON') { c.type = 'button'; if (!c.className) c.className = 'ghost small'; }
        walk(c);
      }
    };
    const root = doc.body.firstChild;
    walk(root);
    const frag = document.createDocumentFragment();
    frag.append(...root.childNodes);
    for (const a of frag.querySelectorAll('a[href]')) a.addEventListener('click', (e) => { e.preventDefault(); api.openExternal(a.getAttribute('href')); });
    if (onAction) {
      // A button (or a field marked data-action, as it changes) → the plug-in, with every field's value.
      const holder = h('div', { className: 'pg-html' });
      holder.append(frag);
      const values = () => { const o = {}; for (const f of holder.querySelectorAll('[data-field]')) o[f.getAttribute('data-field')] = f.type === 'checkbox' ? f.checked : f.type === 'radio' ? (f.checked ? f.value : o[f.getAttribute('data-field')]) : f.type === 'number' || f.type === 'range' ? Number(f.value) : f.value; return o; };
      for (const b of holder.querySelectorAll('button[data-action]')) b.addEventListener('click', () => onAction(b.getAttribute('data-action'), values()));
      for (const f of holder.querySelectorAll('input[data-action], select[data-action], textarea[data-action]')) f.addEventListener(f.type === 'range' || f.tagName === 'TEXTAREA' || f.type === 'text' ? 'input' : 'change', () => onAction(f.getAttribute('data-action'), values()));
      return holder;
    }
    return frag;
  }

  // ---------- Windows of its own (HTML or a canvas), and dialogs ----------
  let zTop = 900;
  function makeWindow(id, p, wid, o) {
    const a = mine(id);
    const old = a.windows.get(wid);
    if (old) { old.el.remove(); a.windows.delete(wid); }
    if (a.windows.size >= 8) throw new Error('A plug-in can have 8 windows at most.');
    const w = num(o.width, 160, 1400, 360), ht = num(o.height, 80, 1000, 0);
    const el = h('div', { className: 'pg-win', role: 'dialog' });
    el.setAttribute('aria-label', str(o.title, 80) || p.manifest.name);
    const head = h('div', { className: 'pg-win-h' }, h('b', { textContent: str(o.title, 80) || p.manifest.name }), h('span', { className: 'pg-win-who', textContent: p.manifest.name }));
    const x = h('button', { type: 'button', className: 'pg-win-x', textContent: '✕', title: 'Close' });
    x.setAttribute('aria-label', 'Close');
    head.append(x);
    const body = h('div', { className: 'pg-win-b' });
    el.append(head, body);
    el.style.width = `${w}px`;
    if (ht) body.style.height = `${ht}px`;
    const n = a.windows.size + [...added.values()].reduce((s, v) => s + v.windows.size, 0);
    el.style.left = `${num(o.x, 0, innerWidth - 80, Math.min(innerWidth - w - 24, 120 + n * 28))}px`;
    el.style.top = `${num(o.y, 0, innerHeight - 60, 90 + n * 28)}px`;
    el.style.zIndex = String(++zTop);
    el.addEventListener('pointerdown', () => { el.style.zIndex = String(++zTop); });
    // Dragged by its title bar, kept on screen.
    head.addEventListener('pointerdown', (e) => {
      if (e.target === x) return;
      const r = el.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
      head.setPointerCapture(e.pointerId);
      const mv = (ev) => { el.style.left = `${Math.max(0, Math.min(innerWidth - 60, ev.clientX - dx))}px`; el.style.top = `${Math.max(0, Math.min(innerHeight - 30, ev.clientY - dy))}px`; };
      const up = () => { head.removeEventListener('pointermove', mv); head.removeEventListener('pointerup', up); };
      head.addEventListener('pointermove', mv);
      head.addEventListener('pointerup', up);
    });
    const win = { el, body, kind: 'html' };
    x.onclick = () => { el.remove(); a.windows.delete(wid); send(p, 'ui:close', { id: wid }); };
    a.windows.set(wid, win);
    document.body.append(el);
    return win;
  }
  function fill(win, id, p, wid, html) {
    win.body.textContent = '';
    win.body.append(clean(html, (action, values) => send(p, 'ui:action', { window: wid, action, values })));
  }
  function dialog(p, o) {
    return new Promise((resolve) => {
      const back = h('div', { className: 'pg-dlg-back' });
      const box = h('div', { className: 'pg-dlg', role: 'dialog' });
      box.setAttribute('aria-modal', 'true');
      box.setAttribute('aria-label', str(o.title, 80) || p.manifest.name);
      const content = clean(o.html || (o.text ? `<p>${String(o.text).replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]))}</p>` : ''), null);
      const holder = h('div', { className: 'pg-html' });
      holder.append(content);
      const values = () => { const r = {}; for (const f of holder.querySelectorAll('[data-field]')) r[f.getAttribute('data-field')] = f.type === 'checkbox' ? f.checked : f.type === 'number' || f.type === 'range' ? Number(f.value) : f.value; return r; };
      const done = (button) => { back.remove(); resolve({ button, values: values() }); };
      const btns = (Array.isArray(o.buttons) && o.buttons.length ? o.buttons : ['OK']).slice(0, 4).map((b, i, all) => { const el = h('button', { type: 'button', className: i === all.length - 1 ? 'primary' : 'ghost', textContent: str(b, 40) }); el.onclick = () => done(str(b, 40)); return el; });
      box.append(h('div', { className: 'pg-win-h' }, h('b', { textContent: str(o.title, 80) || p.manifest.name }), h('span', { className: 'pg-win-who', textContent: p.manifest.name })), h('div', { className: 'pg-win-b' }, holder), h('div', { className: 'pg-dlg-btns' }, ...btns));
      back.append(box);
      back.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); done(null); } });
      back.addEventListener('pointerdown', (e) => { if (e.target === back) done(null); });
      document.body.append(back);
      (holder.querySelector('input, select, textarea') || btns[btns.length - 1]).focus();
    });
  }

  // ---------- Buttons on the bars ----------
  const SLOTS = { playbar: () => { const b = $('lp-plug'); return b ? { parent: b.parentNode, before: b } : null; }, video: () => { const g = $('vp-gear'); return g ? { parent: g.parentNode, before: g } : null; } };
  function addButton(id, p, bid, o) {
    const a = mine(id);
    const where = SLOTS[o.where] ? o.where : 'playbar';
    const slot = SLOTS[where]();
    if (!slot) throw new Error('That place isn\'t there.');
    const old = a.buttons.get(bid);
    if (old) old.remove();
    if (a.buttons.size >= 6) throw new Error('A plug-in can add 6 buttons at most.');
    const b = h('button', { type: 'button', className: where === 'video' ? 'vp-b pg-btn' : 'lp-ico pg-btn', textContent: str(o.label, 4) || '★', title: `${str(o.title, 80) || str(o.label, 20)} (${p.manifest.name})` });
    b.setAttribute('aria-label', str(o.title, 80) || str(o.label, 20) || p.manifest.name);
    b.dataset.plugin = id;
    b.onclick = (e) => { e.stopPropagation(); send(p, 'ui:button', { id: bid }); };
    slot.parent.insertBefore(b, slot.before);
    a.buttons.set(bid, b);
    repaintMenu();
  }

  // ---------- Keyboard shortcuts ----------
  const keyName = (e) => [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Meta', e.key.length === 1 ? e.key.toUpperCase() : e.key].filter(Boolean).join('+');
  const rank = (k) => { const i = ['Ctrl', 'Alt', 'Shift', 'Meta'].indexOf(k); return i < 0 ? 9 : i; };
  const normKeys = (k) => String(k || '').split('+').map((x) => x.trim()).filter(Boolean).map((x) => (/^(ctrl|control)$/i.test(x) ? 'Ctrl' : /^alt$/i.test(x) ? 'Alt' : /^shift$/i.test(x) ? 'Shift' : /^(meta|cmd|win)$/i.test(x) ? 'Meta' : x.length === 1 ? x.toUpperCase() : x[0].toUpperCase() + x.slice(1))).sort((a, b) => rank(a) - rank(b)).join('+');
  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.repeat || !added.size) return;
    const t = e.target;
    if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) return;
    const k = keyName(e);
    for (const [id, a] of added) for (const [kid, keys] of a.keys) if (keys === k) { const p = list().get(id); if (p) { e.preventDefault(); send(p, 'ui:key', { id: kid }); return; } }
  });

  // ---------- The section showing, and the video ----------
  let lastMode = '', lastVideo = '', lastVPlaying = null;
  const appMode = () => (window.NabbitMode && window.NabbitMode.get ? window.NabbitMode.get() : document.body.dataset.mode || '');
  const videoNow = () => {
    const V = window.VideoPlayer, c = V && V.current;
    if (!c) return null;
    return { file: c.file, name: String(c.file || '').split(/[\\/]/).pop(), t: c.t, duration: c.d, playing: !!V.playing };
  };
  setInterval(() => {
    if (!list().size) return;
    const m = appMode();
    if (m !== lastMode) { lastMode = m; each('', 'mode', { mode: m }); }
    const P = window.Player;
    if (P && P.isPlaying) each('player', 'time', { t: P.playTime || 0, duration: P.duration || 0 });
    const v = videoNow();
    const vk = v ? v.file : '';
    if (vk !== lastVideo) { lastVideo = vk; each('video', 'video', v); }
    if (v && v.playing !== lastVPlaying) { lastVPlaying = v.playing; each('video', 'video-state', { playing: v.playing, t: v.t }); }
    if (v && v.playing) each('video', 'video-time', { t: v.t, duration: v.duration });
  }, 1000);

  // ---------- The music's sound, to plug-ins watching it ----------
  let audioT = 0;
  function audioLoop() {
    clearTimeout(audioT);
    let fps = 0;
    for (const [, a] of added) fps = Math.max(fps, a.watch);
    if (!fps) return;
    const F = window.PlayerFx;
    const data = F ? { bands: F.bands ? F.bands() : null, energy: F.energy ? F.energy() : null, pulse: F.pulse ? F.pulse() : null, rms: F.rms ? F.rms() : null } : null;
    if (data && data.bands) data.bands = Array.from(data.bands, (x) => Math.round(x * 1000) / 1000);
    for (const [id, a] of added) if (a.watch) { const p = list().get(id); if (p && has(p, 'audio')) send(p, 'audio', data); }
    audioT = setTimeout(audioLoop, 1000 / fps);
  }

  // ---------- Your library, for plug-ins ----------
  const songOut = (t) => ({ path: t.path, title: t.title || String(t.path || '').split(/[\\/]/).pop(), artist: t.artist || '', album: t.album || '', albumArtist: t.albumArtist || '', year: t.year || 0, genre: t.genre || '', track: t.track || 0, duration: t.duration || 0, loved: !!t.loved });
  async function tracks() { return window.Player && window.Player.libraryTracks ? (await window.Player.libraryTracks()).filter((t) => t && t.playable) : []; }
  async function trackOf(x) {
    const path = typeof x === 'string' ? x : x && x.path;
    if (!path) throw new Error('Give a song from your library (its path).');
    const t = (await tracks()).find((s) => s.path === path);
    if (!t) throw new Error('That song isn\'t in your library.');
    return t;
  }

  // Your videos (the folders Nabbit looks through): [{ file, name, show, season, episode }]
  async function yourVideos() {
    const r = await api.vpShows(false);
    const out = [];
    for (const sh of (r && r.shows) || []) for (const se of sh.seasons) for (const e of se.eps) out.push({ file: e.file, name: e.name, show: sh.name, season: e.season ?? null, episode: e.ep ?? null });
    for (const f of (r && r.rest) || []) out.push({ file: f.file, name: f.name, show: null, season: null, episode: null });
    return out;
  }
  // A plug-in's own CSS, like a theme's: no @import, nothing from the internet (only data: in url()).
  const cleanCss = (css) => String(css || '').slice(0, 200000).replace(/@import[^;]*;?/gi, '').replace(/url\(\s*(['"]?)([^)'"]*)\1\s*\)/gi, (m, q, u) => (/^data:/i.test(u.trim()) ? m : 'none'));

  // ---------- What a plug-in can ask (op → [permission, fn(id, p, ...args)]) ----------
  const OPS = {
    // The music
    toggle: ['player', () => { const b = $('lp-play'); if (b) b.click(); return true; }],
    seek: ['player', (id, p, t) => { if (window.Player && window.Player.seekSec) window.Player.seekSec(num(t, 0, 86400)); return true; }],
    time: ['player', () => { const P = window.Player; return P ? { t: P.playTime || 0, duration: P.duration || 0, playing: !!P.isPlaying } : null; }],
    volume: ['player', (id, p, v) => {
      const el = $('lp-vol');
      if (!el) return null;
      if (v != null) { el.value = String(Math.round(Math.sqrt(num(v, 0, 1)) * 100)); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }
      return window.Player ? window.Player.volume : null;
    }],
    song: ['player', () => (window.Player && window.Player.songNow ? window.Player.songNow() : null)],
    lyrics: ['player', async () => (window.Player && window.Player.lyricsNow ? window.Player.lyricsNow() : null)],
    playSong: ['player', async (id, p, x, how) => { const t = await trackOf(x); window.Player.playSong(t, ['play', 'next', 'end'].includes(how) ? how : 'play'); return true; }],
    // Your library (read)
    songs: ['library', async (id, p, o = {}) => {
      const q = str(o.q || o.query, 200).toLowerCase(), ar = str(o.artist, 200).toLowerCase(), al = str(o.album, 200).toLowerCase();
      const out = [];
      for (const t of await tracks()) {
        if (t.hasVideo) continue;
        if (ar && String(t.artist || '').toLowerCase() !== ar && String(t.albumArtist || '').toLowerCase() !== ar) continue;
        if (al && String(t.album || '').toLowerCase() !== al) continue;
        if (q && !`${t.title} ${t.artist} ${t.album}`.toLowerCase().includes(q)) continue;
        out.push(songOut(t));
        if (out.length >= num(o.limit, 1, 5000, 500)) break;
      }
      return out;
    }],
    artists: ['library', async () => { const m = new Map(); for (const t of await tracks()) { const a = t.albumArtist || t.artist; if (a) m.set(a, (m.get(a) || 0) + 1); } return [...m].map(([name, songs]) => ({ name, songs })).sort((a, b) => a.name.localeCompare(b.name)); }],
    albums: ['library', async (id, p, artist) => { const m = new Map(); const w = str(artist, 200).toLowerCase(); for (const t of await tracks()) { if (!t.album) continue; const a = t.albumArtist || t.artist || ''; if (w && a.toLowerCase() !== w) continue; const k = `${a}\n${t.album}`; const e = m.get(k) || { album: t.album, artist: a, year: t.year || 0, songs: 0 }; e.songs++; m.set(k, e); } return [...m.values()]; }],
    playlists: ['library', async () => (window.Player && window.Player.playlistNames ? window.Player.playlistNames('') : [])],
    playlist: ['library', async (id, p, which) => (window.Player && window.Player.playlistInfo ? window.Player.playlistInfo(which, 1000) : null)],
    // The video player
    videoNow: ['video', () => videoNow()],
    videoToggle: ['video', () => { const V = window.VideoPlayer; if (V && V.toggle) V.toggle(); return true; }],
    videoPause: ['video', () => { const V = window.VideoPlayer; if (V && V.pause) V.pause(); return true; }],
    videoSeek: ['video', (id, p, t) => { const V = window.VideoPlayer; if (V && V.seek) V.seek(num(t, 0, 864000)); return true; }],
    videos: ['video', async () => (await yourVideos()).slice(0, 5000)],
    videoOpen: ['video', async (id, p, file) => {
      // (only one of your videos: in the folders Nabbit looks through)
      const f = (await yourVideos()).find((x) => x.file === file);
      if (!f) throw new Error('That isn\'t one of your videos.');
      window.VideoPlayer.open(f.file);
      return true;
    }],
    // On the screen
    uiButton: ['ui', (id, p, bid, o = {}) => { addButton(id, p, str(bid, 60), o); return true; }],
    uiMenu: ['ui', (id, p, mid, o = {}) => { const a = mine(id); if (a.menus.size >= 10 && !a.menus.has(mid)) throw new Error('A plug-in can add 10 menu items at most.'); a.menus.set(str(mid, 60), { where: o.where === 'song' ? 'song' : 'plugins', label: str(o.label, 60) || mid }); repaintMenu(); return true; }],
    uiShortcut: ['ui', (id, p, kid, keys) => { const k = normKeys(keys); if (!k || !/^(Ctrl|Alt|Meta)\+|^F\d{1,2}$/.test(k)) throw new Error('A shortcut needs Ctrl, Alt or a function key (like "Ctrl+Shift+L" or "F8").'); mine(id).keys.set(str(kid, 60), k); return k; }],
    uiRemove: ['ui', (id, p, what) => {
      const a = mine(id), k = str(what, 60);
      const b = a.buttons.get(k); if (b) { b.remove(); a.buttons.delete(k); }
      a.menus.delete(k); a.keys.delete(k);
      const w = a.windows.get(k); if (w) { w.el.remove(); a.windows.delete(k); }
      return true;
    }],
    uiWindow: ['ui', (id, p, wid, o = {}) => { const w = makeWindow(id, p, str(wid, 60), o); fill(w, id, p, str(wid, 60), o.html || ''); return true; }],
    uiUpdate: ['ui', (id, p, wid, html) => { const w = mine(id).windows.get(str(wid, 60)); if (!w || w.kind !== 'html') throw new Error('No such window.'); fill(w, id, p, str(wid, 60), html); return true; }],
    uiClose: ['ui', (id, p, wid) => { const a = mine(id), w = a.windows.get(str(wid, 60)); if (w) { w.el.remove(); a.windows.delete(str(wid, 60)); } return true; }],
    uiDialog: ['ui', (id, p, o = {}) => dialog(p, o)],
    uiCanvas: ['ui', (id, p, wid, o = {}) => {
      const k = str(wid, 60);
      const w = makeWindow(id, p, k, o);
      w.kind = 'canvas';
      const cw = num(o.width, 32, 1400, 360), ch = num(o.height, 32, 1000, 200);
      const cv = h('canvas', { className: 'pg-canvas', width: Math.round(cw * (devicePixelRatio || 1)), height: Math.round(ch * (devicePixelRatio || 1)) });
      cv.style.width = `${cw}px`; cv.style.height = `${ch}px`;
      w.body.style.height = '';
      w.body.append(cv);
      cv.addEventListener('pointerdown', (e) => { const r = cv.getBoundingClientRect(); send(p, 'ui:pointer', { id: k, x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height, button: e.button }); });
      const off = cv.transferControlToOffscreen();
      p.worker.postMessage({ t: 'canvas', id: k, canvas: off, scale: devicePixelRatio || 1 }, [off]);
      return true;
    }],
    // Its own CSS
    styleSet: ['style', (id, p, css) => {
      const a = mine(id);
      const text = cleanCss(css);
      if (!a.style) { a.style = new CSSStyleSheet(); document.adoptedStyleSheets = [...document.adoptedStyleSheets, a.style]; }
      a.style.replaceSync(`@layer plugin-${id.replace(/[^\w-]/g, '-')} { ${text} }`);
      return true;
    }],
    styleClear: ['style', (id) => { const a = mine(id); if (a.style) { document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== a.style); a.style = null; } return true; }],
    // The sound
    audioNow: ['audio', () => { const F = window.PlayerFx; return F ? { bands: F.bands ? Array.from(F.bands() || []) : null, energy: F.energy ? F.energy() : null, pulse: F.pulse ? F.pulse() : null, rms: F.rms ? F.rms() : null } : null; }],
    audioWatch: ['audio', (id, p, fps) => { mine(id).watch = fps ? num(fps, 1, 30, 20) : 0; audioLoop(); return true; }],
    // Files you pick
    fileOpen: ['files', (id, p, o = {}) => new Promise((resolve, reject) => {
      const inp = h('input', { type: 'file' });
      if (o.accept) inp.accept = str(o.accept, 200);
      inp.onchange = async () => {
        const f = inp.files && inp.files[0];
        if (!f) { resolve(null); return; }
        if (f.size > 20 * 1024 * 1024) { reject(new Error('That file is bigger than 20 MB.')); return; }
        if (o.as === 'base64') { const b = new Uint8Array(await f.arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); resolve({ name: f.name, size: f.size, type: f.type, base64: btoa(s) }); } else resolve({ name: f.name, size: f.size, type: f.type, text: await f.text() });
      };
      inp.addEventListener('cancel', () => resolve(null));
      inp.click();
    })],
    fileSave: ['files', async (id, p, name, data) => api.extSaveFile(id, str(name, 120), data && typeof data === 'object' && data.base64 ? { base64: String(data.base64) } : { text: String(data == null ? '' : data) })],
    // Small things
    clipboard: ['clipboard', async (id, p, text) => { await navigator.clipboard.writeText(str(text, 100000)); return true; }],
    openLink: ['links', (id, p, url) => { if (!/^https:\/\//i.test(String(url || ''))) throw new Error('Only https:// pages.'); api.openExternal(String(url)); return true; }],
    notifySystem: ['notify', (id, p, title, body) => { try { new Notification(str(title, 80) || p.manifest.name, { body: str(body, 300), silent: false }); } catch { toast(`${p.manifest.name}: ${str(title, 80)} ${str(body, 200)}`); } return true; }],
    // No permission needed
    appMode: ['', () => appMode()],
    appInfo: ['', async () => ({ version: ((await api.extAppInfo().catch(() => null)) || {}).version || '', mode: appMode(), theme: document.documentElement.getAttribute('data-ext-theme') || '' })],
    busSend: ['', (id, p, topic, data) => { const msg = { from: id, topic: str(topic, 60), data }; for (const [oid, op] of list()) if (oid !== id) send(op, 'bus', msg); return true; }],
    settingsAll: ['', (id) => settingsOf(id)],
    storageKeys: ['', (id) => Object.keys(store(id))],
    storageRemove: ['', (id, p, k) => { const s = store(id); delete s[k]; localStorage.setItem(`nabbit.plugin.${id}`, JSON.stringify(s)); return true; }],
  };
  const repaintMenu = () => { if (window.NabbitPlugins && window.NabbitPlugins.paintMenu) window.NabbitPlugins.paintMenu(); };
  const store = (id) => { try { return JSON.parse(localStorage.getItem(`nabbit.plugin.${id}`) || '{}'); } catch { return {}; } };

  // ---------- Its own settings (plugin.json "settings"), shown under it in Settings ----------
  const setKey = (id) => `nabbit.plugin-settings.${id}`;
  function settingsOf(id) {
    const p = list().get(id);
    const defs = (p && p.manifest.settings) || [];
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(setKey(id)) || '{}'); } catch { saved = {}; }
    const o = {};
    for (const d of defs) o[d.key] = Object.prototype.hasOwnProperty.call(saved, d.key) ? saved[d.key] : d.default;
    return o;
  }
  function settingsUi(pl) {
    const defs = pl.settings || [];
    if (!defs.length) return null;
    const box = h('div', { className: 'st-ext-set' });
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(setKey(pl.id)) || '{}'); } catch { saved = {}; }
    const save = (k, v) => {
      saved[k] = v;
      localStorage.setItem(setKey(pl.id), JSON.stringify(saved));
      const p = list().get(pl.id);
      if (p) send(p, 'settings', settingsOf(pl.id));
    };
    for (const d of defs) {
      const v = Object.prototype.hasOwnProperty.call(saved, d.key) ? saved[d.key] : d.default;
      let input;
      if (d.type === 'toggle') { input = h('input', { type: 'checkbox', checked: !!v }); input.onchange = () => save(d.key, input.checked); box.append(h('label', { className: 'check' }, input, h('span', { textContent: d.label }))); continue; }
      if (d.type === 'select') { input = h('select'); for (const o of d.options) input.append(new Option(o.label, o.value)); input.value = v; input.onchange = () => save(d.key, input.value); }
      else if (d.type === 'number') { input = h('input', { type: 'number', value: v }); if (d.min != null) input.min = d.min; if (d.max != null) input.max = d.max; if (d.step != null) input.step = d.step; input.onchange = () => save(d.key, Number(input.value)); }
      else if (d.type === 'color') { input = h('input', { type: 'color', value: v || '#ff2a1f' }); input.onchange = () => save(d.key, input.value); }
      else { input = h('input', { type: 'text', value: v == null ? '' : v }); input.onchange = () => save(d.key, input.value); }
      box.append(h('label', { className: 'st-ext-field' }, h('span', { textContent: d.label }), input));
    }
    return box;
  }

  // ---------- A song's right-click menu: plug-ins' items (player-mode.js asks) ----------
  function songMenu(item, sep, t) {
    let any = false;
    for (const [id, a] of added) {
      const p = list().get(id);
      if (!p) continue;
      for (const [mid, m] of a.menus) {
        if (m.where !== 'song') continue;
        if (!any) { sep(); any = true; }
        item(`${m.label}`, () => send(p, 'ui:menu', { id: mid, song: t && t.path ? songOut(t) : t ? { title: t.title || '', artist: t.artist || '', album: t.album || '' } : null }));
      }
    }
  }
  // The Plug-ins menu on the play bar: their 'plugins' items.
  function pluginMenu(item) {
    for (const [id, a] of added) { const p = list().get(id); if (!p) continue; for (const [mid, m] of a.menus) if (m.where === 'plugins') item(m.label, () => send(p, 'ui:menu', { id: mid })); }
  }

  window.PluginHost = {
    clean,
    // A plug-in's request extensions-ui.js doesn't know: → { value } or null (not one of these).
    async call(id, p, op, args) {
      const o = OPS[op];
      if (!o) return null;
      const [perm, fn] = o;
      if (perm && !has(p, perm)) throw new Error(`This plug-in didn't ask for the "${perm}" permission.`);
      return { value: await fn(id, p, ...(Array.isArray(args) ? args : [])) };
    },
    // When it stops: everything it added, taken away.
    stop(id) {
      const a = added.get(id);
      if (!a) return;
      for (const b of a.buttons.values()) b.remove();
      for (const w of a.windows.values()) w.el.remove();
      if (a.style) document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== a.style);
      added.delete(id);
      audioLoop();
    },
    settingsUi,
    songMenu,
    pluginMenu,
    hasMenus: () => [...added.values()].some((a) => [...a.menus.values()].some((m) => m.where === 'plugins')),
    OPS: Object.keys(OPS),
  };
})();
