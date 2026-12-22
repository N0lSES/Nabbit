// Listening together (the Discord bot): your friends' Nabbits, standing on the play bar beside yours.
// Each is the picture its Nabbit sent (bot-look.js sheet: 4 frames, 64 × 48: standing, blinking, its
// pet's other frame, standing), drawn twice the size, blinking now and then. Right-click one:
//   as the host: Kick / Block (it can't ask again);  as a listener: Leave / Block (on the host).
// While you listen along, your player is the host's: a badge says so (player-mode.js holds the controls).
(() => {
  const api = window.api;
  if (!api || !api.onDbotCrew) return;
  const FW = 64, FH = 48, SC = 2;
  const h = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const els = new Map(); // id → { el, t }
  let me = { role: '', host: '' }, menu = null, badge = null;

  // Where they stand: the top of the play bar when it's showing, else the bottom of the window.
  function ground() {
    const bar = document.getElementById('lp-bar');
    if (bar && !bar.classList.contains('hidden')) { const b = bar.getBoundingClientRect(); if (b.height > 0) return b.top; }
    return innerHeight;
  }
  function place() {
    const y = ground() - FH * SC;
    let x = innerWidth - FW * SC - 24;
    for (const { el } of els.values()) { el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`; x -= FW * SC + 6; }
    // The badge: left of them, on the ground, always all inside the window.
    if (badge) {
      const w = badge.offsetWidth || 240, left = x + FW * SC + 6; // (where the leftmost one starts)
      const bx = Math.max(8, Math.min(innerWidth - w - 8, left - w - 4));
      badge.style.transform = `translate(${Math.round(bx)}px, ${Math.round(ground() - badge.offsetHeight - 6)}px)`;
    }
  }
  addEventListener('resize', place);
  { const bar = document.getElementById('lp-bar'); if (bar) { new ResizeObserver(place).observe(bar); new MutationObserver(place).observe(bar, { attributes: true, attributeFilter: ['class', 'style'] }); } }

  // Each one's frames: standing most of the time, a blink, its pet's other frame now and then.
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  function tick(now) {
    for (const o of els.values()) {
      if (now < o.next) continue;
      let f = 0, wait = 1600 + Math.random() * 2600;
      if (!calm.matches) { const r = Math.random(); if (r < 0.45) { f = 1; wait = 140; } else if (r < 0.8) { f = 2; wait = 260; } }
      o.el.style.backgroundPosition = `${-f * FW * SC}px 0`;
      o.next = now + wait;
    }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);

  function closeMenu() { if (menu) { menu.remove(); menu = null; } }
  addEventListener('pointerdown', (e) => { if (menu && !menu.contains(e.target)) closeMenu(); }, true);
  addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });
  function openMenu(t, x, y) {
    closeMenu();
    menu = h('div', 'lp-ctx');
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', t.name);
    const head = h('div', 'crew-menu-h', t.role === 'host' ? `${t.name} · host` : t.name);
    menu.append(head);
    const item = (label, act) => { const b = h('button', 'lp-ctx-i', label); b.type = 'button'; b.setAttribute('role', 'menuitem'); b.onclick = () => { closeMenu(); api.dbotCrewAct(t.id, act); }; menu.append(b); return b; };
    let first;
    if (me.role === 'host') { first = item('Kick', 'kick'); item('Block', 'block'); }
    else if (t.role === 'host') { first = item('Leave', 'leave'); item('Block', 'block'); }
    else first = item('Leave listening together', 'leave');
    document.body.append(menu);
    const r = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(4, Math.min(x, innerWidth - r.width - 4))}px`;
    menu.style.top = `${Math.max(4, Math.min(y, innerHeight - r.height - 4))}px`;
    if (first) first.focus({ preventScroll: true });
  }

  api.onDbotCrew((o = {}) => {
    me = { role: o.role || '', host: o.host || '' };
    const list = (o.crew || []).filter((t) => t && t.id).slice(0, 10);
    const keep = new Set(list.map((t) => t.id));
    for (const [id, x] of els) if (!keep.has(id)) { x.el.remove(); els.delete(id); }
    for (const t of list) {
      let x = els.get(t.id);
      if (!x) {
        const el = h('button', 'crew-nabbit');
        el.type = 'button';
        el.addEventListener('contextmenu', (e) => { e.preventDefault(); openMenu(els.get(t.id).t, e.clientX, e.clientY); });
        el.addEventListener('click', (e) => openMenu(els.get(t.id).t, e.clientX, e.clientY));
        document.body.append(el);
        x = { el, t, next: 0 };
        els.set(t.id, x);
      }
      x.t = t;
      x.el.title = t.role === 'host' ? `${t.name} (host): right-click for Leave or Block` : `${t.name}: right-click${me.role === 'host' ? ' for Kick or Block' : ''}`;
      x.el.setAttribute('aria-label', `${t.name}${t.role === 'host' ? ', the host' : ''}. Opens a menu`);
      x.el.classList.toggle('no-pic', !t.sheet);
      if (t.sheet) x.el.style.backgroundImage = `url("${String(t.sheet).replace(/"/g, '%22')}")`;
      x.el.dataset.name = t.name;
    }
    // The badge: whose music this is while you listen along (your controls are theirs till you leave).
    if (me.role === 'guest' && me.host) {
      if (!badge) { badge = h('div', 'crew-badge'); document.body.append(badge); }
      badge.textContent = `🔒 Listening along with ${me.host}`;
    } else if (badge) { badge.remove(); badge = null; }
    if (window.Player && window.Player.lockAlong) window.Player.lockAlong(me.role === 'guest' ? me.host : '');
    if (!list.length) closeMenu();
    place();
  });
})();
