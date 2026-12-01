// Full-screen lyrics (Player → Lyrics → ⛶, or F): the song's lyrics big and centred over its blurred
// cover, the line being sung lit and kept in the middle. It mirrors the Lyrics panel (player-mode.js
// fills and syncs that one): new lyrics, the lit line and clicks to jump all go through it. Esc, F or ✕
// closes it (and leaves the screen's full-screen mode).
(() => {
  const $ = (id) => document.getElementById(id);
  const src = $('lp-lyrics'), sum = document.querySelector('#lp-sec-lyrics > summary');
  if (!src || !sum) return;
  const h = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };

  let box = null, lines = null, title = null, artist = null, bg = null, at = -1;
  // Its lines, copied from the panel's (clicking one clicks the panel's, which jumps there).
  function rebuild() {
    if (!box) return;
    lines.textContent = '';
    at = -1;
    const kids = [...src.children];
    for (const p of kids) {
      const l = h('p', `fsl-l${p.classList.contains('seek') ? ' seek' : ''}${p.classList.contains('lp-nolyr') ? ' none' : ''}`);
      // Each word its own span: the karaoke fill goes word by word in reading order, so a line that
      // wraps fills its first row before its second.
      const sp = h('span');
      for (const part of String(p.textContent).split(/(\s+)/)) { if (!part) continue; if (/^\s+$/.test(part)) sp.append(part); else sp.append(h('span', 'w', part)); }
      l.append(sp);
      if (p.dataset.t) l.dataset.t = p.dataset.t;
      if (p.classList.contains('seek')) l.addEventListener('click', () => p.click());
      lines.append(l);
    }
    if (!kids.length) lines.append(h('p', 'fsl-l none', 'No lyrics'));
    lines.classList.toggle('plain', !kids.some((p) => p.classList.contains('seek')));
    head();
    lit();
  }
  function head() {
    if (!box) return;
    title.textContent = ($('lp-np-title') || {}).textContent || '';
    artist.textContent = ($('lp-np-artist') || {}).textContent || '';
    const m = /url\(["']?(.*?)["']?\)/.exec(getComputedStyle($('lp-cover')).backgroundImage || '');
    bg.style.backgroundImage = m ? `url("${m[1]}")` : '';
  }
  function lit() {
    if (!box) return;
    const i = [...src.children].findIndex((p) => p.classList.contains('on'));
    if (i === at) return;
    if (at >= 0 && lines.children[at]) { lines.children[at].classList.remove('on'); fillTo(lines.children[at], -1); }
    at = i;
    const l = i >= 0 ? lines.children[i] : null;
    if (!l) return;
    l.classList.add('on');
    const reduce = window.NabbitLite && window.NabbitLite.reduceFx;
    lines.scrollTo({ top: l.offsetTop - lines.clientHeight / 2 + l.offsetHeight / 2, behavior: reduce ? 'auto' : 'smooth' });
  }
  // Karaoke: the line being sung fills from left to right, timed to reach its end as the next line
  // starts (the last line: over a few seconds). Off with Reduce effects (the whole line lights at once).
  let kRaf = 0;
  // Fills a line's words up to k (0–1 of its letters): words before are lit, the one being sung part-lit
  // (--w), the rest dim. k < 0: back to plain.
  function fillTo(l, k) {
    const words = l.querySelectorAll('.w');
    if (k < 0) { for (const w of words) { w.classList.remove('f', 'p'); w.style.removeProperty('--w'); } l._k = null; return; }
    const total = [...words].reduce((n, w) => n + w.textContent.length, 0) || 1;
    const upto = k * total, key = Math.round(upto * 4);
    if (l._k === key) return;
    l._k = key;
    let at = 0;
    for (const w of words) {
      const len = w.textContent.length, a = at, b = at + len;
      at = b;
      const full = upto >= b, part = !full && upto > a;
      w.classList.toggle('f', full);
      w.classList.toggle('p', part);
      if (part) w.style.setProperty('--w', `${(((upto - a) / len) * 100).toFixed(1)}%`); else w.style.removeProperty('--w');
    }
  }
  function karaoke() {
    kRaf = requestAnimationFrame(karaoke);
    if (bar && box && opts.player) bar._paint();
    if (!box || at < 0 || !lines) return;
    const l = lines.children[at];
    if (!l || l.dataset.t == null) return;
    const P = window.Player;
    if (!P || !opts.karaoke || (window.NabbitLite && window.NabbitLite.reduceFx)) { fillTo(l, 1); return; }
    const t0 = Number(l.dataset.t);
    let t1 = NaN;
    for (let i = at + 1; i < lines.children.length && !Number.isFinite(t1); i++) { const n = Number(lines.children[i].dataset.t); if (Number.isFinite(n) && n > t0) t1 = n; }
    if (!Number.isFinite(t1)) t1 = t0 + 5;
    const k = Math.max(0, Math.min(1, (P.lyricTime - t0) / Math.max(0.2, t1 - t0)));
    fillTo(l, k);
  }
  new MutationObserver((list) => {
    if (!box) return;
    if (list.some((m) => m.type === 'childList')) rebuild(); else lit();
  }).observe(src, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  // The song's name and cover follow along.
  for (const id of ['lp-np-title', 'lp-np-artist']) { const n = $(id); if (n) new MutationObserver(head).observe(n, { childList: true, characterData: true, subtree: true }); }
  const cov = $('lp-cover');
  if (cov) new MutationObserver(head).observe(cov, { attributes: true, attributeFilter: ['style'] });

  // The song's music video behind the words, when one is playing in the player (its video from YouTube,
  // or a video file beside the song); otherwise the blurred cover. Shown at its full quality: a live copy
  // of the player's video (captureStream: no drawing each frame), darkened by a layer over it and softly
  // blurred by the page. Where a copy can't be made, it's drawn onto a canvas at the video's own size.
  let watch = 0, mirror = null, canvas = null, raf = 0, from = null, fromKey = '', lastDraw = 0;
  const videoNow = () => ['lp-ytv', 'lp-video', 'lp-video-b'].map($).find((v) => v && v.videoWidth && v.readyState >= 2 && !v.ended && (v.getAttribute('src') || v.srcObject) && v.currentTime > 0);
  // The right side: the cover as the player shows it (its loop when it has one), or the music video.
  let side = null, sideVid = null, sideFrom = null, sideKey = '';
  const keyOf = (v) => (v ? `${v.id}|${v.currentSrc || v.getAttribute('src') || ''}` : '');
  // A copy whose picture has stopped (its source changed under it).
  const stale = (vid) => !!(vid && vid.srcObject && vid.srcObject.getVideoTracks().some((t) => t.readyState === 'ended'));
  const loopNow = () => { const l = $('lp-loop'), c = $('lp-cover'); return l && c && c.classList.contains('loop') && l.videoWidth && l.readyState >= 2 ? l : null; };
  function followSide() {
    if (!side) return;
    const want = opts.side === 'off' ? null : opts.side === 'video' ? (videoNow() || loopNow()) : loopNow();
    // (The same element with a new song in it: copied again; a copy of the last song's would stay frozen.)
    if (keyOf(want) !== sideKey || stale(sideVid)) {
      sideFrom = want || null; sideKey = keyOf(want);
      let stream = null;
      try { stream = want && want.captureStream ? want.captureStream() : null; } catch { stream = null; }
      sideVid.srcObject = stream && stream.getVideoTracks().length ? new MediaStream(stream.getVideoTracks()) : null;
      if (sideVid.srcObject) sideVid.play().catch(() => {});
    }
    side.classList.toggle('vid', !!sideVid.srcObject);
    const m = /url\(["']?(.*?)["']?\)/.exec(getComputedStyle($('lp-cover')).backgroundImage || '');
    const pic = m ? `url("${m[1]}")` : '';
    if (side.style.backgroundImage !== pic) side.style.backgroundImage = pic;
  }
  function follow() {
    if (!box) return;
    followSide();
    const v = opts.bg === 'video' ? videoNow() : null;
    box.classList.toggle('video', !!v);
    if (keyOf(v) === fromKey && !stale(mirror)) { if (v && mirror && mirror.paused && mirror.srcObject) mirror.play().catch(() => {}); return; }
    from = v || null; fromKey = keyOf(v);
    cancelAnimationFrame(raf); raf = 0;
    mirror.srcObject = null; mirror.classList.add('hidden'); canvas.classList.add('hidden');
    if (!v) return;
    let stream = null;
    try { stream = v.captureStream ? v.captureStream() : null; } catch { stream = null; }
    if (stream && stream.getVideoTracks().length) {
      mirror.srcObject = new MediaStream(stream.getVideoTracks()); // the picture only
      mirror.classList.remove('hidden');
      mirror.play().catch(() => {});
    } else { canvas.classList.remove('hidden'); raf = requestAnimationFrame(draw); }
  }
  function draw(now) {
    raf = requestAnimationFrame(draw);
    if (!box || !from) return;
    if (now - lastDraw < 33) return;
    lastDraw = now;
    const k = Math.min(1, 1280 / from.videoWidth), w = Math.round(from.videoWidth * k), hh = Math.round(from.videoHeight * k);
    if (canvas.width !== w || canvas.height !== hh) { canvas.width = w; canvas.height = hh; }
    try { canvas.getContext('2d').drawImage(from, 0, 0, w, hh); } catch { /* not drawable */ }
  }

  // ---------- Your look (the ⚙ in the corner; kept on this PC) ----------
  // side: what shows on the right (the cover / its loop, the music video, or nothing: lyrics centred).
  const DEF = { v: 2, size: 1, karaoke: true, bg: 'video', blur: 6, dim: 55, align: 'left', side: 'canvas', font: 'mono', fill: 'text', player: true };
  let opts = { ...DEF };
  try { opts = { ...DEF, ...(JSON.parse(localStorage.getItem('nabbit.fsl') || '{}') || {}) }; } catch { /* defaults */ }
  if (opts.v !== 2) opts = { ...opts, v: 2, align: 'left', side: 'canvas' }; // (the new layout: lyrics left, the cover right)
  const save = () => { try { localStorage.setItem('nabbit.fsl', JSON.stringify(opts)); } catch { /* not kept */ } };
  function style() {
    if (!box) return;
    box.style.setProperty('--fsl-size', String(opts.size));
    box.style.setProperty('--fsl-blur', `${opts.blur}px`);
    box.style.setProperty('--fsl-dim', String(opts.dim / 100));
    box.dataset.bg = opts.bg; box.dataset.align = 'left'; box.dataset.font = opts.font; box.dataset.fill = opts.fill; box.dataset.side = opts.side;
    box.classList.toggle('no-karaoke', !opts.karaoke);
    box.classList.toggle('no-player', !opts.player);
  }
  let panel = null;
  function settings(btn) {
    if (panel) { panel.remove(); panel = null; return; }
    panel = h('div', 'fsl-set');
    const row = (label, ...kids) => { const r = h('div', 'fsl-row'); r.append(h('span', 'fsl-k', label), ...kids); return r; };
    const seg = (key, items) => {
      const g = h('span', 'fsl-seg');
      for (const [v, text] of items) {
        const b = h('button', opts[key] === v ? 'on' : '', text);
        b.type = 'button';
        b.onclick = () => { opts[key] = v; save(); style(); for (const x of g.children) x.classList.toggle('on', x === b); };
        g.append(b);
      }
      return g;
    };
    const slider = (key, min, max, step, fmt) => {
      const out = h('span', 'fsl-v', fmt(opts[key]));
      const r = h('input'); Object.assign(r, { type: 'range', min, max, step, value: opts[key] });
      r.oninput = () => { opts[key] = Number(r.value); out.textContent = fmt(opts[key]); save(); style(); };
      const w = h('span', 'fsl-sl'); w.append(r, out);
      return w;
    };
    const reset = h('button', 'fsl-reset', 'Reset');
    reset.type = 'button';
    reset.onclick = () => { opts = { ...DEF }; save(); style(); panel.remove(); panel = null; settings(btn); };
    panel.append(
      row('Text size', slider('size', 0.6, 2, 0.05, (v) => `${Math.round(v * 100)}%`)),
      row('Font', seg('font', [['mono', 'Mono'], ['display', 'Wide'], ['sans', 'Plain']])),
      row('Right side', seg('side', [['canvas', 'Cover'], ['video', 'Video'], ['off', 'None']])),
      row('Karaoke', seg('karaoke', [[true, 'On'], [false, 'Off']])),
      row('Fill', seg('fill', [['text', 'White'], ['accent', 'Accent']])),
      row('Background', seg('bg', [['video', 'Video'], ['cover', 'Cover'], ['plain', 'Plain']])),
      row('Blur', slider('blur', 0, 40, 1, (v) => `${v}px`)),
      row('Darken', slider('dim', 0, 90, 1, (v) => `${v}%`)),
      row('Player', seg('player', [[true, 'Show'], [false, 'Hide']])),
      reset);
    box.append(panel);
    const off = (e) => { if (panel && !panel.contains(e.target) && e.target !== btn && !btn.contains(e.target)) { panel.remove(); panel = null; removeEventListener('pointerdown', off, true); } };
    addEventListener('pointerdown', off, true);
  }

  // ---------- The player along the bottom ----------
  let bar = null;
  const clock = (s) => { s = Math.max(0, Math.floor(Number(s) || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const ICON = { prev: '<path d="M18 6l-8 6 8 6zM6 6v12"/>', next: '<path d="M6 6l8 6-8 6zM18 6v12"/>', play: '<path class="fill" d="M7 4.5v15l12-7.5z"/>', pause: '<path d="M8 5v14M16 5v14"/>' };
  function playerBar() {
    bar = h('div', 'fsl-bar');
    const b = (name, label, fn) => { const x = h('button', `fsl-b fsl-${name}`); x.type = 'button'; x.title = label; x.setAttribute('aria-label', label); x.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[name]}</svg>`; x.onclick = fn; return x; };
    const click = (id) => () => { const n = $(id); if (n) n.click(); };
    const pp = b('play', 'Play / pause (Space)', click('lp-play'));
    const track = h('div', 'fsl-track'), fill = h('i'), knob = h('b');
    track.append(fill, knob);
    track.setAttribute('role', 'slider'); track.setAttribute('aria-label', 'Position'); track.tabIndex = 0;
    const seekAt = (x) => { const P = window.Player, r = track.getBoundingClientRect(); if (P && P.duration) P.seek(((x - r.left) / r.width) * P.duration); };
    let drag = false;
    track.addEventListener('pointerdown', (e) => { drag = true; track.setPointerCapture(e.pointerId); seekAt(e.clientX); });
    track.addEventListener('pointermove', (e) => { if (drag) seekAt(e.clientX); });
    track.addEventListener('pointerup', () => { drag = false; });
    track.addEventListener('keydown', (e) => { const P = window.Player; if (!P) return; if (e.key === 'ArrowRight') P.seek(P.playTime + 5); else if (e.key === 'ArrowLeft') P.seek(Math.max(0, P.playTime - 5)); });
    const t0 = h('span', 'fsl-time', '0:00'), t1 = h('span', 'fsl-time', '0:00');
    bar.append(b('prev', 'Previous', click('lp-prev')), pp, b('next', 'Next', click('lp-next')), t0, track, t1);
    bar._paint = () => {
      const P = window.Player;
      if (!P) return;
      const d = P.duration || 0, p = Math.min(d || Infinity, P.playTime || 0), k = d ? (p / d) * 100 : 0;
      fill.style.width = `${k}%`; knob.style.left = `${k}%`;
      t0.textContent = clock(p); t1.textContent = d ? clock(d) : '';
      const playing = !!P.isPlaying;
      if (pp.dataset.p !== String(playing)) { pp.dataset.p = String(playing); pp.querySelector('svg').innerHTML = playing ? ICON.pause : ICON.play; }
    };
    return bar;
  }

  function open() {
    if (box) return;
    box = h('div', 'fsl');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', 'Lyrics');
    bg = h('div', 'fsl-bg');
    const top = h('div', 'fsl-top');
    title = h('div', 'fsl-t'); artist = h('div', 'fsl-a');
    const x = h('button', 'fsl-x', '✕');
    x.type = 'button'; x.title = 'Close (Esc)'; x.setAttribute('aria-label', 'Close full-screen lyrics');
    x.onclick = close;
    const gear = h('button', 'fsl-x fsl-gear');
    gear.type = 'button'; gear.title = 'Customise'; gear.setAttribute('aria-label', 'Customise full-screen lyrics');
    gear.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/></svg>';
    gear.onclick = () => settings(gear);
    top.append(h('div', 'fsl-tt'), gear, x);
    top.firstChild.append(title, artist);
    lines = h('div', 'fsl-lines');
    mirror = h('video', 'fsl-vid hidden');
    mirror.muted = true; mirror.playsInline = true; mirror.autoplay = true;
    canvas = h('canvas', 'fsl-vid hidden');
    side = h('div', 'fsl-side');
    sideVid = h('video'); sideVid.muted = true; sideVid.playsInline = true; sideVid.autoplay = true;
    side.append(sideVid);
    sideFrom = null;
    const mid = h('div', 'fsl-mid');
    mid.append(lines, side);
    box.append(bg, mirror, canvas, h('div', 'fsl-dim'), top, mid, playerBar());
    style();
    from = null; fromKey = ''; sideKey = ''; lastDraw = 0;
    follow(); watch = setInterval(follow, 500);
    kRaf = requestAnimationFrame(karaoke);
    document.body.append(box);
    document.body.classList.add('fsl-on');
    rebuild();
    // The whole screen, as a video goes full screen (Esc leaves it).
    if (!document.fullscreenElement && document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {});
  }
  function close() {
    if (!box) return;
    cancelAnimationFrame(raf); raf = 0; clearInterval(watch); watch = 0; cancelAnimationFrame(kRaf); kRaf = 0;
    if (mirror) mirror.srcObject = null;
    if (sideVid) sideVid.srcObject = null;
    side = sideVid = sideFrom = null; sideKey = ''; fromKey = '';
    box.remove();
    box = lines = title = artist = bg = canvas = mirror = from = bar = panel = null;
    document.body.classList.remove('fsl-on');
    if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
  }
  const toggle = () => (box ? close() : open());
  // Leaving full screen (Esc, F11) closes it too.
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && box) close(); });
  addEventListener('keydown', (e) => {
    if (e.target && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName))) return;
    if (box && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
    if (box && e.code === 'Space' && !(panel && panel.contains(e.target))) { e.preventDefault(); e.stopPropagation(); const n = $('lp-play'); if (n) n.click(); return; }
    if ((e.key === 'f' || e.key === 'F') && !e.ctrlKey && !e.metaKey && !e.altKey && (box || document.body.classList.contains('mode-player'))) { e.preventDefault(); e.stopPropagation(); toggle(); }
  }, true);

  // The ⛶ button on the Lyrics drop-down.
  const b = h('button', 'fsl-open');
  b.type = 'button';
  b.title = 'Full-screen lyrics (F)';
  b.setAttribute('aria-label', 'Full-screen lyrics');
  b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>';
  b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); open(); });
  sum.append(b);
  // The play bar's lyrics button (beside the mini player's).
  const barBtn = $('lp-lyr');
  if (barBtn) barBtn.addEventListener('click', () => toggle());
  window.NabbitLyricsFull = { open, close, toggle, get on() { return !!box; } };
})();
