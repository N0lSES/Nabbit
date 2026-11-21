const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const S = require('../streamer');

// A fake site: serves `data` with Range support, counts requests, can expire once (403).
function fakeSite(data, { expireOnce = false } = {}) {
  const site = { hits: 0, expired: !expireOnce };
  site.fetch = async (url, { headers = {} } = {}) => {
    site.hits++;
    if (!site.expired && url.endsWith('old')) { site.expired = true; return new Response('gone', { status: 403 }); }
    const r = S.parseRange(headers.Range, data.length);
    if (r) return new Response(data.subarray(r.start, r.end + 1), { status: 206, headers: { 'content-type': 'audio/mp4', 'content-length': String(r.end - r.start + 1), 'content-range': `bytes ${r.start}-${r.end}/${data.length}`, 'accept-ranges': 'bytes' } });
    return new Response(data, { status: 200, headers: { 'content-type': 'audio/mp4', 'content-length': String(data.length) } });
  };
  return site;
}
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nabbit-stream-'));
const waitFor = async (fn, ms = 4000) => { const t = Date.now(); while (!fn()) { if (Date.now() - t > ms) throw new Error('timeout'); await new Promise((r) => setTimeout(r, 20)); } };

test('ranges', () => {
  assert.deepEqual(S.parseRange('bytes=0-', 10), { start: 0, end: 9 });
  assert.deepEqual(S.parseRange('bytes=2-4', 10), { start: 2, end: 4 });
  assert.deepEqual(S.parseRange('bytes=-3', 10), { start: 7, end: 9 });
  assert.equal(S.parseRange('bytes=20-', 10), false);
  assert.equal(S.parseRange(undefined, 10), null);
  assert.deepEqual(S.hlsOutput('opus'), { ext: 'ogg', format: 'ogg' });
  assert.equal(S.hlsOutput('mp4a.40.2').ext, 'aac');
  assert.ok(S.SELECTORS.normal.includes('[format_id!=download]'));
  assert.equal(S.hlsOutput('mp3').ext, 'mp3');
  assert.notEqual(S.keyOf('https://a', 'low'), S.keyOf('https://a', 'high'));
});

test('passes the stream through (with seeking), saves it to the cache, then plays from disk', async () => {
  const data = Buffer.alloc(300000, 7); data[12345] = 42;
  const site = fakeSite(data);
  const dir = tmp();
  let resolves = 0;
  const cached = [];
  const st = S.createStreamer({ cacheDir: dir, ffmpeg: 'ffmpeg', fetch: site.fetch, onCached: (k) => cached.push(k),
    resolve: async () => { resolves++; return { url: 'https://cdn/x', headers: { 'User-Agent': 'UA' }, protocol: 'https', ext: 'm4a', meta: { title: 'One' } }; } });
  const a = await st.open('https://music.youtube.com/watch?v=abcdefghijk', 'normal');
  assert.equal(a.cached, false);
  assert.equal(a.meta.title, 'One');
  // A seek: a range request is passed through.
  const r = await fetch(a.src, { headers: { Range: 'bytes=12345-12345' } });
  assert.equal(r.status, 206);
  assert.equal((await r.arrayBuffer()).byteLength, 1);
  await waitFor(() => cached.length === 1);
  const files = fs.readdirSync(dir);
  assert.deepEqual(files, [`${a.key}.m4a`]);
  assert.equal(fs.statSync(path.join(dir, files[0])).size, data.length);
  // Second time: from the cache, no lookup, no site request.
  const hits = site.hits;
  const b = await st.open('https://music.youtube.com/watch?v=abcdefghijk', 'normal');
  assert.equal(b.cached, true);
  assert.equal(resolves, 1);
  const whole = Buffer.from(await (await fetch(b.src)).arrayBuffer());
  assert.equal(whole.length, data.length);
  assert.equal(whole[12345], 42);
  const part = await fetch(b.src, { headers: { Range: 'bytes=12345-12346' } });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get('content-range'), `bytes 12345-12346/${data.length}`);
  assert.equal(site.hits, hits);
  // Wrong host / unknown track / other methods are refused.
  assert.equal((await fetch(b.src.replace(/s\/\w+$/, 's/' + '0'.repeat(24)))).status, 404);
  assert.equal((await fetch(b.src, { method: 'POST' })).status, 403);
  st.close();
});

