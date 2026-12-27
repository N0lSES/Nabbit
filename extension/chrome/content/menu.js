// The download menu that opens under a page's Nabbit button: the download options (like the app's
// album options row), "Show in app" and "Download". It lives in its own shadow root on <html>, so the
// page's styles can't change it and it never touches the page's own elements.
// eslint-disable-next-line no-var
var nabbitMenu; // shared with the other content scripts
(function () {
  // The app's HUD look (square edges, mono type, red accent), light or dark to match the app (the theme
  // comes with the options). Fonts come from the extension (see loadFonts); system fonts stand in until then.
  const CSS = `
    :host { all: initial; }
    .panel { --bg: #0c0c0c; --panel: #151514; --line: #3a3a38; --text: #e9e9e6; --muted: #9c9c98; --hover: #20201f; --red: #ff2a1f; --err: #ff5a4f;
      --mono: 'Nabbit Space Mono', 'Space Mono', Consolas, 'Cascadia Mono', ui-monospace, monospace; --display: 'Nabbit Michroma', Michroma, Bahnschrift, 'Segoe UI', sans-serif; --ease: cubic-bezier(.2, .8, .2, 1); }
    .panel.light { --bg: #e8e8e5; --panel: #f3f3f1; --line: #b9b9b6; --text: #0e0e0e; --muted: #5e5e5e; --hover: #dcdcd9; --err: #c62828; }
    * { box-sizing: border-box; border-radius: 0; }
    .panel { position: fixed; z-index: 2147483646; width: 350px; padding: 0 12px 12px; background: var(--panel); border: 1px solid var(--text);
      box-shadow: 4px 4px 0 var(--red), 8px 8px 0 var(--text); color: var(--text); font: 12px/1.45 var(--mono); }
    .head { display: flex; align-items: center; gap: 8px; margin: 0 -12px 8px; padding: 8px 8px 7px 12px; border-bottom: 1px solid var(--text);
      font-size: 11px; letter-spacing: .14em; text-transform: uppercase; background: var(--bg); }
    .head .logo { width: 18px; height: 18px; image-rendering: pixelated; flex: none; }
    .head .nm { font-family: var(--display); letter-spacing: .08em; }
    .head .mode { color: var(--muted); }
    .head .x { margin-left: auto; width: 24px; height: 24px; border: 1px solid transparent; background: none; color: var(--muted); cursor: pointer; font: inherit; font-size: 12px; }
    .head .x:hover { border-color: var(--text); color: var(--text); }
    .ticks { height: 5px; margin: 0 -12px 10px; opacity: .3; background: linear-gradient(90deg, var(--text) 0 1px, transparent 1px) 0 0 / 8px 100% repeat-x; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
    .lbl { display: flex; flex-direction: column; gap: 4px; min-width: 0; font-size: 9.5px; letter-spacing: .14em; text-transform: uppercase; color: var(--muted); }
    .dd-native { position: absolute; width: 1px; height: 1px; opacity: 0; pointer-events: none; margin: 0; padding: 0; border: 0; }
    .dd-btn { display: flex; align-items: center; gap: 8px; width: 100%; padding: 7px 9px; border: 1px solid var(--text); background: var(--bg); color: var(--text);
      font: inherit; font-size: 12px; letter-spacing: 0; text-transform: none; text-align: left; cursor: pointer; transition: box-shadow .2s ease; }
    .dd-btn:hover:not(:disabled) { box-shadow: 0 0 0 3px var(--hover); }
    .dd-btn:focus-visible, .dd-btn[aria-expanded="true"] { outline: none; box-shadow: 0 0 0 3px var(--hover), 3px 3px 0 var(--red); }
    .dd-btn:disabled { color: var(--muted); border-color: var(--line); cursor: default; }
    .dd-val { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .dd-caret { font-size: 9px; transition: transform .2s var(--ease); }
    .dd-btn[aria-expanded="true"] .dd-caret { transform: rotate(180deg); }
    .dd-pop { position: fixed; z-index: 2; max-height: 240px; overflow-y: auto; padding: 4px 0; background: var(--panel); border: 1px solid var(--text);
      box-shadow: 4px 4px 0 var(--text); scrollbar-width: thin; }
    .dd-pop.up { box-shadow: 4px -4px 0 var(--text); }
    .dd-group { padding: 7px 10px 3px; font-size: 9.5px; letter-spacing: .14em; text-transform: uppercase; color: var(--muted); border-top: 1px dashed var(--line); }
    .dd-group:first-child { border-top: 0; }
    .dd-item { display: flex; align-items: center; gap: 6px; width: 100%; padding: 6px 10px; border: 0; color: var(--text); font: inherit; font-size: 12px;
      text-align: left; cursor: pointer; background: linear-gradient(var(--hover), var(--hover)) left / 0% 100% no-repeat; transition: background-size .2s var(--ease); }
    .dd-group ~ .dd-item { padding-left: 18px; }
    .dd-item:hover, .dd-item:focus-visible { background-size: 100% 100%; outline: none; }
    .dd-item.on { background: var(--text); color: var(--bg); }
    .dd-item.on::before { content: '▸'; color: var(--red); }
    .checks { display: flex; flex-wrap: wrap; gap: 6px 16px; margin-top: 12px; }
    .checks label { display: inline-flex; align-items: center; gap: 7px; cursor: pointer; }
    .checks input { appearance: none; width: 14px; height: 14px; margin: 0; border: 1px solid var(--text); background: var(--bg); cursor: pointer; display: grid; place-items: center; }
    .checks input:checked::after { content: ''; width: 8px; height: 8px; background: var(--red); }
    .checks input:focus-visible { outline: none; box-shadow: 0 0 0 3px var(--hover), 2px 2px 0 var(--red); }
    .also { display: flex; margin: 12px -12px 0; border-top: 1px solid var(--line); border-bottom: 1px solid var(--line); }
    .also button { flex: 1; padding: 8px 6px; border: 0; border-left: 1px solid var(--line); background: none; color: var(--text); font: inherit; font-size: 11.5px; cursor: pointer; }
    .also button:first-child { border-left: 0; }
    .also button:hover { background: var(--hover); }
    .also button:focus-visible { outline: 2px solid var(--red); outline-offset: -2px; }
    .also button[data-state="ok"] { color: #3fae66; } .also button[data-state="err"] { color: var(--err); }
    .buttons { display: flex; gap: 10px; margin-top: 14px; }
    button.b { flex: 1; padding: 8px 10px; font: inherit; font-size: 11px; letter-spacing: .12em; text-transform: uppercase; cursor: pointer; border: 1px solid var(--text);
      color: var(--text); background: linear-gradient(var(--text), var(--text)) left / 0% 100% no-repeat var(--bg); transition: background-size .28s var(--ease), color .2s ease; }
    button.b:hover:not(:disabled) { background-size: 100% 100%; color: var(--bg); }
    button.go { border: 0; background: var(--text); color: var(--bg); font-weight: 700; transition: transform .15s ease, box-shadow .15s ease; }
    button.go::after { content: ' ▸▸'; }
    button.go:hover:not(:disabled) { transform: translate(-3px, -3px); box-shadow: 3px 3px 0 var(--red), 6px 6px 0 var(--text); }
    button.go:active:not(:disabled) { transform: none; box-shadow: none; }
    button.b:focus-visible { outline: none; box-shadow: 0 0 0 3px var(--hover), 3px 3px 0 var(--red); }
    button.b:disabled { opacity: .5; cursor: default; }
    .msg { margin-top: 10px; font-size: 11px; color: var(--muted); }
    .msg.err { color: var(--err); } .msg.err::before { content: '! '; }
    .msg.ok { color: var(--text); } .msg.ok::before { content: '▸ '; color: var(--red); }
    @media (prefers-reduced-motion: reduce) { * { transition: none !important; } }`;

  // The app's fonts, from the extension. Declared on the page (fonts declared inside a shadow root aren't
  // used), under names of their own so they can't clash with the page's fonts. Only added once a menu opens.
  let fontsLoaded = false;
  function loadFonts() {
    if (fontsLoaded) return;
    fontsLoaded = true;
    try {
      const url = (f) => browser.runtime.getURL(`fonts/${f}`);
      const st = document.createElement('style');
      st.textContent = `@font-face { font-family: 'Nabbit Space Mono'; src: url('${url('SpaceMono-Regular.ttf')}') format('truetype'); font-weight: 400; }
        @font-face { font-family: 'Nabbit Space Mono'; src: url('${url('SpaceMono-Bold.ttf')}') format('truetype'); font-weight: 700; }
        @font-face { font-family: 'Nabbit Michroma'; src: url('${url('Michroma-Regular.ttf')}') format('truetype'); }`;
      document.documentElement.append(st);
    } catch {}
  }

  let host = null;
  let panel = null;
  let anchor = null;
  let shows = ''; // which of the button's menus: what it downloads, and how

  function close() {
    ddClose();
    if (host) host.remove();
    host = panel = anchor = null;
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', reposition);
    window.removeEventListener('scroll', reposition, true);
  }
  const outside = (e) => { if (host && !e.composedPath().includes(host) && !(anchor && e.composedPath().includes(anchor))) close(); };
  const onKey = (e) => {
    if (e.key !== 'Escape') return;
    if (dd.pop) { e.stopPropagation(); ddClose(true); } else close(); // Esc closes an open list first
  };
  let queued = false;
  const reposition = () => {
    if (!panel || !anchor || queued) return;
    ddClose();
    queued = true;
    requestAnimationFrame(() => { queued = false; if (panel && anchor) { if (anchor.isConnected) place(); else close(); } });
  };

  function place() {
    const r = anchor.getBoundingClientRect();
    const w = panel.offsetWidth + 8; // (with its shadow)
    const left = Math.max(8, Math.min(r.left, (document.documentElement.clientWidth || window.innerWidth) - w - 8));
    panel.style.left = `${left}px`;
    const h = panel.offsetHeight || 220;
    // Open below the button unless there's no room; then keep that side while scrolling.
    if (!panel.dataset.side) panel.dataset.side = r.bottom + 8 + h > window.innerHeight - 8 && r.top - h - 8 > 8 ? 'above' : 'below';
    panel.style.top = `${panel.dataset.side === 'above' ? r.top - h - 8 : r.bottom + 8}px`;
  }

  const el = (tag, props = {}, kids = []) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
  function fill(select, items, value) {
    select.innerHTML = '';
    const groups = new Map();
    for (const it of items) {
      const opt = el('option', { value: it.value, textContent: it.label });
      if (it.group) {
        if (!groups.has(it.group)) { const g = el('optgroup', { label: it.group }); groups.set(it.group, g); select.append(g); }
        groups.get(it.group).append(opt);
      } else select.append(opt);
    }
    select.disabled = false;
    if (value != null && items.some((i) => i.value === String(value))) select.value = String(value);
  }
  function off(select, text) { select.innerHTML = ''; select.append(el('option', { textContent: text })); select.disabled = true; }
  const khz = (x) => `${x / 1000} kHz`;

  // A dropdown in the app's style. Firefox draws a <select>'s list itself (it can't be styled), so the
  // <select> stays hidden and keeps the value; this button and list show it. Its list opens below the
  // button, or above when there's no room.
  const dd = { pop: null, btn: null, select: null };
  function ddClose(refocus) {
    if (!dd.pop) return;
    dd.pop.remove();
    dd.btn.setAttribute('aria-expanded', 'false');
    if (refocus) dd.btn.focus();
    dd.pop = dd.btn = dd.select = null;
  }
  function ddPick(select, value) {
    if (select.value !== value) { select.value = value; select.dispatchEvent(new Event('change')); }
    ddClose(true);
  }
  function ddOpen(select, btn) {
    const again = dd.select === select;
    ddClose();
    if (again) return;
    const pop = el('div', { className: 'dd-pop' });
    pop.setAttribute('role', 'listbox');
    let lastGroup = null;
    for (const o of select.options) {
      const g = o.parentElement.tagName === 'OPTGROUP' ? o.parentElement : null;
      if (g && g !== lastGroup) pop.append(el('div', { className: 'dd-group', textContent: g.label }));
      lastGroup = g;
      const item = el('button', { type: 'button', className: `dd-item${o.value === select.value ? ' on' : ''}`, textContent: o.textContent });
      item.setAttribute('role', 'option');
      item.onclick = () => ddPick(select, o.value);
      pop.append(item);
    }
    pop.addEventListener('keydown', (e) => {
      const items = [...pop.querySelectorAll('.dd-item')];
      let i = items.indexOf(pop.getRootNode().activeElement);
      if (e.key === 'ArrowDown') i = Math.min(items.length - 1, i + 1);
      else if (e.key === 'ArrowUp') i = Math.max(0, i - 1);
      else if (e.key === 'Home') i = 0;
      else if (e.key === 'End') i = items.length - 1;
      else if (e.key === 'Tab') return ddClose();
      else return;
      e.preventDefault();
      items[i].focus();
    });
    panel.append(pop);
    const r = btn.getBoundingClientRect();
    pop.style.left = `${r.left}px`;
    pop.style.minWidth = `${r.width}px`;
    pop.style.maxWidth = `${Math.max(r.width, 300)}px`;
    const h = Math.min(pop.scrollHeight + 2, 240);
    const up = r.bottom + 4 + h > window.innerHeight - 6 && r.top - h - 4 > 6;
    pop.classList.toggle('up', up);
    pop.style.top = `${up ? r.top - h - 4 : r.bottom + 4}px`;
    const left = Math.min(r.left, window.innerWidth - pop.offsetWidth - 6);
    pop.style.left = `${Math.max(6, left)}px`;
    btn.setAttribute('aria-expanded', 'true');
    Object.assign(dd, { pop, btn, select });
    (pop.querySelector('.dd-item.on') || pop.querySelector('.dd-item'))?.focus();
  }
  // Wraps a <select> (fill / off still work on it) → the element to put in the form.
  function ddWrap(select) {
    select.className = 'dd-native';
    select.tabIndex = -1;
    select.setAttribute('aria-hidden', 'true');
    const val = el('span', { className: 'dd-val' });
    const btn = el('button', { type: 'button', className: 'dd-btn' }, [val, el('span', { className: 'dd-caret', textContent: '▾' })]);
    btn.setAttribute('aria-haspopup', 'listbox');
    btn.setAttribute('aria-expanded', 'false');
    const sync = () => {
      const o = select.options[select.selectedIndex];
      val.textContent = o ? o.textContent : '';
      btn.disabled = select.disabled;
      if (select.disabled && dd.select === select) ddClose();
    };
    // fill() / off() change the options and the value together; the observer runs after both.
    new MutationObserver(sync).observe(select, { childList: true, subtree: true, attributes: true });
    select.addEventListener('change', sync);
    btn.onclick = () => ddOpen(select, btn);
    btn.onkeydown = (e) => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      if (e.altKey || !dd.pop) return ddOpen(select, btn);
    };
    sync();
    return el('span', { style: 'display:contents' }, [select, btn]);
  }
  // A labelled dropdown for the grid.
  const field = (text, select) => el('div', { className: 'lbl' }, [el('span', { textContent: text }), ddWrap(select)]);

  // url: what to download; mode: 'video' | 'music'; title: shown in the app's jobs list.
  // (a little panel saying so, with a button that reloads the page)
  function old(button) {
    anchor = button;
    host = document.createElement('nabbit-menu');
    const root = host.attachShadow({ mode: 'closed' });
    root.append(el('style', { textContent: CSS }));
    panel = el('div', { className: 'panel' });
    const go = el('button', { className: 'b go', textContent: 'Reload the page' });
    go.onclick = () => location.reload();
    panel.append(el('div', { className: 'head' }, [el('span', { className: 'nm', textContent: 'Nabbit' })]), el('div', { className: 'ticks' }),
      el('div', { className: 'msg', textContent: 'The Nabbit extension was updated while this page was open. Reload the page to use it here.' }), el('div', { className: 'buttons' }, [go]));
    root.append(panel);
    document.documentElement.append(host);
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', onKey, true);
    place();
  }
  const closeIn = (ms) => { const mine = host; setTimeout(() => { if (host === mine) close(); }, ms); }; // (not one opened since)
  nabbitMenu = async function (button, { url, mode, title, isList }) {
    const same = anchor === button && shows === `${mode} ${url}`;
    close();
    if (same) return; // a second click closes it
    // The extension was updated while this page was open: what's on the page is the old one's, cut off.
    if (!browser.runtime || !browser.runtime.id) { old(button); return; }
    anchor = button;
    shows = `${mode} ${url}`;
    loadFonts();
    host = document.createElement('nabbit-menu');
    const root = host.attachShadow({ mode: 'closed' });
    root.append(el('style', { textContent: CSS }));
    const mine = panel = el('div', { className: 'panel' });
    browser.storage.local.get(['theme', 'accent']).then((t) => { if (!panel) return; if (t.theme === 'light') panel.classList.add('light'); if (/^#[0-9a-f]{6}$/i.test(t.accent || '')) panel.style.setProperty('--red', t.accent); }).catch(() => {});
    root.append(panel);
    panel.addEventListener('pointerdown', (e) => { if (dd.pop && !e.composedPath().some((n) => n === dd.pop || n === dd.btn)) ddClose(); });
    document.documentElement.append(host);
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', reposition);
    // Follow the button while the page (or any scrolling box on it) scrolls.
    window.addEventListener('scroll', reposition, { capture: true, passive: true });

    const msg = el('div', { className: 'msg', textContent: 'Loading options…' });
    const x = el('button', { className: 'x', textContent: '✕', title: 'Close' });
    x.onclick = close;
    panel.append(el('div', { className: 'head' }, [el('img', { className: 'logo', src: browser.runtime.getURL('icons/icon-48.png'), alt: '' }), el('span', { className: 'nm', textContent: 'Nabbit' }), el('span', { className: 'mode', textContent: mode === 'music' ? '// Music' : '// Video' }), x]),
      el('div', { className: 'ticks' }), msg);
    place();

    const res = await browser.runtime.sendMessage({ type: 'options' }).catch(() => null);
    if (!panel || panel !== mine) return;
    if (!res || !res.ok) {
      msg.className = 'msg err';
      msg.textContent = (res && res.error) || 'Couldn’t reach Nabbit.';
      const app = el('button', { className: 'b', textContent: 'Show in app' });
      app.onclick = () => { nabbitSend(app, url, mode); closeIn(600); };
      panel.append(el('div', { className: 'buttons' }, [app]));
      return place();
    }
    msg.remove();
    const o = res.options;
    panel.classList.toggle('light', o.theme === 'light');
    if (/^#[0-9a-f]{6}$/i.test(o.accent || '')) panel.style.setProperty('--red', o.accent);
    try { browser.storage.local.set({ theme: o.theme, accent: o.accent || '' }); } catch {}
    // (kept only once you've picked something yourself: until then it starts where the app does)
    const saved = (await browser.storage.local.get('picks')).picks || {};
    browser.storage.local.remove('quickOpts').catch(() => {});
    if (panel !== mine) return;
    const can = (x) => (o.can || []).includes(x), starts = o.defaults || { youtube: 'best:mp3', other: 'orig:best', video: { quality: 'best', container: 'mp4' } };
    const yt = /(^|\.)(youtube\.com|youtu\.be)$/i.test(new URL(url).hostname);
    const place_ = mode === 'music' && !yt ? 'music-other' : mode; // (YouTube and SoundCloud each remember their own)
    const prefs = saved[place_] || {};
    let picked = !!saved[place_];
    const grid = el('div', { className: 'grid' });
    let read;
    const extras = {};

    if (mode === 'video') {
      const q = el('select');
      const c = el('select');
      const only = can('audio') && o.video.audio ? o.video.audio : [];
      fill(q, o.video.qualities, prefs.quality || starts.video.quality);
      fill(c, [...o.video.containers, ...only], prefs.container || starts.video.container);
      const sound = () => only.some((x) => x.value === c.value);
      const lock = () => { if (sound()) off(q, 'Best available'); else if (q.disabled) fill(q, o.video.qualities, prefs.quality || starts.video.quality); };
      c.addEventListener('change', lock);
      lock();
      for (const x of [q, c]) x.addEventListener('change', () => { picked = true; });
      grid.append(field('Quality', q), field('Format', c));
      // (only the sound: a song, as far as Nabbit's concerned)
      read = () => (sound() ? { as: 'music', keep: { ...prefs, container: c.value }, format: c.value, kbps: c.value === 'convert:mp3' ? 320 : null } : { quality: q.value, container: c.value });
    } else {
      const m = o.music;
      const f = el('select');
      const q = el('select');
      const sr = el('select');
      const pk = el('select');
      // "Highest quality possible" is for YouTube only (SoundCloud's streams don't go that high).
      const formats = yt ? m.formats : m.formats.filter((x) => !String(x.value).startsWith('best:'));
      fill(f, formats, prefs.format && formats.some((x) => x.value === prefs.format) ? prefs.format : yt ? starts.youtube : starts.other);
      const update = () => {
        const [kind, ext] = f.value.split(':');
        if (kind === 'convert' && m.lossless.includes(ext)) fill(q, m.bits.map((b) => ({ value: `bits:${b}`, label: `${b}-bit` })), prefs.quality && prefs.quality.startsWith('bits:') ? prefs.quality : 'bits:16');
        else if (kind === 'convert') fill(q, [{ value: 'auto', label: 'Auto (preset quality)' }, ...m.kbps.map((k) => ({ value: `kbps:${k}`, label: `${k} kbps` }))], prefs.quality || 'auto');
        else off(q, kind === 'slsk' ? 'Best copy' : f.value === 'best:mp3' ? '320 kbps' : f.value === 'best:flac' ? '16-bit' : 'Best available');
        if (kind === 'convert') fill(sr, [{ value: 'auto', label: 'Auto (source)' }, ...(m.rates[ext] || []).map((r) => ({ value: String(r), label: khz(r) }))], prefs.sampleRate || 'auto');
        else off(sr, kind === 'slsk' ? 'Best copy' : kind === 'best' ? 'Up to 48 kHz' : 'Source rate');
      };
      f.onchange = update;
      for (const x of [f, q, sr, pk]) x.addEventListener('change', () => { picked = true; });
      update();
      fill(pk, m.packages, prefs.package || 'folder');
      const first = field('Format', f);
      first.style.gridColumn = '1 / -1'; // (its names are long, and the end of one is what matters)
      grid.append(first, field('Quality', q), field('Sample rate', sr));
      if (isList) grid.append(field('Save as', pk));
      read = () => ({
        format: f.value,
        quality: q.disabled ? null : q.value,
        kbps: !q.disabled && q.value.startsWith('kbps:') ? Number(q.value.slice(5)) : null,
        bits: !q.disabled && q.value.startsWith('bits:') ? Number(q.value.slice(5)) : null,
        sampleRate: !sr.disabled && /^\d+$/.test(sr.value) ? Number(sr.value) : null,
        package: pk.value,
        ...(extras.cover ? { cover: extras.cover.checked, lyrics: extras.lyrics.checked } : {}),
      });
      if (can('extras')) for (const [k, name, about] of [['cover', 'Cover art', 'The cover, saved inside the file'], ['lyrics', 'Synced lyrics', 'Timed lyrics from LRCLIB, saved inside the file']]) {
        extras[k] = el('input', { type: 'checkbox', checked: prefs[k] !== false });
        extras[k].onchange = () => { picked = true; };
        extras[`${k}Row`] = el('label', { title: about }, [extras[k], name]);
      }
    }

    // Without downloading: played, queued, or kept to watch.
    const also = el('div', { className: 'also' });
    const act = (text, about, fn) => { const b = el('button', { type: 'button', title: about }, [el('span', { className: 'nabbit-label', textContent: text })]); b.dataset.title = about; b.onclick = () => fn(b); also.append(b); };
    if (can('play')) act(mode === 'music' ? '▶ Play' : '▶ Listen', 'Play it in Nabbit now', (b) => nabbitSend(b, url, 'play', title));
    if (can('queue')) act('+ Queue', 'Add it to the queue in Nabbit', (b) => nabbitSend(b, url, 'queue', title));
    if (mode === 'video' && yt) act('⏱ Watch later', 'Download it to watch later in Nabbit', async (b) => { const l = b.firstChild; const r2 = await browser.runtime.sendMessage({ type: 'later', url, title }).catch(() => null); b.dataset.state = r2 && r2.ok ? 'ok' : 'err'; l.textContent = r2 && r2.ok ? 'Saved' : 'Couldn’t send'; });

    const status = el('div', { className: 'msg' });
    const app = el('button', { className: 'b', textContent: 'Show in app' });
    const go = el('button', { className: 'b go', textContent: 'Download' });
    app.onclick = () => { nabbitSend(app, url, mode); closeIn(600); };
    go.onclick = async () => {
      const choice = read();
      const { as, keep, ...send } = choice;
      if (picked) { saved[place_] = keep || { ...send, sampleRate: send.sampleRate ? String(send.sampleRate) : 'auto' }; browser.storage.local.set({ picks: saved }).catch(() => {}); }
      go.disabled = true;
      go.textContent = 'Starting…';
      const r = await browser.runtime.sendMessage({ type: 'download', url, mode: as || mode, options: send, title }).catch(() => null);
      if (r && r.ok) {
        status.className = 'msg ok';
        status.textContent = 'Downloading — progress is in the Nabbit jobs window.';
        go.textContent = 'Started';
        closeIn(1400);
      } else {
        status.className = 'msg err';
        status.textContent = (r && r.error) || 'Couldn’t reach Nabbit.';
        go.disabled = false;
        go.textContent = 'Download';
      }
      place();
    };
    panel.append(grid, ...(extras.cover ? [el('div', { className: 'checks' }, [extras.coverRow, extras.lyricsRow])] : []), ...(also.children.length ? [also] : []), el('div', { className: 'buttons' }, [app, go]), status);
    place();
    go.focus();
  };
  nabbitMenu.close = close;
})();
