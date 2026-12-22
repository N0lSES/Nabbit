// Custom cursors (Settings → Appearance → Cursor): pixel cursors drawn in Nabbit's style (a pointer and
// a hand for things you can click, each with a dark outline), and an optional trail behind the pointer.
// Text boxes keep the text cursor; dragging Nabbit or the vinyl keeps their grab hands. The trail is off
// with Reduce effects.
(() => {
  const KEY = 'nabbit.cursor', TRAIL = 'nabbit.cursorTrail';
  const get = (k, d) => { try { return localStorage.getItem(k) || d; } catch { return d; } };
  const set = (k, v) => { try { localStorage.setItem(k, v); } catch { /* not kept */ } };
  let style = get(KEY, 'paw'), trail = get(TRAIL, 'off'); // (a rabbit's paw, unless you pick another)
  const accent = () => getComputedStyle(document.documentElement).getPropertyValue('--red').trim() || '#e0303a';
  // Nabbit's own colour (Settings → Nabbit; else the accent), darkened when it's too pale to show on white,
  // as his outline is.
  function nabbitLine() {
    const own = window.NabbitPet && window.NabbitPet.look && window.NabbitPet.look.colour;
    const c = document.createElement('canvas').getContext('2d');
    c.fillStyle = /^#[0-9a-f]{6}$/i.test(own || '') ? own : accent();
    const m = /^#([0-9a-f]{6})$/i.exec(c.fillStyle);
    if (!m) return c.fillStyle;
    const n = parseInt(m[1], 16), rgb = [n >> 16, (n >> 8) & 255, n & 255];
    const lum = (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255;
    const v = lum > 0.62 ? rgb.map((x) => Math.round(x * (0.62 / lum) * 0.8)) : rgb;
    return `rgb(${v.join(',')})`;
  }

  // His fur (Settings → Nabbit → Fur): the paw is filled with it; his own paper white when it isn't set.
  function furColour() {
    const fur = window.NabbitPet && window.NabbitPet.look && window.NabbitPet.look.fur;
    return /^#[0-9a-f]{6}$/i.test(fur || '') ? fur : '#f4f1ea';
  }

  // ---------- The pictures (each pixel doubled; the outline is added round them) ----------
  // w: white, a: the accent, o / d: carrot orange / darker, g: leaf green.
  const ART = {
    // Nabbit's paw: one of the balls he has for hands (filled with his fur colour, outlined in his colour).
    paw: ['...www...', '.wwwwwww.', '.wwwwwww.', 'wwwwwwwww', 'wwwwwwwww', 'wwwwwwwww', '.wwwwwww.', '.wwwwwww.', '...www...'],
    arrow: [
      'w.........', 'ww........', 'www.......', 'wwww......', 'wwwww.....', 'wwwwww....', 'wwwwwww...', 'wwwwwwww..',
      'wwwwwwwww.', 'wwwwww....', 'ww.www....', 'w...www...', '....www...', '.....ww...',
    ],
    hand: [
      '...ww.......', '...ww.......', '...ww.......', '...ww.......', '...wwwww....', '...wwwwwwww.', 'ww.wwwwwwwww',
      'wwwwwwwwwwww', '.wwwwwwwwwww', '.wwwwwwwwwww', '..wwwwwwwwww', '..wwwwwwwww.', '...wwwwwwww.', '...wwwwwwww.',
    ],
    carrot: [
      'oo..........', 'ooo.........', '.oood.......', '.ooooo......', '..ooodo.....', '..oooooo....', '...ooodoo...', '....oooooog.',
      '.....oooogg.', '......oogggg', '.......gg.gg', '........g..g',
    ],
    cross: [
      '.....a.....', '.....a.....', '.....a.....', '...........', '.....w.....', 'aaa.www.aaa', '.....w.....', '...........',
      '.....a.....', '.....a.....', '.....a.....',
    ],
  };
  const STYLES = {
    // name: [default picture, hotspot, pointer picture, hotspot, fill for 'w' ('w' white or 'a' accent)]
    paw: { def: 'paw', hot: [5, 5], ptr: 'paw', phot: [5, 5], fill: 'paper', line: 'nabbit', pfill: 'nabbit', pline: 'dark' },
    pixel: { def: 'arrow', hot: [1, 1], ptr: 'hand', phot: [4, 1], fill: '#f2f2ee' },
    accent: { def: 'arrow', hot: [1, 1], ptr: 'hand', phot: [4, 1], fill: 'accent' },
    carrot: { def: 'carrot', hot: [1, 1], ptr: 'carrot', phot: [1, 1], fill: '#f2f2ee' },
    crosshair: { def: 'cross', hot: [6, 6], ptr: 'cross', phot: [6, 6], fill: '#f2f2ee' },
  };
  // S: how big each pixel is (1 on an ordinary screen, 2 for a high-resolution one).
  function draw(rows, fill, S = 1, line = 'dark') {
    const pad = 1, h = rows.length, w = Math.max(...rows.map((r) => r.length));
    const cv = document.createElement('canvas');
    cv.width = (w + pad * 2) * S; cv.height = (h + pad * 2) * S;
    const g = cv.getContext('2d');
    const col = { w: fill === 'accent' ? accent() : fill === 'paper' ? furColour() : fill === 'nabbit' ? nabbitLine() : fill, a: accent(), o: '#ff8a1f', d: '#c45f0a', g: '#3ac46a', p: '#f4a6b8' };
    const on = (x, y) => y >= 0 && y < h && x >= 0 && x < rows[y].length && rows[y][x] !== '.';
    // The outline: every empty pixel next to a filled one (and diagonally), dark (or Nabbit's colour).
    g.fillStyle = line === 'nabbit' ? nabbitLine() : '#0b0b0c';
    for (let y = -1; y <= h; y++) for (let x = -1; x <= w; x++) {
      if (on(x, y)) continue;
      let near = false;
      for (let dy = -1; dy <= 1 && !near; dy++) for (let dx = -1; dx <= 1; dx++) if (on(x + dx, y + dy)) { near = true; break; }
      if (near) g.fillRect((x + pad) * S, (y + pad) * S, S, S);
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < rows[y].length; x++) {
      const c = rows[y][x];
      if (c === '.') continue;
      g.fillStyle = col[c] || col.w;
      g.fillRect((x + pad) * S, (y + pad) * S, S, S);
    }
    return cv.toDataURL('image/png');
  }

  // ---------- Putting them on ----------
  // (The page's security rules don't allow styles written in by script, so the rules are in styles.css,
  // and the pictures go in as two of the page's variables, --cur-def and --cur-ptr.)
  const root = document.documentElement;
  function apply() {
    const st = STYLES[style];
    root.classList.toggle('cur-on', !!st);
    if (!st) { root.style.removeProperty('--cur-def'); root.style.removeProperty('--cur-ptr'); return; }
    // Small (each pixel one screen pixel), with a doubled copy for high-resolution screens.
    const set2 = (art, fill = st.fill, line = st.line) => `image-set(url("${draw(ART[art], fill, 1, line)}") 1x, url("${draw(ART[art], fill, 2, line)}") 2x)`;
    const d = set2(st.def), p = set2(st.ptr, st.pfill || st.fill, st.pline || st.line);
    // (the hotspots: a picture's pixel x, y counted from 1 with its border)
    const hs = (h) => `${h[0]} ${h[1]}`;
    root.style.setProperty('--cur-def', `${d} ${hs(st.hot)}, default`);
    root.style.setProperty('--cur-ptr', `${p} ${hs(st.phot)}, pointer`);
  }
  // The accent changes: the cursors that use it are drawn again.
  // (Only when the accent itself changed: putting the cursors on changes the page's style too, and
  // answering that would go round forever.)
  let drawnAccent = accent();
  new MutationObserver(() => {
    const a = accent();
    if (a === drawnAccent) return;
    drawnAccent = a;
    if (STYLES[style] && (STYLES[style].fill === 'accent' || style === 'crosshair' || style === 'paw')) apply();
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'data-theme'] });

  // ---------- The trail ----------
  const cv = document.createElement('canvas');
  cv.className = 'cur-trail';
  cv.setAttribute('aria-hidden', 'true');
  document.body.append(cv);
  const g = cv.getContext('2d');
  const bits = [];
  let raf = 0, last = null;
  const lite = () => !!(window.NabbitLite && window.NabbitLite.reduceFx) || matchMedia('(prefers-reduced-motion: reduce)').matches;
  function size() { cv.width = innerWidth; cv.height = innerHeight; }
  addEventListener('resize', size);
  size();
  addEventListener('pointermove', (e) => {
    if (trail === 'off' || lite() || e.pointerType === 'touch') return;
    const x = e.clientX, y = e.clientY;
    const dist = last ? Math.hypot(x - last.x, y - last.y) : 0;
    const n = Math.min(4, Math.floor(dist / 7) + 1);
    for (let i = 0; i < n; i++) {
      const u = last ? i / n : 0;
      const px = last ? last.x + (x - last.x) * u : x, py = last ? last.y + (y - last.y) * u : y;
      bits.push({ x: px + (Math.random() - 0.5) * 4, y: py + (Math.random() - 0.5) * 4, t: performance.now(), vx: (Math.random() - 0.5) * 30, vy: trail === 'sparkles' ? -10 - Math.random() * 30 : 0 });
    }
    if (bits.length > 160) bits.splice(0, bits.length - 160);
    last = { x, y };
    if (!raf) raf = requestAnimationFrame(tick);
  }, { passive: true });
  let lastT = 0;
  function tick(t) {
    raf = 0;
    const dt = lastT ? Math.min(0.05, (t - lastT) / 1000) : 0.016;
    lastT = t;
    g.clearRect(0, 0, cv.width, cv.height);
    const life = trail === 'sparkles' ? 600 : 380, col = accent();
    for (let i = bits.length - 1; i >= 0; i--) {
      const b = bits[i], age = (t - b.t) / life;
      if (age >= 1) { bits.splice(i, 1); continue; }
      b.x += b.vx * dt; b.y += b.vy * dt;
      g.globalAlpha = 1 - age;
      g.fillStyle = col;
      const x = Math.round(b.x), y = Math.round(b.y);
      if (trail === 'sparkles') { const s = age < 0.5 ? 2 : 1; g.fillRect(x - s, y, s * 2 + 1, 1); g.fillRect(x, y - s, 1, s * 2 + 1); }
      else { const s = Math.max(1, Math.round(4 * (1 - age))); g.fillRect(x - (s >> 1), y - (s >> 1), s, s); }
    }
    g.globalAlpha = 1;
    if (bits.length) raf = requestAnimationFrame(tick); else { lastT = 0; last = null; }
  }

  // ---------- Settings → Appearance ----------
  const pick = document.getElementById('st-cursor'), tr = document.getElementById('st-cursor-trail');
  if (pick) { pick.value = style; pick.addEventListener('change', () => { style = pick.value; set(KEY, style); apply(); }); }
  if (tr) { tr.value = trail; tr.addEventListener('change', () => { trail = tr.value; set(TRAIL, trail); }); }
  // His colour changed (Settings → Nabbit): his paw follows.
  let lookKey = null;
  setInterval(() => { const k = window.NabbitPet && window.NabbitPet.lookKey; if (style === 'paw' && k !== lookKey) { lookKey = k; apply(); } }, 2000);
  apply();
  window.NabbitCursors = { get style() { return style; }, get trail() { return trail; } };
})();
