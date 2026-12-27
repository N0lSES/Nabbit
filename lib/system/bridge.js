// Browser extension bridge: a small HTTP server on 127.0.0.1 that the Nabbit browser extension
// talks to. Only the extension can use it:
//  - It listens on the loopback address only, and checks the Host header (stops DNS rebinding).
//  - Requests from web pages are refused: browsers always send an Origin header on a page's POST,
//    and only extension origins (moz-extension:// / chrome-extension://) are accepted. CORS headers
//    are only ever sent back to those extension origins.
//  - Pairing needs the user to click Allow in Nabbit, after checking that the code shown matches
//    the one in the extension. The extension then gets a random token, sent with every request.
//    Only a hash of each token is stored.
//  - The actions are "open this link in the Video / Music Downloader" and "download this link with
//    these options" (from the extension's download menu, which the user clicks).
//  - Your SoundCloud like / repost / comment, pressed in Nabbit, done by the extension on soundcloud.com in
//    your browser (where you're signed in): only those actions, on a track id, each one you pressed.
//  - And signing Nabbit in to YouTube Music / SoundCloud from your browser: only while you've asked
//    for it in Nabbit (Sign in → in your browser), for that service only, and only once. Nabbit says
//    what it's waiting for in /v1/status ("wants"), so the extension sends nothing otherwise.
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');

const PORT = 47815;
const MAX_BODY = 16 * 1024;
const MAX_SESSION = 512 * 1024; // a sign-in's cookies (YouTube's can be big)

const hash = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');

function loadStore(file) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    return { clients: Array.isArray(data.clients) ? data.clients.filter((c) => c && typeof c.hash === 'string') : [] };
  } catch {
    return { clients: [] };
  }
}
function saveStore(file, store) {
  fs.writeFileSync(file, JSON.stringify(store, null, 2));
}

function knownToken(store, token) {
  if (typeof token !== 'string' || token.length < 32) return null;
  const h = Buffer.from(hash(token), 'hex');
  return store.clients.find((c) => {
    const other = Buffer.from(c.hash, 'hex');
    return other.length === h.length && crypto.timingSafeEqual(other, h);
  }) || null;
}

const extensionOrigin = (origin) => /^(moz|chrome)-extension:\/\/[\w-]+$/i.test(origin || '');

function cleanName(s) {
  return String(s || 'Browser extension').replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 60) || 'Browser extension';
}

/**
 * @param {object} o
 * @param {string} o.storeFile      where paired extensions are remembered
 * @param {string} o.version        app version, reported by /v1/status
 * @param {(req:{name:string, code:string}) => Promise<boolean>} o.confirmPair  asks the user
 * @param {(req:{url:string, mode:'video'|'music'}) => void} o.open            shows the link in the app
 * @param {() => object} [o.options]                                            the download menu's choices
 * @param {(req:{url:string, mode:'video'|'music'|'later', options:object, title:?string}) => number} [o.download]  starts a job
 * @param {() => string[]} [o.wants]                                            services a sign-in is awaited for
 * @param {(req:{service:string, cookies:object[]}) => Promise<boolean>} [o.session]  takes that sign-in
 * @param {() => ?string} [o.extLatest]                                      the newest extension version out
 * @param {{count:()=>number, take:()=>object[], done:(id:string, r:object)=>void}} [o.scJobs]  SoundCloud actions waiting for the extension
 * @param {number} [o.port]
 */
