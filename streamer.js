// Streaming for the music player: a small HTTP server on 127.0.0.1 that the player's <audio> plays from.
//
// open(pageUrl, quality) looks the track up (yt-dlp picks the audio stream for the quality preset) and
// returns a local address for it. Playback starts straight away: requests are passed through to the
// site's stream, ranges included, so seeking works. Meanwhile the whole track is saved to the cache
// (one file per track and quality), and from then on it's played from disk, offline too.
// SoundCloud's segmented (HLS) streams are joined by ffmpeg into one stream that plays as it arrives
// (and is saved alongside); a stream ffmpeg can't copy as it is gets converted to MP3 on the fly.
// The cache is kept under a size limit, oldest first.
//
// Download-first mode (the default; open(…, { download: true })): the whole track is downloaded into a
// temporary folder before it plays, and played from that file. When another song is opened the old
// file is deleted (the next track, fetched ahead, is kept); release() deletes them all.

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

/**
 * Downloads src.url into `file` in ranges of `chunk` bytes, `parallel` at a time. YouTube slows a single
 * whole-file request down to playing speed (a 4-minute song takes about 4 minutes); short range requests
 * aren't slowed, which is how yt-dlp downloads quickly. A site that ignores ranges is read in one go.
 * refresh() → a fresh src when the address expired (403 / 410). onBytes(done, total).
 * A request that stalls (no answer, or no bytes for stallMs) is dropped and asked again, and one the site
 * refuses (403) is asked again after a moment: YouTube now and then leaves a range hanging or refuses
 * one, then answers the same request fine straight after.
 */
