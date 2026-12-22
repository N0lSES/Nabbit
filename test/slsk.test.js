// Soulseek client against a fake server and fake users on localhost: login, search results (direct and
// through the server), a queued download over a direct file connection and one through the server.
const test = require('node:test');
const assert = require('node:assert');
const net = require('net');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const S = require('../lib/services/slsk');
const { Writer, Reader, frame32, frame8, takeFrame } = S;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Collect frames from a socket into a queue you can await.
function frames(sock, codeSize) {
  let buf = Buffer.alloc(0);
  const q = [];
  const waiters = [];
  sock.on('data', (c) => {
    buf = Buffer.concat([buf, c]);
    for (let f; (f = takeFrame(buf, codeSize));) {
      buf = f.rest;
      const item = { code: f.code, body: f.body };
      const w = waiters.findIndex((x) => x.code == null || x.code === item.code);
      if (w >= 0) waiters.splice(w, 1)[0].resolve(item); else q.push(item);
    }
  });
  return { next(code) { const i = q.findIndex((x) => code == null || x.code === code); if (i >= 0) return Promise.resolve(q.splice(i, 1)[0]); return new Promise((resolve) => waiters.push({ code, resolve })); }, rest: () => buf };
}
const listen = (handler) => new Promise((r) => { const srv = net.createServer(handler); srv.listen(0, '127.0.0.1', () => r(srv)); });
const connect = (port) => new Promise((r, j) => { const s = net.connect(port, '127.0.0.1', () => r(s)); s.on('error', j); });
const searchResponse = (user, token, files) => {
  const w = new Writer().str(user).u32(token).u32(files.length);
  for (const f of files) {
    w.u8(1).str(f.file).u64(f.size).str('');
    const attrs = Object.entries(f.attrs || {});
    w.u32(attrs.length);
    for (const [k, v] of attrs) w.u32(Number(k)).u32(v);
  }
  w.bool(true).u32(5_000_000).u32(0).u32(0).u32(0);
  return frame32(9, zlib.deflateSync(w.buf()));
};

test('packing: strings, ints, IP addresses and frames round-trip', () => {
  const b = new Writer().u32(7).str('héllo').u64(2 ** 40 + 5).bool(true).buf();
  const r = new Reader(b);
  assert.deepStrictEqual([r.u32(), r.str(), r.u64(), r.bool()], [7, 'héllo', 2 ** 40 + 5, true]);
  assert.strictEqual(S.ipOf(S.ipNum('192.168.1.20')), '192.168.1.20');
  const f = takeFrame(Buffer.concat([frame32(26, Buffer.from('ab')), Buffer.from([9])]), 4);
  assert.strictEqual(f.code, 26); assert.strictEqual(f.body.toString(), 'ab'); assert.strictEqual(f.rest.length, 1);
  const login = S.msg.login('me', 'pw');
  assert.strictEqual(login.readUInt32LE(0), login.length - 4);
});

test('grouping ranks lossless albums first', () => {
  const groups = [
    ...S.groupResponse({ user: 'a', files: [{ file: '@@m\\X\\Alb\\01 a.mp3', size: 5e6, ext: 'mp3', bitrate: 320 }, { file: '@@m\\X\\Alb\\cover.jpg', size: 1, ext: 'jpg' }], slotFree: true, speed: 1e6, queue: 0 }),
    ...S.groupResponse({ user: 'b', files: [{ file: '@@m\\X\\Alb [FLAC]\\01 a.flac', size: 3e7, ext: 'flac', bitDepth: 24, sampleRate: 96000 }], slotFree: false, speed: 1e5, queue: 3 }),
  ].sort((x, y) => S.folderScore(y) - S.folderScore(x));
  assert.strictEqual(groups[0].user, 'b');
  assert.strictEqual(groups[0].name, 'Alb [FLAC]');
  assert.strictEqual(groups[1].files.length, 1); // the cover isn't audio
});

