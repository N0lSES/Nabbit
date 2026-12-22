const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const S = require('../lib/player/streamer');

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
  const wholes = [];
  const st = S.createStreamer({ cacheDir: dir, ffmpeg: 'ffmpeg', fetch: site.fetch, onCached: (k) => cached.push(k),
    onWhole: (key, file, meta, pageUrl) => wholes.push({ key, file, meta, pageUrl }),
    resolve: async () => { resolves++; return { url: 'https://cdn/x', headers: { 'User-Agent': 'UA' }, protocol: 'https', ext: 'm4a', meta: { title: 'One' } }; } });
  const a = await st.open('https://music.youtube.com/watch?v=abcdefghijk', 'normal');
  assert.equal(a.cached, false);
  assert.equal(a.meta.title, 'One');
  // A seek: a range request is passed through.
  const r = await fetch(a.src, { headers: { Range: 'bytes=12345-12345' } });
  assert.equal(r.status, 206);
  assert.equal((await r.arrayBuffer()).byteLength, 1);
  await waitFor(() => cached.length === 1);
  // Its details go out as it's saved (for the picture and tags to be kept).
  assert.equal(wholes.length, 1);
  assert.equal(wholes[0].key, a.key);
  assert.equal(wholes[0].meta.title, 'One');
  assert.equal(wholes[0].pageUrl, 'https://music.youtube.com/watch?v=abcdefghijk');
  assert.ok(wholes[0].file.endsWith('.m4a'));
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

test('download first: plays a temporary file, deleted when the song changes; the next one is kept', async () => {
  const data = Buffer.alloc(200000, 3); data[777] = 9;
  const site = fakeSite(data);
  const dir = tmp();
  const temp = path.join(tmp(), 'play');
  const st = S.createStreamer({ cacheDir: dir, tempDir: temp, ffmpeg: 'ffmpeg', fetch: site.fetch,
    resolve: async (u) => ({ url: `https://cdn/${encodeURIComponent(u)}`, protocol: 'https', ext: 'm4a', meta: { title: u } }) });
  const progress = [];
  const a = await st.open('https://music.youtube.com/watch?v=aaaaaaaaaaa', 'normal', { download: true, onProgress: (p) => progress.push(p) });
  assert.equal(a.local, true);
  assert.equal(progress[progress.length - 1], 100);
  assert.deepEqual(fs.readdirSync(temp), [`${a.key}.m4a`]);
  const body = Buffer.from(await (await fetch(a.src)).arrayBuffer());
  assert.equal(body.length, data.length);
  assert.equal(body[777], 9);
  assert.deepEqual(fs.readdirSync(dir), []); // nothing in the lasting cache
  // The next track is fetched ahead; both are kept.
  const n = await st.prefetch('https://music.youtube.com/watch?v=bbbbbbbbbbb', 'normal', { download: true });
  assert.deepEqual(fs.readdirSync(temp).sort(), [`${a.key}.m4a`, `${n.key}.m4a`].sort());
  // Skip to it: the first file goes, the second plays without downloading again.
  const hits = site.hits;
  const b = await st.open('https://music.youtube.com/watch?v=bbbbbbbbbbb', 'normal', { download: true });
  assert.equal(b.key, n.key);
  assert.equal(site.hits, hits);
  assert.deepEqual(fs.readdirSync(temp), [`${b.key}.m4a`]);
  st.release();
  assert.deepEqual(fs.readdirSync(temp), []);
  st.close();
});

test('DJ mode: the next song fetched ahead plays from its address; the one mixing out is held, then let go', async () => {
  const site = fakeSite(Buffer.alloc(150000, 5));
  const temp = path.join(tmp(), 'play');
  const st = S.createStreamer({ cacheDir: tmp(), tempDir: temp, ffmpeg: 'ffmpeg', fetch: site.fetch,
    resolve: async (u) => ({ url: `https://cdn/${encodeURIComponent(u)}`, protocol: 'https', ext: 'm4a', meta: { title: u } }) });
  const a = await st.open('https://music.youtube.com/watch?v=aaaaaaaaaaa', 'normal', { download: true });
  const n = await st.prefetch('https://music.youtube.com/watch?v=bbbbbbbbbbb', 'normal', { download: true });
  assert.ok(n.src && n.src.endsWith(`/s/${n.key}`));
  assert.equal((await (await fetch(n.src)).arrayBuffer()).byteLength, 150000);
  assert.ok(st.fileOf(n.key));
  // The mix: the old song is held, the new one becomes the playing one.
  st.hold(a.key);
  st.adopt(n.key);
  // Fetching the one after that doesn't touch either.
  const c = await st.prefetch('https://music.youtube.com/watch?v=ccccccccccc', 'normal', { download: true });
  assert.deepEqual(fs.readdirSync(temp).sort(), [`${a.key}.m4a`, `${n.key}.m4a`, `${c.key}.m4a`].sort());
  // The mix ends: the old file goes; playing and next stay.
  st.unhold(a.key);
  assert.deepEqual(fs.readdirSync(temp).sort(), [`${n.key}.m4a`, `${c.key}.m4a`].sort());
  // Moving on to a song of your own: only the one fetched ahead stays.
  st.adopt(null);
  assert.deepEqual(fs.readdirSync(temp), [`${c.key}.m4a`]);
  st.release();
  st.close();
});

