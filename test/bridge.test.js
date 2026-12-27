// The browser extension bridge, tested over real HTTP — plus the extension's own api.js against it.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { createBridge } = require('../lib/system/bridge');

const PORT = 47900 + Math.floor(Math.random() * 50);
const base = `http://127.0.0.1:${PORT}`;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nabbit-bridge-'));
const storeFile = path.join(dir, 'ext.json');
let allow = true;
const opened = [];
const started = [];
const asked = [];
let bridge;

test.before(async () => {
  bridge = createBridge({
    storeFile, version: '0.1.0', port: PORT,
    confirmPair: async (r) => { asked.push(r); return allow; },
    open: (r) => opened.push(r),
    options: () => ({ music: { formats: [] }, video: {} }),
    download: (r) => { started.push(r); return 7; },
  });
  await new Promise((r) => bridge.server.once('listening', r));
});
test.after(() => bridge.close());

const post = (p, body, headers = {}) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });

test('web pages, other hosts and unpaired callers are refused', async () => {
  assert.equal((await fetch(`${base}/v1/status`)).status, 200);
  assert.equal((await post('/v1/pair', { code: 'ABC234' }, { Origin: 'https://evil.example' })).status, 403);
  assert.equal((await post('/v1/pair', { code: 'ABC234' }, { Origin: 'null' })).status, 403);
  assert.equal((await post('/v1/open', { url: 'https://x.com/a' })).status, 401);
  assert.equal((await post('/v1/open', { url: 'https://x.com/a' }, { Authorization: 'Bearer ' + 'f'.repeat(64) })).status, 401);
  // DNS rebinding: a page on evil.example resolving to 127.0.0.1 sends its own Host.
  const http = require('http');
  const status = await new Promise((resolve) => http.get({ host: '127.0.0.1', port: PORT, path: '/v1/status', headers: { Host: `evil.example:${PORT}` } }, (r) => { r.resume(); resolve(r.statusCode); }));
  assert.equal(status, 403);
  // Text bodies (what a plain HTML form could send) are refused.
  assert.equal((await fetch(`${base}/v1/pair`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: '{"code":"ABC234"}' })).status, 415);
  assert.equal(opened.length, 0);
});

test('CORS answers only extension origins', async () => {
  const ext = 'moz-extension://5f1c2d3e-aaaa-bbbb-cccc-1234567890ab';
  const pre = await fetch(`${base}/v1/open`, { method: 'OPTIONS', headers: { Origin: ext, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization,content-type' } });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('access-control-allow-origin'), ext);
  assert.match(pre.headers.get('access-control-allow-headers'), /Authorization/);
  const st = await fetch(`${base}/v1/status`, { headers: { Origin: ext } });
  assert.equal(st.headers.get('access-control-allow-origin'), ext);
  const web = await fetch(`${base}/v1/status`, { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } });
  assert.equal(web.status, 403);
  assert.equal(web.headers.get('access-control-allow-origin'), null);
});

test('declined pairing gives no token', async () => {
  allow = false;
  const r = await post('/v1/pair', { code: 'ABC234', name: 'Firefox extension' }, { Origin: 'moz-extension://1234-abcd' });
  assert.equal(r.status, 403);
  assert.deepEqual(asked.pop(), { name: 'Firefox extension', code: 'ABC234' });
  allow = true;
});

test("the extension's api.js pairs, opens links and disconnects", async () => {
  const storage = {};
  const browser = {
    storage: { local: {
      get: async (k) => ({ [k]: storage[k] }),
      set: async (o) => Object.assign(storage, o),
      remove: async (k) => { delete storage[k]; },
    } },
    runtime: { getBrowserInfo: async () => ({ name: 'Firefox' }), getManifest: () => ({ version: '0.7.1' }) },
  };
  const src = fs.readFileSync(path.join(__dirname, '..', 'extension', 'firefox', 'api.js'), 'utf8').replaceAll('47815', String(PORT));
  const ctx = vm.createContext({ browser, fetch, crypto: globalThis.crypto, URL, AbortSignal, console });
  vm.runInContext(`${src}\nthis.api = { nabbitStatus, nabbitPair, nabbitOpen, nabbitUnpair, nabbitOptions, nabbitDownload, pairingCode, sendable };`, ctx);
  const api = ctx.api;

  assert.equal((await api.nabbitStatus()).paired, false);
  await assert.rejects(api.nabbitOpen('https://youtu.be/x', 'video'), (e) => e.kind === 'unpaired');
  const code = api.pairingCode();
  assert.match(code, /^[A-Z2-9]{6}$/);
  await api.nabbitPair(code);
  assert.equal(asked.pop().code, code);
  assert.match(storage.token, /^[0-9a-f]{64}$/);
  assert.equal((await api.nabbitStatus()).paired, true);
  // Its version comes along with each status check (for telling you when it's out of date).
  assert.equal(bridge.clients()[0].ext, '0.7.1');
  // Only a hash of the token is saved.
  assert.ok(!fs.readFileSync(storeFile, 'utf8').includes(storage.token));

  await api.nabbitOpen('https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'video');
  await api.nabbitOpen('https://soundcloud.com/olswel/sets/obey-me', 'music');
  await assert.rejects(api.nabbitOpen('javascript:alert(1)', 'video'), /Only http/);
  assert.deepEqual(opened, [
    { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', mode: 'video', title: null },
    { url: 'https://soundcloud.com/olswel/sets/obey-me', mode: 'music', title: null },
  ]);
  assert.equal(api.sendable('about:blank'), false);

  // The download menu: its options and starting a download (both need the connection).
  assert.ok((await api.nabbitOptions()).music);
  assert.deepEqual(JSON.parse(JSON.stringify(await api.nabbitDownload('https://soundcloud.com/a/sets/b', 'music', { format: 'orig:best' }, 'B by A'))), { ok: true, id: 7 });
  assert.deepEqual(started, [{ url: 'https://soundcloud.com/a/sets/b', mode: 'music', options: { format: 'orig:best' }, title: 'B by A' }]);
  await assert.rejects(api.nabbitDownload('file:///c:/x', 'video', {}, ''), /Only http/);

  await api.nabbitUnpair();
  assert.equal((await fetch(`${base}/v1/options`)).status, 401);
  assert.equal(storage.token, undefined);
  assert.equal((await api.nabbitStatus()).paired, false);
  assert.equal(bridge.clients().length, 0);
});

test('play, queue and convert reach the app; anything else is a video', async () => {
  allow = true;
  const { token } = await (await post('/v1/pair', { code: 'PLY234', name: 'x' }, { Origin: 'moz-extension://1-a' })).json();
  opened.length = 0;
  for (const mode of ['play', 'queue', 'convert', 'music', 'delete']) await post('/v1/open', { url: 'https://youtu.be/x', mode, title: 'A\u0007 song' }, { Authorization: `Bearer ${token}` });
  assert.deepEqual(opened.map((o) => o.mode), ['play', 'queue', 'convert', 'music', 'video']);
  assert.equal(opened[0].title, 'A song');
});
