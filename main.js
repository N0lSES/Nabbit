// Nabbit — main process
const { app, BrowserWindow, ipcMain, dialog, shell, net, Menu, Tray, nativeImage, Notification, nativeTheme } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');
const converter = require('./converter');
const presets = require('./converter/presets');
const downloaderInfo = require('./downloader/info');
const music = require('./downloader/music');
const ytmusic = require('./downloader/ytmusic');
const soundcloud = require('./downloader/soundcloud');
const better = require('./downloader/better');
const trimmer = require('./trimmer');
const compressor = require('./compressor');
const Formats = require('./downloader/formats');
const bridge = require('./bridge');
const streamer = require('./streamer');
const quick = require('./downloader/quick');
const shellmenu = require('./shellmenu');
const { writeFfmetadata } = require('./converter/tags');
const chain = require('./converter/chain');
const extraHandlers = require('./converter/extra');

// One copy at a time: opening Nabbit again just brings the running one (or its tray icon) back.
if (!app.requestSingleInstanceLock()) {
  app.exit(0);
  return; // (CommonJS: stops loading the rest of this file in the second copy)
}
// Renamed from Clipsmith: carry the converter presets over from the old data folder, once.
try {
  const dataDir = app.getPath('userData');
  const oldDir = path.join(path.dirname(dataDir), 'Clipsmith');
  for (const f of ['presets.json']) {
    const from = path.join(oldDir, f);
    const to = path.join(dataDir, f);
    if (fs.existsSync(from) && !fs.existsSync(to)) {
      fs.mkdirSync(dataDir, { recursive: true });
      fs.copyFileSync(from, to);
    }
  }
} catch { /* nothing to carry over */ }

