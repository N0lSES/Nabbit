// Disco mode and the drop.
//   Disco mode (the disco ball on the play bar): a mirror ball hangs from the top of the window and
//   throws coloured spots of light that sweep round the room, change colour on the beat and flare with
//   the bass; Nabbit dances harder (nabbit-pet.js reads NabbitPet.disco). Reduce effects: the spots
//   stay put and only glow with the music.
//   The first drop (Settings → Nabbit): when a song's first drop hits (drop-detect.js), Nabbit is
//   thrown across the window.
(() => {
  const $ = (id) => document.getElementById(id);
  const get = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : v === '1'; } catch { return d; } };
  const set = (k, v) => { try { localStorage.setItem(k, v ? '1' : '0'); } catch { /* not kept */ } };
  let on = get('nabbit.disco', false), throwOn = get('nabbit.dropThrow', true);
  const lite = () => !!(window.NabbitLite && window.NabbitLite.reduceFx) || matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- Listening ----------
  // About 30 times a second while a song plays: the bass and the whole sound, for the drop and the lights.
  // Best: the song's own analysis (the DJ analysis reads its kicks and bass from start to end and finds
  // its drops ahead of time: drop-detect.js findDrops), so he's thrown right on the drop's kick, and
  // sees it coming a beat before. Until that's done: bar by bar when the beat's known (the song's grid,
  // or the one Nabbit follows live); without one, the bass dropping out and slamming back.
  const detector = window.NabbitDrop ? window.NabbitDrop.create() : null;
  const byBars = window.NabbitDrop && window.NabbitDrop.createBars ? window.NabbitDrop.createBars() : null;
  let beatSeen = 0, lastPos = null, thrown = false, warned = false;
  let song = '', bass = 0, level = 0, bassAvg = 0, lastHit = 0, hits = 0, flare = 0;
  function hear() {
    const P = window.Player, fx = window.PlayerFx;
    const b = P && P.isPlaying && fx && fx.bands ? fx.bands() : null;
    if (!b) { bass *= 0.8; level *= 0.8; return; }
    const id = P.songId;
    if (id !== song) { song = id; if (detector) detector.reset(); if (byBars) byBars.reset(); bassAvg = 0; beatSeen = 0; lastPos = null; thrown = false; warned = false; }
    bass = (b[0] + b[1] + b[2] + b[3]) / 4;
    level = b.reduce((s, v) => s + v, 0) / b.length;
    bassAvg += (bass - bassAvg) * 0.08;
    const now = performance.now();
    // A hit: the bass jumping over its usual (the kick): the spots change colour.
    if (bass > 0.25 && bass > bassAvg * 1.3 && now - lastHit > 200) { lastHit = now; hits++; }
    // From the analysis: each drop as the song plays over it (sought past: no).
    const g = P.beat;
    if (g && g.drops) {
      const pos = g.time, prev = lastPos;
      lastPos = pos;
      if (prev == null || pos < prev || pos - prev > 1) return; // just started, or sought
      const LEAD = 0.035; // this runs every 30 ms: a touch early rather than late
      const period = 60 / (g.bpm || 120);
      g.drops.forEach((d, i) => {
        if (i === 0 && throwOn && !warned && prev < d.t - period && pos >= d.t - period) { warned = true; ready(); }
        if (prev < d.t - LEAD && pos >= d.t - LEAD) { if (i === 0 && !thrown) { thrown = true; dropped(); } else flare = 1; }
      });
      return;
    }
    const info = P.nowInfo;
    const t = info ? info.position : 0;
    const bt = window.NabbitPet && window.NabbitPet.beat ? window.NabbitPet.beat() : null;
    if (bt) beatSeen = now;
    if (detector && detector.fired) return;
    if (byBars && byBars.fired) return;
    if (bt && byBars) { if (byBars.feed(bass, level, t, bt)) dropped(); }
    else if (detector && now - beatSeen > 4000 && detector.feed(bass, level, t)) dropped();
  }
  // A beat before the first drop (known from the analysis): he braces for it.
  function ready() {
    const N = window.NabbitPet;
    if (N && N.say && !N.talking && Math.random() < 0.5) N.say(['Here it comes…', 'Wait for it…', 'Oh no…'][Math.floor(Math.random() * 3)]);
  }
  function dropped() {
    flare = 1;
    if (!throwOn || !window.NabbitPet || !window.NabbitPet.fling) return;
    const lines = ['WOAH!', 'DROP!', 'Aaaa!', 'WHEEE!'];
    window.NabbitPet.fling({ say: Math.random() < 0.6 ? lines[Math.floor(Math.random() * lines.length)] : '' });
  }
  setInterval(() => { if (on || throwOn) hear(); }, 30);

  // ---------- The lights ----------
  const cv = document.createElement('canvas');
  cv.id = 'disco-lights';
  cv.setAttribute('aria-hidden', 'true');
  cv.className = 'hidden';
  document.body.append(cv);
  const g = cv.getContext('2d');
  const COLS = ['#ff3b5c', '#ffb02e', '#ffe14d', '#3dff8b', '#2ee6ff', '#4d7bff', '#b44dff', '#ff4dd2'];
  const spots = Array.from({ length: 9 }, (_, i) => ({ a: (i / 9) * Math.PI * 2, r: 0.35 + Math.random() * 0.5, sp: 0.15 + Math.random() * 0.25, c: i, size: 0.08 + Math.random() * 0.07 }));
  let raf = 0, lastT = 0, spin = 0, seen = -1;
  function size() { cv.width = Math.max(1, Math.round(innerWidth / 2)); cv.height = Math.max(1, Math.round(innerHeight / 2)); }
  addEventListener('resize', () => { if (on) size(); });
  function draw(t) {
    raf = 0;
    if (!on || document.hidden) return;
    const dt = Math.min(0.1, lastT ? (t - lastT) / 1000 : 0.016); lastT = t;
    const calm = lite(), W = cv.width, H = cv.height;
    const playing = !!(window.Player && window.Player.isPlaying);
    if (hits !== seen) { seen = hits; for (const s of spots) s.c = (s.c + 1 + Math.floor(Math.random() * 3)) % COLS.length; }
    flare = Math.max(0, flare - dt * 1.2);
    const glow = playing ? Math.min(1, 0.35 + bass * 0.9 + flare) : 0.25;
    if (!calm) spin += dt * (playing ? 0.6 + level : 0.15);
    g.clearRect(0, 0, W, H);
    // The room a touch darker, so the light shows.
    g.fillStyle = `rgba(0,0,0,${(0.18 + flare * 0.1).toFixed(3)})`;
    g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = 'lighter';
    const bx = W / 2, by = Math.min(70, H * 0.12), R = Math.max(14, Math.min(W, H) * 0.05);
    for (const s of spots) {
      if (!calm) s.a += dt * s.sp * (playing ? 1 + level * 2 : 0.3);
      const x = bx + Math.cos(s.a + spin) * W * 0.5 * s.r, y = H * 0.55 + Math.sin(s.a * 1.3 + spin * 0.7) * H * 0.42 * s.r;
      const rr = Math.min(W, H) * s.size * (1 + bass * 0.5 + flare * 0.6);
      const gr = g.createRadialGradient(x, y, 0, x, y, rr);
      gr.addColorStop(0, COLS[s.c] + Math.round(glow * 150).toString(16).padStart(2, '0'));
      gr.addColorStop(1, COLS[s.c] + '00');
      g.fillStyle = gr;
      g.beginPath(); g.arc(x, y, rr, 0, Math.PI * 2); g.fill();
      // The beam from the ball
      if (!calm) {
        g.strokeStyle = COLS[s.c] + Math.round(glow * 30).toString(16).padStart(2, '0');
        g.lineWidth = rr * 0.5;
        g.beginPath(); g.moveTo(bx, by); g.lineTo(x, y); g.stroke();
      }
    }
    g.globalCompositeOperation = 'source-over';
    // The ball: its string, then mirror tiles in rows that slide round as it turns.
    g.strokeStyle = 'rgba(200,200,200,0.6)'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(bx, 0); g.lineTo(bx, by - R); g.stroke();
    g.save(); g.beginPath(); g.arc(bx, by, R, 0, Math.PI * 2); g.clip();
    g.fillStyle = '#5a5f6b'; g.fillRect(bx - R, by - R, R * 2, R * 2);
    const tile = Math.max(3, R / 4);
    for (let yy = -R; yy < R; yy += tile) {
      const w = Math.sqrt(Math.max(0, R * R - (yy + tile / 2) ** 2));
      const shift = ((spin * R * 1.5) % tile + tile) % tile;
      for (let xx = -w - tile + shift; xx < w; xx += tile) {
        const lit = (Math.sin((xx + yy * 3 + spin * 40) * 0.35) + 1) / 2;
        const v = Math.round(110 + lit * 130 + glow * 15);
        g.fillStyle = `rgb(${v},${v},${Math.min(255, v + 10)})`;
        g.fillRect(bx + xx + 0.5, by + yy + 0.5, tile - 1, tile - 1);
      }
    }
    g.restore();
    // A glint
    g.fillStyle = `rgba(255,255,255,${(0.5 + glow * 0.5).toFixed(2)})`;
    g.fillRect(bx - R * 0.45, by - R * 0.5, Math.max(2, R * 0.18), Math.max(2, R * 0.18));
    if (!raf) raf = requestAnimationFrame(draw);
  }
  document.addEventListener('visibilitychange', () => { if (on && !document.hidden && !raf) raf = requestAnimationFrame(draw); });

  // ---------- Switching it on ----------
  const btn = $('lp-disco');
  function apply() {
    cv.classList.toggle('hidden', !on);
    if (window.NabbitPet) window.NabbitPet.disco = on;
    if (btn) { btn.setAttribute('aria-pressed', String(on)); btn.classList.toggle('on', on); }
    if (on) { size(); lastT = 0; if (!raf) raf = requestAnimationFrame(draw); }
    else if (raf) { cancelAnimationFrame(raf); raf = 0; }
  }
  if (btn) btn.addEventListener('click', () => { on = !on; set('nabbit.disco', on); apply(); });
  const cb = $('nb-drop');
  if (cb) { cb.checked = throwOn; cb.addEventListener('change', () => { throwOn = cb.checked; set('nabbit.dropThrow', throwOn); }); }
  apply();
  window.NabbitDisco = { get on() { return on; }, set on(v) { on = !!v; set('nabbit.disco', on); apply(); }, dropped };
})();
