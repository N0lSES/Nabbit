// The bridge's SoundCloud actions: waiting ones handed to a paired extension once, and their answers back.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createBridge, hash } = require('../lib/system/bridge');

const PORT = 47960 + Math.floor(Math.random() * 30);
const base = `http://127.0.0.1:${PORT}`;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nabbit-bridge-sc-'));
const storeFile = path.join(dir, 'ext.json');
const TOKEN = 'a'.repeat(64);
fs.writeFileSync(storeFile, JSON.stringify({ clients: [{ hash: hash(TOKEN), name: 'Test', added: '' }] }));
const q = [];
const answers = {};
let bridge;
test.before(async () => {
  bridge = createBridge({
    storeFile, version: '0.1.0', port: PORT, confirmPair: async () => false, open: () => {},
    scJobs: { count: () => q.filter((j) => !j.taken).length, take: () => q.filter((j) => !j.taken).map((j) => { j.taken = true; return j.job; }), done: (id, r) => { answers[id] = r; } },
  });
  await new Promise((r) => bridge.server.once('listening', r));
});
test.after(() => bridge.close());
const post = (p, body, token = TOKEN) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });

test('jobs are counted in status, taken once, and answered', async () => {
  q.push({ job: { id: 'ab'.repeat(12), action: 'like', trackId: 5 } });
  const st = await (await fetch(`${base}/v1/status`, { headers: { Authorization: `Bearer ${TOKEN}` } })).json();
  assert.equal(st.scJobs, 1);
  const anon = await (await fetch(`${base}/v1/status`)).json();
  assert.equal(anon.scJobs, undefined);
  assert.equal((await post('/v1/sc-take', {}, null)).status, 401);
  const t1 = await (await post('/v1/sc-take', {})).json();
  assert.equal(t1.jobs.length, 1);
  assert.equal(t1.jobs[0].action, 'like');
  const t2 = await (await post('/v1/sc-take', {})).json();
  assert.equal(t2.jobs.length, 0);
  assert.equal((await post('/v1/sc-done', { id: 'not-hex', status: 200 })).status, 400);
  assert.equal((await post('/v1/sc-done', { id: 'ab'.repeat(12), status: 200, text: '{}' })).status, 200);
  assert.deepEqual(answers['ab'.repeat(12)], { status: 200, text: '{}', error: null });
});
