// Glow (ambient light): the colours of what's in the cover's spot (the cover, the music video, the
// YouTube video or the canvas loop) spill softly out around it, like a TV's ambient light. A tiny
// canvas behind the cover, blurred by CSS; a video's is redrawn a dozen times a second while it plays.
// Settings → Appearance → Glow. Off in Performance mode; slower with Reduce effects.
(() => {
  const $ = (id) => document.getElementById(id);
  const cov = $('lp-cover');
  const body = document.querySelector('.lp-now-body');
  if (!cov || !body) return;
  const LEVELS = { off: 0, soft: 1, strong: 2 };
  let level = 'soft';
  try { const v = localStorage.getItem('nabbit.glow'); if (v in LEVELS) level = v; } catch { /* soft */ }

  // In the panel (not its scrolling body, which would cut it off at the top), behind everything there.
  const now = $('lp-now');
  const box = document.createElement('div');
  box.className = 'lp-glowbox';
  box.setAttribute('aria-hidden', 'true');
  const cv = document.createElement('canvas');
  cv.className = 'lp-glow';
  box.append(cv);
  (now || body).prepend(box);
  const ctx = cv.getContext('2d', { alpha: true });
  const root = document.documentElement;

  const img = new Image();
  img.decoding = 'async';
  let imgUrl = '', imgOk = false;
  img.onload = () => { imgOk = true; drawNow(); };
  img.onerror = () => { imgOk = false; drawNow(); };

  const live = (v) => v && v.readyState >= 2 && v.videoWidth > 0 && getComputedStyle(v).display !== 'none';
  // What's showing in the cover's spot now.
  function source() {
    if (cov.classList.contains('ytsync')) { const v = $('lp-ytv'); if (live(v)) return v; }
    if (cov.classList.contains('video')) { const v = cov.querySelector('.lp-media.active'); if (live(v)) return v; }
    if (cov.classList.contains('loop')) { const v = $('lp-loop'); if (v && v.readyState >= 2 && v.videoWidth) return v; }
    const m = /url\(["']?(.*?)["']?\)/.exec(cov.style.backgroundImage || getComputedStyle(cov).backgroundImage || '');
    const u = m ? m[1] : '';
    if (u !== imgUrl) { imgUrl = u; imgOk = false; if (u) img.src = u; else img.removeAttribute('src'); }
    return u && imgOk ? img : null;
  }
  const on = () => level !== 'off' && !root.classList.contains('perf-mode') && document.body.classList.contains('mode-player');

  // Nabbit's look (look.js): the glow thins out in dots on the 2 px grid instead of fading. The same colours,
  // blurred at a quarter of the size, then each cell on or off.
  const dots = document.createElement('canvas'), dg = dots.getContext('2d'), soft = document.createElement('canvas'), sg = soft.getContext('2d', { willReadFrequently: true });
  dots.className = 'k-glow'; box.append(dots);
  function dither(yes) {
    const L = window.NabbitLook, use = !!(L && L.on);
    cv.classList.toggle('k-off', use); dots.classList.toggle('on', use && yes); if (!use || !yes) return;
    const W = Math.ceil(box.clientWidth / 2), H = Math.ceil(box.clientHeight / 2); if (!W || !H) return;
    if (dots.width !== W || dots.height !== H) { dots.width = W; dots.height = H; soft.width = Math.ceil(W / 4); soft.height = Math.ceil(H / 4); }
    const w = soft.width, h = soft.height, k = 8, x = parseFloat(cv.style.left) / k, y = parseFloat(cv.style.top) / k, cw = parseFloat(cv.style.width) / k, ch = parseFloat(cv.style.height) / k;
    sg.clearRect(0, 0, w, h); sg.filter = 'blur(6px) saturate(1.6)'; sg.drawImage(cv, x - cw * 0.09, y - ch * 0.09, cw * 1.18, ch * 1.18); sg.filter = 'none';
    dg.clearRect(0, 0, W, H); dg.imageSmoothingQuality = 'high'; dg.drawImage(soft, 0, 0, W, H);
    const im = dg.getImageData(0, 0, W, H), d = im.data; // (its colours are kept, only how much of it shows is dithered)
    for (let j = 0, i = 3; j < H; j++) for (let n = 0; n < W; n++, i += 4) d[i] = d[i] / 255 * 0.8 > L.at(n, j) ? 255 : 0;
    dg.putImageData(im, 0, 0); dots.dataset.level = level;
  }
  let shown = false;
  function place() {
    const w = cov.offsetWidth, h = cov.offsetHeight;
    if (!w || !h) return false;
    const a = cov.getBoundingClientRect(), b = box.getBoundingClientRect();
    cv.style.left = `${a.left - b.left}px`;
    cv.style.top = `${a.top - b.top + scrolled()}px`; // (as if not scrolled: CSS moves it with the panel, --loop-y)
    cv.style.width = `${w}px`;
    cv.style.height = `${h}px`;
    const cw = 48, ch = Math.max(8, Math.round(48 * h / w));
    if (cv.width !== cw || cv.height !== ch) { cv.width = cw; cv.height = ch; }
    return true;
  }
  // The canvas loop: its bottom edge carried on below it, blurred and fading into the panel, so the loop
  // runs out into the panel instead of stopping at a line.
  const loopBg = document.querySelector('#lp-now .lp-loopbg');
  // How far the panel is scrolled, as the loop's own move shows it (player-mode.js scrollLoop: --loop-y).
  const scrolled = () => -(parseFloat((now || body).style.getPropertyValue('--loop-y')) || 0);
  function placeLoop(v) {
    const a = loopBg && loopBg.getBoundingClientRect(), b = box.getBoundingClientRect();
    if (!a || !a.width || !a.height) return null;
    const H = 220;
    cv.style.left = '0px';
    cv.style.width = `${b.width}px`;
    cv.style.top = `${a.bottom - b.top - 110 + scrolled()}px`;
    cv.style.height = `${H}px`;
    if (cv.width !== 48 || cv.height !== 24) { cv.width = 48; cv.height = 24; }
    // The part of the video on screen (zoomed to fill, cropped at the sides): its bottom quarter.
    const vw = v.videoWidth, vh = v.videoHeight, k = Math.max(a.width / vw, a.height / vh);
    const sw = a.width / k, shv = a.height / k;
    const sx = (vw - sw) / 2, bottom = (vh + shv) / 2, sh = shv * 0.25;
    return [sx, bottom - sh, sw, sh];
  }
  function drawNow() {
    const s = on() ? source() : null;
    const isLoop = !!s && s === $('lp-loop');
    const crop = isLoop ? placeLoop(s) : null;
    if (!s || (isLoop ? !crop : !place())) { if (shown) { shown = false; cv.classList.remove('on'); dither(false); } return null; }
    try {
      ctx.clearRect(0, 0, cv.width, cv.height);
      if (crop) ctx.drawImage(s, crop[0], crop[1], crop[2], crop[3], 0, 0, cv.width, cv.height);
      else ctx.drawImage(s, 0, 0, cv.width, cv.height);
    } catch { return null; }
    if (!shown) { shown = true; cv.classList.add('on'); }
    cv.dataset.level = level;
    cv.classList.toggle('loop', s === $('lp-loop'));
    try { dither(true); } catch { /* a picture from a site that doesn't allow reading it: no dots */ dots.classList.remove('on'); cv.classList.remove('k-off'); }
    return s;
  }

  // A video's glow follows it (while it plays and the window is seen); a cover's is drawn when it changes.
  let timer = 0;
  function tick() {
    timer = 0;
    const s = drawNow();
    if (s && s.tagName === 'VIDEO' && !s.paused && !document.hidden) timer = setTimeout(tick, root.classList.contains('lite-fx') ? 1000 : 80);
  }
  const soon = () => { if (timer) clearTimeout(timer); timer = setTimeout(tick, 30); };
  new MutationObserver(soon).observe(cov, { attributes: true, attributeFilter: ['class', 'style'] });
  new MutationObserver(soon).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  new MutationObserver(soon).observe(root, { attributes: true, attributeFilter: ['class'] });
  new ResizeObserver(soon).observe(cov);
  for (const v of [$('lp-ytv'), $('lp-loop'), ...cov.querySelectorAll('.lp-media')]) {
    if (!v) continue;
    for (const ev of ['play', 'playing', 'loadeddata', 'seeked', 'pause']) v.addEventListener(ev, soon);
  }
  document.addEventListener('visibilitychange', soon);
  if (window.NabbitLook) window.NabbitLook.onTheme(soon);
  soon();

  // ---------- Settings → Appearance ----------
  const sel = $('st-glow');
  if (sel) {
    sel.value = level;
    sel.addEventListener('change', () => { level = sel.value in LEVELS ? sel.value : 'soft'; try { localStorage.setItem('nabbit.glow', level); } catch { /* this time */ } soon(); });
  }
  window.Glow = { get level() { return level; }, refresh: soon };
})();
