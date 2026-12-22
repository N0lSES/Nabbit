'use strict';
// Nabbit Bot: keeps your Nabbit's Discord bot online while Nabbit is closed. A small program with no window:
// it runs in the background, and its page opens in your browser (from 127.0.0.1, this PC only).
//
//   %APPDATA%\Nabbit\Bot\settings.json  what's turned on, and what Nabbit last said about itself
//                        token.bin      the bot's token, encrypted by Windows for your account (DPAPI)
//                        link.json      where it's listening while it runs, and the key Nabbit and the page use
//                        log.txt        the last 200 lines
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { createBrain, TICK } = require('./brain');

const VERSION = require('./package.json').version;
const win = process.platform === 'win32';
const DIR = process.env.NABBIT_BOT_DIR || path.join(process.env.APPDATA || path.join(os.homedir(), '.config'), 'Nabbit', 'Bot');
const file = (n) => path.join(DIR, n);
const QUIET_START = process.argv.includes('--quiet'); // started with Windows: no page
const RUN_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const sys = (f) => path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', f);

let sea = null;
try { sea = require('node:sea'); if (!sea.isSea()) sea = null; } catch { sea = null; }
const asset = (n, from) => (sea ? Buffer.from(sea.getAsset(n)) : fs.readFileSync(path.join(__dirname, from)));

const read = (n) => { try { return fs.readFileSync(file(n)); } catch { return null; } };
// (written beside it first, so a power cut can't leave half a file)
const write = (n, data) => { fs.mkdirSync(DIR, { recursive: true }); const t = file(`${n}.new`); fs.writeFileSync(t, data, { mode: 0o600 }); fs.renameSync(t, file(n)); };
const json = (n) => { try { return JSON.parse(read(n)) || {}; } catch { return {}; } };

let lines = String(read('log.txt') || '').split('\n').filter(Boolean).slice(-200);
function log(m) {
  lines = [...lines, `${new Date().toISOString()} ${String(m).replace(/[A-Za-z0-9_-]{23,30}\.[A-Za-z0-9_-]{5,8}\.[A-Za-z0-9_-]{27,45}/g, '[token]')}`].slice(-200);
  try { write('log.txt', `${lines.join('\n')}\n`); } catch { /* not kept */ }
}
process.on('uncaughtException', (e) => log(`error: ${e.stack || e}`));
process.on('unhandledRejection', (e) => log(`error: ${(e && e.stack) || e}`));

