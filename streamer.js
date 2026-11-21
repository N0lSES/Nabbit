// Streaming for the music player: a small HTTP server on 127.0.0.1 that the player's <audio> plays from.
//
// open(pageUrl, quality) looks the track up (yt-dlp picks the audio stream for the quality preset) and
// returns a local address for it. Playback starts straight away: requests are passed through to the
// site's stream, ranges included, so seeking works. Meanwhile the whole track is saved to the cache
// (one file per track and quality), and from then on it's played from disk, offline too.
// SoundCloud's segmented (HLS) streams are joined by ffmpeg into one stream that plays as it arrives
// (and is saved alongside); a stream ffmpeg can't copy as it is gets converted to MP3 on the fly.
// The cache is kept under a size limit, oldest first.

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');

const QUALITIES = ['low', 'normal', 'high'];
// yt-dlp format selectors: a plain HTTP stream when there is one (it can be passed through), else any.
// SoundCloud's "original file" (format "download") is skipped: it's a download, not a stream.
const X = '[format_id!=download]';
const SELECTORS = {
  low: `ba[abr<=72][protocol^=http]${X}/ba[abr<=72]${X}/wa[protocol^=http]${X}/wa${X}/ba`,
  normal: `ba[abr<=160][protocol^=http]${X}/ba[abr<=160]${X}/ba[protocol^=http]${X}/ba${X}/ba`,
  high: `ba[protocol^=http]${X}/ba${X}/ba`,
};
const TYPES = { m4a: 'audio/mp4', mp4: 'audio/mp4', webm: 'audio/webm', weba: 'audio/webm', opus: 'audio/ogg', ogg: 'audio/ogg', mp3: 'audio/mpeg', aac: 'audio/aac', flac: 'audio/flac', wav: 'audio/wav' };

const keyOf = (pageUrl, quality) => crypto.createHash('sha1').update(`${pageUrl}|${quality}`).digest('hex').slice(0, 24);
const isHls = (protocol) => /m3u8|hls/i.test(String(protocol || ''));
// Streamable container for an HLS stream joined by ffmpeg (stream copy), by codec.
function hlsOutput(acodec) {
  const c = String(acodec || '').toLowerCase();
  if (/opus|vorbis/.test(c)) return { ext: 'ogg', format: 'ogg' };
  if (/mp4a|aac/.test(c)) return { ext: 'aac', format: 'adts' };
  return { ext: 'mp3', format: 'mp3' };
}
const MP3_OUT = { ext: 'mp3', format: 'mp3', reencode: true };

/** "bytes=100-" / "bytes=100-199" / "bytes=-500" → { start, end } within size, or null (whole file), or false (unsatisfiable). */
function parseRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(header || '').trim());
  if (!m || (m[1] === '' && m[2] === '')) return null;
  let start; let end;
  if (m[1] === '') { start = Math.max(0, size - Number(m[2])); end = size - 1; }
  else { start = Number(m[1]); end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1); }
  if (start >= size || start > end) return false;
  return { start, end };
}

function serveFile(req, res, file) {
  const size = fs.statSync(file).size;
  const type = TYPES[path.extname(file).slice(1).toLowerCase()] || 'application/octet-stream';
  const range = parseRange(req.headers.range, size);
  if (range === false) {
    res.writeHead(416, { 'Content-Range': `bytes */${size}` });
    return res.end();
  }
  const head = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' };
  if (range) {
    res.writeHead(206, { ...head, 'Content-Length': range.end - range.start + 1, 'Content-Range': `bytes ${range.start}-${range.end}/${size}` });
  } else {
    res.writeHead(200, { ...head, 'Content-Length': size });
  }
  if (req.method === 'HEAD') return res.end();
  const stream = fs.createReadStream(file, range || undefined);
  stream.on('error', () => res.destroy());
  res.on('close', () => stream.destroy());
  stream.pipe(res);
}

