// Discord Rich Presence: what you're playing in Nabbit on your Discord profile ("Listening to Nabbit"),
// with your Nabbit as the picture. Talks to the Discord app on this PC through its local pipe
// (\\?\pipe\discord-ipc-N): no Discord sign-in, no bot. Nothing from npm: the pipe's framing is
// 8 bytes (op, length; little-endian int32) then JSON.
'use strict';
const net = require('net');
const path = require('path');
const crypto = require('crypto');

// ---------- Framing ----------
const OP = { HANDSHAKE: 0, FRAME: 1, CLOSE: 2, PING: 3, PONG: 4 };
function encode(op, obj) {
  const body = Buffer.from(JSON.stringify(obj), 'utf8');
  const head = Buffer.alloc(8);
  head.writeInt32LE(op, 0);
  head.writeInt32LE(body.length, 4);
  return Buffer.concat([head, body]);
}
/** A reader for the pipe: feed it chunks; it calls onMessage(op, json) for each whole message. */
function decoder(onMessage) {
  let buf = Buffer.alloc(0);
  return (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    while (buf.length >= 8) {
      const op = buf.readInt32LE(0), len = buf.readInt32LE(4);
      if (len < 0 || len > 1 << 20) { buf = Buffer.alloc(0); return; } // garbage: drop it
      if (buf.length < 8 + len) return;
      const body = buf.subarray(8, 8 + len);
      buf = buf.subarray(8 + len);
      let json = null;
      try { json = JSON.parse(body.toString('utf8')); } catch { /* not JSON */ }
      onMessage(op, json);
    }
  };
}
function pipePath(i, platform = process.platform, env = process.env) {
  if (platform === 'win32') return `\\\\?\\pipe\\discord-ipc-${i}`;
  const dir = env.XDG_RUNTIME_DIR || env.TMPDIR || env.TMP || env.TEMP || '/tmp';
  return path.posix.join(dir.replace(/\/$/, ''), `discord-ipc-${i}`); // a Unix path, whatever system builds it
}