// ---------- Theme (black & white, light or dark) ----------
// 'system' follows Windows; 'light' / 'dark' force one. nativeTheme drives every window's
// prefers-color-scheme, so the main window and the jobs popup switch together.
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
function readSettings() {
  try { return JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) || {}; } catch { return {}; }
}
function writeSettings(patch) {
  const next = { ...readSettings(), ...patch };
  try { fs.mkdirSync(path.dirname(settingsFile()), { recursive: true }); fs.writeFileSync(settingsFile(), JSON.stringify(next, null, 2)); } catch { /* not saved */ }
}
const THEMES = ['system', 'light', 'dark'];
// Where downloads go unless you pick another folder (Settings → Downloads).
const downloadDir = () => {
  const d = readSettings().downloadDir;
  return typeof d === 'string' && d && fs.existsSync(d) ? d : app.getPath('downloads');
};
const savedTheme = () => (THEMES.includes(readSettings().theme) ? readSettings().theme : 'system');
try { nativeTheme.themeSource = savedTheme(); } catch { /* set again once ready */ }
const windowBackground = () => (nativeTheme.shouldUseDarkColors ? '#0c0c0c' : '#e8e8e5');
// Window blur: Windows 11's acrylic material behind a see-through page (Settings → Appearance).
// Needs Windows 11 22H2 (build 22621) or later. On by default there.
const blurSupported = process.platform === 'win32' && Number(String(os.release()).split('.')[2] || 0) >= 22621;
const blurOn = () => blurSupported && readSettings().windowBlur !== false;
// Acrylic misbehaves on a maximized / full-screen window, and once the material is switched off it
// won't come back until a restart. So the material is never switched off: while the window fills the
// screen (or blur is turned off in Settings) the page and window are simply solid on top of it.
const filling = () => !!(win && !win.isDestroyed() && (win.isMaximized() || win.isFullScreen()));
const blurNow = () => blurOn() && !filling();
const windowFill = () => (blurNow() ? '#00000000' : windowBackground());
let materialOn = false; // acrylic applied to this window (at creation, or the first time it's turned on)
// A window made with blur on is a "glass" window: Windows must never maximize it (that drops the acrylic
// for good), so it isn't maximizable, has no Windows caption buttons, and the page draws its own
// (src/index.html .tb-ctrl). Its maximize fills the screen as a normal window. Decided when the window
// is made; switching blur on later asks for a restart.
let glassWin = false;
// The window's default size; un-maximizing always comes back to it, centred on that screen.
const DEFAULT_SIZE = { width: 940, height: 735 };
function defaultBoundsOn(display) {
  const a = display.workArea;
  const width = Math.min(DEFAULT_SIZE.width, a.width), height = Math.min(DEFAULT_SIZE.height, a.height);
  return { x: Math.round(a.x + (a.width - width) / 2), y: Math.round(a.y + (a.height - height) / 2), width, height };
}
let fillBack = null;   // glass window filling the screen: the size to go back to
let ownResize = false; // our own setBounds, not the user moving / resizing
function toggleFill() {
  if (!win || win.isDestroyed()) return;
  if (!glassWin) { if (win.isMaximized()) win.unmaximize(); else win.maximize(); return; }
  const { screen } = require('electron');
  ownResize = true;
  // Filling the screen: no resizing by the edges (like a maximized window), which also lets the
  // caption buttons reach the very top / right edge of the screen.
  if (fillBack) { win.setResizable(true); win.setBounds(defaultBoundsOn(screen.getDisplayMatching(win.getBounds()))); fillBack = null; }
  else { fillBack = win.getBounds(); win.setResizable(false); win.setBounds(screen.getDisplayMatching(fillBack).workArea); }
  setTimeout(() => { ownResize = false; }, 300);
  win.webContents.send('win-state', { filled: !!fillBack });
}
ipcMain.handle('win-control', (_e, action) => {
  if (!win || win.isDestroyed()) return null;
  if (action === 'min') win.minimize();
  else if (action === 'max') toggleFill();
  else if (action === 'close') win.close();
  return { filled: glassWin ? !!fillBack : win.isMaximized() };
});
function applyBlur() {
  if (!win || win.isDestroyed()) return;
  if (blurSupported && blurOn() && !materialOn) {
    try { win.setBackgroundMaterial('acrylic'); materialOn = true; } catch (e) { console.warn('Window blur:', e.message); }
  }
  win.setBackgroundColor(windowFill());
  win.webContents.send('window-blur', blurNow());
}
// After un-maximizing: Windows finishes its restore animation first; then apply the material again
// (it can be dropped while maximized) and go see-through.
function reapplyBlur() {
  applyBlur();
  if (!blurNow()) return;
  setTimeout(() => {
    if (!win || win.isDestroyed() || !blurNow()) return;
    try { win.setBackgroundMaterial('acrylic'); } catch {}
    win.setBackgroundColor('#00000000');
  }, 350);
}
// The window draws its own title bar (src/index.html); Windows only draws the minimize / maximize /
// close buttons on top of it, in this colour.
const TITLE_BAR_HEIGHT = 32;
const symbolColor = () => (nativeTheme.shouldUseDarkColors ? '#e9e9e6' : '#0e0e0e');
let shownSymbol = null;
// Fades the caption buttons' colour along with the page's 0.3 s theme transition.
function fadeTitleBarSymbols() {
  if (!win || win.isDestroyed() || glassWin || typeof win.setTitleBarOverlay !== 'function') return;
  const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const from = hex(shownSymbol || symbolColor());
  const to = hex(symbolColor());
  const steps = 18;
  let i = 0;
  clearInterval(fadeTitleBarSymbols.timer);
  fadeTitleBarSymbols.timer = setInterval(() => {
    i++;
    const t = i / steps;
    const ease = t < 0.5 ? 2 * t * t : 1 - ((-2 * t + 2) ** 2) / 2;
    const c = from.map((v, k) => Math.round(v + (to[k] - v) * ease));
    shownSymbol = `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
    try { win.setTitleBarOverlay({ color: '#00000000', symbolColor: shownSymbol, height: TITLE_BAR_HEIGHT }); } catch { /* window closing */ }
    if (i >= steps) clearInterval(fadeTitleBarSymbols.timer);
  }, 300 / steps);
}
const currentTheme = () => (nativeTheme.shouldUseDarkColors ? 'dark' : 'light');

// Started with Windows ("--hidden"): stay in the tray until opened.
function isFileArg(f) {
  try { return fs.statSync(f).isFile(); } catch { return false; }
}
// Also stays in the tray when started from Explorer's right-click menu to convert / compress a file.
const launchAction = shellmenu.parseArgs(process.argv, isFileArg);
const startHidden = process.argv.includes('--hidden') || (!!launchAction && launchAction.action !== 'open');
let quitting = false; // true once Quit is chosen: closing the window then really quits

// ---------- Binary locations ----------
const unpacked = (p) => p.replace('app.asar', 'app.asar.unpacked');
const FFMPEG = unpacked(require('ffmpeg-static'));
const FFPROBE = unpacked(require('ffprobe-static').path);
const isWin = process.platform === 'win32';

// Looks for a bundled binary: <resources>/<dir>/<name> when packaged, ./<dir>/<name> in dev.
function bundled(dir, name) {
  return [process.resourcesPath && path.join(process.resourcesPath, dir, name), path.join(__dirname, dir, name)]
    .filter(Boolean)
    .find((p) => fs.existsSync(p)) || null;
}
const ytDlpPath = () => bundled('bin', isWin ? 'yt-dlp.exe' : 'yt-dlp') || 'yt-dlp';

// Converter engines (fetched by `npm run setup` into vendor/engines): the same ffmpeg and Ghostscript
// builds File Converter ships. Falls back to ffmpeg-static / Ghostscript on PATH.
const converterFfmpeg = () => bundled(path.join('vendor', 'engines'), isWin ? 'ffmpeg.exe' : 'ffmpeg') || FFMPEG;
const ghostscript = () => bundled(path.join('vendor', 'engines'), isWin ? 'gswin64c.exe' : 'gs') || (isWin ? null : 'gs');
const OFFICE_SCRIPT = unpacked(path.join(__dirname, 'converter', 'office-to-pdf.ps1'));

// ---------- Refresh with Ctrl+R ----------
// UI files (src/) only need the window reloaded. Main-process files (main.js, preload.js, converter/,
// downloader/) are loaded once at startup, so if any of those changed the whole app restarts instead.
// Every .js file next to main.js (main.js, preload.js, shellmenu.js, streamer.js, trimmer.js …) plus these folders.
const MAIN_SIDE_DIRS = ['converter', 'downloader'];
const mainSideRoots = () => [...fs.readdirSync(__dirname).filter((n) => n.endsWith('.js')), ...MAIN_SIDE_DIRS];
function mainSideFiles(p = __dirname, rel = '') {
  const out = [];
  for (const name of rel ? fs.readdirSync(p) : mainSideRoots()) {
    const full = path.join(p, name);
    let st;
    try { st = fs.statSync(full); } catch { continue; }
    if (st.isDirectory()) out.push(...mainSideFiles(full, path.join(rel, name)));
    else out.push([full, st.mtimeMs]);
  }
  return out;
}
const startupSnapshot = new Map(mainSideFiles());
const mainSideChanged = () => {
  const now = mainSideFiles();
  return now.length !== startupSnapshot.size || now.some(([f, t]) => startupSnapshot.get(f) !== t);
};

async function refreshApp(forceRestart = false) {
  const restart = forceRestart || mainSideChanged();
  if (jobs.size) {
    const { response } = await dialog.showMessageBox(win, {
      type: 'warning',
      buttons: [restart ? 'Restart' : 'Reload', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
      message: `${jobs.size} job${jobs.size > 1 ? 's are' : ' is'} still running.`,
      detail: restart ? 'Restarting will cancel them.' : 'Reloading will hide their progress (they keep running).',
    });
    if (response !== 0) return;
  }
  if (restart) {
    for (const job of jobs.values()) job.cancel();
    app.relaunch();
    app.exit(0);
  } else {
    win.webContents.reloadIgnoringCache();
  }
}

// ---------- Window ----------
let win;
function createWindow() {
  glassWin = blurOn();
  win = new BrowserWindow({
    // Always opens at the same size, centered (sizes are window bounds incl. the title bar).
    width: DEFAULT_SIZE.width,
    height: DEFAULT_SIZE.height,
    center: true,
    minWidth: 820,
    minHeight: 600,
    backgroundColor: windowFill(),
    ...(blurOn() ? { backgroundMaterial: 'acrylic' } : {}),
    // "(dev)" makes it obvious when you're running from source (npm start / start.bat),
    // where Ctrl+R picks up edits, versus the installed copy, which never changes.
    title: app.isPackaged ? 'Nabbit' : 'Nabbit (dev)',
    icon: path.join(__dirname, 'src', 'assets', 'icon.png'),
    show: false,
    titleBarStyle: 'hidden',
    ...(glassWin ? { maximizable: false } : { titleBarOverlay: { color: '#00000000', symbolColor: symbolColor(), height: TITLE_BAR_HEIGHT } }),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.setMenuBarVisibility(false);
  shownSymbol = symbolColor();
  // Keyboard shortcuts: Ctrl+R / F5 refresh, Ctrl+Shift+R force a full restart,
  // F12 / Ctrl+Shift+I developer tools (only when running from source).
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    const key = input.key.toLowerCase();
    const ctrl = input.control || input.meta;
    if ((ctrl && key === 'r') || key === 'f5') {
      e.preventDefault();
      refreshApp(input.shift);
    } else if (!app.isPackaged && (key === 'f12' || (ctrl && input.shift && key === 'i'))) {
      e.preventDefault();
      win.webContents.toggleDevTools();
    }
  });
  // Links never open inside the app window: http(s) links go to the default browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.on('page-title-updated', (e) => e.preventDefault());
  materialOn = blurOn();
  win.on('maximize', applyBlur);
  // Blur off (a normal maximize): un-maximizing also comes back to the default size, centred.
  win.on('unmaximize', () => {
    if (glassWin) return;
    const { screen } = require('electron');
    // Only the size: when it's dragged off the top, Windows has put it under the pointer.
    setTimeout(() => {
      if (!win || win.isDestroyed() || win.isMaximized()) return;
      const d = defaultBoundsOn(screen.getDisplayMatching(win.getBounds()));
      win.setSize(d.width, d.height);
    }, 0);
  });
  // Moving or resizing a glass window yourself ends "filling the screen".
  // Dragging it away while it fills the screen: back to the default size where it was dropped.
  for (const ev of ['moved', 'resized']) win.on(ev, () => {
    if (ownResize || !fillBack) return;
    fillBack = null;
    win.setResizable(true);
    ownResize = true;
    win.setSize(DEFAULT_SIZE.width, DEFAULT_SIZE.height);
    setTimeout(() => { ownResize = false; }, 300);
    win.webContents.send('win-state', { filled: false });
  });
  for (const ev of ['enter-full-screen', 'enter-html-full-screen']) win.on(ev, applyBlur);
  for (const ev of ['unmaximize', 'leave-full-screen', 'leave-html-full-screen']) win.on(ev, reapplyBlur);
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
  win.once('ready-to-show', () => { if (!startHidden || shownOnce) win.show(); shownOnce = true; });
  // Closing the window keeps Nabbit running in the tray (jobs and the browser extension keep working).
  // Settings → "Keep running in the tray when closed" off: closing quits (after asking about running jobs).
  win.on('close', (e) => {
    if (quitting || !tray) return;
    e.preventDefault();
    if (readSettings().closeToTray === false) { quitApp(); return; }
    win.hide();
    trayHint();
  });
}
let shownOnce = false;
app.whenReady().then(() => {
  // A hidden menu whose only job is the keyboard shortcuts. It backs up the before-input-event
  // handler below (which handles them first and stops the menu from firing twice).
  Menu.setApplicationMenu(Menu.buildFromTemplate([{
    label: 'App',
    submenu: [
      { label: 'Refresh', accelerator: 'CmdOrCtrl+R', click: () => refreshApp() },
      { label: 'Refresh', accelerator: 'F5', click: () => refreshApp() },
      { label: 'Restart', accelerator: 'CmdOrCtrl+Shift+R', click: () => refreshApp(true) },
      ...(app.isPackaged ? [] : [{ label: 'Developer tools', accelerator: 'F12', click: () => win && win.webContents.toggleDevTools() }]),
    ],
  }]));
  nativeTheme.themeSource = savedTheme();
  createWindow();
  createTray();
  startBridge();
  applyDefaults();
  applyLoginItem();
  if (isWin && readSettings().shellMenu) registerShellMenu(true).catch((e) => console.warn('Right-click menu:', e.message));
  if (launchAction) runShellAction(launchAction);
});
app.on('second-instance', (_e, argv) => {
  const action = shellmenu.parseArgs(argv, isFileArg);
  if (action) runShellAction(action);
  else showWindow();
});
ipcMain.handle('theme-get', () => nativeTheme.themeSource);
ipcMain.handle('theme-set', (_e, mode) => {
  if (!THEMES.includes(mode)) return nativeTheme.themeSource;
  nativeTheme.themeSource = mode;
  writeSettings({ theme: mode });
  if (win && !win.isDestroyed()) win.webContents.send('settings-changed', settingsView());
  return mode;
});
nativeTheme.on('updated', () => {
  if (win && !win.isDestroyed()) win.setBackgroundColor(windowFill());
  fadeTitleBarSymbols();
});
ipcMain.handle('window-title', () => (app.isPackaged ? 'Nabbit' : 'Nabbit (dev)'));
app.on('before-quit', () => { quitting = true; });

// ---------- System tray ----------
let tray = null;
const TOOLS = [
  ['Video Downloader', { tool: 'download', mode: 'video' }],
  ['Music Downloader', { tool: 'download', mode: 'music' }],
  ['Converter', { tool: 'convert' }],
  ['Trimmer', { tool: 'trim' }],
  ['Compressor', { tool: 'compress' }],
  ['Audio Editor', { tool: 'editor' }],
];
function openTool(target) {
  showWindow();
  const go = () => send('nav', target);
  if (win.webContents.isLoading()) win.webContents.once('did-finish-load', go); else go();
}
// ---------- Explorer right-click menu (shellmenu.js) ----------
// Convert / compress run straight away in the background, with the jobs popup; "Open in …" / Trim
// open the window on that tool with the file loaded.
function runShellAction(a) {
  // Started Nabbit just now: let the window load first, so its Jobs list shows the job too.
  if (win && !win.isDestroyed() && win.webContents.isLoading()) {
    win.webContents.once('did-finish-load', () => runShellAction(a));
    return;
  }
  const name = path.basename(a.file);
  if (a.action === 'convert') {
    startJob('convert', { input: a.file, preset: a.value, hwAccel: readSettings().hwAccel || 'off' }, `Convert · ${name} → ${a.value}`, { fromBrowser: true });
  } else if (a.action === 'chain') {
    const r = chain.route(presets.loadPresets(app.getPath('userData')), path.extname(a.file).slice(1).toLowerCase(), a.value);
    startJob('chain', { input: a.file, to: a.value, hwAccel: readSettings().hwAccel || 'off' },
      `Convert · ${name} → ${r ? chain.label(r) : a.value.toUpperCase()}`, { fromBrowser: true });
  } else if (a.action === 'compress') {
    const how = a.options.targetMB ? `${a.options.targetMB} MB` : a.options.quality;
    startJob('compress', { input: a.file, ...a.options }, `Compress · ${name} (${how})`, { fromBrowser: true });
  } else {
    openTool({ tool: a.value, file: a.file });
  }
}
const shellLaunch = () => (app.isPackaged ? [process.execPath] : [process.execPath, app.getAppPath()]);
const shellIcon = () => (app.isPackaged ? `${process.execPath},0` : path.join(__dirname, 'src', 'assets', 'icon.ico'));
function importReg(text) {
  const file = path.join(app.getPath('temp'), `nabbit-menu-${process.pid}.reg`);
  // .reg files are UTF-16 LE with a byte-order mark.
  fs.writeFileSync(file, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]));
  return new Promise((resolve, reject) => {
    execFile('reg', ['import', file], { windowsHide: true }, (err, _out, stderr) => {
      fs.rm(file, { force: true }, () => {});
      if (err) reject(new Error(String(stderr || err.message).trim())); else resolve();
    });
  });
}
// quiet: refreshing at startup (exe path or presets may have changed), not a click.
async function registerShellMenu(quiet = false) {
  const { text, exts } = shellmenu.buildReg({
    launch: shellLaunch(),
    icon: shellIcon(),
    presets: presets.loadPresets(app.getPath('userData')),
    previous: readSettings().shellMenuExts || [],
  });
  await importReg(text);
  writeSettings({ shellMenu: true, shellMenuExts: exts });
  if (!quiet) console.log(`Right-click menu added for ${exts.length} file types.`);
}
async function unregisterShellMenu() {
  const exts = readSettings().shellMenuExts || shellmenu.extensions(presets.loadPresets(app.getPath('userData')));
  await importReg(shellmenu.removeReg(exts));
  writeSettings({ shellMenu: false, shellMenuExts: [] });
}
async function setShellMenu(on) {
  try {
    if (on) await registerShellMenu(); else await unregisterShellMenu();
  } catch (e) {
    dialog.showErrorBox('Explorer right-click menu', `Couldn't ${on ? 'add' : 'remove'} the menu: ${e.message}`);
  }
  settingsChanged();
}
ipcMain.handle('shell-menu-get', () => !!readSettings().shellMenu);
ipcMain.handle('shell-menu-set', async (_e, on) => { await setShellMenu(!!on); return !!readSettings().shellMenu; });
// The converter's hardware-acceleration choice, for conversions started from the right-click menu.
ipcMain.handle('hwaccel-set', (_e, v) => { if (['off', 'cuda', 'amf'].includes(v)) writeSettings({ hwAccel: v }); });

// Start with Windows: a login item (HKCU\...\Run\Nabbit). With "start minimized" it opens straight
// into the tray (--hidden). Re-applied at every launch, so it follows the app if it moves; running from
// source (start.bat) registers electron.exe plus this folder.
const LOGIN_NAME = 'Nabbit';
const startsWithWindows = () => readSettings().startWithWindows === true;
function applyLoginItem() {
  if (!isWin) return;
  const s = readSettings();
  const args = [...shellLaunch().slice(1), ...(s.startMinimized !== false ? ['--hidden'] : [])];
  try {
    app.setLoginItemSettings({ openAtLogin: s.startWithWindows === true, path: process.execPath, args, name: LOGIN_NAME });
  } catch (e) { console.warn('Start with Windows:', e.message); }
}
function setStartWithWindows(on) {
  writeSettings({ startWithWindows: !!on });
  applyLoginItem();
  settingsChanged();
}

// ---------- Settings ----------
// settings.json holds: theme, shellMenu, shellMenuExts, hwAccel, startWithWindows, startMinimized,
// closeToTray, downloadDir. New installs (and older ones, once) get the defaults below.
const SETTINGS_VERSION = 2;
function applyDefaults() {
  const s = readSettings();
  if ((s.defaultsVersion || 0) >= SETTINGS_VERSION) return false;
  // An entry from older versions used Electron's default name; replaced by the "Nabbit" one.
  if (isWin) try { app.setLoginItemSettings({ openAtLogin: false }); } catch { /* none */ }
  writeSettings({ defaultsVersion: SETTINGS_VERSION, startWithWindows: true, startMinimized: true, closeToTray: true, shellMenu: isWin });
  return true;
}
function settingsView() {
  const s = readSettings();
  return {
    isWindows: isWin,
    version: app.getVersion(),
    startWithWindows: s.startWithWindows === true,
    startMinimized: s.startMinimized !== false,
    closeToTray: s.closeToTray !== false,
    windowBlur: blurOn(),
    blurNow: blurNow(),
    blurSupported,
    glassWindow: glassWin,
    shellMenu: !!s.shellMenu,
    downloadDir: downloadDir(),
    hwAccel: ['off', 'cuda', 'amf'].includes(s.hwAccel) ? s.hwAccel : 'off',
    theme: nativeTheme.themeSource,
    extClients: extBridge ? extBridge.clients() : [],
    streamQuality: streamer.QUALITIES.includes(s.streamQuality) ? s.streamQuality : 'normal',
    ytmCompare: s.ytmCompare !== false,
    streamCacheMB: Number.isFinite(Number(s.streamCacheMB)) && s.streamCacheMB !== undefined ? Number(s.streamCacheMB) : 1024,
  };
}
// Tells the window (and tray) that something changed, e.g. a tray checkbox.
function settingsChanged() {
  updateTray();
  if (win && !win.isDestroyed()) win.webContents.send('settings-changed', settingsView());
}
ipcMain.handle('settings-get', () => settingsView());
ipcMain.handle('settings-set', async (_e, patch = {}) => {
  const p = patch && typeof patch === 'object' ? patch : {};
  if ('startWithWindows' in p || 'startMinimized' in p) {
    const next = {};
    if ('startWithWindows' in p) next.startWithWindows = !!p.startWithWindows;
    if ('startMinimized' in p) next.startMinimized = !!p.startMinimized;
    writeSettings(next);
    applyLoginItem();
  }
  if ('closeToTray' in p) writeSettings({ closeToTray: !!p.closeToTray });
  if ('windowBlur' in p) {
    writeSettings({ windowBlur: !!p.windowBlur });
    applyBlur();
    // Turning blur on needs a window made for it (see glassWin): offer a restart.
    if (p.windowBlur && blurSupported && !glassWin && win && !win.isDestroyed()) {
      setTimeout(async () => {
        const { response } = await dialog.showMessageBox(win, { type: 'question', buttons: ['Restart now', 'Later'], defaultId: 0, cancelId: 1,
          message: 'Restart Nabbit to turn on window blur?', detail: 'The blurred window needs its own title bar buttons, which take a restart.' });
        if (response === 0) refreshApp(true);
      }, 50);
    }
  }
  if ('ytmCompare' in p) writeSettings({ ytmCompare: !!p.ytmCompare });
  if ('streamQuality' in p && streamer.QUALITIES.includes(p.streamQuality)) writeSettings({ streamQuality: p.streamQuality });
  if ('streamCacheMB' in p && [256, 512, 1024, 2048, 5120, 10240].includes(Number(p.streamCacheMB))) {
    writeSettings({ streamCacheMB: Number(p.streamCacheMB) });
    if (stream) stream.prune();
  }
  if ('hwAccel' in p && ['off', 'cuda', 'amf'].includes(p.hwAccel)) writeSettings({ hwAccel: p.hwAccel });
  if ('downloadDir' in p) {
    const d = p.downloadDir;
    if (d === null || d === '') writeSettings({ downloadDir: '' });
    else if (typeof d === 'string' && path.isAbsolute(d) && fs.existsSync(d)) writeSettings({ downloadDir: d });
  }
  if ('shellMenu' in p && isWin && !!p.shellMenu !== !!readSettings().shellMenu) await setShellMenu(!!p.shellMenu);
  if ('theme' in p && THEMES.includes(p.theme)) { nativeTheme.themeSource = p.theme; writeSettings({ theme: p.theme }); }
  settingsChanged();
  return settingsView();
});
async function quitApp() {
  if (jobs.size) {
    showWindow();
    const { response } = await dialog.showMessageBox(win, {
      type: 'warning', buttons: ['Quit', 'Cancel'], defaultId: 1, cancelId: 1,
      message: `${jobs.size} job${jobs.size > 1 ? 's are' : ' is'} still running.`,
      detail: 'Quitting will cancel them.',
    });
    if (response !== 0) return;
  }
  quitting = true;
  app.quit();
}
function createTray() {
  const icon = nativeImage.createFromPath(path.join(__dirname, 'src', 'assets', 'tray.png'));
  tray = new Tray(icon);
  tray.on('click', () => showWindow());
  tray.on('double-click', () => showWindow());
  updateTray();
}
function updateTray() {
  if (!tray || tray.isDestroyed()) return;
  const running = jobs.size;
  tray.setToolTip(running ? `Nabbit — ${running} job${running > 1 ? 's' : ''} running` : 'Nabbit');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Nabbit', click: () => showWindow() },
    { type: 'separator' },
    ...TOOLS.map(([label, target]) => ({ label, click: () => openTool(target) })),
    { type: 'separator' },
    { label: running ? `${running} job${running > 1 ? 's' : ''} running` : 'No jobs running', enabled: false },
    { label: 'Open Downloads folder', click: () => shell.openPath(downloadDir()) },
    { type: 'separator' },
    ...(isWin ? [{ label: 'Explorer right-click menu', type: 'checkbox', checked: !!readSettings().shellMenu, click: (m) => setShellMenu(m.checked) }] : []),
    ...(isWin ? [{ label: 'Start with Windows', type: 'checkbox', checked: startsWithWindows(), click: (m) => setStartWithWindows(m.checked) }] : []),
    { label: 'Settings…', click: () => openTool({ tool: 'settings' }) },
    { label: 'Quit Nabbit', click: () => quitApp() },
  ]));
}
// The first time the window is closed, say where Nabbit went.
let hinted = false;
function trayHint() {
  if (hinted) return;
  hinted = true;
  if (Notification.isSupported()) {
    new Notification({ title: 'Nabbit is still running', body: 'It\'s in the system tray. Right-click the icon for options, or choose Quit to close it.', silent: true }).show();
  }
}