test('downloads in parallel ranges (YouTube slows whole-file requests), or whole when ranges are ignored', async () => {
  const data = Buffer.from(Array.from({ length: 1_000_003 }, (_, i) => i % 251));
  const site = fakeSite(data);
  const ranges = [];
  const f = path.join(tmp(), 'a.m4a');
  const fetchFn = async (url, o) => { ranges.push(o.headers.Range); return site.fetch(url, o); };
  let last = 0;
  await S.fetchToFile(fetchFn, { url: 'https://cdn/x' }, f, { chunk: 100000, parallel: 4, onBytes: (d, t) => { last = d; assert.equal(t, data.length); } });
  assert.ok(fs.readFileSync(f).equals(data));
  assert.equal(last, data.length);
  assert.equal(ranges.length, 11);
  assert.ok(ranges.every((r) => /^bytes=\d+-\d+$/.test(r)));
  // A site without ranges: one request, whole body.
  const plain = async () => new Response(data, { status: 200, headers: { 'content-length': String(data.length) } });
  const g = path.join(tmp(), 'b.m4a');
  await S.fetchToFile(plain, { url: 'https://cdn/y' }, g, { chunk: 100000 });
  assert.ok(fs.readFileSync(g).equals(data));
});

test('download first: up to 10 songs fetched ahead are kept; ones that leave the window go', async () => {
  const data = Buffer.alloc(5000, 1);
  const site = fakeSite(data);
  const temp = path.join(tmp(), 'play');
  const st = S.createStreamer({ cacheDir: tmp(), tempDir: temp, ffmpeg: 'ffmpeg', fetch: site.fetch,
    resolve: async (u) => ({ url: `https://cdn/${encodeURIComponent(u)}`, protocol: 'https', ext: 'm4a', meta: { title: u } }) });
  const url = (i) => `https://music.youtube.com/watch?v=${String(i).padStart(11, 'x')}`;
  const a = await st.open(url(0), 'normal', { download: true });
  const urls = Array.from({ length: 12 }, (_, i) => url(i + 1));
  st.keepAhead(urls, 'normal');
  const keys = [];
  for (const u of urls.slice(0, S.AHEAD)) keys.push((await st.prefetch(u, 'normal', { download: true })).key);
  assert.equal(S.AHEAD, 10);
  assert.deepEqual(fs.readdirSync(temp).sort(), [a.key, ...keys].map((k) => `${k}.m4a`).sort());
  // The queue moved on (songs 1–3 gone from the window): their files go, the rest stay.
  st.keepAhead(urls.slice(3), 'normal');
  assert.deepEqual(fs.readdirSync(temp).sort(), [a.key, ...keys.slice(3)].map((k) => `${k}.m4a`).sort());
  st.release();
  st.close();
});

test('a stalled range is dropped and asked again; a refusal is asked again after a moment', async () => {
  const data = Buffer.alloc(250000, 5); data[200000] = 77;
  let stalls = 1, refusals = 2, refreshed = 0;
  const fetchFn = async (url, { headers = {}, signal } = {}) => {
    const r = S.parseRange(headers.Range, data.length);
    // The second range hangs once (never answers until stopped).
    if (r && r.start === 100000 && stalls > 0) { stalls--; return new Promise((_, no) => signal.addEventListener('abort', () => no(new Error('aborted')))); }
    // The third is refused twice, then answered.
    if (r && r.start === 200000 && refusals > 0) { refusals--; return new Response('no', { status: 403 }); }
    return new Response(data.subarray(r.start, r.end + 1), { status: 206, headers: { 'content-range': `bytes ${r.start}-${r.end}/${data.length}` } });
  };
  const f = path.join(tmp(), 'x.m4a');
  await S.fetchToFile(fetchFn, { url: 'https://cdn/x' }, f, { chunk: 100000, parallel: 2, stallMs: 150, retryWait: 20, refresh: async () => { refreshed++; return { url: 'https://cdn/x2' }; } });
  const got = fs.readFileSync(f);
  assert.equal(got.length, data.length);
  assert.equal(got[200000], 77);
  assert.equal(stalls, 0); assert.equal(refusals, 0);
  assert.equal(refreshed, 1); // the first refusal looks the address up again; the second just waits
});

test('download first: plays as soon as the beginning is here, the rest coming in behind it', async () => {
  const data = Buffer.alloc(6 * 1024 * 1024); // three 2 MB ranges
  for (let i = 0; i < data.length; i++) data[i] = i % 251;
  const site = fakeSite(data);
  // Everything after the first range comes slowly (a gate opened by the test).
  let open = null;
  const gate = new Promise((r) => { open = r; });
  const slow = async (url, o = {}) => { const r = S.parseRange(o.headers && o.headers.Range, data.length); if (r && r.start > 0) await gate; return site.fetch(url, o); };
  const temp = path.join(tmp(), 'play');
  const st = S.createStreamer({ cacheDir: tmp(), tempDir: temp, ffmpeg: 'ffmpeg', fetch: slow,
    resolve: async (u) => ({ url: `https://cdn/${encodeURIComponent(u)}`, protocol: 'https', ext: 'm4a', meta: { title: u } }) });
  const a = await st.open('https://music.youtube.com/watch?v=ccccccccccc', 'normal', { download: true });
  assert.equal(a.partial, true, 'started before it was whole');
  // The beginning reads at once; a part further on waits until it arrives.
  const head = Buffer.from(await (await fetch(a.src, { headers: { Range: 'bytes=0-999' } })).arrayBuffer());
  assert.deepEqual(head, data.subarray(0, 1000));
  const later = fetch(a.src, { headers: { Range: 'bytes=5000000-5000999' } }).then((r) => r.arrayBuffer());
  setTimeout(open, 100);
  assert.deepEqual(Buffer.from(await later), data.subarray(5000000, 5001000));
  // Whole: it's the plain file from then on.
  await waitFor(() => fs.readdirSync(temp).includes(`${a.key}.m4a`));
  const all = Buffer.from(await (await fetch(a.src)).arrayBuffer());
  assert.equal(all.length, data.length);
  assert.ok(all.equals(data));
  st.close();
});
