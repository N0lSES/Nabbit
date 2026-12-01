// The vinyl (the record button on the cover): the playing song's album as a record you can handle.
//   The record   the whole album, its songs as bands of grooves from the edge in (the gaps between
//                them show), the cover as its label; it turns at 33⅓ while music plays.
//   The arm      the needle sits where you are in the album, and moves in as it plays.
//   Spin it      grab the record and turn it: forward plays on through the album (into the next songs,
//                like a real record), backward goes back, and you hear it scratch (the song at the speed
//                and way you move it). It moves like a real record (a turn is 1.8 s of music), at most
//                4× playing speed; fling it and it spins on, settling back to playing speed. To go far
//                (another song), move the arm.
//   Move the arm pick up the needle and put it down anywhere on the record: on a band, that song.
// Without an album (a single, a song from a mix), the record is that one song. Reduce effects: it
// doesn't turn by itself (you can still spin it).
(() => {
  const $ = (id) => document.getElementById(id);
  const cover = $('lp-cover');
  if (!cover) return;
  const KEY = 'nabbit.vinyl';
  let on = false;
  try { on = localStorage.getItem(KEY) === '1'; } catch { /* off */ }
  const lite = () => !!(window.NabbitLite && window.NabbitLite.reduceFx) || matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- Pieces ----------
  const cv = document.createElement('canvas');
  cv.className = 'lp-vinyl';
  cv.setAttribute('aria-label', 'The album as a record: turn it to go forward or back through the album, or move the arm');
  cv.setAttribute('role', 'slider');
  cv.tabIndex = 0;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'lp-vinyl-btn';
  btn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3"/><path d="M12 5.5a6.5 6.5 0 0 1 6.5 6.5"/></svg>';
  cover.append(cv, btn);
  const g = cv.getContext('2d');

  // ---------- The album as a record ----------
  // { list, i, time, playing, album, key } from the player; times along the whole record.
  let rec = null, cum = [0], total = 0;
  function read() {
    const P = window.Player;
    rec = P && P.vinyl ? P.vinyl() : null;
    cum = [0];
    if (rec) for (const s of rec.list) cum.push(cum[cum.length - 1] + Math.max(1, s.duration || 0));
    total = cum[cum.length - 1] || 0;
  }
  const nowAt = () => (rec ? cum[rec.i] + Math.min(rec.time, (rec.list[rec.i].duration || rec.time)) : 0);
  const songAt = (x) => { let i = 0; while (i < rec.list.length - 1 && x >= cum[i + 1]) i++; return i; };
  const fmt = (s) => { s = Math.max(0, Math.floor(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

  // Geometry (canvas pixels): the record a little left of centre, the arm's pivot top right.
  let W = 0, H = 0, D = 1, C = { x: 0, y: 0 }, R = 0, rOut = 0, rIn = 0, rLab = 0, P0 = { x: 0, y: 0 }, L = 0;
  function fit() {
    const b = cover.getBoundingClientRect();
    D = window.devicePixelRatio || 1;
    const w = Math.round(b.width * D), h = Math.round(b.height * D);
    if (w !== cv.width || h !== cv.height) { cv.width = w; cv.height = h; }
    W = w; H = h;
    const S = Math.min(W, H);
    C = { x: S * 0.46, y: S * 0.47 }; R = S * 0.4; // (room under it for the readout)
    rOut = R * 0.96; rIn = R * 0.4; rLab = R * 0.34;
    P0 = { x: S * 0.9, y: S * 0.15 }; L = Math.hypot(P0.x - C.x, P0.y - C.y) * 0.93;
  }
  // Where on the record (radius) a time is, and back: the grooves run evenly from the edge in.
  const rOf = (x) => rOut - (rOut - rIn) * (total ? Math.max(0, Math.min(1, x / total)) : 0);
  const xOfR = (r) => total * Math.max(0, Math.min(1, (rOut - r) / (rOut - rIn)));
  // The needle at radius r: where the arm (pivot P0, length L) meets that circle (the one on the left).
  function needle(r) {
    const dx = C.x - P0.x, dy = C.y - P0.y, d = Math.hypot(dx, dy);
    const a = (L * L - r * r + d * d) / (2 * d), hh = Math.sqrt(Math.max(0, L * L - a * a));
    const mx = P0.x + (a * dx) / d, my = P0.y + (a * dy) / d;
    const p1 = { x: mx + (hh * dy) / d, y: my - (hh * dx) / d }, p2 = { x: mx - (hh * dy) / d, y: my + (hh * dx) / d };
    return p1.y > p2.y ? p1 : p2; // the one nearer the bottom of the record
  }

  // ---------- The label: the album's cover ----------
  let art = null, artUrl = '';
  function labelArt() {
    const m = /url\("?([^")]+)"?\)/.exec(cover.style.backgroundImage || '');
    const u = m ? m[1] : '';
    if (u === artUrl) return;
    artUrl = u; art = null;
    if (!u) return;
    const im = new Image();
    im.onload = () => { if (artUrl === u) { art = im; draw(); } };
    im.src = u;
  }

  // ---------- Drawing ----------
  let angle = 0, lastT = 0, drawnAt = 0;
  const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
  // Minimal, in the app's own look: thin lines in the theme's colours, the songs as rings, the cover as the
  // label, a red ring where the needle is, and a plain line for the arm.
  function draw() {
    if (!on || !cv.isConnected) return;
    fit();
    const S = Math.min(W, H);
    const text = css('--text') || '#e9e9e6', muted = css('--muted') || '#8a8a86', line = css('--line') || '#333', red = css('--red') || '#e0303a';
    const panel = css('--panel') || '#111', mono = css('--mono') || 'monospace';
    const lw = Math.max(1, D);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, W, H);
    // Over the cover loop: the loop shows round the record (no backdrop).
    const overLoop = cover.classList.contains('loop');
    if (!overLoop) { g.fillStyle = panel; g.fillRect(0, 0, W, H); }
    const x = hold && hold.moved ? hold.x : easing && rec ? cum[easing.i] + Scratch.pos : nowAt();
    // The record: its edge, and each song a ring (the one playing filled a little).
    g.lineWidth = lw;
    g.fillStyle = overLoop ? 'rgba(0,0,0,0.45)' : panel;
    g.beginPath(); g.arc(C.x, C.y, R, 0, Math.PI * 2); g.fill();
    g.strokeStyle = text; g.globalAlpha = 0.9;
    g.beginPath(); g.arc(C.x, C.y, R, 0, Math.PI * 2); g.stroke();
    g.globalAlpha = 1;
    if (rec && total) {
      const i = songAt(x), r0 = rOf(cum[i]), r1 = rOf(cum[i + 1]);
      g.fillStyle = text; g.globalAlpha = 0.07;
      g.beginPath(); g.arc(C.x, C.y, r0, 0, Math.PI * 2); g.arc(C.x, C.y, r1, 0, Math.PI * 2, true); g.fill();
      g.globalAlpha = 1;
      g.strokeStyle = line;
      for (let k = 0; k <= rec.list.length; k++) { g.beginPath(); g.arc(C.x, C.y, rOf(cum[k]), 0, Math.PI * 2); g.stroke(); }
      // Where the needle is: a red ring.
      g.strokeStyle = red; g.lineWidth = lw * 1.5;
      g.beginPath(); g.arc(C.x, C.y, rOf(x), 0, Math.PI * 2); g.stroke();
      g.lineWidth = lw;
    }
    // The label: the cover, turning (else the album's name), with a small mark so you see it go round.
    g.save();
    g.translate(C.x, C.y); g.rotate(angle);
    g.beginPath(); g.arc(0, 0, rLab, 0, Math.PI * 2); g.clip();
    if (art) g.drawImage(art, -rLab, -rLab, rLab * 2, rLab * 2);
    else {
      g.fillStyle = panel; g.fillRect(-rLab, -rLab, rLab * 2, rLab * 2);
      g.fillStyle = muted; g.font = `${Math.round(rLab * 0.17)}px ${mono}`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(String((rec && (rec.album || rec.list[rec.i].title)) || 'Nabbit').toUpperCase().slice(0, 16), 0, -rLab * 0.4);
    }
    g.fillStyle = red; g.fillRect(-lw, -rLab, lw * 2, rLab * 0.22);
    g.restore();
    g.strokeStyle = text; g.lineWidth = lw;
    g.beginPath(); g.arc(C.x, C.y, rLab, 0, Math.PI * 2); g.stroke();
    g.fillStyle = overLoop ? '#000' : panel; g.beginPath(); g.arc(C.x, C.y, Math.max(2.5 * D, R * 0.02), 0, Math.PI * 2); g.fill(); g.stroke();
    // The arm: a line from a small square pivot to the needle (red while you hold it).
    const r = rec && total ? rOf(x) : R * 1.12;
    const n = rec && total ? needle(r) : { x: P0.x - S * 0.05, y: P0.y + L * 0.95 };
    const held = !!(hold && hold.moved);
    g.strokeStyle = held && hold.kind === 'arm' ? red : text; g.lineWidth = lw * 1.5; g.lineCap = 'square';
    g.beginPath(); g.moveTo(P0.x, P0.y); g.lineTo(n.x, n.y); g.stroke();
    const ps = S * 0.035;
    g.fillStyle = overLoop ? '#000' : panel; g.lineWidth = lw;
    g.fillRect(P0.x - ps / 2, P0.y - ps / 2, ps, ps); g.strokeRect(P0.x - ps / 2, P0.y - ps / 2, ps, ps);
    const ns = S * 0.022;
    g.fillStyle = held ? red : text; g.fillRect(n.x - ns / 2, n.y - ns / 2, ns, ns);
    // Where you are: the song and its time.
    if (rec) {
      const i = songAt(x), off = x - cum[i];
      const s2 = rec.list[i];
      const line1 = `${rec.list.length > 1 ? `${String(i + 1).padStart(2, '0')}/${String(rec.list.length).padStart(2, '0')}  ` : ''}${s2.title}`.toUpperCase();
      const line2 = `${fmt(off)} / ${fmt(s2.duration)}${rec.list.length > 1 ? `  ·  ${fmt(x)} / ${fmt(total)}` : ''}`;
      g.font = `${Math.round(9.5 * D)}px ${mono}`;
      g.textAlign = 'left'; g.textBaseline = 'bottom';
      if (overLoop) { g.shadowColor = 'rgba(0,0,0,0.85)'; g.shadowBlur = 3 * D; g.shadowOffsetY = D; }
      const pad = 8 * D;
      g.fillStyle = text;
      g.fillText(line1.length > 40 ? `${line1.slice(0, 39)}…` : line1, pad, H - pad - 13 * D);
      g.fillStyle = held ? red : muted;
      g.fillText(line2, pad, H - pad);
      g.shadowColor = 'transparent'; g.shadowBlur = 0; g.shadowOffsetY = 0;
    }
  }

  // ---------- The scratch sound ----------
  // With your hand on the record, the sound is the record moving under the needle: the song read at the
  // speed and the way you turn it (backward plays it backward, faster is higher, still is silent), like a
  // DJ scratching. A stretch of the song round where you grabbed it is read from the file (40 s, stereo);
  // a streamed song once it's whole on this PC. Played at the player's volume, through the same output.
  const Scratch = (() => {
    let ctx = null, node = null, out = null, connected = false;
    let data = null, n = 0, rateHz = 44100, t0 = 0, song = '', wantKey = null; // t0: the song's time at data[0]
    // The record's speed under the needle (1 = playing speed, negative = backward): what your hand does
    // sets where it's heading; it gets there with a little weight (about 60 ms), so the sound speeds up and
    // slows down smoothly instead of jumping with every movement of the mouse.
    let pos = 0, rate = 0, want = 0, held = false, level = 0, idle = 0, spinning = false; // spinning: let go, coming back up to speed
    // Through the player's own chain when it's there (its effects and volume, and the meters, scope and
    // visualizers see the scratch too); else a sound of its own.
    let shared = null; // the chain's way in ({ ctx, node }) when it's used
    function ensure() {
      const fx = window.PlayerFx && window.PlayerFx.input;
      if (ctx && (!fx || shared)) return;
      if (ctx && !shared && fx) { try { out.disconnect(); } catch { /* not connected */ } try { ctx.close(); } catch { /* closed */ } ctx = null; connected = false; }
      shared = fx || null;
      ctx = shared ? shared.ctx : new AudioContext({ latencyHint: 'interactive' });
      node = ctx.createScriptProcessor(1024, 0, 2);
      out = ctx.createGain();
      node.onaudioprocess = proc;
      node.connect(out);
    }
    function proc(e) {
      const L = e.outputBuffer.getChannelData(0), Rr = e.outputBuffer.getChannelData(1);
      if (!data || (!held && level < 1e-4)) { L.fill(0); Rr.fill(0); if (!held && ++idle > 16) sleep(); return; } // (held: waiting for its sound to arrive)
      idle = 0;
      const sr = ctx.sampleRate, ease = 1 - Math.exp(-1 / ((spinning ? 0.3 : 0.06) * sr)), fade = 1 / (0.03 * sr);
      const vol = shared ? 1 : Math.min(1, (window.Player && Number.isFinite(window.Player.volume) ? window.Player.volume : 0.8)); // (the chain has the volume)
      for (let i = 0; i < L.length; i++) {
        rate += ((held ? want : 0) - rate) * ease;
        pos += rate / sr;
        // Still: silent; very fast (a fling): fades out rather than screech.
        const a = Math.abs(rate);
        const g = Math.min(1, a / 0.06); // (the speed cap keeps it under 4×: always heard)
        level = held ? Math.min(1, level + fade) : Math.max(0, level - fade);
        const x = (pos - t0) * rateHz, k = Math.floor(x), f = x - k;
        if (k >= 0 && k + 1 < n) {
          const j = k * 2, m = j + 2, amp = g * level * vol;
          L[i] = (data[j] + (data[m] - data[j]) * f) * amp;
          Rr[i] = (data[j + 1] + (data[m + 1] - data[j + 1]) * f) * amp;
        } else { L[i] = 0; Rr[i] = 0; }
      }
    }
    function wake() {
      ensure();
      if (!connected) {
        out.connect(shared ? shared.node : ctx.destination);
        connected = true;
        if (shared) window.PlayerFx.external(true); // (the chain runs, and the meters move, while it sounds)
      }
      if (ctx.state === 'suspended') ctx.resume();
    }
    function sleep() {
      if (!connected) return;
      try { out.disconnect(); } catch { /* already */ }
      connected = false;
      if (shared) window.PlayerFx.external(false);
      else if (ctx && ctx.state === 'running') ctx.suspend();
    }
    // The stretch round song-time t, if it isn't here already (and the song has a file to read).
    async function load(t) {
      const P = window.Player;
      const src = P && P.vinylSource ? P.vinylSource() : null, id = P ? P.songId : '';
      if (song !== id) { data = null; n = 0; song = id; wantKey = null; } // another song: not its sound
      if (!src || !window.api.vinylAudio) return;
      if (data && t - t0 > 8 && t0 + n / rateHz - t > 8) return; // already round here
      const from = Math.max(0, t - 20);
      const key = `${id}@${Math.round(from)}`;
      if (wantKey === key) return;
      wantKey = key;
      let r = null;
      try { r = await window.api.vinylAudio(src, from, 40); } catch { r = null; }
      if (wantKey !== key || !r || !r.data) return;
      const b = r.data, i16 = new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.byteLength & ~3)));
      const f = new Float32Array(i16.length);
      for (let i = 0; i < i16.length; i++) f[i] = i16[i] / 32768;
      if (song !== id) return;
      data = f; n = f.length >> 1; rateHz = r.rate; t0 = r.start;
    }
    return {
      load,
      // Hand on the record at song-time t; the record's speed (1 = playing speed); let go.
      grab(t, from = 0) { load(t); wake(); pos = t; rate = from; want = from; held = true; spinning = false; },
      // Let go while it plays: it comes back up to playing speed (about a third of a second), still sounding.
      spinUp(to = 1) { spinning = true; want = to; },
      // The player has it again from song-time t: the sound lines up with it, then fades out under it.
      handBack(t) { if (Math.abs(t - pos) < 0.5) pos = t; spinning = false; held = false; },
      has(t) { return !!data && (t - t0) * rateHz >= 0 && (t - t0) * rateHz < n - 1; },
      get pos() { return pos; },
      get rate() { return rate; },
      speed(r) { want = Math.max(-200, Math.min(200, r)); }, // (silent past 6×, but it keeps its place)
      lift() { held = false; spinning = false; },
      forget() { data = null; n = 0; song = ''; wantKey = null; },
    };
  })();

  // ---------- Turning, and handling it ----------
  // hold: { kind: 'spin' | 'arm', x (s along the record), was (playing before), a (last angle), w (turns a second) }
  let hold = null, fling = null, raf = 0, idle = 0;
  const TURN = 33.333 / 60; // turns a second, at 1× (as recorded)
  // The speed it plays at (Speed in the player: 1 = as recorded): a let-go record settles to that, not to 1×.
  const base = () => (window.Player && window.Player.playRate > 0 ? window.Player.playRate : 1);
  function loop(t) {
    raf = 0;
    if (!on || document.hidden) { lastT = 0; return; }
    const dt = lastT ? Math.min(0.1, (t - lastT) / 1000) : 0;
    lastT = t;
    read();
    labelArt();
    if (fling) {
      // Flung: it spins on, slowing, going through the album as it does; then plays from there.
      // The motor's still on: a fling settles back to playing speed (from above, going forward: it only
      // passes through a stop when it was thrown backward).
      const home = TURN * base();
      fling.w = home + (fling.w - home) * Math.exp(-dt * 1.6);
      const da = fling.w * dt * Math.PI * 2;
      angle += da;
      hold.x = clampX(hold.x + secsFor(da, fling.w));
      scratchTo(fling.w);
      if (Math.abs(fling.w - home) < 0.03) { fling = null; commit(); }
    } else if (hold && hold.moved && hold.kind === 'spin' && t - hold.t > 40) {
      // Your hand's stopped on the record: it slows to a stop under it.
      hold.w *= Math.exp(-dt * 25);
      angle += hold.w * dt * Math.PI * 2; // (it turns on a touch as it stops)
      scratchTo(hold.w);
    } else if (easing) angle += TURN * Scratch.rate * dt * Math.PI * 2; // coming back up to speed
    else if ((!hold || !hold.moved) && rec && rec.playing && !lite()) angle += TURN * base() * dt * Math.PI * 2;
    // Drawn every frame while it moves; a few times a second while it's still (paused, or out of sight).
    const busy = !!(hold || fling || easing || (rec && rec.playing && !lite()));
    const shown = !!cover.offsetParent && !cover.classList.contains('video') && !cover.classList.contains('ytsync') && !(window.NabbitLite && window.NabbitLite.perf && !hold && !fling && !easing); // (Performance mode: still, unless you're handling it)
    if (shown && (busy || t - drawnAt > 250)) { draw(); drawnAt = t; }
    if (!on) return;
    if (busy && shown) raf = requestAnimationFrame(loop);
    else { raf = -1; idle = setTimeout(() => { idle = 0; raf = 0; kick(); }, 250); }
  }
  const kick = (now = false) => { if (!on) return; if (raf === -1 && now) { clearTimeout(idle); idle = 0; raf = 0; } if (!raf) { lastT = 0; raf = requestAnimationFrame(loop); } };
  const clampX = (x) => Math.max(0, Math.min(Math.max(0, total - 0.5), x));
  // How far a turn goes: like a real record (33⅓: 1.8 s of music a turn) while you scratch or turn it
  // by hand; spun fast, much further (so a fling goes through the album).
  // At most 4× playing speed (about 2.2 turns a second); a turn is always 1.8 s of music, like a real record.
  const MAXW = 4 * TURN;
  const accel = () => 1;
  const secsFor = (da, w) => (da / (Math.PI * 2)) * 1.8 * accel(w);
  // The scratch sound follows the record (within the song you're on).
  // The scratch sound runs at the record's speed: your hand's turns a second against 33⅓ (0.56 a second).
  // (The sound moves exactly as far as the record does: spun fast, that's further than a turn by hand.)
  const scratchTo = (w) => Scratch.speed((w / TURN) * accel(w));
  const local = (e) => { const b = cv.getBoundingClientRect(); return { x: (e.clientX - b.left) * D, y: (e.clientY - b.top) * D }; };
  function nearArm(p) {
    if (!rec || !total) return false;
    const n = needle(rOf(nowAt()));
    // Distance from the arm's line (pivot to needle).
    const vx = n.x - P0.x, vy = n.y - P0.y, l2 = vx * vx + vy * vy;
    const u = Math.max(0, Math.min(1, ((p.x - P0.x) * vx + (p.y - P0.y) * vy) / l2));
    return Math.hypot(p.x - (P0.x + u * vx), p.y - (P0.y + u * vy)) < 12 * D;
  }
  cv.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    read();
    if (!rec || !total) return;
    const p = local(e);
    // A hand on a record that's still spinning from a fling: it stops under your hand, and you have it again.
    if (fling && hold && hold.moved && Math.hypot(p.x - C.x, p.y - C.y) <= R) {
      fling = null;
      Object.assign(hold, { kind: 'spin', down: true, p0: p, a: Math.atan2(p.y - C.y, p.x - C.x), t: performance.now(), w: 0 });
      e.preventDefault();
      cv.setPointerCapture(e.pointerId);
      cv.classList.add('held');
      return;
    }
    const was = rec.playing || !!easing; // (coming back up to speed counts as playing)
    // Only a real move takes hold of it: a click (or a touch that doesn't move) leaves the music alone.
    if (nearArm(p)) hold = { kind: 'arm', x: nowAt(), was, moved: false, p0: p, down: true };
    else if (Math.hypot(p.x - C.x, p.y - C.y) <= R) hold = { kind: 'spin', x: nowAt(), was, moved: false, p0: p, a: Math.atan2(p.y - C.y, p.x - C.x), t: performance.now(), w: 0, down: true };
    else return;
    e.preventDefault();
    cv.setPointerCapture(e.pointerId);
    // Held still for a moment (not just a click): your hand stops the record.
    const me = hold;
    setTimeout(() => { if (hold === me && me.down && !me.moved) takeHold(); }, 160);
  });
  // The record (or the arm) is really being moved: the music stops under your hand from here.
  function takeHold() {
    hold.moved = true;
    fling = null;
    if (easing) easing = null; // grabbed again while it was coming back up to speed
    read();
    hold.x = nowAt();
    // (Playing: it was turning at full speed, and slows to a stop under your hand, sounding as it does.)
    if (hold.kind === 'spin') { Scratch.grab(rec.time, hold.was ? base() : 0); hold.w = hold.was ? TURN * base() : 0; hold.t = performance.now() - 50; }
    cv.classList.add('held');
    if (hold.was && window.Player) { if (window.Player.vinylHolding) window.Player.vinylHolding(true); if (window.Player.pause) window.Player.pause(); }
    kick(true);
  }
  cv.addEventListener('pointermove', (e) => {
    const p = local(e);
    // (Only while the button's down: once you've let go — even while a fling spins on — the mouse just hovers.)
    if (!hold || !hold.down) { cv.style.cursor = nearArm(p) ? 'grab' : Math.hypot(p.x - C.x, p.y - C.y) <= R ? 'grab' : ''; return; }
    if (!hold.moved) {
      if (Math.hypot(p.x - hold.p0.x, p.y - hold.p0.y) < 4 * D) return; // not yet: a click so far
      takeHold();
    }
    if (hold.kind === 'arm') {
      hold.x = clampX(xOfR(Math.max(rIn, Math.min(rOut, Math.hypot(p.x - C.x, p.y - C.y)))));
      draw();
      return;
    }
    const a = Math.atan2(p.y - C.y, p.x - C.x);
    let da = a - hold.a;
    if (da > Math.PI) da -= Math.PI * 2; else if (da < -Math.PI) da += Math.PI * 2;
    const now = performance.now(), dt = Math.max(1, now - hold.t) / 1000;
    // The speed cap: the record never goes faster than 4× playing speed, either way; a hand moving faster
    // slips over it.
    const lim = MAXW * Math.PI * 2 * dt;
    da = Math.max(-lim, Math.min(lim, da));
    const w = da / (Math.PI * 2) / dt; // turns a second, right now
    hold.w = hold.w * 0.7 + w * 0.3; // (smoothed: the mouse moves in little jumps)
    hold.a = a; hold.t = now;
    angle += da;
    hold.x = clampX(hold.x + secsFor(da, hold.w));
    scratchTo(hold.w);
    draw();
  });
  // Hovering over the record: the sound round where it's playing is read ahead, so a scratch sounds at once.
  cv.addEventListener('pointerenter', () => { read(); if (rec) Scratch.load(rec.time); });
  function release() {
    if (!hold || !hold.down) return; // (let go already: pointerup, then losing the capture, both come here)
    hold.down = false;
    if (!hold.moved) { hold = null; return; } // just a click: nothing changes
    cv.classList.remove('held');
    // Flung: let it spin down first.
    if (hold.kind === 'spin' && Math.abs(hold.w) > 0.8 && performance.now() - hold.t < 80) { fling = { w: Math.max(-MAXW, Math.min(MAXW, hold.w)) }; kick(true); return; }
    commit();
  }
  // Let go: if it was playing and you're still in the same song (with its sound here), the record comes
  // back up to speed under the needle, still sounding, and the player picks up from exactly there, no
  // pause. Otherwise (another song, the needle moved, it was paused): it plays (or waits) from where you
  // left it.
  let easing = null;
  function commit() {
    if (!hold) return;
    const x = hold.x, was = hold.was, kind = hold.kind;
    hold = null;
    read();
    const i = songAt(x), P = window.Player;
    const sp = Scratch.pos;
    if (kind === 'spin' && was && rec && i === rec.i && Scratch.has(sp) && Math.abs(x - cum[i] - sp) < 4 && P && P.vinylResume) {
      const me = easing = { i };
      const to = base();
      Scratch.spinUp(to);
      kick(true);
      const t0 = performance.now();
      const wait = () => {
        if (easing !== me) return; // grabbed again
        if (Math.abs(Scratch.rate - to) > 0.03 * to && performance.now() - t0 < 1500) { setTimeout(wait, 20); return; }
        // Up to speed: the player starts a moment ahead of the sound (it takes a moment to start), and the
        // sound lines up with it and fades out underneath.
        P.vinylResume(Scratch.pos + 0.08 * to).then((at) => {
          if (easing !== me) { if (hold && P.pause) P.pause(); return; } // your hand's back on it
          Scratch.handBack(at);
          easing = null;
          if (P.vinylHolding) P.vinylHolding(false);
        });
      };
      wait();
      draw();
      return;
    }
    Scratch.lift();
    if (P && P.vinylHolding) P.vinylHolding(false);
    if (P && P.vinylGo) P.vinylGo(i, x - cum[i], was);
    draw();
  }
  cv.addEventListener('pointerup', release);
  cv.addEventListener('pointercancel', release);
  cv.addEventListener('lostpointercapture', release); // (alt-tabbed away mid-scratch: let go there, not stuck paused)
  // The keys: ← → a few seconds, Page Up / Down a song.
  cv.addEventListener('keydown', (e) => {
    read();
    if (!rec || !total) return;
    const x = nowAt();
    let to = null;
    if (e.key === 'ArrowRight') to = x + 5; else if (e.key === 'ArrowLeft') to = x - 5;
    else if (e.key === 'PageDown') to = cum[Math.min(rec.list.length - 1, songAt(x) + 1)];
    else if (e.key === 'PageUp') to = cum[Math.max(0, songAt(x) - (x - cum[songAt(x)] < 3 ? 1 : 0))];
    if (to == null) return;
    e.preventDefault();
    to = clampX(to);
    const i = songAt(to);
    window.Player.vinylGo(i, to - cum[i], rec.playing);
  });
  cv.addEventListener('dblclick', (e) => e.stopPropagation()); // (the cover's double-click is for something else)

  // ---------- On and off ----------
  function apply() {
    cover.classList.toggle('vinyl', on);
    btn.setAttribute('aria-pressed', String(on));
    btn.title = on ? 'Back to the cover' : 'Vinyl: the album as a record you can spin';
    btn.setAttribute('aria-label', btn.title);
    if (on) { drawnAt = 0; kick(); } else { if (raf > 0) cancelAnimationFrame(raf); clearTimeout(idle); raf = 0; }
  }
  btn.addEventListener('click', (e) => { e.stopPropagation(); on = !on; try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* not kept */ } apply(); });
  document.addEventListener('visibilitychange', () => kick(true));
  new ResizeObserver(() => { if (on) draw(); }).observe(cover);
  apply();
  window.NabbitVinyl = { get on() { return on; }, set on(v) { on = !!v; apply(); } };
})();
