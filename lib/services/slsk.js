// Soulseek client: log in, search, and download files from other users (the network Nicotine+ uses).
// Written from the protocol documentation at https://nicotine-plus.org/doc/SLSKPROTOCOL.html.
//
// Connections:
//   server   TCP to server.slsknet.org:2242. Frames: uint32 length | uint32 code | body.
//   peer init  the first message on a peer socket. Frames: uint32 length | uint8 code | body.
//              PierceFireWall (0): token (we answer a ConnectToPeer); PeerInit (1): user, type, token.
//   peer 'P'   messages between users (search results, queue requests). Frames like the server's.
//   file 'F'   a raw transfer: the uploader sends uint32 token, we send uint64 offset, then the bytes.
// Integers are little-endian; strings are uint32 length + bytes.
//
// Reaching a user: ask the server for their address and connect directly, and at the same time ask the
// server to have them connect to us (ConnectToPeer), since one side is usually behind a router.
// Search results arrive the same way: users with matches connect to us, directly or through the server.
//
// This client only downloads: it reports no shared files and answers share-list requests with an empty
// list. Some users only upload to people who share, and will deny those requests.

const net = require('net');
const zlib = require('zlib');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { EventEmitter } = require('events');

const SERVER = { host: 'server.slsknet.org', port: 2242 };
const VERSION = { major: 160, minor: 3 };
const AUDIO = new Set(['flac', 'mp3', 'm4a', 'aac', 'ogg', 'opus', 'wav', 'aiff', 'aif', 'alac', 'ape', 'wv', 'wma', 'dsf', 'dff']);
const LOSSLESS = new Set(['flac', 'wav', 'aiff', 'aif', 'alac', 'ape', 'wv', 'dsf', 'dff']);

// ---------- Packing ----------
class Writer {
  constructor() { this.parts = []; }
  u8(v) { const b = Buffer.alloc(1); b.writeUInt8(v >>> 0 & 0xff); this.parts.push(b); return this; }
  u32(v) { const b = Buffer.alloc(4); b.writeUInt32LE(v >>> 0); this.parts.push(b); return this; }
  u64(v) { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(v)); this.parts.push(b); return this; }
  bool(v) { return this.u8(v ? 1 : 0); }
  str(s) { const b = Buffer.from(String(s), 'utf8'); this.u32(b.length); this.parts.push(b); return this; }
  raw(b) { this.parts.push(b); return this; }
  buf() { return Buffer.concat(this.parts); }
}
class Reader {
  constructor(buf) { this.b = buf; this.p = 0; }
  need(n) { if (this.p + n > this.b.length) throw new RangeError('slsk: message too short'); }
  u8() { this.need(1); return this.b.readUInt8(this.p++); }
  u16() { this.need(2); const v = this.b.readUInt16LE(this.p); this.p += 2; return v; }
  u32() { this.need(4); const v = this.b.readUInt32LE(this.p); this.p += 4; return v; }
  u64() { this.need(8); const v = this.b.readBigUInt64LE(this.p); this.p += 8; return Number(v); }
  bool() { return this.u8() !== 0; }
  str() {
    const n = this.u32();
    this.need(n);
    const raw = this.b.subarray(this.p, this.p + n);
    this.p += n;
    const s = raw.toString('utf8');
    return s.includes('�') ? raw.toString('latin1') : s; // older clients send Latin-1
  }
  left() { return this.b.length - this.p; }
}
// IP addresses are a uint32 whose most significant byte is the first number of the dotted address.
const ipOf = (n) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
const ipNum = (s) => s.split('.').reduce((n, x) => ((n << 8) | Number(x)) >>> 0, 0);

const frame32 = (code, body = Buffer.alloc(0)) => { const h = Buffer.alloc(8); h.writeUInt32LE(body.length + 4, 0); h.writeUInt32LE(code, 4); return Buffer.concat([h, body]); };
const frame8 = (code, body = Buffer.alloc(0)) => { const h = Buffer.alloc(5); h.writeUInt32LE(body.length + 1, 0); h.writeUInt8(code, 4); return Buffer.concat([h, body]); };