// onStart(total): the song's size, once known (0: unknown); onWrite(pos, len): bytes written there (they
// arrive out of order: a few ranges at once); tailEarly: the last range is fetched second (a WebM's
// index is at its end: a player reading the file as it arrives asks for it early).
async function fetchToFile(fetchFn, src, file, { signal, onBytes = () => {}, onStart = () => {}, onWrite = () => {}, tailEarly = false, refresh = null, chunk = 2 * 1024 * 1024, parallel = 4, stallMs = 10000, retryWait = 700, limit = null } = {}) {
  let cur = src, refreshing = null;
  // limit: { rate } (bytes a second, 0 none), read as it goes, so it can be lifted part-way (a song
  // fetched ahead in the background, then played).
  const t0 = Date.now();
  let all = 0;
  const stopped = () => signal && signal.aborted;
  // One range request, with its own stop (the whole download's, or a stall) → { res, watch, end }.
  const request = async (start, end) => {
    const ctrl = new AbortController();
    const onStop = () => ctrl.abort();
    if (signal) { if (signal.aborted) throw new Error('Stopped'); signal.addEventListener('abort', onStop, { once: true }); }
    let timer = null;
    const watch = () => { clearTimeout(timer); timer = setTimeout(() => ctrl.abort(), stallMs); };
    const end_ = () => { clearTimeout(timer); if (signal) signal.removeEventListener('abort', onStop); };
    try {
      watch();
      const res = await fetchFn(cur.url, { headers: { ...(cur.headers || {}), Range: `bytes=${start}-${end}` }, signal: ctrl.signal });
      watch();
      return { res, watch, end: end_ };
    } catch (e) { end_(); throw e; }
  };
  // A range, tried up to 4 times: a stall or a refusal is asked again (a refusal first with the address
  // looked up again, then after a moment); → the response (206 or 200) with its watch.
  const get = async (start, end) => {
    let last = null;
    for (let attempt = 0; attempt < 4; attempt++) {
      if (stopped()) throw new Error('Stopped');
      let rq;
      try { rq = await request(start, end); } catch (e) { if (stopped()) throw e; last = e; continue; } // stalled before answering
      const st = rq.res.status;
      if (st === 403 || st === 410) {
        rq.end();
        try { if (rq.res.body) rq.res.body.cancel(); } catch { /* fine */ }
        last = new Error(`The site answered ${st}`);
        // First a fresh address (it may just have expired); after that, the same again after a moment.
        // An address YouTube said to wait for (its ad): just not ready yet, asked again after a moment
        // (twice) before it's looked up again.
        if (cur && cur.readyWait && attempt < 2) { await new Promise((ok) => setTimeout(ok, 1500)); continue; }
        if (attempt === (cur && cur.readyWait ? 2 : 0) && refresh) { if (!refreshing) refreshing = Promise.resolve(refresh()).then((s2) => { cur = s2; }).finally(() => { refreshing = null; }); await refreshing; }
        else await new Promise((ok) => setTimeout(ok, retryWait));
        continue;
      }
      return rq;
    }
    throw last || new Error('The site stopped answering');
  };
  // Reads a response into the file from `start` → bytes written (a stall throws).
  const put = async (rq, start, count) => {
    let pos = start;
    try {
      for await (const d of Readable.fromWeb(rq.res.body)) {
        rq.watch(); fs.writeSync(fd, d, 0, d.length, pos); onWrite(pos, d.length); pos += d.length; count(d.length);
        all += d.length;
        // Held to the limit: reading waits, so the site slows down to it (no bursts on the line).
        const rate = limit && limit.rate > 0 ? limit.rate : 0;
        if (rate) { const ahead = (all / rate) * 1000 - (Date.now() - t0); if (ahead > 5) { await new Promise((ok) => setTimeout(ok, Math.min(ahead, 2000))); rq.watch(); } }
      }
    } finally { rq.end(); }
    return pos - start;
  };
  let fd = null;
  let first = await get(0, chunk - 1);
  if (!first.res.ok || !first.res.body) { first.end(); throw new Error(`The site answered ${first.res.status}`); }
  fd = fs.openSync(file, 'w');
  try {
    const total = Number((/\/(\d+)$/.exec(first.res.headers.get('content-range') || '') || [])[1]) || 0;
    if (first.res.status !== 206 || !total) {
      // No ranges: the whole file in one request.
      const want = Number(first.res.headers.get('content-length')) || 0;
      onStart(want);
      let got = 0;
      await put(first, 0, (n) => { got += n; onBytes(got, want); });
      if (want && got !== want) throw new Error('The download ended early');
      return;
    }
    onStart(total);
    let done = 0;
    const count = (n) => { done += n; onBytes(done, total); };
    // The first range: read, else (a stall part-way) asked again.
    for (let attempt = 0; ; attempt++) {
      const before = done;
      let got = 0;
      try { got = await put(first, 0, count); } catch (e) { if (stopped()) throw e; }
      if (got === Math.min(chunk, total)) break;
      done = before;
      if (attempt >= 3) throw new Error('The download ended early');
      first = await get(0, chunk - 1);
    }
    const ranges = [];
    for (let s = chunk; s < total; s += chunk) ranges.push([s, Math.min(total, s + chunk) - 1]);
    if (tailEarly && ranges.length > 1) ranges.unshift(ranges.pop());
    let i = 0;
    const worker = async () => {
      while (i < ranges.length) {
        const [a, b] = ranges[i++];
        for (let attempt = 0; ; attempt++) {
          const rq = await get(a, b);
          if (rq.res.status === 206 && rq.res.body) {
            const before = done;
            try { if ((await put(rq, a, count)) === b - a + 1) break; } catch (e) { if (stopped()) throw e; }
            done = before;
          } else rq.end();
          if (attempt >= 3) throw new Error(`The site answered ${rq.res.status} for part of the song`);
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(parallel, ranges.length) }, worker));
  } finally { fs.closeSync(fd); }
}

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

