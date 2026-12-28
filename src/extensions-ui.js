// Plug-ins and themes (Settings → Plug-ins & themes; extensions.js describes both).
// Themes: their colours and CSS added over Nabbit's own (a constructed style sheet).
// Plug-ins: each runs in a Web Worker of its own, with no page, no files and no network of its own; it
// talks to Nabbit through `nabbit` (commands, pages, the player, messages, https requests through
// main.js, storage), and only for what its manifest asks and you allowed by turning it on.
(() => {
  const $ = (id) => document.getElementById(id);
  const h = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter((k) => k != null && k !== '' && k !== false)); return n; };
  const errText = (e) => String((e && e.message) || e || '').replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  const api = window.api;
  const toast = (t) => { if (window.Player && window.Player.toast) window.Player.toast(t); };

  // ---------- Themes ----------
  let sheet = null;
  // A theme that only sets colours and fonts goes on top of Nabbit's look. One with styles of its own is made
  // for the look before 0.14 (styles.css alone), so that comes back while it's on.
  function look(t) {
    const L = window.NabbitLook; if (!L) return;
    const css = String((t && (t.sheet != null ? t.sheet : t.css)) || '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/@import[^;]*;/g, '').replace(/(^|\})\s*(:root|html|body|:root\s*,\s*body)[^{}]*\{[^{}]*\}/g, '$1').replace(/@font-face\s*\{[^{}]*\}/g, '');
    L.block('plugin', !!css.replace(/[\s}]/g, ''));
  }
  function applyTheme(t) {
    if (!('adoptedStyleSheets' in document)) return;
    if (!sheet) { sheet = new CSSStyleSheet(); document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]; }
    look(t);
    if (!t) { sheet.replaceSync(''); document.documentElement.removeAttribute('data-ext-theme'); return; }
    const vars = Object.entries(t.vars || {}).map(([k, v]) => `${k}: ${v} !important;`).join(' ');
    const text = t.sheet != null ? t.sheet : `:root, body { ${vars} }\n${t.css || ''}`;
    try { sheet.replaceSync(text); } catch { try { sheet.replaceSync(`:root, body { ${vars} }`); } catch { sheet.replaceSync(''); } }
    document.documentElement.setAttribute('data-ext-theme', t.id);
  }
  if (api.extThemeGet) api.extThemeGet().then(applyTheme).catch(() => {});
  if (api.onExtTheme) api.onExtTheme(applyTheme);

  // ---------- Plug-ins ----------
  const BOOT = `
const __p = new Map(); let __n = 0; const __on = {}; const __cmd = {}; let __src = null; const __cv = new Map(); const __fx = new Map(); const __vis = new Map(); const __show = new Map(); let __song = {};
const __plain = (o) => JSON.parse(JSON.stringify(o));
const __call = (op, args = []) => new Promise((res, rej) => { const id = ++__n; __p.set(id, { res, rej }); postMessage({ t: 'call', id, op, args }); });
self.onmessage = (e) => {
  const m = e.data || {};
  if (m.t === 'reply') { const p = __p.get(m.id); if (p) { __p.delete(m.id); if (m.error) p.rej(new Error(m.error)); else p.res(m.value); } }
  else if (m.t === 'event') { for (const fn of __on[m.name] || []) { try { fn(m.data); } catch (err) { console.error(err); } } }
  else if (m.t === 'command') { const fn = __cmd[m.id]; if (fn) { try { fn(); } catch (err) { console.error(err); } } }
  else if (m.t === 'canvas') { const w = __cv.get(m.id); if (w) { __cv.delete(m.id); w({ canvas: m.canvas, ctx: m.canvas.getContext('2d'), scale: m.scale || 1 }); } }
  else if (m.t === 'fx-open') {
    // An effect's line to the audio thread: blocks of sound in, changed, and back.
    const d = __fx.get(m.id), port = m.port; if (!d) return;
    let p = {}, fx = null;
    const bad = (err) => { fx = null; postMessage({ t: 'fx-error', id: m.id, error: String((err && err.message) || err) }); };
    try { fx = typeof d.make === 'function' ? d.make(m.rate) : d; if (!fx || typeof fx.process !== 'function') throw new Error('It has no process(L, R, n, p).'); } catch (err) { bad(err); }
    port.onmessage = (ev) => {
      const b = ev.data;
      if (b.p) { p = b.p; if (fx && fx.set) { try { fx.set(p); } catch (err) { bad(err); } } return; }
      if (fx) { try { fx.process(b.L, b.R, b.L.length, p); } catch (err) { bad(err); } }
      port.postMessage({ seq: b.seq, L: b.L, R: b.R }, [b.L.buffer, b.R.buffer]);
    };
  }
  else if (m.t === 'vis-open') {
    const d = __vis.get(m.id); if (!d) return;
    const kind = d.context === 'webgl' || d.context === 'webgl2' ? d.context : '2d';
    const v = { canvas: m.canvas, ctx: m.canvas.getContext(kind), width: m.canvas.width, height: m.canvas.height, dpr: m.dpr || 1, params: m.p, state: {} };
    v.gl = kind === '2d' ? null : v.ctx;
    __show.set(m.key, { d, v });
    try { if (d.setup) d.setup(v); } catch (err) { postMessage({ t: 'vis-done', key: m.key, error: String((err && err.message) || err) }); }
  }
  else if (m.t === 'vis-close') { const x = __show.get(m.key); __show.delete(m.key); if (x && x.d.dispose) { try { x.d.dispose(x.v); } catch (_) {} } }
  else if (m.t === 'vis-draw') {
    const x = __show.get(m.key); if (!x) return;
    let error = '';
    try {
      const { d, v } = x, a = m.a;
      v.params = m.p;
      if (v.canvas.width !== m.w || v.canvas.height !== m.h) { v.canvas.width = v.width = m.w; v.canvas.height = v.height = m.h; if (d.resize) d.resize(v); }
      if (m.song) __song = m.song;
      a.song = __song;
      a.bins = (n, lo = 30, hi = 16000) => {
        n = Math.max(1, Math.min(1024, n | 0));
        const out = new Float32Array(n), S = a.spectrum, hz = a.sampleRate / 2 / S.length;
        for (let i = 0; i < n; i++) {
          const f0 = lo * Math.pow(hi / lo, i / n) / hz, f1 = lo * Math.pow(hi / lo, (i + 1) / n) / hz;
          if (f1 - f0 < 1) { const k = Math.min(S.length - 2, Math.floor(f0)), t = Math.min(1, f0 - k); out[i] = S[k] * (1 - t) + S[k + 1] * t; continue; }
          let top = 0; for (let k = Math.floor(f0); k < Math.min(S.length, Math.ceil(f1)); k++) if (S[k] > top) top = S[k];
          out[i] = top;
        }
        return out;
      };
      d.draw(v, a, m.p);
    } catch (err) { error = String((err && err.message) || err); }
    postMessage({ t: 'vis-done', key: m.key, error });
  }
  else if (m.t === 'sources-query') {
    Promise.resolve().then(() => (__src ? __src(m.query) : []))
      .then((items) => postMessage({ t: 'sources-reply', reqId: m.reqId, items: Array.isArray(items) ? items : [] }))
      .catch((err) => postMessage({ t: 'sources-reply', reqId: m.reqId, items: [], error: String((err && err.message) || err || 'Error') }));
  }
};
const nabbit = Object.freeze({
  on(name, fn) { if (typeof fn === 'function') (__on[name] = __on[name] || []).push(fn); },
  command(id, title, fn) { __cmd[String(id)] = fn; postMessage({ t: 'command', id: String(id), title: String(title || id) }); },
  panel(id, title) { postMessage({ t: 'panel', id: String(id), title: String(title || id) }); },
  render(id, html) { postMessage({ t: 'render', id: String(id), html: String(html == null ? '' : html) }); },
  effect(d) {
    if (!d || typeof d !== 'object' || (typeof d.make !== 'function' && typeof d.process !== 'function')) throw new Error('nabbit.effect needs { id, name, make(sampleRate) }.');
    __fx.set(String(d.id), d);
    postMessage({ t: 'effect', def: __plain({ id: String(d.id), name: d.name, what: d.what, params: d.params, presets: d.presets }) });
  },
  visualizer(d) {
    if (!d || typeof d !== 'object' || typeof d.draw !== 'function') throw new Error('nabbit.visualizer needs { id, name, draw(v, a, p) }.');
    __vis.set(String(d.id), d);
    postMessage({ t: 'visualizer', def: __plain({ id: String(d.id), name: d.name, description: d.description, params: d.params }) });
  },
  toast(text) { postMessage({ t: 'toast', text: String(text) }); },
  player: Object.freeze({ pause: () => __call('pause'), resume: () => __call('resume'), next: () => __call('next'), previous: () => __call('previous'), now: () => __call('now'),
    toggle: () => __call('toggle'), seek: (t) => __call('seek', [t]), time: () => __call('time'), volume: (v) => __call('volume', [v]), song: () => __call('song'), lyrics: () => __call('lyrics'),
    play: (song) => __call('playSong', [song, 'play']), playNext: (song) => __call('playSong', [song, 'next']), addToQueue: (song) => __call('playSong', [song, 'end']) }),
  library: Object.freeze({ songs: (o) => __call('songs', [o || {}]), artists: () => __call('artists'), albums: (artist) => __call('albums', [artist || '']), playlists: () => __call('playlists'), playlist: (which) => __call('playlist', [which]) }),
  video: Object.freeze({ now: () => __call('videoNow'), toggle: () => __call('videoToggle'), pause: () => __call('videoPause'), seek: (t) => __call('videoSeek', [t]), list: () => __call('videos'), open: (file) => __call('videoOpen', [file]) }),
  ui: Object.freeze({
    button: (id, o) => __call('uiButton', [String(id), o || {}]), menuItem: (id, o) => __call('uiMenu', [String(id), o || {}]), shortcut: (id, keys) => __call('uiShortcut', [String(id), String(keys)]),
    window: (id, o) => __call('uiWindow', [String(id), o || {}]), update: (id, html) => __call('uiUpdate', [String(id), String(html == null ? '' : html)]), close: (id) => __call('uiClose', [String(id)]),
    remove: (id) => __call('uiRemove', [String(id)]), dialog: (o) => __call('uiDialog', [typeof o === 'string' ? { text: o } : o || {}]),
    canvas: (id, o) => new Promise((res, rej) => { __cv.set(String(id), res); __call('uiCanvas', [String(id), o || {}]).catch((e) => { __cv.delete(String(id)); rej(e); }); }),
  }),
  style: Object.freeze({ set: (css) => __call('styleSet', [String(css == null ? '' : css)]), clear: () => __call('styleClear') }),
  audio: Object.freeze({ now: () => __call('audioNow'), watch: (fps) => __call('audioWatch', [fps == null ? 20 : fps]), unwatch: () => __call('audioWatch', [0]) }),
  files: Object.freeze({ open: (o) => __call('fileOpen', [o || {}]), save: (name, data) => __call('fileSave', [String(name), data]) }),
  clipboard: Object.freeze({ write: (text) => __call('clipboard', [String(text)]) }),
  open: (url) => __call('openLink', [String(url)]),
  notify: (title, body) => __call('notifySystem', [String(title || ''), String(body || '')]),
  app: Object.freeze({ mode: () => __call('appMode'), info: () => __call('appInfo') }),
  bus: Object.freeze({ send: (topic, data) => __call('busSend', [String(topic), data]) }),
  settings: Object.freeze({ all: () => __call('settingsAll'), get: (k) => __call('settingsAll').then((o) => o[k]) }),
  sources: Object.freeze({ provide(fn) { if (typeof fn === 'function') { __src = fn; postMessage({ t: 'sources-ready' }); } } }),
  fetch: (url, o) => __call('fetch', [String(url), o || {}]),
  storage: Object.freeze({ get: (k) => __call('get', [String(k)]), set: (k, v) => __call('set', [String(k), v]), keys: () => __call('storageKeys'), remove: (k) => __call('storageRemove', [String(k)]) }),
});
self.nabbit = nabbit;
for (const k of ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'indexedDB', 'caches']) { try { self[k] = undefined; } catch (_) {} }
self.importScripts = () => { throw new Error('Plug-ins load no other scripts.'); };
`;
  const running = new Map(); // id → { worker, manifest, commands: Map, panels: Map(id → { title, html }), errors }
  const NEED = { pause: 'player', resume: 'player', next: 'player', previous: 'player', now: 'player', fetch: 'network', toast: 'notify', panel: 'panel', render: 'panel', sources: 'sources', effect: 'effect', visualizer: 'visualizer' };
  const nowInfo = () => {
    const P = window.Player;
    const t = P && P.nowInfo;
    return t || null;
  };
  async function startPlugin(id) {
    stopPlugin(id);
    let r;
    try { r = await api.extPluginCode(id); } catch (e) { return errText(e); }
    const m = r.manifest;
    const url = URL.createObjectURL(new Blob([`${BOOT}\n;(() => {\n${r.code}\n})();`], { type: 'text/javascript' }));
    let worker;
    try { worker = new Worker(url, { name: `plugin:${id}` }); } catch (e) { URL.revokeObjectURL(url); return errText(e); }
    URL.revokeObjectURL(url);
    const p = { worker, manifest: m, commands: new Map(), panels: new Map(), sourcesReady: false, sourceReqs: new Map(), error: '', effects: new Map(), visualizers: new Map(), shows: new Map() };
    running.set(id, p);
    const may = (op) => !NEED[op] || m.permissions.includes(NEED[op]);
    const reply = (msg, value, error) => worker.postMessage({ t: 'reply', id: msg.id, value, error });
    const store = () => { try { return JSON.parse(localStorage.getItem(`nabbit.plugin.${id}`) || '{}'); } catch { return {}; } };
    worker.onerror = (e) => {
      p.error = e.message || 'The plug-in stopped with an error.';
      for (const req of p.sourceReqs.values()) req.resolve({ items: [], error: p.error });
      p.sourceReqs.clear();
      e.preventDefault();
      paintSettings();
    };
    worker.onmessage = async (e) => {
      const msg = e.data || {};
      if (msg.t === 'command') { p.commands.set(msg.id, String(msg.title).slice(0, 80)); paintMenu(); return; }
      if (msg.t === 'panel') { if (may('panel')) { p.panels.set(msg.id, { title: String(msg.title).slice(0, 60), html: '' }); paintMenu(); } return; }
      if (msg.t === 'render') {
        const pn = p.panels.get(msg.id);
        if (pn && may('render')) {
          pn.html = String(msg.html).slice(0, 200000);
          if (shown && shown.id === id && shown.panel === msg.id) fillPanel(shown.box, id, msg.id);
          for (const entry of [...mounted]) {
            if (!entry.box.isConnected) { mounted.delete(entry); continue; }
            if (entry.id === id && entry.panel === msg.id) {
              entry.box.textContent = '';
              entry.box.append(clean(pn.html, id, msg.id));
            }
          }
        }
        return;
      }
      if (msg.t === 'effect') {
        if (!may('effect') || !window.PlayerFx || p.effects.size >= 12) return;
        try {
          const d = window.NabbitFxMore.readEffect(msg.def);
          const ref = window.PlayerFx.addPluginEffect(id, m.name, d, (port, rate) => worker.postMessage({ t: 'fx-open', id: d.id, port, rate }, [port]), () => paintSettings());
          p.effects.set(d.id, { ref, name: d.name });
          if (addNext === id) window.PlayerFx.addEffect(ref);
        } catch (err) { p.error = errText(err); }
        paintSoon();
        return;
      }
      if (msg.t === 'fx-error') { const x = p.effects.get(msg.id); if (x) window.PlayerFx.effectFailed(x.ref, `stopped with an error (${String(msg.error).slice(0, 120)})`); return; }
      if (msg.t === 'visualizer') { if (may('visualizer') && p.visualizers.size < 12) { addVisualizer(id, p, msg.def); paintSoon(); } return; }
      if (msg.t === 'vis-done') { const x = p.shows.get(msg.key); if (x) x(String(msg.error || '')); return; }
      if (msg.t === 'toast') { if (may('toast')) toast(`${m.name}: ${String(msg.text).slice(0, 200)}`); return; }
      if (msg.t === 'sources-ready') { if (may('sources')) p.sourcesReady = true; return; }
      if (msg.t === 'sources-reply') {
        const req = p.sourceReqs.get(msg.reqId);
        if (req) { p.sourceReqs.delete(msg.reqId); req.resolve(msg); }
        return;
      }
      if (msg.t !== 'call') return;
      if (!may(msg.op)) { reply(msg, null, `This plug-in didn't ask for the "${NEED[msg.op]}" permission.`); return; }
      try {
        const P = window.Player;
        switch (msg.op) {
          case 'pause': if (P) P.pause(); reply(msg, true); break;
          case 'resume': if (P && !P.isPlaying && P.songId) $('lp-play').click(); reply(msg, true); break;
          case 'next': $('lp-next').click(); reply(msg, true); break;
          case 'previous': $('lp-prev').click(); reply(msg, true); break;
          case 'now': reply(msg, nowInfo()); break;
          case 'fetch': {
            const fr = await api.extFetch(id, msg.args[0], msg.args[1]);
            if (fr && fr.networkError) throw new Error(fr.networkError);
            reply(msg, fr);
            break;
          }
          case 'get': reply(msg, store()[msg.args[0]] ?? null); break;
          case 'set': { const s = store(); s[msg.args[0]] = msg.args[1]; const text = JSON.stringify(s); if (text.length > 1e6) throw new Error('Storage is full (1 MB).'); localStorage.setItem(`nabbit.plugin.${id}`, text); reply(msg, true); break; }
          default: {
            // Everything else plug-ins can ask: src/plugin-host.js (it checks the permission)
            const r = window.PluginHost ? await window.PluginHost.call(id, p, msg.op, msg.args) : null;
            if (!r) reply(msg, null, `Unknown request: ${msg.op}`); else reply(msg, r.value);
          }
        }
      } catch (err) { reply(msg, null, errText(err)); }
    };
    return '';
  }
  // What a running plug-in has added: "1 effect: Tape. 2 visualizers: A, B."
  function addsLine(r) {
    if (!r) return null;
    const say = (n, one, many, names) => (n ? `${n} ${n === 1 ? one : many}: ${names.join(', ')}` : '');
    const parts = [say(r.effects.size, 'effect', 'effects', [...r.effects.values()].map((x) => x.name)), say(r.visualizers.size, 'visualizer', 'visualizers', [...r.visualizers.values()]), say(r.panels.size, 'page', 'pages', [...r.panels.values()].map((x) => x.title))].filter(Boolean);
    return parts.length ? h('p', { className: 'hint small st-ext-adds', textContent: `Adds ${parts.join(' · ')}` }) : null;
  }
  // Turning one on: what it will be able to do, and what it can't. → { add } or null (Cancel).
  function askTurnOn(p) {
    return new Promise((resolve) => {
      const can = p.permissions || [], from = document.activeElement;
      const back = h('div', { className: 'pg-dlg-back' });
      const box = h('div', { className: 'pg-dlg st-ext-ask', role: 'dialog' });
      box.setAttribute('aria-modal', 'true');
      box.setAttribute('aria-labelledby', 'st-ext-ask-t');
      const done = (v) => { back.remove(); if (from && from.focus) from.focus(); resolve(v); };
      const add = h('input', { type: 'checkbox', checked: true });
      const cannot = ['open your files by itself', !can.includes('network') && 'go on the internet', !can.includes('effect') && 'change your sound', 'touch other plug-ins or Nabbit itself'].filter(Boolean);
      const no = h('button', { type: 'button', className: 'ghost', textContent: 'Cancel', onclick: () => done(null) });
      const yes = h('button', { type: 'button', className: 'primary', textContent: 'Turn on', onclick: () => done({ add: can.includes('effect') && add.checked }) });
      box.append(
        h('h2', { id: 'st-ext-ask-t', textContent: `Turn on ${p.name}?` }),
        h('p', { className: 'hint small', textContent: [`Version ${p.version}`, p.author && `by ${p.author}`].filter(Boolean).join(', ') }),
        h('h3', { textContent: 'It will be able to' }), h('ul', {}, ...p.permissionText.map((t) => h('li', { textContent: t }))),
        h('h3', { textContent: 'It can’t' }), h('p', { textContent: `${cannot.slice(0, -1).join(', ')} or ${cannot[cannot.length - 1]}.`.replace(/^./, (c) => c.toUpperCase()) }));
      if (can.includes('effect')) box.append(h('label', { className: 'check' }, add, ' Add its effect to my chain now'));
      if (can.includes('network') && (can.includes('effect') || can.includes('library'))) box.append(h('p', { className: 'hint small', textContent: 'It can use the internet, so only turn it on if you trust who made it.' }));
      box.append(h('div', { className: 'row st-ext-ask-b' }, no, yes));
      back.append(box);
      back.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { e.stopPropagation(); done(null); }
        if (e.key === 'Tab') { const all = [...box.querySelectorAll('input, button')], i = all.indexOf(document.activeElement), j = e.shiftKey ? i - 1 : i + 1; if (j < 0 || j >= all.length) { e.preventDefault(); all[(j + all.length) % all.length].focus(); } }
      });
      back.addEventListener('pointerdown', (e) => { if (e.target === back) done(null); });
      document.body.append(back);
      yes.focus();
    });
  }
  function stopPlugin(id) {
    const p = running.get(id);
    if (!p) return;
    for (const req of p.sourceReqs.values()) req.resolve({ items: [], error: 'Plug-in stopped.' });
    p.sourceReqs.clear();
    try { p.worker.terminate(); } catch { /* gone */ }
    running.delete(id);
    for (const x of p.effects.values()) window.PlayerFx.dropPluginEffect(x.ref);
    for (const v of p.visualizers.keys()) if (window.Visualizer) window.Visualizer.unregister(v);
    if (window.PluginHost) window.PluginHost.stop(id);
    paintMenu();
  }
  let addNext = '', soon = 0; // a plug-in just turned on whose effect goes straight in the chain
  const paintSoon = () => { clearTimeout(soon); soon = setTimeout(paintSettings, 60); };
  // A plug-in's visualizer: a canvas here that its worker draws on, sent the sound each frame. The next frame
  // waits until the last is drawn, so a slow one is only slow itself; one that stops answering is stopped.
  let visN = 0;
  function addVisualizer(id, p, def) {
    const VZ = window.Visualizer;
    if (!VZ || !def || !/^[\w-]{1,40}$/.test(String(def.id))) return;
    let hash = 0;
    for (const c of `${id}/${def.id}`) hash = (Math.imul(hash, 31) + c.charCodeAt(0)) >>> 0;
    const vid = `p-${hash.toString(36)}-${def.id}`.slice(0, 40);
    const params = (Array.isArray(def.params) ? def.params.slice(0, 40) : []).filter((x) => x && ['int', 'range', 'color', 'toggle', 'select'].includes(x.type));
    const name = String(def.name || def.id).slice(0, 60);
    const ok = VZ.register({
      id: vid, name, plugin: p.manifest.name, description: String(def.description || '').slice(0, 300), context: 'dom', params,
      setup(v) {
        const s = v.state, c = document.createElement('canvas');
        c.style.cssText = 'width:100%;height:100%;display:block';
        c.width = Math.max(1, v.width); c.height = Math.max(1, v.height);
        v.el.append(c);
        s.key = ++visN; s.sent = 0; s.beat = 0; s.song = '';
        p.shows.set(s.key, (error) => { s.sent = 0; if (error) { s.dead = true; v.note(`${name} stopped: ${error.slice(0, 200)}`); } });
        const off = c.transferControlToOffscreen();
        p.worker.postMessage({ t: 'vis-open', id: String(def.id), key: s.key, canvas: off, dpr: v.dpr, p: { ...v.params } }, [off]);
      },
      draw(v, a, prm) {
        const s = v.state, now = performance.now();
        if (s.dead) return;
        s.beat = Math.max(s.beat, a.beat || 0);
        if (s.sent) {
          if (now - s.sent > 6000) { s.dead = true; v.note(`${name} stopped answering, so its plug-in is off. Reload plug-ins to try it again.`); const pl = running.get(id); stopPlugin(id, true); if (pl) toast(`${pl.manifest.name} stopped answering`); }
          return;
        }
        s.sent = now;
        const song = a.song || {}, key = `${song.title}|${song.artist}|${song.album}`;
        const m = { t: 'vis-draw', key: s.key, w: Math.max(1, v.width), h: Math.max(1, v.height), p: { ...prm }, a: { time: a.time, dt: a.dt, playing: a.playing, sampleRate: a.sampleRate, spectrum: a.spectrum, wave: a.wave, left: a.left, right: a.right, level: a.level, bass: a.bass, mid: a.mid, treble: a.treble, beat: s.beat } };
        if (key !== s.song) { s.song = key; m.song = { title: song.title || '', artist: song.artist || '', album: song.album || '' }; }
        s.beat = 0;
        p.worker.postMessage(m);
      },
      dispose(v) { p.shows.delete(v.state.key); try { p.worker.postMessage({ t: 'vis-close', key: v.state.key }); } catch { /* stopped */ } },
    });
    if (ok) p.visualizers.set(vid, name);
  }
  let srcReqSeq = 0;
  function hasSources() {
    for (const p of running.values()) if (p.sourcesReady && p.manifest.permissions.includes('sources')) return true;
    return false;
  }
  function queryOnePlugin(id, p, query) {
    return new Promise((resolve) => {
      const reqId = `s${++srcReqSeq}`;
      const timer = setTimeout(() => {
        if (p.sourceReqs.delete(reqId)) resolve([]);
      }, 35000);
      p.sourceReqs.set(reqId, {
        resolve: (msg) => {
          clearTimeout(timer);
          const raw = Array.isArray(msg && msg.items) ? msg.items : [];
          const out = [];
          for (const x of raw.slice(0, 30)) {
            if (!x || typeof x !== 'object' || typeof x.url !== 'string' || !/^https:\/\//i.test(x.url)) continue;
            const headers = {};
            if (x.headers && typeof x.headers === 'object') {
              for (const [k, v] of Object.entries(x.headers)) if (/^[\w-]{1,60}$/.test(k) && !/^(cookie|host)$/i.test(k)) headers[k] = String(v).slice(0, 1000);
            }
            const subtitles = [];
            for (const s of (Array.isArray(x.subtitles) ? x.subtitles : []).slice(0, 20)) {
              if (!s || typeof s !== 'object' || typeof s.url !== 'string' || !/^https:\/\//i.test(s.url)) continue;
              subtitles.push({
                url: s.url,
                lang: String(s.lang || '').slice(0, 20),
                label: String(s.label || s.lang || 'Subtitles').slice(0, 60),
                format: String(s.format || '').slice(0, 10),
              });
            }
            out.push({
              pluginId: id,
              pluginName: p.manifest.name,
              provider: String(x.provider || p.manifest.name).slice(0, 60),
              label: String(x.label || x.provider || p.manifest.name).slice(0, 80),
              url: x.url,
              quality: String(x.quality || '').slice(0, 30),
              score: Number.isFinite(Number(x.score)) ? Number(x.score) : 0,
              type: x.type === 'hls' ? 'hls' : 'mp4',
              headers,
              subtitles,
              meta: x.meta && typeof x.meta === 'object' ? { title: String(x.meta.title || '').slice(0, 200) } : null,
            });
          }
          resolve(out);
        },
      });
      p.worker.postMessage({ t: 'sources-query', reqId, query });
    });
  }
  async function querySources(query) {
    const jobs = [];
    for (const [id, p] of running) {
      if (p.sourcesReady && p.manifest.permissions.includes('sources')) jobs.push(queryOnePlugin(id, p, query));
    }
    if (!jobs.length) return [];
    const res = await Promise.all(jobs);
    return res.flat().sort((a, b) => b.score - a.score);
  }
  // The player's news, to plug-ins with the 'player' permission.
  let lastSong = '', lastPlaying = null;
  setInterval(() => {
    if (!running.size || !window.Player) return;
    const P = window.Player, id = P.songId || '', playing = !!P.isPlaying;
    const events = [];
    if (id !== lastSong) { lastSong = id; events.push(['song', nowInfo()]); }
    if (playing !== lastPlaying) { lastPlaying = playing; events.push(['state', { playing }]); }
    for (const [, p] of running) if (p.manifest.permissions.includes('player')) for (const [name, data] of events) p.worker.postMessage({ t: 'event', name, data });
  }, 700);

  // ---------- Pages and commands (the Plug-ins button on the play bar) ----------
  let shown = null; // { id, panel, box }
  const mounted = new Set(); // { id, panel, box }
  const ALLOWED = new Set(['P', 'B', 'I', 'EM', 'STRONG', 'H3', 'H4', 'UL', 'OL', 'LI', 'BR', 'SPAN', 'DIV', 'BUTTON', 'A', 'IMG', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TD', 'TH', 'CODE', 'SMALL', 'HR', 'PRE']);
  // A plug-in's page: its HTML with only plain tags kept (no scripts, styles, handlers or forms).
  function clean(html, id, panel) {
    // (simple forms too, their values sent with a button's action: src/plugin-host.js)
    if (window.PluginHost) return window.PluginHost.clean(html, (action, values) => { const p = running.get(id); if (p) p.worker.postMessage({ t: 'event', name: 'action', data: { panel, action, values } }); });
    const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
    const walk = (node) => {
      for (const c of [...node.childNodes]) {
        if (c.nodeType === 3) continue;
        if (c.nodeType !== 1 || !ALLOWED.has(c.tagName)) { if (c.nodeType === 1 && !/^(SCRIPT|STYLE|IFRAME|OBJECT|EMBED|LINK|META)$/.test(c.tagName)) { walk(c); c.replaceWith(...c.childNodes); } else c.remove(); continue; }
        const keep = {};
        if (c.tagName === 'A' && /^https:\/\//i.test(c.getAttribute('href') || '')) keep.href = c.getAttribute('href');
        if (c.tagName === 'IMG' && /^(https:|data:image\/)/i.test(c.getAttribute('src') || '')) keep.src = c.getAttribute('src');
        if (c.tagName === 'BUTTON' && c.getAttribute('data-action')) keep['data-action'] = c.getAttribute('data-action').slice(0, 60);
        for (const a of [...c.attributes]) c.removeAttribute(a.name);
        for (const [k, v] of Object.entries(keep)) c.setAttribute(k, v);
        if (c.tagName === 'BUTTON') { c.type = 'button'; c.className = 'ghost small'; }
        walk(c);
      }
    };
    const root = doc.body.firstChild;
    walk(root);
    const frag = document.createDocumentFragment();
    frag.append(...root.childNodes);
    // Links open in your browser; buttons tell the plug-in.
    for (const a of frag.querySelectorAll('a[href]')) a.addEventListener('click', (e) => { e.preventDefault(); api.openExternal(a.getAttribute('href')); });
    for (const b of frag.querySelectorAll('button[data-action]')) b.addEventListener('click', () => { const p = running.get(id); if (p) p.worker.postMessage({ t: 'event', name: 'action', data: { panel, action: b.getAttribute('data-action') } }); });
    return frag;
  }
  function fillPanel(box, id, panel) {
    const p = running.get(id);
    const pn = p && p.panels.get(panel);
    box.textContent = '';
    if (!pn) { box.append(h('p', { className: 'hm-note', textContent: 'This plug-in is off.' })); return; }
    box.append(h('div', { className: 'hm-top' }, h('span', { className: 'hm-who', textContent: `${p.manifest.name} · plug-in` })), h('div', { className: 'pg-page' }, clean(pn.html, id, panel)));
  }
  function openPanel(id, panel) {
    const p = running.get(id);
    const pn = p && p.panels.get(panel);
    if (!pn || !window.Sources || !window.Sources.page) return;
    window.Sources.page(pn.title, (box) => { shown = { id, panel, box }; fillPanel(box, id, panel); }, `plugin:${id}:${panel}`);
  }
  function mountSourcePanels(container) {
    if (!container) return false;
    container.textContent = '';
    let count = 0;
    for (const [id, p] of running) {
      if (!p.manifest.permissions.includes('sources') || !p.panels.size) continue;
      for (const [pid, pn] of p.panels) {
        const wrap = h('div', { className: 'mtv-plug-panel' });
        const box = h('div', { className: 'pg-page' }, clean(pn.html, id, pid));
        wrap.append(box);
        container.append(wrap);
        mounted.add({ id, panel: pid, box });
        count++;
      }
    }
    return count > 0;
  }
  const btn = $('lp-plug');
  function paintMenu() {
    if (!btn) return;
    const any = [...running.values()].some((p) => p.commands.size || p.panels.size) || (window.PluginHost && window.PluginHost.hasMenus());
    btn.classList.toggle('hidden', !any);
  }
  if (btn) btn.addEventListener('click', (e) => {
    e.stopPropagation();
    for (const m of document.querySelectorAll('.pg-menu')) m.remove();
    const m = h('div', { className: 'lp-ctx pg-menu', role: 'menu' });
    const item = (label, fn, cls = '') => { const b = h('button', { type: 'button', className: `lp-ctx-i ${cls}`, textContent: label }); b.setAttribute('role', 'menuitem'); b.onclick = () => { m.remove(); fn(); }; m.append(b); };
    for (const [id, p] of running) {
      if (!p.commands.size && !p.panels.size) continue;
      m.append(h('div', { className: 'lp-ctx-h', textContent: p.manifest.name }));
      for (const [pid, pn] of p.panels) item(`${pn.title} ›`, () => openPanel(id, pid), 'sub');
      for (const [cid, title] of p.commands) item(title, () => p.worker.postMessage({ t: 'command', id: cid }), 'sub');
    }
    if (window.PluginHost) window.PluginHost.pluginMenu((label, fn) => item(label, fn, 'sub'));
    m.append(h('div', { className: 'lp-ctx-sep' }));
    item('Plug-ins & themes…', () => { const s = document.querySelector('.tab[data-tool="settings"]'); if (s) s.click(); setTimeout(() => { const g = $('st-px'); if (g) g.scrollIntoView({ block: 'start' }); }, 250); });
    document.body.append(m);
    const r = btn.getBoundingClientRect(), mr = m.getBoundingClientRect();
    m.style.left = `${Math.max(4, Math.min(r.right - mr.width, innerWidth - mr.width - 8))}px`;
    m.style.top = `${Math.max(4, r.top - mr.height - 6)}px`;
    const close = (ev) => { if (!m.contains(ev.target)) { m.remove(); removeEventListener('pointerdown', close, true); } };
    addEventListener('pointerdown', close, true);
  });

  // ---------- Settings → Plug-ins & themes ----------
  let list = null;
  let families = new Map(); // family name → its themes (presets), in the order shown
  const presetMemo = (fam, id) => { try { if (id) localStorage.setItem(`nabbit.preset.${fam}`, id); return localStorage.getItem(`nabbit.preset.${fam}`) || ''; } catch { return ''; } };
  // The Color preset list: shown when the chosen theme has more than one.
  function paintPresets() {
    const sel = $('st-px-theme'), ps = $('st-px-preset'), row = $('st-px-preset-l');
    if (!sel || !ps || !row) return;
    const o = sel.selectedOptions[0], fam = o && o.dataset.family && families.get(o.dataset.family);
    for (const id of ['st-px-ai', 'st-px-ai-note']) if ($(id)) $(id).classList.toggle('hidden', !(o && o.dataset.ai)); // made with AI: says so
    row.classList.toggle('hidden', !fam || fam.length < 2);
    ps.textContent = '';
    if (!fam) return;
    for (const t of fam) ps.append(new Option(t.preset || t.name, t.id));
    ps.value = sel.value;
  }
  async function paintSettings() {
    const box = $('st-px-plugins'), sel = $('st-px-theme');
    if (!box || !sel) return;
    try { list = await api.extList(); } catch { list = null; }
    if (!list || !Array.isArray(list.plugins)) list = { plugins: [], themes: [], activeTheme: '' };
    sel.textContent = '';
    sel.append(new Option('Nabbit (built in)', ''));
    // Themes of one family (theme.json "family", like voidsignal.exe's colours) are one entry in the list;
    // the Color preset list beside it picks which of them. The entry's value is the preset in use (or last used).
    families = new Map();
    for (const t of list.themes) if (t.family && !t.error) { if (!families.has(t.family)) families.set(t.family, []); families.get(t.family).push(t); }
    for (const ts of families.values()) ts.sort((a, b) => (a.preset === 'Original' ? -1 : b.preset === 'Original' ? 1 : String(a.preset || a.name).localeCompare(String(b.preset || b.name))));
    const shown = new Set();
    for (const t of list.themes) {
      const fam = t.family && families.get(t.family);
      if (fam) {
        if (shown.has(t.family)) continue;
        shown.add(t.family);
        const pick = fam.find((x) => x.id === list.activeTheme) || fam.find((x) => x.id === presetMemo(t.family)) || fam[0];
        const o = new Option(`${t.family}${t.author ? ` · ${t.author}` : ''}${t.ai ? ' [AI]' : ''}`, pick.id);
        if (t.ai) o.dataset.ai = '1';
        o.dataset.family = t.family;
        sel.append(o);
        continue;
      }
      const o = new Option(t.error ? `${t.name} (can't be used: ${t.error})` : `${t.name}${t.author ? ` · ${t.author}` : ''}${t.ai ? ' [AI]' : ''}${t.builtin ? ' (built in)' : ''}`, t.id);
      if (t.ai) o.dataset.ai = '1';
      o.disabled = !!t.error;
      sel.append(o);
    }
    sel.value = list.activeTheme || '';
    paintPresets();
    sel.dispatchEvent(new Event('themes-listed'));
    box.textContent = '';
    if (!list.plugins.length) { box.append(h('p', { className: 'hint small', textContent: 'No plug-ins yet. Add the example to see how one works.' })); return; }
    for (const p of list.plugins) {
      const r = running.get(p.id);
      const on = h('input', { type: 'checkbox', checked: !!p.enabled, disabled: !!p.error });
      on.onchange = async () => {
        let add = false;
        if (on.checked && p.permissionText.length) {
          const r = await askTurnOn(p);
          if (!r) { on.checked = false; return; }
          add = r.add;
        }
        addNext = add ? p.id : '';
        if (addNext) setTimeout(() => { if (addNext === p.id) addNext = ''; }, 3000);
        await api.extPluginEnable(p.id, on.checked);
        if (on.checked) { const err = await startPlugin(p.id); if (err) toast(`${p.name}: ${err}`); } else stopPlugin(p.id);
        paintSettings();
      };
      box.append(h('div', { className: 'st-ext-p' },
        h('label', { className: 'check' }, on, h('b', { textContent: p.name }), h('span', { className: 'st-ext-v', textContent: [p.version && `v${p.version}`, p.author].filter(Boolean).join(' · ') })),
        p.description ? h('p', { className: 'hint small', textContent: p.description }) : null,
        addsLine(r),
        p.permissionText && p.permissionText.length ? h('details', { className: 'st-ext-perm' }, h('summary', { textContent: 'What it can do' }), ...p.permissionText.map((t) => h('p', { className: 'hint small', textContent: t }))) : null,
        ...(r ? [...r.effects.values()].map((x) => { const why = window.PlayerFx.effectTrouble(x.ref); return why ? h('p', { className: 'hint small st-ext-err', textContent: `${x.name} was turned off: it ${why}.` }) : null; }) : []),
        p.error ? h('p', { className: 'hint small st-ext-err', textContent: `Can't be used: ${p.error}` }) : null,
        r && r.error ? h('p', { className: 'hint small st-ext-err', textContent: `Stopped with an error: ${r.error}` }) : null,
        p.enabled && window.PluginHost ? window.PluginHost.settingsUi(p) : null));
    }
  }
  if ($('st-px')) {
    $('st-px-theme').onchange = async (e) => { paintPresets(); try { await api.extThemeSet(e.target.value); } catch (err) { toast(errText(err)); } };
    if ($('st-px-preset')) $('st-px-preset').onchange = (e) => {
      const sel = $('st-px-theme'), o = sel.selectedOptions[0];
      if (!o || !o.dataset.family) return;
      o.value = e.target.value; // the family's entry now stands for this preset
      sel.value = e.target.value;
      presetMemo(o.dataset.family, e.target.value);
      sel.dispatchEvent(new Event('change'));
    };
    $('st-px-themes').onclick = () => api.extOpenFolder('themes');
    $('st-px-plugdir').onclick = () => api.extOpenFolder('plugins');
    for (const [b, which] of [['st-px-mkfx', 'effect'], ['st-px-mkvis', 'visualizer'], ['st-px-mkplug', 'timer']]) if ($(b)) $(b).onclick = async () => { await api.extMakeExample('plugins', which); paintSettings(); };
    if ($('st-px-addplug')) $('st-px-addplug').onclick = async () => { try { const r = await api.extPluginImport(); if (r) toast(`${r.name} added. Turn it on below.`); } catch (e) { toast(errText(e)); } paintSettings(); };
    $('st-px-mktheme').onclick = async () => {
      const cs = getComputedStyle(document.body), vars = {};
      for (const k of ['--bg', '--panel', '--panel-2', '--line', '--line-strong', '--text', '--muted', '--hover', '--active', '--accent', '--on-accent', '--red', '--on-red', '--ok', '--err']) { const v = cs.getPropertyValue(k).trim(); if (v) vars[k] = v; }
      const r = await api.extMakeExample('themes', vars);
      await paintSettings();
      if (r && r.folder && window.NabbitThemeEditor) window.NabbitThemeEditor.open(r.folder);
    };
    $('st-px-reload').onclick = async () => { for (const id of [...running.keys()]) stopPlugin(id); await startAll(); paintSettings(); try { applyTheme(await api.extThemeGet()); } catch { /* as it is */ } };
    const tab = document.querySelector('.tab[data-tool="settings"]');
    if (tab) tab.addEventListener('click', () => paintSettings());
  }
  async function startAll() {
    let l;
    try { l = await api.extList(); } catch { return; }
    if (!l || !Array.isArray(l.plugins)) return;
    for (const p of l.plugins) if (p.enabled) { const err = await startPlugin(p.id); if (err) console.warn(`Plug-in ${p.id}:`, err); }
  }
  if (api.extList) setTimeout(startAll, 1500);
  window.NabbitPlugins = { running, paintMenu, start: startPlugin, stop: stopPlugin, applyTheme, paintSettings, hasSources, querySources, mountSourcePanels, list: () => list };
})();