test('an expired address is looked up again', async () => {
  const data = Buffer.alloc(1000, 1);
  const site = fakeSite(data, { expireOnce: true });
  const dir = tmp();
  let n = 0;
  const st = S.createStreamer({ cacheDir: dir, ffmpeg: 'ffmpeg', fetch: site.fetch, limitBytes: () => 1e9,
    resolve: async () => ({ url: n++ ? 'https://cdn/new' : 'https://cdn/old', headers: {}, protocol: 'https', ext: 'webm' }) });
  const a = await st.open('https://soundcloud.com/a/b', 'high');
  await waitFor(() => fs.readdirSync(dir).some((f) => f.endsWith('.webm')));
  assert.ok(n >= 2);
  st.close();
});

test('the cache keeps to its limit, oldest first', async () => {
  const dir = tmp();
  const st = S.createStreamer({ cacheDir: dir, ffmpeg: 'ffmpeg', fetch: async () => new Response(''), limitBytes: () => 2500, resolve: async () => ({}) });
  for (const [i, name] of ['a', 'b', 'c'].entries()) {
    const f = path.join(dir, `${name.repeat(24)}.m4a`);
    fs.writeFileSync(f, Buffer.alloc(1000));
    fs.utimesSync(f, new Date(1e12 + i * 1000), new Date(1e12 + i * 1000));
  }
  st.prune();
  assert.deepEqual(fs.readdirSync(dir).sort(), ['b'.repeat(24) + '.m4a', 'c'.repeat(24) + '.m4a']);
  assert.equal(st.info().files, 2);
  st.clear();
  assert.equal(st.info().files, 0);
  st.close();
});

test('segmented (HLS) streams play as they arrive, are cached, and fall back to MP3', async (t) => {
  try { execFileSync('ffmpeg', ['-version']); } catch { return t.skip('no ffmpeg'); }
  const dir = tmp();
  const src = tmp();
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3', '-c:a', 'libmp3lame', '-b:a', '64k',
    '-f', 'hls', '-hls_time', '1', '-hls_list_size', '0', path.join(src, 'list.m3u8')]);
  const st = S.createStreamer({ cacheDir: dir, ffmpeg: 'ffmpeg', fetch: async () => { throw new Error('no fetch for HLS'); },
    resolve: async () => ({ url: path.join(src, 'list.m3u8'), headers: {}, protocol: 'm3u8_native', ext: 'mp3', acodec: 'mp3' }) });
  const a = await st.open('https://soundcloud.com/a/song', 'normal');
  assert.equal(a.segmented, true);
  const r = await fetch(a.src);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'audio/mpeg');
  assert.ok((await r.arrayBuffer()).byteLength > 10000);
  await waitFor(() => fs.readdirSync(dir).includes(`${a.key}.mp3`));
  // Played again: from the cache, with ranges.
  const b = await st.open('https://soundcloud.com/a/song', 'normal');
  assert.equal(b.cached, true);
  assert.equal((await fetch(b.src, { headers: { Range: 'bytes=0-99' } })).status, 206);
  // A stream that can't be copied as it is (labelled Opus, really MP3): converted to MP3 instead.
  const st2 = S.createStreamer({ cacheDir: tmp(), ffmpeg: 'ffmpeg', fetch: async () => { throw new Error('no'); },
    resolve: async () => ({ url: path.join(src, 'list.m3u8'), headers: {}, protocol: 'm3u8_native', ext: 'opus', acodec: 'opus', abr: 64 }) });
  const c = await st2.open('https://soundcloud.com/a/other', 'normal');
  const rc = await fetch(c.src);
  assert.ok((await rc.arrayBuffer()).byteLength > 10000);
  st.close(); st2.close();
});