// Splits a byte stream into frames. codeSize 4 (server, peer) or 1 (peer init).
function takeFrame(buf, codeSize) {
  if (buf.length < 4) return null;
  const len = buf.readUInt32LE(0);
  if (len < codeSize || len > 256 * 1024 * 1024) throw new RangeError('slsk: bad frame length');
  if (buf.length < 4 + len) return null;
  const code = codeSize === 4 ? buf.readUInt32LE(4) : buf.readUInt8(4);
  return { code, body: buf.subarray(4 + codeSize, 4 + len), rest: buf.subarray(4 + len) };
}

// ---------- Messages ----------
const msg = {
  login: (user, pass) => frame32(1, new Writer().str(user).str(pass).u32(VERSION.major)
    .str(crypto.createHash('md5').update(user + pass).digest('hex')).u32(VERSION.minor).buf()),
  setWaitPort: (port) => frame32(2, new Writer().u32(port).buf()),
  getPeerAddress: (user) => frame32(3, new Writer().str(user).buf()),
  connectToPeer: (token, user, type) => frame32(18, new Writer().u32(token).str(user).str(type).buf()),
  fileSearch: (token, q) => frame32(26, new Writer().u32(token).str(q).buf()),
  setStatus: (s) => frame32(28, new Writer().u32(s).buf()),
  sharedFoldersFiles: (d, f) => frame32(35, new Writer().u32(d).u32(f).buf()),
  haveNoParent: (v) => frame32(71, new Writer().bool(v).buf()),
  cantConnectToPeer: (token, user) => frame32(1001, new Writer().u32(token).str(user).buf()),
  pierceFireWall: (token) => frame8(0, new Writer().u32(token).buf()),
  peerInit: (user, type, token = 0) => frame8(1, new Writer().str(user).str(type).u32(token).buf()),
  // Peer messages
  sharedFileList: () => frame32(5, zlib.deflateSync(new Writer().u32(0).u32(0).u32(0).buf())),
  userInfo: () => frame32(16, new Writer().str('Nabbit').bool(false).u32(0).u32(0).bool(true).buf()),
  transferResponse: (token, ok, reason) => frame32(41, (ok ? new Writer().u32(token).bool(true) : new Writer().u32(token).bool(false).str(reason || 'Cancelled')).buf()),
  queueUpload: (file) => frame32(43, new Writer().str(file).buf()),
  placeInQueueRequest: (file) => frame32(51, new Writer().str(file).buf()),
  folderContentsRequest: (token, folder) => frame32(36, new Writer().u32(token).str(folder).buf()),
  changePassword: (pass) => frame32(142, new Writer().str(pass).buf()),
};

function readFileEntry(r) {
  r.u8(); // always 1
  const file = r.str();
  const size = r.u64();
  r.str(); // extension (blank from most clients)
  const attrs = {};
  const n = r.u32();
  for (let i = 0; i < n; i++) { const code = r.u32(); attrs[code] = r.u32(); }
  const name = file.split(/[\\/]/).pop();
  const ext = (name.match(/\.([^.]+)$/) || [, ''])[1].toLowerCase();
  return { file, name, size, ext, bitrate: attrs[0] || null, duration: attrs[1] || null, vbr: attrs[2] === 1,
    sampleRate: attrs[4] || null, bitDepth: attrs[5] || null };
}
// FileSearchResponse (peer code 9): zlib-compressed.
function parseSearchResponse(body) {
  const r = new Reader(zlib.inflateSync(body));
  const user = r.str();
  const token = r.u32();
  const n = r.u32();
  const files = [];
  for (let i = 0; i < n; i++) files.push(readFileEntry(r));
  const slotFree = r.bool();
  const speed = r.u32();
  const queue = r.u32();
  return { user, token, files, slotFree, speed, queue };
}
// FolderContentsResponse (peer code 37): zlib-compressed; entries carry base names under their folder.
function parseFolderContents(body) {
  const r = new Reader(zlib.inflateSync(body));
  const token = r.u32();
  const folder = r.str();
  const files = [];
  const n = r.u32();
  for (let i = 0; i < n; i++) {
    const dir = r.str();
    const count = r.u32();
    for (let j = 0; j < count; j++) {
      const f = readFileEntry(r);
      files.push({ ...f, file: `${dir}\\${f.name}` });
    }
  }
  return { token, folder, files };
}
// The parent folder of a Soulseek path ("@@music\Artist\Album\01 x.flac" → "@@music\Artist\Album").
const folderOf = (file) => file.replace(/[\\/][^\\/]*$/, '');
const baseName = (p) => String(p).split(/[\\/]/).pop();

