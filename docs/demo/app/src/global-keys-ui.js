// Settings → Keyboard shortcuts: your own shortcuts that work everywhere (main.js: applyGlobalKeys), and
// play / pause pressed twice to show or hide Nabbit.
(() => {
  const $ = (id) => document.getElementById(id);
  const rowsBox = $('st-gkeys-rows'), note = $('st-gkeys-note'), dbl = $('st-mdouble');
  if (!rowsBox || !window.api || !window.api.globalKeysGet) return;
  const ACTIONS = [['playpause', 'Play / pause'], ['next', 'Next song'], ['prev', 'Previous song'], ['volup', 'Volume up'], ['voldown', 'Volume down'], ['mute', 'Mute'], ['like', 'Love the song (♥)'], ['songid', 'What\'s this song? (listen)'], ['show', 'Show / hide Nabbit']];
  const h = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  let state = { keys: {}, failed: [], mediaFailed: [], double: true };
  // A key press → Electron's name for it ("Ctrl+Alt+P"), or '' while only modifiers are down.
  function accel(e) {
    const mods = [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Super'].filter(Boolean);
    const c = e.code;
    const k = c.startsWith('Key') ? c.slice(3) : c.startsWith('Digit') ? c.slice(5) : /^F\d{1,2}$/.test(c) ? c
      : /^Numpad\d$/.test(c) ? `num${c.slice(6)}` : { Space: 'Space', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown', Insert: 'Insert', Delete: 'Delete', Comma: ',', Period: '.', Slash: '/', Backslash: '\\', BracketLeft: '[', BracketRight: ']', Minus: '-', Equal: '=', Semicolon: ';', Quote: "'", Backquote: '`' }[c];
    return { mods, k };
  }
  const shown = (a) => (a || '').replace(/\+/g, ' + ');
  function paint() {
    rowsBox.textContent = '';
    dbl.checked = state.double;
    for (const [a, label] of ACTIONS) {
      const row = h('div', 'gk-row');
      const inp = h('input', 'gk-in');
      inp.type = 'text'; inp.readOnly = true; inp.value = shown(state.keys[a]); inp.placeholder = 'Not set';
      inp.setAttribute('aria-label', `${label}: shortcut`);
      if (state.failed.includes(a)) { inp.classList.add('bad'); inp.title = 'Another app already uses these keys: pick others'; }
      inp.addEventListener('focus', () => { inp.value = ''; inp.placeholder = 'Press the keys…'; });
      inp.addEventListener('blur', () => { inp.placeholder = 'Not set'; inp.value = shown(state.keys[a]); });
      inp.addEventListener('keydown', (e) => {
        e.preventDefault(); e.stopPropagation();
        if (e.key === 'Escape') { inp.blur(); return; }
        if ((e.key === 'Backspace' || e.key === 'Delete') && !e.ctrlKey && !e.altKey && !e.shiftKey) { save({ [a]: '' }); inp.blur(); return; }
        const { mods, k } = accel(e);
        if (!k) { inp.value = mods.length ? `${mods.join(' + ')} + …` : ''; return; }
        // Plain letters would take over typing everywhere: a modifier (or an F key) is needed.
        if (!mods.length && !/^F\d/.test(k)) { inp.value = 'Add Ctrl, Alt or Shift'; return; }
        save({ [a]: [...mods, k].join('+') });
        inp.blur();
      });
      const x = h('button', 'ghost gk-x', '✕');
      x.type = 'button'; x.title = `Clear ${label}`; x.setAttribute('aria-label', x.title);
      x.onclick = () => save({ [a]: '' });
      row.append(h('span', 'gk-name', label), inp, x);
      rowsBox.append(row);
    }
    const bits = [];
    if (state.failed.length) bits.push(`Another app already uses the keys for: ${state.failed.map((a) => (ACTIONS.find((x) => x[0] === a) || [a, a])[1]).join(', ')}.`);
    if ((state.mediaFailed || []).length) bits.push(`Another app holds these media keys: ${state.mediaFailed.join(', ')}. Windows' media controls still reach Nabbit, but that app may react too.`);
    note.textContent = bits.join(' ');
  }
  async function save(keys) {
    try { const r = await window.api.globalKeysSet({ keys }); if (r && r.keys) state = r; } catch { /* as it was */ }
    paint();
  }
  dbl.addEventListener('change', async () => { try { const r = await window.api.globalKeysSet({ double: dbl.checked }); if (r && r.keys) state = r; } catch { /* as it was */ } paint(); });
  window.api.globalKeysGet().then((s) => { if (s && s.keys) state = s; paint(); }).catch(() => paint());
})();
