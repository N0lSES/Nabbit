// The first drop throws Nabbit (Settings → Nabbit): when a song's first drop hits (drop-detect.js),
// he's flung across the window.
(() => {
  const $ = (id) => document.getElementById(id);
  const get = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : v === '1'; } catch { return d; } };
  const set = (k, v) => { try { localStorage.setItem(k, v ? '1' : '0'); } catch { /* not kept */ } };
  let throwOn = get('nabbit.dropThrow', true);

  // ---------- Listening ----------
  // About 30 times a second while a song plays: the bass and the whole sound, for the drop.
  // Best: the song's own analysis (the DJ analysis reads its kicks and bass from start to end and finds
  // its drops ahead of time: drop-detect.js findDrops), so he's thrown right on the drop's kick, and
  // sees it coming a beat before. Until that's done: bar by bar when the beat's known (the song's grid,
  // or the one Nabbit follows live); without one, the bass dropping out and slamming back.
  const detector = window.NabbitDrop ? window.NabbitDrop.create() : null;
  const byBars = window.NabbitDrop && window.NabbitDrop.createBars ? window.NabbitDrop.createBars() : null;
  let beatSeen = 0, lastPos = null, thrown = false, warned = false;
  let song = '', bass = 0, level = 0;
  function hear() {
    const P = window.Player, fx = window.PlayerFx;
    const b = P && P.isPlaying && fx && fx.bands ? fx.bands() : null;
    if (!b) { bass *= 0.8; level *= 0.8; return; }
    const id = P.songId;
    if (id !== song) { song = id; if (detector) detector.reset(); if (byBars) byBars.reset(); beatSeen = 0; lastPos = null; thrown = false; warned = false; }
    bass = (b[0] + b[1] + b[2] + b[3]) / 4;
    level = b.reduce((s, v) => s + v, 0) / b.length;
    const now = performance.now();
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
        if (prev < d.t - LEAD && pos >= d.t - LEAD) { if (i === 0 && !thrown) { thrown = true; dropped(); } }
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
    if (!throwOn || !window.NabbitPet || !window.NabbitPet.fling) return;
    const lines = ['WOAH!', 'DROP!', 'Aaaa!', 'WHEEE!'];
    window.NabbitPet.fling({ say: Math.random() < 0.6 ? lines[Math.floor(Math.random() * lines.length)] : '' });
  }
  setInterval(() => { if (throwOn) hear(); }, 30);

  const cb = $('nb-drop');
  if (cb) { cb.checked = throwOn; cb.addEventListener('change', () => { throwOn = cb.checked; set('nabbit.dropThrow', throwOn); }); }
  window.NabbitDropThrow = { dropped };
})();
