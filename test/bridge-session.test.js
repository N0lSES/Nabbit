// Signing Nabbit in from the browser: the bridge takes a sign-in only while Nabbit waits for that service.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createBridge } = require('../lib/system/bridge');

const PORT = 47960 + Math.floor(Math.random() * 30);
const base = `http://127.0.0.1:${PORT}`;
const waits = new Set();
const got = [];
let bridge;
test.before(async () => {
  bridge = createBridge({
    storeFile: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'nabbit-bs-')), 'ext.json'), version: '0.1.0', port: PORT,
    confirmPair: async () => true, open: () => {},
    wants: () => [...waits], session: async (r) => { got.push(r); waits.delete(r.service); return true; },
  });
  await new Promise((r) => bridge.server.once('listening', r));
});
test.after(() => bridge.close());
const post = (p, body, token) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });

test('a sign-in is taken only when awaited, only from a connected extension, only once', async () => {
  const { token } = await (await post('/v1/pair', { code: 'ABC234', name: 'Firefox extension' })).json();
  const cookies = [{ name: 'oauth_token', value: '2-123456-abcdef', domain: '.soundcloud.com', path: '/' }];
  // Not connected: refused. Not awaited: refused (and the status lists nothing).
  assert.equal((await post('/v1/session', { service: 'soundcloud', cookies })).status, 401);
  assert.equal((await post('/v1/session', { service: 'soundcloud', cookies }, token)).status, 403);
  assert.deepEqual((await (await fetch(`${base}/v1/status`, { headers: { Authorization: `Bearer ${token}` } })).json()).wants, []);
  // Unconnected callers never see what's awaited.
  waits.add('soundcloud');
  assert.equal((await (await fetch(`${base}/v1/status`)).json()).wants, undefined);
  assert.deepEqual((await (await fetch(`${base}/v1/status`, { headers: { Authorization: `Bearer ${token}` } })).json()).wants, ['soundcloud']);
  // The other service isn't awaited.
  assert.equal((await post('/v1/session', { service: 'youtube', cookies }, token)).status, 403);
  assert.equal((await post('/v1/session', { service: 'soundcloud', cookies }, token)).status, 200);
  assert.equal(got.length, 1);
  assert.equal(got[0].cookies[0].name, 'oauth_token');
  // Once only.
  assert.equal((await post('/v1/session', { service: 'soundcloud', cookies }, token)).status, 403);
});
