// Nabbit's apps (Toolbox → Apps): small programs of Nabbit's own, each in its own GitHub repository with its
// own releases, installed, updated and removed from here. src/apps-ui.js is the page.
//
// The list is apps/catalog.json, read from Nabbit's repository (so an app can be added without a new Nabbit),
// or the copy that came with this version when GitHub can't be reached. An app's files come from its newest
// GitHub release, and are checked against the SHA-256 GitHub lists for them before anything is installed.
// Only repositories of Nabbit's own (OWNER) are accepted, whatever the list says.
//
// Kinds:
//   link      one that lives on its own page (ITCH, below): the button opens the page, and nothing is installed from here
//   vst3      a zip with a "<name>.vst3" folder → C:\Program Files\Common Files\VST3 (Windows asks for permission)
//   portable  a zip with a program → %LOCALAPPDATA%\Nabbit Apps\<id> (no permission needed); "exe" is what Open runs
//   program   the same, but kept in Nabbit's own repository: "release" is its release's tag (bot-v1.0.0), since the
//             newest release there is Nabbit itself
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { unzip } = require('./theme-pack');
const { newer, parseVersion } = require('./updater');

const OWNER = 'N0lSES';
const ITCH = /^https:\/\/matt-404\.itch\.io\/[a-z0-9_-]+$/; // the itch.io pages a "link" app can have: matt_404's own
const CATALOG_URL = `https://raw.githubusercontent.com/${OWNER}/Nabbit/main/apps/catalog.json`;
const LIMIT = { files: 5000, each: 300 * 1024 * 1024, total: 600 * 1024 * 1024 };
const HOUR = 3600e3;

const str = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
// A file or folder name Windows takes, with nothing that could lead elsewhere.
const plainName = (v) => { const s = str(v, 120); return /^[\w][\w .()+-]*$/.test(s) && !/[. ]$/.test(s) ? s : ''; };

/** catalog.json → the apps this Nabbit can show (anything malformed, or not ours, left out). */
function readCatalog(json) {
  const out = [];
  for (const a of Array.isArray(json && json.apps) ? json.apps : []) {
    if (!a || typeof a !== 'object') continue;
    const id = str(a.id, 40), repo = str(a.repo, 100), kind = str(a.kind, 20);
    if (!/^[a-z][a-z0-9-]*$/.test(id) || out.some((x) => x.id === id)) continue;
    if (kind === 'link' ? !ITCH.test(str(a.page, 200)) : !new RegExp(`^${OWNER}/[\\w.-]+$`).test(repo)) continue;
    const app = {
      id, repo, kind, name: str(a.name, 60) || id, tagline: str(a.tagline, 160), description: str(a.description, 800), asset: plainName(a.asset),
      picture: /^https:\/\/(github\.com|raw\.githubusercontent\.com|img\.itch\.zone)\//.test(str(a.picture, 400)) ? str(a.picture, 400) : '',
      after: (Array.isArray(a.after) ? a.after : []).map((s) => str(s, 300)).filter(Boolean).slice(0, 8), panel: str(a.panel, 40), page: kind === 'link' ? str(a.page, 200) : `https://github.com/${repo}`,
    };
    if (kind === 'link') { app.repo = ''; app.panel = ''; out.push(app); continue; }
    if (!/\.zip$/i.test(app.asset)) continue;
    if (kind === 'vst3') { app.bundle = plainName(a.bundle); if (!/\.vst3$/i.test(app.bundle)) continue; }
    else if (kind === 'portable' || kind === 'program') {
      if (kind === 'program') { app.release = str(a.release, 40); if (!/^[a-z][a-z-]*-v\d+(\.\d+)*$/.test(app.release)) continue; app.page = `https://github.com/${repo}/tree/main/${plainName(a.folder)}`; }
      app.exe = plainName(a.exe); if (!/\.exe$/i.test(app.exe)) continue; }
    else continue; // a kind a newer Nabbit knows
    out.push(app);
  }
  return out;
}