/**
 * Groups one user's search response into folders (usually albums), keeping audio files only.
 * → [{ user, folder, name, files, size, formats, lossless, bitDepth, sampleRate, bitrate, slotFree, speed, queue }]
 */
function groupResponse(res, { audioOnly = true } = {}) {
  const by = new Map();
  for (const f of res.files) {
    if (audioOnly && !AUDIO.has(f.ext)) continue;
    const key = folderOf(f.file);
    if (!by.has(key)) by.set(key, []);
    by.get(key).push(f);
  }
  return [...by].map(([folder, files]) => {
    files.sort((a, b) => a.file.localeCompare(b.file, undefined, { numeric: true }));
    const formats = [...new Set(files.map((f) => f.ext))];
    const max = (k) => files.reduce((m, f) => Math.max(m, f[k] || 0), 0) || null;
    return { user: res.user, folder, name: baseName(folder) || folder, files, size: files.reduce((s, f) => s + f.size, 0), formats,
      lossless: files.some((f) => LOSSLESS.has(f.ext)), bitDepth: max('bitDepth'), sampleRate: max('sampleRate'), bitrate: max('bitrate'),
      slotFree: res.slotFree, speed: res.speed, queue: res.queue };
  });
}
// Ranking for a folder: lossless first, then higher bit depth / sample rate / bitrate, a free slot, a short queue, speed.
function folderScore(g) {
  return (g.lossless ? 1e9 : 0) + (g.bitDepth || 0) * 1e6 + Math.min(g.sampleRate || 0, 192000) * 2 + (g.bitrate || 0) * 100
    + (g.slotFree ? 5e5 : 0) - Math.min(g.queue || 0, 1000) * 100 + Math.min(g.speed || 0, 5e7) / 1e4;
}

// ---------- Socket helpers ----------
// Reads frames from a socket and calls onFrame(code, body) for each.
function framer(sock, codeSize, onFrame) {
  let buf = Buffer.alloc(0);
  sock.on('data', (chunk) => {
    buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
    try {
      for (;;) {
        const f = takeFrame(buf, codeSize);
        if (!f) break;
        buf = f.rest;
        onFrame(f.code, f.body);
      }
    } catch (e) { sock.destroy(e); }
  });
}
function connectTcp(host, port, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    const s = net.connect({ host, port });
    const t = setTimeout(() => { s.destroy(); reject(new Error('timed out')); }, timeoutMs);
    s.once('connect', () => { clearTimeout(t); s.setNoDelay(true); resolve(s); });
    s.once('error', (e) => { clearTimeout(t); reject(e); });
  });
}

// ---------- Client ----------
class SlskClient extends EventEmitter {
  /** opts: { username, password, port (listen, default 2234), server: {host, port} } */
  constructor(opts) {
    super();
    this.opts = { port: 2234, server: SERVER, ...opts };
    this.server = null;
    this.listener = null;
    this.loggedIn = false;
    this.token = crypto.randomInt(1, 2 ** 30);
    this.peers = new Map();        // user → open 'P' socket
    this.addrWait = new Map();     // user → [resolve]
    this.pierceWait = new Map();   // token → { resolve, reject, type, user }
    this.searches = new Set();     // live search tokens
    this.downloads = new Map();    // `${user}\n${file}` → download state
    this.byTransfer = new Map();   // transfer token → download state
    this.folderWait = new Map();   // `${user}\n${folder}` → resolve(files)
  }
  nextToken() { this.token = (this.token + 1) % 2 ** 31 || 1; return this.token; }