// ---------- What Discord shows ----------
// Discord wants 2–128 characters in its text fields.
const text = (s, max = 128) => { s = String(s || '').replace(/\s+/g, ' ').trim(); if (!s) return null; if (s.length < 2) s += ' '; return s.length > max ? `${s.slice(0, max - 1)}…` : s; };
const https = (u) => (typeof u === 'string' && /^https:\/\/\S+$/i.test(u) && u.length <= 256 ? u : null);
// The ready-made Nabbits uploaded to Nabbit's Discord app: one per accent colour (scripts/discord-assets).
const PRESETS = ['ff2a1f', 'ff7a1a', 'ffc21a', '2ee66b', '1ad9c4', '3d8bff', '9b5cff', 'ff3fa4'];
/** The ready-made Nabbit closest to a colour (#rrggbb) → its asset key, e.g. nabbit_ff2a1f. */
function presetFor(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
  if (!m) return `nabbit_${PRESETS[0]}`;
  const rgb = (h) => [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [r, g, b] = rgb(m[1].toLowerCase());
  let best = PRESETS[0], bd = Infinity;
  for (const p of PRESETS) { const [R, G, B] = rgb(p); const d = 2 * (r - R) ** 2 + 4 * (g - G) ** 2 + 3 * (b - B) ** 2; if (d < bd) { bd = d; best = p; } }
  return `nabbit_${best}`;
}
/** A song's own page to play it on: YouTube Music / SoundCloud links only. */
// The Speed slider moves the pitch with the tempo (a sample-rate change): how far, in semitones, after
// the title (" (+2.0 st)"); nothing at 100 %.
function stLabel(speed) {
  const st = Number(speed) > 0 ? 12 * Math.log2(Number(speed)) : 0;
  const r = Math.round(st * 10) / 10;
  if (!r) return '';
  return ` (${r > 0 ? '+' : '−'}${Math.abs(r).toFixed(1)} st)`;
}
function playLink(song) {
  const u = String((song && song.url) || '');
  const yt = /(?:youtube\.com\/watch\?(?:.*&)?v=|youtu\.be\/)([\w-]{11})/.exec(u);
  if (yt) return { label: 'Play on YouTube Music', url: `https://music.youtube.com/watch?v=${yt[1]}` };
  if (/^https:\/\/(?:www\.|m\.)?soundcloud\.com\/[^/\s]+\/[^/\s?]+/i.test(u)) return { label: 'Play on SoundCloud', url: u.split('?')[0] };
  return null;
}
/**
 * The activity for Discord, or null for none.
 *   song: { title, artist, album, year, duration (s), position (s), playing, rate, stream, url, art, pausedAt (ms) } or null
 *   tools: { text, sub, since (ms) } or null (what the Toolbox is doing)
 *   o: { mode: 'off'|'songs'|'tools', avatar (https URL of your Nabbit, or null), preset (asset key),
 *        album, time, play (booleans), getUrl (Nabbit's page, or ''), now (ms) }
 */
function activity(song, tools, o = {}) {
  const now = o.now || Date.now();
  if (!o.mode || o.mode === 'off') return null;
  const me = o.avatar || o.preset || presetFor('');
  const buttons = [];
  if (song && song.title) {
    // Paused a while: nothing (Discord would keep saying you're listening).
    if (!song.playing && song.pausedAt && now - song.pausedAt > 5 * 60 * 1000) return toolsActivity();
    const rate = Number(song.rate) > 0 ? Number(song.rate) : 1;
    // Title, then the artist, then "album - year" (the picture's hover text, shown as the third line).
    // The member list shows the artist: "Listening to <artist>" (status_display_type 1 = state).
    const a = {
      type: 2, // Listening to …
      details: text(song.title + stLabel(song.speed)),
      state: text(song.artist || (song.stream ? 'Streaming' : 'From my library')),
      status_display_type: 1,
      assets: {},
      instance: false,
    };
    // The cover: a streamed song's artwork, or your own song's (main.js finds a public https copy).
    const cover = https(song.art);
    const year = Number(song.year) >= 1000 && Number(song.year) <= 9999 ? String(song.year) : '';
    const album = o.album !== false ? text([song.album, year].filter(Boolean).join(' - ')) : null;
    if (cover) {
      a.assets.large_image = cover;
      if (album) a.assets.large_text = album;
      a.assets.small_image = me;
      a.assets.small_text = 'Nabbit';
    } else {
      a.assets.large_image = me;
      a.assets.large_text = album || 'Nabbit';
    }
    if (o.time !== false && song.playing && Number(song.duration) > 0) {
      const start = Math.round(now - (Number(song.position) || 0) * 1000 / rate);
      a.timestamps = { start, end: Math.round(start + Number(song.duration) * 1000 / rate) };
    }
    if (o.play !== false && song.stream) { const b = playLink(song); if (b) buttons.push(b); }
    if (https(o.getUrl)) buttons.push({ label: 'Get Nabbit', url: o.getUrl });
    if (buttons.length) a.buttons = buttons.slice(0, 2);
    return a;
  }
  return toolsActivity();
  function toolsActivity() {
    if (o.mode !== 'tools' || !tools || !tools.text) return null;
    const a = { type: 0, details: text(tools.text), state: text(tools.sub) || undefined, assets: { large_image: me, large_text: 'Nabbit' }, instance: false };
    if (tools.since) a.timestamps = { start: Math.round(tools.since) };
    if (https(o.getUrl)) a.buttons = [{ label: 'Get Nabbit', url: o.getUrl }];
    if (!a.state) delete a.state;
    return a;
  }
}
/** What the Toolbox is doing, from the running jobs' types → { text, sub } or null. */
const VERB = { download: 'Downloading', album: 'Downloading', playlist: 'Downloading', quick: 'Downloading', thumbnail: 'Downloading', slsk: 'Downloading', 'slsk-batch': 'Downloading',
  convert: 'Converting', chain: 'Converting', trim: 'Trimming', compress: 'Compressing', master: 'Mastering' };
function toolsText(types) {
  const by = new Map();
  for (const t of types || []) { const v = VERB[t] || 'Working on'; by.set(v, (by.get(v) || 0) + 1); }
  if (!by.size) return null;
  const parts = [...by.entries()].sort((a, b) => b[1] - a[1]);
  const say = ([v, n]) => `${v} ${n} ${n === 1 ? 'file' : 'files'}`;
  return { text: say(parts[0]), sub: parts.length > 1 ? parts.slice(1).map(say).join(' · ') : 'in Nabbit' };
}

// An activity without its times (compared on their own: closeTimes).
const sameKey = (a) => JSON.stringify(a ? { ...a, timestamps: undefined } : null);
function closeTimes(a, b) {
  const x = (a && a.timestamps) || {}, y = (b && b.timestamps) || {};
  for (const k of ['start', 'end']) {
    if ((x[k] == null) !== (y[k] == null)) return false;
    if (x[k] != null && Math.abs(x[k] - y[k]) >= 2000) return false;
  }
  return true;
}

// ---------- The connection ----------
// Connects when there's something to show, keeps trying (every 15 s) while Discord isn't running,
// and sends the newest activity once connected. set(null) clears it.
class Presence {
  constructor({ connect = (p) => net.createConnection(p), log = () => {} } = {}) {
    this.connectFn = connect; this.log = log;
    this.appId = ''; this.sock = null; this.ready = false; this.want = undefined; this.sent = undefined; this.timer = null; this.closed = false;
  }
  setApp(id) {
    id = /^\d{15,25}$/.test(String(id || '')) ? String(id) : '';
    if (id === this.appId) return;
    this.appId = id;
    this.drop();
    this.kick();
  }
  set(a) {
    this.want = a || null;
    if (this.ready) this.flush();
    else this.kick();
  }
  kick() {
    if (this.sock || this.closed || !this.appId || !this.want) return;
    clearTimeout(this.timer); this.timer = null;
    this.tryPipe(0);
  }
  tryPipe(i) {
    if (i > 9) { this.retry(); return; }
    const sock = this.connectFn(pipePath(i));
    this.sock = sock;
    let opened = false;
    sock.on('connect', () => { opened = true; sock.write(encode(OP.HANDSHAKE, { v: 1, client_id: this.appId })); });
    sock.on('data', decoder((op, msg) => {
      if (op === OP.PING) { sock.write(encode(OP.PONG, msg || {})); return; }
      if (op === OP.CLOSE) { this.log(`Discord closed the connection: ${(msg && msg.message) || ''}`); sock.destroy(); return; }
      if (msg && msg.evt === 'READY') { this.ready = true; this.sent = undefined; this.sentWant = undefined; this.flush(); return; }
      if (msg && msg.evt === 'ERROR') this.log(`Discord: ${(msg.data && msg.data.message) || 'error'}`);
    }));
    sock.on('error', () => {});
    sock.on('close', () => {
      if (this.sock !== sock) return;
      this.sock = null; this.ready = false;
      if (!opened) this.tryPipe(i + 1); // not this one: the next pipe
      else this.retry();
    });
  }
  retry() {
    clearTimeout(this.timer);
    if (this.closed || !this.appId) return;
    this.timer = setTimeout(() => { this.timer = null; this.kick(); }, 15000);
  }
  // Discord takes about 5 updates in 20 s and quietly drops the rest (it then shows an old song), so
  // they go at most one every GAP ms: changes in between are held, and the newest is sent when the gap
  // is up. A song's times moved by under 2 s (the same song, reported again) aren't a change.
  flush() {
    if (!this.ready || !this.sock) return;
    const key = sameKey(this.want);
    if (key === this.sent && closeTimes(this.want, this.sentWant)) return;
    const wait = (this.sentAt || 0) + Presence.GAP - Date.now();
    if (wait > 0) {
      if (!this.paceTimer) this.paceTimer = setTimeout(() => { this.paceTimer = null; this.flush(); }, wait);
      return;
    }
    this.sent = key;
    this.sentWant = this.want;
    this.sentAt = Date.now();
    this.sock.write(encode(OP.FRAME, { cmd: 'SET_ACTIVITY', args: { pid: process.pid, activity: this.want || null }, nonce: crypto.randomUUID() }));
  }
  drop() {
    clearTimeout(this.timer); this.timer = null;
    clearTimeout(this.paceTimer); this.paceTimer = null;
    if (this.sock) { const s = this.sock; this.sock = null; this.ready = false; try { s.destroy(); } catch { /* gone */ } }
  }
  close() {
    if (this.ready && this.sock) { try { this.sock.write(encode(OP.FRAME, { cmd: 'SET_ACTIVITY', args: { pid: process.pid, activity: null }, nonce: crypto.randomUUID() })); } catch { /* gone */ } }
    this.closed = true;
    this.drop();
  }
}

Presence.GAP = 4500;

module.exports = { OP, encode, decoder, pipePath, presetFor, playLink, activity, toolsText, stLabel, Presence, PRESETS };