function run(exe, args, input = '') {
  return new Promise((resolve) => {
    let out = '';
    const p = spawn(exe, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    p.stdout.on('data', (d) => { out += d; });
    p.on('error', () => resolve({ code: -1, out: '' }));
    p.on('close', (code) => resolve({ code, out: out.trim() }));
    p.stdin.on('error', () => {});
    p.stdin.end(input);
  });
}

// ---- The token: Windows encrypts it for your account (through stdin, so it's never on a command line) ----
let token; // undefined: not read yet
const dpapi = (what, b64) => run(path.join(sys('WindowsPowerShell'), 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command',
  `$ErrorActionPreference='Stop';Add-Type -AssemblyName System.Security;$b=[Convert]::FromBase64String([Console]::In.ReadToEnd().Trim());[Convert]::ToBase64String([Security.Cryptography.ProtectedData]::${what}($b,$null,'CurrentUser'))`], b64);
async function getToken() {
  if (token !== undefined) return token;
  const b = read('token.bin');
  if (!b) { token = ''; return token; }
  if (!win) { token = b.toString('utf8'); return token; }
  const r = await dpapi('Unprotect', b.toString('utf8'));
  if (token === undefined) { token = r.code === 0 ? Buffer.from(r.out, 'base64').toString('utf8') : ''; if (r.code !== 0) log('token: Windows couldn\'t read it'); }
  return token;
}
async function setToken(t) {
  if (t === (await getToken())) return;
  token = t;
  if (!t) { fs.rmSync(file('token.bin'), { force: true }); return; }
  if (!win) { write('token.bin', t); return; }
  const r = await dpapi('Protect', Buffer.from(t).toString('base64'));
  if (r.code !== 0 || !r.out) { log('token: Windows couldn\'t keep it (it works until this closes)'); return; }
  write('token.bin', r.out);
}

// ---- Start with Windows ----
async function autostart(on) {
  if (!win || !sea) return false;
  if (on === undefined) return (await run(sys('reg.exe'), ['query', RUN_KEY, '/v', 'Nabbit Bot'])).code === 0;
  if (on) await run(sys('reg.exe'), ['add', RUN_KEY, '/v', 'Nabbit Bot', '/t', 'REG_SZ', '/d', `"${process.execPath}" --quiet`, '/f']);
  else await run(sys('reg.exe'), ['delete', RUN_KEY, '/v', 'Nabbit Bot', '/f']);
  return on;
}

function openPage(l) {
  const url = `http://127.0.0.1:${l.port}/#${l.key}`;
  if (process.env.NABBIT_BOT_NO_PAGE) return;
  if (win) spawn(sys('rundll32.exe'), ['url.dll,FileProtocolHandler', url], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
  else spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
}

let settings = json('settings.json');
const store = { get: () => settings, set: (p) => { settings = { ...settings, ...p }; try { write('settings.json', JSON.stringify(settings)); } catch (e) { log(`settings: ${e.message}`); } } };
const brain = createBrain({
  fetch: (u, o) => fetch(u, { ...o, signal: AbortSignal.timeout(20000) }), WebSocket: globalThis.WebSocket, getToken, setToken, store, log,
  openNabbit: (exe) => new Promise((resolve) => {
    if (!path.isAbsolute(exe.file) || !fs.existsSync(exe.file)) { resolve(false); return; }
    const p = spawn(exe.file, exe.args, { detached: true, stdio: 'ignore', cwd: path.dirname(exe.file) });
    p.on('error', () => resolve(false));
    p.on('spawn', () => { p.unref(); resolve(true); });
  }),
});

const KEY = crypto.randomBytes(24).toString('hex');
let port = 0;
async function quit({ forget = false } = {}) {
  brain.leave();
  const l = json('link.json');
  if (l.key === KEY) fs.rmSync(file('link.json'), { force: true });
  if (forget) { await autostart(false); }
  setTimeout(() => process.exit(0), 300);
}
const ROUTES = {
  state: async () => ({ version: VERSION, autostart: await autostart(), windows: win && !!sea, ...(await brain.state()) }),
  hello: (o) => brain.hello(o),
  bye: (o) => brain.bye(o),
  set: async (o) => {
    if (typeof o.on === 'boolean') store.set({ on: o.on });
    if (typeof o.canOpen === 'boolean') store.set({ canOpen: o.canOpen });
    if (typeof o.autostart === 'boolean') await autostart(o.autostart);
    if (typeof o.token === 'string') await brain.setToken(o.token.trim()); else brain.settle();
    return ROUTES.state();
  },
  quit: async (o) => { await quit({ forget: !!o.forget }); return { ok: true }; },
};
const same = (a, b) => { const x = Buffer.from(String(a || '')), y = Buffer.from(b); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const server = http.createServer(async (req, res) => {
  const send = (code, type, body) => { res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': 'default-src \'none\'; img-src \'self\'; style-src \'unsafe-inline\'; script-src \'unsafe-inline\'; connect-src \'self\'; base-uri \'none\'; form-action \'none\'' }); res.end(body); };
  const say = (code, o) => send(code, 'application/json', JSON.stringify(o));
  try {
    // (this PC's own address only, so another website can't reach it under a name of its own)
    if (req.headers.host !== `127.0.0.1:${port}`) { say(403, { error: 'No.' }); return; }
    if (req.method === 'GET' && req.url === '/') { send(200, 'text/html; charset=utf-8', asset('page.html', 'page.html')); return; }
    if (req.method === 'GET' && req.url === '/icon.png') { send(200, 'image/png', asset('icon.png', '../src/assets/icon.png')); return; }
    const f = req.method === 'POST' && /^\/api\/([a-z]+)$/.exec(req.url);
    if (!f || !Object.hasOwn(ROUTES, f[1])) { say(404, { error: 'Nothing here.' }); return; }
    if (!same(req.headers['x-nabbit-bot'], KEY)) { say(403, { error: 'Open Nabbit Bot again to get to its page.' }); return; }
    const parts = []; let size = 0;
    for await (const c of req) { size += c.length; if (size > 2e6) { say(413, { error: 'Too much.' }); return; } parts.push(c); }
    let body = {};
    try { body = JSON.parse(Buffer.concat(parts).toString('utf8') || '{}') || {}; } catch { say(400, { error: 'Not JSON.' }); return; }
    say(200, await ROUTES[f[1]](body));
  } catch (e) { log(`page: ${e.message}`); if (!res.headersSent) say(500, { error: e.message }); }
});

(async () => {
  // Running already? Its page is opened, and this one closes.
  const l = json('link.json');
  if (l.port && l.key) {
    try {
      const r = await fetch(`http://127.0.0.1:${l.port}/api/state`, { method: 'POST', headers: { 'X-Nabbit-Bot': l.key }, body: '{}', signal: AbortSignal.timeout(4000) });
      if (r.ok) { if (!QUIET_START) openPage(l); return; }
    } catch { /* closed without saying so */ }
  }
  await new Promise((resolve, reject) => { server.on('error', reject); server.listen(0, '127.0.0.1', resolve); });
  port = server.address().port;
  write('link.json', JSON.stringify({ port, key: KEY, pid: process.pid, version: VERSION }));
  log(`Nabbit Bot ${VERSION} started`);
  if (!QUIET_START) openPage({ port, key: KEY });
  // (a moment for Nabbit, if it's open, to say hello first)
  setTimeout(() => { brain.tick(); setInterval(() => brain.tick(), TICK); }, Number(process.env.NABBIT_BOT_WAIT) || 20000);
})().catch((e) => { log(`start: ${e.stack || e}`); process.exit(1); });
