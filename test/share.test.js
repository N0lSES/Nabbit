const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const S = require('../lib/social/share');

test('share links: create, expire, revoke, tidy', () => {
  const now = 1_000_000;
  let { list, share } = S.create([], 'C:\\Videos\\clip.mp4', { hours: 1, now });
  assert.match(share.token, /^[A-Za-z0-9_-]{22}$/);
  assert.strictEqual(share.title, 'clip');
  assert.strictEqual(share.expires, now + 3600e3);
  ({ list } = S.create(list, 'C:\\Videos\\b.webm', { hours: 0, now, title: 'B' }));
  assert.strictEqual(list.length, 2);
  assert.strictEqual(S.find(list, share.token, now + 10).path, 'C:\\Videos\\clip.mp4');
  assert.strictEqual(S.find(list, share.token, now + 3600e3), null, 'ended');
  assert.strictEqual(S.normalize(list, now + 3600e3 + 1).length, 1);
  assert.strictEqual(S.revoke(list, list[0].token, now).length, 1);
  assert.deepStrictEqual(S.normalize([{ token: '../../x', path: 'a' }, null, { token: 'a'.repeat(22) }]), []);
  assert.notStrictEqual(S.newToken(), S.newToken());
});

test('share links: ranges', () => {
  assert.strictEqual(S.parseRange(undefined, 100), null);
  assert.deepStrictEqual(S.parseRange('bytes=0-', 100), { start: 0, end: 99 });
  assert.deepStrictEqual(S.parseRange('bytes=10-19', 100), { start: 10, end: 19 });
  assert.deepStrictEqual(S.parseRange('bytes=-10', 100), { start: 90, end: 99 });
  assert.deepStrictEqual(S.parseRange('bytes=90-500', 100), { start: 90, end: 99 });
  assert.strictEqual(S.parseRange('bytes=100-', 100), 'bad');
  assert.strictEqual(S.parseRange('bytes=5-2', 100), 'bad');
  assert.strictEqual(S.parseRange('items=0-1', 100), 'bad');
});

