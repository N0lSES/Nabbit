// The Video section (Toolbox / Player / Video): a video player for your own files.
// main.js opens a file (ffprobe), says how it plays (video-player.js: as it is, repacked as it plays, or
// converted as it plays), streams it, reads its subtitles, makes the seek bar's previews and screenshots,
// and keeps where you were in each. Here: the sidebar (what you were watching, your downloads), the
// player and its controls, subtitles drawn over the picture, the A-B loop (→ the Trimmer), keys.
(() => {
  const api = window.api;
  // (the mini player: the controls moved into its own small window; its parts are looked up there then)
  let pipWin = null;
  const $ = (id) => document.getElementById(id) || (pipWin && pipWin.document.getElementById(id));
  if (!api || !api.vpOpen || !$('vp')) return;
  const video = $('vp-video'), stage = $('vp-stage');
  const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const clean = (e) => String((e && e.message) || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  const clock = (s) => {
    s = Math.max(0, Math.floor(s || 0));
    const hh = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
    return hh ? `${hh}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`;
  };
  const isVideo = (p) => /\.(mp4|m4v|mkv|webm|mov|avi|wmv|flv|ts|m2ts|mts|mpg|mpeg|ogv|3gp|vob|divx|f4v|asf)$/i.test(p || '');

  // Where the player is: this page, or the mini player's window (what's focused there, clicks in it).
  const here = () => stage.ownerDocument;
  // The player's icons (24×24 lines), set only when they change.
  const ICO = {
    back: 'M20 12H4M11 5l-7 7 7 7', play: 'F M6 3.5l14 8.5-14 8.5z', pause: 'F M6 4h4.5v16H6zM13.5 4H18v16h-4.5z',
    prev: 'F M19 5L9 12l10 7zM4.5 5H7v14H4.5z', next: 'F M5 5l10 7-10 7zM17 5h2.5v14H17z',
    vol: 'M4 9v6h4l5 4V5L8 9zM16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12', low: 'M4 9v6h4l5 4V5L8 9zM16.5 8.5a5 5 0 0 1 0 7', mute: 'M4 9v6h4l5 4V5L8 9zM16.5 9.5l5 5M21.5 9.5l-5 5',
    subs: 'M3 5h18v14H3zM10.5 10.2a2.2 2.2 0 1 0 0 3.6M17.5 10.2a2.2 2.2 0 1 0 0 3.6', audio: 'M5 10v4M9 6v12M13 9v6M17 4v16M21 10v4', speed: 'M4.5 18a9 9 0 1 1 15 0M12 14l4-5',
    eps: 'M4 6h11M4 12h11M4 18h7M17 13l5 3.5-5 3.5z', more: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5', mini: 'M3 5h18v14H3zM12 12h6v4h-6z',
    dock: 'M3 5h18v14H3zM15 9l-6 6M9 10.5V15h4.5',
    full: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5', unfull: 'M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5', close: 'M5 5l14 14M19 5L5 19', check: 'M4 12.5l5.5 5.5L20 6.5',
    home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z', shows: 'M3 7h18v12H3zM8 3l4 4 4-4', videos: 'M3 5h18v14H3zM10 9l5 3-5 3z', mtv: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM15.5 8.5l-2 5-5 2 2-5z',
    list: 'M6 4h12v16l-6-4.5L6 20z', history: 'M4 12a8 8 0 1 0 2.5-5.8M4 4v4h4M12 8v4.5l3 2', search: 'M16 16l5 5M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13z', dice: 'M4 4h16v16H4zM8.5 8.5v.1M15.5 8.5v.1M12 12v.1M8.5 15.5v.1M15.5 15.5v.1',
  };
  const TEN = { back10: ['M13 11a15 15 0 1 1-5 9', 'M14 3v9h9'], fwd10: ['M31 11a15 15 0 1 0 5 9', 'M30 3v9h-9'] };
  function ico(el, name) {
    if (!el || el.dataset.i === name) return el;
    el.dataset.i = name;
    const d = ICO[name] || '', fill = d.startsWith('F ');
    el.innerHTML = TEN[name] ? `<svg viewBox="0 0 44 44" width="24" height="24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="3">${TEN[name].map((x) => `<path d="${x}"/>`).join('')}<text x="22" y="29" text-anchor="middle" fill="currentColor" stroke="none" font-size="15" font-weight="700">10</text></svg>`
      : `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="${fill ? 'currentColor' : 'none'}" stroke="${fill ? 'none' : 'currentColor'}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="${name === 'dice' ? 'round' : 'butt'}"><path d="${fill ? d.slice(2) : d}"/></svg>`;
    return el;
  }
  for (const [id, n] of [['home-btn', 'back'], ['prev', 'prev'], ['next', 'next'], ['play', 'play'], ['back10', 'back10'], ['fwd10', 'fwd10'], ['mute', 'vol'], ['b-subs', 'subs'], ['b-audio', 'audio'], ['b-speed', 'speed'], ['b-eps', 'eps'], ['gear', 'more'], ['pip', 'mini'], ['full', 'full']]) ico($(`vp-${n === 'back' ? 'home-btn' : id}`), n);

  // What this computer's player can show (H.265 needs hardware support; AV1 nearly always).
  const mse = (t) => { try { return window.MediaSource && MediaSource.isTypeSupported(t); } catch { return false; } };
  api.vpCaps({ hevc: mse('video/mp4; codecs="hvc1.1.6.L93.B0"'), av1: mse('video/mp4; codecs="av01.0.05M.08"') }).catch(() => {});

  // ---------- What's open ----------
  // cur: { id, file, info, mode, a (sound track), sub, cues, thumbs { times, dir, have }, ab [A, B],
  // tried (ways that didn't play), ms (a streamed one's Media Source: { ms, sb, ctrl, gen }) }
  // A streamed one is fed to the player's Media Source at its place in the file (timestampOffset), so
  // the player's clock is the file's: seeking in what's loaded is instant; past it, a new stream.
  let cur = null, seq = 0;
  const abs = () => (cur ? (cur.follow ? cur.follow.heard() : video.currentTime || 0) : 0); // where you are in the file (or the song)
  const dur = () => (cur ? (cur.follow ? cur.follow.duration : cur.info.duration) || 0 : 0);
  // Speed, as the music player's slider: -50% to +300%, either Speed (like a record: faster is higher)
  // or Stretch (faster or slower, the pitch kept); or Pitch: higher or lower by semitones, the speed left
  // as it is (it adds to either one). Off: 100%, the pitch as it is. Kept between runs (its own: not the music's).
  const sp = { on: false, v: 0, mode: 'stretch', keep: true, semi: 0 }; // keep: the pitch kept when the speed changes (Stretch); mode: what the slider sets
  try { const x = JSON.parse(localStorage.getItem('vp.speed') || 'null'); if (x) { sp.on = !!x.on; sp.v = Math.max(-50, Math.min(300, Number(x.v) || 0)); sp.mode = ['speed', 'pitch'].includes(x.mode) ? x.mode : 'stretch'; sp.keep = typeof x.keep === 'boolean' ? x.keep : x.mode !== 'speed'; sp.semi = Math.max(-12, Math.min(12, Number(x.semi) || 0)); } } catch { /* defaults */ }
  const rate = () => (sp.on ? Math.max(0.5, Math.min(4, 1 + sp.v / 100)) : 1);
  let vol = 1, muted = false;
  try { vol = Math.min(1, Math.max(0, Number(localStorage.getItem('vp.vol') ?? 1))); muted = localStorage.getItem('vp.muted') === '1'; } catch { /* defaults */ }

  async function load(file, at) {
    if (!file) return;
    const my = ++seq;
    saveProgress();
    if (cur) api.vpStop(cur.id);
    busy('Opening…');
    $('vp-empty').classList.add('hidden');
    if (!pipWin) goHome(false);
    stopFollow();
    document.body.classList.remove('vp-mv');
    let r;
    try { r = await api.vpOpen(file); } catch (e) { if (my === seq) { busy(null); osd(clean(e)); if (!cur) goHome(true); } return; }
    if (my !== seq) return;
    teardown();
    stage.classList.add('has');
    cur = { id: r.id, file, info: r.info, mode: '', a: 0, sub: null, cues: [], thumbs: null, ab: [null, null], tried: [], ms: null, near: null, up: { dismissed: false, timer: 0 }, ...timingOf(file) };
    hideUpNext(); paintSkip(); paintNear();
    // (a YouTube download: its details and SponsorBlock's marked parts)
    cur.yt = null; cur.sb = [];
    loadYt(cur);
    epsSeason = null; paintEps();
    // (the videos before and after it: its folder, in order)
    if (api.vpNear) api.vpNear(file).then((n) => { if (cur && cur.file === file) { cur.near = n; paintNear(); } }).catch(() => {});
    // The sound track: the one marked default, else the first.
    const da = r.info.audio.findIndex((x) => x.def);
    cur.a = da > 0 ? da : 0;
    // Where to start: where you were (not near the end), else the start.
    let start = Number(at) || 0, resumed = false;
    const rs = r.resume;
    if (at == null && rs && !rs.done && rs.t > 10 && rs.t < dur() - 15) { start = rs.t; resumed = true; }
    paintMeta(); paintMarks(); paintAB(); paintList();
    // (the one before it, now in Continue watching: the list again once where you were is kept)
    setTimeout(refresh, 400);
    document.title = `${r.info.title || file.split(/[\\/]/).pop()} · Nabbit`;
    // (music playing: paused, so the two don't play over each other)
    if (window.Player && window.Player.setPlaying) window.Player.setPlaying(false);
    await setSrc(start, true);
    if (my !== seq) return;
    if (resumed) osd(`Picked up where you left off (${clock(start)})`, { label: 'Start over', fn: () => seekTo(0) }, 5000);
    if (cur.subDelay || cur.audioDelay) setTimeout(() => { if (cur && cur.file === file) osd(timingText()); }, resumed ? 5200 : 300);
    // Subtitles on if the file marks some as default or forced.
    const ds = r.info.subs.find((x) => (x.def || x.forced) && !x.picture);
    if (ds) setSub({ n: ds.n }, true);
    // Black bars in the picture itself: trimmed off (seen all through the file: main.js).
    if (api.vpBars) api.vpBars(r.id).then((b) => { if (!b) return; edgesOf.set(file, { n: 99, scan: b, hits: 0 }); if (cur && cur.id === r.id) { placeTrim(); placeFx(); placeGlow(); miniShape(); miniDirty = true; } }).catch(() => {});
    // The seek bar's previews, in the background.
    api.vpThumbs(r.id).then((t) => { if (cur && cur.id === r.id) cur.thumbs = t; }).catch(() => {});
    stage.focus({ preventScroll: true });
  }
  // Play from the file's time T: the file as it is, or streamed: its picture and its sound as two
  // streams, each in its own buffer of a Media Source, each placed at exactly the time in the file it
  // starts at (main.js / video-player.js work that out), so they can't slip against each other.
  const forceOf = (c) => (c.tried.includes('remux') ? 'transcode' : c.tried.includes('direct') ? 'remux' : null);
  async function setSrc(T, play) {
    const my = seq, c = cur;
    if (!c) return;
    let s;
    // (how late the sound effects make the sound: its stream starts that much early to make up for it)
    c.fxComp = sfx && !c.follow ? Math.round(sfx.delay() * 1000) / 1000 : 0;
    try { s = await api.vpSrc(c.id, T, c.a, forceOf(c), !!sfx); } catch (e) { busy(null); osd(clean(e)); return; }
    if (my !== seq || c !== cur) return;
    c.mode = s.mode;
    c.web = !!s.web;
    paintMode();
    teardown();
    if (s.mode === 'direct' && (c.audioDelay || c.fxComp)) {
      // (the sound moved against the picture: only the streamed way can)
      if (!c.tried.includes('direct')) c.tried.push('direct');
      return setSrc(T, play);
    }
    if (s.mode === 'direct') {
      // (from the local server: read across, so the sound effects and picture effects can use it)
      if (s.web) video.crossOrigin = 'anonymous'; else video.removeAttribute('crossorigin');
      video.src = s.url;
      applyRate();
      await new Promise((res) => video.addEventListener('loadedmetadata', res, { once: true }));
      if (my !== seq) return;
      if (T > 0) video.currentTime = T;
    } else {
      busy(s.mode === 'transcode' ? 'Converting as it plays…' : 'Loading…');
      const ms = new MediaSource();
      video.src = URL.createObjectURL(ms);
      await new Promise((res) => ms.addEventListener('sourceopen', res, { once: true }));
      if (my !== seq || c !== cur) return;
      const bufs = [];
      try {
        ms.duration = dur() || Infinity;
        for (const t of s.tracks) {
          const mime = MediaSource.isTypeSupported(t.mime) ? t.mime : t.mime.replace(/avc1\.[0-9A-F]+/i, 'avc1.640033');
          const sb = ms.addSourceBuffer(mime);
          sb.mode = 'segments';
          bufs.push({ kind: t.kind, sb, ctrl: null, gen: 0 });
        }
      } catch {
        // (the player won't take these streams: the next way)
        if (!c.tried.includes(s.mode)) c.tried.push(s.mode);
        if (s.mode === 'transcode') { busy(null); osd('This video can\'t be played.'); return; }
        return setSrc(T, play);
      }
      c.ms = { ms, bufs, mode: s.mode, gen: 0 };
      startFeeds(c, s.tracks);
      video.currentTime = T;
    }
    applyRate();
    if (play) video.play().catch(() => {});
    paintTime();
  }
  // Stop feeding (and the streams): before a new source, or another video.
  function teardown(keepUrl) {
    const m = cur && cur.ms;
    if (m) { m.gen++; for (const b of m.bufs) if (b.ctrl) b.ctrl.abort(); cur.ms = null; }
    if (!keepUrl && video.src && video.src.startsWith('blob:')) URL.revokeObjectURL(video.src);
  }
  const idle = (sb) => (sb.updating ? new Promise((r) => sb.addEventListener('updateend', r, { once: true })) : Promise.resolve());
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // Each track's stream into its buffer at its place (timestampOffset); when all have ended, the end.
  function startFeeds(c, tracks) {
    const m = c.ms, gen = ++m.gen;
    let left = tracks.length;
    for (const t of tracks) {
      const b = m.bufs.find((x) => x.kind === t.kind);
      if (!b) { left--; continue; }
      // (the sound's timing, moved by hand (later is +), and early by what the sound effects hold it back)
      feed(c, m, b, gen, t.url, t.offset + (t.kind === 'a' ? (c.audioDelay || 0) - (c.fxComp || 0) : 0)).then((ended) => {
        if (ended && --left === 0 && gen === m.gen && c.ms === m && m.ms.readyState === 'open') { try { m.ms.endOfStream(); } catch { /* fine */ } }
      });
    }
  }
  // One stream into one buffer: no more than ~2 minutes ahead of where you are (so memory stays small).
  // → true when it got to the end.
  async function feed(c, m, b, gen, url, offset) {
    if (b.ctrl) b.ctrl.abort();
    const ctrl = new AbortController();
    b.ctrl = ctrl;
    const live = () => gen === m.gen && c === cur && c.ms === m;
    try {
      await idle(b.sb);
      if (!live()) return false;
      if (m.ms.readyState === 'open') b.sb.abort();
      b.sb.timestampOffset = offset;
      const res = await fetch(url, { signal: ctrl.signal });
      const rd = res.body.getReader();
      for (;;) {
        const { value, done } = await rd.read();
        if (!live()) { rd.cancel().catch(() => {}); return false; }
        if (done) { await idle(b.sb); return live(); }
        while (live() && aheadOf(b.sb) > 120) await sleep(400);
        if (!live()) { rd.cancel().catch(() => {}); return false; }
        await append(b.sb, value);
      }
    } catch (e) {
      if (e && e.name === 'AbortError') return false;
      if (live()) console.warn('Video feed:', e);
      return false;
    }
  }
  const aheadOf = (sb) => { const t = video.currentTime, r = sb.buffered; for (let i = 0; i < r.length; i++) if (t >= r.start(i) - 1 && t <= r.end(i)) return r.end(i) - t; return 0; };
  async function append(sb, chunk) {
    for (let tries = 0; tries < 3; tries++) {
      await idle(sb);
      try { sb.appendBuffer(chunk); await idle(sb); return; } catch (e) {
        if (e.name !== 'QuotaExceededError') throw e;
        // (full: let go of what's well behind)
        const t = video.currentTime, r = sb.buffered;
        if (r.length && t - r.start(0) > 20) { sb.remove(r.start(0), t - 15); await idle(sb); } else await sleep(500);
      }
    }
  }
  // (now and then, what's long behind let go)
  setInterval(async () => {
    const m = cur && cur.ms;
    if (!m || video.paused) return;
    const t = video.currentTime;
    for (const b of m.bufs) {
      const r = b.sb.buffered;
      if (!b.sb.updating && r.length && t - r.start(0) > 150) { try { b.sb.remove(r.start(0), t - 60); } catch { /* busy */ } }
    }
  }, 10000);
  // A way that didn't play: try the next (as it is → repacked → converted).
  video.addEventListener('error', () => {
    if (!cur || !video.getAttribute('src')) return;
    if (cur.follow) {
      // (once more, then it says so: the error and the file in the log)
      const err = video.error, c = cur;
      if (api.vpLog) api.vpLog(`music video error ${err ? `${err.code} ${err.message || ''}` : '?'} · ${c.follow.url}${c.followRetry ? ' (again)' : ''}`).catch(() => {});
      if (!c.followRetry) { c.followRetry = true; setTimeout(() => { if (cur === c) { video.src = c.follow.url; video.load(); followTick(true); } }, 300); return; }
      osd('This music video can\'t be shown here.');
      return;
    }
    const way = cur.mode;
    if (!cur.tried.includes(way)) cur.tried.push(way);
    if (way === 'transcode') { busy(null); osd('This video can\'t be played.'); return; }
    osd(way === 'direct' ? 'Repacking it to play…' : 'Converting it to play…');
    setSrc(abs() || 0, true);
  });
  video.addEventListener('playing', () => busy(null));
  video.addEventListener('seeked', () => { if (!video.paused) busy(null); });
  video.addEventListener('waiting', () => { if (cur && cur.mode !== 'direct') busy(cur.mode === 'transcode' ? 'Converting as it plays…' : 'Loading…'); });

  // After a seek (and at the start): how far the picture shown is behind the player's clock (the sound),
  // measured frame by frame for 5 s, and frames dropped, into the log (finding what's off when it is).
  let probeN = 0;
  function syncProbe(why) {
    if (!cur || cur.follow || !video.requestVideoFrameCallback || !api.vpLog) return;
    const my = ++probeN, c = cur, t0 = performance.now(), lags = [];
    const q0 = video.getVideoPlaybackQuality ? video.getVideoPlaybackQuality() : null;
    const step = (now, md) => {
      if (my !== probeN || c !== cur) return;
      if (!video.paused) lags.push([Math.round(now - t0), Math.round((video.currentTime - md.mediaTime) * 1000)]);
      if (now - t0 < 5000) video.requestVideoFrameCallback(step);
      else {
        const q = video.getVideoPlaybackQuality ? video.getVideoPlaybackQuality() : null;
        const at = (ms) => { const x = lags.find(([t]) => t >= ms); return x ? `${x[1]}` : '-'; };
        api.vpLog(`${why} · mode ${c.mode} · picture behind sound (ms) at 0.2s ${at(200)}, 0.5s ${at(500)}, 1s ${at(1000)}, 2s ${at(2000)}, 4s ${at(4000)} · `
          + `frames shown ${lags.length}, dropped ${q && q0 ? q.droppedVideoFrames - q0.droppedVideoFrames : '?'} · rate ${video.playbackRate} · now ${video.currentTime.toFixed(2)}`);
      }
    };
    video.requestVideoFrameCallback(step);
  }
  video.addEventListener('seeked', () => syncProbe(`seeked to ${video.currentTime.toFixed(2)}${cur && cur.ms ? (inBuf(video.currentTime) ? ' (in what was loaded)' : '') : ''}`));
  video.addEventListener('playing', () => { if (cur && !cur.probedStart) { cur.probedStart = true; syncProbe('start'); } });

  // Seek to the file's time T: in what's loaded if it's there, else (streamed) a new stream from T.
  const inBuf = (T) => { const b = video.buffered; for (let i = 0; i < b.length; i++) if (T >= b.start(i) && T <= b.end(i) - 0.2) return true; return false; };
  let reseek = 0;
  async function seekTo(T, force) {
    if (!cur) return;
    if (cur.follow) { cur.follow.seek(Math.max(0, Math.min(T, dur() - 0.25))); followTick(true); return; }
    T = Math.max(0, Math.min(T, Math.max(0, dur() - 0.25)));
    const m = cur.ms;
    if (!m || (!force && inBuf(T))) { video.currentTime = T; paintTime(); return; }
    // Past what's loaded: both streams again from there (after the last of quick seeks).
    video.currentTime = T;
    paintTime(T);
    const my = ++reseek, c = cur;
    await sleep(120);
    if (my !== reseek || c !== cur || c.ms !== m) return;
    let s;
    try { s = await api.vpSrc(c.id, T, c.a, m.mode === 'transcode' ? 'transcode' : forceOf(c)); } catch (e) { osd(clean(e)); return; }
    if (my !== reseek || c !== cur || c.ms !== m || !s.tracks) return;
    // (what was loaded let go: the new streams start there)
    m.gen++;
    for (const b of m.bufs) {
      if (b.ctrl) b.ctrl.abort();
      await idle(b.sb);
      try { if (m.ms.readyState === 'open') b.sb.abort(); b.sb.remove(0, Infinity); await idle(b.sb); } catch { /* fine */ }
    }
    if (c.ms !== m) return;
    busy(m.mode === 'transcode' ? 'Converting as it plays…' : 'Loading…');
    startFeeds(c, s.tracks);
    video.currentTime = T;
  }
  const playPause = () => { if (cur && cur.follow) { cur.follow.toggle(); setTimeout(paintPlay, 30); return; } if (!cur) return; if (video.paused || video.ended) video.play().catch(() => {}); else video.pause(); };

  // ---------- Where you were (kept: main.js) ----------
  let lastSave = 0;
  function saveProgress() { if (cur && !cur.follow && dur()) api.vpProgress(cur.file, abs(), dur()).catch(() => {}); }
  video.addEventListener('timeupdate', () => {
    paintTime();
    // The A-B loop.
    if (cur && cur.ab[1] != null && abs() >= cur.ab[1]) seekTo(cur.ab[0]);
    if (Date.now() - lastSave > 5000) { lastSave = Date.now(); saveProgress(); }
    checkUpNext(); paintSkip(); sbCheck();
  });
  // (while it plays, Nabbit and his pet step out of the way: they're back when it's paused)
  // (a music video: he stays, dancing to it: vp-mv)
  const watching = (on) => document.body.classList.toggle('vp-playing', on && !(cur && cur.follow));
  video.addEventListener('pause', () => { saveProgress(); paintPlay(); idleShow(); watching(false); });
  video.addEventListener('play', () => { paintPlay(); idleArm(); watching(true); if (cur && !cur.follow && window.Player && window.Player.setPlaying) window.Player.setPlaying(false); });
  video.addEventListener('ended', () => { saveProgress(); paintPlay(); setTimeout(refresh, 600); watching(false); endedNext(); });
  addEventListener('beforeunload', saveProgress);

  // ---------- The controls ----------
  function paintPlay() { const p = cur && cur.follow ? cur.follow.paused : video.paused || video.ended; ico($('vp-play'), p ? 'play' : 'pause'); $('vp-play').setAttribute('aria-label', p ? 'Play' : 'Pause'); }
  function paintTime(at) {
    const t = at != null ? at : abs(), d = dur();
    $('vp-time').textContent = `${clock(t)} / ${clock(d)}`;
    const pct = d ? Math.min(100, (t / d) * 100) : 0;
    $('vp-fill').style.width = `${pct}%`;
    $('vp-knob').style.left = `${pct}%`;
    $('vp-seek').setAttribute('aria-valuemax', String(Math.round(d)));
    $('vp-seek').setAttribute('aria-valuenow', String(Math.round(t)));
    $('vp-seek').setAttribute('aria-valuetext', `${clock(t)} of ${clock(d)}`);
    // (what's loaded ahead of where you are)
    const b = video.buffered, rel = video.currentTime;
    let end = 0;
    for (let i = 0; i < b.length; i++) if (rel >= b.start(i) - 0.5 && rel <= b.end(i) + 0.5) end = b.end(i);
    const endPct = d && cur && !cur.follow && end ? Math.min(100, (end / d) * 100) : pct;
    $('vp-buf').style.left = `${pct}%`;
    $('vp-buf').style.width = `${Math.max(0, endPct - pct)}%`;
    paintSubs(t);
  }
  function paintMode() {
    const m = cur && cur.mode;
    modeText = m === 'remux' ? 'Repacked as it plays (picture as it is)' : m === 'transcode' ? 'Converted as it plays (busier for your processor)' : m === 'direct' ? 'Playing the file as it is' : '';
    repaintSettings();
  }
  function paintMeta() {
    const i = cur.info, v = i.video, e = epOf(cur.file), base = cur.file.split(/[\\/]/).pop().replace(/\.[^.]+$/, '');
    const sz = i.size ? (i.size >= 1e9 ? `${(i.size / 1e9).toFixed(2)} GB` : `${Math.round(i.size / 1e6)} MB`) : '';
    $('vp-title').textContent = e ? e.show : (cur.yt && cur.yt.title) || (i.title || '').replace(/\.(mkv|mp4|m4v|avi|mov|webm)$/i, '') || (movieOf(cur) || {}).title || base;
    $('vp-sub').textContent = e ? `Season ${e.season}, episode ${e.ep}${e.ep2 ? `–${e.ep2}` : ''}${e.title ? `: ${e.title}` : ''}` : (cur.yt && cur.yt.channel) || '';
    // (what the file is: at the end of More)
    metaText = cur.follow ? '' : [v ? `${v.width}×${v.height}` : 'Sound only', v && v.fps ? `${Math.round(v.fps * 100) / 100} fps` : '', v && v.codec ? v.codec.toUpperCase().replace('HEVC', 'H.265').replace('H264', 'H.264') : '', sz].filter(Boolean).join(' · ');
    const f = !!cur.follow;
    $('vp-b-subs').classList.toggle('hidden', f || !i.video);
    $('vp-b-audio').classList.toggle('hidden', f);
    $('vp-b-speed').classList.toggle('hidden', f);
    for (const k of ['back10', 'fwd10']) $(`vp-${k}`).classList.toggle('hidden', !dur());
  }
  let metaText = '';
  // Chapters as marks on the bar.
  function paintMarks() {
    const m = $('vp-marks');
    m.textContent = '';
    if (!cur || !dur()) return;
    for (const c of cur.info.chapters.slice(1)) { const i = h('i'); i.style.left = `${(c.start / dur()) * 100}%`; m.append(i); }
    // (SponsorBlock's marked parts, coloured by kind; its highlight a dot)
    if (sbMode !== 'off') for (const g of cur.sb || []) {
      const b = h('b', `vp-sb vp-sb-${g.cat}`);
      b.style.left = `${(g.a / dur()) * 100}%`;
      if (g.cat !== 'poi_highlight') b.style.width = `${(Math.max(0, Math.min(g.b, dur()) - g.a) / dur()) * 100}%`;
      b.title = g.cat === 'poi_highlight' ? 'The highlight (SponsorBlock)' : `${SB_NAMES[g.cat] || g.cat} (SponsorBlock)`;
      m.append(b);
    }
  }
  // ---------- SponsorBlock: a downloaded YouTube video's marked parts (the community's list) ----------
  // Shown on the seek bar; while one plays, a button skips it (or it's skipped on its own). Not for a
  // video downloaded with those parts cut out, nor one whose length doesn't match SponsorBlock's.
  const SB_NAMES = { sponsor: 'sponsor', selfpromo: 'self-promotion', interaction: 'subscribe reminder', intro: 'intro', outro: 'outro', preview: 'preview', filler: 'tangent', music_offtopic: 'non-music part' };
  let sbMode = 'button';
  try { sbMode = ['auto', 'button', 'off'].includes(localStorage.getItem('vp.sb')) ? localStorage.getItem('vp.sb') : 'button'; } catch { /* button */ }
  async function loadYt(c) {
    if (!api.ytInfo) return;
    const m = await api.ytInfo(c.file).catch(() => null);
    if (cur !== c || !m) return;
    c.yt = m;
    paintMeta();
    const r = await (api.ytSponsor ? api.ytSponsor(c.file) : Promise.resolve(null)).catch(() => null);
    if (cur !== c || !r || !r.segs) return;
    const len = dur() || r.duration;
    c.sb = r.segs.filter((g) => !g.len || !len || Math.abs(g.len - len) < 3);
    paintMarks();
    repaintSettings();
  }
  function sbCheck() {
    const b = $('vp-sbskip');
    if (!b) return;
    const c = cur;
    const g = c && !c.follow && sbMode !== 'off' && (c.sb || []).find((x) => x.cat !== 'poi_highlight' && abs() >= x.a && abs() < x.b - 0.5);
    if (!g) { b.classList.add('hidden'); return; }
    if (sbMode === 'auto' && !g.skipped) {
      g.skipped = true;
      seekTo(g.b);
      osd(`Skipped the ${SB_NAMES[g.cat] || 'marked part'} (SponsorBlock)`, { label: 'Undo', fn: () => seekTo(g.a + 0.05) }, 4000);
      return;
    }
    if (sbMode === 'auto') { b.classList.add('hidden'); return; }
    b.textContent = `Skip the ${SB_NAMES[g.cat] || 'marked part'} ⏭`;
    b.dataset.to = String(g.b);
    b.classList.remove('hidden');
  }
  {
    const b = h('button', 'vp-skip vp-sbskip hidden');
    b.type = 'button';
    b.id = 'vp-sbskip';
    b.onclick = (e) => { e.stopPropagation(); const to = Number(b.dataset.to); b.classList.add('hidden'); if (to) seekTo(to); };
    $('vp-skip').after(b);
  }
  // ---------- About this video: a YouTube download's details (its description, timestamps to jump to) ----------
  function aboutUi() {
    const y = cur && cur.yt;
    const box = h('div', 'vp-sp vp-about');
    if (!y) return box;
    box.append(h('b', 'vp-about-t', y.title || cur.file.split(/[\\/]/).pop()));
    const when = /^\d{8}$/.test(y.uploaded || '') ? new Date(Number(y.uploaded.slice(0, 4)), Number(y.uploaded.slice(4, 6)) - 1, Number(y.uploaded.slice(6))).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }) : '';
    box.append(h('span', 'vp-about-c', [y.channel, when].filter(Boolean).join(' · ')));
    const desc = h('div', 'vp-about-d');
    // (times in it jump there; links open in your browser)
    const text = String(y.desc || '');
    const re = /(\b(?:\d{1,2}:)?\d{1,2}:\d{2}\b)|(https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]])/g;
    let at = 0;
    for (const m of text.matchAll(re)) {
      desc.append(document.createTextNode(text.slice(at, m.index)));
      if (m[1]) {
        const secsAt = m[1].split(':').reduce((a, v) => a * 60 + Number(v), 0);
        const t = h('button', 'vp-about-ts', m[1]);
        t.type = 'button';
        t.disabled = secsAt > dur() + 1;
        t.onclick = () => { seekTo(secsAt); if (video.paused) video.play().catch(() => {}); };
        desc.append(t);
      } else {
        const a = h('a', null, m[2]);
        a.href = '#';
        a.title = m[2];
        a.onclick = (e) => { e.preventDefault(); if (api.openExternal) api.openExternal(m[2]).catch(() => {}); };
        desc.append(a);
      }
      at = m.index + m[0].length;
    }
    desc.append(document.createTextNode(text.slice(at)));
    if (!text.trim()) desc.append(h('i', null, 'No description.'));
    box.append(desc);
    return box;
  }
  function paintAB() {
    const [A, B] = cur ? cur.ab : [null, null], el = $('vp-ab');
    el.classList.toggle('hidden', A == null);
    if (A != null) { el.style.left = `${(A / dur()) * 100}%`; el.style.width = B != null ? `${((B - A) / dur()) * 100}%` : '2px'; }
    repaintSettings();
  }

  $('vp-play').onclick = playPause;
  // (a click that only closed a menu doesn't play or pause too)
  let menuShut = 0;
  video.addEventListener('click', () => { if (performance.now() - menuShut > 400) playPause(); });
  const jump = (d) => { if (!cur) return; seekTo(abs() + d); osd(d > 0 ? `+${d} s` : `−${-d} s`); };
  $('vp-back10').onclick = () => jump(-10);
  $('vp-fwd10').onclick = () => jump(10);
  // Double-click the picture: full screen (not the controls, the settings panel, the keys or a message).
  stage.addEventListener('dblclick', (e) => { if (e.target.closest('.vp-ctrl, .vp-set, .vp-keys, .vp-osd, .vp-upnext, .vp-eps, .vp-top button, button, input')) return; full(); });

  // The seek bar: click or drag to go there; hover for that point's picture (and chapter).
  const seek = $('vp-seek');
  const tAt = (x) => { const r = seek.getBoundingClientRect(); return Math.max(0, Math.min(1, (x - r.left) / r.width)) * dur(); };
  let dragging = false;
  seek.addEventListener('pointerdown', (e) => { if (!cur || e.button !== 0) return; dragging = true; seek.setPointerCapture(e.pointerId); paintTime(tAt(e.clientX)); tip(e.clientX); });
  seek.addEventListener('pointermove', (e) => { if (!cur) return; tip(e.clientX); if (dragging) paintTime(tAt(e.clientX)); });
  seek.addEventListener('pointerup', (e) => { if (!dragging) return; dragging = false; seekTo(tAt(e.clientX)); });
  seek.addEventListener('pointerleave', () => { if (!dragging) $('vp-tip').classList.add('hidden'); });
  seek.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); seekTo(abs() + (e.key === 'ArrowLeft' ? -5 : 5)); }
  });
  function tip(x) {
    const t = tAt(x), r = seek.getBoundingClientRect(), el = $('vp-tip');
    el.classList.remove('hidden');
    const th = cur.thumbs, img = $('vp-tip-img');
    let best = -1;
    if (th && th.times.length) {
      let d = Infinity;
      th.times.forEach((tt, i) => { if (th.have[i] && Math.abs(tt - t) < d) { d = Math.abs(tt - t); best = i; } });
    }
    img.classList.toggle('hidden', best < 0);
    if (best >= 0) { const src = `${th.dir}/${best}.jpg`; if (img.getAttribute('src') !== src) img.src = src; }
    const ch = cur.info.chapters.filter((c) => c.start <= t).pop();
    $('vp-tip-t').textContent = ch && ch.title ? `${clock(t)} · ${ch.title}` : clock(t);
    const w = el.offsetWidth || 120;
    el.style.left = `${Math.max(0, Math.min(r.width - w, x - r.left - w / 2))}px`;
  }
  api.onVpThumb && api.onVpThumb((v) => { if (cur && cur.thumbs && cur.id === v.id) cur.thumbs.have[v.i] = true; });

  // Volume (kept), speed.
  function paintVol() {
    if (cur && cur.follow) { cur.follow.volume = muted ? 0 : vol; video.muted = true; } else if (sfx) { video.volume = 1; video.muted = false; } else { video.volume = vol; video.muted = muted; }
    // (through the sound effects: the volume comes after them)
    if (sfx) sfx.volume(cur && cur.follow ? 0 : muted ? 0 : vol);
    $('vp-volume').value = String(muted ? 0 : vol);
    ico($('vp-mute'), muted || vol === 0 ? 'mute' : vol < 0.5 ? 'low' : 'vol');
    $('vp-mute').setAttribute('aria-label', muted ? 'Unmute' : 'Mute');
    try { localStorage.setItem('vp.vol', String(vol)); localStorage.setItem('vp.muted', muted ? '1' : '0'); } catch { /* fine */ }
  }
  // Sound effects: the music player's effects (player-fx.js), with the same settings, on the video's
  // sound. Kept on or off for next time. Once on, the video's sound goes through Web Audio from then on
  // (off: straight through), and a file playing as it is is read from the local server instead.
  let sfx = null, sfxOn = false, sfxWatch = null, sfxT = 0;
  // The effects changed (or the plugins came to the video): the picture waits for the sound again, and
  // the settings show what's on. (A difference under ~12 ms isn't worth streaming again for.)
  function sfxChanged() {
    if (setView === 'main') repaintSettings();
    clearTimeout(sfxT);
    sfxT = setTimeout(() => {
      const c = cur;
      if (!c || c.follow || !sfx || !c.info.audio.length) return;
      const want = Math.round(sfx.delay() * 1000) / 1000;
      if (Math.abs(want - (c.fxComp || 0)) < 0.012) return;
      c.fxComp = want;
      if (c.mode === 'direct' || !c.ms) setSrc(abs(), !video.paused && !video.ended); else seekTo(abs(), true);
    }, 700);
  }
  try { sfxOn = localStorage.getItem('vp.sfx') === '1'; } catch { /* off */ }
  const sfxCan = () => !!(window.PlayerFx && window.PlayerFx.video);
  // The video's sound through Web Audio: for the effects, and for Pitch.
  let sfxGetting = null;
  function sfxGet() {
    if (sfx) return Promise.resolve(sfx);
    if (!sfxGetting) sfxGetting = window.PlayerFx.video(video).catch(() => null).then((x) => {
      sfxGetting = null;
      if (!x) return null;
      sfx = x;
      if (!sfxWatch) sfxWatch = sfx.onChange(sfxChanged);
      // (a file read as it is from file:// can't be heard through it: read again from the server)
      if (cur && !cur.follow && cur.mode === 'direct' && !cur.web) setSrc(abs(), !video.paused && !video.ended);
      paintVol();
      return sfx;
    });
    return sfxGetting;
  }
  const semi = () => (sp.on ? sp.semi : 0);
  let pitchWas = 0;
  async function applyPitch() {
    if (semi() === pitchWas || !sfxCan()) return;
    pitchWas = semi();
    if (!sfx && !pitchWas) return;
    const x = await sfxGet();
    if (!x || !x.pitch(semi())) { pitchWas = 0; if (semi()) osd('The pitch couldn\'t be changed'); }
  }
  async function setSfx(on) {
    sfxOn = !!on;
    try { localStorage.setItem('vp.sfx', sfxOn ? '1' : '0'); } catch { /* not kept */ }
    if (sfxOn && !(await sfxGet())) { sfxOn = false; osd('The sound effects couldn\'t start'); repaintSettings(); return; }
    if (sfx) sfx.on(sfxOn);
    paintVol();
    repaintSettings();
  }
  // (player-fx.js loads after this file: on as soon as it's there)
  const sfxStart = (n = 0) => { if (!sfxOn || sfx) return; if (sfxCan()) setSfx(true); else if (n < 100) setTimeout(() => sfxStart(n + 1), 100); };
  setTimeout(sfxStart, 0);
  const pitchStart = (n = 0) => { if (!semi()) return; if (sfxCan()) applyPitch(); else if (n < 100) setTimeout(() => pitchStart(n + 1), 100); };
  setTimeout(pitchStart, 0);
  $('vp-volume').oninput = (e) => { vol = Number(e.target.value); muted = vol === 0; paintVol(); };
  $('vp-mute').onclick = () => { muted = !muted; paintVol(); osd(muted ? 'Muted' : `Volume ${Math.round(vol * 100)}%`); };
  paintVol();
  // Scroll anywhere on the player: the volume, 5% a notch (not in a menu or the episodes: they scroll, and the
  // speed slider has its own).
  stage.addEventListener('wheel', (e) => {
    if (!cur || (e.target.closest && e.target.closest('.vp-set, .vp-keys, .vp-eps'))) return;
    e.preventDefault();
    const d = e.deltaY || e.deltaX;
    if (!d) return;
    vol = Math.round(Math.max(0, Math.min(1, vol + (d < 0 ? 0.05 : -0.05))) * 100) / 100;
    muted = vol === 0;
    paintVol();
    osd(muted ? 'Muted' : `Volume ${Math.round(vol * 100)}%`);
    if (!video.paused) idleArm(); else idleShow();
  }, { passive: false });
  // The speed onto the player (Stretch: the pitch kept), the slider and its % painted, kept.
  function applyRate() {
    video.preservesPitch = sp.keep;
    video.playbackRate = rate(); video.defaultPlaybackRate = rate();
    applyPitch();
    paintSpeed();
    paintSpeedB();
    if (setView === 'speed' && !stage.querySelector('.vp-speed :active, .vp-sp-in')) markSpeed();
    try { localStorage.setItem('vp.speed', JSON.stringify(sp)); } catch { /* fine */ }
  }
  const semiText = (n) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(Math.round(n * 10) / 10)}`;
  const MODES = { speed: 'Speed', stretch: 'Stretch', pitch: 'Pitch' };
  // What the slider says: 125%, or +2 semitones.
  const spText = () => `${MODES[sp.mode]} ${sp.mode === 'pitch' ? semiText(semi()) : pctText()}`;
  // (the speed and the pitch on its button, when they aren't the normal ones)
  function paintSpeedB() {
    const b = $('vp-b-speed'), t = [Math.round(rate() * 100) === 100 ? '' : `${Math.round(rate() * 100) / 100}×`, semi() ? `♪${semiText(semi())}` : ''].filter(Boolean).join(' ');
    let e = b.querySelector('em');
    if (!t) { if (e) e.remove(); return; }
    if (!e) { e = h('em'); b.append(e); }
    e.textContent = t;
  }
  const PITCHES = [[12, 'An octave higher'], [5, '5 semitones higher'], [2, '2 semitones higher'], [0, 'As it is'], [-2, '2 semitones lower'], [-5, '5 semitones lower'], [-12, 'An octave lower']];
  const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
  function markSpeed() { stage.querySelectorAll('.vp-set [data-x]').forEach((b) => { const on = Math.abs(Number(b.dataset.x) - rate()) < 0.005; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); });
    stage.querySelectorAll('.vp-set [data-p]').forEach((b) => { const on = Math.abs(Number(b.dataset.p) - semi()) < 0.05; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); }); }
  const pctText = () => `${Math.round((sp.on ? 100 + sp.v : 100) * 10) / 10}%`;
  function setSpeedPct(v, quiet) {
    sp.v = Math.max(-50, Math.min(300, Math.round(v * 10) / 10));
    sp.on = sp.v !== 0 || sp.on;
    applyRate();
    if (!quiet) osd(`${sp.keep ? 'Stretch' : 'Speed'} ${pctText()}`);
  }
  function setSemi(n, quiet) {
    sp.on = true;
    sp.semi = Math.max(-12, Math.min(12, Math.round(n * 10) / 10));
    applyRate();
    if (!quiet) osd(spText());
  }
  // [ ] : 5% slower / faster, or a semitone down / up when the slider is Pitch; Backspace: all as normal.
  const spWake = () => { if (!sp.on) { sp.on = true; sp.v = 0; sp.semi = 0; } };
  const stepSpeed = (d) => { if (cur && cur.follow) { osd('Speed: set it in the music player'); return; } spWake(); if (sp.mode === 'pitch') setSemi(Math.round(sp.semi) + d); else setSpeedPct(Math.round((sp.v + d * 5) / 5) * 5); };
  const resetSpeed = () => { if (cur && cur.follow) return; sp.v = 0; sp.semi = 0; applyRate(); osd('Normal speed and pitch'); };
  // What the slider sets. (Speed and Stretch are the same speed, heard differently; Pitch is on its own.)
  function setSpeedMode(m) {
    spWake();
    sp.mode = m;
    if (m !== 'pitch') sp.keep = m === 'stretch';
    applyRate();
    osd(m === 'stretch' ? 'Stretch: the pitch kept' : m === 'speed' ? 'Speed: like a record (faster is higher)' : 'Pitch: the speed kept');
    if (setView === 'speed') openSettings('speed');
  }
  const nextMode = () => setSpeedMode({ speed: 'stretch', stretch: 'pitch', pitch: 'speed' }[sp.mode]);
  // The slider in the settings panel, painted from sp (it's built there: speedUi).
  function paintSpeed() {
    const box = stage.querySelector('.vp-speed');
    if (!box) return;
    box.querySelector('input[type=checkbox]').checked = sp.on;
    const r = box.querySelector('input[type=range]'), pitch = sp.mode === 'pitch';
    const [min, max, step] = pitch ? ['-12', '12', '0.1'] : ['-50', '300', '0.1'];
    if (r.min !== min) { r.min = min; r.max = max; r.step = step; r.value = String(pitch ? sp.semi : sp.v); }
    if (here().activeElement !== r || !r.matches(':active')) r.value = String(pitch ? sp.semi : sp.v);
    r.disabled = !sp.on;
    r.setAttribute('aria-label', pitch ? 'Pitch, in semitones' : 'Playback speed');
    box.querySelector('.vp-sp-name').textContent = MODES[sp.mode];
    const em = box.querySelector('em');
    if (em) { em.textContent = pitch ? (semi() ? `${semiText(semi())} semitone${Math.abs(semi()) === 1 ? '' : 's'}` : 'as it is') : pctText(); em.title = pitch ? 'Double-click to type it, in semitones' : 'Double-click to type the speed'; }
    const [a, b] = box.querySelector('.vp-sp-ends').children;
    a.textContent = pitch ? '−12' : '-50%'; b.textContent = pitch ? '+12' : '300%';
    for (const t of box.querySelectorAll('.vp-sp-tabs button')) { const on = t.dataset.mode === sp.mode; t.classList.toggle('on', on); t.setAttribute('aria-pressed', String(on)); }
    r.title = { stretch: 'Stretch: faster or slower, the pitch kept. Scroll in semitone steps · double-click: 100%', speed: 'Speed: like a record (faster is higher). Scroll for one semitone · double-click: 100%', pitch: 'Pitch: higher or lower, the speed kept. Scroll for one semitone · double-click: as it is' }[sp.mode];
  }
  function speedUi() {
    const box = h('div', 'vp-sp vp-speed');
    const lab = h('label', 'vp-sp-on');
    const cb = h('input');
    cb.type = 'checkbox';
    cb.setAttribute('aria-label', 'Speed on');
    const em = h('em');
    em.title = 'Double-click to type the speed';
    lab.append(cb, h('span', 'vp-sp-name'), em);
    const r = h('input');
    r.type = 'range'; r.min = '-50'; r.max = '300'; r.step = '0.1';
    r.setAttribute('aria-label', 'Playback speed');
    const ends = h('div', 'vp-sp-ends');
    ends.append(h('span', null, '-50%'), h('span', null, '300%'));
    const tabs = h('div', 'vp-sp-tabs');
    for (const [m, name] of Object.entries(MODES)) {
      const b = h('button', null, name);
      b.type = 'button';
      b.dataset.mode = m;
      b.title = { speed: 'Like a record: faster is higher', stretch: 'Faster or slower, the pitch kept', pitch: 'Higher or lower, the speed kept' }[m];
      b.onclick = () => setSpeedMode(m);
      tabs.append(b);
    }
    box.append(tabs, lab, r, ends);
    cb.onchange = () => { sp.on = cb.checked; applyRate(); };
    r.oninput = () => { if (sp.mode === 'pitch') setSemi(Number(r.value), true); else { sp.on = true; sp.v = Number(r.value); applyRate(); } };
    r.ondblclick = () => { if (sp.mode === 'pitch') setSemi(0); else setSpeedPct(0); };
    // Scroll: one semitone (Stretch: the same steps, the pitch kept).
    r.addEventListener('wheel', (e) => {
      e.preventDefault();
      spWake();
      const up = e.deltaY < 0;
      if (sp.mode === 'pitch') setSemi(sp.semi + (up ? 1 : -1), true);
      else { const now = 12 * Math.log2(rate()); setSpeedPct((2 ** ((up ? Math.floor(now + 0.03) + 1 : Math.ceil(now - 0.03) - 1) / 12) - 1) * 100, true); }
    }, { passive: false });
    for (const el of [r, lab]) el.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); nextMode(); });
    // Double-click the %: type it.
    em.addEventListener('dblclick', (e) => {
      e.preventDefault();
      const inp = h('input', 'vp-sp-in');
      inp.type = 'text'; inp.value = String(sp.mode === 'pitch' ? semi() : Math.round((100 + (sp.on ? sp.v : 0)) * 10) / 10);
      em.replaceWith(inp);
      inp.select();
      const done = (ok) => { if (ok) { const n = parseFloat(inp.value.replace('−', '-')); if (Number.isFinite(n) && sp.mode === 'pitch') setSemi(n, true); else if (Number.isFinite(n)) { sp.on = true; setSpeedPct(Math.max(50, Math.min(400, n)) - 100, true); } } inp.replaceWith(em); paintSpeed(); r.focus(); };
      inp.onkeydown = (k) => { k.stopPropagation(); if (k.key === 'Enter') done(true); else if (k.key === 'Escape') done(false); };
      inp.onblur = () => done(true);
    });
    lab.addEventListener('click', (e) => { if (e.target === em) e.preventDefault(); });
    return box;
  }


  // Sound tracks.
  const trackName = (x, i) => [x.title, x.lang, x.codec.toUpperCase(), x.ch ? (x.ch === 2 ? 'stereo' : x.ch === 1 ? 'mono' : `${x.ch} ch`) : ''].filter(Boolean).join(' · ') || `Track ${i + 1}`;
  function setAudio(n) {
    if (!cur || n === cur.a || !cur.info.audio[n]) return;
    cur.a = n;
    cur.tried = [];
    osd(`Sound: ${trackName(cur.info.audio[n], n)}`);
    setSrc(abs(), !video.paused); // (a new source: the sound's type can change)
  }


  // Subtitles: drawn here over the picture (so they follow the stream's offset, and can be styled).
  const subName = (x) => [x.title, x.lang, x.forced ? 'forced' : ''].filter(Boolean).join(' · ') || x.codec.toUpperCase();
  async function setSub(which, quiet) {
    if (!cur) return;
    const c = cur;
    if (!which) { c.sub = null; c.cues = []; paintSubs(abs()); if (!quiet) osd('Subtitles off'); repaintSettings(); return; }
    if (!quiet) osd('Loading subtitles…');
    try {
      const cues = await api.vpSubs(c.id, which);
      if (c !== cur) return;
      c.sub = which; c.cues = cues;
      repaintSettings();
      const x = which.file != null ? (c.info.external || []).find((e) => e.file === which.file) : c.info.subs[which.n];
      if (!quiet) osd(`Subtitles: ${which.file != null ? x.title : subName(x)}`);
      paintSubs(abs());
    } catch (e) { if (!quiet) osd(clean(e)); }
  }
  const subChoices = () => cur ? [null, ...cur.info.subs.filter((x) => !x.picture).map((x) => ({ n: x.n })), ...(cur.info.external || []).map((x) => ({ file: x.file }))] : [];
  const same = (a, b) => (!a && !b) || (a && b && a.n === b.n && a.file === b.file);
  const subNow = () => { if (!cur || !cur.sub) return 'Off'; if (cur.sub.file != null) { const x = (cur.info.external || []).find((e) => e.file === cur.sub.file); return x ? x.title : 'File'; } const x = cur.info.subs[cur.sub.n]; return x ? subName(x) : 'On'; };
  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  let subShown = '';
  function paintSubs(t) {
    const st = t - ((cur && cur.subDelay) || 0); // (subtitles moved by hand: later is +)
    const on = cur && cur.cues.length ? cur.cues.filter((c) => st >= c.start && st < c.end) : [];
    const html = on.map((c) => `<span dir="auto">${esc(c.text).replace(/&lt;(\/?)(i|b|u)&gt;/g, '<$1$2>').replace(/\n/g, '<br>')}</span>`).join('<br>');
    if (!html && subShown === 'sample') return; // (the subtitle look's example line, for a moment)
    if (html !== subShown) { $('vp-subs').innerHTML = html; subShown = html; }
  }

  // Screenshot: the frame at this moment, full size, from the original (main.js).
  async function shot() {
    if (!cur || !cur.info.video) return;
    try { const p = await api.vpShot(cur.id, abs()); osd('Screenshot saved', { label: 'Show', fn: () => api.showItem(p) }, 4000); } catch (e) { osd(clean(e)); }
  }

  // The A-B loop: first press sets the start, the second the end (it loops), the third clears it.
  function loopKey() {
    if (!cur) return;
    const [A, B] = cur.ab, t = abs();
    if (A == null) { cur.ab = [t, null]; osd(`Loop start ${clock(t)}: press L (or A-B) again at the end`); }
    else if (B == null) {
      if (Math.abs(t - A) < 0.5) { osd('The loop needs to be longer'); return; }
      cur.ab = t > A ? [A, t] : [t, A];
      osd(`Looping ${clock(cur.ab[0])} – ${clock(cur.ab[1])}`, { label: '✂ Trim this', fn: toTrim }, 4000);
      seekTo(cur.ab[0]);
    } else { cur.ab = [null, null]; osd('Loop off'); }
    paintAB();
  }
  function toTrim() {
    if (!cur || cur.ab[1] == null || !window.Trimmer) return;
    video.pause();
    const range = cur.ab.slice();
    if (pipWin) dock(false);
    if (api.vpMini) api.vpMini({ focus: true }).catch(() => {});
    if (window.NabbitMode) window.NabbitMode.set('toolbox');
    window.Trimmer.open(cur.file, range);
  }

  // Full screen: the whole screen, taskbar and all (the window goes full screen: main.js, as the
  // visualizer does; the page's own full screen can't cover the taskbar on a glass window), the player
  // filling it.
  const isFull = () => stage.classList.contains('vp-full');
  function full(on = !isFull()) {
    if (pipWin) { dock(true); if (!on) return; }
    stage.classList.toggle('vp-full', on);
    document.body.classList.toggle('vp-fullscreen', on);
    ico($('vp-full'), on ? 'unfull' : 'full');
    $('vp-full').setAttribute('aria-label', on ? 'Leave full screen' : 'Full screen');
    if (api.winFullscreen) api.winFullscreen(on).catch(() => {});
    else if (on) stage.requestFullscreen().catch(() => {}); else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    stage.focus({ preventScroll: true });
  }
  $('vp-full').onclick = () => full();

  // Frame by frame (paused): , and .
  function frame(d) {
    if (!cur || !cur.info.video) return;
    video.pause();
    const f = 1 / (cur.info.video.fps || 30);
    seekTo(abs() + d * f);
    osd(`Frame ${d > 0 ? '→' : '←'} ${clock(abs())}.${String(Math.floor((abs() % 1) * 1000)).padStart(3, '0')}`);
  }

  // ---------- Messages over the picture (OSD) ----------
  let osdT = 0;
  function osd(text, act, ms = 1600) {
    const pages = homeOn && !pipWin; // (nothing playing to show it over: along the bottom of the page)
    if (pages) ms = Math.max(ms, 3000);
    const el = pages ? toast : $('vp-osd');
    el.textContent = '';
    el.append(h('span', null, text));
    if (act) { const b = h('button', 'vp-osd-b', act.label); b.type = 'button'; b.onclick = (e) => { e.stopPropagation(); el.classList.remove('on'); act.fn(); }; el.append(b); }
    el.classList.add('on');
    clearTimeout(osdT);
    osdT = setTimeout(() => el.classList.remove('on'), ms);
  }
  function busy(text) { $('vp-busy').classList.toggle('hidden', !text); $('vp-busy-text').textContent = text || ''; }

  // ---------- Settings (⚙): speed, sound track, subtitles, the A-B loop, screenshot, keys ----------
  // A panel over the controls: each setting with what it is now; one opens its own list (‹ back).
  let modeText = '', setView = null; // the panel's view: 'main', 'audio', 'subs' (null: closed)
  const gear = $('vp-gear');
  function settingsRows(view) {
    if (!cur) return [];
    if (cur.follow) return [
      { label: 'Back to the music player', fn: () => { closeSettings(); if (isFull()) full(false); if (window.NabbitMode) window.NabbitMode.set('player'); } },
      { label: 'Keyboard shortcuts', key: '?', fn: () => { closeSettings(); keysHelp(); } },
    ];
    const i = cur.info;
    if (view === 'audio') return i.audio.map((x, n) => ({ label: trackName(x, n), on: n === cur.a, fn: () => { setAudio(n); openSettings('audio'); } })).concat(i.audio.length ? [] : [{ label: 'No sound in this video', off: true }], [
      { head: 'Sound' },
      ...(sfxCan() ? [{ label: 'Sound effects', value: sfxOn && sfx ? sfx.summary() : 'Off', to: 'sfx' }] : []),
      { label: 'Timing', value: timingShort(), to: 'timing' },
    ]);
    if (view === 'speed' && sp.mode === 'pitch') return PITCHES.map(([p, label]) => ({ label, p, on: Math.abs(semi() - p) < 0.05, fn: () => { spWake(); setSemi(p); markSpeed(); } }));
    if (view === 'speed') return SPEEDS.map((x) => ({ label: x === 1 ? 'Normal' : `${x}×`, x, on: Math.abs(rate() - x) < 0.005, fn: () => { spWake(); setSpeedPct((x - 1) * 100); markSpeed(); } }));
    if (view === 'subs') {
      const rows = [{ label: 'Off', on: !cur.sub, fn: () => { setSub(null); } }];
      for (const x of i.subs) rows.push({ label: subName(x) + (x.picture ? ' (pictures: not yet)' : ''), on: same(cur.sub, { n: x.n }), off: x.picture, fn: () => { setSub({ n: x.n }); } });
      for (const x of i.external || []) rows.push({ label: `${x.title} (file)`, on: same(cur.sub, { file: x.file }), fn: () => { setSub({ file: x.file }); } });
      if (rows.length === 1) rows.push({ label: 'None in this video', off: true });
      rows.push({ head: 'How they look' },
        { label: 'Look', value: look.size === 1 && look.bg === LOOK0.bg && look.pos === LOOK0.pos ? 'As it was' : `${Math.round(look.size * 100)}%`, to: 'look' },
        { label: 'Timing', value: timingShort(), to: 'timing' });
      return rows;
    }
    const stay = (v, fn) => () => { fn(); openSettings(v); };
    if (view === 'timing') return [
      { label: 'Subtitles earlier', value: secs(cur.subDelay), key: 'G', fn: stay('timing', () => nudge('s', -0.1)) },
      { label: 'Subtitles later', value: secs(cur.subDelay), key: 'H', fn: stay('timing', () => nudge('s', 0.1)) },
      { label: 'Sound earlier', value: secs(cur.audioDelay), key: '-', fn: stay('timing', () => nudge('a', -0.05)) },
      { label: 'Sound later', value: secs(cur.audioDelay), key: '=', fn: stay('timing', () => nudge('a', 0.05)) },
      { label: 'Back to as it was', off: !cur.subDelay && !cur.audioDelay, fn: stay('timing', () => { nudge('s', -cur.subDelay); nudge('a', -cur.audioDelay); }) },
    ];
    if (/^fx:/.test(view)) { const v = window.ReshadeFx && window.ReshadeFx.view(Number(view.slice(3)), fxCtx()); return v ? v.rows : []; }
    if (view === 'picture') {
      const rows = [{ label: 'Back to as it was', off: picPlain(), fn: () => { picAdj = { ...ADJ0 }; savePicture(); applyPicture(); openSettings('picture'); } }];
      if (window.ReshadeFx && api.vpFxPick) rows.push(...window.ReshadeFx.rows(fxCtx()));
      return rows;
    }
    if (view === 'sfx') return [
      { label: 'Off', on: !sfxOn, fn: () => { setSfx(false); openSettings('sfx'); } },
      { label: 'On: the music player\'s effects', on: sfxOn, fn: () => { setSfx(true); openSettings('sfx'); } },
      ...(pipWin ? [] : [{ label: 'Change the effects…', off: !sfxOn, fn: () => { const g = gear; closeSettings(); window.PlayerFx.openPanel(g); } }]),
    ];
    if (view === 'about') {
      const y = cur.yt;
      if (!y) return [];
      return [
        { label: 'Open on YouTube, from here', value: clock(abs()), fn: () => { if (api.openExternal) api.openExternal(`${y.url}${y.url.includes('?') ? '&' : '?'}t=${Math.floor(abs())}s`).catch(() => {}); } },
        { label: 'Copy its link', fn: () => { navigator.clipboard.writeText(y.url).then(() => osd('Link copied')).catch(() => {}); } },
      ];
    }
    if (view === 'look') return [
      { label: 'Bigger', value: `${Math.round(look.size * 100)}%`, fn: stay('look', () => setLook({ size: look.size + 0.1 })) },
      { label: 'Smaller', value: `${Math.round(look.size * 100)}%`, fn: stay('look', () => setLook({ size: look.size - 0.1 })) },
      { label: 'Background darker', value: `${Math.round(look.bg * 100)}%`, fn: stay('look', () => setLook({ bg: look.bg + 0.15 })) },
      { label: 'Background lighter', value: `${Math.round(look.bg * 100)}%`, fn: stay('look', () => setLook({ bg: look.bg - 0.15 })) },
      { label: 'Higher', value: `${look.pos}%`, fn: stay('look', () => setLook({ pos: look.pos + 3 })) },
      { label: 'Lower', value: `${look.pos}%`, fn: stay('look', () => setLook({ pos: look.pos - 3 })) },
      { label: 'Back to as it was', fn: stay('look', () => setLook({ ...LOOK0 })) },
    ];
    const [A, B] = cur.ab;
    // More, in groups: the picture; playing; this video (a YouTube download); the rest. In a small
    // window (the mini player), subtitles, sound track and speed too: their own buttons don't fit there.
    const rows = [];
    if (tight()) rows.push(
      { head: 'Sound and subtitles' },
      { label: 'Subtitles', value: subNow(), to: 'subs' },
      { label: 'Sound track', value: i.audio[cur.a] ? (i.audio[cur.a].title || i.audio[cur.a].lang || trackName(i.audio[cur.a], cur.a)) : 'None', to: 'audio' },
      { label: 'Speed and pitch', value: `${pctText()}${semi() ? ` ♪${semiText(semi())}` : ''}`, to: 'speed' },
    );
    if (i.video) rows.push(
      { head: 'Picture' },
      { label: 'Colour and effects', value: picPlain() && !fxEffects.list.some((e) => e.on) ? 'As it is' : [picPlain() ? '' : 'adjusted', ...fxEffects.list.filter((e) => e.on).map((e) => e.name)].filter(Boolean).join(', '), to: 'picture' },
      { label: 'Fit', value: fillOn ? 'Fill the screen (edges cut)' : 'Whole picture', key: 'Z', fn: () => { toggleFill(); } },
      { label: 'Trim black bars', value: trimOn ? 'On' : 'Off', fn: () => { trimOn = !trimOn; try { localStorage.setItem('vp.trim', trimOn ? '1' : '0'); } catch { /* not kept */ } placeTrim(); placeGlow(); repaintSettings(); } },
      { label: 'Ambient glow', value: glowOn ? 'On' : 'Off', fn: () => { glowOn = !glowOn; try { localStorage.setItem('vp.glow', glowOn ? '1' : '0'); } catch { /* not kept */ } repaintSettings(); } },
    );
    rows.push(
      { head: 'Playing' },
      { label: 'A-B loop', value: A == null ? 'Off' : B == null ? `From ${clock(A)}: set the end` : `${clock(A)} – ${clock(B)}`, key: 'L', fn: () => { loopKey(); } },
      ...(B != null ? [{ label: '✂ Trim this part', fn: () => { closeSettings(); toTrim(); } }] : []),
      { label: 'Play the next one by itself', value: autoNext ? 'On' : 'Off', fn: () => { autoNext = !autoNext; try { localStorage.setItem('vp.autonext', autoNext ? '1' : '0'); } catch { /* not kept */ } repaintSettings(); } },
      ...(i.video ? [{ label: 'Mini player', key: 'I', fn: () => { closeSettings(); miniPlayer(); } }] : []),
    );
    if (cur.yt) {
      rows.push({ head: 'This video' }, { label: 'About this video', value: cur.yt.channel || '', to: 'about' });
      const hl = (cur.sb || []).find((g) => g.cat === 'poi_highlight');
      if (hl && sbMode !== 'off') rows.push({ label: 'Jump to the highlight', value: clock(hl.a), fn: () => { closeSettings(); seekTo(hl.a); } });
      rows.push({ label: 'SponsorBlock', value: `${{ auto: 'Skips them on its own', button: 'A skip button', off: 'Off' }[sbMode]}${cur.sb && cur.sb.length ? '' : ' · none marked'}`, fn: () => {
        sbMode = { button: 'auto', auto: 'off', off: 'button' }[sbMode];
        try { localStorage.setItem('vp.sb', sbMode); } catch { /* not kept */ }
        paintMarks(); sbCheck(); repaintSettings();
      } });
    }
    rows.push(
      { head: 'More' },
      ...(i.video ? [{ label: 'Screenshot', key: 'S', fn: () => { closeSettings(); shot(); } }] : []),
      { label: 'Keyboard shortcuts', key: '?', fn: () => { closeSettings(); keysHelp(); } },
    );
    return rows;
  }
  const timingShort = () => (cur.subDelay || cur.audioDelay ? [cur.subDelay ? `subtitles ${secs(cur.subDelay)}` : '', cur.audioDelay ? `sound ${secs(cur.audioDelay)}` : ''].filter(Boolean).join(', ') : 'As it is');
  const VIEWS = { main: 'More', audio: 'Sound track', subs: 'Subtitles', speed: 'Speed and pitch', timing: 'Timing', look: 'Subtitle look', picture: 'Colour and effects', about: 'About this video', sfx: 'Sound effects' };
  // (not room for every button: subtitles, sound track, speed and the 10 s jumps go into More)
  const tight = () => stage.classList.contains('tight');
  function fit() {
    const w = stage.clientWidth - (epsOn ? $('vp-eps').offsetWidth : 0), t = w > 0 && w < 740;
    if (t === tight()) return;
    stage.classList.toggle('tight', t);
    if (setView) closeSettings();
  }
  new ResizeObserver(() => fit()).observe(stage);
  // (the way in: ['subs', 'timing']; the first is the button it opened from, ‹ goes back along it)
  let setPath = [];
  const menuBtns = () => [...stage.querySelectorAll('.vp-b[data-menu]')];
  const setBack = () => (setPath.length > 1 ? setPath[setPath.length - 2] : null);
  function openSettings(view = 'main') {
    if (!cur) return;
    const at = setPath.indexOf(view);
    if (at >= 0) setPath.length = at + 1; else setPath.push(view);
    let m = stage.querySelector('.vp-set');
    const fresh = !m;
    if (!m) { m = h('div', 'vp-menu vp-set'); m.setAttribute('role', 'menu'); stage.append(m); }
    setView = view;
    m.textContent = '';
    // (one ReShade effect's own view: its settings)
    const fxv = !window.ReshadeFx ? null : /^fx:(\d+)$/.test(view) ? window.ReshadeFx.view(Number(view.slice(3)), fxCtx()) : view === 'fxlib' && window.ReshadeFx.library ? window.ReshadeFx.library(fxCtx()) : null;
    if ((/^fx:/.test(view) || view === 'fxlib') && !fxv) { openSettings('picture'); return; }
    const name = fxv ? fxv.title : VIEWS[view], to = setBack();
    m.setAttribute('aria-label', name);
    if (to) {
      const back = h('button', 'vp-set-back', `‹ ${name}`);
      back.type = 'button';
      back.onclick = () => openSettings(to);
      m.append(back);
    } else m.append(h('div', 'vp-set-t', name));
    if (fxv) m.append(fxv.el);
    if (view === 'speed') { m.append(speedUi()); paintSpeed(); }
    if (view === 'picture') m.append(pictureUi());
    if (view === 'about') m.append(aboutUi());
    for (const r of fxv && view === 'fxlib' ? fxv.rows : settingsRows(view)) {
      if (r.head) { m.append(h('div', 'vp-set-h', r.head)); continue; }
      const b = h('button', `vp-set-row${r.on ? ' on' : ''}`);
      b.type = 'button';
      b.setAttribute('role', r.on == null ? 'menuitem' : 'menuitemradio');
      if (r.on != null) b.setAttribute('aria-checked', String(!!r.on));
      if (r.off) b.disabled = true;
      if (r.x) b.dataset.x = String(r.x);
      if (r.p != null) b.dataset.p = String(r.p);
      b.append(h('span', 'vp-set-l', r.label));
      if (r.value != null) b.append(h('span', 'vp-set-v', r.value));
      if (r.to) b.append(h('span', 'vp-set-c', '›'));
      else if (r.key) b.append(h('kbd', 'vp-set-k', r.key));
      b.onclick = () => { if (r.to) openSettings(r.to); else if (r.fn) r.fn(); };
      m.append(b);
    }
    if (view === 'main' && cur.follow) m.append(h('div', 'vp-set-foot', `Following the song (its sound: the music player) · ${cur.follow.from}`));
    else if (view === 'main') for (const t of [metaText, modeText]) if (t) m.append(h('div', 'vp-set-foot', t));
    for (const b of menuBtns()) { const on = b.dataset.menu === setPath[0]; b.classList.toggle('on', on); b.setAttribute('aria-expanded', String(on)); }
    idleShow();
    if (fresh) { const w = here().defaultView; setTimeout(() => w.addEventListener('pointerdown', outside, true)); }
    (m.querySelector('.vp-set-row.on:not(:disabled)') || m.querySelector('button:not(:disabled)'))?.focus({ preventScroll: true });
  }
  function closeSettings() {
    const m = stage.querySelector('.vp-set');
    if (m) m.remove();
    setView = null;
    setPath = [];
    for (const b of menuBtns()) { b.classList.remove('on'); b.setAttribute('aria-expanded', 'false'); }
    if (!video.paused) idleArm();
    for (const w of [window, pipWin]) if (w) w.removeEventListener('pointerdown', outside, true);
  }
  function outside(e) { const m = stage.querySelector('.vp-set'); if (m && !m.contains(e.target) && !(e.target.closest && e.target.closest('.vp-b[data-menu], .dd-pop'))) { closeSettings(); menuShut = performance.now(); } }
  // (what it shows changed while it's open: painted again, the same view)
  function repaintSettings() { if (setView) { const f = here().activeElement && stage.querySelector('.vp-set') && stage.querySelector('.vp-set').contains(here().activeElement) ? [...stage.querySelectorAll('.vp-set button')].indexOf(here().activeElement) : -1; openSettings(setView); if (f >= 0) stage.querySelectorAll('.vp-set button')[f]?.focus({ preventScroll: true }); } }
  for (const b of menuBtns()) b.onclick = () => { const same = setPath[0] === b.dataset.menu; closeSettings(); if (!same) openSettings(b.dataset.menu); };
  // In the panel: ↑ ↓ to move, → or Enter into a list, ← back, Esc closes.
  stage.addEventListener('keydown', (e) => {
    const m = stage.querySelector('.vp-set');
    if (!m || !m.contains(e.target)) return;
    if (e.target.matches('input[type=text]')) return; // (typing the speed)
    // [ ] and Backspace: the speed, here too (the slider moves with them)
    if (e.key === '[' || e.key === ']') { e.preventDefault(); e.stopPropagation(); stepSpeed(e.key === ']' ? 1 : -1); return; }
    if (e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); resetSpeed(); return; }
    const bs = [...m.querySelectorAll('button:not(:disabled), input:not(:disabled)')], i = bs.indexOf(here().activeElement);
    if (e.target.matches('input[type=range]') && (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Home' || e.key === 'End')) { e.stopPropagation(); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); bs[(i + (e.key === 'ArrowDown' ? 1 : bs.length - 1)) % bs.length].focus(); }
    else if (e.key === 'ArrowRight' && here().activeElement.querySelector('.vp-set-c')) { e.preventDefault(); here().activeElement.click(); }
    else if (e.key === 'ArrowLeft' && setBack()) { e.preventDefault(); openSettings(setBack()); }
    else if (e.key === 'Escape') { e.preventDefault(); if (setBack()) openSettings(setBack()); else { const b = menuBtns().find((x) => x.dataset.menu === setPath[0]) || gear; closeSettings(); b.focus(); } }
    else if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Tab') return;
    e.stopPropagation();
  });

  $('vp-eps').addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    if (e.target.matches('select, .dd *')) return;
    e.preventDefault(); e.stopPropagation();
    const rs = [...$('vp-eps').querySelectorAll('.vp-ep-row')], i = rs.indexOf(here().activeElement), to = rs[Math.max(0, Math.min(rs.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))];
    if (to) { to.focus({ preventScroll: true }); to.scrollIntoView({ block: 'nearest' }); }
  });

  // ---------- Controls hide while it plays and the mouse is still ----------
  let idleT = 0;
  const idleSet = (on) => { if (stage.classList.contains('idle') === on) return; stage.classList.toggle('idle', on); overVideo(); };
  const idleShow = () => { idleSet(false); clearTimeout(idleT); };
  const idleArm = () => { idleShow(); idleT = setTimeout(() => { if (!video.paused && !stage.querySelector('.vp-menu') && !epsOn && !stage.matches(':focus-within .vp-ctrl *') && !stage.querySelector('.vp-ctrl:hover, .vp-top:hover .vp-back:hover')) idleSet(true); }, 2500); };
  stage.addEventListener('pointermove', () => { if (!video.paused) idleArm(); else idleShow(); });
  stage.addEventListener('pointerleave', () => { if (video.paused || setView || epsOn) return; if (pipWin) { clearTimeout(idleT); idleT = setTimeout(() => { if (!video.paused && !setView) idleSet(true); }, 500); } else idleArm(); });
  // The window's own buttons sit over the picture: light, and faded with the controls (main.js).
  let overWas = '';
  function overVideo() {
    const st = !document.body.classList.contains('vp-watching') || pipWin ? '' : stage.classList.contains('idle') ? 'hide' : 'show';
    document.body.classList.toggle('vp-idle', st === 'hide');
    if (st === overWas) return;
    overWas = st;
    if (api.winOverVideo) api.winOverVideo(st).catch(() => {});
  }

  // ---------- Episodes: the show's seasons and episodes (or the folder's videos), beside the picture ----------
  let epsOn = false, epsSeason = null, epsSig = '';
  const epsShow = () => (cur && !cur.follow && shows ? shows.shows.find((x) => x.seasons.some((n) => n.eps.some((e) => e.file === cur.file))) : null) || null;
  // (a video that isn't an episode: the others in its folder, by name)
  const epsFolder = () => (cur && !cur.follow && shows ? shows.rest.filter((f) => dirOf(f.file) === dirOf(cur.file)).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })) : []);
  function toggleEps(on = !epsOn) {
    if (on && (pipWin || $('vp-b-eps').classList.contains('hidden'))) return;
    const was = epsOn;
    epsOn = on;
    if (on) closeSettings();
    stage.classList.toggle('eps-open', on);
    fit();
    $('vp-eps').inert = !on;
    $('vp-b-eps').classList.toggle('on', on);
    $('vp-b-eps').setAttribute('aria-expanded', String(on));
    epsSig = '';
    paintEps();
    if (on) { const a = $('vp-eps').querySelector('.vp-ep-row.on') || $('vp-eps').querySelector('.vp-ep-row'); if (a) { a.scrollIntoView({ block: 'center' }); a.focus({ preventScroll: true }); } } else if (was) { stage.focus({ preventScroll: true }); if (!video.paused) idleArm(); }
  }
  function paintEps() {
    const x = epsShow(), fold = x ? [] : epsFolder(), any = x ? x.count > 1 : fold.length > 1, b = $('vp-b-eps');
    b.classList.toggle('hidden', !any);
    b.title = x ? 'Episodes (E)' : 'More from this folder (E)';
    b.setAttribute('aria-label', x ? 'Episodes' : 'More from this folder');
    if (!any) { if (epsOn) toggleEps(false); return; }
    if (!epsOn) return;
    const sn = x && (x.seasons.find((n) => n.n === epsSeason) || x.seasons.find((n) => n.eps.some((e) => e.file === cur.file)));
    const items = x ? sn.eps : fold;
    const sig = JSON.stringify([cur.file, x && [x.key, sn.n], items.map((f) => [f.file, f.seen && [f.seen.done, Math.round(f.seen.t / 30)]])]);
    if (sig === epsSig) return;
    epsSig = sig;
    const el = $('vp-eps'), keep = el.querySelector('.vp-eps-l') ? el.querySelector('.vp-eps-l').scrollTop : 0;
    el.textContent = '';
    const hd = h('div', 'vp-eps-h');
    if (x && x.seasons.length > 1) {
      const s = h('select');
      s.setAttribute('aria-label', 'Season');
      for (const n of x.seasons) { const o = h('option', null, n.n === 0 ? 'Specials' : `Season ${n.n}`); o.value = String(n.n); s.append(o); }
      s.value = String(sn.n);
      s.onchange = () => { epsSeason = Number(s.value); paintEps(); el.querySelector('.vp-eps-l').scrollTop = 0; };
      hd.append(s);
    } else hd.append(h('b', null, x ? (sn.n === 0 ? 'Specials' : `Season ${sn.n}`) : 'In this folder'));
    const no = h('button', 'vp-b');
    no.type = 'button';
    no.title = 'Close (Esc)';
    no.setAttribute('aria-label', 'Close');
    no.onclick = () => toggleEps(false);
    hd.append(ico(no, 'close'));
    const l = h('div', 'vp-eps-l');
    for (const f of items) {
      const on = f.file === cur.file, r = h('button', `vp-ep-row${on ? ' on' : ''}`);
      r.type = 'button';
      if (on) r.setAttribute('aria-current', 'true');
      const p = pic(() => api.vpStill(f.file, '0.3'));
      if (f.seen && f.seen.d) bar(p, f.seen.done ? 1 : f.seen.t / f.seen.d);
      const t = h('span', 'vp-ep-t');
      t.append(h('b', null, x ? `${f.ep}${f.ep2 ? `–${f.ep2}` : ''}. ${f.title || `Episode ${f.ep}`}` : f.movie ? f.movie.title : f.name.replace(/\.[^.]+$/, '')),
        h('small', null, on ? 'Playing' : f.seen && f.seen.done ? 'Watched' : f.seen && f.seen.d && f.seen.t > 10 ? `${clock(f.seen.d - f.seen.t)} left` : x ? epCode(f) : size(f.size)));
      r.append(p, t);
      r.onclick = () => { if (!on) load(f.file); };
      l.append(r);
    }
    el.append(hd, l);
    l.scrollTop = keep;
  }
  $('vp-b-eps').onclick = () => toggleEps();

  // ---------- Keys (in the Video section, not while typing) ----------
  const KEYS = [['Space / K', 'Play / pause'], ['← →', 'Back / forward 5 s'], ['Shift + ← →', '1 s'], ['↑ ↓', 'Volume'], ['M', 'Mute'], ['[ ]', 'Speed (or pitch) down / up'], ['Backspace', 'Normal speed and pitch'],
    [', .', 'A frame back / forward (paused)'], ['N P', 'Next / previous video'], ['E', 'Episodes'], ['A', 'Next sound track'], ['C', 'Next subtitles'], ['G H', 'Subtitles 0.1 s earlier / later'], ['- =', 'Sound 0.05 s earlier / later'],
    ['L', 'A-B loop: start, end, off'], ['S', 'Screenshot'], ['Z', 'Whole picture / fill the screen'], ['I', 'Mini player'], ['F', 'Full screen'], ['0 – 9', 'Jump to 0 – 90%'], ['?', 'These keys']];
  function keysHelp() {
    const k = $('vp-keys');
    if (!k.classList.contains('hidden')) { k.classList.add('hidden'); return; }
    k.textContent = '';
    const t = h('table');
    for (const [a, b] of KEYS) { const tr = h('tr'); tr.append(h('th', null, a), h('td', null, b)); t.append(tr); }
    k.append(h('b', null, 'Keys'), t);
    k.classList.remove('hidden');
  }
  // ---------- Home: arrow keys (and a game controller) move between the cards ----------
  const NAV = '.vp-nav-b, .mtv-chips button, .mtv-back, .mtv-card, .mtv-person, .mtv-ep-pic, .mtv-stab, .mtv-hero .primary, .mtv-top .mtv-acts button, .vh-card:not(.vh-dl), .vh-ep, .vh-hero-b button, .vh-page-h .vh-hbtn, .vh-more, .vh-fold-h, .vh-tabs button, .vh-back, .vh-ch-btns button';
  const navTargets = () => [...$('vp-nav').children, ...homeEl.querySelectorAll(NAV)].filter((x) => x.offsetParent !== null && !x.disabled);
  function homeMove(dir) {
    const all = navTargets();
    if (!all.length) return;
    homeEl.classList.add('vh-kbd');
    const a = document.activeElement;
    const go = (b) => { b.focus({ preventScroll: true }); b.scrollIntoView({ block: 'nearest', inline: 'nearest' }); };
    if (!all.includes(a)) { go(all[0]); return; }
    // (the nearest one that way: straight ahead counts more than off to the side)
    const r = a.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const [dx, dy] = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] }[dir];
    let best = null, bs = Infinity;
    for (const b of all) {
      if (b === a) continue;
      const q = b.getBoundingClientRect(), vx = q.left + q.width / 2 - cx, vy = q.top + q.height / 2 - cy;
      const along = vx * dx + vy * dy;
      if (along <= 4) continue;
      const score = along + Math.abs(vx * dy - vy * dx) * 2.5;
      if (score < bs) { bs = score; best = b; }
    }
    if (best) go(best);
  }
  // Back a step: out of a search, a show or a channel, to the page it was opened from.
  function homeBack() {
    if (homeQ) { clearQ(); homeSig = ''; paintHome(); return true; }
    if (!homeShow && !homeChannel) return false;
    homeShow = null; homeChannel = null; homeSig = '';
    paintHome();
    homeEl.scrollTop = listAt;
    return true;
  }
  function backBtn() {
    const b = h('button', 'vh-back', `‹ ${pageName(page)}`);
    b.type = 'button';
    b.title = 'Back (Backspace)';
    b.onclick = () => homeBack();
    return b;
  }
  $('vp-home').addEventListener('pointerdown', () => $('vp-home').classList.remove('vh-kbd'));
  function homeNav(e) {
    if (!homeOn || e.ctrlKey || e.metaKey || e.altKey) return false;
    if (e.target.closest && e.target.closest('input, textarea, select, [contenteditable], .vp-menu, .set-modal')) return false;
    const dir = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' }[e.key];
    if (dir) { e.preventDefault(); homeMove(dir); return true; }
    if (e.key === '/') { e.preventDefault(); qIn.focus(); return true; }
    if (page === 'mtv' && !homeQ && window.MoviesTv) { if (window.MoviesTv.key(e)) { e.preventDefault(); return true; } return false; }
    if (e.key === 'Backspace' && homeBack()) { e.preventDefault(); return true; }
    return false;
  }
  // A controller (Xbox / PlayStation layout): the D-pad or left stick moves (on the home page) or seeks
  // and sets the volume (playing); A picks / plays or pauses; B goes back (to home); Start plays.
  let padRAF = 0, padRep = 0;
  const padWas = {};
  function padLoop() {
    padRAF = 0;
    const pads = navigator.getGamepads ? [...navigator.getGamepads()].filter(Boolean) : [];
    if (!pads.length) return;
    padRAF = requestAnimationFrame(padLoop);
    if (!document.body.classList.contains('mode-video') || !document.hasFocus()) return;
    const p = pads[0], b = (i) => !!(p.buttons[i] && p.buttons[i].pressed);
    const ax = p.axes[0] || 0, ay = p.axes[1] || 0;
    const dir = b(12) || ay < -0.6 ? 'up' : b(13) || ay > 0.6 ? 'down' : b(14) || ax < -0.6 ? 'left' : b(15) || ax > 0.6 ? 'right' : null;
    const now = performance.now();
    if (dir && (dir !== padWas.dir || now > padRep)) { padRep = now + (dir === padWas.dir ? 150 : 400); padDir(dir); }
    padWas.dir = dir;
    for (const [i, fn] of [[0, padA], [1, padB], [9, padStart]]) { const on = b(i); if (on && !padWas[i]) fn(); padWas[i] = on; }
  }
  function padDir(dir) {
    if (homeOn) { homeMove(dir); return; }
    if (!cur) return;
    if (dir === 'left' || dir === 'right') { seekTo(abs() + (dir === 'right' ? 10 : -10)); osd(dir === 'right' ? '+10 s' : '−10 s'); return; }
    vol = Math.max(0, Math.min(1, vol + (dir === 'up' ? 0.05 : -0.05)));
    muted = false;
    paintVol();
    osd(`Volume ${Math.round(vol * 100)}%`);
  }
  function padA() {
    if (homeOn) { const a = document.activeElement; if (a && a.matches(NAV)) a.click(); else homeMove('down'); return; }
    playPause();
  }
  function padB() { if (homeOn) { if (!(page === 'mtv' && !homeQ && window.MoviesTv.key({ key: 'Backspace' }))) homeBack(); return; } if (setView) { closeSettings(); return; } if (epsOn) { toggleEps(false); return; } if (isFull()) full(false); else goHome(true); }
  function padStart() { if (homeOn) { if (cur) resumeCur(); return; } playPause(); }
  addEventListener('gamepadconnected', () => { if (!padRAF) padRAF = requestAnimationFrame(padLoop); });
  function onKey(e) {
    if (!(document.body.classList.contains('mode-video') || (pipWin && e.view === pipWin)) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (homeNav(e)) return;
    if (homeOn && !(pipWin && e.view === pipWin)) return;
    if (e.target.closest && e.target.closest('input, textarea, select, [contenteditable], .vp-menu, .set-modal')) return;
    if (e.key === 'Escape' && !$('vp-keys').classList.contains('hidden')) { e.preventDefault(); keysHelp(); return; }
    if (e.key === 'Escape' && epsOn && !homeOn) { e.preventDefault(); toggleEps(false); return; }
    if (e.key === 'Escape' && isFull()) { e.preventDefault(); full(false); return; }
    if (document.querySelector('.set-modal:not(.hidden)')) return;
    const k = e.key;
    const act = {
      ' ': playPause, k: playPause, K: playPause,
      ArrowLeft: () => seekTo(abs() - (e.shiftKey ? 1 : 5)), ArrowRight: () => seekTo(abs() + (e.shiftKey ? 1 : 5)),
      ArrowUp: () => { vol = Math.min(1, vol + 0.05); muted = false; paintVol(); osd(`Volume ${Math.round(vol * 100)}%`); },
      ArrowDown: () => { vol = Math.max(0, vol - 0.05); paintVol(); osd(`Volume ${Math.round(vol * 100)}%`); },
      m: () => $('vp-mute').click(), M: () => $('vp-mute').click(),
      '[': () => stepSpeed(-1), ']': () => stepSpeed(1), Backspace: resetSpeed,
      ',': () => frame(-1), '.': () => frame(1),
      a: () => cur && cur.info.audio.length > 1 && setAudio((cur.a + 1) % cur.info.audio.length), A: () => cur && cur.info.audio.length > 1 && setAudio((cur.a + 1) % cur.info.audio.length),
      c: nextSub, C: nextSub,
      l: loopKey, L: loopKey, s: shot, S: shot, f: full, F: full, '?': keysHelp,
      n: () => playNear('next'), N: () => playNear('next'), p: () => playNear('prev'), P: () => playNear('prev'),
      g: () => nudge('s', -0.1, true), G: () => nudge('s', -0.1, true), h: () => nudge('s', 0.1, true), H: () => nudge('s', 0.1, true),
      '-': () => nudge('a', -0.05, true), '=': () => nudge('a', 0.05, true), '+': () => nudge('a', 0.05, true),
      e: () => toggleEps(), E: () => toggleEps(), z: toggleFill, Z: toggleFill, i: miniPlayer, I: miniPlayer,
      Home: () => seekTo(0), End: () => seekTo(dur() - 1),
    }[k] || (/^[0-9]$/.test(k) && cur ? () => seekTo((Number(k) / 10) * dur()) : null);
    if (!act || (!cur && k !== '?')) return;
    if (cur && cur.follow && /^[aAcCeElLsSnNpPgGhH,.\[\]=+-]$|^Backspace$/.test(k)) { e.preventDefault(); osd('Not for a music video'); return; }
    // (Space on a focused button: that button's own click, not play / pause too)
    if (k === ' ' && e.target.closest && e.target.closest('button') && e.target !== stage) return;
    e.preventDefault();
    act();
  }
  document.addEventListener('keydown', onKey);
  function nextSub() {
    const ch = subChoices();
    if (!cur || ch.length < 2) { osd('No subtitles in this video'); return; }
    const i = ch.findIndex((x) => same(x, cur.sub));
    setSub(ch[(i + 1) % ch.length]);
  }



  // ---------- The pages: Home, Shows (a show), Videos, Movies & TV, My list, History ----------
  // Shown when nothing's being watched, and by the arrow over the video (which waits, paused, where it
  // was). Watching: the video fills the window; the arrow goes back to the page you came from.
  let homeOn = true, page = 'home', homeShow = null, homeSeason = null, homeSig = '', homeAt = 0, listAt = 0; // (homeAt: how far down the page was before watching; listAt: before a show or channel opened)
  function paintWatch(inVideo = document.body.classList.contains('mode-video')) {
    document.body.classList.toggle('vp-watching', inVideo && !homeOn);
    overVideo();
  }
  function goHome(on = true) {
    const was = homeOn;
    if (!on && was) homeAt = homeEl.scrollTop;
    homeOn = on;
    $('vp').classList.toggle('home', on);
    paintWatch();
    if (on) {
      if (isFull()) full(false);
      closeSettings();
      if (epsOn) toggleEps(false);
      if (cur && !video.paused && !mini() && !cur.follow) video.pause();
      homeSig = ''; paintHome(); pollDls();
      if (!was) { homeEl.scrollTop = homeAt; refresh(); }
    } else idleArm();
    placeGlow();
  }
  $('vp-home-btn').onclick = () => goHome(true);
  // A 16:9 picture, asked for once it's about to scroll into sight.
  const picIO = new IntersectionObserver((ents) => {
    for (const en of ents) {
      if (!en.isIntersecting) continue;
      picIO.unobserve(en.target);
      const ask = en.target._ask;
      en.target._ask = null;
      if (ask) Promise.resolve().then(ask).then((u) => {
        const url = u && (typeof u === 'string' ? u : u.url);
        if (!url || !en.target.isConnected) return;
        const img = new Image();
        img.alt = '';
        img.decoding = 'async';
        img.onload = () => img.classList.add('in');
        img.src = url;
        en.target.append(img);
        if (en.target._got) en.target._got(url);
      }).catch(() => {});
    }
  }, { rootMargin: '300px' });
  function pic(ask, placeholder) {
    const d = h('div', 'vh-pic');
    if (placeholder) d.append(h('span', 'vh-ph', placeholder));
    if (ask && api.vpStill) { d._ask = ask; picIO.observe(d); }
    return d;
  }
  // While the pointer rests on it (half a second): a run of stills across the video.
  function strip(card, p, file) {
    let timer = 0, wait = 0, img = null, urls = null, i = 0, on = false;
    card.addEventListener('pointerenter', () => {
      on = true;
      clearTimeout(wait);
      wait = setTimeout(async () => {
        if (!api.vpStrip) return;
        if (!urls) urls = await api.vpStrip(file).catch(() => []);
        if (!on || !urls.length) return;
        img = img || p.appendChild(Object.assign(new Image(), { className: 'in', alt: '' }));
        // (the page repainted under the pointer: no "leave" comes, so it stops itself)
        const step = () => { if (!img || !card.isConnected) { clearInterval(timer); return; } img.src = urls[i++ % urls.length]; };
        clearInterval(timer);
        step();
        timer = setInterval(step, 700);
      }, 500);
    });
    card.addEventListener('pointerleave', () => { on = false; clearTimeout(wait); clearInterval(timer); if (img) { img.remove(); img = null; } i = 0; });
  }
  const bar = (p, frac) => { if (frac > 0) { const b = h('i', 'vh-bar'); b.style.width = `${Math.min(100, frac * 100)}%`; p.append(b); } };
  const sec = (title, cls) => { const s = h('section', 'vh-sec'); const hd = h('div', 'vh-h'); hd.append(h('b', null, title)); s.append(hd); const body = h('div', cls); s.append(body); return [s, body, hd]; };
  const nice = (f) => (f.ep ? `${f.ep.show} · ${epCode(f.ep)}` : f.name.replace(/\.[^.]+$/, ''));
  function card(title, sub, p, onClick) {
    const c = h('button', 'vh-card');
    c.type = 'button';
    c.append(p, h('span', 'vh-t', title), h('span', 'vh-s', sub));
    c.onclick = onClick;
    return c;
  }
  // ---------- The home page's own state: search, sort, hide watched, by folder (kept) ----------
  const homePref = { sort: 'new', hide: false, byFolder: false };
  try { Object.assign(homePref, JSON.parse(localStorage.getItem('vp.home') || '{}')); } catch { /* defaults */ }
  const saveHomePref = () => { try { localStorage.setItem('vp.home', JSON.stringify(homePref)); } catch { /* not kept */ } };
  let folded = new Set();
  try { folded = new Set(JSON.parse(localStorage.getItem('vp.homeFold') || '[]')); } catch { /* none */ }
  let homeQ = '', homeAll = false, homeChannel = null, yt = null, dls = [];
  const homeEl = $('vp-home');
  // One search box, over every page: your videos and shows, Movies & TV, YouTube.
  const toolbar = h('div', 'vh-tools'), qBox = h('label', 'vh-q'), qIn = h('input');
  qIn.type = 'search';
  qIn.placeholder = 'Search your videos, films and shows';
  qIn.setAttribute('aria-label', qIn.placeholder);
  const readQ = () => { homeQ = qIn.value.trim().toLowerCase(); findMore(); };
  const clearQ = () => { if (qIn.value) { qIn.value = ''; readQ(); } };
  qIn.oninput = () => { const was = homeQ; readQ(); homeSig = ''; paintHome(); if (!was !== !homeQ) homeEl.scrollTop = 0; };
  qIn.onkeydown = (e) => { if (e.key === 'Enter' && homeQ && !homeEl.querySelector('.vh-body .vh-card, .vh-body .mtv-card')) goYouTube(qIn.value.trim()); if (e.key === 'Escape') { e.stopPropagation(); if (qIn.value) { qIn.value = ''; qIn.oninput(); } else qIn.blur(); } };
  qBox.append(ico(h('span'), 'search'), qIn);
  const luckyBtn = h('button', 'vh-tool');
  luckyBtn.type = 'button';
  luckyBtn.title = 'Play something you haven\'t watched yet';
  luckyBtn.onclick = () => surprise();
  ico(luckyBtn, 'dice').append(h('span', null, 'Surprise me'));
  toolbar.append(qBox, luckyBtn);
  // Following a channel or playlist: its link, and how many of its newest to get now.
  const followBox = h('form', 'vh-follow hidden');
  const fIn = h('input');
  fIn.type = 'url';
  fIn.placeholder = 'A YouTube channel, playlist, or one of its videos';
  fIn.setAttribute('aria-label', 'Channel or playlist link');
  const fGrab = h('select');
  for (const [v, t] of [['3', 'Its newest 3 now'], ['0', 'Only new ones'], ['10', 'Its newest 10 now']]) { const o = h('option', null, t); o.value = v; fGrab.append(o); }
  const fQ = h('select');
  for (const [v, t] of [['best', 'Best quality'], ['1080', '1080p'], ['720', '720p'], ['480', '480p']]) { const o = h('option', null, t); o.value = v; fQ.append(o); }
  const fGo = h('button', 'primary', 'Follow');
  fGo.type = 'submit';
  const fMsg = h('span', 'vh-follow-msg');
  const fNote = h('p', 'vh-follow-note', 'Nabbit checks it a few times a day and downloads new uploads (one at a time, with the pauses in Settings → Video Downloader).');
  const fSubs = h('button', 'vh-hbtn', 'Or bring in your YouTube subscriptions…');
  fSubs.type = 'button';
  fSubs.onclick = () => { followBox.classList.add('hidden'); importSubs(); };
  followBox.append(fIn, fGrab, fQ, fGo, fMsg, fNote, fSubs);
  followBox.onsubmit = async (e) => {
    e.preventDefault();
    const url = fIn.value.trim();
    if (!url) { fIn.focus(); return; }
    fGo.disabled = true;
    fMsg.textContent = 'Looking it up…';
    try {
      const s = await api.ytFollow(url, { grab: Number(fGrab.value), quality: fQ.value });
      fMsg.textContent = `Following ${s.name}`;
      fIn.value = '';
      setTimeout(() => { followBox.classList.add('hidden'); fMsg.textContent = ''; }, 1800);
      refresh();
    } catch (err) { fMsg.textContent = clean(err); }
    fGo.disabled = false;
  };
  const dlBox = h('section', 'vh-sec vh-dls hidden');
  const homeBody = h('div', 'vh-body');
  const mtvEl = h('div', 'vh-mtv hidden');
  const toast = h('div', 'vh-toast');
  toast.setAttribute('role', 'status');
  homeEl.append(toolbar, followBox, homeBody, mtvEl);
  $('vp').append(toast);
  // Words in the search box: on YouTube (the Video Downloader's search: its results there)
  function goYouTube(q) {
    if (!q) return;
    if (window.NabbitMode) window.NabbitMode.set('toolbox');
    const tab = document.querySelector('.tab[data-mode="video"]');
    if (tab && !tab.classList.contains('active')) tab.click();
    const u = $('dl-url'), f = $('dl-form');
    if (!u || !f) return;
    u.value = q;
    f.requestSubmit();
  }

  // ---------- What the home page shows, worked out from your folders and YouTube's details ----------
  const metaOf = (f) => (yt && yt.meta && yt.meta[f]) || null;
  const doneOf = (f) => !!(f.seen && f.seen.done);
  const inDir = (file, dir) => !!dir && file.toLowerCase().startsWith(`${dir.toLowerCase().replace(/[\\/]+$/, '')}${file.includes('\\') ? '\\' : '/'}`);
  const dirOf = (file) => file.replace(/[\\/][^\\/]*$/, '');
  const matchQ = (...xs) => !homeQ || xs.some((x) => String(x || '').toLowerCase().includes(homeQ));
  const hideOk = (f) => !homePref.hide || !doneOf(f);
  const WEEK = 7 * 864e5;
  function homeData() {
    const rest = shows ? shows.rest : [];
    const going = list ? list.going.filter((f) => !(cur && cur.file === f.file)) : [];
    const goingSet = new Set(going.map((f) => f.file));
    const later = rest.filter((f) => (metaOf(f.file) && metaOf(f.file).later) || inDir(f.file, yt && yt.laterDir));
    const laterSet = new Set(later.map((f) => f.file));
    // Channels: the ones you follow, and any with 2 or more of its videos here
    const ch = new Map();
    for (const s of (yt && yt.follows) || []) ch.set(`f:${s.id}`, { key: `f:${s.id}`, name: s.name, follow: s, files: [] });
    const byFeed = new Map(((yt && yt.follows) || []).map((s) => [s.feedId, `f:${s.id}`]));
    for (const f of rest) {
      const m = metaOf(f.file);
      if (!m || laterSet.has(f.file)) continue;
      const key = m.sub && ch.has(`f:${m.sub}`) ? `f:${m.sub}` : byFeed.get(m.channelId) || `c:${m.channelId || m.channel}`;
      if (!ch.has(key)) ch.set(key, { key, name: m.channel || 'A channel', channelId: m.channelId, follow: null, files: [] });
      ch.get(key).files.push({ ...f, yt: m });
    }
    const channels = [...ch.values()].filter((c) => c.follow || c.files.length >= 2);
    for (const c of channels) c.files.sort((a, b) => String(b.yt.uploaded || '').localeCompare(String(a.yt.uploaded || '')) || b.at - a.at);
    const inCh = new Set(channels.flatMap((c) => c.files.map((f) => f.file)));
    const movies = rest.filter((f) => f.movie && !metaOf(f.file) && !laterSet.has(f.file));
    const movieSet = new Set(movies.map((f) => f.file));
    const videos = rest.filter((f) => !laterSet.has(f.file) && !inCh.has(f.file) && !movieSet.has(f.file));
    // Up next: the next episode of each show you're part way through (not one you're in the middle of)
    const upNext = [];
    for (const x of (shows ? shows.shows : []).slice().sort((a, b) => b.at - a.at)) {
      if (!x.watched || x.watched >= x.count) continue;
      const e = x.seasons.flatMap((n) => n.eps).find((y) => y.file === x.upNext);
      if (e && !goingSet.has(e.file) && !doneOf(e) && !(cur && cur.file === e.file)) upNext.push({ show: x, e });
    }
    // Recently added: the last week's, newest first (episodes too)
    const eps = (shows ? shows.shows : []).flatMap((x) => x.seasons.flatMap((n) => n.eps.map((e) => ({ ...e, showName: x.name }))));
    const recent = [...rest, ...eps].filter((f) => Date.now() - f.at < WEEK && !doneOf(f) && !goingSet.has(f.file)).sort((a, b) => b.at - a.at).slice(0, 20);
    return { going, later, channels, movies, videos, upNext, recent };
  }
  const isNew = (f) => Date.now() - (f.at || 0) < WEEK && !doneOf(f) && !(f.seen && f.seen.t > 10);
  function sortVideos(xs) {
    const by = homePref.sort;
    const nm = (f) => f.name.toLowerCase();
    return xs.slice().sort(by === 'name' ? (a, b) => nm(a).localeCompare(nm(b), undefined, { numeric: true })
      : by === 'size' ? (a, b) => b.size - a.size
      : by === 'unwatched' ? (a, b) => doneOf(a) - doneOf(b) || b.at - a.at
      : (a, b) => b.at - a.at);
  }
  // A video's card: its still (a run of them while the pointer rests on it), how far you got, New.
  function videoCard(f, title, sub, at = '0.2') {
    const p = pic(() => api.vpStill(f.file, at));
    if (f.seen && f.seen.d) bar(p, f.seen.done ? 1 : f.seen.t / f.seen.d);
    if (doneOf(f)) p.append(h('span', 'vh-done', 'Watched'));
    else if (isNew(f)) p.append(h('span', 'vh-new', 'New'));
    const c = card(title, sub, p, () => load(f.file));
    c.title = f.file;
    strip(c, p, f.file);
    return c;
  }
  const dateOf = (f) => new Date(f.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
  const ytDate = (d) => (/^\d{8}$/.test(d || '') ? new Date(Number(d.slice(0, 4)), Number(d.slice(4, 6)) - 1, Number(d.slice(6))).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '');
  function surprise() {
    const d = homeData();
    const pool = [...d.upNext.map((u) => u.e.file), ...[...d.videos, ...d.movies, ...d.later, ...d.channels.flatMap((c) => c.files)].filter((f) => !doneOf(f) && !(f.seen && f.seen.t > 10)).map((f) => f.file)];
    if (!pool.length) { osd('Nothing left you haven\'t watched'); return; }
    load(pool[Math.floor(Math.random() * pool.length)]);
  }
  // A select in a shelf's heading (its setting).
  function headSel(label, opts, val, onChange) {
    const l = h('label', 'vh-hsel');
    const s = h('select');
    for (const [v, t] of opts) { const o = h('option', null, t); o.value = String(v); s.append(o); }
    s.value = String(val);
    s.onchange = () => onChange(s.value);
    l.append(h('span', null, label), s);
    return l;
  }
  const headBtn = (label, fn) => { const b = h('button', 'vh-hbtn', label); b.type = 'button'; b.onclick = fn; return b; };

  // ---------- Recommendations (youtube-home.js): your YouTube home feed, or picks without signing in ----------
  // A card downloads the video and starts it when it's ready (⏱: into Watch later instead; ✕: not
  // interested, gone from here).
  let recs = null;
  const getting = new Map(); // video id → { job, later }
  async function loadRecs(force) {
    if (!api.ytRecs) return;
    const r = await api.ytRecs(force === true).catch(() => null);
    if (!r) return;
    recs = r;
    homeSig = '';
    paintHome();
  }
  const views = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}K` : String(n));
  async function getIt(x, toLater) {
    if (getting.has(x.id)) { osd(getting.get(x.id).later ? 'Already on its way to Watch later' : 'Already downloading: it starts when it\'s ready'); return; }
    try {
      const job = await api.ytGet(x.id, { later: !!toLater, title: x.title });
      getting.set(x.id, { job, later: !!toLater });
      osd(toLater ? `Saving for later: ${x.title}` : `Downloading: ${x.title} (it starts when it's ready)`);
    } catch (e) { osd(clean(e)); }
    homeSig = '';
    paintHome();
  }
  if (api.onDone) api.onDone((d) => {
    const hit = [...getting].find(([, g]) => g.job === d.id);
    if (!hit) return;
    getting.delete(hit[0]);
    // (one you picked to watch: started, unless something else is playing now)
    if (d.ok && !hit[1].later && d.output && (homeOn || !cur || video.paused)) load(d.output);
    else if (!d.ok && d.error !== 'Cancelled') osd(`Couldn't download it: ${d.error || ''}`);
    refresh(true);
  });
  function remoteCard(x) {
    const p = h('div', 'vh-pic');
    const img = new Image();
    img.className = 'in';
    img.alt = '';
    img.loading = 'lazy';
    img.referrerPolicy = 'no-referrer';
    img.src = `https://i.ytimg.com/vi/${x.id}/mqdefault.jpg`;
    p.append(img);
    if (x.duration) p.append(h('span', 'vh-dur', clock(x.duration)));
    const g = getting.get(x.id);
    if (g) p.append(h('span', 'vh-new', g.later ? 'Saving for later…' : 'Downloading…'));
    else p.append(h('span', 'vh-play', '⬇'));
    const sub = [x.channel, x.views ? `${views(x.views)} views` : '', x.published ? ago(x.published) : ''].filter(Boolean).join(' · ');
    const c = card(x.title || x.id, sub, p, () => getIt(x, false));
    c.title = `${x.title}\nClick to download it and watch`;
    c.dataset.k = `y:${x.id}`;
    const later = h('button', 'vh-x vh-x2', '⏱');
    later.type = 'button';
    later.title = 'Watch later (download it into Watch later)';
    later.setAttribute('aria-label', `Watch ${x.title} later`);
    later.onclick = (e) => { e.stopPropagation(); getIt(x, true); };
    const no = h('button', 'vh-x', '✕');
    no.type = 'button';
    no.title = 'Not interested (gone from here)';
    no.setAttribute('aria-label', `Not interested in ${x.title}`);
    no.onclick = async (e) => {
      e.stopPropagation();
      await api.ytRecsHide(x.id).catch(() => {});
      for (const gr of recs.groups) gr.items = gr.items.filter((y) => y.id !== x.id);
      homeSig = '';
      paintHome();
    };
    p.append(later, no);
    return c;
  }
  function paintRecs(el) {
    if (!recs || homeQ) return;
    const controls = (hd) => {
      hd.append(headSel('Recommendations', [['account', 'From your YouTube account'], ['public', 'Without signing in'], ['off', 'Off']], recs.mode, async (v) => { recs = await api.ytRecsMode(v).catch(() => recs); homeSig = ''; paintHome(); if (v !== 'off') loadRecs(true); }));
      if (recs.mode !== 'off') hd.append(headBtn(recs.busy ? 'Looking…' : 'Refresh', async (e) => { e.target.textContent = 'Looking…'; await loadRecs(true); }));
    };
    const groups = recs.groups.filter((g) => g.items.length);
    if (recs.mode === 'off' || (!groups.length && !(recs.mode === 'account' && !recs.signedIn))) {
      // (nothing to show yet, or turned off: only the setting, at the end of the page)
      return 'tail';
    }
    let first = true;
    if (recs.mode === 'account' && !recs.signedIn) {
      const [s, row, hd] = sec('Recommended for you', 'vh-row');
      controls(hd);
      const note = h('div', 'vh-recs-note');
      const sign = h('button', 'primary', 'Sign in…');
      sign.type = 'button';
      sign.onclick = async () => { try { await api.ytmSignIn(); } catch { /* closed */ } loadRecs(true); };
      note.append(h('span', null, 'Sign in with your YouTube (YouTube Music) account to see what YouTube recommends you. Until then, these are picks from what you watch.'), sign);
      row.replaceWith(note);
      el.append(s);
      first = false;
    }
    for (const g of groups) {
      const [s, row, hd] = sec(g.title, 'vh-row');
      if (first) { controls(hd); first = false; }
      if (g.key === 'rec' && recs.error) hd.append(h('span', 'vh-err', recs.error));
      if (g.key === 'ytlater') hd.append(headBtn(`Download all ${g.items.length}`, async (e) => { e.target.disabled = true; for (const x of g.items) if (!getting.has(x.id)) await getIt(x, true); }));
      for (const x of g.items.slice(0, 30)) row.append(remoteCard(x));
      el.append(s);
    }
    return '';
  }
  // Your YouTube subscriptions, to follow (picked from a list).
  async function importSubs() {
    const box = h('div', 'vh-modal');
    const panel = h('div', 'vh-modal-p');
    const close = () => box.remove();
    box.onclick = (e) => { if (e.target === box) close(); };
    box.onkeydown = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    panel.append(h('b', null, 'Your YouTube subscriptions'), h('p', 'vh-modal-n', 'Reading them from your YouTube account…'));
    box.append(panel);
    homeEl.append(box);
    let list;
    try { list = await api.ytSubs(); } catch (e) { panel.querySelector('.vh-modal-n').textContent = clean(e); return; }
    panel.textContent = '';
    const fresh = list.filter((c) => !c.followed);
    panel.append(h('b', null, 'Your YouTube subscriptions'), h('p', 'vh-modal-n', fresh.length
      ? `Pick the ones to follow here: their new uploads download for you from now on (nothing older). These are the channels in your subscriptions feed; one that hasn't uploaded in a long while may be missing.`
      : 'You already follow every channel in your subscriptions feed.'));
    const all = h('label', 'vh-modal-all');
    const allBox = h('input');
    allBox.type = 'checkbox';
    all.append(allBox, h('span', null, 'All of them'));
    const ul = h('div', 'vh-modal-l');
    const boxes = [];
    for (const c of fresh) {
      const l = h('label');
      const b = h('input');
      b.type = 'checkbox';
      b.onchange = () => paintN();
      boxes.push([b, c]);
      l.append(b, h('span', null, c.name), h('small', null, `${c.count} recent`));
      ul.append(l);
    }
    allBox.onchange = () => { for (const [b] of boxes) b.checked = allBox.checked; paintN(); };
    const go = h('button', 'primary', 'Follow');
    go.type = 'button';
    const cancel = h('button', 'ghost', 'Cancel');
    cancel.type = 'button';
    cancel.onclick = close;
    const paintN = () => { const n = boxes.filter(([b]) => b.checked).length; go.textContent = n ? `Follow ${n}` : 'Follow'; go.disabled = !n; };
    paintN();
    go.onclick = async () => {
      const pick = boxes.filter(([b]) => b.checked).map(([, c]) => ({ channelId: c.channelId, name: c.name }));
      go.disabled = true;
      go.textContent = `Following ${pick.length}…`;
      const r = await api.ytFollowMany(pick).catch((e) => ({ followed: 0, errors: [clean(e)] }));
      osd(`Following ${r.followed} channel${r.followed === 1 ? '' : 's'}${r.errors.length ? ` (${r.errors.length} couldn't be)` : ''}`);
      close();
      refresh();
    };
    const btns = h('div', 'vh-modal-b');
    btns.append(cancel, go);
    if (fresh.length) panel.append(all, ul);
    panel.append(btns);
    (fresh.length ? allBox : cancel).focus();
  }

  // Saved here to watch: shows and files of your own (films and shows from Movies & TV: src/movies-tv.js)
  let saved = [];
  try { saved = JSON.parse(localStorage.getItem('vp.mylist') || '[]').filter((x) => x && x.k && x.id); } catch { /* none */ }
  const isSaved = (k, id) => saved.some((x) => x.k === k && x.id === id);
  function save(k, id) {
    saved = isSaved(k, id) ? saved.filter((x) => !(x.k === k && x.id === id)) : [{ k, id }, ...saved].slice(0, 500);
    try { localStorage.setItem('vp.mylist', JSON.stringify(saved)); } catch { /* not kept */ }
    homeSig = '';
    paintHome();
  }
  const showOf = (file) => (shows ? shows.shows.find((x) => x.seasons.some((n) => n.eps.some((e) => e.file === file))) : null) || null;
  const showBy = (key) => (shows ? shows.shows.find((x) => x.key === key) : null) || null;
  function epOf(file) {
    for (const x of shows ? shows.shows : []) for (const n of x.seasons) for (const e of n.eps) if (e.file === file) return { ...e, show: x.name };
    return null;
  }
  const again = () => { homeSig = ''; paintHome(); };

  // ---------- The menu: the sidebar's pages ----------
  const PAGES = [['home', 'Home'], ['shows', 'Shows'], ['videos', 'Videos'], ...(window.MoviesTv ? [['mtv', 'Movies & TV']] : []), ['list', 'My list'], ['history', 'History']];
  const pageName = (p) => (PAGES.find((x) => x[0] === p) || PAGES[0])[1];
  const navEl = $('vp-nav');
  for (const [k, label] of PAGES) {
    const b = h('button', 'vp-nav-b');
    b.type = 'button';
    b.dataset.page = k;
    ico(b, k);
    b.append(h('span', null, label));
    b.onclick = () => setPage(k);
    navEl.append(b);
  }
  function setPage(k) {
    const same = page === k && !homeQ && !homeShow && !homeChannel;
    page = k;
    homeShow = null; homeChannel = null; homeAll = false;
    clearQ();
    if (k === 'mtv' && same) window.MoviesTv.home();
    if (k === 'history' || k === 'list') loadLists();
    homeEl.scrollTop = 0; homeAt = 0;
    homeSig = '';
    if (homeOn) paintHome(); else goHome(true);
  }
  let hist = null, tmdbList = [];
  async function loadLists() {
    const [a, b] = await Promise.all([page === 'history' && api.vpHistory ? api.vpHistory().catch(() => null) : hist, page === 'list' && window.MoviesTv ? window.MoviesTv.list() : tmdbList]);
    hist = a; tmdbList = b || [];
    if (page === 'history' || page === 'list') paintHome();
  }
  // (Movies & TV opened from another page, by a card there; ‹ Back from it goes back to that page)
  if (window.MoviesTv) {
    window.MoviesTv.visit = () => {
      if (page === 'mtv' && !homeQ && homeOn) return null;
      const from = { page, q: qIn.value, at: homeEl.scrollTop };
      page = 'mtv'; homeShow = null; homeChannel = null;
      clearQ();
      homeSig = '';
      if (homeOn) paintHome(); else goHome(true);
      return from;
    };
    window.MoviesTv.leave = (from) => { page = from.page; qIn.value = from.q; readQ(); homeSig = ''; if (page === 'list') loadLists(); paintHome(); homeEl.scrollTop = from.at; };
  }

  // A page's heading: its name, how many, its settings.
  function pageHead(title, count, ...tools) {
    const d = h('div', 'vh-page-h');
    d.append(h('h2', null, title));
    if (count) d.append(h('span', 'vh-count', count));
    d.append(h('span', 'vp-gap'), ...tools);
    return d;
  }
  const hideBtn = () => { const b = headBtn('Hide watched', () => { homePref.hide = !homePref.hide; saveHomePref(); again(); }); b.classList.toggle('on', homePref.hide); b.setAttribute('aria-pressed', String(homePref.hide)); b.dataset.k = 'hide'; return b; };
  const movieOf = (f) => f.movie || ((shows ? shows.rest.find((x) => x.file === f.file) : null) || {}).movie;
  const titled = (f) => (!metaOf(f.file) && movieOf(f) ? movieOf(f).title : (metaOf(f.file) && metaOf(f.file).title) || f.name.replace(/\.[^.]+$/, ''));
  const say = (el, title, text, ...btns) => { const e = h('div', 'vh-empty'), r = h('div', 'vh-empty-row'); r.append(...btns); e.append(h('b', null, title), h('p', null, text)); if (btns.length) e.append(r); el.append(e); };
  const bigBtn = (cls, label, fn) => { const b = h('button', cls, label); b.type = 'button'; b.onclick = fn; return b; };
  // One of your videos, as a card: its name, its channel or year, size and date; + saves it to My list.
  function mine(f, key, sub) {
    const m = metaOf(f.file);
    const c = videoCard(f, titled(f), sub || [m && m.channel, f.movie && !m ? f.movie.year : '', size(f.size), dateOf(f)].filter(Boolean).slice(0, 3).join(' · '));
    c.dataset.k = `${key}:${f.file}`;
    saveBtn(c, 'file', f.file, titled(f));
    return c;
  }
  function saveBtn(c, k, id, name) {
    const on = isSaved(k, id), b = h('button', `vh-x vh-save${on ? ' on' : ''}`);
    b.type = 'button';
    ico(b, on ? 'check' : 'list');
    b.title = on ? 'In My list: take it off' : 'Add to My list';
    b.setAttribute('aria-label', `${on ? 'Take off' : 'Add to'} My list: ${name}`);
    b.onclick = (e) => { e.stopPropagation(); save(k, id); };
    c.querySelector('.vh-pic').append(b);
  }
  // A show's poster: its folder's own picture, else TMDB's, else a frame of it with its name.
  function showCard(x) {
    const files = x.seasons.flatMap((n) => n.eps.map((e) => e.file));
    const p = pic(async () => {
      const own = api.vpPoster ? await api.vpPoster(files).catch(() => null) : null;
      if (own && own.own && !own.wide) return own.url;
      const a = await aboutShow(x.name);
      if (a && a.poster) return a.poster;
      p.classList.add('named');
      return own && own.url;
    }, x.name);
    p.classList.add('tall');
    bar(p, x.watched / x.count);
    const upE = x.seasons.flatMap((n) => n.eps).find((e) => e.file === x.upNext);
    const c = card(x.name, x.watched === x.count ? `All ${x.count} watched` : x.watched && upE ? `Next: ${epCode(upE)}` : `${x.seasons.length > 1 ? `${x.seasons.length} seasons` : `${x.count} episode${x.count === 1 ? '' : 's'}`}`, p, () => openShowPage(x.key));
    c.dataset.k = `s:${x.key}`;
    return c;
  }
  // What a show of yours is about (TMDB, by its name; looked up once, kept). Off in Video folders.
  let aboutOn = true;
  try { aboutOn = localStorage.getItem('vp.about') !== '0'; } catch { /* on */ }
  let abouts = {};
  try { abouts = JSON.parse(localStorage.getItem('vp.abouts') || '{}') || {}; } catch { /* none */ }
  const aboutWait = new Map();
  let aboutQ = Promise.resolve(), aboutOff = 0;
  function aboutShow(name) {
    const k = name.toLowerCase(), a = abouts[k];
    if (!aboutOn || !window.MoviesTv) return Promise.resolve(null);
    if (a && Date.now() - a.at < (a.id ? 90 : 7) * 864e5) return Promise.resolve(a.id ? a : null);
    // (couldn't get there: not asked again for 5 minutes)
    if (Date.now() - aboutOff < 3e5) return Promise.resolve(null);
    if (aboutWait.has(k)) return aboutWait.get(k);
    // (one at a time)
    const p = aboutQ.then(() => window.MoviesTv.about(name)).then((r) => {
      abouts[k] = { ...(r || {}), at: Date.now() };
      const ks = Object.keys(abouts);
      if (ks.length > 400) delete abouts[ks[0]];
      try { localStorage.setItem('vp.abouts', JSON.stringify(abouts)); } catch { /* not kept */ }
      return r;
    }).catch(() => { aboutOff = Date.now(); return null; }).finally(() => aboutWait.delete(k));
    aboutQ = p;
    aboutWait.set(k, p);
    return p;
  }

  function paintNav() { for (const b of navEl.children) { const on = b.dataset.page === page; b.classList.toggle('on', on); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); } }
  function paintHome() {
    if (!homeOn) return;
    paintNav();
    // (Movies & TV: its own page, kept as it was)
    const mtv = page === 'mtv' && !homeQ;
    mtvEl.classList.toggle('hidden', !mtv);
    homeBody.classList.toggle('hidden', mtv);
    if (mtv) { followBox.classList.add('hidden'); if (homeSig !== 'mtv') { homeSig = 'mtv'; window.MoviesTv.show(mtvEl, homeEl); } return; }
    const sig = JSON.stringify([page, homeShow, homeSeason, homeChannel, homeQ, homePref, homeAll, [...folded], saved, hist && hist.map((f) => [f.file, f.at]), tmdbList.map((x) => x.id), cur && [cur.file, Math.round(abs() / 30)], !!pipWin, list && list.going.map((f) => [f.file, Math.round(f.t / 30)]),
      shows && shows.shows.map((x) => [x.key, x.watched, x.upNext, x.count]), shows && shows.rest.map((f) => [f.file, f.seen && f.seen.done]), shows && shows.folders,
      yt && [yt.follows.map((s) => [s.id, s.name, s.keep, s.days, s.quality, s.shorts, s.error, s.last]), Object.keys(yt.meta).length, yt.prefs, yt.checking],
      recs && [recs.mode, recs.signedIn, recs.busy, recs.error, recs.groups.map((g) => [g.key, g.items.map((x) => x.id).join()])], [...getting.keys()]]);
    if (sig === homeSig) return;
    homeSig = sig;
    const el = homeBody, keep = homeEl.scrollTop;
    const focusKey = document.activeElement && homeEl.contains(document.activeElement) ? document.activeElement.dataset.k : null;
    // (made beside it, then put in at once: the page doesn't jump)
    const out = h('div');
    if (homeQ || homeShow || homeChannel || page !== 'videos') followBox.classList.add('hidden');
    if (homeQ) paintResults(out);
    else if (homeShow && showBy(homeShow)) paintShowPage(out);
    else if (homeChannel) paintChannelPage(out);
    else ({ home: paintStart, shows: paintShows, videos: paintVideos, list: paintMyList, history: paintHistory }[page] || paintStart)(out);
    el.textContent = '';
    el.append(...out.childNodes);
    homeEl.scrollTop = keep;
    // (the card you were on, still focused after a repaint)
    if (focusKey) { const f = [...homeEl.querySelectorAll('[data-k]')].find((x) => x.dataset.k === focusKey); if (f) f.focus({ preventScroll: true }); }
  }

  // ---------- Home: what to carry on with, big; then what you're in the middle of, your shows, what's new ----------
  const resumeCur = () => { if (pipWin) { dock(true); return; } if (document.pictureInPictureElement) document.exitPictureInPicture().catch(() => {}); goHome(false); if (!cur.follow) video.play().catch(() => {}); };
  function hero(p) {
    const el = h('div', 'vh-hero'), bg = h('div', 'vh-hero-bg');
    const shown = (u) => { const url = u && (typeof u === 'string' ? u : u.url); if (url) bg.style.backgroundImage = `url("${url}")`; };
    api.vpStill(p.file, p.at).then(shown).catch(() => {});
    const btns = h('div', 'vh-hero-b'), go = bigBtn('primary', p.label, p.go);
    go.dataset.k = 'hero';
    btns.append(go);
    const x = showOf(p.file);
    if (x && x.count > 1) { const b = bigBtn('ghost', 'All episodes', () => openShowPage(x.key)); b.dataset.k = 'hero2'; btns.append(b); }
    el.append(bg, h('small', null, p.small), h('h2', null, p.title), h('p', null, p.sub));
    if (p.frac > 0) { const b = h('span', 'vh-hero-p'); bar(b, p.frac); el.append(b); }
    el.append(btns);
    return el;
  }
  const epLine = (e) => `Season ${e.season}, episode ${e.ep}${e.title ? `: ${e.title}` : ''}`;
  function heroFor(d) {
    if (cur && !cur.follow) {
      const e = epOf(cur.file), t = abs(), D = dur();
      return { file: cur.file, at: t, small: mini() ? 'Playing in the mini player' : 'Where you left off', title: $('vp-title').textContent, sub: e ? epLine(e) : $('vp-sub').textContent, frac: D ? t / D : 0, label: mini() ? 'Bring it back here' : `Carry on, ${clock(Math.max(0, D - t))} left`, go: resumeCur };
    }
    const g = d.going[0], u = d.upNext[0], r = d.recent[0];
    if (g) return { file: g.file, at: g.t, small: 'Where you left off', title: g.ep ? g.ep.show : titled(g), sub: g.ep ? epLine(g.ep) : (metaOf(g.file) && metaOf(g.file).channel) || '', frac: g.d ? g.t / g.d : 0, label: `Carry on, ${clock(Math.max(0, g.d - g.t))} left`, go: () => load(g.file) };
    if (u) return { file: u.e.file, at: '0.3', small: 'Next episode', title: u.show.name, sub: epLine(u.e), frac: 0, label: 'Play', go: () => load(u.e.file) };
    if (r) return { file: r.file, at: '0.25', small: 'New here', title: r.showName || titled(r), sub: r.showName ? epLine(r) : `Added ${dateOf(r)}`, frac: 0, label: 'Play', go: () => load(r.file) };
    return null;
  }
  function paintStart(el) {
    const d = homeData(), top = heroFor(d);
    if (top) el.append(hero(top));
    // Downloading now (painted on its own as it goes: paintDls)
    el.append(dlBox); paintDls();
    // Continue watching: what you're in the middle of, then the next episode of your other shows
    if (d.going.length || d.upNext.length) {
      const [s, row] = sec('Continue watching', 'vh-row');
      for (const f of d.going) {
        const p = pic(() => api.vpStill(f.file, f.t));
        bar(p, f.d ? f.t / f.d : 0);
        const c = card(f.ep ? nice(f) : titled(f), `${clock(Math.max(0, f.d - f.t))} left`, p, () => load(f.file));
        c.dataset.k = `g:${f.file}`;
        const x = h('button', 'vh-x', '✕');
        x.type = 'button';
        x.title = 'Remove from Continue watching';
        x.setAttribute('aria-label', `Remove ${f.name} from Continue watching`);
        x.onclick = async (e) => { e.stopPropagation(); await api.vpForget(f.file).catch(() => {}); refresh(); };
        p.append(x);
        row.append(c);
      }
      for (const u of d.upNext) {
        const c = videoCard(u.e, `${u.show.name} · ${epCode(u.e)}`, 'Next episode', '0.3');
        c.dataset.k = `u:${u.e.file}`;
        row.append(c);
      }
      el.append(s);
    }
    const sh = shows ? shows.shows.slice().sort((a, b) => b.at - a.at) : [];
    if (sh.length) {
      const [s, row, hd] = sec('Your shows', 'vh-row vh-posters');
      if (sh.length > 6) hd.append(headBtn(`All ${sh.length}`, () => setPage('shows')));
      for (const x of sh.slice(0, 16)) row.append(showCard(x));
      el.append(s);
    }
    if (d.recent.length) {
      const [s, row] = sec('Recently added', 'vh-row');
      for (const f of d.recent) {
        const c = f.showName ? videoCard(f, `${f.showName} · ${epCode(f)}`, `Added ${dateOf(f)}`) : mine(f, 'r');
        c.dataset.k = `r:${f.file}`;
        row.append(c);
      }
      el.append(s);
    }
    paintLater(el, d);
    // Recommendations
    if (paintRecs(el) === 'tail') {
      const s = h('section', 'vh-sec vh-recs-off');
      const hd = h('div', 'vh-h');
      hd.append(h('b', null, 'Recommendations'));
      hd.append(headSel('', [['account', 'From your YouTube account'], ['public', 'Without signing in'], ['off', 'Off']], recs.mode, async (v) => { recs = await api.ytRecsMode(v).catch(() => recs); again(); if (v !== 'off') loadRecs(true); }));
      if (recs.mode !== 'off') hd.append(h('span', 'vh-count', recs.busy ? 'Looking for some…' : 'None yet: they come from what you download from YouTube and watch'));
      s.append(hd);
      el.append(s);
    }
    if (!el.querySelector('.vh-sec:not(.vh-dls):not(.vh-recs-off), .vh-hero')) nothing(el);
  }
  const addFolder = async () => { const f = await api.vpFolderAdd().catch(() => null); if (f) { shows = null; again(); refresh(true); } return f; };
  function nothing(el) {
    say(el, shows ? 'Your videos will show up here' : 'Looking for your videos…', 'Videos you download with Nabbit land here on their own. Add the folders your shows are in and they\'re put together by show and season (from names like "S02E07"). Or drop a video anywhere on this window.',
      bigBtn('primary', 'Open a video…', () => $('vp-pick').click()), bigBtn('ghost', 'Add a folder…', addFolder));
  }
  function paintLater(el, d) {
    const later = d.later.filter(hideOk);
    if (!d.later.length) return;
    const [s, row, hd] = sec('Watch later', 'vh-row');
    hd.append(headSel('Watched ones', [[0, 'Kept'], [1, 'To the Recycle Bin after a day'], [7, 'To the Recycle Bin after 7 days']], (yt && yt.prefs.laterDays) || 0, async (v) => { await api.ytPrefs({ laterDays: Number(v) }).catch(() => {}); refresh(); }));
    for (const f of later) row.append(mine(f, 'l'));
    if (!later.length) row.append(h('p', 'vh-none', 'All watched.'));
    el.append(s);
  }

  // ---------- Shows ----------
  function paintShows(el) {
    const all = shows ? shows.shows : [];
    const by = homePref.shows === 'name' ? (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }) : (a, b) => b.at - a.at || a.name.localeCompare(b.name);
    const sh = all.filter((x) => !homePref.hide || x.watched < x.count).sort(by);
    if (!all.length) { el.append(pageHead('Shows')); if (shows) say(el, 'No shows found yet', 'Add the folder your shows are in: episodes are found by their names, like "S02E07".', bigBtn('primary', 'Add a folder…', addFolder)); else say(el, 'Looking through your video folders…', ''); return; }
    el.append(pageHead('Shows', String(all.length), headSel('Sort', [['at', 'Last watched'], ['name', 'By name']], homePref.shows || 'at', (v) => { homePref.shows = v; saveHomePref(); again(); }), hideBtn()));
    const g = h('div', 'vh-posters grid');
    for (const x of sh) g.append(showCard(x));
    if (!sh.length) g.append(h('p', 'vh-none', 'All watched.'));
    el.append(g);
  }

  // ---------- Videos: everything that isn't an episode; films, downloads and channels among it ----------
  let vidKind = 'all';
  function paintVideos(el) {
    const d = homeData();
    const chan = d.channels.flatMap((c) => c.files);
    const all = [...d.videos, ...d.movies, ...d.later, ...chan];
    const root = list && list.root;
    const kinds = [['all', 'All', all], ['down', 'Downloads', all.filter((f) => metaOf(f.file) || inDir(f.file, root))], ['films', 'Films', d.movies], ['chan', 'From channels', chan]].filter(([k, , xs]) => k === 'all' || xs.length || (k === 'chan' && d.channels.length));
    const now = kinds.find((k) => k[0] === vidKind) || kinds[0];
    const follow = headBtn('Follow a channel…', () => { followBox.classList.toggle('hidden'); homeEl.scrollTop = 0; if (!followBox.classList.contains('hidden')) fIn.focus(); });
    follow.title = 'New uploads from a YouTube channel or playlist, downloaded for you';
    const fold = headBtn('By folder', () => { homePref.byFolder = !homePref.byFolder; saveHomePref(); again(); });
    fold.classList.toggle('on', homePref.byFolder);
    fold.setAttribute('aria-pressed', String(homePref.byFolder));
    fold.dataset.k = 'fold';
    el.append(pageHead('Videos', all.length ? String(all.length) : '', hideBtn(), fold, headSel('Sort', [['new', 'Newest first'], ['name', 'By name'], ['size', 'Biggest first'], ['unwatched', 'Not watched first']], homePref.sort, (v) => { homePref.sort = v; saveHomePref(); again(); })));
    if (!all.length && !d.channels.length) { nothing(el); return; }
    const chips = h('div', 'vh-tabs vh-chips');
    for (const [k, label] of kinds) {
      const b = h('button', k === now[0] ? 'on' : null, label);
      b.type = 'button';
      b.dataset.k = `chip:${k}`;
      b.setAttribute('aria-pressed', String(k === now[0]));
      b.onclick = () => { vidKind = k; homeAll = false; again(); };
      chips.append(b);
    }
    follow.classList.add('vh-follow-b');
    if (api.ytFollow) chips.append(follow);
    el.append(chips);
    if (now[0] === 'chan') { paintChannels(el, d.channels); return; }
    const vids = sortVideos(now[2].filter(hideOk));
    if (!vids.length) { el.append(h('p', 'vh-none', 'All watched.')); return; }
    if (homePref.byFolder) {
      const box0 = h('div', 'vh-folders');
      const by = new Map();
      for (const f of vids) { const dd = dirOf(f.file); if (!by.has(dd)) by.set(dd, []); by.get(dd).push(f); }
      for (const [dd, fs] of [...by].sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }))) {
        const box = h('div', 'vh-fold');
        const shut = folded.has(dd);
        const tb = h('button', `vh-fold-h${shut ? ' shut' : ''}`);
        tb.type = 'button';
        tb.dataset.k = `d:${dd}`;
        tb.setAttribute('aria-expanded', String(!shut));
        tb.title = dd;
        tb.append(h('span', 'vh-fold-c', shut ? '▸' : '▾'), h('b', null, dd.split(/[\\/]/).slice(-2).join(' › ')), h('span', 'vh-count', String(fs.length)));
        tb.onclick = () => { if (folded.has(dd)) folded.delete(dd); else folded.add(dd); try { localStorage.setItem('vp.homeFold', JSON.stringify([...folded].slice(-200))); } catch { /* not kept */ } again(); };
        box.append(tb);
        if (!shut) { const g2 = h('div', 'vh-grid'); for (const f of fs) g2.append(mine(f, 'v')); box.append(g2); }
        box0.append(box);
      }
      el.append(box0);
      return;
    }
    el.append(gridOf(vids, 'v'));
    if (!homeAll && vids.length > 60) { const more = bigBtn('vh-more', `Show all ${vids.length}`, () => { homeAll = true; again(); }); more.dataset.k = 'more'; el.append(more); }
  }
  function gridOf(xs, key) { const g = h('div', 'vh-grid'); for (const f of homeAll ? xs : xs.slice(0, 60)) g.append(mine(f, key)); return g; }
  function channelCard(c) {
    const files = c.files.filter(hideOk), newest = c.files[0];
    const p = pic(newest ? () => api.vpStill(newest.file, '0.2') : null, c.name);
    const notSeen = c.files.filter((f) => !doneOf(f) && !(f.seen && f.seen.t > 10)).length;
    if (notSeen) p.append(h('span', 'vh-new', `${notSeen} new`));
    if (c.follow) p.append(h('span', 'vh-follow-tag', 'Following'));
    const sub = c.follow && c.follow.error ? `! ${c.follow.error}` : `${files.length} video${files.length === 1 ? '' : 's'}${c.follow && !c.files.length ? ' · the first ones are on their way' : ''}`;
    const cd = card(c.name, sub, p, () => { listAt = homeQ ? 0 : homeEl.scrollTop; homeChannel = c.key; clearQ(); again(); homeEl.scrollTop = 0; });
    cd.dataset.k = `c:${c.key}`;
    return cd;
  }
  function paintChannels(el, channels) {
    const hd = h('div', 'vh-h');
    if (recs && recs.signedIn) hd.append(headBtn('Bring in your YouTube subscriptions', () => importSubs()));
    if (yt && yt.follows.length) hd.append(headBtn(yt.checking ? 'Checking…' : 'Check for new videos', async (e) => { e.target.textContent = 'Checking…'; await api.ytCheck().catch(() => {}); refresh(); }));
    hd.append(headSel('Watched YouTube downloads', [[0, 'Kept'], [7, 'To the Recycle Bin after 7 days'], [30, 'To the Recycle Bin after 30 days']], (yt && yt.prefs.cleanDays) || 0, async (v) => { await api.ytPrefs({ cleanDays: Number(v) }).catch(() => {}); refresh(); }));
    const g = h('div', 'vh-grid');
    for (const c of channels) g.append(channelCard(c));
    el.append(hd, g);
  }

  // ---------- My list: what you saved, yours and from Movies & TV; Watch later ----------
  function paintMyList(el) {
    const d = homeData();
    el.append(pageHead('My list'));
    const rest = new Map((shows ? shows.rest : []).map((f) => [f.file, f]));
    const cards = saved.map((x) => (x.k === 'show' ? showBy(x.id) : rest.get(x.id))).filter(Boolean);
    const sh = cards.filter((x) => x.seasons), fs = cards.filter((x) => !x.seasons);
    if (sh.length) { const [s, g] = sec('Your shows', 'vh-posters grid'); for (const x of sh) g.append(showCard(x)); el.append(s); }
    if (fs.length) { const [s, g] = sec('Your videos', 'vh-grid'); for (const f of fs) g.append(mine(f, 'sv')); el.append(s); }
    if (tmdbList.length) { const [s, g] = sec('Films and shows', ''); g.append(window.MoviesTv.grid(tmdbList)); el.append(s); }
    paintLater(el, d);
    if (!el.querySelector('.vh-sec')) say(el, 'Nothing saved yet', 'The bookmark on a video, + My list on a show, or on a film in Movies & TV, keeps it here for later.');
  }

  // ---------- History: what you watched, by day ----------
  function paintHistory(el) {
    el.append(pageHead('History'));
    // (without a list of its own: what's been watched, from the shows and videos here)
    const xs = hist || [...(shows ? shows.rest : []), ...(shows ? shows.shows.flatMap((x) => x.seasons.flatMap((n) => n.eps.map((e) => ({ ...e, ep: { ...e, show: x.name } })))) : [])].filter((f) => f.seen && (f.seen.done || f.seen.t > 10)).map((f) => ({ ...f, t: f.seen.t, d: f.seen.d, done: f.seen.done, at: 0 }));
    if (!xs.length) { say(el, 'Nothing watched yet', 'What you watch here shows up on this page.'); return; }
    const day = (t) => { const a = new Date(t), b = new Date(), y = new Date(Date.now() - 864e5); return !t ? '' : a.toDateString() === b.toDateString() ? 'Today' : a.toDateString() === y.toDateString() ? 'Yesterday' : a.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', ...(a.getFullYear() !== b.getFullYear() ? { year: 'numeric' } : {}) }); };
    let last = null, g = null;
    for (const f of homeAll ? xs : xs.slice(0, 80)) {
      const k = day(f.at);
      if (!g || k !== last) { last = k; if (k) { const [s, b] = sec(k, 'vh-grid'); g = b; el.append(s); } else { g = h('div', 'vh-grid'); el.append(g); } }
      const c = videoCard({ ...f, at: 0, seen: { t: f.t, d: f.d, done: f.done } }, f.ep ? nice(f) : titled(f), f.done ? (f.ep && f.ep.title) || 'Watched' : `${clock(Math.max(0, f.d - f.t))} left`, f.done ? '0.3' : f.t);
      c.dataset.k = `h:${f.file}`;
      const x = h('button', 'vh-x', '✕');
      x.type = 'button';
      x.title = 'Take it out of your history (it counts as not watched)';
      x.setAttribute('aria-label', `Take ${f.name} out of your history`);
      x.onclick = async (e) => { e.stopPropagation(); await api.vpForget(f.file).catch(() => {}); if (hist) hist = hist.filter((y) => y.file !== f.file); refresh(); };
      c.querySelector('.vh-done')?.remove();
      c.querySelector('.vh-pic').append(x);
      g.append(c);
    }
    if (!homeAll && xs.length > 80) { const more = bigBtn('vh-more', `Show all ${xs.length}`, () => { homeAll = true; again(); }); more.dataset.k = 'more'; el.append(more); }
  }

  // ---------- What the search box found: yours first, then Movies & TV, then YouTube ----------
  const found = h('div', 'vh-found');
  let foundQ = '', foundT = 0;
  function findMore() {
    clearTimeout(foundT);
    const q = qIn.value.trim();
    if (!q || !window.MoviesTv) { foundQ = ''; found.textContent = ''; return; }
    foundT = setTimeout(async () => {
      if (q === foundQ) return;
      foundQ = q;
      const els = await window.MoviesTv.results(q).catch(() => []);
      if (q !== qIn.value.trim()) return;
      found.textContent = '';
      found.append(...els);
    }, 350);
  }
  function paintResults(el) {
    const d = homeData(), q = qIn.value.trim();
    el.append(pageHead(`“${q}”`));
    const add = (title, cls, xs) => { if (!xs.length) return; const [s, g] = sec(title, cls); g.append(...xs); el.append(s); };
    const sh = shows ? shows.shows : [];
    add('Your shows', 'vh-posters grid', sh.filter((x) => matchQ(x.name)).map(showCard));
    const eps = sh.flatMap((x) => x.seasons.flatMap((n) => n.eps.map((e) => ({ x, e })))).filter(({ e }) => matchQ(e.title)).slice(0, 24);
    const rest = [...d.movies, ...d.videos, ...d.later, ...d.channels.flatMap((c) => c.files)];
    add('Your videos', 'vh-grid', sortVideos(rest.filter((f) => matchQ(f.name, titled(f), metaOf(f.file) && metaOf(f.file).channel))).slice(0, 60).map((f) => mine(f, 'q')));
    add('Episodes', 'vh-grid', eps.map(({ x, e }) => { const c = videoCard(e, e.title, `${x.name} · ${epCode(e)}`, '0.3'); c.dataset.k = `qe:${e.file}`; return c; }));
    add('Channels', 'vh-grid', d.channels.filter((c) => matchQ(c.name)).map(channelCard));
    if (!el.querySelector('.vh-sec')) el.append(h('p', 'vh-none', 'None of your own videos or shows match.'));
    el.append(found);
    const y = bigBtn('vh-more', `Search YouTube for “${q.slice(0, 40)}”`, () => goYouTube(q));
    y.dataset.k = 'yt';
    el.append(y);
  }
  // ---------- Downloading now: video downloads running (Nabbit's jobs), as they go ----------
  let dlSig = '', dlTimer = 0;
  function paintDls() {
    const sig = JSON.stringify(dls.map((j) => [j.id, j.status, Math.round(j.percent)]));
    if (sig === dlSig && dlBox.childNodes.length) return;
    dlSig = sig;
    dlBox.textContent = '';
    dlBox.classList.toggle('hidden', !dls.length);
    if (!dls.length) return;
    const hd = h('div', 'vh-h');
    hd.append(h('b', null, 'Downloading now'));
    dlBox.append(hd);
    const row = h('div', 'vh-row');
    for (const j of dls) {
      const c = h('div', 'vh-card vh-dl');
      const p = h('div', 'vh-pic');
      p.append(h('span', 'vh-ph', `${Math.round(j.percent || 0)}%`));
      const b = h('i', 'vh-bar');
      b.style.width = `${Math.max(2, Math.min(100, j.percent || 0))}%`;
      p.append(b);
      c.append(p, h('span', 'vh-t', String(j.title).replace(/^(Video|Watch later|Following)\s·\s/, '')), h('span', 'vh-s', j.status || ''));
      row.append(c);
    }
    dlBox.append(row);
  }
  async function pollDls() {
    clearTimeout(dlTimer);
    if (!api.ytDownloads) return;
    const visible = homeOn && document.body.classList.contains('mode-video') && !document.hidden;
    if (visible) {
      let now = await api.ytDownloads().catch(() => []);
      if (!Array.isArray(now)) now = [];
      const ended = dls.some((j) => !now.some((x) => x.id === j.id));
      dls = now;
      if (page === 'home') paintDls();
      // (one finished: it's playable now; the folders looked through again)
      if (ended) refresh(true);
    }
    dlTimer = setTimeout(pollDls, visible && dls.length ? 1500 : 4000);
  }
  setTimeout(pollDls, 1500);
  if (api.onYtHomeChanged) api.onYtHomeChanged(() => refresh());

  // ---------- A channel's page: its videos, newest first; following it, and how ----------
  function paintChannelPage(el) {
    const d = homeData();
    const c = d.channels.find((x) => x.key === homeChannel);
    if (!c) { homeChannel = null; paintVideos(el); return; }
    const s = c.follow;
    const top = h('div', 'vh-show-top');
    const bg = h('div', 'vh-show-bg');
    if (c.files[0]) api.vpStill(c.files[0].file, '0.3').then((u) => { const url = u && (typeof u === 'string' ? u : u.url); if (url) bg.style.backgroundImage = `url("${url}")`; }).catch(() => {});
    const watched = c.files.filter(doneOf).length;
    const info = `${c.files.length} video${c.files.length === 1 ? '' : 's'} here · ${watched} watched${s ? ` · following${s.last ? `, last looked ${ago(s.last)}` : ''}` : ''}`;
    const btns = h('div', 'vh-ch-btns');
    if (s) {
      btns.append(headBtn('Check for new videos', async (e) => { e.target.textContent = 'Checking…'; await api.ytCheck().catch(() => {}); refresh(); }));
      btns.append(headBtn('Stop following', async () => { await api.ytUnfollow(s.id).catch(() => {}); refresh(); }));
    } else if (c.channelId) {
      const f = h('button', 'primary', '+ Follow');
      f.type = 'button';
      f.onclick = async () => { f.disabled = true; try { await api.ytFollow(`https://www.youtube.com/channel/${c.channelId}`, { grab: 0 }); refresh(); } catch (err) { osd(clean(err)); f.disabled = false; } };
      btns.append(f);
    }
    top.append(bg, h('h2', null, c.name), h('p', null, info), ...(s && s.error ? [h('p', 'vh-err', s.error)] : []), btns);
    el.append(backBtn(), top);
    // How it's followed
    if (s) {
      const set = h('div', 'vh-ch-set');
      const upd = (p) => api.ytFollowSet(s.id, p).then(() => refresh()).catch((e) => osd(clean(e)));
      set.append(
        headSel('Keep', [[0, 'All of them'], [5, 'The newest 5'], [10, 'The newest 10'], [20, 'The newest 20'], [50, 'The newest 50']], s.keep || 0, (v) => upd({ keep: Number(v) })),
        headSel('Watched ones', [[0, 'Kept'], [1, 'To the Recycle Bin after a day'], [7, 'After 7 days'], [30, 'After 30 days']], s.days || 0, (v) => upd({ days: Number(v) })),
        headSel('Quality', [['best', 'Best'], ['1080', '1080p'], ['720', '720p'], ['480', '480p']], s.quality || 'best', (v) => upd({ quality: v })),
        headSel('Shorts', [['0', 'Leave them'], ['1', 'Get them too']], s.shorts ? '1' : '0', (v) => upd({ shorts: v === '1' })),
      );
      el.append(set);
    }
    const grid = h('div', 'vh-grid');
    for (const f of c.files.filter(hideOk)) {
      const cd = videoCard(f, f.yt.title || f.name.replace(/\.[^.]+$/, ''), [ytDate(f.yt.uploaded), f.seen && f.seen.d ? clock(f.seen.d) : ''].filter(Boolean).join(' · '));
      cd.dataset.k = `cv:${f.file}`;
      grid.append(cd);
    }
    if (!c.files.length) grid.append(h('p', 'vh-none', 'Nothing downloaded from it yet: new uploads come here as they come out.'));
    el.append(grid);
  }
  function openShowPage(key) {
    if (!homeShow && !homeChannel) listAt = homeQ ? 0 : homeOn ? homeEl.scrollTop : homeAt;
    homeShow = key;
    homeChannel = null;
    homeSeason = null;
    clearQ();
    homeSig = '';
    homeAt = 0;
    if (homeOn) paintHome(); else goHome(true);
    homeEl.scrollTop = 0;
  }
  function paintShowPage(el) {
    const x = showBy(homeShow);
    const eps = x.seasons.flatMap((n) => n.eps);
    const up = eps.find((e) => e.file === x.upNext) || eps[0];
    // The top: its poster, its name, what it's about, carry on
    const top = h('div', 'vh-show-top');
    const bg = h('div', 'vh-show-bg'), text = h('div', 'vh-show-t'), about = h('p', 'vh-show-a');
    const p = pic(async () => {
      const own = api.vpPoster ? await api.vpPoster(eps.map((e) => e.file)).catch(() => null) : null;
      const a = await aboutShow(x.name);
      const wide = (own && own.wide && own.url) || (a && a.backdrop) || (own && own.url);
      if (wide) bg.style.backgroundImage = `url("${wide}")`;
      if (a && a.overview) about.textContent = a.overview;
      const tall = (own && own.own && !own.wide && own.url) || (a && a.poster);
      if (!tall) p.classList.add('named');
      return tall || (own && own.url);
    }, x.name);
    p.classList.add('tall');
    const going = up.seen && up.seen.t > 10 && !up.seen.done;
    const go = bigBtn('primary', `${going ? 'Carry on' : x.watched && x.watched < x.count ? 'Play next' : 'Play'} ${epCode(up)}`, () => load(up.file));
    go.dataset.k = 'go';
    const on = isSaved('show', x.key), sv = bigBtn('ghost', on ? 'In My list' : '+ My list', () => save('show', x.key));
    sv.setAttribute('aria-pressed', String(on));
    sv.dataset.k = 'save';
    const btns = h('div', 'vh-hero-b');
    btns.append(go, sv);
    text.append(h('h2', null, x.name), h('p', null, `${x.seasons.length > 1 ? `${x.seasons.length} seasons · ` : `Season ${x.seasons[0].n} · `}${x.count} episodes · ${x.watched} watched`), about, btns);
    top.append(bg, p, text);
    el.append(backBtn(), top);
    // Seasons
    const sn = x.seasons.find((n) => n.n === homeSeason) || x.seasons.find((n) => n.eps.includes(up)) || x.seasons[0];
    const tabs = h('div', 'vh-tabs');
    for (const n of x.seasons) {
      const b = h('button', n === sn ? 'on' : null, n.n === 0 ? 'Specials' : `Season ${n.n}`);
      b.type = 'button';
      b.dataset.k = `sn:${n.n}`;
      b.onclick = () => { homeSeason = n.n; again(); };
      tabs.append(b);
    }
    const all = sn.eps.every((e) => e.seen && e.seen.done);
    const mk = h('button', 'vh-mark', all ? 'Mark season as not watched' : 'Mark season as watched');
    mk.type = 'button';
    mk.onclick = async () => { await Promise.all(sn.eps.map((e) => api.vpMark(e.file, !all).catch(() => {}))); refresh(); };
    tabs.append(mk);
    el.append(tabs);
    // Episodes
    const list2 = h('div', 'vh-eps');
    for (const e of sn.eps) {
      const row = h('div', `vh-ep${cur && cur.file === e.file ? ' on' : ''}`);
      row.tabIndex = 0;
      row.dataset.k = `e:${e.file}`;
      row.setAttribute('role', 'button');
      const p = pic(() => api.vpStill(e.file, '0.3'));
      if (e.seen && e.seen.d) bar(p, e.seen.done ? 1 : e.seen.t / e.seen.d);
      if (e.seen && e.seen.done) p.append(h('span', 'vh-done', 'Watched'));
      const t = h('div', 'vh-ep-t');
      const left = e.seen && e.seen.d && !e.seen.done && e.seen.t > 10 ? ` · ${clock(e.seen.d - e.seen.t)} left` : '';
      t.append(h('b', null, `${e.ep}${e.ep2 ? `–${e.ep2}` : ''}. ${e.title || `Episode ${e.ep}`}`), h('span', null, `${epCode(e)}${left}`));
      const done = !!(e.seen && e.seen.done);
      const m = h('button', `vp-ep-x${done ? ' on' : ''}`, '✓');
      m.type = 'button';
      m.title = done ? 'Watched: mark it not watched' : 'Mark watched';
      m.setAttribute('aria-label', `${done ? 'Mark not watched' : 'Mark watched'}: ${epCode(e)}`);
      m.setAttribute('aria-pressed', String(done));
      m.onclick = async (ev) => { ev.stopPropagation(); await api.vpMark(e.file, !done).catch(() => {}); refresh(); };
      row.append(p, t, m);
      row.onclick = () => load(e.file);
      row.onkeydown = (ev) => { if (ev.key === 'Enter') load(e.file); };
      strip(row, p, e.file);
      list2.append(row);
    }
    el.append(list2);
  }

  // ---------- The ambient glow: the picture's colours, softly, around it ----------
  const glow = $('vp-glow'), gctx = glow.getContext('2d');
  let glowOn = true;
  try { glowOn = localStorage.getItem('vp.glow') !== '0'; } catch { /* on */ }
  function placeGlow() {
    const r = stage.getBoundingClientRect(), pr = $('vp').getBoundingClientRect();
    if (!r.width) return;
    // (over the picture itself, inside the stage's black bars, thin black edges in the file left out)
    const q = picRect(r.width, r.height) || { x: 0, y: 0, w: r.width, h: r.height };
    glow.style.left = `${r.left - pr.left + q.x}px`;
    glow.style.top = `${r.top - pr.top + q.y}px`;
    glow.style.width = `${q.w}px`;
    glow.style.height = `${q.h}px`;
  }
  // ---------- Black bars in the file's own picture: trimmed off ----------
  // Found from frames all through the file (main.js: vp-bars). Until that's in, or where it can't be (a video
  // on your server), only thin edges, looked for in the frames as it plays: an edge counts only as far as it's black in every bright frame,
  // so a dark scene can't take any picture away, and anything wider than a sliver (real bars) is left.
  let trimOn = true;
  try { trimOn = localStorage.getItem('vp.trim') !== '0'; } catch { /* on */ }
  const NOEDGE = { l: 0, r: 0, t: 0, b: 0 }, edgesOf = new Map(); // file → { l, r, t, b (pixels), n (frames looked at) }
  const edge = () => { const e = trimOn && cur && !cur.follow ? edgesOf.get(cur.file) : null; if (!e || e.n < 3) return NOEDGE; if (!e.scan) return e; const px = (f, n) => (f > 0 ? Math.ceil(f * n) + 1 : 0), vw = video.videoWidth, vh = video.videoHeight; return { l: px(e.scan.l, vw), r: px(e.scan.r, vw), t: px(e.scan.t, vh), b: px(e.scan.b, vh) }; };
  // Where the picture (without those edges) goes in a stage w × h, and how the video gets there.
  function picRect(w, hh) {
    const vw = video.videoWidth, vh = video.videoHeight;
    if (!vw || !vh || !w || !hh) return null;
    const e = edge(), pick = stage.classList.contains('vp-fill-crop') ? Math.max : Math.min;
    const pw = vw - e.l - e.r, ph = vh - e.t - e.b, k0 = pick(w / vw, hh / vh), k = pick(w / pw, hh / ph);
    return { x: (w - pw * k) / 2, y: (hh - ph * k) / 2, w: pw * k, h: ph * k, e, k0, scale: k / k0, dx: ((e.r - e.l) / 2) * k, dy: ((e.b - e.t) / 2) * k };
  }
  let trimWas = '';
  function placeTrim() {
    const r = stage.getBoundingClientRect(), q = picRect(r.width, r.height), c = $('vp-fx');
    const any = q && (q.e.l || q.e.r || q.e.t || q.e.b);
    const sig = any ? [r.width, r.height, q.k0, q.e.l, q.e.r, q.e.t, q.e.b].join() : '';
    if (sig === trimWas) return;
    trimWas = sig;
    if (!any) { for (const x of [video, c]) { x.style.clipPath = ''; x.style.transform = ''; } return; }
    const ox = (r.width - video.videoWidth * q.k0) / 2, oy = (r.height - video.videoHeight * q.k0) / 2, px = (n) => `${Math.max(0, n)}px`;
    const cut = (x, y) => `inset(${px(y + q.e.t * q.k0)} ${px(x + q.e.r * q.k0)} ${px(y + q.e.b * q.k0)} ${px(x + q.e.l * q.k0)})`;
    const tf = `translate(${q.dx}px, ${q.dy}px) scale(${q.scale})`;
    // (in the mini player the picture is drawn without its edges: drawMini)
    video.style.clipPath = pipWin ? '' : cut(ox, oy); video.style.transform = pipWin ? '' : tf;
    c.style.clipPath = cut(0, 0); c.style.transform = tf;
  }
  const eyeC = document.createElement('canvas'), EYE = 48, LONG = 90;
  const eye = eyeC.getContext('2d', { willReadFrequently: true });
  // How many black lines there are along one side of this frame (null: too dark there to say).
  function blackLines(side) {
    const vw = video.videoWidth, vh = video.videoHeight, across = side === 'l' || side === 'r', n = EYE;
    eyeC.width = across ? n : LONG; eyeC.height = across ? LONG : n;
    if (across) eye.drawImage(video, side === 'l' ? 0 : vw - n, 0, n, vh, 0, 0, n, LONG); else eye.drawImage(video, 0, side === 't' ? 0 : vh - n, vw, n, 0, 0, LONG, n);
    const d = eye.getImageData(0, 0, eyeC.width, eyeC.height).data, line = [];
    for (let i = 0; i < n; i++) {
      let most = 0, sum = 0;
      for (let j = 0; j < LONG; j++) { const p = (across ? j * n + i : i * LONG + j) * 4, y = 0.2126 * d[p] + 0.7152 * d[p + 1] + 0.0722 * d[p + 2]; sum += y; if (y > most) most = y; }
      line.push({ most, avg: sum / LONG });
    }
    if (side === 'r' || side === 'b') line.reverse();
    let k = 0;
    while (k < n && line[k].most < 26) k++;
    if (k === n || Math.max(...line.slice(k, k + 6).map((x) => x.avg)) < 50) return null;
    return k;
  }
  // Wide bars trimmed: what's under them still looked at as it plays. Something there after all (a scene
  // that fills the whole frame, words in the bars): they're left alone from then on, for this video.
  function watchBars(e) {
    const vw = video.videoWidth, vh = video.videoHeight, q = edge();
    let hit = false;
    try {
      for (const [k, x, y, w, hh] of [['l', 0, 0, q.l - 6, vh], ['r', vw - q.r + 6, 0, q.r - 6, vh], ['t', 0, 0, vw, q.t - 6], ['b', 0, vh - q.b + 6, vw, q.b - 6]]) {
        if (!(e.scan[k] > 0.02)) continue;
        eyeC.width = 64; eyeC.height = 64;
        eye.drawImage(video, x, y, w, hh, 0, 0, 64, 64);
        const d = eye.getImageData(0, 0, 64, 64).data;
        let lit = 0;
        for (let i = 0; i < d.length; i += 4) if (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2] > 34) lit++;
        if (lit > 12) hit = k;
      }
    } catch { e.off = true; return; }
    e.hits = hit ? e.hits + 1 : 0;
    if (e.hits < 2) return;
    const ax = hit === 'l' || hit === 'r' ? ['l', 'r'] : ['t', 'b'];
    e.scan = { ...e.scan, [ax[0]]: 0, [ax[1]]: 0 };
    e.hits = 0;
    placeTrim(); placeFx(); placeGlow(); miniShape(); miniDirty = true;
  }
  function lookAtEdges() {
    if (!trimOn || (homeOn && !pipWin) || !cur || cur.follow || !cur.info.video || video.readyState < 2 || video.videoWidth < 320 || document.hidden) return;
    const c = cur, e = edgesOf.get(c.file) || { n: 0, seen: { l: 0, r: 0, t: 0, b: 0 }, raw: { l: EYE, r: EYE, t: EYE, b: EYE } };
    if (e.off) return;
    if (e.scan) { watchBars(e); return; }
    try {
      for (const k of ['l', 'r', 't', 'b']) { const v = blackLines(k); if (v != null) { e.seen[k]++; e.raw[k] = Math.min(e.raw[k], v); } }
    } catch { e.off = true; edgesOf.set(c.file, e); return; }
    e.n++;
    for (const k of ['l', 'r', 't', 'b']) {
      // (one line more: the picture's own edge is blended with the black)
      const most = Math.min(EYE - 8, (k === 'l' || k === 'r' ? video.videoWidth : video.videoHeight) * 0.02);
      e[k] = e.seen[k] >= 3 && e.raw[k] >= 1 && e.raw[k] <= most ? e.raw[k] + 1 : 0;
    }
    edgesOf.set(c.file, e);
    placeTrim(); placeGlow(); miniShape();
  }
  // (often at first, then now and then: a brighter scene can show an edge is thinner)
  let eyeAt = 0;
  setInterval(() => {
    const e = cur && edgesOf.get(cur.file), now = performance.now();
    if (video.paused || now - eyeAt < (e && e.scan ? 240 : e && e.n > 8 ? 3000 : 250)) return;
    eyeAt = now;
    lookAtEdges();
  }, 250);
  new ResizeObserver(placeTrim).observe(stage);
  video.addEventListener('loadedmetadata', placeTrim);
  new ResizeObserver(placeGlow).observe(stage);
  video.addEventListener('loadedmetadata', placeGlow);
  const glowCan = () => !!(glowOn && !homeOn && cur && cur.info.video && !pipWin && !isFull() && !document.hidden && document.body.classList.contains('mode-video') && video.readyState >= 2);
  let glowAt = 0;
  function drawGlow() {
    const can = glowCan();
    stage.classList.toggle('vp-glowing', can);
    if (!can) { glow.classList.remove('on'); return; }
    glowAt = performance.now();
    const e = edge();
    try { gctx.drawImage(video, e.l, e.t, video.videoWidth - e.l - e.r, video.videoHeight - e.t - e.b, 0, 0, glow.width, glow.height); glow.classList.add('on'); } catch { glow.classList.remove('on'); }
  }
  // With each frame the video shows (30 a second at most; fewer with Reduce effects), so it keeps up
  // with the picture; the timer only notices it going on or off.
  const glowGap = () => (window.NabbitLite && window.NabbitLite.reduceFx ? 150 : 28);
  if (video.requestVideoFrameCallback) (function next() { video.requestVideoFrameCallback(() => { if (glowOn && !homeOn && performance.now() - glowAt >= glowGap()) drawGlow(); next(); }); })();
  setInterval(() => { if (!glowCan() || !video.requestVideoFrameCallback || performance.now() - glowAt > 1000) drawGlow(); }, 160);


  // ---------- Picture: brightness, contrast, saturation, gamma, hue, warmth, sharpness; effects ----------
  // Drawn over the video with WebGL (src/video-fx.js), for every video, kept. At their defaults: the video
  // as it is, nothing extra drawn.
  const PIC = [
    ['brightness', 'Brightness', -0.5, 0.5, 0.01, (v) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}`],
    ['contrast', 'Contrast', 0.5, 1.8, 0.01, (v) => `${Math.round(v * 100)}%`],
    ['saturation', 'Saturation', 0, 2, 0.01, (v) => `${Math.round(v * 100)}%`],
    ['gamma', 'Gamma', 0.5, 2, 0.01, (v) => v.toFixed(2)],
    ['hue', 'Hue', -180, 180, 1, (v) => `${v > 0 ? '+' : ''}${Math.round(v)}°`],
    ['warmth', 'Warmth', -1, 1, 0.01, (v) => (v ? `${v > 0 ? 'warmer' : 'cooler'} ${Math.round(Math.abs(v) * 100)}` : '0')],
    ['sharpness', 'Sharpness', 0, 2, 0.05, (v) => (v ? `+${Math.round(v * 50)}` : '0')],
  ];
  const ADJ0 = window.VideoFx ? window.VideoFx.ADJUST0 : { brightness: 0, contrast: 1, saturation: 1, gamma: 1, hue: 0, warmth: 0, sharpness: 0 };
  let picAdj = { ...ADJ0 }, fx = null, fxFailed = false;
  try { const x = JSON.parse(localStorage.getItem('vp.picture') || 'null'); if (x) for (const k of Object.keys(ADJ0)) if (Number.isFinite(Number(x[k]))) picAdj[k] = Number(x[k]); } catch { /* as it is */ }
  const picPlain = () => Object.keys(ADJ0).every((k) => picAdj[k] === ADJ0[k]);
  // ReShade effects (src/reshade-fx.js): theirs, in their order
  const fxEffects = { get list() { return window.ReshadeFx ? window.ReshadeFx.effects() : []; } };
  const fxCtx = () => ({ apply: applyPicture, reopen: () => { if (setView) openSettings(setView); }, open: (v) => openSettings(v), osd, api, render: () => { if (fx) fx.render(); } });
  function fxError(e, eff) {
    // (a picture from another place can't be read: streamed instead, which can)
    if (e && e.name === 'SecurityError' && cur && cur.mode === 'direct') { if (!cur.tried.includes('direct')) cur.tried.push('direct'); setSrc(abs(), !video.paused); return; }
    osd(eff ? `${eff.name} stopped: ${String(e && e.message || e).split('\n')[0].slice(0, 120)}` : `The picture adjustments stopped: ${String(e && e.message || e).slice(0, 100)}`);
    if (api.vpLog) api.vpLog(`fx: ${eff ? eff.name : 'adjust'}: ${String(e && e.message || e).slice(0, 400)}`);
  }
  function applyPicture() {
    const want = !picPlain() || fxEffects.list.some((e) => e.on);
    if (want && !fx && !fxFailed && window.VideoFx) {
      try { fx = window.VideoFx.create(video, $('vp-fx'), { onError: fxError }); } catch (e) { fx = null; fxError(e); }
      if (!fx) { fxFailed = true; osd('Picture adjustments need WebGL, which isn\'t available here'); }
    }
    if (fx) { fx.setAdjust(picAdj); fx.setEffects(fxEffects.list); }
    stage.classList.toggle('fx-on', !!(fx && want));
    placeFx();
  }
  function savePicture() { try { localStorage.setItem('vp.picture', JSON.stringify(picAdj)); } catch { /* not kept */ } }
  // The canvas over the picture itself (as the video shows it: whole, or filling the screen).
  function placeFx() {
    const c = $('vp-fx'), r = stage.getBoundingClientRect(), vw = video.videoWidth, vh = video.videoHeight;
    if (!r.width || !vw || !vh) return;
    const k = stage.classList.contains('vp-fill-crop') ? Math.max(r.width / vw, r.height / vh) : Math.min(r.width / vw, r.height / vh);
    const w = vw * k, hh = vh * k;
    Object.assign(c.style, { left: `${(r.width - w) / 2}px`, top: `${(r.height - hh) / 2}px`, width: `${w}px`, height: `${hh}px` });
    if (fx) fx.render();
  }
  new ResizeObserver(placeFx).observe(stage);
  video.addEventListener('loadedmetadata', placeFx);
  function pictureUi() {
    const box = h('div', 'vp-sp vp-pic');
    for (const [k, label, min, max, step, fmt] of PIC) {
      const row = h('label', 'vp-pic-row');
      const v = h('em', null, fmt(picAdj[k]));
      const r = h('input');
      Object.assign(r, { type: 'range', min, max, step, value: picAdj[k] });
      r.setAttribute('aria-label', label);
      r.oninput = () => { picAdj[k] = Number(r.value); v.textContent = fmt(picAdj[k]); applyPicture(); };
      r.onchange = savePicture;
      // (double-click: back to as it was)
      r.ondblclick = (e) => { e.stopPropagation(); picAdj[k] = ADJ0[k]; r.value = ADJ0[k]; v.textContent = fmt(ADJ0[k]); applyPicture(); savePicture(); };
      const top = h('span', 'vp-pic-l');
      top.append(h('span', null, label), v);
      row.append(top, r);
      box.append(row);
    }
    return box;
  }
  applyPicture();
  // (effects kept from before: read again from their files)
  if (window.ReshadeFx && api.vpFxLoad) window.ReshadeFx.restore(api).then(applyPicture).catch(() => {});

  // ---------- Timing: the subtitles and the sound moved by hand (kept for each video) ----------
  const secs = (x) => (x ? `${x > 0 ? '+' : '−'}${Math.abs(x).toFixed(2).replace(/0$/, '')} s` : '0 s');
  function timingAll() { try { return JSON.parse(localStorage.getItem('vp.timing') || '{}') || {}; } catch { return {}; } }
  function timingOf(file) { const x = timingAll()[file] || {}; return { subDelay: Number(x.s) || 0, audioDelay: Number(x.a) || 0 }; }
  function timingSave() {
    const all = timingAll();
    if (cur.subDelay || cur.audioDelay) all[cur.file] = { s: cur.subDelay, a: cur.audioDelay, at: Date.now() }; else delete all[cur.file];
    const keys = Object.keys(all).sort((x, y) => (all[y].at || 0) - (all[x].at || 0));
    for (const k of keys.slice(300)) delete all[k];
    try { localStorage.setItem('vp.timing', JSON.stringify(all)); } catch { /* not kept */ }
  }
  const timingText = () => `Timing for this video: subtitles ${secs(cur.subDelay)}, sound ${secs(cur.audioDelay)}`;
  let restreamT = 0;
  function nudge(which, d, say) {
    if (!cur || cur.follow) return;
    const r3 = (x) => Math.round(x * 1000) / 1000;
    const word = (x) => (x > 0 ? ' later' : x < 0 ? ' earlier' : '');
    if (which === 's') {
      if (say && !cur.cues.length) { osd('No subtitles on: C turns them on'); return; }
      cur.subDelay = r3(Math.max(-60, Math.min(60, cur.subDelay + d)));
      subShown = ''; paintSubs(abs());
      if (say) osd(`Subtitles ${secs(cur.subDelay)}${word(cur.subDelay)}`);
    } else {
      if (!cur.info.audio.length || !d) { if (!d) cur.audioDelay = 0; return; }
      cur.audioDelay = r3(Math.max(-10, Math.min(10, cur.audioDelay + d)));
      if (say) osd(`Sound ${secs(cur.audioDelay)}${word(cur.audioDelay)}`);
      // (the sound streamed again from here, moved: after the last of quick presses)
      clearTimeout(restreamT);
      const c = cur;
      restreamT = setTimeout(() => { if (cur !== c) return; if (c.mode === 'direct' || !c.ms) setSrc(abs(), !video.paused); else seekTo(abs(), true); }, 400);
    }
    timingSave();
  }

  // ---------- How subtitles look: size, background, height (kept, for every video) ----------
  const LOOK0 = { size: 1, bg: 0.35, pos: 8 };
  let look = { ...LOOK0 };
  try { const x = JSON.parse(localStorage.getItem('vp.subLook') || 'null'); if (x) look = { size: Number(x.size) || 1, bg: Number.isFinite(Number(x.bg)) ? Number(x.bg) : LOOK0.bg, pos: Number(x.pos) || LOOK0.pos }; } catch { /* as it was */ }
  function applyLook() {
    const el = $('vp-subs');
    el.style.setProperty('--sub-scale', String(look.size));
    el.style.setProperty('--sub-bg', String(look.bg));
    el.style.setProperty('--sub-pos', `${look.pos}%`);
  }
  function setLook(p) {
    const n = { ...look, ...p };
    look = { size: Math.round(Math.max(0.6, Math.min(2.2, n.size)) * 10) / 10, bg: Math.round(Math.max(0, Math.min(1, n.bg)) * 100) / 100, pos: Math.max(2, Math.min(60, Math.round(n.pos))) };
    try { localStorage.setItem('vp.subLook', JSON.stringify(look)); } catch { /* not kept */ }
    applyLook();
    // (nothing on screen to see it by: a line for a moment)
    if (!subShown || subShown === 'sample') {
      $('vp-subs').innerHTML = '<span dir="auto">Subtitles look like this</span>';
      subShown = 'sample';
      clearTimeout(setLook.t);
      setLook.t = setTimeout(() => { if (subShown === 'sample') { $('vp-subs').textContent = ''; subShown = ''; } }, 2500);
    }
  }
  applyLook();

  // ---------- The whole picture, or the screen filled (its edges cut) ----------
  let fillOn = false;
  function toggleFill() {
    if (!cur || !cur.info.video) return;
    fillOn = !fillOn;
    stage.classList.toggle('vp-fill-crop', fillOn);
    placeFx();
    placeTrim(); placeGlow();
    osd(fillOn ? 'Filling the screen (edges cut)' : 'The whole picture');
    repaintSettings();
  }

  // ---------- Next and previous: the videos beside it in its folder (main.js: vp-near) ----------
  let autoNext = true;
  try { autoNext = localStorage.getItem('vp.autonext') !== '0'; } catch { /* on */ }
  const epCode = (e) => `S${String(e.season).padStart(2, '0')}E${String(e.ep).padStart(2, '0')}${e.ep2 ? `-E${String(e.ep2).padStart(2, '0')}` : ''}`;
  const nearName = (n) => (!n ? '' : n.ep ? `${epCode(n.ep)}${n.ep.title ? ` · ${n.ep.title}` : ''}` : n.name.replace(/\.[^.]+$/, ''));
  function paintNear() {
    const n = cur && !cur.follow ? cur.near : null;
    for (const k of ['prev', 'next']) {
      const b = $(`vp-${k}`), x = n && n[k];
      b.classList.toggle('hidden', !x);
      if (x) b.title = `${k === 'next' ? 'Next (N)' : 'Previous (P)'}: ${nearName(x)}`;
    }
  }
  function playNear(k) {
    const x = cur && !cur.follow && cur.near && cur.near[k];
    if (!x) { osd(k === 'next' ? 'Nothing after this one in its folder' : 'Nothing before this one in its folder'); return; }
    load(x.file);
  }
  $('vp-prev').onclick = () => playNear('prev');
  $('vp-next').onclick = () => playNear('next');
  // Up next: offered at the credits (a chapter called that), else the last 20 s; at the end, played after
  // 5 s (unless "Play the next one by itself" is off, or you said Cancel).
  function upAt() {
    const d = dur(), ch = cur.info.chapters.find((c) => /credit|outro|ending|^ed$|end ?card/i.test(c.title || '') && c.start > d * 0.6);
    return ch ? ch.start : d - Math.min(20, d * 0.1);
  }
  function checkUpNext() {
    if (!cur || cur.follow || !cur.near || !cur.near.next || cur.up.dismissed || !dur()) return;
    if (abs() >= upAt()) showUpNext(0); else if (!cur.up.timer) hideUpNext();
  }
  function showUpNext(count) {
    const el = $('vp-upnext');
    if (!el.classList.contains('hidden') && !count) return;
    el.textContent = '';
    const play = h('button', null, '▶ Play now');
    play.type = 'button';
    play.onclick = (e) => { e.stopPropagation(); playNear('next'); };
    const no = h('button', null, 'Cancel');
    no.type = 'button';
    no.onclick = (e) => { e.stopPropagation(); if (cur) cur.up.dismissed = true; hideUpNext(); };
    if (count) { const bar = h('i', 'vp-upnext-bar'); play.append(bar); bar.animate([{ width: '0%' }, { width: '100%' }], { duration: count, fill: 'forwards' }); }
    const row = h('div', 'vp-upnext-row');
    row.append(play, no);
    el.append(h('small', null, count ? `Up next in ${Math.round(count / 1000)} s` : 'Up next'), h('b', null, nearName(cur.near.next)), row);
    el.classList.remove('hidden');
  }
  function hideUpNext() {
    $('vp-upnext').classList.add('hidden');
    if (cur && cur.up) { clearTimeout(cur.up.timer); cur.up.timer = 0; }
  }
  function endedNext() {
    if (!cur || cur.follow || !cur.near || !cur.near.next || cur.up.dismissed || !autoNext) return;
    const c = cur;
    showUpNext(5000);
    clearTimeout(c.up.timer);
    c.up.timer = setTimeout(() => { if (cur === c && !c.up.dismissed) playNear('next'); }, 5000);
  }

  // ---------- Skip intro: while in a chapter called Intro, Opening or Recap ----------
  const INTRO = /\b(intro|opening|recap|previously)\b|^op$/i;
  function introNow() {
    if (!cur || cur.follow || !cur.info.chapters.length) return null;
    const t = abs();
    return cur.info.chapters.find((c) => INTRO.test(c.title || '') && c.end > c.start && t >= c.start && t < c.end - 1) || null;
  }
  function paintSkip() {
    const c = introNow(), b = $('vp-skip');
    b.classList.toggle('hidden', !c);
    if (c) { b.textContent = /recap|previously/i.test(c.title) ? 'Skip recap' : 'Skip intro'; b.dataset.to = String(c.end); }
  }
  $('vp-skip').onclick = (e) => { e.stopPropagation(); const to = Number($('vp-skip').dataset.to); $('vp-skip').classList.add('hidden'); if (to) seekTo(to); };

  // ---------- Mini player: a small window of its own, on top of everything ----------
  // The player's controls, subtitles, Skip intro and Up next move into it (a pop-out: src/popout.js,
  // main.js). The video itself stays in this page, out of sight, and each of its frames is drawn there:
  // it goes on playing without a gap both ways, its sound (and sound effects) as it was. ⤢ (or I) brings
  // it back; ✕ closes it and pauses. Where a window can't be opened: Chromium's own, the picture alone.
  let miniC = null, miniG = null, miniX = null, miniG2 = null, miniDirty = false, miniAt = -1, miniR = 0, miniTop = null;
  function miniPlayer() {
    if (!cur || cur.follow || !cur.info.video) { osd('The mini player is for videos'); return; }
    if (pipWin) { dock(true); return; }
    if (document.pictureInPictureElement) { document.exitPictureInPicture().catch(() => {}); return; }
    if (isFull()) full(false);
    closeSettings();
    toggleEps(false);
    const w = window.NabbitPop ? window.NabbitPop.open('video', { title: 'Nabbit', width: 480, height: 270, onClose: () => dock(false, true) }) : null;
    if (!w) { video.requestPictureInPicture().catch(() => osd('The mini player isn\'t available here')); return; }
    const d = w.document;
    pipWin = w;
    d.body.classList.add('vp-in-pip');
    // (the video out of sight, but still being shown: a hidden one would stop giving frames)
    video.classList.add('vp-away');
    video.style.clipPath = ''; video.style.transform = '';
    document.body.append(video);
    miniG = h('canvas', 'vp-mini-glow'); miniC = h('canvas', 'vp-mini-pic');
    miniG.width = 64; miniG.height = 36;
    miniX = miniC.getContext('2d', { alpha: true }); miniG2 = miniG.getContext('2d');
    miniC.onclick = () => { if (performance.now() - menuShut > 400) playPause(); };
    miniTop = h('div', 'vp-mini-top');
    const btn = (icon, label, fn) => { const b = h('button', 'vp-b'); b.type = 'button'; b.title = label; b.setAttribute('aria-label', label); b.onclick = fn; return ico(b, icon); };
    miniTop.append(h('span', 'vp-mini-t'), btn('dock', 'Back to Nabbit (I)', () => dock(true)), btn('close', 'Close', () => dock(false)));
    stage.prepend(miniG, miniC);
    stage.append(miniTop);
    d.body.append(stage);
    goHome(true); // (the rest of Nabbit's window: the pages, while it plays in its own)
    d.addEventListener('keydown', (e) => { onKey(e); if (!e.ctrlKey && !e.metaKey && !e.altKey) e.stopPropagation(); });
    d.addEventListener('dragover', (e) => e.preventDefault());
    d.addEventListener('drop', (e) => { e.preventDefault(); const p = [...(e.dataTransfer.files || [])].map((f) => api.pathForFile(f)).find(Boolean); if (p) load(p); });
    w.addEventListener('resize', miniFit);
    miniR = 0; trimWas = '-';
    miniName(); miniShape(); miniFit();
    setTimeout(miniFit, 300); // (its styles are in by then)
    const step = () => { if (pipWin !== w) return; drawMini(); w.requestAnimationFrame(step); };
    w.requestAnimationFrame(step);
    $('vp-pip').classList.add('on');
    $('vp-pip').title = 'Back to Nabbit (I)';
    stage.focus({ preventScroll: true });
    if (!video.paused) idleArm();
  }
  // Back into this page: back (shown here, playing on), or closed (paused).
  function dock(back, gone) {
    const w = pipWin;
    if (!w) return;
    closeSettings();
    const playing = !video.paused;
    pipWin = null;
    for (const x of [miniC, miniG, miniTop]) if (x) x.remove();
    miniC = miniG = miniTop = null;
    video.classList.remove('vp-away');
    // (the player into this page first, then the video into it: through the other window it would load again)
    $('vp').insertBefore(stage, $('vp-glow').nextSibling);
    stage.prepend(video);
    $('vp-pip').classList.remove('on');
    $('vp-pip').title = 'Mini player (I)';
    stage.classList.remove('tiny');
    trimWas = '-';
    if (!gone) window.NabbitPop.close('video', true);
    if (back) {
      if (window.NabbitMode && window.NabbitMode.get() !== 'video') window.NabbitMode.set('video');
      goHome(false);
      if (playing) video.play().catch(() => {});
      if (api.vpMini) api.vpMini({ focus: true }).catch(() => {});
      stage.focus({ preventScroll: true });
    } else { video.pause(); again(); }
    fit(); placeTrim(); placeFx(); placeGlow(); overVideo();
  }
  function miniFit() { if (!pipWin) return; fit(); stage.classList.toggle('tiny', stage.clientWidth < 400); placeTrim(); placeFx(); miniDirty = true; }
  function miniName() {
    if (!pipWin || !cur) return;
    const e = epOf(cur.file);
    miniTop.firstChild.textContent = `${$('vp-title').textContent}${e ? ` · ${epCode(e)}` : ''}`;
    pipWin.document.title = miniTop.firstChild.textContent;
  }
  // The window in the picture's own shape (thin black edges left out).
  function miniShape() {
    if (!pipWin || !video.videoWidth) return;
    const e = edge(), r = (video.videoWidth - e.l - e.r) / (video.videoHeight - e.t - e.b);
    if (Math.abs(r - miniR) < 0.002) return;
    miniR = r;
    if (api.vpMini) api.vpMini({ ratio: r }).catch(() => {});
  }
  // The frame showing now, when it's a new one (or the window changed).
  function drawMini() {
    if (!miniC || video.readyState < 2 || !video.videoWidth) return;
    const f = Math.floor(video.currentTime * Math.max(10, (cur && cur.info.video && cur.info.video.fps) || 30) + 0.01);
    if (f === miniAt && !miniDirty) return;
    miniAt = f; miniDirty = false;
    const w = stage.clientWidth, hh = stage.clientHeight, k = pipWin.devicePixelRatio || 1, q = picRect(w, hh), W = Math.round(w * k), H = Math.round(hh * k);
    if (!q || !W || !H) return;
    if (miniC.width !== W || miniC.height !== H) { miniC.width = W; miniC.height = H; }
    miniX.imageSmoothingQuality = 'medium';
    const src = [q.e.l, q.e.t, video.videoWidth - q.e.l - q.e.r, video.videoHeight - q.e.t - q.e.b];
    miniX.clearRect(0, 0, W, H);
    try { miniX.drawImage(video, ...src, q.x * k, q.y * k, q.w * k, q.h * k); } catch { return; }
    // (the glow, where the picture doesn't fill the window)
    const bars = glowOn && (q.x > 3 || q.y > 3);
    miniG.classList.toggle('on', bars);
    if (bars) { Object.assign(miniG.style, { left: `${q.x}px`, top: `${q.y}px`, width: `${q.w}px`, height: `${q.h}px` }); miniG2.drawImage(video, ...src, 0, 0, miniG.width, miniG.height); }
  }
  for (const ev of ['seeked', 'loadeddata', 'pause', 'playing']) video.addEventListener(ev, () => { miniDirty = true; });
  video.addEventListener('loadedmetadata', () => { miniName(); miniShape(); miniFit(); });

  // ---------- The keyboard's media keys (and Windows' media panel): a video's, once one has played ----------
  // Until music plays again, or you've left the Video section with it paused and no mini player.
  let hasKeys = false;
  const keysMine = () => hasKeys && !!cur && !cur.follow && (mini() || document.body.classList.contains('mode-video'));
  function mediaKey(k, x) {
    if (!keysMine()) return false;
    if (k === 'next' || k === 'prev') playNear(k);
    else if (k === 'stop') video.pause();
    else if (k === 'seek') { if (Number.isFinite(x)) seekTo(x); }
    else playPause();
    return true;
  }
  function mediaSay() {
    if (!keysMine() || !('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({ title: $('vp-sub').textContent || $('vp-title').textContent, artist: $('vp-sub').textContent ? $('vp-title').textContent : 'Nabbit', album: '' });
      navigator.mediaSession.playbackState = video.paused ? 'paused' : 'playing';
    } catch { /* not shown there */ }
  }
  video.addEventListener('play', () => { if (cur && !cur.follow) { hasKeys = true; setTimeout(mediaSay, 150); } });
  video.addEventListener('pause', () => setTimeout(mediaSay, 50));
  $('vp-pip').onclick = () => miniPlayer();
  video.addEventListener('enterpictureinpicture', () => { $('vp-pip').classList.add('on'); goHome(true); });
  video.addEventListener('leavepictureinpicture', () => { $('vp-pip').classList.remove('on'); if (!document.body.classList.contains('mode-video')) { if (!video.paused) video.pause(); } else if (homeOn && !video.paused) goHome(false); else again(); });
  const mini = () => !!(pipWin || document.pictureInPictureElement);

  // ---------- Drop a video on the player ----------
  const vp = $('vp');
  vp.addEventListener('dragover', (e) => { if ([...(e.dataTransfer.items || [])].some((i) => i.kind === 'file')) { e.preventDefault(); vp.classList.add('drop'); } });
  vp.addEventListener('dragleave', (e) => { if (!vp.contains(e.relatedTarget)) vp.classList.remove('drop'); });
  vp.addEventListener('drop', (e) => {
    e.preventDefault();
    e.stopPropagation(); // (the app's other drop handlers: not this one)
    vp.classList.remove('drop');
    const p = [...(e.dataTransfer.files || [])].map((f) => api.pathForFile(f)).find(Boolean);
    if (p) load(p);
  });
  const pick = async () => { const p = await api.vpPick(); if (p) load(p); };
  $('vp-pick').onclick = pick;
  $('vp-pick2').onclick = pick;

  // ---------- What's here: where you were, your shows and videos, YouTube's details ----------
  let list = null, shows = null;
  async function refresh(force) {
    const [l, sh, y] = await Promise.all([api.vpList().catch(() => ({ going: [], files: [] })), (api.vpShows ? api.vpShows(force === true) : Promise.resolve(null)).catch(() => null),
      (api.ytHome ? api.ytHome() : Promise.resolve(null)).catch(() => null)]);
    list = l; shows = sh; yt = y;
    loadRecs();
    if (homeOn && (page === 'history' || page === 'list')) loadLists();
    paintList();
  }
  const size = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(n / 1e6))} MB`);
  function paintList() {
    if (!list) return;
    if (cur && !cur.follow) paintMeta();
    paintEps();
    paintHome();
  }
  // Where it looks: the folders, more of them, look again.
  function foldersBox() {
    const box = h('div', 'vh-modal'), panel = h('div', 'vh-modal-p');
    const close = () => { box.remove(); $('vp-folders-btn').focus(); };
    box.onclick = (e) => { if (e.target === box) close(); };
    box.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Escape') close(); };
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Video folders');
    const l = h('div', 'vh-modal-l vp-folders');
    const paint = () => {
      l.textContent = '';
      for (const d of (shows && shows.folders) || []) {
        const r = h('div', 'vp-folder'), n = h('span', null, d);
        n.title = d;
        const x = bigBtn(null, 'Remove', async () => { await api.vpFolderRemove(d).catch(() => {}); await refresh(true); paint(); });
        x.title = 'Stop looking here (nothing is deleted)';
        x.setAttribute('aria-label', `Stop looking in ${d}`);
        r.append(n, x);
        l.append(r);
      }
      if (!l.childNodes.length) l.append(h('p', 'vh-none', 'None: add one.'));
    };
    paint();
    const look = bigBtn('ghost', 'Look again', async () => { look.disabled = true; look.textContent = 'Looking…'; await refresh(true); paint(); look.disabled = false; look.textContent = 'Look again'; });
    const ab = h('label', 'vh-modal-all'), cb = h('input');
    cb.type = 'checkbox';
    cb.checked = aboutOn;
    cb.onchange = () => { aboutOn = cb.checked; try { localStorage.setItem('vp.about', aboutOn ? '1' : '0'); } catch { /* not kept */ } again(); };
    ab.append(cb, h('span', null, 'Posters and descriptions for your shows, looked up by name on TMDB'));
    const btns = h('div', 'vh-modal-b');
    btns.append(look, bigBtn('ghost', 'Add a folder…', async () => { const f = await api.vpFolderAdd().catch(() => null); if (f) { await refresh(true); paint(); } }), bigBtn('primary', 'Done', close));
    panel.append(h('b', null, 'Video folders'), h('p', 'vh-modal-n', 'Where Nabbit looks for your shows and videos.'), l, ...(window.MoviesTv ? [ab] : []), btns);
    box.append(panel);
    $('vp').append(box);
    btns.lastChild.focus();
  }
  $('vp-folders-btn').onclick = foldersBox;
  // Into the Video section: the list fresh; out of it: the video paused.
  document.addEventListener('nabbit-mode', (e) => {
    paintWatch(e.detail === 'video');
    if (e.detail === 'video') { refresh(); if (cur && cur.follow) { document.title = `${cur.follow.title} · Nabbit`; followTick(true); } }
    else { if (cur && !video.paused && !mini()) video.pause(); if (isFull()) full(false); closeSettings(); }
  });
  paintWatch();
  if (document.body.classList.contains('mode-video')) refresh();

  // ---------- A song's music video, following the song (the music player keeps its sound) ----------
  // The picture follows where the song is (YouTube's video lined up part by part with your file, as under
  // the cover): play / pause, seek and volume here work the song. Next song: its video if it has one.
  let followT = 0;
  function follow(link, opts = {}) {
    if (!link) { osd('No music video for this song'); return; }
    seq++;
    saveProgress();
    if (cur && cur.id) api.vpStop(cur.id);
    // (the old stream's address let go only after the new source is set: let go before, it can fail
    // the new load)
    const oldUrl = video.src && video.src.startsWith('blob:') ? video.src : null;
    teardown(true);
    stopFollow();
    closeSettings();
    if (pipWin) dock(false);
    stage.classList.add('has');
    $('vp-empty').classList.add('hidden');
    goHome(false);
    busy(null);
    document.body.classList.add('vp-mv');
    document.body.classList.remove('vp-playing');
    cur = { id: null, file: link.file, follow: link, info: { title: link.title, duration: link.duration, video: { width: 0, height: 0, fps: 30 }, audio: [], subs: [], chapters: [], external: [] }, mode: 'follow', a: 0, sub: null, cues: [], thumbs: null, ab: [null, null], tried: [], ms: null };
    $('vp-subs').textContent = ''; subShown = '';
    video.muted = true;
    video.src = link.url;
    if (oldUrl) setTimeout(() => URL.revokeObjectURL(oldUrl), 1000);
    video.preservesPitch = true;
    vol = link.volume; muted = vol === 0; paintVol();
    paintMeta(); paintNear(); hideUpNext(); paintSkip(); toggleEps(false); paintEps();
    $('vp-sub').textContent = 'Music video';
    paintMarks(); paintAB(); paintList(); paintPlay();
    video.addEventListener('loadedmetadata', () => followTick(true), { once: true });
    followT = setInterval(() => followTick(false), 120);
    // In the background (the music player has it showing): ready here, paused till you come over.
    if (opts.background) return;
    document.title = `${link.title} · Nabbit`;
    if (window.NabbitMode && window.NabbitMode.get() !== 'video') window.NabbitMode.set('video');
    if (opts.full && !isFull()) full(true);
    stage.focus({ preventScroll: true });
  }
  // The music player's music video, taken in the background: unless a video of your own is open here,
  // or it's this one already.
  function adopt(link) {
    if (!link) return;
    if (cur && !cur.follow) return;
    if (cur && cur.follow && cur.follow.key === link.key && followT) return;
    follow(link, { background: true });
  }
  function stopFollow() { clearInterval(followT); followT = 0; }
  function followTick(force) {
    const c = cur;
    if (!c || !c.follow) { stopFollow(); return; }
    const L = c.follow;
    // The song changed: its music video, if it has one; else this ends.
    if (!L.alive()) {
      const n = window.Player && window.Player.musicVideoLink ? window.Player.musicVideoLink() : null;
      if (n && n.key !== L.key) { follow(n, {}); return; }
      if (!n) { stopFollow(); video.pause(); if (document.body.classList.contains('mode-video')) osd('This song has no music video'); return; }
      return;
    }
    if (!document.body.classList.contains('mode-video')) { if (!video.paused) video.pause(); return; }
    const m = L.videoTime(L.heard()), hold = typeof m === 'object', want = Math.max(0, hold ? m.hold : m);
    if (video.readyState >= 1 && (force || Math.abs(video.currentTime - want) > (hold ? 0.5 : 0.12))) { try { video.currentTime = want; } catch { /* not ready */ } }
    if (video.playbackRate !== L.rate) video.playbackRate = L.rate;
    if ((L.paused || hold) && !video.paused) video.pause();
    if (!L.paused && !hold && video.paused) video.play().catch(() => {});
    paintTime(); paintPlay();
  }

  // A video opened anywhere in Nabbit (Recent downloads, the conversion window's Open: main.js) plays here.
  if (api.onVideoOpen) api.onVideoOpen((p) => { if (window.NabbitMode) window.NabbitMode.set('video'); load(p); });
  window.VideoPlayer = { follow, adopt, mediaKey, get hasKeys() { return keysMine(); }, musicPlays: () => { const was = hasKeys; hasKeys = false; return was; }, open: (file) => { if (window.NabbitMode) window.NabbitMode.set('video'); load(file); }, get current() { return cur ? { file: cur.file, t: abs(), d: dur(), mode: cur.mode } : null; },
    // (for plug-ins: src/plugin-host.js)
    get playing() { return !!cur && !video.paused && !video.ended; }, toggle: () => playPause(), pause: () => { if (cur && !video.paused) playPause(); }, seek: (t) => { if (cur) seekTo(Math.max(0, Math.min(Number(t) || 0, dur() || 0))); } };
})();
