const test = require('node:test');
const assert = require('node:assert');
const zlib = require('zlib');
const path = require('path');
const { pathToFileURL } = require('url');

const load = () => import(pathToFileURL(path.join(__dirname, '..', 'workers', 'nabbit-look', 'worker.js')).href);
const kv = () => { const m = new Map(); return { m, get: async (k) => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, v); } }; };
const grid = (w, h, f) => { const px = Buffer.alloc(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px[y * w + x] = f(x, y); return px.toString('base64'); };

test('look server: a look is kept once, under a name from its contents, and drawn as a PNG', async () => {
  const W = (await load()).default;
  const env = { LOOKS: kv() };
  const look = { w: 40, h: 40, pal: ['#FF2A1F', '#1b1820'], px: grid(40, 40, (x, y) => (x > 10 && x < 30 && y > 5 && y < 35 ? (x === 11 ? 2 : 1) : 0)) };
  const post = () => W.fetch(new Request('https://look.example/n', { method: 'POST', body: JSON.stringify(look), headers: { 'content-type': 'application/json' } }), env);
  const a = await (await post()).json(), b = await (await post()).json();
  assert.match(a.url, /^https:\/\/look\.example\/n\/[0-9a-f]{20}\.png$/);
  assert.equal(a.url, b.url);
  assert.equal(env.LOOKS.m.size, 1);
  const r = await W.fetch(new Request(a.url), env);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'image/png');
  const png = Buffer.from(await r.arrayBuffer());
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.equal(png.readUInt32BE(16), 512); assert.equal(png.readUInt32BE(20), 512);
  // Decode: the middle is his colour, the corner the dark square.
  const idat = png.subarray(png.indexOf('IDAT') + 4, png.indexOf('IEND') - 8);
  const raw = zlib.inflateSync(idat), row = 1 + 512 * 3;
  const at = (x, y) => [...raw.subarray(y * row + 1 + x * 3, y * row + 4 + x * 3)];
  assert.deepEqual(at(256, 256), [0xff, 0x2a, 0x1f]);
  assert.deepEqual(at(2, 2), [0x14, 0x12, 0x18]);
  // A different look: another name.
  look.pal[0] = '#3d8bff';
  const c = await (await post()).json();
  assert.notEqual(c.url, a.url);
});

test('look server: anything but a small pixel look is turned away', async () => {
  const W = (await load()).default;
  const env = { LOOKS: kv() };
  const send = (o) => W.fetch(new Request('https://look.example/n', { method: 'POST', body: JSON.stringify(o) }), env);
  assert.equal((await send({ w: 400, h: 400, pal: ['#000000'], px: '' })).status, 400);
  assert.equal((await send({ w: 40, h: 40, pal: Array(17).fill('#000000'), px: grid(40, 40, () => 1) })).status, 400);
  assert.equal((await send({ w: 40, h: 40, pal: ['#000000'], px: grid(40, 40, () => 2) })).status, 400); // a colour it hasn't got
  assert.equal((await send({ w: 40, h: 40, pal: ['#000000'], px: grid(40, 40, () => 0) })).status, 400); // empty
  assert.equal((await send('nope')).status, 400);
  assert.equal(env.LOOKS.m.size, 0);
  assert.equal((await W.fetch(new Request('https://look.example/n/0123456789abcdef0123.png'), env)).status, 404);
  assert.equal((await W.fetch(new Request('https://look.example/etc/passwd'), env)).status, 404);
});