test('share links: the page has the embed tags and escapes the title', () => {
  const html = S.page({ token: 'A'.repeat(22), path: 'x.mp4', title: '<b>"Hi"</b>', width: 1920, height: 1080 }, 'https://pc.tail.ts.net/nabbit');
  assert.match(html, /<meta property="og:type" content="video.other">/);
  assert.match(html, /og:video" content="https:\/\/pc.tail.ts.net\/nabbit\/v\/A{22}\/video.mp4"/);
  assert.match(html, /og:image" content="https:\/\/pc.tail.ts.net\/nabbit\/v\/A{22}\/thumb.jpg"/);
  assert.match(html, /og:video:type" content="video\/mp4"/);
  assert.match(html, /og:video:width" content="1920"/);
  assert.ok(!html.includes('<b>"Hi"</b>') && html.includes('&lt;b&gt;&quot;Hi&quot;&lt;/b&gt;'));
  assert.ok(S.embeds('a.MP4') && S.embeds('a.webm') && !S.embeds('a.mkv'));
});

test('share links: tailscale status and the enable address', () => {
  assert.deepStrictEqual(S.tailscaleState('{"BackendState":"Running","Self":{"DNSName":"pc.tail1234.ts.net."}}'), { state: 'Running', host: 'pc.tail1234.ts.net' });
  assert.strictEqual(S.tailscaleState('nope').state, 'error');
  assert.strictEqual(S.enableUrl('Funnel is not enabled on your tailnet.\nTo enable, visit:\n\n         https://login.tailscale.com/f/funnel?node=abc123\n'), 'https://login.tailscale.com/f/funnel?node=abc123');
  assert.strictEqual(S.enableUrl('all good'), '');
});

test('share links: the server serves only listed links, with ranges', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nabbit-share-'));
  const file = path.join(dir, 'clip.mp4');
  fs.writeFileSync(file, Buffer.from(Array.from({ length: 1000 }, (_, i) => i % 256)));
  const thumb = path.join(dir, 't.jpg');
  fs.writeFileSync(thumb, 'JPEG');
  fs.writeFileSync(path.join(dir, 'secret.txt'), 'secret');
  let { list, share } = S.create([], file, { hours: 1 });
  const views = [];
  let base = 'https://pc.tail.ts.net/nabbit';
  const srv = http.createServer(S.handler({ getList: () => list, base: () => base, fs, thumb: async () => thumb, onView: (t) => views.push(t), prefix: '/nabbit' }));
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;
  const get = (p, headers = {}, method = 'GET') => new Promise((resolve, reject) => {
    const q = http.request({ host: '127.0.0.1', port, path: p, headers, method }, (res) => { const c = []; res.on('data', (d) => c.push(d)); res.on('end', () => resolve({ code: res.statusCode, h: res.headers, body: Buffer.concat(c) })); });
    q.on('error', reject);
    q.end();
  });
  try {
    const t = share.token;
    let r = await get(`/nabbit/v/${t}`);
    assert.strictEqual(r.code, 200);
    assert.match(r.body.toString(), /og:video/);
    assert.deepStrictEqual(views, [t]);
    r = await get(`/v/${t}`); // without the mount too
    assert.strictEqual(r.code, 200);
    r = await get(`/nabbit/v/${t}/video.mp4`);
    assert.strictEqual(r.code, 200);
    assert.strictEqual(r.body.length, 1000);
    assert.strictEqual(r.h['accept-ranges'], 'bytes');
    assert.strictEqual(r.h['content-type'], 'video/mp4');
    r = await get(`/nabbit/v/${t}/video.mp4`, { Range: 'bytes=10-19' });
    assert.strictEqual(r.code, 206);
    assert.strictEqual(r.h['content-range'], 'bytes 10-19/1000');
    assert.deepStrictEqual([...r.body], [10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);
    r = await get(`/nabbit/v/${t}/video.mp4`, { Range: 'bytes=5000-' });
    assert.strictEqual(r.code, 416);
    r = await get(`/nabbit/v/${t}/video.mp4`, {}, 'HEAD');
    assert.strictEqual(r.code, 200);
    assert.strictEqual(r.h['content-length'], '1000');
    r = await get(`/nabbit/v/${t}/thumb.jpg`);
    assert.strictEqual(r.body.toString(), 'JPEG');
    // Anything else: not served.
    for (const p of [`/nabbit/v/${t}/video.mkv`, `/nabbit/v/${t}/../secret.txt`, '/nabbit/secret.txt', '/', `/nabbit/v/${'B'.repeat(22)}`, '/nabbit/v/..%2F..%2Fsecret.txt', `/nabbit/v/${t}/%2e%2e/secret.txt`]) {
      r = await get(p);
      assert.ok(r.code === 404 || r.code === 400, `${p} → ${r.code}`);
      assert.ok(!r.body.toString().includes('secret'), p);
    }
    r = await get(`/nabbit/v/${t}`, {}, 'POST');
    assert.strictEqual(r.code, 405);
    // Taken back, or the file gone.
    list = S.revoke(list, t);
    assert.strictEqual((await get(`/nabbit/v/${t}/video.mp4`)).code, 404);
    ({ list, share } = S.create(list, path.join(dir, 'gone.mp4'), { hours: 1 }));
    assert.strictEqual((await get(`/nabbit/v/${share.token}`)).code, 410);
    // Sharing off: the page says so.
    ({ list, share } = S.create(list, file, { hours: 1 }));
    base = '';
    assert.strictEqual((await get(`/nabbit/v/${share.token}`)).code, 503);
  } finally {
    srv.close();
    for (const f of ['clip.mp4', 't.jpg', 'secret.txt']) fs.unlinkSync(path.join(dir, f));
    fs.rmdirSync(dir);
  }
});

test('share links: what needs fixing to play in Discord', () => {
  const t = (v, ...a) => ({ tracks: [...(v ? [{ type: 'video', codec: v }] : []), ...a.map((c) => ({ type: 'audio', codec: c }))] });
  assert.strictEqual(S.discordFix('a.mp4', t('H.264', 'AAC')), 'ok');
  assert.strictEqual(S.discordFix('a.mov', t('H.264')), 'ok');
  assert.strictEqual(S.discordFix('a.webm', t('VP9', 'OPUS')), 'ok');
  assert.strictEqual(S.discordFix('a.mkv', t('H.264', 'AAC')), 'remux');
  assert.strictEqual(S.discordFix('a.mkv', t('H.264', 'OPUS')), 'audio');
  assert.strictEqual(S.discordFix('a.mp4', t('H.264', 'AC3')), 'audio');
  assert.strictEqual(S.discordFix('a.mp4', t('H.265', 'AAC')), 'encode');
  assert.strictEqual(S.discordFix('a.avi', t('MPEG4', 'MP3')), 'encode');
  assert.strictEqual(S.discordFix('a.webm', t('VP9', 'AAC')), 'encode');
  assert.strictEqual(S.discordFix('a.mp3', { tracks: [{ type: 'video', codec: 'MJPEG', cover: true }, { type: 'audio', codec: 'MP3' }] }), 'skip');
  assert.deepStrictEqual(S.fixArgs('remux').slice(-6), ['-c', 'copy', '-movflags', '+faststart', '-f', 'mp4']);
  assert.ok(S.fixArgs('encode').includes('libx264'));
  // A Discord copy keeps the original's name.
  const { share } = S.create([], 'C:\\ud\\share-files\\x.mp4', { source: 'C:\\Videos\\My clip.mkv' });
  assert.ok(share.fixed && share.title === 'My clip');
});

test('share links: an MP4 with its index at the end gets a copy with it first', () => {
  const box = (type, len) => { const b = Buffer.alloc(len); b.writeUInt32BE(len, 0); b.write(type, 4, 'latin1'); return b; };
  const late = Buffer.concat([box('ftyp', 24), box('mdat', 1000), box('moov', 200)]);
  const early = Buffer.concat([box('ftyp', 24), box('moov', 200), box('mdat', 1000)]);
  const reader = (b) => (o, n) => b.subarray(o, o + n);
  assert.strictEqual(S.moovAfterData(reader(late), late.length), true);
  assert.strictEqual(S.moovAfterData(reader(early), early.length), false);
  // 64-bit box size.
  const big = Buffer.alloc(16); big.writeUInt32BE(1, 0); big.write('mdat', 4, 'latin1'); big.writeBigUInt64BE(16n + 50n, 8);
  const b64 = Buffer.concat([box('ftyp', 24), big, Buffer.alloc(50), box('moov', 100)]);
  assert.strictEqual(S.moovAfterData(reader(b64), b64.length), true);
  const t = { tracks: [{ type: 'video', codec: 'H.264' }, { type: 'audio', codec: 'AAC' }] };
  assert.strictEqual(S.discordFix('a.mp4', t, { moovLate: true }), 'remux');
  assert.strictEqual(S.discordFix('a.mp4', t, { moovLate: false }), 'ok');
});

test('share links: a lighter copy for Discord, sized to the upload', () => {
  assert.strictEqual(S.embedTarget(), 4e6); // 1 MB/s × 4 s
  assert.strictEqual(S.embedTarget(200e3), 2.5e6); // never under 2.5 MB
  assert.strictEqual(S.embedTarget(50e6), 40e6); // never over 40 MB
  const p = S.embedPlan(60, 20e6, 1080); // a minute in 20 MB: about 2.4 Mbps
  assert.ok(p.vKbps > 2000 && p.vKbps < 2500 && p.height === 720 && p.aKbps === 96 && !p.mono);
  const long = S.embedPlan(600, 10e6, 1080); // ten minutes in 10 MB
  assert.ok(long.height <= 240 && long.mono);
  assert.strictEqual(S.embedPlan(7200, 6e6, 1080), null); // two hours in 6 MB: can't
  assert.strictEqual(S.embedPlan(10, 45e6, 480).height, 480); // never above the source
  // Every plan fits its target with audio, at 92 %.
  for (const [d, t] of [[30, 6e6], [300, 6e6], [1200, 45e6], [45, 3e6]]) { const q = S.embedPlan(d, t, 1080); assert.ok(((q.vKbps + q.aKbps) * 1000 * d) / 8 <= t); }
  // Came out too big: the next try scales the video bitrate down.
  const r = S.embedRetry({ vKbps: 1000, aKbps: 64, height: 360 }, 12e6, 10e6);
  assert.ok(r.vKbps <= 800 && r.vKbps > 700);
  assert.strictEqual(S.embedRetry({ vKbps: 50, aKbps: 24 }, 20e6, 3e6), null);
  const a1 = S.fixArgs('embed', { ...p, pass: 1, log: 'L' }), a2 = S.fixArgs('embed', { ...p, pass: 2, log: 'L' });
  assert.ok(a1.includes('-an') && a1.join(' ').includes('-pass 1') && a1[a1.length - 1] === 'null');
  assert.ok(a2.join(' ').includes('-pass 2') && a2.includes('+faststart'));
  assert.ok(S.isDiscordBot('Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)') && !S.isDiscordBot('Firefox'));
});

test('share links: Discord gets the lighter copy, browsers the original', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nabbit-embed-'));
  const full = path.join(dir, 'full.mp4'), light = path.join(dir, 'light.mp4');
  fs.writeFileSync(full, Buffer.alloc(5000, 1));
  fs.writeFileSync(light, Buffer.alloc(700, 2));
  let { list, share } = S.create([], full, { hours: 1 });
  list[0].embed = light;
  const srv = http.createServer(S.handler({ getList: () => list, base: () => 'https://x', fs }));
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const get = (ua) => new Promise((resolve) => http.get({ host: '127.0.0.1', port: srv.address().port, path: `/v/${share.token}/video.mp4`, headers: { 'User-Agent': ua } }, (res) => { const c = []; res.on('data', (d) => c.push(d)); res.on('end', () => resolve(Buffer.concat(c))); }));
  try {
    assert.strictEqual((await get('Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)')).length, 700);
    assert.strictEqual((await get('Mozilla/5.0 Firefox/159.0')).length, 5000);
  } finally { srv.close(); fs.unlinkSync(full); fs.unlinkSync(light); fs.rmdirSync(dir); }
});

test('share links: the clean link goes straight to the video', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nabbit-clean-'));
  const full = path.join(dir, 'full.mp4'), light = path.join(dir, 'light.mp4');
  fs.writeFileSync(full, Buffer.alloc(5000, 1));
  fs.writeFileSync(light, Buffer.alloc(700, 2));
  let { list, share } = S.create([], full, { hours: 1 });
  assert.strictEqual(S.linkOf(share, 'https://x/nabbit'), `https://x/nabbit/v/${share.token}.mp4`);
  assert.strictEqual(S.linkOf(share, 'https://x/nabbit', 'page'), `https://x/nabbit/v/${share.token}`);
  const views = [];
  const srv = http.createServer(S.handler({ getList: () => list, base: () => 'https://x', fs, onView: (t) => views.push(t) }));
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const get = (p, ua = 'Firefox') => new Promise((resolve) => http.get({ host: '127.0.0.1', port: srv.address().port, path: p, headers: { 'User-Agent': ua } }, (res) => { const c = []; res.on('data', (d) => c.push(d)); res.on('end', () => resolve({ code: res.statusCode, type: res.headers['content-type'], n: Buffer.concat(c).length })); }));
  try {
    let r = await get(`/v/${share.token}.mp4`);
    assert.deepStrictEqual([r.code, r.type, r.n], [200, 'video/mp4', 5000]);
    assert.deepStrictEqual(views, [share.token]);
    list[0].embed = light; // with a lighter copy: Discordbot gets it, a browser the original
    assert.strictEqual((await get(`/v/${share.token}.mp4`, 'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)')).n, 700);
    assert.strictEqual((await get(`/v/${share.token}.mp4`)).n, 5000);
    assert.strictEqual((await get(`/v/${share.token}/video.mp4`)).n, 5000); // the page's player: the original
    assert.strictEqual((await get(`/v/${share.token}.mkv`)).code, 404);
  } finally { srv.close(); fs.unlinkSync(full); fs.unlinkSync(light); fs.rmdirSync(dir); }
});

test('Discord: Discordbot gets the quick copy, its media proxy the original or the player copy, others the original', () => {
  const S = require('../lib/social/share');
  const sizes = { '/o.mp4': 50e6, '/big.mp4': 300e6, '/e.mp4': 4e6, '/p.mp4': 74e6 };
  const sizeOf = (p) => sizes[p] || 0;
  const bot = 'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)';
  const proxy = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.10; rv:38.0) Gecko/20100101 Firefox/38.0';
  const ff = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:161.0) Gecko/20100101 Firefox/161.0';
  assert.equal(S.pickFile({ path: '/o.mp4', embed: '/e.mp4' }, bot, sizeOf), '/e.mp4');
  assert.equal(S.pickFile({ path: '/o.mp4', embed: '/e.mp4' }, proxy, sizeOf), '/o.mp4');
  assert.equal(S.pickFile({ path: '/o.mp4', embed: '/e.mp4' }, ff, sizeOf), '/o.mp4');
  assert.equal(S.pickFile({ path: '/big.mp4', embed: '/e.mp4', player: '/p.mp4' }, proxy, sizeOf), '/p.mp4');
  assert.equal(S.pickFile({ path: '/big.mp4', embed: '/e.mp4' }, proxy, sizeOf), '/e.mp4');
  assert.equal(S.pickFile({ path: '/big.mp4', embed: '/gone.mp4' }, bot, sizeOf), '/big.mp4');
  assert.equal(S.slowSpeed([3.8e6, 1.2e6, 2.1e6, 1.8e6]), 1.8e6);
  assert.equal(S.slowSpeed([2e6]), 2e6);
  assert.equal(S.embedTarget(1.2e6), 4.8e6);
});