test('login, search results, and downloads (direct and through the server)', { timeout: 20000 }, async (t) => {
  const log = (...a) => process.env.SLSK_DEBUG && console.log(...a);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'slsk-'));
  const data = crypto.randomBytes(300_000);
  const FILE = '@@music\\Artist\\Album\\01 Track.flac';
  let client;
  let serverSock;
  const users = {}; // name → listening port
  const srv = await listen((s) => {
    serverSock = s;
    const f = frames(s, 4);
    (async () => {
      const login = new Reader((await f.next(1)).body);
      assert.strictEqual(login.str(), 'me');
      s.write(frame32(1, new Writer().bool(true).str('hi').u32(S.ipNum('127.0.0.1')).str('x').bool(false).buf()));
      for (;;) {
        const m = await f.next();
        const r = new Reader(m.body);
        if (m.code === 3) { const u = r.str(); s.write(frame32(3, new Writer().str(u).u32(S.ipNum('127.0.0.1')).u32(users[u] || 0).u32(0).raw(Buffer.alloc(2)).buf())); }
        if (m.code === 26) serverSock.emit('search', r.u32(), r.str());
      }
    })().catch(() => {});
  });
  t.after(() => { client && client.close(); srv.close(); });

  client = new S.SlskClient({ username: 'me', password: 'pw', port: 0, server: { host: '127.0.0.1', port: srv.address().port } });
  const info = await client.connect();
  log('const info = await client.conn');
  assert.strictEqual(info.ip, '127.0.0.1');

  // Search: alice connects to us directly; bob can't be reached by peers, so the server asks us to connect to him.
  const bobSrv = await listen((s) => {
    const f = frames(s, 1);
    f.next(0).then((m) => { s.write(searchResponse('bob', bobSrv.token, [{ file: '@@b\\Album\\01 Track.mp3', size: 9e6, attrs: { 0: 320 } }])); void m; });
  });
  const results = [];
  client.on('results', (r) => results.push(r));
  const token = await client.search('artist album');
  log('const token = await client.sea');
  const a = await connect(client.port);
  a.write(Buffer.concat([S.msg.peerInit('alice', 'P'), searchResponse('alice', token, [{ file: FILE, size: data.length, attrs: { 4: 44100, 5: 16 } }])]));
  bobSrv.token = token;
  serverSock.write(frame32(18, new Writer().str('bob').str('P').u32(S.ipNum('127.0.0.1')).u32(bobSrv.address().port).u32(4242).bool(false).u32(0).u32(0).buf()));
  for (let i = 0; i < 50 && results.length < 2; i++) await sleep(20);
  assert.deepStrictEqual(results.map((r) => r.user).sort(), ['alice', 'bob']);
  const alice = results.find((r) => r.user === 'alice');
  assert.strictEqual(alice.files[0].bitDepth, 16);
  log('assert.strictEqual(alice.files');
  a.destroy();
  await sleep(100); // let the client see alice's search connection close
  bobSrv.close();

  // Download 1: alice is reachable; she connects back to us for the file and drops once halfway (resume).
  let drops = 0;
  const aliceSrv = await listen((s) => {
    let buf = Buffer.alloc(0);
    let inited = false;
    s.on('data', async (c) => {
      buf = Buffer.concat([buf, c]);
      if (!inited) { const fr = takeFrame(buf, 1); if (!fr) return; inited = true; buf = fr.rest; }
      for (let fr; (fr = takeFrame(buf, 4));) {
        buf = fr.rest;
        log('alice got', fr.code);
        if (fr.code !== 43) continue;
        const file = new Reader(fr.body).str();
        const sendFile = async (start) => {
          s.write(frame32(40, new Writer().u32(1).u32(77).str(file).u64(data.length).buf()));
          await sleep(50);
          const fsock = await connect(client.port);
          fsock.write(Buffer.concat([S.msg.peerInit('alice', 'F'), Buffer.from([77, 0, 0, 0])]));
          const off = await new Promise((r) => fsock.once('data', (b) => r(Number(b.readBigUInt64LE(0)))));
          assert.strictEqual(off, start);
          if (!drops) { drops++; fsock.write(data.subarray(off, 150_000)); await sleep(50); fsock.destroy(); await sleep(100); return sendFile(150_000); }
          fsock.end(data.subarray(off));
        };
        sendFile(0);
      }
    });
  });
  users.alice = aliceSrv.address().port;
  const dest = path.join(tmp, '01 Track.flac');
  const states = [];
  const d = client.download('alice', FILE, data.length, dest, (u) => { states.push(u.state); if (u.text) log('alice:', u.state, u.text); });
  assert.strictEqual(await d.promise, dest);
  log('assert.strictEqual(await d.pro');
  assert.ok(fs.readFileSync(dest).equals(data));
  assert.ok(states.includes('queued') && states.includes('downloading'));
  aliceSrv.close();

  // Download 2: carol queues through the server (we can't reach her directly), and sends the file by
  // asking the server to have us connect to her for an 'F' connection.
  const FILE2 = '@@c\\Album\\02 Other.flac';
  const carolFile = await listen((fs2) => {
    // PierceFireWall (9 bytes), then the offset we send after the token.
    let got = Buffer.alloc(0);
    fs2.on('data', (c) => {
      got = Buffer.concat([got, c]);
      if (got.length === 9) fs2.write(Buffer.from([88, 0, 0, 0]));
      if (got.length === 17) fs2.end(data.subarray(Number(got.readBigUInt64LE(9)), 1000));
    });
  });
  users.carol = 0; // not directly reachable
  const carolP = await connect(client.port);
  const dl2 = client.download('carol', FILE2, 1000, path.join(tmp, 'o.flac'), () => {});
  // Our ConnectToPeer(P) asks the server to have carol connect to us; she does, piercing with its token.
  for (let i = 0; i < 50 && !client.pierceWait.size; i++) await sleep(20);
  const [ptoken] = [...client.pierceWait.keys()];
  carolP.write(S.msg.pierceFireWall(ptoken));
  const cf = frames(carolP, 4);
  const qu = await cf.next(43);
  log('const qu = await cf.next(43);');
  assert.strictEqual(new Reader(qu.body).str(), FILE2);
  carolP.write(frame32(40, new Writer().u32(1).u32(88).str(FILE2).u64(1000).buf()));
  const resp = new Reader((await cf.next(41)).body);
  assert.deepStrictEqual([resp.u32(), resp.bool()], [88, true]);
  serverSock.write(frame32(18, new Writer().str('carol').str('F').u32(S.ipNum('127.0.0.1')).u32(carolFile.address().port).u32(99).bool(false).u32(0).u32(0).buf()));
  await dl2.promise;
  log('await dl2.promise;');
  assert.ok(fs.readFileSync(path.join(tmp, 'o.flac')).equals(data.subarray(0, 1000)));
  carolP.destroy();
  carolFile.close();
});
const crypto = require('crypto');
