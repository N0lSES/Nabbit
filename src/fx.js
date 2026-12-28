// HUD effects layer (drawn on top of the window, never catches clicks):
//  - tether: faint points drift across the window; the ones near the pointer light up and link to it
//    (they keep drifting on their own; nothing is pulled toward the pointer). No cursor box, no click effect.
//  - glitch: a short shake + red scan bar when the theme changes (window.nabbitGlitch)
// Off with Settings → Appearance → Cursor effects, and with Windows' "show animations" turned off.
(() => {
  const cv = document.getElementById('fx');
  const bar = document.getElementById('gbar');
  if (!cv) return;
  const g = cv.getContext('2d');
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  const KEY = 'nabbit-fx';
  const RED = '255,42,31';
  let enabled = true;
  // On by default, except on slower PCs (4 processor threads or fewer): there it starts off (Settings →
  // Appearance → Cursor effects turns it on).
  const slowPc = (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 4;
  try { const v = localStorage.getItem(KEY); enabled = v ? v !== 'off' : !slowPc; } catch { /* default */ }

  let w = 0;
  let h = 0;
  const nodes = [];
  const m = { x: 0, y: 0, ax: 0, ay: 0, on: false };
  let ink = '233,233,230';
  let raf = 0;

  function readInk() {
    // The text colour of the current theme, as "r,g,b".
    const c = getComputedStyle(document.body).color.match(/\d+(\.\d+)?/g);
    if (c) ink = c.slice(0, 3).map((n) => Math.round(Number(n))).join(',');
  }
  function resize() {
    // At most one canvas pixel per screen pixel of the window's own size: faint drifting points don't need
    // more, and a sharper (bigger) canvas over the whole window costs every frame.
    const d = 1;
    w = window.innerWidth; h = window.innerHeight;
    cv.width = Math.round(w * d); cv.height = Math.round(h * d);
    g.setTransform(d, 0, 0, d, 0, 0);
    const want = Math.round((w * h) / 14000); // ~50 points at the default window size
    while (nodes.length < want) nodes.push({ x: Math.random() * w, y: Math.random() * h, vx: (Math.random() - 0.5) * 0.3, vy: (Math.random() - 0.5) * 0.3, r: Math.random() < 0.2 ? 2.3 : 1.4, p: Math.random() * 6.28 });
    nodes.length = Math.min(nodes.length, want);
  }

  // 30 frames a second is plenty for slow drifting points (half the work of every screen frame), and
  // none while you're in another window.
  let lastDraw = 0;
  function frame(t) {
    raf = 0;
    if (!active()) { g.clearRect(0, 0, w, h); return; }
    if (!document.hasFocus()) { setTimeout(schedule, 500); return; }
    // Every frame while the pointer moves (the lines keep up with it), 30 a second otherwise.
    const moving = performance.now() - movedAt < 400;
    if (!moving && t - lastDraw < 31) { schedule(); return; }
    const dt = Math.min(0.1, (t - (lastDraw || t)) / 1000) || 1 / 60;
    lastDraw = t;
    if (window.NabbitLook && window.NabbitLook.on) { cells(dt); schedule(); return; }
    g.clearRect(0, 0, w, h);
    // The lines' end eases to the pointer by time, not by frame: it keeps up however often this draws.
    const k = 1 - Math.exp(-dt * 30);
    m.ax += (m.x - m.ax) * k; m.ay += (m.y - m.ay) * k;
    for (const n of nodes) {
      n.x += n.vx * dt * 60; n.y += n.vy * dt * 60; // the same drift at any frame rate
      if (n.x < -10) n.x = w + 10; if (n.x > w + 10) n.x = -10;
      if (n.y < -10) n.y = h + 10; if (n.y > h + 10) n.y = -10;
      let a = 0.1 + 0.06 * Math.sin(t / 900 + n.p);
      let r = n.r;
      if (m.on) {
        const dx = m.ax - n.x;
        const dy = m.ay - n.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 180) {
          const k = 1 - dist / 180;
          a = 0.25 + 0.7 * k; r = n.r + k * 1.5;
          g.strokeStyle = `rgba(${ink},${(k * 0.7).toFixed(3)})`;
          g.lineWidth = k > 0.55 ? 1.4 : 0.8;
          g.beginPath(); g.moveTo(m.ax, m.ay); g.lineTo(n.x, n.y); g.stroke();
        }
      }
      g.fillStyle = `rgba(${ink},${a.toFixed(3)})`;
      g.beginPath(); g.arc(n.x, n.y, r, 0, 6.2832); g.fill();
    }
    schedule();
  }
  // Nabbit's look (look.js): the same points on its grid of 2 px cells, and dithered lines to the ones near the mouse,
  // exactly on the mouse (nothing trails).
  const small = document.createElement('canvas'), s = small.getContext('2d');
  function cells(dt) {
    const L = window.NabbitLook, W = Math.ceil(w / 2), H = Math.ceil(h / 2), REACH = 92, mx = m.x / 2, my = m.y / 2, c = L.ink.join(',');
    if (small.width !== W || small.height !== H) { small.width = W; small.height = H; }
    s.clearRect(0, 0, W, H);
    for (const n of nodes) {
      n.x = (n.x + n.vx * dt * 60 + w) % w; n.y = (n.y + n.vy * dt * 60 + h) % h;
      const x = Math.round(n.x / 2), y = Math.round(n.y / 2), d = m.on ? Math.hypot(mx - x, my - y) : 1e9;
      if (d < REACH) {
        const near = 1 - d / REACH, k = Math.ceil(Math.max(Math.abs(mx - x), Math.abs(my - y))) || 1; s.fillStyle = `rgba(${c},.62)`;
        for (let i = 0; i <= k; i++) { const f = i / k, a = Math.round(mx + (x - mx) * f), b = Math.round(my + (y - my) * f); if (L.at(a, b) < Math.min(1, near * 1.15 + 0.12) * (1 - f * 0.35)) s.fillRect(a, b, 1, 1); }
        const z = near > 0.5 ? 3 : 2; s.fillRect(x - (z >> 1), y - (z >> 1), z, z);
      } else { s.fillStyle = `rgba(${c},.3)`; const z = n.r > 2 ? 2 : 1; s.fillRect(x, y, z, z); }
    }
    g.clearRect(0, 0, w, h); g.imageSmoothingEnabled = false; g.drawImage(small, 0, 0, W * 2, H * 2);
  }
  const active = () => enabled && !reduce.matches && !document.hidden && !(window.NabbitLite && window.NabbitLite.reduceFx);
  function schedule() { if (!raf && active()) raf = requestAnimationFrame(frame); }

  window.addEventListener('resize', resize);
  // Reduce effects switched (lite.js): off at once, or back on.
  if (window.NabbitLite) window.NabbitLite.onChange(() => { g.clearRect(0, 0, w, h); schedule(); });
  let movedAt = 0;
  window.addEventListener('mousemove', (e) => {
    movedAt = performance.now();
    if (!m.on) { m.ax = e.clientX; m.ay = e.clientY; }
    m.x = e.clientX; m.y = e.clientY; m.on = true;
  }, { passive: true });
  document.documentElement.addEventListener('mouseleave', () => { m.on = false; });
  window.addEventListener('blur', () => { m.on = false; });
  document.addEventListener('visibilitychange', schedule);
  reduce.addEventListener('change', schedule);

  // The theme fades over 0.3 s; read the new text colour once it has.
  const themeWatch = window.matchMedia('(prefers-color-scheme: dark)');
  themeWatch.addEventListener('change', () => setTimeout(readInk, 350));

  // Theme change: a short glitch (skipped when Windows' animations are off).
  window.nabbitGlitch = () => {
    if (reduce.matches || (window.NabbitLite && window.NabbitLite.reduceFx)) return;
    document.body.classList.remove('glitch');
    void document.body.offsetWidth; // restart the animation
    document.body.classList.add('glitch');
    clearTimeout(window.nabbitGlitch.t);
    window.nabbitGlitch.t = setTimeout(() => document.body.classList.remove('glitch'), 480);
    setTimeout(readInk, 350);
  };

  // Settings → Appearance → Cursor effects
  window.nabbitFx = {
    get enabled() { return enabled; },
    set(on) {
      enabled = !!on;
      try { localStorage.setItem(KEY, enabled ? 'on' : 'off'); } catch { /* not saved */ }
      cv.classList.toggle('off', !enabled);
      schedule();
    },
  };
  const box = document.getElementById('st-fx');
  if (box) {
    box.checked = enabled;
    box.addEventListener('change', () => window.nabbitFx.set(box.checked));
  }
  if (bar) bar.addEventListener('animationend', () => document.body.classList.remove('glitch'));

  cv.classList.toggle('off', !enabled);
  readInk();
  resize();
  schedule();
})();
