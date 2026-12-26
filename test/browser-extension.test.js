// The browser extension's background script, run with a stand-in browser and app.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const DIR = path.join(__dirname, '..', 'extension', 'firefox');
function start({ token = 't', app = true, granted = true } = {}) {
  const on = {}, ev = (n) => ({ addListener: (f) => { on[n] = f; } }), store = { token }, said = [], log = [], timers = new Map();
  let n = 0;
  const state = { app, granted };
  const browser = {
    runtime: { onInstalled: ev('installed'), onStartup: ev('startup'), onMessage: ev('message'), onUpdateAvailable: ev('update'), getManifest: () => ({ version: '1.0.0' }), getBrowserInfo: async () => ({ name: 'Firefox' }) },
    contextMenus: { onClicked: ev('menu'), removeAll: async () => {}, create() {} }, commands: { onCommand: ev('command') }, cookies: { onChanged: ev('cookie') }, alarms: { create() {}, onAlarm: ev('alarm') },
    permissions: { onAdded: ev('perm'), contains: async () => { log.push('contains'); return state.granted; }, request: async () => { log.push('request'); return true; } },
    storage: { local: { get: async () => ({ ...store }), set: async (o) => Object.assign(store, o), remove: async () => {} }, onChanged: ev('stored') },
    notifications: { create: (o) => said.push(o.message) }, tabs: {}, windows: {},
  };
  const fetch = async (u) => { log.push(new URL(u).pathname); if (!state.app) throw new TypeError('no'); return { ok: true, status: 200, json: async () => (u.includes('status') ? { app: 'Nabbit', paired: true, wants: [] } : { ok: true }) }; };
  const ctx = vm.createContext({ browser, fetch, console: { warn: () => log.push('warn') }, crypto, URL, AbortSignal, setTimeout: () => 0, clearTimeout() {}, setInterval: (f, ms) => { timers.set(++n, ms); return n; }, clearInterval: (i) => timers.delete(i) });
  for (const f of ['api.js', 'background.js']) vm.runInContext(fs.readFileSync(path.join(DIR, f), 'utf8'), ctx);
  return { on, log, said, state, often: () => [...timers.values()].includes(4000) };
}
const settle = () => new Promise((r) => setTimeout(r, 20));

test('browser extension: a right-click asks for permission straight from the click', async () => {
  const x = start();
  await settle();
  x.log.length = 0;
  x.on.menu({ menuItemId: 'nabbit-video', linkUrl: 'https://a.example/v' }, {});
  assert.strictEqual(x.log[0], 'request'); // (Firefox refuses once anything else has been waited for)
  await settle();
  assert.ok(x.log.includes('/v1/open'));
  assert.deepStrictEqual(x.said, []);
});

test('browser extension: checks often while Nabbit is open, and lets go while it isn\'t', async () => {
  const x = start({ app: false });
  await settle();
  assert.ok(!x.often());
  assert.ok(!x.log.includes('warn')); // (Nabbit being closed is nothing to write down)
  x.state.app = true;
  x.on.alarm({ name: 'nabbit-check' });
  await settle();
  assert.ok(x.often());
  x.state.app = false;
  x.on.alarm({ name: 'nabbit-check' });
  await settle();
  assert.ok(!x.often());
});

test('browser extension: Chrome\'s copy is made from Firefox\'s', () => {
  const C = path.join(__dirname, '..', 'extension', 'chrome');
  for (const f of ['api.js', 'content/common.js', 'content/menu.js', 'content/youtube.js', 'content/soundcloud.js', 'content/sc-actions.js']) {
    assert.strictEqual(fs.readFileSync(path.join(C, f), 'utf8').replace(/\r/g, ''), fs.readFileSync(path.join(DIR, f), 'utf8').replace(/\r/g, ''), `${f}: run npm run pack:chrome`);
  }
  for (const d of [DIR, C]) for (const cs of JSON.parse(fs.readFileSync(path.join(d, 'manifest.json'), 'utf8')).content_scripts) for (const f of cs.js) assert.ok(fs.existsSync(path.join(d, f)), f);
});