// ---------- Browser extension bridge (see bridge.js) ----------
function showWindow() {
  if (!win || win.isDestroyed()) createWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}
let extBridge = null;
function startBridge() {
  extBridge = bridge.createBridge({
    storeFile: path.join(app.getPath('userData'), 'browser-extensions.json'),
    version: app.getVersion(),
    log: (line) => console.log(line),
    confirmPair: async ({ name, code }) => {
      showWindow();
      const { response } = await dialog.showMessageBox(win, {
        type: 'question',
        buttons: ['Allow', 'Deny'],
        defaultId: 1,
        cancelId: 1,
        title: 'Connect browser extension',
        message: `Connect "${name}" to Nabbit?`,
        detail: `It will be able to send links to the Video and Music Downloaders.\n\nCode: ${code}\n\nOnly click Allow if your browser shows the same code.`,
      });
      return response === 0;
    },
    options: () => ({ ...quick.options(), theme: currentTheme() }),
    theme: () => currentTheme(),
    download: ({ url, mode, options, title }) => startJob('quick', { url, mode, options },
      `${mode === 'music' ? 'Music' : 'Video'} · ${title || url}`, { fromBrowser: true }),
    open: ({ url, mode }) => {
      showWindow();
      if (win.webContents.isLoading()) win.webContents.once('did-finish-load', () => send('ext-open', { url, mode }));
      else send('ext-open', { url, mode });
    },
  });
}
ipcMain.handle('ext-clients', () => (extBridge ? extBridge.clients() : []));
ipcMain.handle('ext-forget', () => { if (extBridge) extBridge.forgetAll(); return []; });
app.on('window-all-closed', () => {
  // Only reached when quitting (closing the window just hides it to the tray).
  for (const job of jobs.values()) job.cancel();
  if (process.platform !== 'darwin') app.quit();
});
app.on('will-quit', () => { if (tray && !tray.isDestroyed()) tray.destroy(); });