// ---------- A song playing while it downloads (download-first, the default) ----------
// The player starts as soon as the beginning is on this PC; the rest comes in behind it (4 ranges at a
// time, much faster than it plays). Its file while it downloads: prog = { file, ext, total, spans
// (the parts written, [start, end) sorted and joined), done, error, wake() }.
function newProg(file, ext) {
  const prog = { file, ext, total: 0, spans: [], done: false, error: null, waiters: new Set() };
  prog.wake = () => { const w = [...prog.waiters]; prog.waiters.clear(); for (const f of w) f(); };
  prog.add = (a, n) => {
    let b = a + n;
    const out = [];
    for (const sp of prog.spans) {
      if (sp[1] < a || sp[0] > b) out.push(sp);
      else { a = Math.min(a, sp[0]); b = Math.max(b, sp[1]); }
    }
    out.push([a, b]);
    out.sort((x, y) => x[0] - y[0]);
    prog.spans = out;
    prog.wake();
  };
  // How far from pos the file is written without a gap (0: not yet).
  prog.availFrom = (pos) => { for (const sp of prog.spans) if (sp[0] <= pos && pos < sp[1]) return sp[1] - pos; return 0; };
  prog.next = () => new Promise((ok) => prog.waiters.add(ok));
  return prog;
}
async function servePartial(req, res, prog) {
  const size = prog.total;
  const type = TYPES[String(prog.ext).toLowerCase()] || 'application/octet-stream';
  const range = parseRange(req.headers.range, size);
  if (range === false) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); return res.end(); }
  const head = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' };
  const start = range ? range.start : 0, end = range ? range.end : size - 1;
  if (range) res.writeHead(206, { ...head, 'Content-Length': end - start + 1, 'Content-Range': `bytes ${start}-${end}/${size}` });
  else res.writeHead(200, { ...head, 'Content-Length': size });
  if (req.method === 'HEAD') return res.end();
  let closed = false;
  res.on('close', () => { closed = true; prog.wake(); });
  let fd = null;
  try {
    fd = fs.openSync(prog.file, 'r'); // (kept open: the file is renamed when it's whole, it reads on)
    const buf = Buffer.alloc(256 * 1024);
    let pos = start;
    while (pos <= end && !closed) {
      const avail = prog.availFrom(pos);
      if (!avail) {
        if (prog.error) throw prog.error;
        await prog.next();
        continue;
      }
      const n = fs.readSync(fd, buf, 0, Math.min(buf.length, avail, end - pos + 1), pos);
      if (n <= 0) { await prog.next(); continue; }
      pos += n;
      if (!res.write(Buffer.from(buf.subarray(0, n)))) await new Promise((ok) => { res.once('drain', ok); res.once('close', ok); });
    }
    res.end();
  } catch { res.destroy(); } finally { if (fd != null) { try { fs.closeSync(fd); } catch { /* fine */ } } }
}
// Enough of the song on this PC to start playing it (its beginning).
const PLAY_FROM = 384 * 1024;

/**
 * opts: { cacheDir, resolve(pageUrl, quality) → { url, headers, protocol, ext, acodec, meta }, ffmpeg (path),
 *         fetch (like net.fetch), limitBytes() → number, onCached(key), onWhole(key, file, meta, pageUrl) }
 */
