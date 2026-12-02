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
  function applyTheme(t) {
    if (!('adoptedStyleSheets' in document)) return;
    if (!sheet) { sheet = new CSSStyleSheet(); document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]; }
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
const __p = new Map(); let __n = 0; const __on = {}; const __cmd = {};
const __call = (op, args = []) => new Promise((res, rej) => { const id = ++__n; __p.set(id, { res, rej }); postMessage({ t: 'call', id, op, args }); });
self.onmessage = (e) => {
  const m = e.data || {};
  if (m.t === 'reply') { const p = __p.get(m.id); if (p) { __p.delete(m.id); if (m.error) p.rej(new Error(m.error)); else p.res(m.value); } }
  else if (m.t === 'event') { for (const fn of __on[m.name] || []) { try { fn(m.data); } catch (err) { console.error(err); } } }
  else if (m.t === 'command') { const fn = __cmd[m.id]; if (fn) { try { fn(); } catch (err) { console.error(err); } } }
};
const nabbit = Object.freeze({
  on(name, fn) { if (typeof fn === 'function') (__on[name] = __on[name] || []).push(fn); },
  command(id, title, fn) { __cmd[String(id)] = fn; postMessage({ t: 'command', id: String(id), title: String(title || id) }); },
  panel(id, title) { postMessage({ t: 'panel', id: String(id), title: String(title || id) }); },
  render(id, html) { postMessage({ t: 'render', id: String(id), html: String(html == null ? '' : html) }); },
  toast(text) { postMessage({ t: 'toast', text: String(text) }); },
  player: Object.freeze({ pause: () => __call('pause'), resume: () => __call('resume'), next: () => __call('next'), previous: () => __call('previous'), now: () => __call('now') }),
  fetch: (url, o) => __call('fetch', [String(url), o || {}]),
  storage: Object.freeze({ get: (k) => __call('get', [String(k)]), set: (k, v) => __call('set', [String(k), v]) }),
});
self.nabbit = nabbit;
for (const k of ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'indexedDB', 'caches']) { try { self[k] = undefined; } catch (_) {} }
self.importScripts = () => { throw new Error('Plug-ins load no other scripts.'); };
`;
  const running = new Map(); // id → { worker, manifest, commands: Map, panels: Map(id → { title, html }), errors }
  const NEED = { pause: 'player', resume: 'player', next: 'player', previous: 'player', now: 'player', fetch: 'network', toast: 'notify', panel: 'panel', render: 'panel' };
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
    const p = { worker, manifest: m, commands: new Map(), panels: new Map(), error: '' };
    running.set(id, p);
    const may = (op) => !NEED[op] || m.permissions.includes(NEED[op]);
    const reply = (msg, value, error) => worker.postMessage({ t: 'reply', id: msg.id, value, error });
    const store = () => { try { return JSON.parse(localStorage.getItem(`nabbit.plugin.${id}`) || '{}'); } catch { return {}; } };
    worker.onerror = (e) => { p.error = e.message || 'The plug-in stopped with an error.'; e.preventDefault(); paintSettings(); };
    worker.onmessage = async (e) => {
      const msg = e.data || {};
      if (msg.t === 'command') { p.commands.set(msg.id, String(msg.title).slice(0, 80)); paintMenu(); return; }
      if (msg.t === 'panel') { if (may('panel')) { p.panels.set(msg.id, { title: String(msg.title).slice(0, 60), html: '' }); paintMenu(); } return; }
      if (msg.t === 'render') { const pn = p.panels.get(msg.id); if (pn && may('render')) { pn.html = String(msg.html).slice(0, 200000); if (shown && shown.id === id && shown.panel === msg.id) fillPanel(shown.box, id, msg.id); } return; }
      if (msg.t === 'toast') { if (may('toast')) toast(`${m.name}: ${String(msg.text).slice(0, 200)}`); return; }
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
          case 'fetch': reply(msg, await api.extFetch(id, msg.args[0], msg.args[1])); break;
          case 'get': reply(msg, store()[msg.args[0]] ?? null); break;
          case 'set': { const s = store(); s[msg.args[0]] = msg.args[1]; const text = JSON.stringify(s); if (text.length > 1e6) throw new Error('Storage is full (1 MB).'); localStorage.setItem(`nabbit.plugin.${id}`, text); reply(msg, true); break; }
          default: reply(msg, null, `Unknown request: ${msg.op}`);
        }
      } catch (err) { reply(msg, null, errText(err)); }
    };
    return '';
  }
  function stopPlugin(id) {
    const p = running.get(id);
    if (!p) return;
    try { p.worker.terminate(); } catch { /* gone */ }
    running.delete(id);
    paintMenu();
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
  const ALLOWED = new Set(['P', 'B', 'I', 'EM', 'STRONG', 'H3', 'H4', 'UL', 'OL', 'LI', 'BR', 'SPAN', 'DIV', 'BUTTON', 'A', 'IMG', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TD', 'TH', 'CODE', 'SMALL', 'HR', 'PRE']);
  // A plug-in's page: its HTML with only plain tags kept (no scripts, styles, handlers or forms).
  function clean(html, id, panel) {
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
  const btn = $('lp-plug');
  function paintMenu() {
    if (!btn) return;
    const any = [...running.values()].some((p) => p.commands.size || p.panels.size);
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
    m.append(h('div', { className: 'lp-ctx-sep' }));
    item('Plug-ins & themes…', () => { if (window.Player) window.Player.toToolbox(); const s = document.querySelector('.tab[data-tool="settings"]'); if (s) s.click(); setTimeout(() => { const g = $('st-px'); if (g) g.scrollIntoView({ block: 'start' }); }, 250); });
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
        if (on.checked && p.permissionText.length) {
          const ok = window.confirm(`Turn on “${p.name}”${p.author ? ` by ${p.author}` : ''}?\n\nIt will be able to:\n• ${p.permissionText.join('\n• ')}\n\nOnly turn on plug-ins you trust.`);
          if (!ok) { on.checked = false; return; }
        }
        await api.extPluginEnable(p.id, on.checked);
        if (on.checked) { const err = await startPlugin(p.id); if (err) toast(`${p.name}: ${err}`); } else stopPlugin(p.id);
        paintSettings();
      };
      box.append(h('div', { className: 'st-ext-p' },
        h('label', { className: 'check' }, on, h('b', { textContent: p.name }), h('span', { className: 'st-ext-v', textContent: [p.version && `v${p.version}`, p.author].filter(Boolean).join(' · ') })),
        p.description ? h('p', { className: 'hint small', textContent: p.description }) : null,
        p.permissionText && p.permissionText.length ? h('p', { className: 'hint small st-ext-perm', textContent: `Can: ${p.permissionText.join('; ')}` }) : null,
        p.error ? h('p', { className: 'hint small st-ext-err', textContent: `Can't be used: ${p.error}` }) : null,
        r && r.error ? h('p', { className: 'hint small st-ext-err', textContent: `Stopped with an error: ${r.error}` }) : null));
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
    $('st-px-mkplug').onclick = async () => { await api.extMakeExample('plugins'); paintSettings(); };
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
  window.NabbitPlugins = { running, start: startPlugin, stop: stopPlugin, applyTheme, paintSettings, list: () => list };
})();