/** GitHub's newest release for an app → { version, url, size, sha256, page } or null (nothing to install). */
function readRelease(r, app) {
  if (!r || r.draft || r.prerelease) return null;
  if (app.release && r.tag_name !== app.release) return null;
  const version = str(r.tag_name, 40).replace(app.release ? /^[a-z-]+-v/ : /^v/i, '');
  const f = (Array.isArray(r.assets) ? r.assets : []).find((x) => x && x.name === app.asset);
  if (!parseVersion(version) || !f) return null;
  const url = str(f.browser_download_url, 500), sha = /^sha256:([0-9a-f]{64})$/i.exec(str(f.digest, 100));
  if (!url.toLowerCase().startsWith(`https://github.com/${app.repo}/releases/download/`.toLowerCase())) return null;
  return { version, url, size: Number(f.size) || 0, sha256: sha ? sha[1].toLowerCase() : '', page: `https://github.com/${app.repo}/releases/tag/${encodeURIComponent(str(r.tag_name, 40))}` };
}

/** An app's zip → the files to install: [{ name (with /), data }]. Throws on a name that leads out of its folder. */
function filesFrom(buf, app) {
  let files = unzip(buf, LIMIT, 'app').map((f) => ({ name: f.name.replace(/\\/g, '/'), data: f.data }));
  for (const f of files) if (/^\/|[:*?"<>|\x00-\x1f]/.test(f.name) || f.name.split('/').some((p) => p === '..' || p === '.' || !p)) throw new Error('The download has a file name that isn\'t allowed. Nothing was installed.');
  if (app.kind === 'vst3') files = files.filter((f) => f.name.startsWith(`${app.bundle}/`)).map((f) => ({ ...f, name: f.name.slice(app.bundle.length + 1) }));
  const need = app.kind === 'vst3' ? /\.vst3$/i : null;
  if (!files.length || !files.some((f) => (need ? need.test(f.name) : f.name === app.exe))) throw new Error(`${app.name} isn't in the download. Nothing was installed.`);
  return files;
}

/** moduleinfo.json (JSON with loose commas) → the plug-in's version, or ''. */
const moduleVersion = (text) => { const m = /"Version"\s*:\s*"(\d+(?:\.\d+)*)"/.exec(String(text || '')); return m ? m[1] : ''; };

/** `tasklist /m <file> /fo csv /nh` → the programs with that plug-in loaded: ['FL64.exe']. */
function programsIn(csv) {
  const out = new Set();
  for (const l of String(csv || '').split(/\r?\n/)) { const m = /^"([^"]+\.exe)","\d+"/i.exec(l.trim()); if (m) out.add(m[1]); }
  return [...out];
}

// ---------- Streamtap's own files: %APPDATA%\Nabbit\Streamtap\device.txt and status.txt ----------
const DEVICE_HELP = ['# Nabbit Streamtap output device.', '# Leave every line commented to pick automatically:', '#   "CABLE Input" (VB-CABLE), then "Voicemeeter Input", then the Windows default output.', '# Or write part of a device name on a line without \'#\', or the word: default'].join('\r\n') + '\r\n';
/** device.txt → the device it asks for ('' = picked automatically). */
function deviceIn(text) {
  for (const l of String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/)) { const s = l.trim(); if (s && s[0] !== '#') return s; }
  return '';
}
/** device.txt with another choice: its notes (# lines) stay. */
function withDevice(text, name) {
  const n = String(name || '').replace(/[\r\n\x00-\x1f]+/g, ' ').trim().slice(0, 200);
  if (n[0] === '#') throw new Error('That device name can\'t be used.');
  const notes = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim()[0] === '#');
  return (notes.length ? `${notes.join('\r\n')}\r\n` : DEVICE_HELP) + (n ? `${n}\r\n` : '');
}

/** PowerShell that runs one Windows program as administrator and passes its exit code on (1223: you said no). */
function elevated(file, args) {
  const q = (s) => `'${String(s).replace(/['\u2018\u2019\u201a\u201b]/g, (c) => c + c)}'`;
  const script = `$ErrorActionPreference='Stop';try{$p=Start-Process -FilePath ${q(file)} -ArgumentList ${q(args)} -Verb RunAs -WindowStyle Hidden -Wait -PassThru}catch{exit 1223};exit $p.ExitCode`;
  return ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')];
}

