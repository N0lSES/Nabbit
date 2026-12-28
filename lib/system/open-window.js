// The small window: a music or video file opened with Nabbit from Windows (start.js). A program of its
// own, beside the app and never part of it: its own data folder (userData/open-window) and its own "one copy
// at a time", so the app's music, queue, history and scrobbles are left alone, whether the app is running or
// not. It only reads the file: nothing is looked up online.
//   Another file opened: it takes the place of the one in the window. Several opened together: a list.
//   Videos: the window is as big as the video; bigger than the screen, it's maximized; and once maximized it
//   stays so for the next one.
//   Closed, the window is kept ready (hidden, the file let go) for a minute, so the next file opens at once.
const { app, BrowserWindow, ipcMain, dialog, shell, screen, nativeTheme } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn, execFile } = require('child_process');
const { pathToFileURL } = require('url');
const http = require('http');
const F = require('./open-files');

const ROOT = path.join(__dirname, '..', '..');
const KEEP_READY = 60e3;
const TOGETHER = 600; // (files Explorer opens together start within this of each other, ms)
const TITLE = 38, BAR = 84; // the video window's title bar and controls (src/open.html: --title, --bar)
const MUSIC = { width: 880, height: 516 }, MUSIC_LIST = { width: 880, height: 680 };
const SIDE = 340; // the lyrics or effects beside a song (src/open.css: --side)
const MIN = { audio: { width: 660, height: 480 }, video: { width: 560, height: 360 } };