  // Log in (and start listening for peers). Resolves with { motd, ip }.
  async connect() {
    if (this.loggedIn) return this.info;
    if (this.connecting) return this.connecting;
    this.connecting = (async () => {
      const { username, password } = this.opts;
      if (!username || !password) throw new Error('Enter a Soulseek username and password in Settings first.');
      await this.listen();
      const sock = await connectTcp(this.opts.server.host, this.opts.server.port, 15000).catch((e) => {
        throw new Error(`Couldn't reach the Soulseek server (${e.message}).`);
      });
      this.server = sock;
      sock.setKeepAlive(true, 60000);
      const result = new Promise((resolve, reject) => { this.loginWait = { resolve, reject }; });
      framer(sock, 4, (code, body) => this.onServer(code, body));
      sock.on('close', () => {
        const was = this.loggedIn;
        this.loggedIn = false;
        this.server = null;
        if (this.loginWait) { this.loginWait.reject(new Error('The Soulseek server closed the connection.')); this.loginWait = null; }
        if (was) this.emit('status', { online: false, message: this.kicked || 'Disconnected from Soulseek.' });
      });
      sock.on('error', () => {});
      sock.write(msg.login(username, password));
      let timer;
      const info = await Promise.race([result, new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('The Soulseek server didn\'t answer the login.')), 20000); })])
        .finally(() => clearTimeout(timer));
      this.loggedIn = true;
      this.info = info;
      sock.write(msg.setWaitPort(this.port));
      sock.write(msg.sharedFoldersFiles(0, 0));
      sock.write(msg.setStatus(2)); // online
      sock.write(msg.haveNoParent(true));
      this.emit('status', { online: true, message: `Logged in as ${username}` });
      return info;
    })();
    try { return await this.connecting; } catch (e) { this.close(); throw e; } finally { this.connecting = null; }
  }
  close() {
    if (this.server) this.server.destroy();
    if (this.listener) this.listener.close();
    for (const s of this.peers.values()) s.destroy();
    this.peers.clear();
    this.server = null;
    this.listener = null;
    this.loggedIn = false;
  }
  // Listen for peers on the first free port from opts.port.
  listen() {
    if (this.listener) return Promise.resolve();
    const tryPort = (port, left) => new Promise((resolve, reject) => {
      const srv = net.createServer((s) => this.onIncoming(s));
      srv.once('error', (e) => (left > 0 && e.code === 'EADDRINUSE' ? tryPort(port + 1, left - 1).then(resolve, reject) : reject(e)));
      srv.listen(port, () => { this.listener = srv; this.port = srv.address().port; resolve(); });
    });
    return tryPort(this.opts.port, this.opts.port === 0 ? 0 : 5);
  }

  // ----- Server messages -----
  onServer(code, body) {
    const r = new Reader(body);
    switch (code) {
      case 1: { // Login
        const ok = r.bool();
        const w = this.loginWait;
        this.loginWait = null;
        if (!w) return;
        if (!ok) {
          const reason = r.str();
          const why = { INVALIDPASS: 'Wrong password for that username.', INVALIDUSERNAME: 'That username isn\'t allowed.', INVALIDVERSION: 'The server rejected this client version.', SVRFULL: 'The Soulseek server is full; try again later.', SVRPRIVATE: 'The Soulseek server is private.' }[reason];
          return w.reject(new Error(why || `Login refused: ${reason}`));
        }
        const motd = r.str();
        const ip = ipOf(r.u32());
        return w.resolve({ motd, ip });
      }
      case 3: { // GetPeerAddress
        const user = r.str();
        const ip = ipOf(r.u32());
        const port = r.u32();
        for (const res of this.addrWait.get(user) || []) res({ ip, port });
        this.addrWait.delete(user);
        return;
      }
      case 18: { // ConnectToPeer: a user wants us to connect to them
        const user = r.str();
        const type = r.str();
        const ip = ipOf(r.u32());
        const port = r.u32();
        const token = r.u32();
        return this.answerConnectToPeer(user, type, ip, port, token);
      }
      case 41: // Relogged: the same account logged in somewhere else
        this.kicked = 'Logged out: this Soulseek account signed in somewhere else.';
        return;
      case 1001: { // CantConnectToPeer
        const token = r.u32();
        const w = this.pierceWait.get(token);
        if (w) { this.pierceWait.delete(token); w.reject(new Error('The user couldn\'t connect to us')); }
        return;
      }
      case 142: { // ChangePassword: the server's answer is the new password
        const pass = r.str();
        const w = this.passWait;
        this.passWait = null;
        if (w) w.resolve(pass);
        return undefined;
      }
      default: // everything else (rooms, distributed network, stats) isn't used
    }
  }
  // We connect to them and send PierceFireWall with their token; then the socket is theirs to talk on.
  async answerConnectToPeer(user, type, ip, port, token) {
    try {
      const s = await connectTcp(ip, port, 10000);
      s.write(msg.pierceFireWall(token));
      if (type === 'P') this.adoptPeer(s, user);
      else if (type === 'F') this.adoptFile(s, user);
      else s.destroy(); // 'D' (distributed network) isn't used
    } catch {
      if (this.server && this.loggedIn) this.server.write(msg.cantConnectToPeer(token, user));
    }
  }

  // ----- Incoming connections -----
  onIncoming(s) {
    s.setNoDelay(true);
    s.on('error', () => {});
    s.setTimeout(60000, () => s.destroy());
    let pending = Buffer.alloc(0);
    const onData = (chunk) => {
      pending = pending.length ? Buffer.concat([pending, chunk]) : chunk;
      let f;
      try { f = takeFrame(pending, 1); } catch { s.destroy(); return; }
      if (!f) return;
      // The first message says what the socket is for; the bytes after it belong to that stream.
      s.removeListener('data', onData);
      const r = new Reader(f.body);
      try {
        if (f.code === 0) { // PierceFireWall: answers a ConnectToPeer of ours
          const w = this.pierceWait.get(r.u32());
          if (!w) return s.destroy();
          return w.resolve({ sock: s, leftover: f.rest });
        }
        if (f.code === 1) { // PeerInit
          const user = r.str();
          const type = r.str();
          if (type === 'P') return this.adoptPeer(s, user, f.rest);
          if (type === 'F') return this.adoptFile(s, user, f.rest);
        }
      } catch {}
      s.destroy();
    };
    s.on('data', onData);
  }

  // A peer ('P') socket: search results, transfer requests, queue answers.
  adoptPeer(s, user, leftover) {
    s.setTimeout(0);
    s.on('error', () => {});
    const cur = user && this.peers.get(user);
    if (user && (!cur || cur.destroyed)) {
      this.peers.set(user, s);
      s.on('close', () => { if (this.peers.get(user) === s) this.peers.delete(user); });
    }
    let buf = leftover && leftover.length ? leftover : Buffer.alloc(0);
    const drain = () => {
      try {
        for (;;) {
          const f = takeFrame(buf, 4);
          if (!f) break;
          buf = f.rest;
          this.onPeer(s, user, f.code, f.body);
        }
      } catch { s.destroy(); }
    };
    s.on('data', (chunk) => { buf = buf.length ? Buffer.concat([buf, chunk]) : chunk; drain(); });
    if (buf.length) drain();
    // Idle peer sockets that aren't ours to keep close after a while.
    s.setTimeout(10 * 60000, () => s.destroy());
  }
  onPeer(s, user, code, body) {
    const r = new Reader(body);
    switch (code) {
      case 9: { // FileSearchResponse
        let res;
        try { res = parseSearchResponse(body); } catch { return; }
        if (!this.searches.has(res.token)) return;
        this.emit('results', res);
        return;
      }
      case 37: { // FolderContentsResponse
        let res;
        try { res = parseFolderContents(body); } catch { return; }
        const w = this.folderWait.get(`${user}\n${res.folder}`);
        if (w) { this.folderWait.delete(`${user}\n${res.folder}`); w(res.files); }
        return;
      }
      case 4: s.write(msg.sharedFileList()); return; // GetShareFileList: we share nothing
      case 15: s.write(msg.userInfo()); return;       // UserInfoRequest
      case 40: { // TransferRequest: they're ready to upload a file we queued
        const dir = r.u32();
        const token = r.u32();
        const file = r.str();
        const size = dir === 1 ? r.u64() : null;
        const d = this.downloads.get(`${user}\n${file}`);
        if (dir !== 1 || !d || d.finished) { s.write(msg.transferResponse(token, false, 'Cancelled')); return; }
        s.write(msg.transferResponse(token, true));
        d.token = token;
        if (size != null) d.size = size;
        this.byTransfer.set(token, d);
        d.update('connecting', 'Starting transfer…');
        return;
      }
      case 44: { // PlaceInQueueResponse
        const file = r.str();
        const place = r.u32();
        const d = this.downloads.get(`${user}\n${file}`);
        if (d && d.state === 'queued') d.update('queued', `Queued · place ${place}`, { place });
        return;
      }
      case 46: { // UploadFailed
        const d = this.downloads.get(`${user}\n${r.str()}`);
        if (d && !d.finished) d.fail(new Error('The upload failed on their side.'), true);
        return;
      }
      case 50: { // UploadDenied
        const file = r.str();
        const reason = r.str();
        const d = this.downloads.get(`${user}\n${file}`);
        if (d && !d.finished) d.fail(new Error(`${user} declined: ${reason}`), false);
        return;
      }
      default:
    }
  }

  // A file ('F') socket: uploader sends uint32 token, we send uint64 offset, then the file's bytes.
  adoptFile(s, user, leftover) {
    s.setTimeout(0);
    s.on('error', () => {});
    let head = leftover && leftover.length ? leftover : Buffer.alloc(0);
    let d = null;
    const onData = (chunk) => {
      if (d) return d.write(chunk);
      head = head.length ? Buffer.concat([head, chunk]) : chunk;
      if (head.length < 4) return;
      const token = head.readUInt32LE(0);
      d = this.byTransfer.get(token);
      if (!d || d.finished) { s.destroy(); return; }
      d.attach(s);
      const rest = head.subarray(4);
      head = null;
      if (rest.length) d.write(rest);
    };
    s.on('data', onData);
    s.on('close', () => { if (d) d.detached(s); });
    if (head.length) onData(Buffer.alloc(0));
  }

  // ----- Reaching a user -----
  getPeerAddress(user) {
    return new Promise((resolve) => {
      if (!this.addrWait.has(user)) this.addrWait.set(user, []);
      this.addrWait.get(user).push(resolve);
      this.server.write(msg.getPeerAddress(user));
      setTimeout(() => resolve({ ip: '0.0.0.0', port: 0 }), 10000).unref();
    });
  }
  // An open 'P' socket to user: reuse one, else direct and through the server at once, first wins.
  async peer(user) {
    const open = this.peers.get(user);
    if (open && !open.destroyed) return open;
    if (!this.loggedIn) await this.connect();
    const direct = (async () => {
      const { ip, port } = await this.getPeerAddress(user);
      if (!port || ip === '0.0.0.0') throw new Error('offline');
      const s = await connectTcp(ip, port, 8000);
      s.write(msg.peerInit(this.opts.username, 'P', 0));
      return s;
    })();
    const token = this.nextToken();
    const viaServer = new Promise((resolve, reject) => {
      this.pierceWait.set(token, { resolve: ({ sock, leftover }) => { sock.slskLeftover = leftover; resolve(sock); }, reject });
      this.server.write(msg.connectToPeer(token, user, 'P'));
      setTimeout(() => { if (this.pierceWait.delete(token)) reject(new Error('timed out')); }, 20000).unref();
    });
    let s;
    try {
      s = await Promise.any([direct, viaServer]);
    } catch {
      throw new Error(`Couldn't connect to ${user}: they may be offline, or both of you are behind routers that block it.`);
    }
    this.pierceWait.delete(token);
    // The loser, if it connects later, isn't needed.
    direct.then((x) => x !== s && x.destroy(), () => {});
    viaServer.then((x) => x !== s && x.destroy(), () => {});
    if (!this.peers.has(user) || this.peers.get(user).destroyed) this.adoptPeer(s, user, s.slskLeftover);
    return this.peers.get(user);
  }

  /** The files in one of a user's folders (with sizes), e.g. for a slsk://user/folder/ link. */
  async folderContents(user, folder) {
    const s = await this.peer(user);
    return new Promise((resolve, reject) => {
      const key = `${user}\n${folder}`;
      const t = setTimeout(() => { this.folderWait.delete(key); reject(new Error(`${user} didn't send the folder's contents.`)); }, 30000);
      t.unref();
      this.folderWait.set(key, (files) => { clearTimeout(t); resolve(files); });
      s.write(msg.folderContentsRequest(this.nextToken(), folder));
    });
  }

  // ----- Searching -----
  /** Starts a search; results arrive as 'results' events with this token. → token */
  /** Changes this account's password on the Soulseek server (logged in). → the new password, as the server has it. */
  changePassword(pass) {
    if (!this.server || !this.loggedIn) return Promise.reject(new Error('Not logged in to Soulseek.'));
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => { if (this.passWait) { this.passWait = null; reject(new Error("The Soulseek server didn't answer.")); } }, 15000);
      this.passWait = { resolve: (v) => { clearTimeout(t); resolve(v); } };
      this.server.write(msg.changePassword(String(pass)));
    });
  }
  async search(query) {
    if (!this.loggedIn) await this.connect();
    const token = this.nextToken();
    this.searches.add(token);
    this.server.write(msg.fileSearch(token, query));
    return token;
  }
  stopSearch(token) { this.searches.delete(token); }

  // ----- Downloading -----
  /**
   * Downloads one file: queue it with the user, wait for their turn, receive it into dest (resuming a
   * partial file). onUpdate({ state, text, received, size, place }). Returns dest. cancel() via handle.
   */
  download(user, file, size, dest, onUpdate = () => {}) {
    const key = `${user}\n${file}`;
    const old = this.downloads.get(key);
    if (old && !old.finished) return old;
    const part = `${dest}.part`;
    const d = { user, file, size, dest, state: 'starting', received: 0, finished: false, sock: null, out: null };
    d.promise = new Promise((resolve, reject) => { d.resolve = resolve; d.reject = reject; });
    d.update = (state, text, extra = {}) => { d.state = state; onUpdate({ state, text, received: d.received, size: d.size, ...extra }); };
    const end = () => {
      d.finished = true;
      clearInterval(d.timer);
      this.downloads.delete(key);
      if (d.token != null) this.byTransfer.delete(d.token);
      if (d.out) d.out.end();
    };
    d.fail = (err) => { if (d.finished) return; end(); if (d.sock) d.sock.destroy(); d.reject(err); };
    d.cancel = () => d.fail(new Error('Cancelled'));
    d.attach = (s) => {
      d.sock = s;
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      let offset = 0;
      try { offset = Math.min(fs.statSync(part).size, d.size); } catch {}
      d.received = offset;
      d.out = fs.createWriteStream(part, { flags: offset ? 'r+' : 'w', start: offset });
      d.out.on('error', (e) => d.fail(e));
      const w = Buffer.alloc(8);
      w.writeBigUInt64LE(BigInt(offset));
      s.write(w);
      d.update('downloading', 'Downloading');
      if (offset >= d.size) d.complete();
    };
    d.write = (chunk) => {
      if (d.finished) return;
      const take = chunk.subarray(0, Math.max(0, d.size - d.received));
      d.received += take.length;
      d.out.write(take);
      onUpdate({ state: 'downloading', received: d.received, size: d.size });
      if (d.received >= d.size) d.complete();
    };
    d.complete = () => {
      if (d.finished) return;
      const out = d.out;
      end();
      if (d.sock) d.sock.end();
      out.once('close', () => {
        try { fs.renameSync(part, dest); } catch (e) { return d.reject(e); }
        d.resolve(dest);
      });
    };
    d.detached = (s) => {
      if (d.finished || d.sock !== s) return;
      // Connection dropped mid-file: back to waiting; they usually retry, and we resume from the offset.
      if (d.out) { d.out.end(); d.out = null; }
      d.sock = null;
      d.update('queued', `Connection dropped at ${Math.round((d.received / (d.size || 1)) * 100)}%; waiting for them to resume…`);
    };
    this.downloads.set(key, d);
    (async () => {
      try {
        d.update('connecting', `Connecting to ${user}…`);
        const s = await this.peer(user);
        if (d.finished) return;
        s.write(msg.queueUpload(file));
        d.update('queued', 'Queued with the user; waiting for a free slot…');
        // Ask our place in their queue now and then (and re-queue: some clients forget after a reconnect).
        d.timer = setInterval(async () => {
          if (d.finished || d.state !== 'queued') return;
          try { const p = await this.peer(user); p.write(msg.placeInQueueRequest(file)); } catch {}
        }, 45000);
        d.timer.unref();
        setTimeout(() => { if (!d.finished && d.state === 'queued' && !s.destroyed) s.write(msg.placeInQueueRequest(file)); }, 3000).unref();
      } catch (e) { d.fail(e); }
    })();
    return d;
  }
}

module.exports = { SlskClient, Writer, Reader, msg, frame32, frame8, takeFrame, parseSearchResponse, parseFolderContents, groupResponse, folderScore,
  readFileEntry, ipOf, ipNum, baseName, folderOf, AUDIO, LOSSLESS, SERVER };