/**
 * opts: { cacheDir, resolve(pageUrl, quality) → { url, headers, protocol, ext, acodec, meta }, ffmpeg (path),
 *         fetch (like net.fetch), limitBytes() → number, onCached(key) }
 */
function createStreamer(opts) {
  const { cacheDir, resolve, ffmpeg, fetch: fetchFn, limitBytes = () => 1024 * 1024 * 1024, onCached = () => {} } = opts;
  fs.mkdirSync(cacheDir, { recursive: true });
  const tracks = new Map(); // key → { pageUrl, quality, src (resolved), job, error }
  let port = 0;

  const cachedFile = (key) => {
    try {
      const f = fs.readdirSync(cacheDir).find((n) => n.startsWith(`${key}.`) && !n.endsWith('.part'));
      return f ? path.join(cacheDir, f) : null;
    } catch { return null; }
  };
  const touch = (file) => { try { const now = new Date(); fs.utimesSync(file, now, now); } catch { /* fine */ } };

  // Oldest files go first until the cache fits its limit (the track being saved is never removed).
  function prune(keep = null) {
    let files = [];
    try {
      files = fs.readdirSync(cacheDir).filter((n) => !n.endsWith('.part')).map((n) => {
        const full = path.join(cacheDir, n);
        const st = fs.statSync(full);
        return { full, size: st.size, t: st.mtimeMs };
      });
    } catch { return; }
    let total = files.reduce((s, f) => s + f.size, 0);
    const limit = Math.max(0, Number(limitBytes()) || 0);
    for (const f of files.sort((a, b) => a.t - b.t)) {
      if (total <= limit) break;
      if (keep && f.full === keep) continue;
      try { fs.rmSync(f.full, { force: true }); total -= f.size; } catch { /* in use */ }
    }
  }

  async function freshSource(t) {
    t.src = await resolve(t.pageUrl, t.quality);
    return t.src;
  }

  // Saves the whole track into the cache (once per track and quality).
  function cacheJob(key, t) {
    if (t.job) return t.job;
    t.job = (async () => {
      if (cachedFile(key)) return cachedFile(key);
      let src = t.src || await freshSource(t);
      if (isHls(src.protocol)) return hlsJob(key, t).promise;
      const ext = String(src.ext || 'm4a').replace(/[^\w]/g, '') || 'm4a';
      const part = path.join(cacheDir, `${key}.${ext}.part`);
      let res = await fetchFn(src.url, { headers: src.headers || {} });
      if (res.status === 403 || res.status === 410) { src = await freshSource(t); res = await fetchFn(src.url, { headers: src.headers || {} }); }
      if (!res.ok || !res.body) throw new Error(`The stream answered ${res.status}`);
      const want = Number(res.headers.get('content-length')) || 0;
      await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(part));
      if (want && fs.statSync(part).size !== want) throw new Error('The stream ended early');
      const final = part.replace(/\.part$/, '');
      fs.renameSync(part, final);
      prune(final);
      onCached(key);
      return final;
    })().catch((e) => {
      t.job = null;
      t.error = e;
      try { for (const n of fs.readdirSync(cacheDir)) if (n.startsWith(`${key}.`) && n.endsWith('.part')) fs.rmSync(path.join(cacheDir, n), { force: true }); } catch { /* fine */ }
      throw e;
    });
    t.job.catch(() => {}); // a failed background save isn't fatal; playback carries on from the site
    return t.job;
  }

  // HLS: ffmpeg joins the segments into one stream (stdout). Every player request gets what has
  // arrived so far, then the rest as it comes; when it's complete it's saved to the cache.
  function hlsJob(key, t) {
    if (t.live) return t.live;
    const src = t.src;
    const live = { chunks: [], size: 0, done: false, file: null, listeners: new Set(), type: 'audio/mpeg' };
    t.live = live;
    const run = (out) => new Promise((ok, fail) => {
      live.type = TYPES[out.ext] || 'audio/mpeg';
      const headers = Object.entries(src.headers || {}).map(([k, v]) => `${k}: ${v}\r\n`).join('');
      const args = ['-hide_banner', '-nostdin', '-loglevel', 'error'];
      if (headers) args.push('-headers', headers);
      args.push('-i', src.url, '-vn', '-map', '0:a:0');
      if (out.reencode) args.push('-c:a', 'libmp3lame', '-b:a', `${Math.min(320, Math.max(96, Math.round(src.abr || 160)))}k`);
      else args.push('-c:a', 'copy');
      args.push('-f', out.format, 'pipe:1');
      const child = spawn(ffmpeg, args, { windowsHide: true });
      live.child = child;
      let err = '';
      child.stdout.on('data', (d) => {
        live.chunks.push(d);
        live.size += d.length;
        for (const res of live.listeners) res.write(d);
      });
      child.stderr.on('data', (d) => { err += d; });
      child.on('error', fail);
      child.on('close', (code) => (code === 0 && live.size ? ok(out) : fail(new Error(err.trim().split(/\r?\n/).pop() || `ffmpeg exited with ${code}`))));
    });
    live.promise = (async () => {
      let out;
      try {
        out = await run(hlsOutput(src.acodec));
      } catch (e) {
        if (live.size) throw e; // part of it already played: don't start over
        out = await run(MP3_OUT); // couldn't copy it as it is: convert to MP3 as it comes
      }
      const final = path.join(cacheDir, `${key}.${out.ext}`);
      fs.writeFileSync(final, Buffer.concat(live.chunks));
      live.file = final;
      live.done = true;
      for (const res of live.listeners) res.end();
      live.listeners.clear();
      live.chunks = [];
      prune(final);
      onCached(key);
      return final;
    })().catch((e) => {
      for (const res of live.listeners) res.destroy();
      live.listeners.clear();
      t.live = null;
      t.job = null;
      throw e;
    });
    live.promise.catch(() => {});
    return live;
  }
  function serveLive(req, res, live) {
    res.writeHead(200, { 'Content-Type': live.type, 'Cache-Control': 'no-store' });
    if (req.method === 'HEAD') return res.end();
    for (const c of live.chunks) res.write(c);
    live.listeners.add(res);
    res.on('close', () => live.listeners.delete(res));
  }

  // Passes a request through to the site's stream (Range included).
  async function proxy(req, res, t) {
    let src = t.src;
    const headers = { ...(src.headers || {}) };
    if (req.headers.range) headers.Range = req.headers.range;
    const ctrl = new AbortController();
    res.on('close', () => ctrl.abort());
    let up = await fetchFn(src.url, { headers, signal: ctrl.signal });
    if (up.status === 403 || up.status === 410) { // the address expired: look it up again
      src = await freshSource(t);
      up = await fetchFn(src.url, { headers: { ...(src.headers || {}), ...(req.headers.range ? { Range: req.headers.range } : {}) }, signal: ctrl.signal });
    }
    const out = { 'Cache-Control': 'no-store', 'Content-Type': up.headers.get('content-type') || TYPES[src.ext] || 'application/octet-stream' };
    for (const h of ['content-length', 'content-range', 'accept-ranges']) if (up.headers.get(h)) out[h.replace(/(^|-)\w/g, (c) => c.toUpperCase())] = up.headers.get(h);
    if (!out['Accept-Ranges'] && up.status === 206) out['Accept-Ranges'] = 'bytes';
    res.writeHead(up.status, out);
    if (!up.body || req.method === 'HEAD') return res.end();
    const body = Readable.fromWeb(up.body);
    body.on('error', () => res.destroy());
    body.pipe(res);
  }

  const server = http.createServer(async (req, res) => {
    try {
      const host = String(req.headers.host || '');
      if (!/^(127\.0\.0\.1|localhost):\d+$/.test(host) || !['GET', 'HEAD'].includes(req.method)) { res.writeHead(403); return res.end(); }
      const m = /^\/s\/([0-9a-f]{24})$/.exec(req.url.split('?')[0]);
      if (!m) { res.writeHead(404); return res.end(); }
      const key = m[1];
      const file = cachedFile(key);
      if (file) { touch(file); return serveFile(req, res, file); }
      const t = tracks.get(key);
      if (!t) { res.writeHead(404); return res.end(); }
      if (!t.src) await freshSource(t);
      if (isHls(t.src.protocol)) {
        if (!t.job) cacheJob(key, t);
        const live = t.live;
        if (!live) throw new Error('The stream stopped.');
        if (live.done && live.file) return serveFile(req, res, live.file);
        return serveLive(req, res, live); // plays as it arrives
      }
      return await proxy(req, res, t);
    } catch (e) {
      if (!res.headersSent) { res.writeHead(502, { 'Content-Type': 'text/plain' }); res.end(String(e.message || e)); }
      else res.destroy();
    }
  });
  const ready = new Promise((ok) => server.listen(0, '127.0.0.1', () => { port = server.address().port; ok(); }));

  /** → { key, src, cached, meta } — src is the local address the player plays. */
  async function open(pageUrl, quality = 'normal', { fresh = false } = {}) {
    if (typeof pageUrl !== 'string' || !/^https:\/\//.test(pageUrl)) throw new Error('Nothing to play.');
    if (!QUALITIES.includes(quality)) quality = 'normal';
    await ready;
    const key = keyOf(pageUrl, quality);
    let t = tracks.get(key);
    if (!t) { t = { pageUrl, quality }; tracks.set(key, t); }
    const file = cachedFile(key);
    if (file && !fresh) { touch(file); return { key, src: `http://127.0.0.1:${port}/s/${key}`, cached: true, meta: t.src ? t.src.meta : null }; }
    if (t.warming && !fresh) { try { await t.warming; } catch { /* look it up below */ } }
    if (!t.src || fresh) await freshSource(t);
    cacheJob(key, t);
    return { key, src: `http://127.0.0.1:${port}/s/${key}`, cached: false, segmented: isHls(t.src.protocol), meta: t.src.meta || null };
  }

  return {
    open,
    // Looks a track up ahead of time (hovering ▶), without saving it.
    async warm(pageUrl, quality = 'normal') {
      if (typeof pageUrl !== 'string' || !/^https:\/\//.test(pageUrl)) return false;
      if (!QUALITIES.includes(quality)) quality = 'normal';
      const key = keyOf(pageUrl, quality);
      if (cachedFile(key)) return true;
      let t = tracks.get(key);
      if (!t) { t = { pageUrl, quality }; tracks.set(key, t); }
      if (!t.src) { if (!t.warming) t.warming = freshSource(t).finally(() => { t.warming = null; }); await t.warming; }
      return true;
    },
    // Looks the track up and saves it in the background (for the next track in the queue).
    async prefetch(pageUrl, quality) { const r = await open(pageUrl, quality); return { key: r.key, cached: r.cached }; },
    info() {
      try {
        const files = fs.readdirSync(cacheDir).filter((n) => !n.endsWith('.part'));
        return { files: files.length, bytes: files.reduce((s, n) => s + fs.statSync(path.join(cacheDir, n)).size, 0) };
      } catch { return { files: 0, bytes: 0 }; }
    },
    clear() {
      for (const n of fs.readdirSync(cacheDir)) { try { fs.rmSync(path.join(cacheDir, n), { force: true }); } catch { /* playing */ } }
      for (const t of tracks.values()) t.job = null;
    },
    prune,
    get port() { return port; },
    ready,
    close() { server.close(); },
  };
}

module.exports = { createStreamer, keyOf, parseRange, hlsOutput, isHls, SELECTORS, QUALITIES };