// ---------- Dialogs / shell ----------
ipcMain.handle('pick-file', async (_e, filters) => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters });
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.handle('pick-files', async (_e, filters) => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'], filters });
  return r.canceled ? [] : r.filePaths;
});
// Optional { title, defaultPath } (e.g. "Save album to", starting in the folder used last time).
ipcMain.handle('pick-folder', async (_e, o = {}) => {
  const opts = { properties: ['openDirectory', 'createDirectory'] };
  if (o && typeof o.title === 'string') opts.title = o.title.slice(0, 120);
  if (o && typeof o.defaultPath === 'string' && path.isAbsolute(o.defaultPath) && fs.existsSync(o.defaultPath)) opts.defaultPath = o.defaultPath;
  const r = await dialog.showOpenDialog(win, opts);
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.handle('default-folder', () => downloadDir());
ipcMain.handle('show-item', (_e, p) => shell.showItemInFolder(p));
ipcMain.handle('open-external', (_e, url) => {
  if (typeof url === 'string' && /^https?:\/\//i.test(url)) return shell.openExternal(url);
});

// ---------- Helpers ----------
// Duration and size, plus (for the converter) the embedded cover picture and the tags.
function probe(file) {
  return new Promise((resolve) => {
    execFile(FFPROBE, ['-v', 'error', '-show_entries',
      'stream=index,codec_type,codec_name,width,height:stream_disposition=attached_pic:stream_tags:format=duration:format_tags',
      '-of', 'json', file], { windowsHide: true, maxBuffer: 16 << 20 }, (err, stdout) => {
      try {
        const info = JSON.parse(stdout);
        const streams = info.streams || [];
        const pic = streams.find((s) => s.codec_type === 'video' && s.disposition && s.disposition.attached_pic === 1);
        const video = streams.find((s) => s.width && s.height && s !== pic) || {};
        const audio = streams.find((s) => s.codec_type === 'audio') || {};
        resolve({
          duration: parseFloat(info.format?.duration) || 0,
          width: video.width || 0,
          height: video.height || 0,
          cover: pic ? { index: pic.index, codec: pic.codec_name, width: pic.width || 0, height: pic.height || 0 } : null,
          // Tags: the file's, plus the audio stream's (where OGG / Opus keep theirs).
          tags: { ...(info.format?.tags || {}), ...(audio.tags || {}) },
        });
      } catch {
        resolve({ duration: 0, width: 0, height: 0, cover: null, tags: {} });
      }
    });
  });
}

const encoderCache = new Map();
function hasEncoder(bin, name) {
  if (!encoderCache.has(bin)) {
    encoderCache.set(bin, new Promise((resolve) =>
      execFile(bin, ['-hide_banner', '-encoders'], { windowsHide: true, maxBuffer: 4 << 20 }, (_e, out) => resolve(out || ''))));
  }
  return encoderCache.get(bin).then((out) => new RegExp(`^\\s*\\S+\\s+${name}\\s`, 'm').test(out));
}

// Every encoder name this ffmpeg has, as a Set.
// Filter names this ffmpeg has (e.g. libvmaf), cached per binary.
const filterCache = new Map();
function hasFilterList(bin) {
  if (!filterCache.has(bin)) {
    filterCache.set(bin, new Promise((resolve) => execFile(bin, ['-hide_banner', '-filters'], { windowsHide: true, maxBuffer: 4e6 }, (_e, out) =>
      resolve(new Set([...String(out || '').matchAll(/^\s*[T.][S.][C.]?\s+(\S+)/gm)].map((m) => m[1]))))));
  }
  return filterCache.get(bin);
}

/**
 * Size targets, content-adaptive resolution (a small "per-title" search): encode a short sample from the
 * middle at each candidate height with x264 at the equivalent bitrate, scale it back up, score it against
 * the original (VMAF when this ffmpeg has it, otherwise SSIM) and keep the best. Ties go to the bigger
 * picture. → the height to use (null = the source's), or undefined to keep the estimate.
 */
async function pickHeightTrial(job, ffmpeg, input, plan, info, codec, tmp) {
  const cands = plan.trial || [];
  if (cands.length < 2 || !info.width || !info.height) return undefined;
  const vmaf = (await hasFilterList(ffmpeg)).has('libvmaf');
  const len = Math.min(8, info.duration);
  const at = Math.max(0, info.duration / 2 - len / 2).toFixed(2);
  const kx = Math.max(16, Math.round(plan.kbps * (compressor.CODEC_GAIN[codec] || 1)));
  const fpsF = plan.fps ? `fps=${plan.fps},` : '';
  const W = info.width - (info.width % 2), H = info.height - (info.height % 2);
  const metric = vmaf ? `libvmaf=n_threads=${Math.max(1, Math.min(8, os.cpus().length))}` : 'ssim';
  let best = null;
  for (const [i, h] of cands.entries()) {
    job.status(`Finding the best resolution for this size · ${h}p (${i + 1}/${cands.length})`);
    const f = path.join(tmp, `trial${h}.mp4`);
    const span = [(i / cands.length) * 100, ((i + 1) / cands.length) * 100];
    await job.exec(ffmpeg, ['-hide_banner', '-nostdin', '-y', '-ss', at, '-t', String(len), '-i', input, '-map', '0:v:0', '-an',
      '-vf', `${fpsF}scale=-2:${h}:flags=lanczos`, '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p',
      '-b:v', `${kx}k`, '-maxrate', `${Math.round(kx * 1.5)}k`, '-bufsize', `${kx * 3}k`, f], { duration: len, range: span });
    let score = null;
    await job.exec(ffmpeg, ['-hide_banner', '-nostdin', '-i', f, '-ss', at, '-t', String(len), '-i', input, '-lavfi',
      `[0:v]scale=${W}:${H}:flags=bicubic,format=yuv420p,setpts=PTS-STARTPTS[d];[1:v]${fpsF}scale=${W}:${H},format=yuv420p,setpts=PTS-STARTPTS[r];[d][r]${metric}`,
      '-f', 'null', '-'], { onLine: (l) => {
      const m = vmaf ? l.match(/VMAF score[:=]\s*([\d.]+)/) : l.match(/SSIM .*All:([\d.]+)/);
      if (m) score = Number(m[1]) * (vmaf ? 1 : 100);
    } });
    fs.rm(f, { force: true }, () => {});
    if (score == null) return undefined;
    job.log(`Resolution trial: ${h}p → ${vmaf ? 'VMAF' : 'SSIM'} ${score.toFixed(2)}`);
    // Smaller must win clearly (VMAF +1, SSIM +0.15) to be worth the lost detail.
    if (!best || score > best.score + (vmaf ? 1 : 0.15)) best = { h, score };
  }
  return best.h >= info.height ? null : best.h;
}

async function hasEncoderList(bin) {
  await hasEncoder(bin, 'libx264');
  const out = await encoderCache.get(bin);
  return new Set([...out.matchAll(/^\s*[VAS][^\s]*\s+(\S+)/gm)].map((m) => m[1]));
}

function uniquePath(dir, base, ext) {
  let candidate = path.join(dir, `${base}.${ext}`);
  let i = 1;
  while (fs.existsSync(candidate)) candidate = path.join(dir, `${base} (${i++}).${ext}`);
  return candidate;
}

const toSeconds = (t) => {
  if (!t) return 0;
  return String(t).split(':').reverse().reduce((acc, v, i) => acc + parseFloat(v || 0) * 60 ** i, 0);
};

// ---------- Job runner ----------
// A job is an async function that runs one or more processes through ctx.exec().
const jobs = new Map();
let nextId = 1;

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
  if (channel.startsWith('job-')) {
    trackJob(channel, payload);
    if (jobsWin && !jobsWin.isDestroyed()) jobsWin.webContents.send(channel, payload);
  }
}

// What each job is doing, so the jobs popup can show jobs that started before it opened.
const jobInfo = new Map(); // id -> { id, title, status, percent, done, ok, output, error }
function trackJob(channel, d) {
  const j = jobInfo.get(d.id);
  if (!j) return;
  if (channel === 'job-status') j.status = d.text;
  else if (channel === 'job-progress') j.percent = d.percent;
  else if (channel === 'job-done') Object.assign(j, { done: true, ok: d.ok, output: d.output, outputs: d.outputs, error: d.error });
}

// Progress parsers: return seconds done (ffmpeg) or a percentage (yt-dlp), or null.
const ffmpegTime = (line) => {
  let m = line.match(/^out_time_(?:us|ms)=(\d+)/); // -progress pipe:1 (both are microseconds)
  if (m) return parseInt(m[1], 10) / 1e6;
  m = line.match(/time=(\d+:\d+:\d+\.\d+)/);
  return m ? toSeconds(m[1]) : null;
};
const ytPercent = (line) => {
  const m = line.match(/\[download\]\s+([\d.]+)%/);
  return m ? parseFloat(m[1]) : null;
};
// -progress output and ffmpeg's live stats line are noise in the log.
const isProgressNoise = (line) => /^[a-z_0-9]+=\S*$/.test(line) || /^(frame|size)=\s*\S+.*time=/.test(line);

class Job {
  constructor(id) {
    this.id = id;
    this.children = new Set();
    this.cancelled = false;
  }
  cancel() {
    this.cancelled = true;
    for (const c of this.children) c.kill();
  }
  log(line) { send('job-log', { id: this.id, line }); }
  status(text) { send('job-status', { id: this.id, text }); }
  progress(percent) { send('job-progress', { id: this.id, percent: Math.max(0, Math.min(100, percent)) }); }

  // Runs a process. opts.duration enables ffmpeg progress, opts.range maps it into part of the bar,
  // opts.percent is a parser returning a percentage, opts.errors maps exit codes to messages,
  // opts.onLine sees every output line (e.g. to read a score).
  exec(bin, args, { duration = 0, range = [0, 100], percent, errors = {}, onLine } = {}) {
    if (this.cancelled) return Promise.reject(new Error('Cancelled'));
    return new Promise((resolve, reject) => {
      const child = spawn(bin, args, { windowsHide: true });
      this.children.add(child);
      this.log(`> ${path.basename(bin)} ${args.map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(' ')}`);
      const tail = [];
      const onData = (buf) => {
        for (const raw of buf.toString().split(/\r?\n|\r/)) {
          const line = raw.trim();
          if (!line) continue;
          if (onLine) onLine(line);
          const pct = percent ? percent(line) : duration ? ((ffmpegTime(line) ?? NaN) / duration) * 100 : NaN;
          if (Number.isFinite(pct)) this.progress(range[0] + ((range[1] - range[0]) * Math.min(100, pct)) / 100);
          if (isProgressNoise(line) || (percent && pct != null)) continue;
          this.log(line);
          tail.push(line);
          if (tail.length > 12) tail.shift();
        }
      };
      child.stdout.on('data', onData);
      child.stderr.on('data', onData);
      child.on('error', (err) => {
        this.children.delete(child);
        reject(new Error(err.code === 'ENOENT' ? `${path.basename(bin)} was not found. Run "npm run setup".` : err.message));
      });
      child.on('close', (code) => {
        this.children.delete(child);
        if (this.cancelled) return reject(new Error('Cancelled'));
        if (code === 0) return resolve();
        const reason = errors[code] || [...tail].reverse().find((l) => /error|invalid|unsupported|no such|not found|failed/i.test(l)) || tail[tail.length - 1];
        reject(new Error(reason || `${path.basename(bin)} exited with code ${code}`));
      });
    });
  }
}

// Conversions run a few at a time so a big batch doesn't start dozens of ffmpeg processes at once.
const CONVERT_SLOTS = Math.max(1, Math.min(4, Math.floor(os.cpus().length / 4)));
let convertRunning = 0;
const convertQueue = [];
function convertSlot() {
  if (convertRunning < CONVERT_SLOTS) {
    convertRunning++;
    return Promise.resolve();
  }
  return new Promise((resolve) => convertQueue.push(resolve));
}
function releaseConvertSlot() {
  const next = convertQueue.shift();
  if (next) next();
  else convertRunning--;
}

// Context for the converter engine. `span` maps its 0-100% progress into part of the job's bar.
function converterCtx(job, span = [0, 100]) {
  const ffmpeg = converterFfmpeg();
  const map = (p) => span[0] + ((span[1] - span[0]) * p) / 100;
  return {
    ffmpeg,
    gs: ghostscript(),
    officeScript: OFFICE_SCRIPT,
    exec: (bin, args, opts = {}) => job.exec(bin, args, { ...opts, range: (opts.range || [0, 100]).map(map) }),
    probe,
    hasEncoder: (name) => hasEncoder(ffmpeg, name),
    status: (t) => job.status(t),
    progress: (p) => job.progress(map(p)),
    trash: (p) => shell.trashItem(p),
  };
}

// ---------- Download post-processing (shared by single and album downloads) ----------
// Validates the optional step after downloading: remux (stream copy), reencode (size / fps) or convert (preset).
function parsePost(p) {
  if (!p) return null;
  const REMUX_EXTS = ['mp4', 'mov', 'mkv', 'webm', 'aac', 'mp3', 'ogg', 'flac'];
  if (p.type === 'remux' && REMUX_EXTS.includes(p.ext)) return { type: 'remux', ext: p.ext };
  if (p.type === 'best') {
    const preset = presets.loadPresets(app.getPath('userData')).find((x) => x.name === 'To Flac');
    if (!preset) throw new Error('Converter preset "To Flac" not found. Use "Reset presets" in the Converter tab.');
    return { type: 'best', preset };
  }
  if (p.type === 'reencode' && ['mp4', 'mov', 'mkv', 'webm'].includes(p.ext)) {
    const height = parseInt(p.height, 10);
    const fps = parseInt(p.fps, 10);
    if (!(height >= 144 && height <= 4320) || !(fps >= 1 && fps <= 240)) throw new Error('Invalid resolution or frame rate.');
    return { type: 'reencode', ext: p.ext, height, fps };
  }
  if (p.type === 'convert' && typeof p.preset === 'string') {
    const preset = presets.loadPresets(app.getPath('userData')).find((x) => x.name === p.preset);
    if (!preset) throw new Error(`Converter preset "${p.preset}" not found. Use "Reset presets" in the Converter tab.`);
    // Optional exact resolution, frame rate, bitrates and sample size (any value) applied while converting.
    const int = (v) => (v != null && v !== '' ? parseInt(v, 10) : null);
    const target = { height: int(p.height), fps: int(p.fps), videoKbps: int(p.videoKbps), audioKbps: int(p.audioKbps), sampleBits: int(p.sampleBits), sampleRate: int(p.sampleRate) };
    if (target.sampleRate != null && !(target.sampleRate >= 8000 && target.sampleRate <= 384000)) throw new Error('Invalid sample rate.');
    const bad = (v, lo, hi) => v != null && !(v >= lo && v <= hi);
    if (bad(target.height, 16, 8640) || bad(target.fps, 1, 480) || bad(target.videoKbps, 50, 500000) || bad(target.audioKbps, 8, 1536) ||
        (target.sampleBits != null && ![16, 24].includes(target.sampleBits))) {
      throw new Error('Invalid resolution, frame rate, bitrate or sample size.');
    }
    return { type: 'convert', preset, target: Object.values(target).some((v) => v != null) ? target : null };
  }
  return null;
}

// Runs the post step on a downloaded file (named with tmpTag) and returns the final file(s).
// span: part of the job's progress bar to use.
async function applyPost(job, downloaded, post, tmpTag, span) {
  const { dir, ext } = path.parse(downloaded);
  const name = path.parse(downloaded).name.replace(tmpTag, ''); // final name without the temporary tag
  if (post.type === 'best') {
    // Highest quality possible → FLAC, keeping the tags (the converter copies them; the cover is
    // embedded afterwards like any music file). Already FLAC, or a lossy original / MP3: kept as-is,
    // since FLAC can't add anything to it. Lossless originals keep their bit depth; streams
    // (Opus / AAC) become 16-bit FLAC at the stream's sample rate.
    const e = ext.slice(1).toLowerCase();
    const lossless = ['flac', 'wav', 'aif', 'aiff'].includes(e);
    if (e === 'flac' || (!lossless && (e === 'mp3' || !/\.(webm|opus|ogg|m4a|mp4|aac)$/i.test(ext)))) {
      const final = uniquePath(dir, name, e);
      fs.renameSync(downloaded, final);
      job.log(`Kept as ${e.toUpperCase()}: converting it to FLAC wouldn't improve it.`);
      return [final];
    }
    return applyPost(job, downloaded, { type: 'convert', preset: post.preset, target: lossless ? null : { sampleBits: 16 } }, tmpTag, span);
  }
  if (post.type === 'remux') {
    // Copy the streams into the new container: no re-encoding, no quality loss.
    job.status(`Remuxing to ${post.ext.toUpperCase()}`);
    const out = uniquePath(dir, name, post.ext);
    const audioOnly = ['aac', 'mp3', 'ogg', 'flac'].includes(post.ext);
    const maps = audioOnly ? ['-vn', '-map', '0:a:0'] : ['-map', '0:v?', '-map', '0:a?'];
    try {
      await job.exec(FFMPEG, ['-hide_banner', '-nostdin', '-y', '-i', downloaded, ...maps, '-c', 'copy',
        ...(post.ext === 'mp4' || post.ext === 'mov' ? ['-movflags', '+faststart'] : []), out], { range: span });
    } finally {
      fs.rmSync(downloaded, { force: true });
    }
    return [out];
  }
  if (post.type === 'reencode') {
    // Out-of-range resolution / frame rate: scale and/or change the frame rate, re-encoding the video
    // (H.264 for MP4/MOV/MKV, VP9 for WebM). Audio is copied when the container can hold it.
    job.status(`Re-encoding to ${post.height}p ${post.fps} fps`);
    const out = uniquePath(dir, name, post.ext);
    const { duration } = await probe(downloaded);
    const webm = post.ext === 'webm';
    const video = webm
      ? ['-c:v', 'libvpx-vp9', '-crf', '32', '-b:v', '0', '-row-mt', '1', '-deadline', 'good', '-cpu-used', '4']
      : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p'];
    const audio = webm ? ['-c:a', 'libopus', '-b:a', '160k'] : post.ext === 'mkv' ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-b:a', '192k'];
    try {
      await job.exec(FFMPEG, ['-hide_banner', '-nostdin', '-y', '-i', downloaded, '-map', '0:v:0', '-map', '0:a?',
        '-vf', `scale=-2:${post.height}:flags=lanczos,fps=${post.fps}`, ...video, ...audio,
        ...(webm ? [] : ['-movflags', '+faststart']), out], { duration, range: span });
    } finally {
      fs.rmSync(downloaded, { force: true });
    }
    return [out];
  }
  // Convert with the Converter engine and its preset (re-encode).
  const t = post.target || {};
  const detail = [t.height && `${t.height}p`, t.fps && `${t.fps} fps`, t.videoKbps && `${t.videoKbps} kbps`, t.audioKbps && `${t.audioKbps} kbps audio`, t.sampleBits && `${t.sampleBits}-bit`, t.sampleRate && `${t.sampleRate / 1000} kHz`].filter(Boolean);
  job.status(`Converting to ${post.preset.outputType.toUpperCase()}` + (detail.length ? ` · ${detail.join(' · ')}` : ''));
  const preset = { ...post.preset, inputTypes: [...new Set([...post.preset.inputTypes, ext.slice(1).toLowerCase()])], inputPostConversionAction: 'None' };
  try {
    const outputs = await converter.convert(converterCtx(job, span), preset, downloaded, { target: post.target });
    // The converter names outputs after its input; drop the temporary tag.
    return outputs.map((p) => {
      const parsed = path.parse(p);
      if (!parsed.name.includes(tmpTag)) return p;
      // "<title><tag> (2)" happens when input and output share an extension (e.g. MP4 → MP4):
      // the " (2)" only avoided the temporary file, so drop it along with the tag.
      const [before, after] = parsed.name.split(tmpTag);
      const final = uniquePath(parsed.dir, before + (/^ \(\d+\)$/.test(after) ? '' : after), parsed.ext.slice(1));
      fs.renameSync(p, final);
      return final;
    });
  } finally {
    fs.rmSync(downloaded, { force: true });
  }
}

// ---------- Music extras: cover art + lyrics ----------
const LRCLIB_UA = `Nabbit/${app.getVersion ? app.getVersion() : '0.1.0'} (desktop media toolbox)`;

// yt-dlp args to save each track's thumbnail (as JPEG) into a temporary folder, plus cleanup.
function musicExtras(o) {
  const cover = o.cover !== false;
  const lyrics = o.lyrics !== false;
  const thumbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nabbit-covers-'));
  const args = cover ? ['--write-thumbnail', '--convert-thumbnails', 'jpg', '-o', `thumbnail:${path.join(thumbDir, '%(id)s.%(ext)s')}`] : [];
  return { cover, lyrics, thumbDir, args, cleanup: () => fs.rmSync(thumbDir, { recursive: true, force: true }) };
}

// Square album cover (max 1000 px) from a track's thumbnail, made once per track and reused.
async function squareCover(job, id, extras) {
  const thumb = id ? path.join(extras.thumbDir, `${id}.jpg`) : null;
  if (!thumb || !fs.existsSync(thumb)) return null;
  const sq = path.join(extras.thumbDir, `${id}.cover.jpg`);
  if (!fs.existsSync(sq)) {
    await job.exec(FFMPEG, ['-hide_banner', '-nostdin', '-y', '-i', thumb,
      '-vf', "crop='min(iw,ih)':'min(iw,ih)',scale='min(1000,iw)':-2", '-q:v', '2', sq]);
  }
  return sq;
}

// Writes cover.jpg into the album folder. An existing cover.jpg is left alone.
async function albumCover(job, tracks, extras, albumDir) {
  const dest = path.join(albumDir, 'cover.jpg');
  if (fs.existsSync(dest)) return null;
  for (const t of tracks) {
    try {
      const sq = await squareCover(job, t.id, extras);
      if (sq) {
        fs.copyFileSync(sq, dest);
        return dest;
      }
    } catch (e) {
      job.log(`cover.jpg skipped: ${e.message}`);
    }
  }
  return null;
}

// Embeds cover art (square, max 1000 px) and lyrics into a finished audio file, and saves synced
// lyrics as a .lrc file next to it. Returns any extra files written (the .lrc).
async function finishMusic(job, file, meta, extras, span) {
  const ext = path.extname(file).slice(1).toLowerCase();
  const extra = [];
  let cover = null;
  if (extras.cover && music.COVER_FORMATS.includes(ext)) {
    try {
      const sq = await squareCover(job, meta.id, extras);
      if (sq) {
        const { width, height } = await probe(sq);
        cover = { file: sq, width: width || 0, height: height || 0, data: fs.readFileSync(sq) };
      }
    } catch (e) {
      job.log(`Cover art skipped: ${e.message}`);
    }
  }
  let lyricsText = null;
  if (extras.lyrics) {
    job.status('Looking up lyrics');
    try {
      const found = await music.findLyrics((url, opts) => net.fetch(url, { ...opts, signal: AbortSignal.timeout(10000) }), meta, LRCLIB_UA);
      if (found && found.synced) {
        const lrc = path.join(path.dirname(file), `${path.parse(file).name}.lrc`);
        fs.writeFileSync(lrc, found.synced, 'utf8');
        extra.push(lrc);
      }
      lyricsText = found ? found.synced || found.plain : null;
      job.log(found ? (found.instrumental ? 'Lyrics: instrumental' : `Lyrics: ${found.synced ? 'synced' : 'plain'}`) : 'Lyrics: not found on LRCLIB');
    } catch (e) {
      job.log(`Lyrics skipped: ${e.message}`);
    }
  }
  if (cover || lyricsText) {
    job.status('Tagging');
    const tmp = path.join(path.dirname(file), `${path.parse(file).name}.nabbit-tag.${ext}`);
    let metaFile = null;
    try {
      // OGG / Opus with a cover: the tags go through an ffmetadata file (see music.embedArgs).
      if ((ext === 'ogg' || ext === 'opus') && cover && music.COVER_FORMATS.includes(ext)) {
        const { tags } = await probe(file);
        metaFile = writeFfmetadata(path.join(app.getPath('temp'), `nabbit-${job.id}-${Date.now()}.ffmeta`), {
          ...tags,
          METADATA_BLOCK_PICTURE: music.pictureBlock(cover.data, cover.width, cover.height),
          ...(lyricsText ? { LYRICS: lyricsText } : {}),
        });
      }
      await job.exec(FFMPEG, music.embedArgs(file, tmp, ext, cover, lyricsText, metaFile), { range: span });
      fs.rmSync(file, { force: true });
      fs.renameSync(tmp, file);
    } catch (e) {
      fs.rmSync(tmp, { force: true });
      job.log(`Tagging skipped: ${e.message}`);
    } finally {
      if (metaFile) fs.rmSync(metaFile, { force: true });
    }
  }
  return extra;
}

// ---------- Tools ----------
const isFile = (p) => typeof p === 'string' && fs.existsSync(p) && fs.statSync(p).isFile();

const tools = {
  // Video / Music downloader (yt-dlp). videoId / audioId are format IDs picked in the Downloader dropdowns.
  async download(job, o) {
    if (typeof o.url !== 'string' || !/^https?:\/\//i.test(o.url)) throw new Error('Enter a link starting with http:// or https://');
    const fmtId = (v) => (typeof v === 'string' && /^[A-Za-z0-9_.:=-]{1,64}$/.test(v) ? v : null);
    const videoId = fmtId(o.videoId);
    const audioId = fmtId(o.audioId);
    const container = ['mp4', 'mov', 'webm', 'mkv'].includes(o.container) ? o.container : null;
    // Quick downloads (browser extension menu): a format selector and sort order instead of format IDs.
    const selector = typeof o.selector === 'string' && /^[\w\[\]=<>^$*+\/.:,!-]{1,120}$/.test(o.selector) ? o.selector : null;
    const sort = typeof o.sort === 'string' && /^[\w:,+.~-]{1,120}$/.test(o.sort) ? o.sort : null;
    const post = parsePost(o.post);
    const extras = o.music ? musicExtras(o) : null;
    const fileList = path.join(os.tmpdir(), `nabbit-dl-${job.id}-${Date.now()}.txt`);
    // With a remux/convert step, download to a temporary name first: the intermediate file is deleted
    // afterwards, so it must never be a file that already existed in the folder.
    const tmpTag = `.nabbit-part-${job.id}-${Date.now()}`;
    // Music Downloader: name files "Artist - Title" and write title / artist / album tags into the file.
    const baseName = o.music ? '%(artist,creator,uploader)s - %(track,title)s' : '%(title)s';
    const outName = (post ? `${baseName}${tmpTag}` : baseName) + '.%(ext)s';
    const args = ['--newline', '--no-playlist', '--ffmpeg-location', FFMPEG, '-P', o.outDir, '-o', outName];
    if (o.music) args.push('--embed-metadata', ...music.musicTagArgs(), ...extras.args);
    if (videoId && audioId) args.push('-f', `${videoId}+${audioId}`, '--merge-output-format', container || 'mkv');
    else if (videoId || audioId) args.push('-f', videoId || audioId);
    else if (selector) {
      args.push('-f', selector);
      if (sort) args.push('-S', sort);
      if (!o.music) args.push('--merge-output-format', container || 'mkv');
    }
    else if (o.music) args.push('-f', 'ba/b', '-x', '--audio-format', 'mp3'); // no separate audio: extract it as MP3
    else args.push('-f', 'bv*+ba/b'); // site offered no format list: best available
    // Report each finished file (for the remux / convert / music steps).
    args.push('--print-to-file', o.music ? music.PRINT_TEMPLATE : 'after_move:filepath', fileList, '--no-simulate');
    args.push('--', o.url); // '--' stops a URL from being parsed as an option

    // Video and audio download one after the other: weight each part by its size so the bar climbs once.
    const w = Array.isArray(o.weights) && videoId && audioId ? o.weights.map((n) => Math.max(0, Number(n) || 0)) : [];
    const total = w.reduce((a, b) => a + b, 0);
    const shares = total ? w.map((n) => n / total) : [1];
    let part = -1;
    const percent = (line) => {
      if (/^\[download\] Destination:/.test(line)) {
        part = Math.min(part + 1, shares.length - 1);
        job.status(shares.length > 1 ? (part === 0 ? 'Downloading video' : 'Downloading audio') : 'Downloading');
        return null;
      }
      if (/^\[Merger\]/.test(line)) { job.status('Merging'); return 100; }
      const pct = ytPercent(line);
      if (pct == null) return null;
      const i = Math.max(0, part);
      return shares.slice(0, i).reduce((a, b) => a + b, 0) * 100 + shares[i] * pct;
    };
    job.status('Starting');
    const end = post ? (post.type === 'remux' ? 95 : post.type === 'reencode' ? 60 : 75) : 100;
    const downloadEnd = extras && end === 100 ? 92 : end;
    let lines = [];
    try {
      await job.exec(ytDlpPath(), args, { percent, range: [0, downloadEnd] });
      lines = fs.existsSync(fileList) ? fs.readFileSync(fileList, 'utf8').split(/\r?\n/).filter(Boolean) : [];
    } catch (err) {
      if (extras) extras.cleanup();
      throw err;
    } finally {
      fs.rmSync(fileList, { force: true });
    }
    const meta = o.music ? lines.map(music.parsePrintLine).filter(Boolean).pop() : null;
    const downloaded = meta ? meta.filepath : lines.pop() || null;
    try {
      let outputs = [downloaded || o.outDir];
      if (post) {
        if (!downloaded || !fs.existsSync(downloaded) || !downloaded.includes(tmpTag)) {
          throw new Error("Downloaded, but couldn't find the file to remux/convert.");
        }
        outputs = await applyPost(job, downloaded, post, tmpTag, [end, extras ? 92 : 100]);
      }
      if (extras && meta) {
        const extra = [];
        for (const f of outputs) extra.push(...(await finishMusic(job, f, meta, extras, [92, 100])));
        outputs = outputs.concat(extra);
      }
      job.progress(100);
      return outputs;
    } finally {
      if (extras) extras.cleanup();
    }
  },

  // Music Downloader: a whole album or playlist (all tracks, or the ones ticked in the track list).
  async album(job, o) {
    if (typeof o.url !== 'string' || !/^https?:\/\//i.test(o.url)) throw new Error('Invalid album link.');
    if (typeof o.outDir !== 'string' || !fs.existsSync(o.outDir)) throw new Error('Choose a folder to save to.');
    const fmt = music.albumFormat(o.format);
    const post = fmt.post ? parsePost({ ...fmt.post, audioKbps: o.audioKbps, sampleBits: o.sampleBits, sampleRate: o.sampleRate }) : null;
    const items = Array.isArray(o.items) ? o.items.map((n) => parseInt(n, 10)).filter((n) => n >= 1 && n <= 10000) : [];
    if (!items.length) throw new Error('No tracks selected.');
    const folder = music.safeName(o.folderName, 'Album');
    const albumDir = path.join(o.outDir, folder);
    const extras = musicExtras(o);
    const fileList = path.join(os.tmpdir(), `nabbit-album-${job.id}-${Date.now()}.txt`);
    const tmpTag = `.nabbit-part-${job.id}-${Date.now()}`;
    // "01 - Album Artist - Title.ext" (album artist = the uploader, set by musicTagArgs before the name is made).
    const name = `%(playlist_index)02d - %(meta_album_artist,uploader)s - %(track,title)s${post ? tmpTag : ''}.%(ext)s`;
    const args = ['--newline', '--yes-playlist', '--playlist-items', items.join(','), '--ffmpeg-location', FFMPEG,
      '-P', albumDir, '-o', name, '-f', fmt.selector, '--embed-metadata', ...music.musicTagArgs({ album: true }),
      // --no-write-playlist-metafiles: no "00 - Album - … .jpg" playlist thumbnail; cover.jpg is written below.
      ...extras.args, '--no-write-playlist-metafiles',
      '--print-to-file', music.PRINT_TEMPLATE, fileList, '--no-simulate', '--ignore-errors', '--', o.url];

    // Progress: "[download] Downloading item 3 of 12" + per-item percentage.
    let item = 0;
    let count = items.length;
    const percent = (line) => {
      const m = /^\[download\] Downloading item (\d+) of (\d+)/.exec(line);
      if (m) {
        item = Number(m[1]) - 1;
        count = Number(m[2]);
        job.status(`Downloading track ${m[1]} of ${m[2]}`);
        return (item / count) * 100;
      }
      const pct = ytPercent(line);
      return pct == null ? null : ((item + pct / 100) / count) * 100;
    };
    job.status('Starting');
    fs.mkdirSync(albumDir, { recursive: true });
    let tracks = [];
    try {
      await job.exec(ytDlpPath(), args, { percent, range: [0, 70] });
    } catch (err) {
      // --ignore-errors: a few unavailable tracks shouldn't lose the rest; fail only if nothing arrived.
      if (!fs.existsSync(fileList)) { extras.cleanup(); throw err; }
      job.log(`Some tracks failed: ${err.message}`);
    } finally {
      if (fs.existsSync(fileList)) tracks = fs.readFileSync(fileList, 'utf8').split(/\r?\n/).filter(Boolean).map(music.parsePrintLine).filter(Boolean);
      fs.rmSync(fileList, { force: true });
    }
    if (!tracks.length) { extras.cleanup(); throw new Error('No tracks were downloaded.'); }

    const finals = [];
    try {
      for (let i = 0; i < tracks.length; i++) {
        const t = tracks[i];
        const span = [70 + (30 * i) / tracks.length, 70 + (30 * (i + 1)) / tracks.length];
        const mid = (span[0] + span[1]) / 2;
        job.status(`Finishing track ${i + 1} of ${tracks.length}`);
        let outs = [t.filepath];
        if (post) outs = await applyPost(job, t.filepath, post, tmpTag, [span[0], mid]);
        for (const f of outs) finals.push(f, ...(await finishMusic(job, f, t, extras, [mid, span[1]])));
      }
      // Album art as cover.jpg in the album folder (square, from the first track that has a thumbnail).
      if (extras.cover) {
        const cover = await albumCover(job, tracks, extras, albumDir);
        if (cover) finals.push(cover);
      }
    } finally {
      extras.cleanup();
    }

    if (o.package === 'zip') {
      job.status('Packaging zip');
      const zipPath = uniquePath(o.outDir, folder, 'zip');
      const files = finals.filter((f) => fs.existsSync(f)).sort();
      music.writeZip(files.map((f) => ({ path: f, name: `${folder}/${path.basename(f)}` })), zipPath);
      // Remove only the files this job created, then the folder if nothing else is in it.
      for (const f of files) fs.rmSync(f, { force: true });
      try { fs.rmdirSync(albumDir); } catch { /* folder had other files: keep it */ }
      job.progress(100);
      return [zipPath];
    }
    job.progress(100);
    return [finals[0] || albumDir, ...finals.slice(1)];
  },

  // Browser extension's download menu: download straight away with the chosen options.
  async quick(job, o) {
    const mode = o.mode === 'music' ? 'music' : 'video';
    const opts = quick.normalize(mode, o.options);
    const outDir = typeof o.outDir === 'string' && fs.existsSync(o.outDir) ? o.outDir : downloadDir();
    if (mode === 'video') return tools.download(job, { url: o.url, outDir, ...quick.videoArgs(opts) });
    // Music: an album / playlist downloads as one, numbered and in its own folder (or zip).
    job.status('Looking up');
    const single = /[?&]v=|youtu\.be\//i.test(o.url) && !/\/playlist\?/i.test(o.url);
    const json = await ytDlpJson(o.url, single ? ['--no-playlist'] : ['--flat-playlist'], 120000, { shared: false });
    if (json._type === 'playlist') {
      const album = music.albumInfo(json);
      if (!album.count) throw new Error('That album or playlist has no playable tracks.');
      return tools.album(job, {
        url: o.url, outDir, items: album.entries.map((t) => t.index), total: album.count,
        format: opts.format, audioKbps: opts.audioKbps, sampleBits: opts.sampleBits, sampleRate: opts.sampleRate,
        package: opts.package, folderName: [album.artist, album.title].filter(Boolean).join(' - '),
      });
    }
    return tools.download(job, { ...quick.trackJob(o.url, opts), outDir });
  },

  // Thumbnail image (from the Downloader card's thumbnail menu)
  async thumbnail(job, o) {
    if (typeof o.url !== 'string' || !/^https:\/\//i.test(o.url)) throw new Error('Invalid thumbnail link.');
    if (typeof o.outDir !== 'string' || !fs.existsSync(o.outDir)) throw new Error('Choose a folder to save to.');
    job.status('Downloading thumbnail');
    const res = await net.fetch(o.url, { signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error(res.status === 404 ? "The site doesn't have this size for this video. Try another size." : `Download failed (HTTP ${res.status}).`);
    const type = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!type.startsWith('image/')) throw new Error("That link didn't return an image.");
    const ext = { 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/png': 'png', 'image/avif': 'avif', 'image/gif': 'gif' }[type] || 'jpg';
    const data = Buffer.from(await res.arrayBuffer());
    if (data.length > 25 * 1024 * 1024) throw new Error('Thumbnail is unexpectedly large.');
    // Safe file name from the video title: no characters Windows forbids, not too long.
    const title = String(o.title || 'thumbnail').replace(/[<>:"/\\|?*\x00-\x1f]/g, '').replace(/[. ]+$/, '').trim().slice(0, 120) || 'thumbnail';
    const size = typeof o.label === 'string' && /^\d+x\d+$/.test(o.label) ? ` (${o.label})` : '';
    const out = uniquePath(o.outDir, `${title}${size}`, ext);
    fs.writeFileSync(out, data);
    job.progress(100);
    return [out];
  },

  // File converter (built-in engine ported from File Converter)
  async convert(job, o) {
    if (!isFile(o.input)) throw new Error('Input file not found.');
    const preset = presets.loadPresets(app.getPath('userData')).find((p) => p.name === o.preset);
    if (!preset) throw new Error(`Unknown preset: ${o.preset}`);
    const hwAccel = ['off', 'cuda', 'amf'].includes(o.hwAccel) ? o.hwAccel : 'off';

    job.status('Queued');
    await convertSlot();
    try {
      if (job.cancelled) throw new Error('Cancelled');
      return await converter.convert(converterCtx(job), preset, o.input, { hwAccel });
    } finally {
      releaseConvertSlot();
    }
  },

  // "Convert to anything": runs a chain of presets (converter/chain.js) in a temporary folder, then
  // puts the result(s) next to the original. e.g. DOCX → PDF → PNG, MP4 → MP3 → MIDI.
  async chain(job, o) {
    if (!isFile(o.input)) throw new Error('Input file not found.');
    const all = presets.loadPresets(app.getPath('userData'));
    const ext = path.extname(o.input).slice(1).toLowerCase();
    const r = chain.route(all, ext, String(o.to || '').toLowerCase());
    if (!r) throw new Error(`Nabbit can't turn .${ext} into ${o.to}.`);
    const hwAccel = ['off', 'cuda', 'amf'].includes(o.hwAccel) ? o.hwAccel : 'off';
    const tmp = fs.mkdtempSync(path.join(app.getPath('temp'), 'nabbit-chain-'));
    try {
      let files = [o.input];
      job.status('Queued');
      await convertSlot();
      try {
        for (let i = 0; i < r.steps.length; i++) {
          if (job.cancelled) throw new Error('Cancelled');
          const step = r.steps[i];
          const span = [(100 * i) / r.steps.length, (100 * (i + 1)) / r.steps.length];
          if (step.extra) {
            // An extra handler (converter/extra.js): the unusual formats.
            const h = extraHandlers.byId.get(step.extra);
            job.log(`Step ${i + 1} of ${r.steps.length}: ${h.label}`);
            job.status(h.label);
            const out = uniquePath(tmp, path.parse(files[0]).name, h.to);
            await h.run({ ...converterCtx(job, span), tmpDir: tmp }, files[0], out);
            if (!fs.existsSync(out)) throw new Error(`${h.label}: nothing was written.`);
            files = [out];
            continue;
          }
          const base = all.find((p) => p.name === step.preset);
          // Every step writes into the temporary folder and never touches the original.
          const preset = { ...base, inputPostConversionAction: 'None',
            outputFileNameTemplate: base.outputFileNameTemplate.split('(path)').join('(p)').split('(p)').join(tmp + path.sep) };
          job.log(`Step ${i + 1} of ${r.steps.length}: ${base.name}`);
          files = await converter.convert(converterCtx(job, span), preset, files[0], { hwAccel });
        }
      } finally {
        releaseConvertSlot();
      }
      // Next to the original, named after it.
      const dir = path.dirname(o.input);
      const name = path.parse(o.input).name;
      return files.map((f) => {
        const p = path.parse(f);
        const dest = files.length > 1 ? uniquePath(dir, p.name, p.ext.slice(1)) : uniquePath(dir, name, p.ext.slice(1));
        fs.copyFileSync(f, dest);
        return dest;
      });
    } finally {
      fs.rm(tmp, { recursive: true, force: true }, () => {});
    }
  },

  // Trimmer: one or more segments, kept (or cut away), as separate files or merged into one.
  // o: { input, segments: [[start, end] …], keep, merge, mode: 'keyframe'|'exact', tracks: [stream index …], preset: Converter preset name | null }
  async trim(job, o) {
    if (!isFile(o.input)) throw new Error('Input file not found.');
    const info = await probeMedia(o.input);
    const duration = info.duration;
    if (!duration) throw new Error("Couldn't read how long this file is.");
    const mode = o.mode === 'exact' ? 'exact' : 'keyframe';
    const raw = Array.isArray(o.segments) ? o.segments.filter((g) => Array.isArray(g) && g.length === 2 && g.every(Number.isFinite)) : [];
    let segs = o.keep === false ? trimmer.invertSegments(raw, duration) : trimmer.cleanSegments(raw, duration);
    if (!segs.length) throw new Error('Nothing to export: add a segment first.');
    const wanted = new Set((o.tracks || []).map(Number));
    const tracks = info.tracks.filter((t) => wanted.has(t.index));
    if (!tracks.length) throw new Error('Pick at least one track to keep.');
    // Lossless cuts of a video start on a keyframe: seek to exactly that keyframe.
    if (mode === 'keyframe' && tracks.some((t) => t.type === 'video' && !t.cover)) {
      job.status('Finding keyframes');
      const text = await new Promise((resolve) => execFile(FFPROBE, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'packet=pts_time,flags', '-of', 'csv=p=0', o.input],
        { windowsHide: true, maxBuffer: 256 << 20 }, (_e, out) => resolve(out || '')));
      segs = trimmer.keyframeStarts(segs, trimmer.parseKeyframes(text));
    }
    const { dir, name, ext } = path.parse(o.input);
    const outExt = trimmer.outputExt(ext, mode);
    const total = segs.reduce((n, g) => n + g[1] - g[0], 0);
    const merge = !!o.merge && segs.length > 1;
    // Optional output format: a Converter preset run on each finished cut (keeps the tags).
    const post = o.preset ? parsePost({ type: 'convert', preset: String(o.preset) }) : null;
    const tmpTag = post ? `.nabbit-part-${job.id}-${Date.now()}` : '';
    const cutEnd = post ? 50 : 100; // progress: cutting, then converting
    const finish = async (files) => {
      if (!post) return files;
      const finals = [];
      for (let i = 0; i < files.length; i++) {
        const span = [cutEnd + ((100 - cutEnd) * i) / files.length, cutEnd + ((100 - cutEnd) * (i + 1)) / files.length];
        finals.push(...(await applyPost(job, files[i], post, tmpTag, span)));
      }
      return finals;
    };
    const tmp = merge ? fs.mkdtempSync(path.join(os.tmpdir(), 'nabbit-trim-')) : null;
    const parts = [];
    try {
      let done = 0;
      for (let i = 0; i < segs.length; i++) {
        const [start, end] = segs[i];
        const out = merge ? path.join(tmp, `part${String(i + 1).padStart(3, '0')}.${outExt}`)
          : uniquePath(dir, (segs.length > 1 ? `${name}_part${String(i + 1).padStart(2, '0')}` : `${name}_trim`) + tmpTag, outExt);
        job.status(`${mode === 'exact' ? 'Re-encoding' : 'Cutting'} segment ${i + 1} of ${segs.length}`);
        const cutTo = merge ? cutEnd * 0.9 : cutEnd;
        const span = [(done / total) * cutTo, ((done + end - start) / total) * cutTo];
        await job.exec(FFMPEG, trimmer.cutArgs({ input: o.input, start, end, mode, tracks, ext: outExt, out }), { duration: end - start, range: span });
        parts.push(out);
        done += end - start;
      }
      if (!merge) return await finish(parts);
      // Join the parts without re-encoding (they share codecs and settings).
      job.status('Joining segments');
      const list = path.join(tmp, 'list.txt');
      fs.writeFileSync(list, trimmer.concatList(parts));
      const out = uniquePath(dir, `${name}_trim${tmpTag}`, outExt);
      // The tags (title, artist …) come from the original file.
      await job.exec(FFMPEG, ['-hide_banner', '-nostdin', '-y', '-f', 'concat', '-safe', '0', '-i', list, '-i', o.input, '-map', '0', '-map_metadata', '1', '-map_chapters', '-1', '-c', 'copy',
        ...(['mp4', 'mov', 'm4v', 'm4a'].includes(outExt) ? ['-movflags', '+faststart'] : []), out], { duration: total, range: [cutEnd * 0.9, cutEnd] });
      return await finish([out]);
    } finally {
      if (tmp) fs.rm(tmp, { recursive: true, force: true }, () => {});
    }
  },

  // Compressor: one file of any kind (video, audio, image, GIF, PDF) with that kind's settings.
  // o: { input, kind?, settings?, keepIfBigger? }. Old callers (the right-click menu): { input, quality, targetMB }.
  async compress(job, o) {
    if (!isFile(o.input)) throw new Error('Input file not found.');
    const kind = compressor.kindOf(o.input);
    if (!kind) throw new Error("Nabbit can't compress this kind of file.");
    let s = { ...compressor.DEFAULTS[kind], ...(o.settings || {}) };
    if (!o.settings && kind === 'video') {
      // Right-click menu: Compress ▸ High quality / Balanced / Smallest file / Fit N MB.
      s = o.targetMB ? { ...s, mode: 'size', targetMB: Number(o.targetMB) }
        : { ...s, mode: 'quality', codec: 'h264', q: { high: 80, medium: 62, low: 40 }[o.quality] ?? 62 };
      s.hw = { cuda: 'nvenc', amf: 'amf' }[readSettings().hwAccel] || 'cpu';
    }
    const { dir, name } = path.parse(o.input);
    const ext = compressor.outExt(o.input, kind, s);
    const out = uniquePath(dir, `${name}_small`, ext);
    const before = fs.statSync(o.input).size;
    if (kind === 'pdf') {
      const gs = ghostscript();
      if (!gs) throw new Error('Ghostscript is needed for PDFs. Run "npm run setup".');
      job.status(`Compressing PDF (${s.preset})`);
      await job.exec(gs, compressor.pdfArgs(o.input, out, s));
    } else {
      const info = await probeMedia(o.input).catch(() => ({ duration: 0, tracks: [] }));
      const audio = info.tracks.find((t) => t.type === 'audio');
      if (kind === 'video') {
        const ffmpeg = converterFfmpeg();
        const names = await hasEncoderList(ffmpeg);
        const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nabbit-cp-'));
        const sizeMode = s.mode === 'size';
        if (sizeMode && !(info.duration > 0)) throw new Error("Couldn't read how long this video is, so it can't be fitted to a size. Try Quality mode.");
        const vinfo = { duration: info.duration, hasAudio: !!audio, audioCodec: audio ? audio.codec : null, width: info.width, height: info.height, fps: info.fps, scale: 1 };
        const limit = sizeMode ? s.targetMB * 1e6 : Infinity; // MB = 1,000,000 bytes: under the limit however it's counted
        const tries = sizeMode ? 3 : 1;
        const runPlan = async (settings, t) => {
          if (sizeMode && t === 0 && vinfo.forceHeight === undefined) {
            const guess = compressor.videoPlan(o.input, out, settings, vinfo, (e) => names.has(e), path.join(tmp, 'pass'));
            const picked = await pickHeightTrial(job, ffmpeg, o.input, guess, vinfo, settings.codec, tmp).catch((e) => {
              if (job.cancelled) throw e;
              job.log(`Resolution trial skipped: ${e.message}`);
            });
            if (picked !== undefined) vinfo.forceHeight = picked;
          }
          const plan = compressor.videoPlan(o.input, out, settings, vinfo, (e) => names.has(e), path.join(tmp, 'pass'), isWin ? 'NUL' : '/dev/null');
          job.status(`Compressing video · ${plan.encoder}${plan.kbps ? ` · ${plan.kbps} kbps` : ''}${plan.height ? ` · ${plan.height}p` : ''}${plan.fps ? ` · ${plan.fps} fps` : ''}${plan.denoise ? ' · denoise' : ''}${plan.runs.length > 1 ? ' · 2 passes' : ''}${t ? ` · try ${t + 1}` : ''}`);
          for (let i = 0; i < plan.runs.length; i++) {
            const span = [(i / plan.runs.length) * 100, ((i + 1) / plan.runs.length) * 100];
            await job.exec(ffmpeg, plan.runs[i], { duration: info.duration, range: span });
          }
        };
        let use = s;
        try {
          for (let t = 0; t < tries; t++) {
            try {
              await runPlan(use, t);
            } catch (e) {
              // NVIDIA / AMD encoders are listed even without the card: fall back to the CPU once.
              if (use.hw === 'cpu' || job.cancelled) throw e;
              job.log(`Hardware encoder failed (${e.message}); using the CPU instead.`);
              use = { ...use, hw: 'cpu' };
              await runPlan(use, t);
            }
            const got = fs.statSync(out).size;
            if (got <= limit) break;
            // Strict size: too big, so try again with the bitrate cut by how much it overshot (and a margin).
            job.log(`Came out at ${(got / 1e6).toFixed(2)} MB, over ${s.targetMB} MB; trying again smaller.`);
            vinfo.scale *= (limit * 0.94) / got;
            if (t === tries - 1) {
              fs.rmSync(out, { force: true });
              throw new Error(`Couldn't get it under ${s.targetMB} MB (came out at ${(got / 1e6).toFixed(1)} MB). Try a lower resolution, muting the audio, or trimming it.`);
            }
          }
        } finally {
          fs.rm(tmp, { recursive: true, force: true }, () => {});
        }
      } else {
        const args = kind === 'image' ? compressor.imageArgs(o.input, out, s)
          : kind === 'audio' ? compressor.audioArgs(o.input, out, s, { hasCover: info.tracks.some((t) => t.cover) })
          : compressor.gifArgs(o.input, out, s);
        job.status(`Compressing ${kind === 'gif' && s.toMp4 ? 'GIF → MP4' : kind}`);
        await job.exec(FFMPEG, args, { duration: info.duration || 0 });
      }
    }
    const after = fs.existsSync(out) ? fs.statSync(out).size : 0;
    if (!after) throw new Error('Compressing made no file.');
    // Bigger than before (already well compressed): keep the original instead.
    if (o.keepIfBigger !== false && after >= before) {
      fs.rmSync(out, { force: true });
      job.status('Already small: kept the original');
      job.log(`The result (${after} bytes) wasn't smaller than the original (${before} bytes), so it was deleted.`);
      return [o.input];
    }
    job.log(`${before} → ${after} bytes (−${Math.round((1 - after / before) * 100)}%)`);
    return [out];
  },
};

// Starts a job. fromBrowser: started from the browser extension's menu, so the main window is told
// about it (it didn't start it) and the jobs popup opens.
function startJob(type, opts, title, { fromBrowser = false } = {}) {
  const tool = tools[type];
  if (!tool) throw new Error(`Unknown tool: ${type}`);
  const job = new Job(nextId++);
  jobs.set(job.id, job);
  jobInfo.set(job.id, { id: job.id, title: String(title || 'Job').slice(0, 200), status: 'Starting', percent: 0, done: false });
  if (jobInfo.size > 50) jobInfo.delete(jobInfo.keys().next().value);
  updateTray();
  if (fromBrowser) {
    send('job-added', { id: job.id, title: jobInfo.get(job.id).title });
    showJobsPopup();
  }
  tool(job, opts || {})
    .then((outputs) => send('job-done', { id: job.id, ok: true, output: outputs[0], outputs }))
    .catch((err) => send('job-done', { id: job.id, ok: false, error: err.message }))
    .finally(() => { jobs.delete(job.id); updateTray(); });
  return job.id;
}
ipcMain.handle('run-job', async (_e, type, opts, title) => ({ id: startJob(type, opts, title) }));

// ---------- Jobs popup (bottom-right of the screen, for downloads started from the browser) ----------
let jobsWin = null;
const POPUP = { width: 360, height: 300, margin: 12 };
function showJobsPopup() {
  if (jobsWin && !jobsWin.isDestroyed()) {
    jobsWin.webContents.send('jobs-snapshot', [...jobInfo.values()].filter((j) => !j.dismissed));
    if (!jobsWin.isVisible()) jobsWin.showInactive();
    return;
  }
  const { screen } = require('electron');
  const area = screen.getPrimaryDisplay().workArea;
  jobsWin = new BrowserWindow({
    width: POPUP.width,
    height: POPUP.height,
    x: area.x + area.width - POPUP.width - POPUP.margin,
    y: area.y + area.height - POPUP.height - POPUP.margin,
    frame: false,
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    show: false,
    transparent: true,
    backgroundColor: '#00000000',
    title: 'Nabbit jobs',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  jobsWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  jobsWin.webContents.on('will-navigate', (e) => e.preventDefault());
  jobsWin.loadFile(path.join(__dirname, 'src', 'jobs.html'));
  jobsWin.once('ready-to-show', () => {
    jobsWin.webContents.send('jobs-snapshot', [...jobInfo.values()].filter((j) => !j.dismissed));
    jobsWin.showInactive(); // don't take focus away from the browser
  });
  // Finished jobs that were shown aren't brought back the next time the popup opens.
  jobsWin.on('closed', () => {
    jobsWin = null;
    for (const j of jobInfo.values()) if (j.done) j.dismissed = true;
  });
}
ipcMain.handle('jobs-popup-close', () => { if (jobsWin && !jobsWin.isDestroyed()) jobsWin.close(); });
ipcMain.handle('jobs-popup-open-app', () => showWindow());
// The popup grows with its list (up to a limit), keeping its bottom-right corner in place.
ipcMain.handle('jobs-popup-size', (_e, h) => {
  if (!jobsWin || jobsWin.isDestroyed()) return;
  const height = Math.max(90, Math.min(520, Math.round(Number(h) || POPUP.height)));
  const b = jobsWin.getBounds();
  jobsWin.setBounds({ x: b.x, y: b.y + b.height - height, width: b.width, height });
});

ipcMain.handle('cancel-job', (_e, id) => {
  const job = jobs.get(id);
  if (job) job.cancel();
});

// ---------- Downloader: look up a video before downloading ----------
let infoChild = null;

// Asks yt-dlp for the video's metadata without downloading it.
// shared: the window's lookups replace each other (a new search cancels the last); quick downloads
// from the browser extension run their own.
function ytDlpJson(url, extra = ['--no-playlist'], timeoutMs = 60000, { shared = true } = {}) {
  if (shared && infoChild) infoChild.kill();
  return new Promise((resolve, reject) => {
    const child = spawn(ytDlpPath(), ['-J', ...extra, '--no-warnings', '--skip-download', '--', url], { windowsHide: true });
    if (shared) infoChild = child;
    const out = [];
    let err = '';
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; child.kill(); }, timeoutMs);
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(new Error(e.code === 'ENOENT' ? 'yt-dlp was not found. Run "npm run setup".' : e.message));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (shared && infoChild === child) infoChild = null;
      if (timedOut) return reject(new Error('The site took too long to respond. Try again.'));
      if (child.killed) return reject(new Error('cancelled'));
      if (code !== 0) {
        const line = err.split(/\r?\n/).reverse().find((l) => /ERROR/.test(l)) || err.trim().split(/\r?\n/).pop();
        return reject(new Error((line || `yt-dlp exited with code ${code}`).replace(/^ERROR:\s*(\[[^\]]+\]\s*)?/, '')));
      }
      try {
        resolve(JSON.parse(Buffer.concat(out).toString('utf8')));
      } catch {
        reject(new Error("Couldn't read yt-dlp's response."));
      }
    });
  });
}

// Dislike estimates from Return YouTube Dislike (https://returnyoutubedislike.com).
// Cached for 10 minutes. Their limit is 100 requests per minute; on a 429 we back off for a minute.
const votesCache = new Map();
let rydBackoffUntil = 0;
async function rydVotes(videoId) {
  const hit = votesCache.get(videoId);
  if (hit && Date.now() - hit.at < 10 * 60 * 1000) return hit.votes;
  if (Date.now() < rydBackoffUntil) return null;
  try {
    const res = await net.fetch(`https://returnyoutubedislikeapi.com/votes?videoId=${encodeURIComponent(videoId)}`, {
      signal: AbortSignal.timeout(6000),
    });
    if (res.status === 429) rydBackoffUntil = Date.now() + 60 * 1000;
    if (!res.ok) return null;
    const data = await res.json();
    const votes = { likes: data.likes, dislikes: data.dislikes, viewCount: data.viewCount };
    votesCache.set(videoId, { at: Date.now(), votes });
    return votes;
  } catch {
    return null; // dislikes are optional; never fail the lookup because of them
  }
}

ipcMain.handle('dl-info', async (_e, url) => {
  if (typeof url !== 'string' || !/^https?:\/\/\S+$/i.test(url.trim())) throw new Error('Enter a link starting with http:// or https://');
  const json = await ytDlpJson(url.trim());
  if (json._type === 'playlist') throw new Error('That link is a playlist. Open a single video instead.');
  const id = downloaderInfo.youtubeId(json);
  const votes = id ? await rydVotes(id) : null;
  return downloaderInfo.buildInfo(json, votes);
});
// ---------- Music Downloader: search and albums ----------
// SoundCloud's web client_id, read from its page scripts (cached; refreshed when SoundCloud rejects it).
let scClientId = null;
async function soundcloudClientId(fresh = false) {
  if (scClientId && !fresh) return scClientId;
  const get = async (url) => {
    const r = await net.fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error(`SoundCloud answered ${r.status}`);
    return r.text();
  };
  const scripts = soundcloud.scriptUrls(await get('https://soundcloud.com/')).reverse();
  for (const src of scripts.slice(0, 8)) {
    const id = soundcloud.clientIdFrom(await get(src));
    if (id) return (scClientId = id);
  }
  throw new Error("Couldn't connect to SoundCloud's search.");
}
async function soundcloudSearch(query, type) {
  for (const fresh of [false, true]) {
    const res = await net.fetch(soundcloud.searchUrl(query, type, await soundcloudClientId(fresh)),
      { signal: AbortSignal.timeout(15000) });
    if ((res.status === 401 || res.status === 403) && !fresh) continue; // the id changed: read it again
    if (!res.ok) throw new Error(`SoundCloud search answered ${res.status}`);
    return soundcloud.parseSearch(await res.json(), type).slice(0, 20);
  }
  return [];
}

ipcMain.handle('mu-search', async (_e, query, type, provider) => {
  if (typeof query !== 'string' || !query.trim()) throw new Error('Type something to search for.');
  if (!['songs', 'albums', 'playlists', 'artists'].includes(type)) type = 'songs';
  if (provider === 'soundcloud') {
    try {
      return await soundcloudSearch(query, type);
    } catch (e) {
      console.warn('SoundCloud search failed:', e.message);
      // yt-dlp can search SoundCloud tracks (not albums or playlists).
      if (type !== 'songs') throw new Error(`SoundCloud ${type} search isn't working right now (${e.message}). Try Songs, or paste a link.`);
      const json = await ytDlpJson(`scsearch20:${query.trim().slice(0, 200)}`, ['--flat-playlist']);
      return music.searchResults(json, type).map((r) => ({ ...r, provider: 'soundcloud' }));
    }
  }
  // YouTube Music's search endpoint gives full details (artists, album, year, length, artwork).
  try {
    const req = ytmusic.searchRequest(query, type);
    const res = await net.fetch(req.url, { ...req.init, signal: AbortSignal.timeout(15000) });
    if (res.ok) {
      const rows = ytmusic.parseSearch(await res.json(), type).slice(0, 20);
      if (rows.length) return rows;
    }
  } catch (e) {
    console.warn('YouTube Music search failed, using yt-dlp:', e.message);
  }
  // Fallback: yt-dlp's search listing (links and song titles only; it can't list artists).
  if (type === 'artists') throw new Error("YouTube Music's artist search isn't answering right now. Try again in a moment.");
  const json = await ytDlpJson(music.searchUrl(query.slice(0, 200), type), ['--flat-playlist', '--playlist-end', '20']);
  return music.searchResults(json, type);
});

// An artist's page: YouTube Music (browse request) or SoundCloud (profile + its lists).
async function soundcloudJson(urlFor) {
  for (const fresh of [false, true]) {
    const res = await net.fetch(urlFor(await soundcloudClientId(fresh)), { signal: AbortSignal.timeout(15000) });
    if ((res.status === 401 || res.status === 403) && !fresh) continue;
    if (!res.ok) throw new Error(`SoundCloud answered ${res.status}`);
    return res.json();
  }
  return null;
}
ipcMain.handle('mu-artist', async (_e, url) => {
  if (typeof url !== 'string') throw new Error('No artist link.');
  url = url.trim();
  if (soundcloud.isProfileUrl(url)) {
    const user = await soundcloudJson((id) => soundcloud.resolveUrl(url, id));
    if (!user || user.kind !== 'user') throw new Error("That SoundCloud link isn't an artist's profile.");
    const lists = {};
    await Promise.all(soundcloud.ARTIST_SECTIONS.map(async (sec) => {
      try { lists[sec.key] = await soundcloudJson((id) => soundcloud.userSectionUrl(user.id, sec, id)); } catch (e) { console.warn(`SoundCloud ${sec.key}:`, e.message); }
    }));
    return soundcloud.parseArtist(user, lists);
  }
  const id = ytmusic.artistId(url);
  if (!id) throw new Error("Nabbit can open artist pages from YouTube Music and SoundCloud.");
  const req = ytmusic.browseRequest(id);
  const res = await net.fetch(req.url, { ...req.init, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`YouTube Music answered ${res.status}`);
  const page = ytmusic.parseArtist(await res.json());
  if (!page.name && !page.sections.length) throw new Error("Couldn't read that artist's page.");
  return { ...page, url };
});

// ---------- Streaming (the music player; streamer.js) ----------
// Each track is looked up with yt-dlp for the quality preset, passed through to the player while it's
// saved to the cache (<userData>/stream-cache), then played from disk next time.
let stream = null;
const streamCacheLimit = () => {
  const mb = Number(readSettings().streamCacheMB);
  return (Number.isFinite(mb) && mb >= 0 ? mb : 1024) * 1024 * 1024;
};
function getStreamer() {
  if (stream) return stream;
  stream = streamer.createStreamer({
    cacheDir: path.join(app.getPath('userData'), 'stream-cache'),
    ffmpeg: FFMPEG,
    fetch: (url, opts) => net.fetch(url, opts),
    limitBytes: streamCacheLimit,
    onCached: (key) => { if (win && !win.isDestroyed()) win.webContents.send('stream-cached', key); },
    resolve: async (url, quality) => {
      // YouTube: skip the HLS / DASH manifests (the audio streams don't need them) for a quicker lookup.
      const fast = /youtube\.com|youtu\.be/i.test(url) ? ['--extractor-args', 'youtube:skip=hls,dash,translated_subs'] : [];
      const json = await ytDlpJson(url, ['--no-playlist', ...fast, '-f', streamer.SELECTORS[quality] || streamer.SELECTORS.normal], 60000, { shared: false });
      const f = (json.requested_formats || []).find((x) => x.acodec && x.acodec !== 'none') || json;
      if (!f.url) throw new Error("Couldn't find an audio stream for that track.");
      return {
        url: f.url, headers: f.http_headers || json.http_headers || {}, protocol: f.protocol, ext: f.ext, acodec: f.acodec, abr: f.abr || f.tbr || null,
        meta: {
          title: json.track || json.title || null,
          artist: (json.artist || json.creator || json.uploader || '').replace(/ - Topic$/, '') || null,
          album: json.album || null,
          duration: Number(json.duration) || null,
          thumbnail: json.thumbnail || null,
          abr: Math.round(f.abr || f.tbr || 0) || null,
          provider: /soundcloud\.com/i.test(url) ? 'soundcloud' : 'youtube',
          codec: f.acodec || null,
        },
      };
    },
  });
  return stream;
}
const STREAM_Q = (q) => (streamer.QUALITIES.includes(q) ? q : (streamer.QUALITIES.includes(readSettings().streamQuality) ? readSettings().streamQuality : 'normal'));
// SoundCloud tracks that turned out DRM-protected → their YouTube Music copy (remembered).
const drmSwap = new Map();
ipcMain.handle('stream-open', async (_e, url, quality, opts = {}) => {
  const o = opts || {};
  url = String(url || '');
  const open = (u) => getStreamer().open(u, STREAM_Q(quality), { fresh: !!o.fresh });
  if (drmSwap.has(url)) return { ...(await open(drmSwap.get(url).url)), replaced: drmSwap.get(url) };
  try {
    return await open(url);
  } catch (e) {
    console.warn('Stream:', url, e.message);
    // DRM-protected on SoundCloud: play the same song from YouTube Music instead, if it's there.
    if (isDrm(e) && isSoundCloud(url) && o.meta && o.meta.title) {
      const row = ytmRow(await findOnYtm({ kind: 'track', title: o.meta.title, artist: o.meta.artist, duration: Number(o.meta.duration) || null }).catch(() => null));
      if (row) {
        drmSwap.set(url, row);
        return { ...(await open(row.url)), replaced: row };
      }
      throw new Error("SoundCloud's copy is DRM-protected and it isn't on YouTube Music.");
    }
    throw e;
  }
});
ipcMain.handle('stream-warm', async (_e, url, quality) => { try { return await getStreamer().warm(String(url || ''), STREAM_Q(quality)); } catch { return false; } });
ipcMain.handle('stream-prefetch', async (_e, url, quality) => {
  try { return await getStreamer().prefetch(String(url || ''), STREAM_Q(quality)); } catch { return null; }
});
ipcMain.handle('stream-lyrics', async (_e, meta = {}) => {
  const m = { artist: meta.artist || null, title: meta.title || null, album: meta.album || null, duration: Number(meta.duration) || null };
  if (!m.title) return null;
  try { return await music.findLyrics((url, o) => net.fetch(url, { ...o, signal: AbortSignal.timeout(10000) }), m, LRCLIB_UA); } catch { return null; }
});
ipcMain.handle('stream-cache-info', () => getStreamer().info());
ipcMain.handle('stream-cache-clear', () => { getStreamer().clear(); return getStreamer().info(); });

// A song link → the usual card; an album / playlist link → the album view (track list).
ipcMain.handle('mu-info', async (_e, url) => {
  if (typeof url !== 'string' || !/^https?:\/\/\S+$/i.test(url.trim())) throw new Error('Enter a link starting with http:// or https://');
  url = url.trim();
  const single = /[?&]v=|youtu\.be\//i.test(url) && !/\/playlist\?/i.test(url);
  let json = await ytDlpJson(url, single ? ['--no-playlist'] : ['--flat-playlist']);
  // SoundCloud sets list only track links when flat: look the tracks up properly for titles and art.
  if (json._type === 'playlist' && music.needsFullListing(json)) {
    json = await ytDlpJson(url, music.FULL_LISTING_ARGS, 240000);
  }
  if (json._type === 'playlist') {
    const album = music.albumInfo(json);
    if (!album.count) throw new Error('That album or playlist has no playable tracks.');
    return { kind: 'album', album };
  }
  const id = downloaderInfo.youtubeId(json);
  const votes = id ? await rydVotes(id) : null;
  return { kind: 'track', info: downloaderInfo.buildInfo(json, votes) };
});

// The same song / album on YouTube Music (search row) or null. want: { kind: 'track'|'album', title, artist, duration, count }
async function findOnYtm(want) {
  const { title, artist } = better.splitTitle(String(want.title || ''), want.artist || null);
  if (!title) return null;
  const type = want.kind === 'album' ? 'albums' : 'songs';
  // "{artist} - {title}" finds the right release more reliably than the words run together.
  const search = ytmusic.searchRequest(`${artist ? `${artist} - ` : ''}${title}`.slice(0, 200), type);
  const res = await net.fetch(search.url, { ...search.init, signal: AbortSignal.timeout(15000) });
  if (!res.ok) return null;
  return better.pickMatch(ytmusic.parseSearch(await res.json(), type), { ...want, title, artist });
}
const ytmRow = (row) => row && { url: row.url, title: row.title, artist: row.artist, kind: row.kind, thumbnail: row.thumbnail, artistLinks: row.artistLinks || [],
  albumUrl: row.albumUrl || null, year: row.year || null, duration: row.duration || null };
const isDrm = (e) => /\bDRM\b/i.test(String((e && e.message) || e || ''));
const isSoundCloud = (u) => /^https?:\/\/(?:[\w-]+\.)?soundcloud\.com\//i.test(String(u || ''));

// A SoundCloud track that's DRM-protected (SoundCloud Go+ only) → the same song on YouTube Music.
ipcMain.handle('mu-find-ytm', async (_e, want = {}) => {
  try { return ytmRow(await findOnYtm({ kind: want.kind === 'album' ? 'album' : 'track', title: want.title, artist: want.artist, duration: Number(want.duration) || null, count: Number(want.count) || null })); } catch (e) {
    console.warn('YouTube Music lookup failed:', e.message);
    return null;
  }
});

// A SoundCloud song / album → the same release on YouTube Music, when it has better audio.
// → { url, title, artist, kind, thumbnail, artistLinks, duration, yt: quality, sc: quality } or null.
// Runs beside the normal lookup (its own yt-dlp processes), so it never holds up the card.
const betterCache = new Map();
ipcMain.handle('mu-better', async (_e, req) => {
  if (readSettings().ytmCompare === false) return null;
  if (!req || typeof req.url !== 'string' || !/^https?:\/\/(?:[\w-]+\.)?soundcloud\.com\//i.test(req.url)) return null;
  const kind = req.kind === 'album' ? 'album' : 'track';
  const key = `${kind}|${req.url}`;
  if (betterCache.has(key)) return betterCache.get(key);
  const lookup = async (url, extra = []) => {
    const fast = /youtube\.com|youtu\.be/i.test(url) ? ['--extractor-args', 'youtube:skip=hls,dash,translated_subs'] : [];
    return ytDlpJson(url, ['--no-playlist', ...fast, ...extra], 45000, { shared: false });
  };
  try {
    // SoundCloud's side: the track itself, or an album's first track.
    const scUrl = kind === 'track' ? req.url : (typeof req.firstUrl === 'string' && /^https:\/\//.test(req.firstUrl) ? req.firstUrl : null);
    const scJson = scUrl ? await lookup(scUrl) : null;
    const sc = scJson ? better.bestAudio(scJson) : null;
    if (sc && sc.original) { betterCache.set(key, null); return null; } // the artist's own file: nothing beats it
    const row = await findOnYtm({ kind, title: String(req.title || (scJson && scJson.title) || ''), artist: req.artist || (scJson && (scJson.artist || scJson.uploader)) || null,
      duration: kind === 'track' ? (scJson && scJson.duration) || req.duration || null : null, count: req.count || null });
    if (!row) { betterCache.set(key, null); return null; }
    // YouTube Music's side: the song, or the album's first track.
    let ytUrl = row.url;
    if (kind === 'album') {
      const list = await ytDlpJson(row.url, ['--flat-playlist', '--playlist-end', '1'], 45000, { shared: false });
      const first = (list.entries || []).find(Boolean);
      ytUrl = first && (first.url || (first.id && `https://music.youtube.com/watch?v=${first.id}`));
      if (!ytUrl) return null;
    }
    const yt = better.bestAudio(await lookup(ytUrl), { preferOpus: true });
    const out = better.isBetter(sc, yt)
      ? { url: row.url, title: row.title, artist: row.artist, kind: row.kind, thumbnail: row.thumbnail, artistLinks: row.artistLinks || [], albumUrl: row.albumUrl || null, year: row.year || null, duration: row.duration || null, yt, sc }
      : null;
    betterCache.set(key, out);
    return out;
  } catch (e) {
    console.warn('YouTube Music comparison failed:', e.message);
    return null;
  }
});

// An album's source audio (its first track's audio streams), to show what a conversion starts from.
const sourceCache = new Map();
ipcMain.handle('mu-source', async (_e, url) => {
  if (typeof url !== 'string' || !/^https?:\/\/\S+$/i.test(url)) return null;
  if (sourceCache.has(url)) return sourceCache.get(url);
  try {
    const fast = /youtube\.com|youtu\.be/i.test(url) ? ['--extractor-args', 'youtube:skip=hls,dash,translated_subs'] : [];
    const json = await ytDlpJson(url, ['--no-playlist', ...fast], 45000, { shared: false });
    const audio = Formats.parseFormats(json).audio.map(({ id, ext, codec, original, asr, kbps }) => ({ id, ext, codec, original, asr, kbps }));
    sourceCache.set(url, audio);
    return audio;
  } catch (e) {
    console.warn('Album source lookup failed:', e.message);
    return null;
  }
});

ipcMain.handle('dl-info-cancel', () => {
  if (infoChild) infoChild.kill();
});

// ---------- Trimmer ----------
// Tracks, length, frame rate (ffprobe).
function probeMedia(file) {
  return new Promise((resolve, reject) => {
    execFile(FFPROBE, ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file], { windowsHide: true, maxBuffer: 32 << 20 }, (err, out) => {
      if (err) return reject(new Error("Couldn't read this file. Is it a video or audio file?"));
      try { resolve(trimmer.parseProbe(JSON.parse(out))); } catch (e) { reject(e); }
    });
  });
}
const trimKids = new Map(); // kind → running child (a new file stops the old file's lookups)
function trimRun(kind, bin, args, { binary = false } = {}) {
  const old = trimKids.get(kind);
  if (old) old.kill();
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { windowsHide: true });
    trimKids.set(kind, child);
    const out = [];
    let err = '';
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.on('data', (d) => { err += d; if (err.length > 20000) err = err.slice(-10000); });
    child.on('error', reject);
    child.on('close', (code) => {
      if (trimKids.get(kind) === child) trimKids.delete(kind);
      if (child.killed) return reject(new Error('cancelled'));
      if (code !== 0) return reject(new Error(err.trim().split(/\r?\n/).pop() || `exit ${code}`));
      const buf = Buffer.concat(out);
      resolve(binary ? buf : buf.toString());
    });
  });
}
const trimFile = (f) => { if (typeof f !== 'string' || !isFile(f)) throw new Error('File not found.'); return f; };
ipcMain.handle('trim-probe', async (_e, file) => probeMedia(trimFile(file)));
// Keyframe times of the video: read from the packet flags (fast: nothing is decoded).
ipcMain.handle('trim-keyframes', async (_e, file) => {
  const text = await trimRun('kf', FFPROBE, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'packet=pts_time,flags', '-of', 'csv=p=0', trimFile(file)]);
  return trimmer.parseKeyframes(text);
});
// The first audio track as `bins` peak levels, for the timeline.
ipcMain.handle('trim-waveform', async (_e, file, bins = 1200) => {
  const n = Math.max(100, Math.min(8000, Number(bins) || 1200));
  const buf = await trimRun('wave', FFMPEG, ['-hide_banner', '-nostdin', '-v', 'error', '-i', trimFile(file), '-map', '0:a:0', '-ac', '1', '-ar', '2000', '-f', 's16le', '-'], { binary: true });
  return trimmer.peaks(buf, n);
});
// The first audio track as mono 16-bit samples, for scrubbing on the timeline (the renderer plays
// small overlapping "grains" from it). Lower sample rate for long files; none past 2 hours.
ipcMain.handle('trim-scrub-audio', async (_e, file) => {
  const f = trimFile(file);
  const { duration, tracks } = await probeMedia(f);
  if (!tracks.some((t) => t.type === 'audio') || !duration || duration > 7200) return null;
  const rate = duration <= 1800 ? 22050 : 11025;
  const data = await trimRun('scrub', FFMPEG, ['-hide_banner', '-nostdin', '-v', 'error', '-i', f, '-map', '0:a:0', '-ac', '1', '-ar', String(rate), '-f', 's16le', '-'], { binary: true });
  return { rate, data };
});
// This frame as a PNG next to the file.
ipcMain.handle('trim-snapshot', async (_e, file, t) => {
  const f = trimFile(file);
  const at = Math.max(0, Number(t) || 0);
  const { dir, name } = path.parse(f);
  const stamp = new Date(at * 1000).toISOString().substring(11, 23).replace(/:/g, '-').replace('.', '_');
  const out = uniquePath(dir, `${name}_${stamp}`, 'png');
  await trimRun('snap', FFMPEG, ['-hide_banner', '-nostdin', '-v', 'error', '-y', '-ss', at.toFixed(3), '-i', f, '-frames:v', '1', out]);
  return out;
});
// Files the built-in player can't play (H.265, AVI, WMV …): a small H.264 copy to preview with.
// Cutting still uses the original file, so nothing is lost.
ipcMain.handle('trim-preview', async (e, file) => {
  const f = trimFile(file);
  const { duration } = await probeMedia(f);
  const dir = path.join(app.getPath('temp'), 'nabbit-preview');
  fs.mkdirSync(dir, { recursive: true });
  const out = path.join(dir, `${crypto.createHash('sha1').update(`${f}|${fs.statSync(f).mtimeMs}`).digest('hex').slice(0, 16)}.mp4`);
  if (fs.existsSync(out)) return out;
  const old = trimKids.get('preview');
  if (old) old.kill();
  await new Promise((resolve, reject) => {
    const child = spawn(FFMPEG, ['-hide_banner', '-nostdin', '-y', '-i', f, '-map', '0:v:0?', '-map', '0:a:0?', '-vf', 'scale=-2:min(540\\,ih)',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '28', '-g', '15', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', `${out}.part.mp4`], { windowsHide: true });
    trimKids.set('preview', child);
    child.stderr.on('data', (d) => {
      const t = ffmpegTime(String(d));
      if (t != null && duration && !e.sender.isDestroyed()) e.sender.send('trim-preview-progress', Math.min(99, Math.round((t / duration) * 100)));
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (trimKids.get('preview') === child) trimKids.delete('preview');
      if (child.killed) return reject(new Error('cancelled'));
      if (code !== 0) return reject(new Error("Couldn't make a preview of this file."));
      fs.renameSync(`${out}.part.mp4`, out);
      resolve();
    });
  });
  return out;
});

// ---------- Compressor ----------
// Files and folders (folders searched 5 levels deep, at most 500 files) → what the queue shows.
ipcMain.handle('cp-scan', async (_e, paths) => {
  const found = [];
  const walk = (p, depth) => {
    if (found.length >= 500) return;
    let st; try { st = fs.statSync(p); } catch { return; }
    if (st.isDirectory()) {
      if (depth > 5) return;
      let names = []; try { names = fs.readdirSync(p); } catch { return; }
      for (const n of names.sort()) walk(path.join(p, n), depth + 1);
    } else if (st.isFile() && compressor.kindOf(p) && !/_small(\s\(\d+\))?\.[^.]+$/i.test(p)) found.push({ path: p, size: st.size });
  };
  for (const p of Array.isArray(paths) ? paths : []) if (typeof p === 'string') walk(p, 0);
  return Promise.all(found.map(async (f) => {
    const kind = compressor.kindOf(f.path);
    const info = kind === 'pdf' ? null : await probeMedia(f.path).catch(() => null);
    return { ...f, name: path.basename(f.path), kind, duration: info ? info.duration : 0, width: info ? info.width : null, height: info ? info.height : null };
  }));
});
ipcMain.handle('cp-size', (_e, p) => { try { return fs.statSync(String(p)).size; } catch { return null; } });

// ---------- Converter presets ----------
ipcMain.handle('conv-presets', () => presets.loadPresets(app.getPath('userData')));
ipcMain.handle('conv-edit-presets', () => shell.openPath(presets.userPresetsFile(app.getPath('userData'))));
ipcMain.handle('conv-reset-presets', () => {
  presets.resetPresets(app.getPath('userData'));
  return presets.loadPresets(app.getPath('userData'));
});
ipcMain.handle('conv-engine', () => ({
  ffmpeg: converterFfmpeg() === FFMPEG ? 'ffmpeg-static' : 'File Converter ffmpeg 8.0.1',
  ghostscript: !!ghostscript(),
  office: isWin,
}));
