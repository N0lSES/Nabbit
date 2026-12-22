// The theme editor (Settings → Plug-ins & themes → Edit): a folder theme's colours, fonts, background picture
// and own CSS, with what you change shown on the whole app as you go (main.js builds the sheet the same way as
// for a saved theme). Save writes theme.json and theme.css and uses the theme; Close without saving puts back
// the theme you had. Also: Share… (one .nabbittheme file) and adding one a friend sent (button, or drop it).
(() => {
  const $ = (id) => document.getElementById(id);
  const api = window.api;
  const box = $('st-px-editor'), sel = $('st-px-theme');
  if (!box || !sel || !api || !api.extThemeRead) return;
  const h = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter((k) => k != null && k !== '' && k !== false)); return n; };
  const errText = (e) => String((e && e.message) || e || '').replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  const toast = (t) => { if (window.Player && window.Player.toast) window.Player.toast(t); };
  const P = () => window.NabbitPlugins || {};

  const COLOURS = [
    ['--bg', 'Background'], ['--panel', 'Panels'], ['--panel-2', 'Panels (raised)'], ['--text', 'Text'], ['--muted', 'Quiet text'],
    ['--line', 'Lines'], ['--line-strong', 'Strong lines'], ['--hover', 'Hover'], ['--active', 'Selected'],
    ['--accent', 'Accent'], ['--on-accent', 'Text on accent'], ['--red', 'Red (play, alerts)'], ['--on-red', 'Text on red'], ['--ok', 'Done'], ['--err', 'Error'],
  ];
  const FONTS = [['--mono', 'Most text'], ['--display', 'Titles'], ['--pixel', 'Small labels']];
  const SYSTEM_FONTS = ['Segoe UI', 'Bahnschrift', 'Arial', 'Verdana', 'Tahoma', 'Trebuchet MS', 'Georgia', 'Times New Roman', 'Consolas', 'Cascadia Mono', 'Courier New', 'Lucida Console', 'Impact', 'Comic Sans MS', 'Space Mono', 'Michroma', 'Silkscreen'];

  // Any CSS colour → #rrggbb for the colour picker (its alpha, if any, is kept in the text box).
  const probe = document.createElement('canvas').getContext('2d');
  function toHex(v) {
    probe.fillStyle = '#000'; probe.fillStyle = String(v || '');
    const c = probe.fillStyle;
    if (c.startsWith('#')) return c;
    const m = c.match(/rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)/);
    return m ? `#${[m[1], m[2], m[3]].map((x) => Number(x).toString(16).padStart(2, '0')).join('')}` : '#000000';
  }
  const fontName = (v) => String(v || '').split(',')[0].trim().replace(/^['"]|['"]$/g, '');

  let ed = null; // { id, json, css, files, saved: { json, css }, dirty }
  let timer = 0, ticket = 0;
  function preview() {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      if (!ed) return;
      const my = ++ticket;
      try {
        const r = await api.extThemePreview(ed.id, ed.json, ed.css);
        if (ed && my === ticket && P().applyTheme) P().applyTheme({ id: ed.id, sheet: r.sheet });
        status('');
      } catch (e) { status(errText(e), true); }
    }, 120);
  }
  const changed = () => { if (!ed) return; ed.dirty = true; box.classList.add('dirty'); preview(); };
  let statusEl = null;
  const status = (t, bad) => { if (statusEl) { statusEl.textContent = t || (ed && ed.dirty ? 'Not saved yet' : ''); statusEl.classList.toggle('bad', !!bad); } };

  async function open(id) {
    if (ed && ed.dirty && ed.id !== id && !window.confirm('Close the theme you’re editing without saving it?')) return;
    let r;
    try { r = await api.extThemeRead(id); } catch (e) { toast(errText(e)); return; }
    const json = r.json && typeof r.json === 'object' ? r.json : {};
    json.vars = json.vars && typeof json.vars === 'object' ? json.vars : {};
    ed = { id: r.id, json, css: r.css || '', files: r.files || [], dirty: false };
    draw();
    box.classList.remove('hidden', 'dirty');
    preview();
    box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  async function close(force) {
    if (!ed) return;
    if (!force && ed.dirty && !window.confirm('Close without saving? Your changes to this theme will be lost.')) return;
    ed = null;
    box.classList.add('hidden');
    box.textContent = '';
    try { if (P().applyTheme) P().applyTheme(await api.extThemeGet()); } catch { /* as it is */ }
  }
  async function save() {
    if (!ed) return;
    try {
      const r = await api.extThemeSave(ed.id, ed.json, ed.css);
      if (typeof r === 'string') ed.id = r; // a theme that came with Nabbit: saved as your own copy, which is used from now on
      await api.extThemeSet(ed.id); // and use it
      ed.dirty = false; box.classList.remove('dirty');
      if (P().paintSettings) await P().paintSettings();
      status('Saved');
      toast(`Theme saved: ${ed.json.name || ed.id}`);
    } catch (e) { status(errText(e), true); }
  }
  async function share(id) {
    if (ed && ed.id === id && ed.dirty) await save();
    try { const f = await api.extThemeExport(id); if (f) toast('Theme saved as one file: send it to a friend, who adds it with “Add a theme file…”'); } catch (e) { toast(errText(e)); }
  }
  async function importFile(file) {
    try {
      const r = await api.extThemeImport(file);
      if (!r) return;
      await api.extThemeSet(r.id);
      if (P().paintSettings) await P().paintSettings();
      toast(`Theme added: ${r.name}${r.author ? ` by ${r.author}` : ''}`);
    } catch (e) { toast(errText(e)); }
  }

  // ---------- The editor ----------
  function field(label, input, cls = '') { return h('label', { className: `thed-f ${cls}` }, h('span', { textContent: label }), input); }
  function draw() {
    const j = ed.json, cs = getComputedStyle(document.body);
    box.textContent = '';
    statusEl = h('span', { className: 'thed-status' });
    const head = h('div', { className: 'thed-head' },
      h('b', { textContent: `Editing ${j.name || ed.id}` }), statusEl,
      h('span', { className: 'thed-sp' }),
      h('button', { type: 'button', className: 'primary', textContent: 'Save', onclick: save }),
      h('button', { type: 'button', className: 'ghost small', textContent: 'Share…', onclick: () => share(ed.id) }),
      h('button', { type: 'button', className: 'ghost small', textContent: 'Close', onclick: () => close(false) }));
    box.append(head, h('p', { className: 'hint small', textContent: 'What you change shows on the whole app straight away. Save keeps it; Close without saving puts back what you had.' }));

    // About
    const text = (k, n, ph) => { const i = h('input', { type: 'text', value: j[k] || '', maxLength: n, placeholder: ph || '' }); i.oninput = () => { j[k] = i.value; if (k === 'name') head.querySelector('b').textContent = `Editing ${i.value || ed.id}`; changed(); }; return i; };
    const base = h('select', {}, new Option('Dark or light', 'any'), new Option('Dark', 'dark'), new Option('Light', 'light'));
    base.value = ['dark', 'light'].includes(j.base) ? j.base : 'any';
    base.onchange = () => { j.base = base.value; changed(); };
    box.append(h('div', { className: 'thed-sec' }, h('h3', { textContent: 'About' }),
      h('div', { className: 'thed-grid2' }, field('Name', text('name', 60, 'My theme')), field('By', text('author', 60, 'You')), field('Made for', base), field('Version', text('version', 20, '1.0'))),
      field('Description', text('description', 300, 'What it looks like'), 'wide')));

    // Colours
    const grid = h('div', { className: 'thed-cols' });
    for (const [k, label] of COLOURS) {
      const cur = j.vars[k] || cs.getPropertyValue(k).trim();
      const pick = h('input', { type: 'color', value: toHex(cur), title: label });
      const t = h('input', { type: 'text', value: j.vars[k] || '', placeholder: cur, spellcheck: false });
      pick.oninput = () => { t.value = pick.value; j.vars[k] = pick.value; changed(); };
      t.oninput = () => { const v = t.value.trim(); if (v) { j.vars[k] = v; pick.value = toHex(v); } else delete j.vars[k]; changed(); };
      grid.append(h('label', { className: 'thed-col' }, pick, h('span', { textContent: label }), t));
    }
    box.append(h('div', { className: 'thed-sec' }, h('h3', { textContent: 'Colours' }), grid,
      h('p', { className: 'hint small', textContent: 'The box takes any CSS colour, like rgba(255, 42, 31, .5) for see-through. Empty: Nabbit’s own.' })));

    // Fonts
    const own = () => (Array.isArray(j.fonts) ? j.fonts : []).map((f) => f && f.family).filter(Boolean);
    const fontBox = h('div', { className: 'thed-grid3' });
    const drawFonts = () => {
      fontBox.textContent = '';
      for (const [k, label] of FONTS) {
        const s = h('select');
        s.append(new Option('Nabbit’s own', ''));
        const mine = own();
        if (mine.length) { const g = h('optgroup', { label: 'This theme’s fonts' }); for (const f of mine) g.append(new Option(f, f)); s.append(g); }
        const g2 = h('optgroup', { label: 'On this PC' }); for (const f of SYSTEM_FONTS) g2.append(new Option(f, f)); s.append(g2);
        const now = fontName(j.vars[k]);
        if (now && ![...s.options].some((o) => o.value === now)) s.append(new Option(now, now));
        s.value = j.vars[k] ? now : '';
        s.onchange = () => { if (s.value) j.vars[k] = `'${s.value}', ${k === '--display' ? 'sans-serif' : 'monospace'}`; else delete j.vars[k]; changed(); };
        fontBox.append(field(label, s));
      }
    };
    drawFonts();
    const addFont = h('button', { type: 'button', className: 'ghost small', textContent: 'Add a font file…' });
    addFont.onclick = async () => {
      try {
        const f = await api.extThemeAddFile(ed.id, 'font');
        if (!f) return;
        const family = f.replace(/^.*\//, '').replace(/\.[^.]+$/, '').replace(/[-_]+(regular|normal)$/i, '').replace(/[-_]+/g, ' ').trim() || 'Theme font';
        j.fonts = (Array.isArray(j.fonts) ? j.fonts : []).filter((x) => x && x.family !== family).concat([{ family, file: f }]);
        ed.files.push(f);
        drawFonts(); changed();
        toast(`Font added: ${family}. Pick it above.`);
      } catch (e) { toast(errText(e)); }
    };
    box.append(h('div', { className: 'thed-sec' }, h('h3', { textContent: 'Fonts' }), fontBox, h('div', { className: 'row st-ext-btns' }, addFont)));

    // Background picture
    const bg = () => (typeof j.background === 'string' ? { image: j.background } : j.background && typeof j.background === 'object' ? j.background : null);
    const bgBox = h('div', { className: 'thed-bg' });
    const drawBg = () => {
      bgBox.textContent = '';
      const b = bg();
      const choose = h('button', { type: 'button', className: 'ghost small', textContent: b ? 'Change picture…' : 'Choose a picture…' });
      choose.onclick = async () => {
        try {
          const f = await api.extThemeAddFile(ed.id, 'image');
          if (!f) return;
          const o = bg() || {};
          j.background = { image: f, dim: o.dim ?? 0.6, blur: o.blur ?? 0 };
          ed.files.push(f);
          drawBg(); changed();
        } catch (e) { toast(errText(e)); }
      };
      bgBox.append(h('div', { className: 'row st-ext-btns' }, choose, b ? h('span', { className: 'thed-file', textContent: b.image }) : null,
        b ? h('button', { type: 'button', className: 'ghost small', textContent: 'Remove', onclick: () => { delete j.background; drawBg(); changed(); } }) : null));
      if (!b) return;
      const slider = (label, key, min, max, step, fmt, def) => {
        const v = Number.isFinite(+b[key]) ? +b[key] : def;
        const out = h('span', { className: 'thed-val', textContent: fmt(v) });
        const r = h('input', { type: 'range', min, max, step, value: v });
        r.oninput = () => { const o = bg(); o[key] = +r.value; j.background = o; out.textContent = fmt(+r.value); changed(); };
        return h('label', { className: 'thed-f thed-range' }, h('span', { textContent: label }), r, out);
      };
      bgBox.append(slider('Colour over it', 'dim', 0, 1, 0.05, (v) => `${Math.round(v * 100)}%`, 0.6), slider('Blur', 'blur', 0, 40, 1, (v) => `${v}px`, 0));
      const L = window.NabbitLite;
      if (L && L.reduceFx) bgBox.append(h('p', { className: 'hint small', textContent: `Blur and animations are off while ${L.perf ? 'Performance mode' : 'Reduce effects'} is on, so the theme stays light on your PC.` }));
    };
    drawBg();
    box.append(h('div', { className: 'thed-sec' }, h('h3', { textContent: 'Background picture' }), bgBox));

    // Own CSS
    const ta = h('textarea', { className: 'thed-css', value: ed.css, spellcheck: false, rows: 8, placeholder: '.lp-np-title { letter-spacing: .05em; }' });
    ta.oninput = () => { ed.css = ta.value; changed(); };
    ta.addEventListener('keydown', (e) => { if (e.key === 'Tab') { e.preventDefault(); const p = ta.selectionStart; ta.setRangeText('  ', p, ta.selectionEnd, 'end'); ta.dispatchEvent(new Event('input')); } });
    const files = h('p', { className: 'hint small', textContent: ed.files.length ? `Its pictures and fonts, to use in url("…"): ${ed.files.join(', ')}` : 'Pictures and fonts you add can be used here as url("img/name.png").' });
    box.append(h('div', { className: 'thed-sec' }, h('h3', { textContent: 'Your own CSS' }), ta, files,
      h('div', { className: 'row st-ext-btns' }, h('button', { type: 'button', className: 'ghost small', textContent: 'Open its folder', onclick: () => api.extOpenFolder('themes') }))));
  }

  // ---------- The buttons by the theme list ----------
  const edit = $('st-px-edit'), shareBtn = $('st-px-share'), imp = $('st-px-import');
  const sync = () => {
    const id = sel.value, t = (P().list && P().list() || { themes: [] }).themes.find((x) => x.id === id);
    const ok = !!id && !!t;
    if (edit) { edit.disabled = !ok; edit.title = !ok ? 'Nabbit’s own look can’t be changed here: start a new theme from these colours' : t.builtin ? 'This theme comes with Nabbit: change it, and saving makes your own copy' : 'Change this theme’s colours, fonts and background, and see it as you go'; }
    if (shareBtn) shareBtn.disabled = !ok || !!t.error;
  };
  sel.addEventListener('themes-listed', sync);
  sel.addEventListener('change', () => { sync(); if (ed && sel.value !== ed.id && !ed.dirty) close(true); });
  if (edit) edit.onclick = () => { if (sel.value) open(sel.value); };
  if (shareBtn) shareBtn.onclick = () => { if (sel.value) share(sel.value); };
  if (imp) imp.onclick = () => importFile();
  // Drop a .nabbittheme on Plug-ins & themes.
  const zone = $('st-px');
  const themeFile = (e) => [...(e.dataTransfer && e.dataTransfer.files || [])].find((f) => /\.(nabbittheme|zip)$/i.test(f.name));
  zone.addEventListener('dragover', (e) => { if ([...(e.dataTransfer && e.dataTransfer.items || [])].some((i) => i.kind === 'file')) { e.preventDefault(); zone.classList.add('thed-drop'); } });
  zone.addEventListener('dragleave', (e) => { if (!zone.contains(e.relatedTarget)) zone.classList.remove('thed-drop'); });
  zone.addEventListener('drop', (e) => {
    zone.classList.remove('thed-drop');
    const f = themeFile(e);
    if (!f) return;
    e.preventDefault(); e.stopPropagation();
    const p = api.pathForFile ? api.pathForFile(f) : '';
    if (p) importFile(p);
  });
  sync();
  window.NabbitThemeEditor = { open, close, share, importFile, get editing() { return ed && ed.id; } };
})();