function createBridge({ storeFile, version, confirmPair, open, options, download, theme, accent, wants, session, extLatest, scJobs, port = PORT, log = () => {} }) {
  const seen = new Map(); // a client's hash → { at, ext } (its last status check, this run)
  let store = loadStore(storeFile);
  let pairing = false;

  const send = (res, status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.end(JSON.stringify(body));
  };
  const readJson = (req, max = MAX_BODY) => new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > max) { reject(Object.assign(new Error('Too large'), { status: 413 })); req.destroy(); } else chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch { reject(Object.assign(new Error('Bad JSON'), { status: 400 })); }
    });
    req.on('error', reject);
  });

  const server = http.createServer(async (req, res) => {
    try {
      const host = String(req.headers.host || '');
      if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return send(res, 403, { error: 'Bad host' });
      const origin = req.headers.origin;
      if (origin !== undefined && !extensionOrigin(origin)) return send(res, 403, { error: 'Not allowed' });
      // Firefox applies CORS to extension requests to the app, so answer the extension's own origin
      // (never a website's: those were refused just above).
      if (origin !== undefined) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
      }
      if (req.method === 'OPTIONS') {
        res.writeHead(204, {
          'Access-Control-Allow-Methods': 'GET, POST',
          'Access-Control-Allow-Headers': 'Content-Type, Authorization',
          'Access-Control-Max-Age': '600',
        });
        return res.end();
      }
      const url = new URL(req.url, `http://127.0.0.1:${port}`);
      const auth = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization || '');
      const client = auth ? knownToken(store, auth[1]) : null;

      if (req.method === 'GET' && url.pathname === '/v1/status') {
        // The extension's own version (0.7.1 on: ?ext=), for telling you when it's out of date.
        if (client) seen.set(client.hash, { at: Date.now(), ext: /^\d+(\.\d+){1,3}$/.test(url.searchParams.get('ext') || '') ? url.searchParams.get('ext') : null });
        return send(res, 200, { app: 'Nabbit', version, paired: !!client, theme: theme ? theme() : 'dark', accent: accent ? accent() : '', ...(client && wants ? { wants: wants() } : {}),
          ...(client && extLatest && extLatest() ? { extLatest: extLatest() } : {}), ...(client && scJobs && scJobs.count() ? { scJobs: scJobs.count() } : {}) });
      }
      if (req.method === 'GET' && url.pathname === '/v1/options') {
        if (!client) return send(res, 401, { error: 'Not connected. Click Connect in the extension.' });
        return send(res, 200, options ? options() : {});
      }
      if (req.method !== 'POST') return send(res, 404, { error: 'Not found' });
      if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) return send(res, 415, { error: 'Send JSON' });

      if (url.pathname === '/v1/pair') {
        const body = await readJson(req);
        const code = String(body.code || '');
        if (!/^[A-Z0-9]{6}$/.test(code)) return send(res, 400, { error: 'Bad code' });
        if (pairing) return send(res, 409, { error: 'Another connection request is waiting in Nabbit.' });
        pairing = true;
        let ok = false;
        try { ok = await confirmPair({ name: cleanName(body.name), code }); } finally { pairing = false; }
        if (!ok) return send(res, 403, { error: 'Nabbit declined the connection.' });
        const token = crypto.randomBytes(32).toString('hex');
        store = loadStore(storeFile);
        store.clients.push({ hash: hash(token), name: cleanName(body.name), added: new Date().toISOString() });
        saveStore(storeFile, store);
        log(`Browser extension connected: ${cleanName(body.name)}`);
        return send(res, 200, { token });
      }

      if (!client) return send(res, 401, { error: 'Not connected. Click Connect in the extension.' });

      if (url.pathname === '/v1/download') {
        if (!download) return send(res, 404, { error: 'Not found' });
        const body = await readJson(req);
        const link = String(body.url || '').trim();
        if (link.length > 4096 || !/^https?:\/\/\S+$/i.test(link)) return send(res, 400, { error: 'Only http(s) links can be sent.' });
        // (later: downloaded into the Video section's Watch later)
        const mode = body.mode === 'music' ? 'music' : body.mode === 'later' ? 'later' : 'video';
        const opts = body.options && typeof body.options === 'object' && !Array.isArray(body.options) ? body.options : {};
        const title = String(body.title || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 150) || null;
        const id = download({ url: link, mode, options: opts, title });
        return send(res, 200, { ok: true, id });
      }
      if (url.pathname === '/v1/open') {
        const body = await readJson(req);
        const link = String(body.url || '').trim();
        if (link.length > 4096 || !/^https?:\/\/\S+$/i.test(link)) return send(res, 400, { error: 'Only http(s) links can be sent.' });
        // play, queue: a song or album in the player. convert: a playlist, in the Playlist Converter.
        const mode = ['music', 'play', 'queue', 'convert'].includes(body.mode) ? body.mode : 'video';
        open({ url: link, mode, title: String(body.title || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 150) || null });
        return send(res, 200, { ok: true });
      }
      if (url.pathname === '/v1/session') {
        if (!session || !wants) return send(res, 404, { error: 'Not found' });
        const body = await readJson(req, MAX_SESSION);
        const service = String(body.service || '');
        if (!wants().includes(service)) return send(res, 403, { error: 'Nabbit isn\'t waiting for that sign-in.' });
        const cookies = (Array.isArray(body.cookies) ? body.cookies : []).filter((c) => c && typeof c.name === 'string' && typeof c.value === 'string').slice(0, 400);
        if (!cookies.length) return send(res, 400, { error: 'No sign-in.' });
        const ok = await session({ service, cookies });
        return send(res, ok ? 200 : 400, ok ? { ok: true } : { error: 'That sign-in didn\'t work.' });
      }
      // SoundCloud actions: the extension takes the waiting ones, and says how each went.
      if (url.pathname === '/v1/sc-take') {
        if (!scJobs) return send(res, 404, { error: 'Not found' });
        await readJson(req);
        return send(res, 200, { jobs: scJobs.take() });
      }
      if (url.pathname === '/v1/sc-done') {
        if (!scJobs) return send(res, 404, { error: 'Not found' });
        const body = await readJson(req, 64 * 1024);
        const id = String(body.id || '');
        if (!/^[a-f0-9]{16,64}$/.test(id)) return send(res, 400, { error: 'Bad id' });
        scJobs.done(id, { status: Number(body.status) || 0, text: String(body.text || '').slice(0, 4000), error: body.error ? String(body.error).slice(0, 300) : null });
        return send(res, 200, { ok: true });
      }
      if (url.pathname === '/v1/unpair') {
        store.clients = store.clients.filter((c) => c !== client);
        saveStore(storeFile, store);
        return send(res, 200, { ok: true });
      }
      return send(res, 404, { error: 'Not found' });
    } catch (e) {
      if (!res.headersSent) send(res, e.status || 500, { error: e.status ? e.message : 'Something went wrong.' });
    }
  });

  // On a quick restart the old copy may still hold the port for a moment: retry a few times.
  let tries = 0;
  server.on('error', (e) => {
    if (e.code === 'EADDRINUSE' && tries++ < 10) return setTimeout(() => server.listen(port, '127.0.0.1'), 1000);
    log(`Browser extension bridge unavailable: ${e.message}`);
  });
  server.listen(port, '127.0.0.1');

  return {
    server,
    port,
    // ext: the version it said it is (null: older than 0.7.1, or not checked in this run); seen: when.
    clients: () => loadStore(storeFile).clients.map(({ hash: h, name, added }) => { const s = seen.get(h); return { name, added, ext: s ? s.ext : null, seen: s ? s.at : 0 }; }),
    forgetAll: () => { store = { clients: [] }; saveStore(storeFile, store); },
    close: () => new Promise((r) => server.close(() => r())),
  };
}

module.exports = { createBridge, PORT, hash };
