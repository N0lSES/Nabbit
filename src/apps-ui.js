// Toolbox → Apps: Nabbit's own small programs, a list of rows that open, with Install / Update / Open /
// Remove (apps.js does the work). An app can have a panel of its own while the app is installed: PANELS below.
(() => {
  const api = window.api;
  const $ = (id) => document.getElementById(id);
  const list = $('na-list');
  if (!list || !api || !api.appsList) return;
  const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const btn = (cls, label, fn) => { const b = h('button', cls, label); b.type = 'button'; b.onclick = fn; return b; };
  const clean = (e) => String((e && e.message) || e || '').replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  const mb = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
  const showing = () => $('apps').classList.contains('active') && !document.hidden && !!$('apps').offsetParent;

  let apps = null;
  const busy = new Map(), said = new Map(), justIn = new Set(); // id → text; id → an error; just installed: its next steps open
  const cards = new Map(); // id → { el, stop }

  // ---------- Streamtap's panel: what it's doing, and which output it plays to ----------
  function streamtap(box) {
    const line = h('p', 'na-tap-s');
    const dot = h('i', 'na-dot'), text = h('span');
    line.append(dot, text);
    const pick = h('select');
    pick.setAttribute('aria-label', 'Output device');
    const lab = h('label', 'na-tap-d');
    lab.append(h('span', null, 'Plays to'), pick);
    const tip = h('div', 'na-tip hidden');
    box.append(line, lab, tip);
    let outs = [], last = null, alive = true, sig = '';
    // (Chromium adds a USB device's ids to its name; Windows' own name, which Streamtap looks for, hasn't got them)
    const outputs = async () => {
      try {
        const all = await navigator.mediaDevices.enumerateDevices();
        return [...new Set(all.filter((d) => d.kind === 'audiooutput' && d.deviceId !== 'default' && d.deviceId !== 'communications').map((d) => d.label.replace(/\s\([0-9a-f]{4}:[0-9a-f]{4}\)$/i, '')).filter(Boolean))];
      } catch { return []; }
    };
    const virtual = () => outs.some((o) => /CABLE Input|Voicemeeter Input/i.test(o));
    function show() {
      if (!last) return;
      const live = last.hosts.length && /^Playing to/i.test(last.status);
      const bad = last.hosts.length && /^(Not playing|The output device)/i.test(last.status);
      dot.className = `na-dot${live ? ' na-live' : bad ? ' na-bad' : ''}`;
      const who = last.hosts.map((x) => x.replace(/\.exe$/i, '')).join(', ');
      text.textContent = !last.hosts.length ? 'Not open in a DAW right now.' : live ? `Open in ${who}. ${last.status}` : `Open in ${who}. ${last.status || 'Starting…'}`;
      const auto = !last.device, w = last.device.toLowerCase();
      // (device.txt can hold part of a name: the output it means)
      const is = auto ? '' : w === 'default' ? 'default' : outs.find((o) => o.toLowerCase().includes(w)) || last.device;
      const now = JSON.stringify([outs, is]);
      if (now !== sig && document.activeElement !== pick) {
        sig = now;
        pick.textContent = '';
        pick.append(new Option('Pick for me (recommended)', ''));
        for (const o of outs) pick.append(new Option(o, o));
        if (is && is !== 'default' && !outs.includes(is)) pick.append(new Option(`${is} (not connected)`, is));
        pick.append(new Option('Windows\' default output', 'default'));
        pick.value = is;
      }
      const twice = is === 'default' || (auto && outs.length && !virtual());
      tip.classList.toggle('hidden', !twice);
      if (twice && !tip.firstChild) tip.append(h('span', null, 'You\'ll hear your DAW twice this way, slightly apart. A virtual cable fixes that: VB-CABLE is free, and Streamtap picks it by itself once it\'s installed.'), btn('ghost', 'Get VB-CABLE ↗', () => api.openExternal('https://vb-audio.com/Cable/')));
    }
    pick.onchange = async () => {
      const v = pick.value;
      pick.blur();
      try { last = await api.appsStreamtapDevice(v); said.delete('streamtap'); show(); } catch (e) { said.set('streamtap', clean(e)); paint(); }
    };
    let t = 0;
    async function look() {
      clearTimeout(t);
      if (!alive) return;
      if (showing()) {
        const [o, s] = await Promise.all([outputs(), api.appsStreamtap().catch(() => null)]);
        if (!alive) return;
        outs = o;
        if (s) { last = s; show(); }
      }
      t = setTimeout(look, 4000);
    }
    look();
    return () => { alive = false; clearTimeout(t); };
  }
  const PANELS = { streamtap };

  // ---------- The cards ----------
  async function act(a, what) {
    if (busy.has(a.id)) return;
    said.delete(a.id);
    busy.set(a.id, what === 'remove' ? 'Removing…' : 'Getting ready…');
    paint();
    try {
      const v = what === 'remove' ? await api.appsRemove(a.id) : await api.appsInstall(a.id);
      if (what === 'install') { justIn.add(a.id); setOpen(a.id, true); } else justIn.delete(a.id); // (its next steps showing)
      if (v) apps = apps.map((x) => (x.id === a.id ? v : x));
    } catch (e) { said.set(a.id, clean(e)); }
    busy.delete(a.id);
    paint();
  }
  // Each app is a row (its picture, name, what it's for, its state and main button) that opens for the rest.
  // Which ones are open is remembered.
  let open = new Set();
  try { open = new Set(JSON.parse(localStorage.getItem('nabbit.appsOpen') || '[]')); } catch { /* all closed */ }
  const setOpen = (id, on) => { if (on) open.add(id); else open.delete(id); try { localStorage.setItem('nabbit.appsOpen', JSON.stringify([...open])); } catch { /* not kept */ } };
  function picture(a, cls) {
    const pic = h('span', cls);
    const logo = () => { pic.textContent = ''; const i = h('img', 'na-logo'); i.alt = ''; i.src = 'assets/icon.png'; pic.append(i); };
    if (a.picture) { const i = h('img'); i.alt = ''; i.onerror = logo; i.src = a.picture; pic.append(i); } else logo();
    return pic;
  }
  function card(a) {
    const el = h('article', 'na-card');
    el.dataset.app = a.id;
    const now = busy.get(a.id), err = said.get(a.id) || (!a.latest ? a.error : '');
    const isOpen = open.has(a.id);
    // The row
    const row = h('div', 'na-row');
    const t = h('button', 'na-t');
    t.type = 'button';
    t.setAttribute('aria-expanded', String(isOpen));
    t.setAttribute('aria-controls', `na-in-${a.id}`);
    const words = h('span', 'na-w');
    words.append(h('b', 'na-name', a.name), h('span', 'na-tag', a.tagline));
    const link = a.kind === 'link';
    const state = link ? 'On itch.io' : a.installed ? (a.update ? `v${a.latest} is out` : `Installed${a.version ? ` · v${a.version}` : ''}`) : a.latest ? `v${a.latest} · ${mb(a.size)}` : a.supported && !a.error ? 'Not released yet' : '';
    t.append(h('i', 'na-chev'), picture(a, 'na-thumb'), words, h('span', `na-state${a.installed ? (a.update ? ' upd' : ' in') : ''}`, state));
    const main = h('span', 'na-main');
    if (now) main.append(h('span', 'na-busy', now));
    else if (link) main.append(btn('primary', 'Get it', () => api.openExternal(a.page)));
    else if (!a.supported) main.append(h('span', 'na-sub', 'For Windows'));
    else if (!a.installed && a.latest) main.append(btn('primary', 'Install', () => act(a, 'install')));
    else if (a.update) main.append(btn('primary', 'Update', () => act(a, 'update')));
    else if (a.canOpen) main.append(btn('ghost', 'Open', () => openApp(a)));
    row.append(t, main);
    el.append(row);
    if (err) { const p = h('p', 'na-err', err); p.setAttribute('role', 'alert'); el.append(p); }
    // What it opens to: made when it's opened (a panel only looks things up while it's showing)
    let inner = null, stop = null;
    const fill = () => {
      inner = h('div', 'na-in');
      inner.id = `na-in-${a.id}`;
      const body = h('div', 'na-body');
      body.append(h('p', 'na-desc', a.description));
      const acts = h('div', 'na-acts');
      if (!now && a.supported && a.installed) {
        if (a.canOpen && a.update) acts.append(btn('ghost', 'Open', () => openApp(a)));
        acts.append(btn('ghost', 'Remove', () => act(a, 'remove')));
      }
      if (a.notes) acts.append(btn('na-link', 'What\'s in it ↗', () => api.openExternal(a.notes)));
      acts.append(btn('na-link', link ? 'Its page ↗' : 'Code ↗', () => api.openExternal(a.page)));
      body.append(acts);
      inner.append(picture(a, 'na-pic'), body);
      if ((a.installed || link) && !now) {
        const more = h('div', 'na-more');
        if (a.after.length) {
          const d = h('details', 'na-after');
          d.open = justIn.has(a.id);
          const ol = h('ol');
          for (const s of a.after) ol.append(h('li', null, s));
          d.append(h('summary', null, justIn.has(a.id) ? 'Installed. Next:' : 'How to use it'), ol);
          more.append(d);
        }
        if (PANELS[a.panel]) { const p = h('div', 'na-panel'); stop = PANELS[a.panel](p); more.append(p); }
        if (more.childNodes.length) inner.append(more);
      }
      el.append(inner);
    };
    const empty = () => { if (stop) stop(); stop = null; if (inner) inner.remove(); inner = null; };
    if (isOpen) fill();
    t.onclick = () => { const on = !inner; setOpen(a.id, on); t.setAttribute('aria-expanded', String(on)); if (on) fill(); else empty(); };
    return { el, stop: empty };
  }
  const openApp = (a) => api.appsOpen(a.id).catch((e) => { said.set(a.id, clean(e)); paint(); });
  function paint() {
    for (const c of cards.values()) if (c.stop) c.stop();
    cards.clear();
    list.textContent = '';
    if (!apps) { list.append(h('p', 'na-sub', 'Loading…')); return; }
    for (const a of apps) { const c = card(a); cards.set(a.id, c); list.append(c.el); }
    if (!apps.length) list.append(h('p', 'na-sub', 'The list of apps can\'t be read right now.'));
    badge();
  }
  function badge() { const n = (apps || []).filter((a) => a.update).length, b = $('na-badge'); b.textContent = n || ''; b.classList.toggle('hidden', !n); }

  // Its words change while it works, without the card being made again.
  api.onAppsProgress((d) => {
    if (!d || !busy.has(d.id) || !d.text) return;
    busy.set(d.id, d.text);
    const s = list.querySelector(`[data-app="${d.id}"] .na-busy`);
    if (s) s.textContent = d.text;
  });

  async function load(o) {
    if (!apps) paint();
    try { const got = await api.appsList(o || {}); apps = Array.isArray(got) ? got : []; } catch { apps = apps || []; }
    paint();
  }
  document.querySelector('.tab[data-tool="apps"]').addEventListener('click', () => { if (!busy.size) load(); });
  $('na-check').onclick = async (e) => {
    const b = e.currentTarget;
    if (busy.size) return;
    b.disabled = true; b.textContent = 'Checking…';
    said.clear();
    await load({ force: true });
    b.textContent = 'Checked'; setTimeout(() => { b.disabled = false; b.textContent = 'Check for updates'; }, 1500);
  };
  // A while after starting: does an app you have need updating? (the number on the Apps tab)
  setTimeout(async () => {
    if (apps) return;
    try { const got = await api.appsList({ quiet: true }); if (!apps && Array.isArray(got) && got.some((a) => a.installed)) { const n = got.filter((a) => a.update).length, b = $('na-badge'); b.textContent = n || ''; b.classList.toggle('hidden', !n); } } catch { /* next time */ }
  }, 90000);
})();
