// Right-click your Nabbit (the one walking on the play bar): a quick menu of his settings.
//   his level · Open a loot crate (when there's one) · Pet (the ones you have) · Sings / Comments /
//   Drops / Voice · Surprise me · Nabbit settings… · Discord bot…
// Each one works the setting itself in Settings → Look → Nabbit (so both always agree).
(() => {
  const $ = (id) => document.getElementById(id);
  const h = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  let menu = null;
  const close = () => { if (menu) { menu.remove(); menu = null; } };
  addEventListener('pointerdown', (e) => { if (menu && !menu.contains(e.target)) close(); }, true);
  addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  addEventListener('blur', close);

  // A settings checkbox, flipped as if clicked there (its own handler saves it).
  const flip = (id) => { const x = $(id); if (x) { x.checked = !x.checked; x.dispatchEvent(new Event('change', { bubbles: true })); } };
  const reveal = (id) => { const g = $(id); if (g) g.scrollIntoView({ block: 'start' }); };

  function open(x, y) {
    close();
    menu = h('div', 'lp-ctx nbm');
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', 'Nabbit');
    const lv = $('xp-level');
    menu.append(h('div', 'crew-menu-h', `Nabbit${lv && lv.textContent ? ` · Level ${lv.textContent}` : ''}`));
    const item = (label, fn, { check = null, cls = '' } = {}) => {
      const b = h('button', `lp-ctx-i${cls ? ` ${cls}` : ''}`);
      b.type = 'button';
      b.setAttribute('role', check == null ? 'menuitem' : 'menuitemcheckbox');
      if (check != null) b.setAttribute('aria-checked', String(!!check));
      b.append(h('span', 'nbm-tick', check ? '✓' : ''), h('span', null, label));
      b.onclick = () => { close(); fn(); };
      menu.append(b);
      return b;
    };
    const line = () => menu.append(h('div', 'nbm-sep'));
    // A loot crate waiting.
    const crate = $('xp-crate-b');
    if (crate && !crate.disabled) { item(`📦 ${($('xp-crates') || {}).textContent || 'Open a loot crate'}`, () => { reveal('st-nabbit'); crate.click(); }); line(); }
    // His pet: the ones you have (Settings' list), the one with him ticked.
    const pet = $('nb-pet');
    const opts = pet ? [...pet.options].filter((o) => !o.disabled) : [];
    if (opts.length > 1) { // (only "None": no pets yet, no list)
      menu.append(h('div', 'crew-menu-h', 'Pet'));
      for (const o of opts.slice(0, 8)) item(o.textContent || 'None', () => { pet.value = o.value; pet.dispatchEvent(new Event('change', { bubbles: true })); }, { check: pet.value === o.value });
      if (opts.length > 8) item(`All ${opts.length} pets…`, () => reveal('st-nabbit'));
      line();
    }
    for (const [id, label] of [['nb-sing', 'Sings along'], ['nb-talk', 'Reads out comments'], ['nb-drop', 'Gets thrown by drops'], ['nb-voice', 'His voice']]) {
      const c = $(id);
      if (c) item(label, () => flip(id), { check: c.checked });
    }
    if ($('nb-random')) item('Surprise me (a new look)', () => $('nb-random').click());
    line();
    if (window.NabbitRoom) item('🏠 Nabbit\'s room', () => window.NabbitRoom.open());
    item('Nabbit settings…', () => reveal('st-nabbit'));
    if ($('st-dbot')) item('Discord bot…', () => reveal('st-dbot'));
    document.body.append(menu);
    const r = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(4, Math.min(x, innerWidth - r.width - 4))}px`;
    menu.style.top = `${Math.max(4, Math.min(y - r.height, innerHeight - r.height - 4))}px`; // (above him: he's on the play bar)
    const first = menu.querySelector('button');
    if (first) first.focus({ preventScroll: true });
  }
  // Arrow keys move through it.
  addEventListener('keydown', (e) => {
    if (!menu || !['ArrowDown', 'ArrowUp'].includes(e.key)) return;
    const bs = [...menu.querySelectorAll('button')], i = bs.indexOf(document.activeElement);
    e.preventDefault();
    bs[(i + (e.key === 'ArrowDown' ? 1 : -1) + bs.length) % bs.length].focus();
  });

  const hook = () => {
    const el = $('nabbit-pet');
    if (!el) { setTimeout(hook, 1000); return; }
    el.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); open(e.clientX, e.clientY); });
  };
  hook();
})();
