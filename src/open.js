// The small window (open.html): one file opened with Nabbit from Windows, playing. lib/system/open-window.js
// opens the files, reads them and sizes the window; this plays them and shows what they are.
(() => {
  const $ = (id) => document.getElementById(id), body = document.body, root = document.documentElement, media = $('lp-video'), api = window.api;
  const store = { get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, v); } catch { /* not kept */ } } };
  const clock = (s) => { s = Math.max(0, Math.floor(s || 0)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };
  const extOf = (f) => (/\.([^.\\/]+)$/.exec(f) || ['', ''])[1].toLowerCase();
  // Songs the player reads as they are; the rest (WMA, APE, AIFF, ALAC …) are converted as they play.
  const AS_IS = ['mp3', 'flac', 'm4a', 'm4b', 'aac', 'wav', 'ogg', 'oga', 'opus'];

  // cur: { seq, kind, file, info (video-player.js), id, a (sound track), tried, mode, ms, cues, sub }
  let cur = null, wave = null, loop = store.get('loop', '0') === '1', drag = false, gone = 0;
  const dur = () => (cur && ((cur.info && cur.info.duration) || (cur.track && cur.track.duration))) || (Number.isFinite(media.duration) ? media.duration : 0);
  const clean = (e) => String((e && e.message) || e).replace(/^Error invoking remote method '[^']*': (Error: )?/, '');

  // ---------- Playing ----------
  const mse = (t) => { try { return MediaSource.isTypeSupported(t); } catch { return false; } };
  api.vpCaps({ hevc: mse('video/mp4; codecs="hvc1.1.6.L93.B0"'), av1: mse('video/mp4; codecs="av01.0.05M.08"') }).catch(() => {});
  const busy = (t) => { $('busy').textContent = t || ''; $('busy').hidden = !t; };
  const start = () => { media.play().catch(() => {}); };
  function drop() {
    const c = cur;
    if (c && c.ms) { c.ms.gen++; for (const b of c.ms.bufs) if (b.ctrl) b.ctrl.abort(); c.ms = null; }
    if (c && c.id && c.mode && c.mode !== 'direct') api.vpStop(c.id).catch(() => {});
    if (media.src.startsWith('blob:')) URL.revokeObjectURL(media.src);
  }
  function letGo() { drop(); media.pause(); media.removeAttribute('src'); media.load(); } // (the file is free: to move, rename, delete)
  // As it is, from the file.
  function direct(T) {
    cur.mode = 'direct';
    media.src = cur.web;
    if (T > 0) media.currentTime = T;
  }
  // Read by ffmpeg as it plays (repacked, or converted): the picture and the sound each in a buffer of
  // their own, placed at the time in the file they start at (as src/video-player.js).
  async function source(T, play) {
    const c = cur, still = () => c === cur;
    try {
      if (!c.id) { const r = await api.vpOpen(c.file); if (!still()) return; c.id = r.id; c.info = r.info; const d = r.info.audio.findIndex((x) => x.def); c.a = d > 0 ? d : 0; opened(); }
      const s = await api.vpSrc(c.id, T, c.a, c.tried.includes('remux') ? 'transcode' : c.tried.includes('direct') ? 'remux' : null);
      if (!still()) return;
      drop();
      if (s.mode === 'direct') { direct(T); if (play) start(); return; }
      c.mode = s.mode;
      const ms = new MediaSource();
      media.src = URL.createObjectURL(ms);
      await new Promise((r) => ms.addEventListener('sourceopen', r, { once: true }));
      if (!still()) return;
      const bufs = [];
      try {
        ms.duration = dur() || Infinity;
        for (const t of s.tracks) { const sb = ms.addSourceBuffer(mse(t.mime) ? t.mime : t.mime.replace(/avc1\.[0-9A-F]+/i, 'avc1.640033')); bufs.push({ kind: t.kind, sb, ctrl: null }); }
      } catch { nextWay(); return; }
      c.ms = { ms, bufs, gen: 0 };
      feedAll(c, s.tracks);
      if (T > 0) media.currentTime = T;
      if (play) start();
    } catch (e) { if (still()) fail(clean(e)); }
  }
  const idle = (sb) => (sb.updating ? new Promise((r) => sb.addEventListener('updateend', r, { once: true })) : Promise.resolve());
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  function feedAll(c, tracks) {
    const m = c.ms, gen = ++m.gen;
    let left = tracks.length;
    for (const t of tracks) {
      const b = m.bufs.find((x) => x.kind === t.kind);
      feed(c, m, b, gen, t).then((ended) => { if (ended && --left === 0 && gen === m.gen && m.ms.readyState === 'open') { try { m.ms.endOfStream(); } catch { /* fine */ } } });
    }
  }
  const ahead = (sb) => { const t = media.currentTime, r = sb.buffered; for (let i = 0; i < r.length; i++) if (t >= r.start(i) - 1 && t <= r.end(i)) return r.end(i) - t; return 0; };
  async function feed(c, m, b, gen, t) {
    const live = () => gen === m.gen && c === cur && c.ms === m, ctrl = b.ctrl = new AbortController();
    try {
      await idle(b.sb);
      if (!live()) return false;
      b.sb.timestampOffset = t.offset;
      const rd = (await fetch(t.url, { signal: ctrl.signal })).body.getReader();
      for (;;) {
        const { value, done } = await rd.read();
        if (!live()) return false;
        if (done) { await idle(b.sb); return live(); }
        while (live() && ahead(b.sb) > 90) await sleep(300);
        for (let tries = 0; live() && tries < 4; tries++) {
          await idle(b.sb);
          try { b.sb.appendBuffer(value); await idle(b.sb); break; } catch (e) {
            if (e.name !== 'QuotaExceededError') throw e;
            const now = media.currentTime, r = b.sb.buffered; // (full: what's well behind let go)
            if (r.length && now - r.start(0) > 20) { b.sb.remove(r.start(0), now - 15); await idle(b.sb); } else await sleep(500);
          }
        }
      }
    } catch (e) { if (e.name !== 'AbortError' && live()) api.log(`feed: ${clean(e)}`); return false; }
  }
  const loaded = (T) => { const b = media.buffered; for (let i = 0; i < b.length; i++) if (T >= b.start(i) && T <= b.end(i) - 0.2) return true; return false; };
  let jump = 0;
  async function seek(T) {
    const c = cur;
    if (!c || body.classList.contains('bad')) return;
    T = Math.max(0, Math.min(T, Math.max(0, dur() - 0.1)));
    const m = c.ms, my = ++jump;
    media.currentTime = T;
    paint(T);
    if (!m || loaded(T)) return;
    await sleep(100); // (the last of quick ones)
    if (my !== jump || c.ms !== m) return;
    try {
      const s = await api.vpSrc(c.id, T, c.a, c.mode);
      if (my !== jump || c.ms !== m || !s.tracks) return;
      m.gen++;
      for (const b of m.bufs) { if (b.ctrl) b.ctrl.abort(); await idle(b.sb); try { if (m.ms.readyState === 'open') b.sb.abort(); b.sb.remove(0, Infinity); await idle(b.sb); } catch { /* fine */ } }
      if (my !== jump || c.ms !== m) return;
      feedAll(c, s.tracks);
      media.currentTime = T;
    } catch (e) { if (c === cur) fail(clean(e)); }
  }
  function nextWay() {
    const c = cur, T = media.currentTime || 0;
    if (!c || body.classList.contains('bad')) return;
    if (c.mode && !c.tried.includes(c.mode)) c.tried.push(c.mode);
    if (c.tried.includes('transcode')) { fail('Nabbit can\'t play this file.'); return; }
    source(T, true);
  }
  media.addEventListener('error', () => { if (cur && cur.mode && media.getAttribute('src')) { api.log(`${cur.mode}: ${media.error ? `${media.error.code} ${media.error.message}` : '?'}`); nextWay(); } });
  function fail(text) {
    busy(null);
    body.classList.add('bad');
    api.played('', text);
    if (cur.kind === 'video') busy(text); else { $('artist').textContent = ''; $('more').textContent = text; }
  }
  const toggle = () => { if (!cur || body.classList.contains('bad')) return; if (media.paused || media.ended) { if (media.ended) seek(0); start(); } else media.pause(); };
  const move = (by) => { if (cur && cur.list[cur.at + by]) api.go(cur.at + by); };
  // (mode: empty while a new file is being looked at. What the one before still says isn't about this one)
  media.addEventListener('ended', () => { if (!cur || !cur.mode) return; if (loop) { seek(0); start(); } else move(1); });
  for (const ev of ['play', 'pause', 'ended']) media.addEventListener(ev, () => { const on = !media.paused && !media.ended; body.classList.toggle('playing', on); $('play').setAttribute('aria-label', on ? 'Pause' : 'Play'); wake(); tick(); });
  media.addEventListener('playing', () => busy(null));
  media.addEventListener('timeupdate', () => { if (cur && cur.mode && !cur.told && media.currentTime > 0.3) { cur.told = true; api.played(cur.mode); } });
  media.addEventListener('waiting', () => { if (cur && cur.kind === 'video' && cur.mode !== 'direct') busy(cur.mode === 'transcode' ? 'Converting as it plays…' : 'Loading…'); });
  media.addEventListener('durationchange', () => paint());
  media.addEventListener('seeked', () => paint());

  // ---------- What's open ----------
  function standIn(name) { const h = [...name].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7), box = $('cover'); box.style.setProperty('--hue', String(h % 360)); box.dataset.art = String(Math.floor(h / 360) % 10); box.style.backgroundImage = ''; }
  function facts(box, rows) { box.textContent = ''; for (const [k, v] of rows) if (v) { const t = document.createElement('dt'), d = document.createElement('dd'); t.textContent = k; d.textContent = v; d.title = v; box.append(t, d); } }
  const size = (n) => (n >= 1073741824 ? `${(n / 1073741824).toFixed(2)} GB` : n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
  const chan = (n) => (n === 1 ? 'mono' : n === 2 ? 'stereo' : n === 6 ? '5.1' : n === 8 ? '7.1' : n ? `${n} channels` : '');
  function paintSong(t) {
    const name = cur.name.replace(/\.[^.]+$/, ''), title = (t && t.title) || name;
    $('title').textContent = title;
    $('title').classList.toggle('long', title.length > 38);
    $('artist').textContent = t ? t.artist || 'No artist in this file' : '\u00a0';
    $('more').textContent = t ? [t.album, t.year, t.duration ? clock(t.duration) : '', t.genre].filter(Boolean).join(' · ') : '\u00a0';
    facts($('facts').querySelector('dl'), [['Format', t ? [t.codec, t.rate ? `${+(t.rate / 1000).toFixed(1)} kHz` : '', t.bits ? `${t.bits}-bit` : '', t.kbps ? `${t.kbps.toLocaleString()} kbps` : '', chan(t.channels), t.size ? size(t.size) : ''].filter(Boolean).join(' · ') : '…'], ['Folder', cur.folder]]);
    standInFor = (t && t.album) || title;
    if (!cur.cover) standIn(standInFor);
    $('edit').disabled = !t;
  }
  let standInFor = '';
  function paintList() {
    const n = cur.list.length;
    body.classList.toggle('many', n > 1);
    $('files').hidden = n < 2 || cur.kind !== 'audio';
    $('facts').hidden = false;
    $('prev').disabled = cur.at === 0; $('next').disabled = cur.at >= n - 1;
    $('count').textContent = `${cur.at + 1} of ${n}`;
    if (n < 2) return;
    $('files').querySelector('h2').textContent = `${cur.at + 1} of ${n} files you opened`;
    const ol = $('files').querySelector('ol');
    ol.textContent = '';
    cur.list.forEach((f, i) => {
      const li = document.createElement('li'), b = document.createElement('button'), s = document.createElement('span'), t = document.createElement('b');
      b.type = 'button'; s.textContent = i + 1; t.textContent = f.name.replace(/\.[^.]+$/, '');
      if (i === cur.at) b.setAttribute('aria-current', 'true');
      b.onclick = () => { if (i !== cur.at) api.go(i); };
      b.append(s, t); li.append(b); ol.append(li);
      if (i === cur.at) requestAnimationFrame(() => li.scrollIntoView({ block: 'nearest' }));
    });
  }
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  api.onOpen((p) => {
    drop(); media.pause();
    const was = body.dataset.kind;
    closeMenu(); $('tags').hidden = true;
    cur = { ...p, web: p.url, id: null, info: null, a: 0, tried: [], mode: '', ms: null, cues: [], sub: '' };
    wave = null; gone = 0; drag = false; // (a bar held as another file opened: let go)
    if (window.nabbitClassic) window.nabbitClassic(!!p.classic);
    if (p.accent) { const [r, g, b] = hex(p.accent); root.style.setProperty('--red', p.accent); root.style.setProperty('--tint', p.accent === '#ebebe6' ? 'var(--text)' : p.accent); root.style.setProperty('--on-red', 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.18 ? '#0c0c0c' : '#fff'); } else { root.style.removeProperty('--red'); root.style.removeProperty('--tint'); root.style.removeProperty('--on-red'); }
    body.dataset.kind = p.kind;
    if (p.kind === 'video') { root.dataset.film = ''; if (side === 'lyr') setSide(''); } else { delete root.dataset.film; if (was === 'video' && side) setSide(''); }
    applyRate();
    setLyrics(p.lyrics);
    body.classList.remove('bad');
    busy(null);
    $('cues').textContent = '';
    $('file').textContent = p.name;
    document.title = `${p.name} · Nabbit`;
    paintList();
    colours();
    if (p.kind === 'audio') { paintSong(p.track); setCover(p.cover); }
    paint(0);
    if (p.bad) { letGo(); fail(p.bad); } else if (p.kind === 'audio' && AS_IS.includes(extOf(p.name))) { direct(0); start(); } else source(0, true);
    wake();
    api.shown(p.seq);
  });
  const mine = (v) => cur && v.seq === cur.seq;
  api.onInfo((v) => { if (!mine(v)) return; if (v.bad && !media.duration) { fail(v.bad); return; } cur.track = v.track; paintSong(v.track); setLyrics(v.lyrics); paint(); });
  function setCover(url) { cur.cover = url || null; if (url) $('cover').style.backgroundImage = `url("${url}")`; }
  api.onCover((v) => { if (mine(v)) setCover(v.url); });
  api.onWave((v) => { if (mine(v)) { wave = v; gone = -1; paint(); } });
  api.onList((v) => { if (cur) { cur.list = v.list; cur.at = v.at; paintList(); } });
  api.onStop(() => { letGo(); cur = null; wave = null; const live = body.classList.contains('live'); setSide('', false); rateMode = 'speed'; pct = 0; semis = 0; applyRate(); setLyrics(null); body.className = live ? 'live' : ''; $('cues').textContent = ''; $('title').textContent = ''; });
  api.onFrame((v) => { body.classList.toggle('max', v.max && !v.full); body.classList.toggle('fs', v.full); $('max').setAttribute('aria-label', v.max ? 'Restore' : 'Maximize'); wake(); });

  // ---------- Where it is: the waveform (a song), the line (a video) ----------
  const canvas = $('wave'), g = canvas.getContext('2d');
  let ink = { on: '#ff2a1f', rest: '#5a5a56' };
  function colours() { const s = getComputedStyle(body); ink = { on: s.getPropertyValue('--red').trim(), rest: s.getPropertyValue('--rest').trim() }; gone = -1; }
  function drawWave(T) {
    const w = canvas.clientWidth, h = canvas.clientHeight, r = devicePixelRatio || 1;
    if (!w) return;
    const x = dur() ? Math.round((T / dur()) * w * r) : 0;
    if (x === gone && canvas.width === Math.round(w * r)) return; // (nothing moved)
    gone = x;
    if (canvas.width !== Math.round(w * r) || canvas.height !== Math.round(h * r)) { canvas.width = Math.round(w * r); canvas.height = Math.round(h * r); }
    g.clearRect(0, 0, canvas.width, canvas.height);
    const step = 6 * r, wide = 3 * r, n = Math.floor((canvas.width + step - wide) / step), v = wave && wave.v, top = v ? Math.max(0.02, ...v) : 1;
    for (let i = 0; i < n; i++) {
      let p = 0;
      if (v) { const a = Math.floor((i / n) * v.length), z = Math.max(a + 1, Math.floor(((i + 1) / n) * v.length)); for (let k = a; k < z; k++) p += v[k]; p /= z - a; }
      const tall = Math.max(3 * r, (p / top) * canvas.height), at = i * step;
      const y = (canvas.height - tall) / 2, on = Math.max(0, Math.min(wide, x - at));
      if (on < wide) { g.fillStyle = ink.rest; g.fillRect(at + on, y, wide - on, tall); }
      if (on > 0) { g.fillStyle = ink.on; g.fillRect(at, y, on, tall); }
    }
  }
  let saidNow = '', saidAll = '';
  function paint(T = drag ? ($('seek').value / 1000) * dur() : media.currentTime || 0) {
    const d = dur(), now = clock(T), all = d ? clock(d) : '', film = cur && cur.kind === 'video';
    if (now !== saidNow) { saidNow = now; for (const e of document.querySelectorAll('.now')) e.textContent = now; $('seek').setAttribute('aria-valuetext', `${now} of ${all}`); }
    if (all !== saidAll || film !== paint.film) { saidAll = all; paint.film = film; document.querySelector('#times .all').textContent = all; document.querySelector('#clock .all').textContent = all && `/ ${all}`; }
    if (!drag) $('seek').value = d ? (T / d) * 1000 : 0;
    if (film) $('line').firstElementChild.style.width = `${d ? Math.min(100, (T / d) * 100) : 0}%`; else drawWave(T);
    if (film) paintCue(T); else paintLine(T);
  }
  let going = 0;
  function tick() { cancelAnimationFrame(going); if (!cur) return; if (!drag) paint(); if (!media.paused) going = requestAnimationFrame(tick); }
  new ResizeObserver(() => { gone = -1; paint(); }).observe($('wave-box'));
  matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => { colours(); paint(); });
  const seekBar = $('seek');
  // Held or dragged, only the bar moves and it plays on; let go, it goes there.
  const held = () => (seekBar.value / 1000) * dur();
  const dropped = () => { if (!drag) return; drag = false; seek(held()); tick(); };
  seekBar.addEventListener('input', () => { drag = true; paint(held()); });
  seekBar.addEventListener('change', dropped);
  for (const ev of ['pointerup', 'pointercancel']) seekBar.addEventListener(ev, () => setTimeout(dropped)); // (dragged back to where it began: no change is told)
  seekBar.addEventListener('keydown', (e) => { if (/^(Arrow|Page|Home|End)/.test(e.key)) e.preventDefault(); }); // (the keys below)
  $('wave-box').addEventListener('pointermove', (e) => {
    const b = $('wave-box').getBoundingClientRect(), k = Math.max(0, Math.min(1, (e.clientX - b.left) / b.width));
    $('hint').hidden = !dur(); $('hint').textContent = clock(k * dur()); $('hint').style.left = `${Math.max(24, Math.min(b.width - 24, k * b.width))}px`;
  });
  $('wave-box').addEventListener('pointerleave', () => { $('hint').hidden = true; });

  // ---------- Volume, loop, on top (kept) ----------
  let vol = Math.max(0, Math.min(1, Number(store.get('vol', '0.8')) || 0)), muted = store.get('muted', '0') === '1';
  // (once the sound goes through the effects the volume comes after them, so the meter shows what you hear)
  function applyVol() {
    if (window.PlayerFx && window.PlayerFx.output(muted ? 0 : vol) && body.classList.contains('live')) { media.volume = 1; media.muted = false; } else { media.volume = vol; media.muted = muted; }
  }
  function setVol(v, m = false) {
    vol = Math.max(0, Math.min(1, v)); muted = m;
    applyVol();
    $('vol').value = muted ? 0 : Math.round(vol * 100);
    body.classList.toggle('muted', muted || !vol); $('mute').setAttribute('aria-label', muted ? 'Unmute' : 'Mute');
    store.set('vol', vol); store.set('muted', muted ? '1' : '0');
  }
  const mute = () => setVol(vol || 0.5, !muted && vol > 0);
  $('vol').addEventListener('input', () => setVol($('vol').value / 100));
  $('mute').onclick = mute;
  addEventListener('wheel', (e) => { if (e.ctrlKey || e.target.closest('.menu, #files, #tags, #speed, #lyr, .lp-fxpop')) return; setVol((muted ? 0 : vol) + (e.deltaY < 0 ? 0.05 : -0.05)); wake(); }, { passive: true });
  const setLoop = (on) => { loop = on; $('loop').setAttribute('aria-pressed', String(on)); store.set('loop', on ? '1' : '0'); };
  $('loop').onclick = () => setLoop(!loop);
  const setPin = (on) => { $('pin').setAttribute('aria-pressed', String(on)); store.set('pin', on ? '1' : '0'); api.frame('pin', on); };
  $('pin').onclick = () => setPin($('pin').getAttribute('aria-pressed') !== 'true');
  setVol(vol, muted); setLoop(loop); if (store.get('pin', '0') === '1') setPin(true);

  // ---------- The sound's own things: the meter, the oscilloscope, effects ----------
  // The app's (player-fx.js), here without plugins. Read only once something is playing, so nothing waits for it.
  window.NabbitFxHost = { vst: false, dock: true, onToggle: (open) => { if (open) setSide('fx'); else if (side === 'fx') setSide(''); } };
  let gotSound = null;
  function getSound() {
    if (!gotSound) gotSound = new Promise((ok) => {
      window.PlayerMedia = { reroute() { body.classList.add('live'); applyVol(); api.live(); ok(true); } }; // (called when the sound goes through)
      const css = document.createElement('link');
      css.rel = 'stylesheet'; css.href = 'open-fx.css';
      document.head.append(css);
      const files = ['ranges.js', '../lib/audio/mastering.js', '../lib/audio/fx-more.js', 'eq-editor.js', 'eq-presets.js', 'limiter-dsp.js', 'player-fx.js'];
      for (const f of files) {
        const el = document.createElement('script');
        el.src = f; el.async = false; // (in this order)
        el.onerror = () => { api.log(`Couldn't read ${f}`); ok(false); };
        if (f === 'player-fx.js') el.onload = () => { if (window.PlayerFx) window.PlayerFx.output(muted ? 0 : vol); setTimeout(() => ok(false), 8000); };
        document.body.append(el);
      }
    });
    return gotSound;
  }
  media.addEventListener('playing', () => { if (!gotSound) setTimeout(getSound, 200); });
  $('lp-fx').addEventListener('click', () => { if (!window.PlayerFx) getSound().then(() => { if (window.PlayerFx) window.PlayerFx.openPanel(); }); }); // (after that, its own)

  // ---------- Beside the song: the lyrics, or the effects ----------
  let side = '', words = null, line = -1, readAt = 0;
  function setSide(to, tell = true) {
    if (to === side) return;
    const was = side;
    side = to;
    if (was === 'fx' && window.PlayerFx) window.PlayerFx.closePanel();
    $('lyr').hidden = to !== 'lyr';
    $('lyr-b').setAttribute('aria-pressed', String(to === 'lyr'));
    body.classList.toggle('side', !!to);
    if (tell && cur && cur.kind === 'audio') api.frame('side', !!to);
    gone = -1;
    if (to === 'lyr') { line = -1; paintLine(media.currentTime || 0, true); }
    wake();
  }
  // l: { lines } (timed), { text }, null (none in the file), undefined (not read yet)
  function setLyrics(l) {
    const box = $('lyr'), b = $('lyr-b');
    words = l || null; line = -1; readAt = 0;
    box.textContent = ''; box.scrollTop = 0;
    box.classList.toggle('plain', !!(l && l.text));
    b.disabled = !l; b.title = l ? 'Lyrics (Y)' : l === null ? 'No lyrics in this file' : 'Lyrics';
    if (l && l.text) box.textContent = l.text;
    if (l && l.lines) for (const x of l.lines) { const p = document.createElement('button'); p.type = 'button'; p.tabIndex = -1; p.textContent = x.text || '♪'; p.onclick = () => { readAt = 0; seek(x.t); }; box.append(p); }
    if (l === undefined || !cur || cur.kind !== 'audio') return;
    // (open before: open again for the next song that has them)
    if (l && !side && store.get('lyr', '0') === '1') setSide('lyr'); else if (!l && side === 'lyr') setSide('');
    if (l && side === 'lyr') paintLine(media.currentTime || 0, true);
  }
  function paintLine(T, now) {
    if (side !== 'lyr' || !words || !words.lines) return;
    let i = -1;
    while (i + 1 < words.lines.length && words.lines[i + 1].t <= T + 0.05) i++;
    if (i === line && !now) return;
    const box = $('lyr'), all = box.children;
    if (all[line]) all[line].classList.remove('sung');
    line = i;
    const el = all[Math.max(0, i)];
    if (i >= 0 && el) el.classList.add('sung');
    // (not while you're reading further along)
    if (el && performance.now() - readAt > 4000) box.scrollTo({ top: el.offsetTop - box.clientHeight / 2 + el.offsetHeight / 2, behavior: now || matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }
  $('lyr').addEventListener('wheel', () => { readAt = performance.now(); }, { passive: true });
  const lyrics = () => { if ($('lyr-b').disabled) return; const on = side !== 'lyr'; store.set('lyr', on ? '1' : '0'); setSide(on ? 'lyr' : ''); };
  $('lyr-b').onclick = lyrics;

  // ---------- Speed (like a record), stretch (the pitch kept), pitch (the speed kept) ----------
  // One slider, as in the app: click its name or right-click to go to the next. Back to 100 % when the window closes.
  let rateMode = 'speed', pitchView = false, pct = 0, semis = 0, pitched = false;
  const semi = (n) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${+Math.abs(n).toFixed(1)}`;
  function applyRate(ended = true) {
    const r = Math.max(0.5, Math.min(2, 1 + pct / 100));
    media.preservesPitch = rateMode === 'stretch' || r === 1;
    media.defaultPlaybackRate = r; // (kept for the next file)
    media.playbackRate = r;
    applyPitch(ended);
    paintRate();
  }
  function applyPitch(ended) {
    if (!semis && !pitched) return;
    getSound().then((ok) => {
      if (!ok) return;
      // (at 0 it's taken out again once the slider is let go, not as it crosses)
      const on = !!semis || (pitched && !ended);
      window.PlayerFx.pitch(media, on ? 2 ** (semis / 12) : null, { dip: !media.paused });
      pitched = on;
    });
  }
  function paintRate() {
    const el = $('rate'), name = pitchView ? 'Pitch' : rateMode === 'stretch' ? 'Stretch' : 'Speed', lo = pitchView ? -12 : -50, hi = pitchView ? 12 : 100, v = pitchView ? semis : pct;
    el.min = lo; el.max = hi; el.value = v;
    el.setAttribute('aria-label', name); el.setAttribute('aria-valuetext', pitchView ? `${semi(v)} semitones` : `${Math.round(100 + v)}%`);
    const at = (x) => `calc(4px + (100% - 8px) * ${(x - lo) / (hi - lo)})`;
    el.style.setProperty('--a', at(Math.min(0, v))); el.style.setProperty('--b', at(Math.max(0, v)));
    $('speed-mode').textContent = name;
    $('speed-mode').title = `${{ Speed: 'Speed: like a record, faster is higher', Stretch: 'Stretch: faster or slower, the pitch kept', Pitch: 'Pitch: higher or lower, the speed kept' }[name]}. Click for ${{ Speed: 'Stretch', Stretch: 'Pitch', Pitch: 'Speed' }[name]}`;
    el.title = 'Scroll: one semitone. Double-click: back to normal';
    const other = pitchView ? (pct ? ` · ${Math.round(100 + pct)}%` : '') : semis ? ` · ${semi(semis)}` : '';
    $('rate-v').textContent = (pitchView ? `${semi(semis)} st` : `${+(100 + pct).toFixed(1)}%`) + other;
    $('speed-b').setAttribute('aria-pressed', String(!!(pct || semis)));
  }
  const nextRate = () => { if (pitchView) { pitchView = false; rateMode = 'speed'; } else if (rateMode === 'speed') rateMode = 'stretch'; else pitchView = true; applyRate(); };
  $('speed-mode').onclick = nextRate;
  $('speed').addEventListener('contextmenu', (e) => { e.preventDefault(); nextRate(); });
  const setRate = (v, ended) => { if (pitchView) semis = Math.max(-12, Math.min(12, v)); else pct = Math.max(-50, Math.min(100, v)); applyRate(ended); };
  $('rate').addEventListener('input', () => setRate(Number($('rate').value), false));
  $('rate').addEventListener('change', () => setRate(Number($('rate').value), true));
  $('rate').addEventListener('dblclick', () => setRate(0, true));
  $('speed').addEventListener('wheel', (e) => {
    e.preventDefault();
    const now = pitchView ? semis : 12 * Math.log2(1 + pct / 100), to = e.deltaY < 0 ? Math.floor(now + 0.03) + 1 : Math.ceil(now - 0.03) - 1;
    setRate(pitchView ? to : (2 ** (to / 12) - 1) * 100, true);
  }, { passive: false });
  const speedHome = $('speed').nextElementSibling;
  $('speed-b').onclick = () => openMenu($('speed-b'), (el) => el.append($('speed')), 'dialog');

  // ---------- Menus ----------
  let menu = null;
  function closeMenu(back) { if (!menu) return; if (menu.el.contains($('speed'))) speedHome.before($('speed')); menu.el.remove(); menu.btn.setAttribute('aria-expanded', 'false'); if (back) menu.btn.focus(); menu = null; }
  function openMenu(btn, fill, role = 'menu') {
    const same = menu && menu.btn === btn;
    closeMenu();
    if (same) return;
    const el = document.createElement('div');
    el.className = 'menu'; el.setAttribute('role', role);
    fill(el);
    btn.after(el); btn.setAttribute('aria-expanded', 'true');
    menu = { btn, el };
    const first = el.querySelector('button');
    if (first) first.focus({ focusVisible: false });
  }
  const item = (el, text, fn, on) => { const b = document.createElement('button'); b.type = 'button'; b.setAttribute('role', on == null ? 'menuitem' : 'menuitemradio'); if (on != null) b.setAttribute('aria-checked', String(on)); b.textContent = text; b.onclick = () => { closeMenu(); fn(); }; el.append(b); };
  const head = (el, text) => { const h = document.createElement('h3'); h.textContent = text; el.append(h); };
  const hand = (what) => { media.pause(); api.act(what); };
  $('open-in').onclick = () => openMenu($('open-in'), (el) => { item(el, 'Play it there', () => hand('play')); item(el, 'Play next', () => api.act('next')); item(el, 'Add to queue', () => api.act('queue')); item(el, 'Trim…', () => hand('trim')); item(el, 'Convert…', () => hand('convert')); });
  $('open-in2').onclick = () => openMenu($('open-in2'), (el) => { item(el, 'Watch it there', () => hand('play')); item(el, 'Trim…', () => hand('trim')); item(el, 'Compress…', () => hand('compress')); item(el, 'Convert…', () => hand('convert')); item(el, 'Show in folder', () => api.act('folder')); });
  $('folder-btn').onclick = () => api.act('folder');
  const track = (t, i, what) => [t.lang, t.title].filter(Boolean).join(' · ') || `${what} ${i + 1}`;
  $('subs').onclick = () => openMenu($('subs'), (el) => {
    const f = cur && cur.info;
    if (!f) return;
    head(el, 'Subtitles');
    item(el, 'Off', () => setSub('', null), !cur.sub);
    f.subs.forEach((t, i) => { if (!t.picture) item(el, track(t, i, 'Subtitles'), () => setSub(`n${t.n}`, { n: t.n }), cur.sub === `n${t.n}`); });
    (f.external || []).forEach((t) => item(el, t.file.split(/[\\/]/).pop(), () => setSub(`f${t.n}`, { file: t.file }), cur.sub === `f${t.n}`));
    if (f.audio.length > 1) { head(el, 'Sound track'); f.audio.forEach((t, i) => item(el, `${track(t, i, 'Track')}${chan(t.ch) ? `, ${chan(t.ch)}` : ''}`, () => { if (cur.a === i) return; cur.a = i; cur.tried = cur.tried.filter((x) => x !== 'direct'); source(media.currentTime || 0, !media.paused); }, cur.a === i)); }
  });
  const about = () => openMenu($('about'), (el) => {
    const f = cur && cur.info, dl = document.createElement('dl');
    if (!f) return;
    const v = f.video, a = f.audio[cur.a];
    facts(dl, [['Name', cur.name], ['Folder', cur.folder], ['Picture', v ? [`${v.width} × ${v.height}`, v.fps ? `${+v.fps.toFixed(2)} fps` : '', v.codec.toUpperCase()].filter(Boolean).join(' · ') : ''], ['Sound', a ? [a.codec.toUpperCase(), chan(a.ch), a.lang].filter(Boolean).join(' · ') : 'None'], ['Length', clock(f.duration)], ['Size', f.size ? size(f.size) : '']]);
    el.append(dl);
  }, 'dialog');
  $('about').onclick = about;
  addEventListener('pointerdown', (e) => { if (menu && !menu.el.contains(e.target) && !menu.btn.contains(e.target)) closeMenu(); }, true);

  // ---------- Subtitles ----------
  function opened() { // (what's in the video is known)
    const d = cur.info.subs.find((x) => (x.def || x.forced) && !x.picture);
    if (d && cur.kind === 'video') setSub(`n${d.n}`, { n: d.n });
    if (cur.kind === 'video') paint();
  }
  async function setSub(key, which) {
    const c = cur;
    c.sub = key; c.cues = []; paintCue(media.currentTime);
    if (!which) return;
    try { const cues = await api.vpSubs(c.id, which); if (c === cur && c.sub === key) { c.cues = cues; paintCue(media.currentTime); } } catch (e) { if (c === cur) { c.sub = ''; api.log(clean(e)); } }
  }
  let said = '';
  function paintCue(T) {
    const text = cur && cur.cues.length ? cur.cues.filter((q) => T >= q.start && T < q.end).map((q) => q.text.replace(/<[^>]*>/g, '')).join('\n') : '';
    if (text !== said) { said = text; $('cues').textContent = text; }
  }

  // ---------- Edit details ----------
  const form = $('tags');
  $('edit').onclick = () => { const t = cur && cur.track; if (!t) return; for (const i of form.querySelectorAll('input')) { i.value = t[i.name] || ''; i.dataset.was = i.value; } $('tags-note').textContent = ''; form.hidden = false; form.elements.title.focus(); };
  const closeForm = () => { form.hidden = true; $('edit').focus({ focusVisible: false }); };
  $('tags-no').onclick = closeForm;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const tags = {}, c = cur, T = media.currentTime || 0, on = !media.paused;
    for (const i of form.querySelectorAll('input')) if (i.value !== i.dataset.was) tags[i.name] = i.value.trim();
    if (!Object.keys(tags).length) { closeForm(); return; }
    const save = form.querySelector('[type=submit]');
    save.disabled = true; $('tags-note').textContent = 'Saving…';
    letGo(); // (Windows won't change a file that's open)
    try { const t = await api.saveTags(tags); if (c !== cur) return; if (t) { c.track = t.track; c.web = t.url; paintSong(t.track); } closeForm(); } catch (x) { if (c === cur) $('tags-note').textContent = clean(x); }
    save.disabled = false;
    if (c !== cur) return;
    c.id = null; // (its id goes by when it was changed)
    if (c.mode === 'direct') { direct(T); if (on) start(); } else source(T, on);
  });

  // ---------- The window, the keys ----------
  $('play').onclick = toggle; $('prev').onclick = () => move(-1); $('next').onclick = () => move(1);
  for (const w of ['min', 'max', 'close']) $(w).onclick = () => api.frame(w);
  $('full').onclick = () => api.frame('full');
  // (a click on the picture does nothing: Space or the button pauses)
  $('stage').addEventListener('dblclick', () => api.frame('full'));
  let calm = 0;
  function wake() { body.classList.remove('calm'); clearTimeout(calm); calm = setTimeout(() => { if (cur && !media.paused && !menu && !drag && !side && !document.querySelector('.over:hover')) body.classList.add('calm'); }, 2200); }
  addEventListener('pointermove', (e) => { if (e.movementX || e.movementY) wake(); });
  addEventListener('keydown', (e) => {
    wake();
    if (e.key === 'Escape') { if (menu) closeMenu(true); else if (!form.hidden) closeForm(); else if (side) { if (side === 'lyr') lyrics(); else setSide(''); } else if (body.classList.contains('fs')) api.frame('full', false); return; }
    if (e.ctrlKey && e.key.toLowerCase() === 'w') { api.frame('close'); return; }
    if (e.target.id === 'rate' && /^(Arrow|Home|End|Page)/.test(e.key)) return;
    if (e.target.closest('.lp-fxpop') && e.target.matches('input, select, textarea')) return;
    if (menu && /^Arrow(Up|Down)$/.test(e.key)) { e.preventDefault(); const b = [...menu.el.querySelectorAll('button')], i = b.indexOf(document.activeElement); if (b.length) b[(i + (e.key === 'ArrowDown' ? 1 : -1) + b.length) % b.length].focus(); return; }
    if (!form.hidden || menu || e.ctrlKey || e.altKey || e.metaKey || !cur) return;
    const film = cur.kind === 'video', T = media.currentTime || 0;
    const key = { ' ': toggle, k: toggle, ArrowLeft: () => seek(T - 5), ArrowRight: () => seek(T + 5), j: () => seek(T - 10), ArrowUp: () => setVol((muted ? 0 : vol) + 0.05), ArrowDown: () => setVol((muted ? 0 : vol) - 0.05), Home: () => seek(0),
      m: mute, l: () => setLoop(!loop), y: () => !film && lyrics(), e: () => $('lp-fx').click(), n: () => move(1), p: () => move(-1), f: () => film && api.frame('full'), F11: () => film && api.frame('full'), i: () => film && about() }[e.key.length === 1 ? e.key.toLowerCase() : e.key];
    if (!key || (e.key === ' ' && document.activeElement.matches('button:focus-visible'))) return;
    e.preventDefault();
    if (e.repeat && !/^Arrow/.test(e.key)) return;
    key();
  });
  // A file dropped on it: opened here.
  addEventListener('dragover', (e) => e.preventDefault());
  addEventListener('drop', (e) => { e.preventDefault(); const files = [...e.dataTransfer.files].map((f) => api.pathOf(f)).filter(Boolean); if (files.length) api.act({ files }); });
  paintRate();
  // (effects left on last time: fetched at once, so they come in early)
  try { const f = JSON.parse(localStorage.getItem('nabbit.lpFx') || 'null'); if (f && ((f.limit && f.limit.on) || Object.values(f.on || {}).some(Boolean))) getSound(); } catch { /* none */ }
  api.ready();
})();
