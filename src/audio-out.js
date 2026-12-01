// Which speakers or headphones Nabbit plays through (Settings → Streaming → Play through, or right-click
// the play bar's speaker button). Default: whatever Windows uses. Applies to everything Nabbit plays:
// the player (its sound graph and its players), Nabbit's voice, the tools' previews. Kept by the
// device's id (and its name, to find it again if the id changes); a device that's gone falls back to
// the Windows default until it's back.
(() => {
  const KEY = 'nabbit.audioOut';
  let want = { id: '', name: '' };
  try { want = { id: '', name: '', ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { /* default */ }
  let devices = []; // [{ id, name }]
  let active = ''; // the id in use now ('' = the default)
  const subs = new Set();

  async function list() {
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      let n = 0;
      devices = all.filter((d) => d.kind === 'audiooutput' && d.deviceId !== 'default' && d.deviceId !== 'communications')
        .map((d) => ({ id: d.deviceId, name: d.label || `Output ${++n}` }));
    } catch { devices = []; }
    return devices;
  }
  // The id to use: the chosen device if it's here (by id, else by name), else the default.
  function resolve() {
    if (!want.id && !want.name) return '';
    const d = devices.find((x) => x.id === want.id) || devices.find((x) => want.name && x.name === want.name);
    return d ? d.id : '';
  }

  // Everything that makes sound: each player before it plays, each sound graph as it's made.
  const contexts = new Set();
  // Players (kept weakly, so ones thrown away are let go): switched before they play, and when it changes.
  const players = new Set();
  const proto = HTMLMediaElement.prototype;
  const play0 = proto.play;
  proto.play = function (...a) {
    if (!this.__outSeen) { this.__outSeen = true; players.add(new WeakRef(this)); }
    if (typeof this.setSinkId === 'function' && (this.sinkId || '') !== active) {
      return this.setSinkId(active).catch(() => {}).then(() => play0.apply(this, a));
    }
    return play0.apply(this, a);
  };
  const AC = window.AudioContext;
  if (AC && typeof AC.prototype.setSinkId === 'function') {
    window.AudioContext = class extends AC {
      constructor(o) {
        super(o);
        contexts.add(new WeakRef(this));
        if (active) this.setSinkId(active).catch(() => {});
      }
    };
  }
  function applyAll() {
    const id = resolve();
    if (id === active) return;
    active = id;
    const els = new Set(document.querySelectorAll('audio, video'));
    for (const r of players) { const el = r.deref(); if (el) els.add(el); else players.delete(r); }
    for (const el of els) if (typeof el.setSinkId === 'function' && (el.sinkId || '') !== active) el.setSinkId(active).catch(() => {});
    for (const r of contexts) { const c = r.deref(); if (!c) { contexts.delete(r); continue; } if (c.state !== 'closed') c.setSinkId(active).catch(() => {}); }
    for (const f of subs) { try { f(); } catch { /* one listener */ } }
  }

  function choose(d) {
    want = d ? { id: d.id, name: d.name } : { id: '', name: '' };
    try { localStorage.setItem(KEY, JSON.stringify(want)); } catch { /* not kept */ }
    applyAll();
    paintSelect();
  }
  // Plugged in or out: the list again, and back to the chosen one when it returns.
  if (navigator.mediaDevices) navigator.mediaDevices.addEventListener('devicechange', async () => { await list(); applyAll(); paintSelect(); });

  // ---------- Settings → Streaming ----------
  const sel = document.getElementById('st-audioout');
  function paintSelect() {
    if (!sel) return;
    sel.textContent = '';
    const add = (v, t) => { const o = document.createElement('option'); o.value = v; o.textContent = t; sel.append(o); };
    add('', 'Windows default');
    for (const d of devices) add(d.id, d.name);
    const here = resolve();
    if ((want.id || want.name) && !here) add('__gone', `${want.name || 'The chosen device'} (not connected: using the default)`);
    sel.value = here || (want.id || want.name ? '__gone' : '');
  }
  if (sel) {
    sel.addEventListener('focus', async () => { await list(); paintSelect(); });
    sel.addEventListener('change', () => { if (sel.value === '__gone') return; choose(devices.find((d) => d.id === sel.value) || null); });
  }

  // ---------- The play bar: right-click the speaker ----------
  const mute = document.getElementById('lp-mute');
  if (mute) {
    mute.title = 'Mute (right-click, or the arrow beside it: play through…)';
    // A small arrow beside the speaker: the same menu, so it's plain there is one.
    const caret = document.createElement('button');
    caret.type = 'button'; caret.className = 'lp-out-caret'; caret.id = 'lp-out';
    caret.title = 'Play through… (speakers or headphones)'; caret.setAttribute('aria-label', 'Play through…'); caret.setAttribute('aria-haspopup', 'menu');
    caret.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 8.5l7 7 7-7"/></svg>';
    mute.after(caret);
    // (a click while it's open closes it)
    caret.addEventListener('click', () => { if (Date.now() - shutAt < 400) return; const b = mute.getBoundingClientRect(); outMenu(b.left, b.top - 4); });
    mute.addEventListener('contextmenu', (e) => { e.preventDefault(); outMenu(e.clientX, e.clientY); });
  }
  let shutAt = 0;
  async function outMenu(x, y) {
    {
      await list();
      for (const m of document.querySelectorAll('.sm-ctx')) m.remove();
      const m = document.createElement('div');
      m.className = 'lp-ctx sm-ctx';
      m.setAttribute('role', 'menu');
      const head = document.createElement('div'); head.className = 'lp-ctx-h'; head.textContent = 'Play through';
      m.append(head);
      const here = resolve();
      const item = (label, on, fn) => {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'lp-ctx-i'; b.setAttribute('role', 'menuitemradio'); b.setAttribute('aria-checked', String(on));
        b.textContent = `${on ? '● ' : '○ '}${label}`;
        b.onclick = () => { m.remove(); fn(); };
        m.append(b);
      };
      item('Windows default', !here, () => choose(null));
      for (const d of devices) item(d.name, here === d.id, () => choose(d));
      document.body.append(m);
      const r = m.getBoundingClientRect();
      m.style.left = `${Math.max(4, Math.min(x, innerWidth - r.width - 8))}px`;
      m.style.top = `${Math.max(4, Math.min(y - r.height, innerHeight - r.height - 8))}px`;
      const close = (ev) => { if (!m.isConnected) { removeEventListener('pointerdown', close, true); return; } if (!m.contains(ev.target)) { if (ev.target.closest && ev.target.closest('#lp-out')) shutAt = Date.now(); m.remove(); removeEventListener('pointerdown', close, true); } };
      addEventListener('pointerdown', close, true);
    }
  }

  list().then(() => { applyAll(); paintSelect(); });
  window.AudioOut = {
    get id() { return active; },
    get name() { const d = devices.find((x) => x.id === active); return d ? d.name : 'Windows default'; },
    list, choose, on: (f) => { subs.add(f); return () => subs.delete(f); },
  };
})();