function setup(ctx) {
  const { app, ipcMain, net, shell, execFile, send } = ctx;
  const win = (ctx.platform || process.platform) === 'win32';
  const env = ctx.env || process.env;
  const sys = (f) => path.join(env.SystemRoot || 'C:\\Windows', 'System32', f);
  const confFile = path.join(app.getPath('userData'), 'apps.json');
  let conf = {};
  try { conf = JSON.parse(fs.readFileSync(confFile, 'utf8')) || {}; } catch { conf = {}; }
  if (!conf.installed || typeof conf.installed !== 'object') conf.installed = {};
  const save = () => { try { fs.writeFileSync(confFile, JSON.stringify(conf)); } catch { /* next time */ } };
  const ua = { 'User-Agent': `Nabbit/${app.getVersion()}` };
  const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };

  const homeOf = (a) => (a.kind === 'vst3'
    ? path.join(env.CommonProgramW6432 || env.CommonProgramFiles || 'C:\\Program Files\\Common Files', 'VST3', a.bundle)
    : path.join(env.LOCALAPPDATA || app.getPath('userData'), 'Nabbit Apps', a.id));

  // ---- The list, and each app's newest release (asked at most once an hour) ----
  let cat = null, catAt = 0;
  async function catalog(force) {
    if (cat && !force && Date.now() - catAt < HOUR) return cat;
    let list = [];
    try {
      const r = await net.fetch(CATALOG_URL, { headers: ua, signal: AbortSignal.timeout(10000) });
      if (r.ok) list = readCatalog(await r.json());
    } catch { /* offline: the copy that came with Nabbit */ }
    if (!list.length) { try { list = readCatalog(JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'apps', 'catalog.json'), 'utf8'))); } catch { /* none */ } }
    cat = list; catAt = Date.now();
    return cat;
  }
  const rel = new Map(); // id → { at, v, error }
  async function release(a, force) {
    const had = rel.get(a.id);
    if (had && !force && Date.now() - had.at < (had.error ? 60e3 : HOUR)) return had;
    let got = { at: Date.now(), v: null, error: '' };
    try {
      const r = await net.fetch(`https://api.github.com/repos/${a.repo}/releases/${a.release ? `tags/${a.release}` : 'latest'}`, { headers: { ...ua, Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(15000) });
      if (r.ok) got.v = readRelease(await r.json(), a);
      else if (r.status !== 404) got.error = r.status === 403 || r.status === 429 ? 'GitHub is busy. Try again in a while.' : `GitHub answered ${r.status}.`;
    } catch { got.error = 'GitHub can\'t be reached right now.'; }
    if (got.error && had && had.v) got = { ...had, error: got.error, at: Date.now() };
    rel.set(a.id, got);
    return got;
  }

  // ---- What's installed ----
  function installed(a) {
    const home = homeOf(a);
    if (!fs.existsSync(a.kind === 'vst3' ? home : path.join(home, a.exe))) return null;
    const mine = conf.installed[a.id] || null;
    const own = a.kind === 'vst3' ? moduleVersion(read(path.join(home, 'Contents', 'Resources', 'moduleinfo.json')) || read(path.join(home, 'Contents', 'moduleinfo.json'))) : '';
    // (what was installed from here, unless the files have been swapped since)
    return { version: mine && mine.own === own ? mine.version : own, own };
  }
  const busy = new Map(); // id → what's happening
  const say = (id, text) => { if (text) busy.set(id, text); else busy.delete(id); send('apps-progress', { id, text: text || '' }); };
  async function view(a, { force = false, quiet = false } = {}) {
    if (a.kind === 'link') { const { asset, ...shown } = a; return { ...shown, installed: false, version: '', latest: '', size: 0, notes: '', error: '', update: false, canOpen: false, busy: '', supported: true }; }
    const here = installed(a);
    const r = quiet && !here ? { v: null, error: '' } : await release(a, force);
    const { bundle, exe, asset, ...shown } = a;
    return { ...shown, installed: !!here, version: here ? here.version : '', latest: r.v ? r.v.version : '', size: r.v ? r.v.size : 0, notes: r.v ? r.v.page : '', error: r.error,
      update: !!(here && r.v && (!here.version || newer(r.v.version, here.version))), canOpen: !!(here && a.kind !== 'vst3'), busy: busy.get(a.id) || '', supported: win };
  }
  const byId = async (id) => { const a = (await catalog()).find((x) => x.id === id); if (!a) throw new Error('That app isn\'t in the list.'); if (a.kind === 'link') throw new Error(`${a.name} is on its own page.`); return a; };

  const run = (file, args, timeout = 0) => new Promise((resolve) => execFile(file, args, { windowsHide: true, timeout, maxBuffer: 4 << 20 }, (err, stdout) => resolve({ code: err ? (typeof err.code === 'number' ? err.code : -1) : 0, out: String(stdout || '') })));
  const asAdmin = (file, args) => run(path.join(sys('WindowsPowerShell'), 'v1.0', 'powershell.exe'), elevated(file, args));
  // The programs with an app's plug-in open (a DAW): its files can't be replaced meanwhile.
  const inUse = async (a) => (win && a.kind === 'vst3' ? programsIn((await run(sys('tasklist.exe'), ['/m', a.bundle, '/fo', 'csv', '/nh'], 20000)).out) : []);
  const mustBeClosed = async (a) => { const p = await inUse(a); if (p.length) throw new Error(`${p.join(' and ')} is using ${a.name}. Close it, then try again.`); };

  async function download(a, r) {
    const res = await net.fetch(r.url, { headers: ua });
    if (!res.ok || !res.body) throw new Error(`The download answered ${res.status}.`);
    const parts = [];
    let got = 0, told = 0;
    for await (const chunk of res.body) {
      const b = Buffer.from(chunk);
      got += b.length;
      if (got > LIMIT.each) throw new Error('The download is far bigger than it should be.');
      parts.push(b);
      if (r.size && Date.now() - told > 200) { told = Date.now(); say(a.id, `Downloading… ${Math.min(99, Math.round((got / r.size) * 100))}%`); }
    }
    const buf = Buffer.concat(parts);
    if (crypto.createHash('sha256').update(buf).digest('hex') !== r.sha256) throw new Error('The download doesn\'t match what GitHub lists for it. Nothing was installed; try again.');
    return buf;
  }
  const writeAll = (dir, files) => { for (const f of files) { const p = path.join(dir, ...f.name.split('/')); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, f.data); } };
  const sameAs = (dir, files) => files.every((f) => { try { return fs.readFileSync(path.join(dir, ...f.name.split('/'))).equals(f.data); } catch { return false; } });

  async function install(id) {
    if (!win) throw new Error('Nabbit\'s apps are for Windows.');
    const a = await byId(id);
    if (busy.has(id)) throw new Error(`${a.name} is already being installed or removed.`);
    let stage = '';
    say(id, 'Getting ready…');
    try {
      const { v: r, error } = await release(a, true);
      if (!r) throw new Error(error || `${a.name} doesn't have a release yet.`);
      if (!r.sha256) throw new Error('GitHub doesn\'t list a checksum for this download, so it can\'t be checked. Nothing was installed.');
      await mustBeClosed(a);
      const wasOpen = !!(ctx.isOpen && ctx.isOpen(id));
      const files = filesFrom(await download(a, r), a);
      const home = homeOf(a);
      if (a.kind === 'vst3') {
        stage = fs.mkdtempSync(path.join(app.getPath('temp'), 'nabbit-app-'));
        const from = path.join(stage, a.bundle);
        writeAll(from, files);
        await mustBeClosed(a);
        say(id, 'Windows is asking for permission…');
        // (robocopy: 0–7 are all fine, 8 and up are failures)
        const { code } = await asAdmin(sys('robocopy.exe'), `"${from}" "${home}" /MIR /R:2 /W:1`);
        if (code === 1223) throw new Error('Windows needs your permission to put it in the plug-ins folder. Nothing was installed.');
        if (code < 0 || code > 7 || !sameAs(home, files)) throw new Error('The files couldn\'t all be copied. Close your DAW and try again.');
      } else {
        if (ctx.close && fs.existsSync(home)) await ctx.close(id, false); // (running in the background: closed first)
        const next = `${home}.new`;
        fs.rmSync(next, { recursive: true, force: true });
        writeAll(next, files);
        try { fs.rmSync(home, { recursive: true, force: true }); fs.renameSync(next, home); } catch { fs.rmSync(next, { recursive: true, force: true }); throw new Error(`${a.name} is open. Close it, then try again.`); }
      }
      delete conf.installed[id];
      const own = (installed(a) || {}).own || '';
      conf.installed[id] = { version: r.version, own, at: Date.now() };
      save();
      if (wasOpen && a.kind !== 'vst3') ctx.reopen(id, path.join(home, a.exe));
    } finally {
      if (stage) { try { fs.rmSync(stage, { recursive: true, force: true }); } catch { /* temp: Windows clears it */ } }
      say(id, '');
    }
    return view(a);
  }
  async function remove(id) {
    if (!win) throw new Error('Nabbit\'s apps are for Windows.');
    const a = await byId(id);
    if (busy.has(id)) throw new Error(`${a.name} is already being installed or removed.`);
    say(id, 'Removing…');
    try {
      const home = homeOf(a);
      if (fs.existsSync(home)) {
        await mustBeClosed(a);
        if (a.kind === 'vst3') {
          say(id, 'Windows is asking for permission…');
          const { code } = await asAdmin(sys('cmd.exe'), `/d /c rd /s /q "${home}"`);
          if (code === 1223) throw new Error('Windows needs your permission to remove it. Nothing was changed.');
        } else { if (ctx.close) await ctx.close(id, true); try { fs.rmSync(home, { recursive: true, force: true }); } catch { /* open: said below */ } }
        if (fs.existsSync(home)) throw new Error(`Some of ${a.name} couldn't be removed. Close whatever is using it and try again.`);
      }
      delete conf.installed[id];
      save();
    } finally { say(id, ''); }
    return view(a);
  }

  ipcMain.handle('apps-list', async (_e, o = {}) => Promise.all((await catalog(!!(o && o.force))).map((a) => view(a, o || {}))));
  ipcMain.handle('apps-install', (_e, id) => install(String(id)));
  ipcMain.handle('apps-remove', (_e, id) => remove(String(id)));
  ipcMain.handle('apps-open', async (_e, id) => {
    const a = await byId(String(id));
    if (a.kind === 'vst3' || !installed(a)) throw new Error('That app isn\'t installed.');
    const err = await shell.openPath(path.join(homeOf(a), a.exe));
    if (err) throw new Error(err);
    return true;
  });

  // Streamtap: which output it plays to, and what it's doing (read while its card is showing)
  const tapDir = () => path.join(env.APPDATA || app.getPath('appData'), 'Nabbit', 'Streamtap');
  async function tap() {
    const a = (await catalog()).find((x) => x.id === 'streamtap');
    const hosts = a && installed(a) ? await inUse(a) : [];
    // (status.txt keeps the last thing it said, so it only counts while a DAW has it open)
    return { device: deviceIn(read(path.join(tapDir(), 'device.txt'))), hosts, status: hosts.length ? read(path.join(tapDir(), 'status.txt')).trim().slice(0, 300) : '' };
  }
  ipcMain.handle('apps-streamtap', () => tap());
  ipcMain.handle('apps-streamtap-device', async (_e, name) => {
    const f = path.join(tapDir(), 'device.txt');
    const text = withDevice(read(f), name);
    fs.mkdirSync(tapDir(), { recursive: true });
    fs.writeFileSync(f, text);
    return tap();
  });
}

module.exports = { setup, readCatalog, readRelease, filesFrom, moduleVersion, programsIn, deviceIn, withDevice, elevated, OWNER };