const AHEAD = 10; // songs fetched ahead of the one playing
function createStreamer(opts) {
  const { cacheDir, resolve, ffmpeg, fetch: fetchFn, limitBytes = () => 1024 * 1024 * 1024, onCached = () => {} } = opts;
  // A song is whole on this PC (cached, or downloaded first): its details and picture can be kept.
  const whole = (key, file, t) => { try { if (opts.onWhole) opts.onWhole(key, file, (t.src && t.src.meta) || null, t.pageUrl); } catch { /* fine */ } };
  const tempDir = opts.tempDir || path.join(cacheDir, '..', 'nabbit-play');
  fs.mkdirSync(cacheDir, { recursive: true });
  // Leftovers from last time (a crash) go first.
  try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch { /* in use */ }
  fs.mkdirSync(tempDir, { recursive: true });
  let current = null; // the key playing (download-first)
  const ahead = new Set(); // the keys fetched ahead (the next songs in the queue, up to AHEAD)
  const tracks = new Map(); // key → { pageUrl, quality, src (resolved), job, error }
  let port = 0;

  const cachedFile = (key) => {
    try {
      const f = fs.readdirSync(cacheDir).find((n) => n.startsWith(`${key}.`) && !n.endsWith('.part'));
      return f ? path.join(cacheDir, f) : null;
    } catch { return null; }
  };
  const tempFile = (key) => {
    try {
      const f = fs.readdirSync(tempDir).find((n) => n.startsWith(`${key}.`) && !n.endsWith('.part'));
      return f ? path.join(tempDir, f) : null;
    } catch { return null; }
  };
  // Deletes temporary downloads (and stops ones in progress) except the keys given.
  // Songs a DJ mix still plays (the one fading out): their files stay until they're let go.
  const held = new Set();
  function dropTemp(keep = []) {
    keep = [...keep, ...held];
    for (const [k, t] of tracks) {
      if (keep.includes(k) || !t.dl) continue;
      if (t.dlAbort) t.dlAbort();
      t.dl = null;
    }
    try {
      for (const n of fs.readdirSync(tempDir)) {
        if (keep.some((k) => n.startsWith(`${k}.`))) continue;
        try { fs.rmSync(path.join(tempDir, n), { force: true }); } catch { /* still open: next time */ }
      }
    } catch { /* fine */ }
  }
  // Download-first: the whole track into the temporary folder. onProgress(percent or null).
  // bg: { rate } fetched ahead in the background, held to rate (bytes a second); played meanwhile, the
  // limit is lifted (t.limit.rate = 0).
  function downloadJob(key, t, onProgress = () => {}, bg = null) {
    if (t.dl) { if (t.dlProgress) t.dlProgress.add(onProgress); if (!bg && t.limit) t.limit.rate = 0; return t.dl; }
    t.limit = { rate: bg && bg.rate > 0 ? bg.rate : 0 };
    t.dlProgress = new Set([onProgress]);
    const report = (p) => { for (const f of t.dlProgress) { try { f(p); } catch { /* fine */ } } };
    let stopped = false;
    const ctrl = new AbortController();
    let child = null;
    t.dlAbort = () => { stopped = true; ctrl.abort(); if (child) child.kill(); };
    t.dl = (async () => {
      const have = tempFile(key);
      if (have) return have;
      let src = t.src || await freshSource(t);
      if (isHls(src.protocol)) {
        // Segmented (SoundCloud): ffmpeg joins it into one file; converted to MP3 if it can't be copied.
        const run = (out) => new Promise((ok, fail) => {
          const part = path.join(tempDir, `${key}.${out.ext}.part`);
          const headers = Object.entries(src.headers || {}).map(([k, v]) => `${k}: ${v}\r\n`).join('');
          const args = ['-hide_banner', '-nostdin', '-loglevel', 'error', '-y'];
          if (headers) args.push('-headers', headers);
          args.push('-i', src.url, '-vn', '-map', '0:a:0');
          if (out.reencode) args.push('-c:a', 'libmp3lame', '-b:a', `${Math.min(320, Math.max(96, Math.round(src.abr || 160)))}k`);
          else args.push('-c:a', 'copy');
          args.push('-f', out.format, part);
          child = spawn(ffmpeg, args, { windowsHide: true });
          let err = '';
          child.stderr.on('data', (d) => { err += d; });
          child.on('error', fail);
          child.on('close', (code) => {
            if (stopped) return fail(new Error('Stopped'));
            if (code === 0) { const final = part.replace(/\.part$/, ''); fs.renameSync(part, final); whole(key, final, t); return ok(final); }
            try { fs.rmSync(part, { force: true }); } catch { /* fine */ }
            fail(new Error(err.trim().split(/\r?\n/).pop() || `ffmpeg exited with ${code}`));
          });
        });
        report(null);
        try { return await run(hlsOutput(src.acodec)); } catch (e) { if (stopped) throw e; return run(MP3_OUT); }
      }
      const ext = String(src.ext || 'm4a').replace(/[^\w]/g, '') || 'm4a';
      const part = path.join(tempDir, `${key}.${ext}.part`);
      let last = -1;
      const prog = newProg(part, ext);
      t.prog = prog;
      await fetchToFile(fetchFn, src, part, { signal: ctrl.signal, refresh: () => freshSource(t), limit: t.limit, parallel: t.limit.rate ? 1 : 4, tailEarly: true,
        onStart: (total) => { prog.total = total; prog.wake(); },
        onWrite: (pos, n) => prog.add(pos, n),
        onBytes: (got, want) => { const p = want ? Math.floor((got / want) * 100) : null; if (p !== last) { last = p; report(p); } } });
      const final = part.replace(/\.part$/, '');
      fs.renameSync(part, final);
      prog.done = true;
      prog.file = final;
      t.prog = null;
      prog.wake();
      whole(key, final, t);
      if (t.playing) onCached(key); // (played while it came in: it's whole now)
      return final;
    })().catch((e) => {
      t.dl = null;
      if (t.prog) { t.prog.error = e; t.prog.wake(); t.prog = null; }
      try { for (const n of fs.readdirSync(tempDir)) if (n.startsWith(`${key}.`) && n.endsWith('.part')) fs.rmSync(path.join(tempDir, n), { force: true }); } catch { /* fine */ }
      throw e;
    }).finally(() => { t.dlAbort = null; t.dlProgress = null; });
    t.dl.catch(() => {});
    return t.dl;
  }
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
    t.srcAt = Date.now();
    return t.src;
  }
  // A looked-up address kept from earlier (hovering, the top search results): YouTube's last about 6
  // hours, so one older than 3 is looked up again rather than refused on the way.
  const SRC_KEEP = 3 * 3600e3;
  const staleSrc = (t) => { if (t.src && !(Date.now() - (t.srcAt || 0) < SRC_KEEP) && !t.prog && !t.job) t.src = null; };

  // Saves the whole track into the cache (once per track and quality).
  function cacheJob(key, t) {
    if (t.job) return t.job;
    t.job = (async () => {
      if (cachedFile(key)) return cachedFile(key);
      let src = t.src || await freshSource(t);
      if (isHls(src.protocol)) return hlsJob(key, t).promise;
      const ext = String(src.ext || 'm4a').replace(/[^\w]/g, '') || 'm4a';
      const part = path.join(cacheDir, `${key}.${ext}.part`);
      await fetchToFile(fetchFn, src, part, { refresh: () => freshSource(t) });
      const final = part.replace(/\.part$/, '');
      fs.renameSync(part, final);
      prune(final);
      whole(key, final, t);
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
      whole(key, final, t);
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

  const localFiles = new Map(); // token → path
  const server = http.createServer(async (req, res) => {
    // The player's effects read the audio through Web Audio, which needs the stream marked shareable.
    res.setHeader('Access-Control-Allow-Origin', '*');
    try {
      const host = String(req.headers.host || '');
      if (!/^(127\.0\.0\.1|localhost):\d+$/.test(host) || !['GET', 'HEAD'].includes(req.method)) { res.writeHead(403); return res.end(); }
      // A file on this PC (the player's effects can't read file:// audio): /f/<token>, registered by localUrl().
      const lf = /^\/f\/([0-9a-f]{32})$/.exec(req.url.split('?')[0]);
      if (lf) { const file = localFiles.get(lf[1]); if (!file) { res.writeHead(404); return res.end(); } return serveFile(req, res, file); }
      const m = /^\/s\/([0-9a-f]{24})$/.exec(req.url.split('?')[0]);
      if (!m) { res.writeHead(404); return res.end(); }
      const key = m[1];
      const file = cachedFile(key) || tempFile(key);
      if (file) { touch(file); return serveFile(req, res, file); }
      const t = tracks.get(key);
      if (!t) { res.writeHead(404); return res.end(); }
      // Playing while it downloads: what's here, then the rest as it arrives.
      if (t.prog && t.prog.total) return await servePartial(req, res, t.prog);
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
  async function open(pageUrl, quality = 'normal', { fresh = false, download = false, onProgress } = {}) {
    if (typeof pageUrl !== 'string' || !/^https:\/\//.test(pageUrl)) throw new Error('Nothing to play.');
    if (!QUALITIES.includes(quality)) quality = 'normal';
    await ready;
    const key = keyOf(pageUrl, quality);
    let t = tracks.get(key);
    if (!t) { t = { pageUrl, quality }; tracks.set(key, t); }
    const file = cachedFile(key);
    if (file && !fresh) {
      if (download) { current = key; ahead.delete(key); dropTemp([key, ...ahead]); }
      touch(file);
      return { key, src: `http://127.0.0.1:${port}/s/${key}`, cached: true, meta: t.src ? t.src.meta : null };
    }
    if (t.warming && !fresh) { try { await t.warming; } catch { /* look it up below */ } }
    staleSrc(t);
    if (download) {
      // The song changed: the last one's file goes (the one fetched ahead stays).
      current = key;
      ahead.delete(key);
      dropTemp([key, ...ahead]);
      if (fresh) { t.src = null; t.dl = null; try { const f = tempFile(key); if (f) fs.rmSync(f, { force: true }); } catch { /* fine */ } }
      if (!t.src) await freshSource(t);
      const job = downloadJob(key, t, onProgress);
      // Played as soon as its beginning is here (the rest comes in behind it); a segmented stream
      // (SoundCloud's HLS, joined by ffmpeg) or a site without a size: once it's whole, as before.
      t.playing = true;
      const begun = (async () => {
        for (;;) {
          const p = t.prog;
          if (!p) return false;
          if (p.error) throw p.error;
          if (p.total > PLAY_FROM * 2 && p.availFrom(0) >= PLAY_FROM) return true; // (a small file: just its whole)
          await p.next();
        }
      })();
      const early = await Promise.race([job.then(() => false), begun.catch(() => false)]);
      if (!early) await job;
      if (current !== key) throw new Error('Stopped');
      return { key, src: `http://127.0.0.1:${port}/s/${key}`, cached: false, local: !early, partial: early, meta: t.src.meta || null };
    }
    if (!t.src || fresh) await freshSource(t);
    cacheJob(key, t);
    return { key, src: `http://127.0.0.1:${port}/s/${key}`, cached: false, segmented: isHls(t.src.protocol), meta: t.src.meta || null };
  }

  return {
    open,
    /** The song's file on this PC once it's whole (cached, or downloaded first), else null. */
    fileOf(key) { return (typeof key === 'string' && (cachedFile(key) || tempFile(key))) || null; },
    /** An http address for a file on this PC (served with ranges, shareable with Web Audio). */
    async localUrl(file) {
      await ready;
      const token = require('crypto').createHash('md5').update(String(file).toLowerCase()).digest('hex');
      localFiles.set(token, file);
      return `http://127.0.0.1:${port}/f/${token}`;
    },
    /** Where each song stands, for the lists' badges: url → 'saved' (in the cache), 'ready' (whole in
     * the temporary folder, or looked up recently), 'looking' (being looked up) or null. One read of
     * each folder for the whole list. */
    status(pageUrls, quality = 'normal') {
      if (!QUALITIES.includes(quality)) quality = 'normal';
      const names = (dir) => { try { return fs.readdirSync(dir).filter((n) => !n.endsWith('.part')).map((n) => n.slice(0, 24)); } catch { return []; } };
      const saved = new Set(names(cacheDir)), temp = new Set(names(tempDir));
      const out = {};
      for (const u of Array.isArray(pageUrls) ? pageUrls : []) {
        if (typeof u !== 'string' || !/^https:\/\//.test(u)) continue;
        const key = keyOf(u, quality);
        const t = tracks.get(key);
        out[u] = saved.has(key) ? 'saved' : temp.has(key) ? 'ready'
          : t && t.warming ? 'looking'
            : t && (t.prog || (t.src && Date.now() - (t.srcAt || 0) < SRC_KEEP)) ? 'ready' : null;
      }
      return out;
    },
    // Looks a track up ahead of time (hovering ▶), without saving it.
    async warm(pageUrl, quality = 'normal') {
      if (typeof pageUrl !== 'string' || !/^https:\/\//.test(pageUrl)) return false;
      if (!QUALITIES.includes(quality)) quality = 'normal';
      const key = keyOf(pageUrl, quality);
      if (cachedFile(key)) return true;
      let t = tracks.get(key);
      if (!t) { t = { pageUrl, quality }; tracks.set(key, t); }
      staleSrc(t);
      if (!t.src) { if (!t.warming) t.warming = freshSource(t).finally(() => { t.warming = null; }); await t.warming; }
      return true;
    },
    // Looks the next track in the queue up and saves it in the background (download-first: into the
    // temporary folder, kept until it has played).
    async prefetch(pageUrl, quality, { download = false, rate = 0 } = {}) {
      if (!download) { const r = await open(pageUrl, quality); return { key: r.key, src: r.src, cached: r.cached, meta: r.meta || null }; }
      if (typeof pageUrl !== 'string' || !/^https:\/\//.test(pageUrl)) return null;
      if (!QUALITIES.includes(quality)) quality = 'normal';
      await ready;
      const key = keyOf(pageUrl, quality);
      const src = `http://127.0.0.1:${port}/s/${key}`;
      if (cachedFile(key)) return { key, src, cached: true };
      let t = tracks.get(key);
      if (!t) { t = { pageUrl, quality }; tracks.set(key, t); }
      ahead.add(key);
      dropTemp([current, ...ahead]);
      if (!t.src) await freshSource(t);
      await downloadJob(key, t, () => {}, { rate });
      return { key, src, cached: false, local: true };
    },
    // DJ mode: the player moved on to key (without open()): it's the song playing now. null: a song of
    // your own. The one before goes, unless it's held.
    adopt(key) {
      current = typeof key === 'string' ? key : null;
      ahead.delete(current);
      dropTemp([current, ...ahead]);
    },
    // Keep key's file while a mix still plays it; let go: deleted unless it's playing or next.
    hold(key) { if (typeof key === 'string') held.add(key); },
    unhold(key) { held.delete(key); dropTemp([current, ...ahead]); },
    // The songs to keep fetched ahead (the queue's next ones, in order): the others' temporary files go.
    keepAhead(pageUrls, quality = 'normal') {
      if (!QUALITIES.includes(quality)) quality = 'normal';
      ahead.clear();
      for (const u of (Array.isArray(pageUrls) ? pageUrls : []).slice(0, AHEAD)) if (typeof u === 'string' && /^https:\/\//.test(u)) ahead.add(keyOf(u, quality));
      ahead.delete(current);
      dropTemp([current, ...ahead]);
    },
    // The player closed: delete every temporary download.
    release() { current = null; ahead.clear(); held.clear(); dropTemp([]); },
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
    close() { server.close(); dropTemp([]); },
  };
}

module.exports = { AHEAD, createStreamer, fetchToFile, keyOf, parseRange, hlsOutput, isHls, SELECTORS, QUALITIES };