function start(ask, settings) {
  const dataDir = path.join(app.getPath('userData'), 'open-window');
  try { fs.mkdirSync(dataDir, { recursive: true }); } catch { /* Electron says so, if it matters */ }
  app.setPath('userData', dataDir);
  const log = (msg) => {
    try {
      const f = path.join(dataDir, 'log.txt');
      try { if (fs.statSync(f).size > 256e3) fs.renameSync(f, `${f}.old`); } catch { /* new */ }
      fs.appendFileSync(f, `[${new Date().toISOString()}] ${String(msg).slice(0, 2000)}\n`);
    } catch { /* not kept */ }
  };
  process.on('uncaughtException', (e) => log((e && e.stack) || e));
  process.on('unhandledRejection', (e) => log((e && e.stack) || e));
  const began = process.getCreationTime() || Date.now();
  // The one already open takes it from here.
  if (!app.requestSingleInstanceLock({ files: ask.files, quit: ask.quit, began }) || ask.quit) { app.exit(0); return; }

  // Its own button on the taskbar, so a pinned Nabbit still opens Nabbit.
  if (process.platform === 'win32') app.setAppUserModelId('com.nabbit.app.open');
  // The media keys stay the app's (and any other player's).
  app.commandLine.appendSwitch('disable-features', 'HardwareMediaKeyHandling,MediaSessionService');
  // Nothing goes over the network, Chromium's own updates and dictionaries included: no address but this
  // computer's own is ever found (videos that need repacking come from a server on it: video-main.js).
  app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND , EXCLUDE 127.0.0.1');
  app.commandLine.appendSwitch('no-proxy-server');
  for (const s of ['disable-component-update', 'disable-background-networking']) app.commandLine.appendSwitch(s);
  // (as main.js: a hardware overlay can keep an old size and squeeze the picture)
  if (process.platform === 'win32') for (const s of ['disable_direct_composition_video_overlays', 'disable_direct_composition_sw_video_overlays']) app.commandLine.appendSwitch(s, '1');
  if (['light', 'dark', 'system'].includes(settings.theme)) nativeTheme.themeSource = settings.theme;
  const classic = () => { try { return JSON.parse(fs.readFileSync(path.join(dataDir, '..', 'settings.json'), 'utf8')).classic === true; } catch { return false; } }; // (Settings → Look → Theme preset: Classic)
  const accent = () => { try { const a = JSON.parse(fs.readFileSync(path.join(dataDir, '..', 'settings.json'), 'utf8')).accent; return /^#[0-9a-f]{6}$/i.test(a || '') ? a : ''; } catch { return ''; } };

  const unpacked = (p) => p.replace('app.asar', 'app.asar.unpacked');
  const FFMPEG = unpacked(require('ffmpeg-static'));
  const FFPROBE = unpacked(require('ffprobe-static').path);
  const isFile = (f) => { try { return fs.statSync(f).isFile(); } catch { return false; } };

  // ---------- The file, for the page to play ----------
  // Read from a server on this computer rather than file://: only then can the meter, the oscilloscope and
  // the effects have the sound. An address of its own for each file, that nothing else can guess.
  const KEY = require('crypto').randomBytes(16).toString('hex'), served = new Map();
  let servedN = 0;
  const MIME = { mp3: 'audio/mpeg', flac: 'audio/flac', m4a: 'audio/mp4', m4b: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', webm: 'video/webm', ogv: 'video/ogg' };
  const server = http.createServer((req, res) => {
    const m = /^\/([0-9a-f]{32})\/(\d+)$/.exec(req.url), file = m && m[1] === KEY && served.get(m[2]);
    let size = 0;
    try { size = fs.statSync(file).size; } catch { res.writeHead(404); res.end(); return; }
    const head = { 'Content-Type': MIME[F.extOf(file)] || 'video/mp4', 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' };
    const r = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
    const a = r ? Number(r[1]) : 0, z = r && r[2] ? Math.min(size - 1, Number(r[2])) : size - 1;
    if (r && a >= size) { res.writeHead(416, { ...head, 'Content-Range': `bytes */${size}` }); res.end(); return; }
    res.writeHead(r ? 206 : 200, { ...head, 'Content-Length': size ? z - a + 1 : 0, ...(r ? { 'Content-Range': `bytes ${a}-${z}/${size}` } : {}) });
    if (req.method === 'HEAD' || !size) { res.end(); return; }
    const s = fs.createReadStream(file, { start: a, end: z, highWaterMark: 256 << 10 });
    s.on('error', () => res.destroy());
    res.on('close', () => s.destroy()); // (let go of: the file is free)
    s.pipe(res);
  });
  const port = new Promise((ok) => { server.once('error', (e) => { log(`No local server: ${e.message}`); ok(0); }); server.listen(0, '127.0.0.1', () => ok(server.address().port)); });
  async function urlOf(file) {
    const p = await port, n = String(++servedN);
    if (!p) return pathToFileURL(file).href;
    served.set(n, file);
    if (served.size > 4) served.delete(served.keys().next().value);
    return `http://127.0.0.1:${p}/${KEY}/${n}`;
  }

  // ---------- Reading a file ----------
  // What's in it (ffprobe), asked once: the window's size, the details and the player all use it.
  const probes = new Map();
  function probe(file) {
    let key = file;
    try { const st = fs.statSync(file); key = `${file}|${st.size}|${st.mtimeMs}`; } catch { /* said when it's opened */ }
    if (!probes.has(key)) {
      const p = new Promise((resolve, reject) => execFile(FFPROBE, ['-v', 'error', '-show_streams', '-show_format', '-show_chapters', '-of', 'json', file],
        { windowsHide: true, maxBuffer: 32 << 20, timeout: 30000 }, (err, out) => { if (err) { reject(new Error('Couldn\'t read this file.')); return; } try { resolve(JSON.parse(out)); } catch (e) { reject(e); } }));
      p.catch(() => probes.delete(key));
      probes.set(key, p);
      if (probes.size > 8) probes.delete(probes.keys().next().value);
    }
    return probes.get(key);
  }
  // Work for the file on show (its cover, its waveform): stopped when another takes its place.
  const kids = new Set();
  const stopKids = () => { for (const k of kids) { try { k.kill(); } catch { /* gone */ } } kids.clear(); };
  function run(args, onData) {
    return new Promise((resolve) => {
      const k = spawn(FFMPEG, ['-v', 'error', '-nostdin', ...args], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
      try { os.setPriority(k.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* as it is */ }
      kids.add(k);
      const parts = [];
      k.stdout.on('data', (d) => (onData ? onData(d) : parts.push(d)));
      k.on('error', () => { kids.delete(k); resolve(null); });
      k.on('close', () => { kids.delete(k); resolve(Buffer.concat(parts)); });
    });
  }
  // The picture in the file, else one in its folder → an address the page can show, or null.
  async function coverOf(file) {
    const b = await run(['-i', file, '-map', '0:v:0', '-frames:v', '1', '-vf', 'scale=400:400:force_original_aspect_ratio=increase,crop=400:400', '-c:v', 'mjpeg', '-q:v', '3', '-f', 'image2pipe', '-']);
    if (b && b.length) return `data:image/jpeg;base64,${b.toString('base64')}`;
    try {
      const dir = path.dirname(file), names = await fs.promises.readdir(dir);
      for (const re of [/^cover\.(jpe?g|png|webp)$/i, /^(folder|front)\.(jpe?g|png|webp)$/i, /^album ?art\.(jpe?g|png|webp)$/i]) { const n = names.find((x) => re.test(x)); if (n) return pathToFileURL(path.join(dir, n)).href; }
    } catch { /* none */ }
    return null;
  }
  // The loudness (RMS) of each of 600 slices, sent as it's read, so the bar fills in at once.
  const SLICES = 600;
  async function waveOf(file, duration, tell) {
    if (!(duration > 0)) return;
    const RATE = 8000, per = (duration * RATE) / SLICES, sum = new Float64Array(SLICES), cnt = new Float64Array(SLICES);
    let n = 0, odd = null, told = 0;
    const now = (done) => tell({ done, upTo: Math.min(SLICES, Math.ceil(n / per)), v: Array.from(sum, (s, i) => (cnt[i] ? Math.round(Math.sqrt(s / cnt[i]) * 1000) / 1000 : 0)) });
    await run(['-i', file, '-map', '0:a:0', '-ac', '1', '-ar', String(RATE), '-c:a', 'pcm_s16le', '-f', 's16le', '-'], (d) => {
      if (odd) { d = Buffer.concat([odd, d]); odd = null; }
      const end = d.length - (d.length % 2);
      if (end < d.length) odd = Buffer.from(d.subarray(end));
      for (let i = 0; i < end; i += 2) { const v = d.readInt16LE(i) / 32768, b = Math.min(SLICES - 1, Math.floor(n++ / per)); sum[b] += v * v; cnt[b]++; }
      if (Date.now() - told > 120) { told = Date.now(); now(false); }
    });
    if (n) now(true);
  }
  const trackOf = (file, json) => { let st = {}; try { st = fs.statSync(file); } catch { /* gone */ } return require('../player/library').trackFromProbe(file, json, st); };

  // The words in its tags, else in a .lrc file of the same name → { lines: [{ t, text }] } (timed), { text }, or null.
  function lyricsOf(file, json) {
    const all = { ...((json.streams || []).find((x) => x.codec_type === 'audio') || {}).tags, ...(json.format || {}).tags };
    let text = '';
    for (const [k, v] of Object.entries(all)) if (/^(lyrics(-\w+)?|unsyncedlyrics|uslt|©lyr)$/i.test(k) && String(v).trim()) { text = String(v); break; }
    if (!text) { try { const b = fs.readFileSync(path.join(path.dirname(file), `${path.parse(file).name}.lrc`)); text = (b[0] === 0xff && b[1] === 0xfe ? b.toString('utf16le') : b.toString('utf8')).replace(/^\uFEFF/, ''); } catch { /* none */ } }
    if (!text.trim()) return null;
    const lines = require('../player/library').parseLrc(text);
    return lines ? { lines: lines.map((l) => ({ t: l.t, text: l.text })) } : { text: text.replace(/^\[[a-z]+:.*\]\s*$/gim, '').trim().slice(0, 100000) };
  }

  // ---------- The window ----------
  let side = false; // (wider, for the lyrics or the effects)
  let win = null, pageReady = false, waiting = null, seq = 0, quitting = false, idle = null;
  let list = [], at = 0, lastBegan = 0, kind = '';
  let keepMax = false, wantMax = false; // a maximized video window stays so for the next video
  let settled = null; // (a song after a maximized video: shown once the window is small again)
  let fitLater = null; // (a new video or a song while maximized or full screen: its size, for when that ends)
  const send = (channel, v) => { if (win && !win.isDestroyed()) win.webContents.send(channel, v); };
  const up = () => !!win && !win.isDestroyed() && win.isVisible();
  const frameState = () => send('of-frame', { max: win.isMaximized(), full: win.isFullScreen() });
  function makeWindow() {
    win = new BrowserWindow({
      ...MUSIC, show: false, frame: false, title: 'Nabbit', icon: path.join(ROOT, 'src', 'assets', 'icon.png'),
      backgroundColor: nativeTheme.shouldUseDarkColors ? '#151514' : '#f3f3f1',
      webPreferences: { preload: path.join(__dirname, 'open-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required', spellcheck: false },
    });
    win.setMenuBarVisibility(false);
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (e) => e.preventDefault()); // (a file dropped on it is opened: of-act)
    win.webContents.on('console-message', (e) => { if (e && e.level === 'error') log(`${e.message} (${String(e.sourceId).split('/').pop()}:${e.lineNumber})`); });
    // (the page crashed: a new one, with the file again)
    win.webContents.on('render-process-gone', (_e, d) => { log(`Page gone: ${d && d.reason}`); if (quitting || !d || d.reason === 'clean-exit') return; pageReady = false; if (up() && list.length) { const i = at; win.reload(); play(i); } else app.quit(); });
    win.on('close', (e) => { if (quitting) return; e.preventDefault(); putAway(); });
    for (const ev of ['maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen']) win.on(ev, () => { if (kind === 'video' && up() && !win.isMinimized() && (ev === 'maximize' || ev === 'unmaximize')) keepMax = ev === 'maximize'; frameState(); if (ev === 'unmaximize' || ev === 'leave-full-screen') setImmediate(fitNow); });
    win.loadFile(path.join(ROOT, 'src', 'open.html'), classic() ? { query: { classic: '1' } } : {});
  }
  function fitNow() {
    if (!fitLater || !win || win.isDestroyed() || win.isMaximized() || win.isFullScreen()) return;
    const go = fitLater;
    fitLater = null;
    go();
  }
  // Out of maximized or full screen, then to its size. (At once on Windows; some systems take a moment.)
  async function shrink(to, my) {
    for (let i = 0; i < 25; i++) {
      if (my !== seq || win.isDestroyed()) return;
      if (win.isFullScreen()) win.setFullScreen(false);
      else if (win.isMaximized()) win.unmaximize();
      else { win.setBounds(to); if (i === 0) return; }
      if (i && !win.isMaximized() && !win.isFullScreen() && win.getBounds().width === to.width) return;
      if (i || win.isMaximized() || win.isFullScreen()) await new Promise((r) => setTimeout(r, 40));
    }
  }
  function putAway() {
    seq++;
    fitLater = null;
    stopKids();
    waiting = null; list = []; kind = ''; keepMax = false; wantMax = false; side = false;
    send('of-stop');
    if (win.isFullScreen()) win.setFullScreen(false);
    win.hide();
    clearTimeout(idle);
    idle = setTimeout(() => app.quit(), KEEP_READY);
  }
  const place = () => (up() ? screen.getDisplayMatching(win.getBounds()) : screen.getDisplayNearestPoint(screen.getCursorScreenPoint()));
  function sizeFor(next, info) {
    const was = kind, d = place(), a = d.workArea;
    kind = next;
    wantMax = false; fitLater = null; settled = null;
    win.setMinimumSize(Math.min(MIN[next].width, a.width), Math.min(MIN[next].height, a.height));
    if (next === 'video' || was !== 'audio') side = false; // (the page asks again when it wants it)
    if (next === 'video') {
      const r = F.videoWindow(info, { scale: d.scaleFactor || 1, area: a }, { chrome: TITLE + BAR, min: MIN.video, at: up() ? win.getNormalBounds() : null });
      if (up() && (win.isMaximized() || win.isFullScreen())) {
        const full = win.isFullScreen();
        fitLater = () => { win.setBounds(r.bounds); if (full && r.maximize) win.maximize(); };
        return;
      }
      wantMax = r.maximize || keepMax;
      win.setBounds(r.bounds);
      return;
    }
    const big = win.isFullScreen() || win.isMaximized();
    const size = list.length > 1 ? MUSIC_LIST : MUSIC;
    if (up() && was === 'audio') { const b = win.getBounds(); if (list.length > 1 && b.height < size.height && b.height <= MUSIC.height) win.setBounds({ ...b, y: Math.max(a.y, Math.min(b.y, a.y + a.height - size.height)), height: Math.min(size.height, a.height) }); return; }
    const w = Math.min(size.width, a.width), h = Math.min(size.height, a.height), b = up() ? win.getNormalBounds() : null;
    const x = b ? b.x + (b.width - w) / 2 : a.x + (a.width - w) / 2, y = b ? b.y + (b.height - h) / 2 : a.y + (a.height - h) / 2;
    const to = { x: Math.round(Math.max(a.x, Math.min(x, a.x + a.width - w))), y: Math.round(Math.max(a.y, Math.min(y, a.y + a.height - h))), width: w, height: h };
    if (big) settled = shrink(to, seq); else win.setBounds(to);
  }
  function show() {
    if (win.isMinimized()) win.restore();
    if (wantMax && !win.isMaximized() && !win.isFullScreen()) win.maximize();
    wantMax = false;
    win.show();
    win.moveTop();
    win.focus();
    // (for the test on Windows: what's shown, how big, and how long it took)
    if (process.env.NABBIT_OPEN_TRACE) {
      const took = Math.round(Date.now() - lastBegan), what = `${kind} ${path.basename(list[at])}`, n = list.length;
      setTimeout(() => { const b = win.getBounds(); log(`shown ${what} ${b.width}x${b.height}${win.isMaximized() ? ' maximized' : ''} list ${n} after ${took} ms`); }, 300);
    }
  }

  // ---------- Opening ----------
  const names = () => list.map((f) => ({ name: path.basename(f) }));
  function open(files, begin) {
    clearTimeout(idle);
    const got = [];
    for (const f of files.map((x) => path.resolve(x))) {
      if (F.kindOf(f) !== 'playlist') { got.push(f); continue; }
      try {
        const raw = fs.readFileSync(f), text = raw.toString('utf8'); // (old .m3u files are in Windows' own letters)
        got.push(...F.playlistFiles(text.includes('\uFFFD') ? raw.toString('latin1') : text, path.dirname(f)).filter(isFile));
      } catch (e) { log(e.message); }
    }
    const together = list.length && begin && Math.abs(begin - lastBegan) < TOGETHER;
    if (begin) lastBegan = Math.max(together ? lastBegan : 0, begin);
    if (!got.length) {
      if (!list.length) { win.hide(); dialog.showErrorBox('Nabbit', `None of the songs in “${path.basename(files[0] || '')}” were found on this computer.`); idle = setTimeout(() => app.quit(), 1000); }
      return;
    }
    if (together) {
      // (opened with the one before: into the same list, by name, that one still playing)
      const now = list[at], all = [...new Set([...list, ...got])].sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
      list = all; at = all.indexOf(now);
      if (kind === 'audio') sizeFor('audio');
      send('of-list', { list: names(), at });
      return;
    }
    list = got;
    play(0);
  }
  async function play(i) {
    const my = ++seq, file = list[i];
    if (!file) return;
    at = i;
    stopKids();
    const live = () => my === seq;
    let json = null, k = F.kindOf(file) === 'audio' ? 'audio' : 'video', bad = '';
    const asked = probe(file).then((j) => { json = j; return j; });
    asked.catch(() => {});
    // A song plays straight away; a video's size is needed first (and whether there is a picture at all).
    if (k === 'video') { try { await asked; } catch (e) { bad = e.message; } if (!live()) return; }
    const info = json ? require('../video/video-player').probeInfo(json, file) : null;
    if (k === 'video' && info && !info.video) k = 'audio';
    if (bad) k = 'audio';
    sizeFor(k, info && info.video);
    win.setTitle(`${path.basename(file)} · Nabbit`);
    const url = await urlOf(file);
    if (!live()) return;
    waiting = { seq: my, kind: k, file, name: path.basename(file), folder: path.dirname(file), url, list: names(), at, accent: accent(), classic: classic(),
      bad: bad || (isFile(file) ? '' : 'This file isn\'t there any more.'), track: json && k === 'audio' ? trackOf(file, json) : null, lyrics: json && k === 'audio' ? lyricsOf(file, json) : undefined };
    if (pageReady) send('of-open', waiting);
    if (k !== 'audio' || bad) return;
    try {
      await asked;
      if (!live()) return;
      const t = trackOf(file, json);
      const lyrics = lyricsOf(file, json);
      send('of-info', { seq: my, track: t, lyrics });
      waiting = { ...waiting, track: t || waiting.track, lyrics };
      coverOf(file).then((url) => { if (live()) { waiting = { ...waiting, cover: url }; send('of-cover', { seq: my, url }); } }).catch(() => {});
      await waveOf(file, t && t.duration, (w) => { if (live()) send('of-wave', { seq: my, ...w }); });
    } catch (e) { if (live()) send('of-info', { seq: my, track: null, bad: e.message }); }
  }

  // ---------- What the page asks for ----------
  ipcMain.on('of-ready', () => { pageReady = true; if (waiting) send('of-open', waiting); });
  ipcMain.on('of-shown', async (_e, n) => { await settled; if (n === seq && list.length) show(); });
  ipcMain.on('of-go', (_e, i) => { if (Number.isInteger(i) && list[i]) play(i); });
  ipcMain.on('of-log', (_e, t) => log(`${list[at] ? path.basename(list[at]) : ''}: ${t}`));
  ipcMain.handle('fx-source', () => require('../audio/fx-source')());
  // Beside a song: the window grows to the right (or to the left at the screen's edge), and back.
  function setSide(on) {
    if (on === side || kind !== 'audio') return;
    side = on;
    if (win.isMaximized() || win.isFullScreen()) return;
    const a = screen.getDisplayMatching(win.getBounds()).workArea, b = win.getBounds();
    const width = Math.min(a.width, Math.max(MIN.audio.width, b.width + (on ? SIDE : -SIDE)));
    win.setBounds({ x: Math.max(a.x, Math.min(b.x, a.x + a.width - width)), y: b.y, width, height: b.height });
  }
  ipcMain.on('of-played', (_e, how, why) => { if (process.env.NABBIT_OPEN_TRACE && list[at]) log(`${how ? 'plays' : 'fails'} ${path.basename(list[at])} ${how || why}`); });
  ipcMain.on('of-live', () => { if (process.env.NABBIT_OPEN_TRACE) log(`sound through the effects after ${Math.round(Date.now() - lastBegan)} ms`); });
  ipcMain.on('of-window', (_e, what, v) => {
    if (what === 'side') { setSide(!!v); return; }
    if (what === 'min') win.minimize();
    else if (what === 'max') { if (win.isMaximized()) win.unmaximize(); else win.maximize(); }
    else if (what === 'full') win.setFullScreen(typeof v === 'boolean' ? v : !win.isFullScreen());
    else if (what === 'pin') win.setAlwaysOnTop(!!v);
    else if (what === 'close') win.close();
  });
  // The app, asked to do something with this file: started if it isn't running, else the running one does it.
  const APP = { play: '--nabbit-play=now', next: '--nabbit-play=next', queue: '--nabbit-play=queue', trim: '--nabbit-open=trim', compress: '--nabbit-open=compress', convert: '--nabbit-open=convert' };
  ipcMain.on('of-act', (_e, what) => {
    const file = list[at];
    if (what && Array.isArray(what.files)) { const drop = what.files.filter((f) => typeof f === 'string' && F.kindOf(f) && isFile(f)); if (drop.length) open(drop, 0); return; }
    if (!file) return;
    if (what === 'folder') { shell.showItemInFolder(file); return; }
    if (!Object.hasOwn(APP, what)) return;
    try { spawn(process.execPath, [...(app.isPackaged ? [] : [ROOT]), APP[what], file], { detached: true, stdio: 'ignore' }).unref(); } catch (e) { log(e.message); }
  });
  // A song's details, written into its file (the page has let go of it).
  ipcMain.handle('of-tags', async (_e, tags) => {
    const file = list[at], cleanup = require('./cleanup');
    if (!file || !tags || typeof tags !== 'object') return null;
    stopKids();
    const tmp = path.join(path.dirname(file), `.nabbit-tags-${process.pid}-${Date.now()}${path.extname(file)}`);
    try {
      await new Promise((ok, fail) => execFile(FFMPEG, cleanup.tagArgs(file, tmp, tags), { windowsHide: true, timeout: 120000 }, (e, _o, err) => (e ? fail(new Error(String(err || e.message).trim().split('\n').pop())) : ok())));
      for (let i = 0; ; i++) {
        try { await fs.promises.rename(tmp, file); break; } catch (e) {
          if (i >= 8 || !/EBUSY|EPERM|EACCES/.test(e.code)) throw /EBUSY|EPERM|EACCES/.test(e.code) ? new Error('The file is in use (open in another program?). Close it there and try again.') : e;
          await new Promise((r) => setTimeout(r, 100 * (i + 1)));
        }
      }
    } finally { fs.rm(tmp, { force: true }, () => {}); }
    return { track: trackOf(file, await probe(file)), url: await urlOf(file) }; // (a new address: it's another file now, as far as the player knows)
  });

  app.on('second-instance', (_e, argv, _dir, more) => {
    if (more && more.quit) { quitting = true; app.quit(); return; }
    const files = more && Array.isArray(more.files) ? more.files : (F.parse(argv, isFile) || { files: [] }).files;
    if (files.length) app.whenReady().then(() => open(files, Number(more && more.began) || Date.now()));
  });
  app.on('before-quit', () => { quitting = true; stopKids(); });
  app.on('window-all-closed', () => app.quit());
  probe(ask.files[0]).catch(() => {}); // (read while the window is being made)
  app.whenReady().then(() => {
    require('../video/video-main')({ app, ipcMain, dialog, FFMPEG, FFPROBE, bgSpawn: spawn, downloadDir: () => dataDir, isFile, uniquePath: null, libKnown: () => false, libLoad: () => ({ tracks: {}, user: {} }), libSave: () => {}, win: () => win, probe });
    makeWindow();
    open(ask.files, began);
  });
}
module.exports = { start };
