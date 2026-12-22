// Nabbit's room (his right-click menu → Nabbit's room): a little 3D room you decorate, like the houses in
// Animal Crossing. Drag to turn the camera about it (and tilt), scroll to zoom, ⟲ ⟳ for a quarter
// turn. The walls between you and him fade away as you turn.
// Built from CSS 3D (planes and boxes, no library): the floor is the x–y plane (8 × 8 tiles), walls
// stand up along z. Nabbit and his pet are flat pictures that always face the camera (billboards).
// Furniture: room-data.js (some from the start, the rest from loot crates); floor pieces on the grid,
// wall pieces (window, clock, album poster) on a wall. The light follows your clock: morning, day,
// evening, night (the window shows the sky; lamps glow brighter after dark).
// Kept in main.js (room-get / room-set), so friends can visit it (Friends → their profile → Visit room):
// then it's theirs, to look at, with their Nabbit in it.
(() => {
  const $ = (id) => document.getElementById(id);
  const h = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const api = window.api || {};
  const KEY = 'nabbit.room'; // (where it was kept before: moved to main.js once)
  const N = 8, T = 56, HALF = (N * T) / 2, WALL = 260;
  const ITEMS = window.NABBIT_ROOM_ITEMS || {};

  const WALLS = { cream: '#efe6d2', sky: '#cfe3f2', mint: '#d4ecd9', blush: '#f3d6d6', lilac: '#ddd3ef', night: '#2b2a3a' };
  const PATTERNS = ['plain', 'stripes', 'dots', 'checks'];
  const FLOORS = {
    'Light wood': ['wood', '#c89b6b'], 'Dark wood': ['wood', '#7a5236'], 'White tiles': ['tiles', '#e9e6df'],
    'Black & white': ['checker', '#e9e6df'], 'Blue carpet': ['carpet', '#4a6fa5'], 'Red carpet': ['carpet', '#a54a4a'],
  };
  const DEF = { wall: 'cream', pattern: 'plain', floor: 'Light wood', items: [{ k: 'rug', x: 2, y: 3, r: 0 }, { k: 'bed', x: 0, y: 0, r: 0 }, { k: 'plant', x: 6, y: 0, r: 0 }, { k: 'lamp', x: 7, y: 0, r: 0 }, { k: 'window', wall: 'n', p: 3 }] };
  const copy = (o) => JSON.parse(JSON.stringify(o));
  let mine = copy(DEF), room = mine, visiting = null; // visiting: { name, sheet } (a friend's room: to look at)
  let unlocked = new Set(Object.keys(ITEMS).filter((k) => ITEMS[k].starter));
  let saveT = 0;
  const save = () => {
    if (visiting) return;
    clearTimeout(saveT);
    saveT = setTimeout(() => { if (api.roomSet) api.roomSet(mine).catch(() => {}); }, 400);
  };
  async function loadMine() {
    let r = null;
    try { r = api.roomGet ? await api.roomGet() : null; } catch { r = null; }
    if (!r) { try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s && Array.isArray(s.items)) { r = s; if (api.roomSet) api.roomSet(s); } } catch { /* none */ } }
    mine = r && Array.isArray(r.items) ? { ...copy(DEF), ...r, items: r.items.filter((it) => ITEMS[it.k]) } : copy(DEF);
    try { const x = api.xpGet ? await api.xpGet() : null; if (x && Array.isArray(x.furniture)) unlocked = new Set([...Object.keys(ITEMS).filter((k) => ITEMS[k].starter), ...x.furniture]); } catch { /* starters */ }
  }
  addEventListener('nabbit-unlocked', (e) => { const it = e.detail; if (it && it.kind === 'furniture') { unlocked.add(String(it.id).replace(/^furn:/, '')); if (side && !visiting) paintSide(); } });

  const shade = (hex, f) => { const n = parseInt(hex.slice(1), 16); const c = (v) => Math.max(0, Math.min(255, Math.round(v * f))); return `rgb(${c(n >> 16)},${c((n >> 8) & 255)},${c(n & 255)})`; };

  // ---------- Building blocks ----------
  // A box: x, y, z (its corner, px) and its size; each face its own plane, shaded by which way it faces.
  function box(x, y, z, w, d, hh, col, cls = '') {
    const b = h('div', `rm-box${cls ? ` ${cls}` : ''}`);
    b.style.transform = `translate3d(${x}px, ${y}px, ${z}px)`;
    const face = (fw, fh, tf, f) => { const p = h('div', 'rm-face'); p.style.width = `${fw}px`; p.style.height = `${fh}px`; p.style.transform = tf; p.style.background = shade(col, f); b.append(p); return p; };
    face(w, d, `translateZ(${hh}px)`, 1.04); // top
    face(w, hh, 'rotateX(90deg)', 0.72); // north (y = 0)
    face(w, hh, `translateY(${d}px) rotateX(90deg)`, 0.86); // south
    face(d, hh, 'rotateZ(90deg) rotateX(90deg)', 0.78); // west (x = 0)
    face(d, hh, `translateX(${w}px) rotateZ(90deg) rotateX(90deg)`, 0.92); // east
    return b;
  }
  const isWall = (it) => !!(ITEMS[it.k] && ITEMS[it.k].wall);
  const foot = (it) => { const d = ITEMS[it.k]; return it.r % 2 ? { w: d.d, d: d.w } : { w: d.w, d: d.d }; };
  const fits = (it, skip) => {
    if (isWall(it)) {
      const w = ITEMS[it.k].w;
      if (it.p < 0 || it.p + w > N) return false;
      return !room.items.some((o) => o !== skip && isWall(o) && o.wall === it.wall && it.p < o.p + ITEMS[o.k].w && o.p < it.p + w);
    }
    const f = foot(it);
    if (it.x < 0 || it.y < 0 || it.x + f.w > N || it.y + f.d > N) return false;
    if (ITEMS[it.k].flat) return true; // (a rug goes under things)
    return !room.items.some((o) => o !== skip && !isWall(o) && !ITEMS[o.k].flat && (() => { const g = foot(o); return it.x < o.x + g.w && o.x < it.x + f.w && it.y < o.y + g.d && o.y < it.y + f.d; })());
  };
  const blocked = (tx, ty) => room.items.some((o) => !isWall(o) && !ITEMS[o.k].flat && (() => { const g = foot(o); return tx >= o.x && tx < o.x + g.w && ty >= o.y && ty < o.y + g.d; })());

  // ---------- The window ----------
  let modal = null, view, stage, cam, world, floor, wallEls = [], itemLayer, hoverSq, nab, pet, side, selBar, title;
  const itemEls = new Map(); // item → its element (moved, not rebuilt)
  let yaw = -35, pitch = 58, zoom = 1, tYaw = -35, tPitch = 58, tZoom = 1, raf = 0, placing = null, moving = null, selected = null;

  function build() {
    modal = h('div', 'set-modal rm-modal hidden');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-label', 'Nabbit\'s room');
    const back = h('div', 'set-backdrop');
    back.onclick = close;
    const win = h('div', 'set-win rm-win');
    const head = h('div', 'set-head');
    const turnL = h('button', 'ghost small', '⟲'); turnL.type = 'button'; turnL.title = 'Turn the camera left'; turnL.setAttribute('aria-label', 'Turn left');
    const turnR = h('button', 'ghost small', '⟳'); turnR.type = 'button'; turnR.title = 'Turn the camera right'; turnR.setAttribute('aria-label', 'Turn right');
    turnL.onclick = () => { tYaw -= 45; };
    turnR.onclick = () => { tYaw += 45; };
    const x = h('button', 'ghost small rm-x', '✕'); x.type = 'button'; x.setAttribute('aria-label', 'Close'); x.onclick = close;
    title = h('h2', 'set-h1', 'Nabbit\'s room');
    head.append(title, h('span', 'set-saved', 'Drag to turn · scroll to zoom'), turnL, turnR, x);
    const body = h('div', 'rm-body');
    view = h('div', 'rm-view');
    stage = h('div', 'rm-stage'); // (the light of the hour is a filter here: outside the 3D, which a filter would flatten)
    cam = h('div', 'rm-cam');
    world = h('div', 'rm-world');
    cam.append(world);
    stage.append(cam);
    view.append(stage);
    selBar = h('div', 'rm-sel hidden');
    view.append(selBar);
    side = h('aside', 'rm-side');
    body.append(view, side);
    win.append(head, body);
    modal.append(back, win);
    document.body.append(modal);
    // Its keys, wherever the focus is while it's open (a click in the room leaves focus on the page).
    document.addEventListener('keydown', (e) => { if (modal && !modal.classList.contains('hidden') && !(e.target && e.target.matches && e.target.matches('input, textarea, select'))) onKey(e); }, true);

    // The floor and the four walls.
    floor = h('div', 'rm-floor');
    floor.style.cssText = `width:${N * T}px;height:${N * T}px;transform:translate3d(${-HALF}px,${-HALF}px,0)`;
    hoverSq = h('div', 'rm-hover hidden');
    floor.append(hoverSq);
    world.append(floor);
    const wall = (tf, cx, cy, side2) => { const w = h('div', 'rm-wall'); w.style.cssText = `width:${N * T}px;height:${WALL}px;transform:${tf}`; w.dataset.cx = cx; w.dataset.cy = cy; w.dataset.side = side2; world.append(w); wallEls.push(w); return w; };
    wall(`translate3d(${-HALF}px,${-HALF}px,0) rotateX(90deg)`, 0, -HALF, 'n');
    wall(`translate3d(${-HALF}px,${HALF}px,0) rotateX(90deg)`, 0, HALF, 's');
    wall(`translate3d(${-HALF}px,${-HALF}px,0) rotateZ(90deg) rotateX(90deg)`, -HALF, 0, 'w');
    wall(`translate3d(${HALF}px,${-HALF}px,0) rotateZ(90deg) rotateX(90deg)`, HALF, 0, 'e');
    itemLayer = h('div', 'rm-items');
    world.append(itemLayer);
    // Nabbit and his pet: pictures that face the camera.
    nab = { el: h('div', 'rm-bb rm-nab'), x: 4 * T, y: 4.5 * T, tx: 4 * T, ty: 4.5 * T, face: 1, until: 0, jump: 0 };
    nab.el.setAttribute('aria-hidden', 'true');
    pet = { el: h('div', 'rm-bb rm-pet'), x: 3 * T, y: 5 * T, st: window.NabbitBuddy && window.NabbitBuddy.newState ? window.NabbitBuddy.newState() : {}, last: 0 };
    world.append(nab.el, pet.el);

    // A press: a drag turns the camera (left–right turns, up–down tilts); a click (it hardly moved) places,
    // picks or sends him walking. Scroll zooms.
    let drag = null, lastTile = '';
    view.addEventListener('pointerdown', (e) => { if (e.button !== 0 || e.target.closest('.rm-sel')) return; drag = { x: e.clientX, y: e.clientY, yaw: tYaw, pitch: tPitch, moved: false, target: e.target }; });
    addEventListener('pointermove', (e) => {
      if (drag) {
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 6) drag.moved = true;
        if (drag.moved) {
          tYaw = drag.yaw - dx * 0.35;
          tPitch = Math.max(28, Math.min(72, drag.pitch - dy * 0.25));
          yaw = tYaw; pitch = tPitch; // (follows the hand at once)
          return;
        }
      }
      if (!modal || modal.classList.contains('hidden') || !view.contains(e.target) || visiting) return;
      const t = spotAt(e.clientX, e.clientY);
      const k = t ? `${t.x},${t.y},${t.wall || ''},${t.p}` : '';
      if (k === lastTile) return;
      lastTile = k;
      hover(t);
    });
    addEventListener('pointerup', (e) => {
      const d = drag;
      drag = null;
      if (!d || d.moved || !modal || modal.classList.contains('hidden')) return;
      const t = spotAt(e.clientX, e.clientY);
      if (placing || moving) { if (t) place3(t); return; }
      // A piece of furniture: picked; Nabbit: he jumps; the floor: he walks there.
      const itEl = d.target.closest && d.target.closest('.rm-item');
      if (itEl && !visiting) { const it = [...itemEls].find(([, g]) => g === itEl); if (it) { select(it[0]); return; } }
      if (d.target.closest && d.target.closest('.rm-nab')) { nab.jump = performance.now(); return; }
      if (d.target.closest && d.target.closest('.rm-pet')) { if (!pet.st.react) pet.st.react = performance.now(); return; }
      select(null);
      if (t && t.in && !blocked(t.x, t.y)) { nab.tx = (t.x + 0.5) * T; nab.ty = (t.y + 0.5) * T; nab.until = performance.now() + 9000; }
    });
    view.addEventListener('wheel', (e) => { e.preventDefault(); tZoom = Math.max(0.6, Math.min(1.7, tZoom * (e.deltaY > 0 ? 0.92 : 1.08))); }, { passive: false });
  }
  // The spot under a point on the screen: the camera's projection worked backwards (perspective 1500 px
  // from the view's 50 % / 35 %; the room's middle at 50 % / 58 %; scale, tilt, turn) onto the floor.
  // → { x, y (its tile, kept inside), in (on the floor), wall, p (the nearest wall you can see, and where
  // along it) }.
  function spotAt(sx, sy) {
    const r = view.getBoundingClientRect();
    const ox = r.left + r.width * 0.5, oy = r.top + r.height * 0.35, cx = r.left + r.width * 0.5, cy = r.top + r.height * 0.58;
    const P = 1500, p = (pitch * Math.PI) / 180, a = (yaw * Math.PI) / 180, sc = zoom;
    const den = sc * (Math.cos(p) * P + (sy - oy) * Math.sin(p));
    if (Math.abs(den) < 1e-6) return null;
    const y1 = (P * ((sy - oy) - (cy - oy))) / den;
    const k = P / (P - sc * y1 * Math.sin(p));
    if (!(k > 0)) return null;
    const x1 = ((sx - ox) / k - (cx - ox)) / sc;
    const wx = x1 * Math.cos(a) + y1 * Math.sin(a), wy = -x1 * Math.sin(a) + y1 * Math.cos(a);
    const fx = (wx + HALF) / T, fy = (wy + HALF) / T;
    const tx = Math.floor(fx), ty = Math.floor(fy);
    const inside = tx >= 0 && ty >= 0 && tx < N && ty < N;
    const cl = (v) => Math.max(0, Math.min(N - 1, v));
    // The nearest wall that isn't faded (you see it), and the tile along it.
    const shown = new Set(wallEls.filter((w) => !w.classList.contains('near')).map((w) => w.dataset.side));
    const dist = { n: fy, s: N - fy, w: fx, e: N - fx };
    let best = null;
    for (const s2 of ['n', 'e', 's', 'w']) if (shown.has(s2) && (!best || dist[s2] < dist[best])) best = s2;
    return { x: cl(tx), y: cl(ty), in: inside, wall: best, p: best === 'n' || best === 's' ? cl(tx) : cl(ty) };
  }

  // ---------- Paint ----------
  function paintRoom() {
    const wc = WALLS[room.wall] || WALLS.cream, alt = shade(wc, 0.9);
    const pat = { plain: wc, stripes: `repeating-linear-gradient(90deg, ${wc} 0 22px, ${alt} 22px 44px)`, dots: `radial-gradient(${alt} 3px, transparent 4px) 0 0 / 28px 28px, ${wc}`, checks: `repeating-conic-gradient(${wc} 0 25%, ${alt} 0 50%) 0 0 / 40px 40px` }[room.pattern] || wc;
    wallEls.forEach((w, i) => { w.style.background = pat; w.style.filter = `brightness(${[0.92, 1, 0.84, 0.97][i]})`; });
    const [kind, fc] = FLOORS[room.floor] || FLOORS['Light wood'];
    const f2 = shade(fc, 0.86);
    floor.style.background = {
      wood: `repeating-linear-gradient(0deg, ${fc} 0 13px, ${f2} 13px 14px)`,
      tiles: `linear-gradient(${f2} 1px, transparent 1px) 0 0 / ${T}px ${T}px, linear-gradient(90deg, ${f2} 1px, ${fc} 1px) 0 0 / ${T}px ${T}px`,
      checker: `repeating-conic-gradient(${fc} 0 25%, #2a2733 0 50%) 0 0 / ${T * 2}px ${T * 2}px`,
      carpet: `radial-gradient(${shade(fc, 1.08)} 1px, transparent 1.5px) 0 0 / 6px 6px, ${fc}`,
    }[kind];
    for (const [, g] of itemEls) g.remove();
    itemEls.clear();
    paintItems();
    hour(true);
  }
  // A wall piece: a plane just off its wall, upright (its top up), facing into the room.
  const WALL_H = { window: [120, 210], clock: [62, 200], poster: [52, 196] }; // [height, top] px (a poster: square, like a cover)
  const wallW = (kind, w) => (kind === 'poster' ? WALL_H.poster[0] : w * T - 12); // (its width along the wall)
  function wallTf(it, w) {
    const kind = ITEMS[it.k].kind, z = WALL_H[kind][1], len = wallW(kind, w), s = it.wall, a0 = it.p * T + (w * T - len) / 2; // (centred on its tiles)
    if (s === 'n') return `translate3d(${-HALF + a0}px, ${-HALF + 2}px, ${z}px) rotateX(-90deg)`;
    if (s === 's') return `translate3d(${-HALF + a0 + len}px, ${HALF - 2}px, ${z}px) rotateZ(180deg) rotateX(-90deg)`;
    if (s === 'w') return `translate3d(${-HALF + 2}px, ${-HALF + a0 + len}px, ${z}px) rotateZ(-90deg) rotateX(-90deg)`;
    return `translate3d(${HALF - 2}px, ${-HALF + a0}px, ${z}px) rotateZ(90deg) rotateX(-90deg)`;
  }
  // The furniture: each piece built once (kept in itemEls); moving or turning it only moves it.
  function posItem(it, g) {
    const d = ITEMS[it.k];
    if (d.wall) {
      g.style.transform = wallTf(it, d.w);
      // (each wall's windows look out a different way; along a wall, a little further along)
      g.style.setProperty('--wo', `${({ n: 0, e: 260, s: 520, w: 780 }[it.wall] || 0) + it.p * 18}px`);
      // Its tilt: from where it is (the same each time you look), −7° to 7°, never quite 0.
      const paper = g.querySelector('.rm-paper');
      if (paper) { const t = ((it.p * 37 + it.wall.charCodeAt(0) * 13) % 15) - 7; paper.style.transform = `rotate(${t === 0 ? 3 : t}deg)`; }
    }
    else {
      const f = foot(it), pw = d.w * T, pd = d.d * T;
      // Turned about its own middle: quarter turns.
      g.style.transform = `translate3d(${it.x * T - HALF + (f.w * T) / 2}px, ${it.y * T - HALF + (f.d * T) / 2}px, 0) rotateZ(${it.r * 90}deg) translate3d(${-pw / 2}px, ${-pd / 2}px, 0)`;
    }
    g.classList.toggle('sel', it === selected);
    g.classList.toggle('moving', it === moving || it === placing);
  }
  function makeItem(it) {
    const d = ITEMS[it.k];
    let g;
    if (d.wall) {
      g = h('div', `rm-item rm-wallit rm-${d.kind}`);
      g.style.width = `${wallW(d.kind, d.w)}px`;
      g.style.height = `${WALL_H[d.kind][0]}px`;
      // A window: the outside through it (sky, stars, clouds, far and near hills), then its panes.
      if (d.kind === 'window') { const out = h('i', 'rm-out'); out.append(h('i', 'rm-sb-stars'), h('i', 'rm-sb-clouds'), h('i', 'rm-sb-hills far'), h('i', 'rm-sb-hills'), h('i', 'rm-sb-grass'), h('i', 'rm-wx'), h('i', 'rm-wx two')); g.append(out, h('i', 'rm-panes')); }
      else if (d.kind === 'clock') { const f = h('i', 'rm-clockface'); f.append(h('i', 'rm-hh'), h('i', 'rm-mh'), h('i', 'rm-sh')); g.append(f); }
      else if (d.kind === 'poster') {
        // A print taped to the wall: a strip of tape over each top corner, never quite straight.
        const paper = h('i', 'rm-paper');
        paper.append(h('i', 'rm-cover'), h('i', 'rm-tape l'), h('i', 'rm-tape r'));
        g.append(paper);
      }
    } else {
      g = h('div', 'rm-item');
      for (const [bx, by, bz, bw, bd, bh, col] of d.boxes) g.append(box(bx, by, bz, bw, bd, bh, col, d.glow && bz > 60 ? 'glow' : ''));
      if (d.beat) g.classList.add('beat');
      if (d.screen) g.classList.add('screen');
    }
    itemLayer.append(g);
    itemEls.set(it, g);
    return g;
  }
  // The bar under the room while placing or moving: Turn and Cancel (also R and Esc).
  function paintPlaceBar() {
    const it = placing || moving;
    if (!it) { if (!selected) selBar.classList.add('hidden'); return; }
    selBar.textContent = '';
    selBar.classList.remove('hidden');
    const b = (label, fn) => { const x = h('button', 'ghost small', label); x.type = 'button'; x.onclick = (e) => { e.stopPropagation(); fn(); }; selBar.append(x); return x; };
    selBar.append(h('b', null, `${placing ? 'Placing' : 'Moving'}: ${ITEMS[it.k].name}${isWall(it) ? ' (on a wall)' : ''}`));
    if (!isWall(it)) b('Turn (R)', () => turnHeld());
    b('Cancel (Esc)', () => cancelHeld());
  }
  function turnHeld() { const it = placing || moving; if (!it || isWall(it)) return; it.r = (it.r + 1) % 4; hover({ x: it.x, y: it.y, in: true }); }
  function cancelHeld() { placing = null; moving = null; dropGhost(); paintItems(); paintSide(); }
  function paintItems() {
    const want = new Set(room.items.filter((it) => ITEMS[it.k]));
    if (placing) want.add(placing);
    for (const [it, g] of itemEls) if (!want.has(it)) { g.remove(); itemEls.delete(it); }
    for (const it of want) posItem(it, itemEls.get(it) || makeItem(it));
    modal.classList.toggle('rm-placing', !!(placing || moving));
    paintPlaceBar();
  }

  // ---------- Placing and picking ----------
  // The tile under the pointer: outlined; while placing or moving, the piece itself is there (see-through),
  // a floor piece's footprint green where it fits, red where it doesn't. A wall piece goes on the nearest
  // wall you can see.
  let ghost = null;
  function hover(t) {
    if (!t) { hoverSq.classList.add('hidden'); if (ghost) ghost.classList.add('hidden'); return; }
    const it = moving || placing;
    hoverSq.classList.toggle('hidden', !t.in || !!(it && isWall(it)));
    hoverSq.style.cssText = `left:${t.x * T}px;top:${t.y * T}px;width:${T}px;height:${T}px`;
    if (!it) return;
    const g = itemEls.get(it) || makeItem(it);
    if (isWall(it)) {
      if (!t.wall) return;
      it.wall = t.wall; it.p = Math.max(0, Math.min(t.p, N - ITEMS[it.k].w));
      if (ghost) ghost.classList.add('hidden');
      g.classList.toggle('bad', !fits(it, moving));
      posItem(it, g);
      return;
    }
    const f = foot(it);
    it.x = Math.max(0, Math.min(t.x, N - f.w)); it.y = Math.max(0, Math.min(t.y, N - f.d));
    if (!ghost) { ghost = h('div', 'rm-ghost'); floor.append(ghost); }
    ghost.className = `rm-ghost${fits(it, moving) ? '' : ' bad'}`;
    ghost.style.cssText = `left:${it.x * T}px;top:${it.y * T}px;width:${f.w * T}px;height:${f.d * T}px`;
    posItem(it, g);
  }
  function place3(t) {
    hover(t);
    const it = placing || moving;
    if (!it) return;
    if (!fits(it, moving)) { toastIn(isWall(it) ? 'There\'s something on that bit of wall already' : 'It doesn\'t fit there'); return; }
    if (placing) {
      room.items.push(placing);
      const k = placing.k;
      placing = null; save(); dropGhost(); paintItems(); paintSide(); toastIn(`${ITEMS[k].name} placed · pick another, or click a piece to change it`);
    } else { moving = null; save(); dropGhost(); paintItems(); select(null); }
    for (const [, g] of itemEls) g.classList.remove('bad');
  }
  const dropGhost = () => { if (ghost) { ghost.remove(); ghost = null; } };
  function select(it) {
    selected = it;
    paintItems();
    selBar.textContent = '';
    selBar.classList.toggle('hidden', !it);
    if (!it) return;
    const b = (label, fn) => { const x = h('button', 'ghost small', label); x.type = 'button'; x.onclick = (e) => { e.stopPropagation(); fn(); }; selBar.append(x); return x; };
    selBar.append(h('b', null, ITEMS[it.k].name));
    if (!isWall(it)) b('Turn (R)', () => turn(it));
    b('Move', () => { moving = it; selected = null; selBar.classList.add('hidden'); paintItems(); });
    b('Put away (Del)', () => { room.items = room.items.filter((o) => o !== it); save(); select(null); });
  }
  // A quarter turn about its middle. A long piece (TV, bed, desk…) needs room the other way: it shifts
  // to the nearest spot where it fits turned; with none, it stays as it was (and says so).
  function turn(it) {
    if (isWall(it)) return;
    const was = { r: it.r, x: it.x, y: it.y }, f0 = foot(it);
    const cx = it.x + f0.w / 2, cy = it.y + f0.d / 2;
    it.r = (it.r + 1) % 4;
    const f = foot(it), bx = Math.round(cx - f.w / 2), by = Math.round(cy - f.d / 2);
    const tries = [[0, 0], [-1, 0], [0, -1], [1, 0], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1], [-2, 0], [0, -2], [2, 0], [0, 2]];
    let ok = false;
    for (const [dx, dy] of tries) {
      it.x = Math.max(0, Math.min(N - f.w, bx + dx)); it.y = Math.max(0, Math.min(N - f.d, by + dy));
      if (fits(it, it)) { ok = true; break; }
    }
    if (!ok) { Object.assign(it, was); toastIn(`No room to turn the ${ITEMS[it.k].name.toLowerCase()} here: move it somewhere roomier first`); }
    save(); paintItems();
  }
  function onKey(e) {
    if (e.key === 'Escape') {
      e.stopPropagation();
      if (placing || moving) { cancelHeld(); return; }
      if (selected) { select(null); return; }
      close();
    } else if (visiting) {
      if (e.key === 'ArrowLeft') { e.preventDefault(); tYaw -= 45; } else if (e.key === 'ArrowRight') { e.preventDefault(); tYaw += 45; }
    } else if ((e.key === 'r' || e.key === 'R') && (selected || placing || moving)) { e.preventDefault(); if (placing || moving) turnHeld(); else turn(selected); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && selected) { e.preventDefault(); room.items = room.items.filter((o) => o !== selected); save(); select(null); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); tYaw -= 45; }
    else if (e.key === 'ArrowRight') { e.preventDefault(); tYaw += 45; }
  }

  // ---------- The side: decorate (yours), or whose room this is (visiting) ----------
  function paintSide() {
    side.textContent = '';
    const sec = (t) => { const s = h('section', 'rm-sec'); s.append(h('h3', null, t)); side.append(s); return s; };
    if (visiting) {
      const s = sec(`${visiting.name}'s room`);
      s.append(h('p', 'rm-hint', `You're visiting: have a look around (drag to turn). ${room.items.length} piece${room.items.length === 1 ? '' : 's'} of furniture.`));
      const mineB = h('button', 'ghost small', 'Back to my room'); mineB.type = 'button';
      mineB.onclick = () => open();
      side.append(mineB);
      return;
    }
    const sw = sec('Wallpaper');
    const row = h('div', 'rm-swatches');
    for (const [k, c] of Object.entries(WALLS)) {
      const b = h('button', `rm-sw${room.wall === k ? ' on' : ''}`); b.type = 'button'; b.style.background = c; b.title = k; b.setAttribute('aria-label', `Wallpaper ${k}`); b.setAttribute('aria-pressed', String(room.wall === k));
      b.onclick = () => { room.wall = k; save(); paintRoom(); paintSide(); };
      row.append(b);
    }
    sw.append(row);
    const pr = h('div', 'rm-chips');
    for (const p of PATTERNS) { const b = h('button', `rm-chip${room.pattern === p ? ' on' : ''}`, p); b.type = 'button'; b.setAttribute('aria-pressed', String(room.pattern === p)); b.onclick = () => { room.pattern = p; save(); paintRoom(); paintSide(); }; pr.append(b); }
    sw.append(pr);
    const fl = sec('Floor');
    const fr = h('div', 'rm-chips');
    for (const k of Object.keys(FLOORS)) { const b = h('button', `rm-chip${room.floor === k ? ' on' : ''}`, k); b.type = 'button'; b.setAttribute('aria-pressed', String(room.floor === k)); b.onclick = () => { room.floor = k; save(); paintRoom(); paintSide(); }; fr.append(b); }
    fl.append(fr);
    const fu = sec('Furniture');
    const got = Object.keys(ITEMS).filter((k) => unlocked.has(k)).length;
    fu.append(h('p', 'rm-hint', `${got} of ${Object.keys(ITEMS).length}: the rest come from loot crates (Settings → Nabbit → Level). Pick one, then click the floor (a wall piece goes on the nearest wall). R turns it, Esc puts it back.`));
    const grid = h('div', 'rm-cat');
    for (const [k, d] of Object.entries(ITEMS)) {
      const have = unlocked.has(k);
      const b = h('button', `rm-cat-i${placing && placing.k === k ? ' on' : ''}${have ? '' : ' locked'}`); b.type = 'button';
      b.append(h('b', null, have ? d.name : `🔒 ${d.name}`), h('small', null, have ? (d.wall ? `wall · ${d.w} wide` : `${d.w}×${d.d}`) : `${d.rarity || 'common'} · loot crates`));
      b.disabled = !have;
      b.onclick = () => { select(null); moving = null; placing = d.wall ? { k, wall: 'n', p: 0 } : { k, x: 0, y: 0, r: 0 }; paintItems(); paintSide(); toastIn(`Click ${d.wall ? 'near a wall' : 'the floor'} to place the ${d.name.toLowerCase()} · Esc cancels`); };
      grid.append(b);
    }
    fu.append(grid);
    const rs = h('button', 'ghost small', 'Start over');
    rs.type = 'button';
    rs.onclick = () => { if (!confirm('Put everything back as it was at the start?')) return; mine = copy(DEF); room = mine; save(); select(null); paintRoom(); paintSide(); };
    side.append(rs);
  }
  const toastIn = (t) => { if (window.Player && window.Player.toast) window.Player.toast(t); };

  // ---------- The hour: the light, the window's sky, the clock, the poster ----------
  // morning 5–8, day 8–17, evening 17–20, night 20–5 (your clock).
  let lastHour = '', lastCover = '';
  function phaseOf(d = new Date()) { const hh = d.getHours() + d.getMinutes() / 60; return hh < 5 || hh >= 20 ? 'night' : hh < 8 ? 'morning' : hh < 17 ? 'day' : 'evening'; }
  // The season (by the month, as in the north) and the weather now: the same for a few hours at a
  // time (from the date), what each season brings: snow in winter (the ground white all winter), spring
  // showers, clear summers with fireflies at night (a summer storm now and then), autumn leaves blowing
  // about and some rain (the hills turned).
  let wxForce = null, lastWx = '';
  function weatherOf(d) {
    const m = d.getMonth(), season = m === 11 || m < 2 ? 'winter' : m < 5 ? 'spring' : m < 8 ? 'summer' : 'autumn';
    const n = ((d.getFullYear() * 372 + m * 31 + d.getDate()) * 8 + Math.floor(d.getHours() / 3)) * 12.9898;
    const r = (Math.sin(n) * 43758.5453) % 1, roll = r < 0 ? r + 1 : r;
    const hr = d.getHours(), dark = hr >= 20 || hr < 5;
    let wx = 'clear';
    if (season === 'winter') wx = roll < 0.55 ? 'snow' : 'clear';
    else if (season === 'spring') wx = roll < 0.35 ? 'rain' : 'clear';
    else if (season === 'summer') wx = roll < 0.15 ? 'rain' : dark ? 'fireflies' : 'clear';
    else wx = roll < 0.5 ? 'leaves' : roll < 0.75 ? 'rain' : 'clear';
    return { season, wx };
  }
  function hour(force) {
    const d = new Date();
    const ph = phaseOf(d);
    if (force || ph !== lastHour) {
      lastHour = ph;
      for (const p of ['night', 'morning', 'day', 'evening']) modal.classList.toggle(`rm-${p}`, p === ph);
    }
    const W = wxForce || weatherOf(d), wk = `${W.season}|${W.wx}`;
    if (wk !== lastWx || force) {
      lastWx = wk;
      for (const s of ['winter', 'spring', 'summer', 'autumn']) modal.classList.toggle(`rm-${s}`, s === W.season);
      for (const w of ['snow', 'rain', 'leaves', 'fireflies']) modal.classList.toggle(`rm-wx-${w}`, w === W.wx);
    }
    // The clock's hands.
    const s = d.getSeconds(), m = d.getMinutes() + s / 60, hr = (d.getHours() % 12) + m / 60;
    for (const [, g] of itemEls) {
      if (!g.classList.contains('rm-clock')) continue;
      g.querySelector('.rm-hh').style.transform = `rotate(${hr * 30}deg)`;
      g.querySelector('.rm-mh').style.transform = `rotate(${m * 6}deg)`;
      g.querySelector('.rm-sh').style.transform = `rotate(${s * 6}deg)`;
    }
    // The poster: the cover of what's playing (the play bar's picture), when there is one.
    const art = $('lp-bar-art'), url = art && art.classList.contains('pic') ? art.style.backgroundImage : '';
    if (url !== lastCover || force) {
      lastCover = url;
      for (const [, g] of itemEls) if (g.classList.contains('rm-poster')) { const c = g.querySelector('.rm-cover'); c.style.backgroundImage = url || ''; c.classList.toggle('none', !url); }
    }
  }

  // ---------- Each frame: the camera, the walls in the way, and Nabbit about the room ----------
  let frames = null, petPics = null, framesKey = '', sheetMode = false;
  function sprites() {
    if (visiting) {
      if (!sheetMode) {
        sheetMode = true;
        // Their Nabbit (and pet): the picture their Nabbit sent (4 frames, 64 × 48: standing, blinking,
        // the pet's other frame, standing).
        nab.el.classList.add('sheet');
        nab.el.style.backgroundImage = visiting.sheet ? `url("${String(visiting.sheet).replace(/"/g, '%22')}")` : '';
        pet.el.style.display = 'none';
      }
      return;
    }
    if (sheetMode) { sheetMode = false; nab.el.classList.remove('sheet'); framesKey = ''; lastFrame = ''; }
    const P = window.NabbitPet;
    const k = P ? `${P.lookKey}|${window.NabbitBuddy ? window.NabbitBuddy.id : ''}` : '';
    if (k === framesKey && frames) return;
    framesKey = k;
    frames = P && P.frames ? P.frames() : null;
    const B = window.NabbitBuddy;
    petPics = B && B.id ? B.pics(B.id) : null;
    pet.el.style.display = petPics ? '' : 'none';
  }
  // Through a window, by where you look from: what's further away shifts more against its frame (as
  // through a real one), so the stars and far hills slide past the near hills and the grass. Looking
  // across a window sees further to that side; looking down through it, more ground.
  const WALL_DIR = { n: [0, -1, 1, 0], s: [0, 1, -1, 0], w: [-1, 0, 0, -1], e: [1, 0, 0, 1] }; // [out x, y, right x, y]
  const VIEW_D = 22; // px of shift per unit of slant, for the furthest things
  function windowViews() {
    const a = (yaw * Math.PI) / 180, fx = -Math.sin(a), fy = -Math.cos(a); // (where the camera looks, on the floor)
    const tp = Math.tan((pitch * Math.PI) / 180);
    for (const [it, g] of itemEls) {
      if (ITEMS[it.k].kind !== 'window') continue;
      const [ox, oy, rx, ry] = WALL_DIR[it.wall] || WALL_DIR.n;
      const along = Math.max(0.25, fx * ox + fy * oy), side = fx * rx + fy * ry;
      const th = Math.max(-2.5, Math.min(2.5, side / along)), tv = Math.max(0.3, Math.min(3.5, tp / along));
      // (the picture is drawn for the usual look, from a little above: tv 2)
      g.style.setProperty('--dx', `${(-th * VIEW_D).toFixed(1)}px`);
      g.style.setProperty('--dy', `${(-(tv - 2) * VIEW_D).toFixed(1)}px`);
    }
  }
  let lastFrame = '', lastPet = '', lastSec = -1;
  function tick(now) {
    raf = requestAnimationFrame(tick);
    yaw += (tYaw - yaw) * 0.16; pitch += (tPitch - pitch) * 0.16; zoom += (tZoom - zoom) * 0.16;
    cam.style.transform = `scale(${zoom.toFixed(3)}) rotateX(${pitch.toFixed(2)}deg) rotateZ(${yaw.toFixed(2)}deg)`;
    windowViews();
    // The walls between you and the room fade (the near ones, as the camera turns); their pieces too.
    const a = (yaw * Math.PI) / 180;
    const faded = new Set();
    for (const w of wallEls) { const near = Number(w.dataset.cx) * Math.sin(a) + Number(w.dataset.cy) * Math.cos(a); const f = near > HALF * 0.35; w.classList.toggle('near', f); if (f) faded.add(w.dataset.side); }
    for (const [it, g] of itemEls) if (isWall(it)) g.classList.toggle('faded', faded.has(it.wall) && it !== placing && it !== moving);
    const sec = Math.floor(Date.now() / 1000);
    if (sec !== lastSec) { lastSec = sec; hour(false); }
    sprites();
    // Nabbit: somewhere new now and then; walking there; jumping when clicked; bobbing to music.
    const playing = !!(window.Player && window.Player.isPlaying);
    if (now > nab.until) {
      nab.until = now + 2500 + Math.random() * 4500;
      for (let k = 0; k < 12; k++) { const tx = Math.floor(Math.random() * N), ty = Math.floor(Math.random() * N); if (!blocked(tx, ty)) { nab.tx = (tx + 0.5) * T; nab.ty = (ty + 0.5) * T; break; } }
    }
    const dx = nab.tx - nab.x, dy = nab.ty - nab.y, dist = Math.hypot(dx, dy);
    const walking = dist > 2;
    if (walking) {
      const sp = Math.min(dist, 1.6);
      const nx = nab.x + (dx / dist) * sp, ny = nab.y + (dy / dist) * sp;
      if (!blocked(Math.floor(nx / T), Math.floor(ny / T))) { nab.x = nx; nab.y = ny; } else nab.until = 0; // (something's in the way: elsewhere)
      // Facing: which way he goes across the screen (as the camera sees it).
      const sx = dx * Math.cos(a) - dy * Math.sin(a);
      if (Math.abs(sx) > 0.3) nab.face = sx < 0 ? -1 : 1;
    }
    const jt = (now - nab.jump) / 1000;
    let z = jt < 0.5 ? Math.sin((jt / 0.5) * Math.PI) * 46 : 0;
    if (visiting) {
      // Their picture: standing, blinking now and then, the pet's other frame while walking (and a hop).
      const f = walking ? (Math.floor(now / 200) % 2 ? 2 : 0) : now % 4200 < 140 ? 1 : 0;
      if (walking && !z) z = Math.abs(Math.sin(now / 120)) * 3;
      nab.el.style.backgroundPosition = `${-f * 128}px 0`;
      place(nab.el, nab.x, nab.y, z, 128, 96, nab.face);
    } else {
      let key = 'stand';
      if (z > 0) key = 'air';
      else if (walking) key = Math.floor(now / 180) % 2 ? 'step' : 'stand';
      else if (playing) key = Math.floor(now / 430) % 2 ? 'nod' : 'stand';
      else if (now % 4200 < 140) key = 'blink';
      if (frames && frames[key] && key !== lastFrame) { nab.el.style.backgroundImage = `url(${frames[key]})`; lastFrame = key; }
      place(nab.el, nab.x, nab.y, z, 96, 96, nab.face);
      // His pet: a step behind him.
      if (petPics) {
        const px = pet.x - nab.x, py = pet.y - nab.y, pd = Math.hypot(px, py);
        if (pd > 46) { pet.x -= (px / pd) * Math.min(1.5, pd - 46); pet.y -= (py / pd) * Math.min(1.5, pd - 46); }
        // It moves as it does beside him in the app (NabbitBuddy.pose): hops, walks, fidgets, dances to
        // music, jumps when clicked. Floaters float.
        const B = window.NabbitBuddy, P_ = B && B.pet && B.pet(), An = petPics.anims || {}, walkingP = pd > 47;
        const dtP = pet.last ? Math.min(0.05, (now - pet.last) / 1000) : 0;
        pet.last = now;
        const r = P_ && B.pose ? B.pose(P_, pet.st, now, dtP, walkingP, playing) : { k: walkingP && Math.floor(now / 220) % 2 ? 'b' : 'a', up: 0 };
        const pk = r.k;
        if (pk !== lastPet) { const i = pk.indexOf(':'); pet.el.style.backgroundImage = `url(${i < 0 ? petPics[pk] : (An[pk.slice(0, i)] || [])[Number(pk.slice(i + 1))] || petPics.a})`; lastPet = pk; }
        const ps = (petPics.size || 14) * 3, airy = P_ && (P_.move === 'float' || P_.move === 'fly');
        // (drawn facing one way: turned to face the way it goes; straight-on ones aren't turned)
        const pf = P_ && P_.faces === 0 ? 1 : nab.face * ((P_ && P_.faces) || 1);
        place(pet.el, pet.x, pet.y, Math.max(0, (airy ? 26 : 0) + r.up), ps, ps, pf);
      }
    }
    // The speaker bounces to the music; the TV shows something when it plays.
    modal.classList.toggle('rm-playing', playing);
  }
  // A picture standing at (x, y) on the floor, z up, facing the camera (turned against it, then tilted
  // up to it): its feet stay on the floor.
  function place(el, x, y, z, w, hh, face) {
    el.style.width = `${w}px`; el.style.height = `${hh}px`;
    el.style.transform = `translate3d(${(x - HALF - w / 2).toFixed(1)}px, ${(y - HALF - hh).toFixed(1)}px, ${z.toFixed(1)}px) rotateZ(${(-yaw).toFixed(2)}deg) rotateX(${(-pitch).toFixed(2)}deg) scaleX(${face})`;
  }

  function show() {
    if (!modal) build();
    title.textContent = visiting ? `${visiting.name}'s room` : 'Nabbit\'s room';
    modal.classList.toggle('rm-visit', !!visiting);
    hoverSq.classList.add('hidden'); // (no tile outline left from before)
    paintRoom();
    paintSide();
    document.documentElement.classList.add('set-open');
    modal.classList.remove('hidden');
    requestAnimationFrame(() => modal.classList.add('in'));
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(tick);
    modal.querySelector('.rm-x').focus({ preventScroll: true });
  }
  // Yours, to decorate.
  async function open() {
    placing = null; moving = null; selected = null;
    if (modal) dropGhost();
    visiting = null;
    await loadMine();
    room = mine;
    show();
  }
  // A friend's (Friends → their profile → Visit room): { name, room, sheet }, to look at.
  function visit(o = {}) {
    if (!o.room || !Array.isArray(o.room.items)) return false;
    placing = null; moving = null; selected = null;
    if (modal) dropGhost();
    visiting = { name: String(o.name || 'A friend').replace(/'s Nabbit$/, '').slice(0, 60), sheet: o.sheet || '' };
    room = { ...copy(DEF), ...o.room, items: o.room.items.filter((it) => ITEMS[it.k]).slice(0, 120) };
    show();
    return true;
  }
  function close() {
    if (!modal) return;
    cancelAnimationFrame(raf);
    placing = null; moving = null; dropGhost(); select(null);
    for (const [, g] of itemEls) g.remove();
    itemEls.clear();
    modal.classList.remove('in');
    modal.classList.add('hidden');
    if (!document.querySelector('.set-modal:not(.hidden)')) document.documentElement.classList.remove('set-open');
  }
  // (weather(season, wx): shows that instead, for trying them out; weather() goes back to the real one)
  window.NabbitRoom = { open, visit, close, weather: (season, wx) => { wxForce = season ? { season, wx: wx || 'clear' } : null; if (modal) hour(true); } };
})();
