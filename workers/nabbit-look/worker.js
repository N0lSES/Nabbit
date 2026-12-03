// Nabbit's look server (a Cloudflare Worker): everyone's dressed-up Nabbit for their Discord status.
// Discord can only show a picture that's online, so Nabbit sends the little pixel grid of how yours
// looks (40 × 40 at most, 16 colours at most: nothing else fits), it's kept under a name made from its
// own contents, and Discord fetches the picture from that address.
//
//   POST /n         { w, h, pal: ['#rrggbb', …], px: base64 (w × h bytes: 0 = empty, k = pal[k - 1]) }
//                   → { url }   (the same look always gets the same address)
//   GET  /n/<key>.png           → 512 × 512 PNG, him on a dark square (cached for a year)
//   POST /a         { w, h, pal, frames: [base64 …] (≤ 24, one palette), delays: [centiseconds] }
//                   → { url }   (his status badge: dancing to a song, or asleep)
//   GET  /a/<key>.gif           → 240 × 240 animated GIF, him on a dark square (cached for a year)
//
// Storage: a KV namespace bound as LOOKS (wrangler.toml). Only these grids are kept, nothing else.

const MAX = 48, MAX_COLOURS = 16, SIZE = 512, BG = [0x14, 0x12, 0x18];
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' } });

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { headers: { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST, GET', 'access-control-allow-headers': 'content-type' } });
    if (req.method === 'POST' && url.pathname === '/n') return save(req, env, url);
    const m = /^\/n\/([0-9a-f]{20})\.png$/.exec(url.pathname);
    if ((req.method === 'GET' || req.method === 'HEAD') && m) return picture(m[1], env, req);
    if (req.method === 'POST' && url.pathname === '/a') return saveAnim(req, env, url);
    const a = /^\/a\/([0-9a-f]{20})\.gif$/.exec(url.pathname);
    if ((req.method === 'GET' || req.method === 'HEAD') && a) return animation(a[1], env, req);
    if (url.pathname === '/') return new Response('Nabbit look server: pictures of Nabbits for Discord statuses.\n', { headers: { 'content-type': 'text/plain' } });
    return new Response('Not found', { status: 404 });
  },
};

/** A posted look → checked, tidied → { w, h, pal, px (Uint8Array) } or an error message. */
export function checkLook(o) {
  if (!o || typeof o !== 'object') return 'Not a look.';
  const w = Number(o.w), h = Number(o.h);
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 8 || h < 8 || w > MAX || h > MAX) return 'Wrong size.';
  if (!Array.isArray(o.pal) || o.pal.length < 1 || o.pal.length > MAX_COLOURS || !o.pal.every((c) => /^#[0-9a-f]{6}$/i.test(c))) return 'Wrong colours.';
  let px;
  try { px = Uint8Array.from(atob(String(o.px || '')), (c) => c.charCodeAt(0)); } catch { return 'Wrong pixels.'; }
  if (px.length !== w * h || px.some((k) => k > o.pal.length)) return 'Wrong pixels.';
  if (!px.some((k) => k > 0)) return 'Empty.';
  return { w, h, pal: o.pal.map((c) => c.toLowerCase()), px };
}
const b64 = (u8) => { let s = ''; for (const b of u8) s += String.fromCharCode(b); return btoa(s); };
/** The address name for a look: from its own contents (the same look → the same name). */
export async function keyOf(look) {
  const text = `${look.w}x${look.h}|${look.pal.join(',')}|${b64(look.px)}`;
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return [...d.slice(0, 10)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function save(req, env, url) {
  if (Number(req.headers.get('content-length') || 0) > 16000) return json({ error: 'Too big.' }, 413);
  let body;
  try { body = await req.json(); } catch { return json({ error: 'Not JSON.' }, 400); }
  const look = checkLook(body);
  if (typeof look === 'string') return json({ error: look }, 400);
  const key = await keyOf(look);
  if (!(await env.LOOKS.get(key))) await env.LOOKS.put(key, JSON.stringify({ w: look.w, h: look.h, pal: look.pal, px: b64(look.px) }));
  return json({ url: `${url.origin}/n/${key}.png` });
}

async function picture(key, env, req) {
  const raw = await env.LOOKS.get(key);
  if (!raw) return new Response('Not found', { status: 404 });
  const look = checkLook(JSON.parse(raw));
  if (typeof look === 'string') return new Response('Broken', { status: 500 });
  const png = await render(look);
  return new Response(req.method === 'HEAD' ? null : png, { headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=31536000, immutable', 'access-control-allow-origin': '*' } });
}

/** The look drawn big: whole pixels (nearest), centred on the dark square, like the app's own picture. */
export async function render(look, size = SIZE) {
  const cols = look.pal.map((c) => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)]);
  const scale = Math.floor((size - 52) / Math.max(look.w, look.h)); // a 26 px border, as the app draws it
  const ox = Math.floor((size - look.w * scale) / 2), oy = Math.floor((size - look.h * scale) / 2);
  const row = 1 + size * 3, raw = new Uint8Array(row * size);
  for (let y = 0; y < size; y++) {
    raw[y * row] = 0; // no filter
    const gy = Math.floor((y - oy) / scale);
    for (let x = 0; x < size; x++) {
      const gx = Math.floor((x - ox) / scale);
      let c = BG;
      if (gx >= 0 && gy >= 0 && gx < look.w && gy < look.h && y >= oy && x >= ox) { const k = look.px[gy * look.w + gx]; if (k) c = cols[k - 1]; }
      const i = y * row + 1 + x * 3;
      raw[i] = c[0]; raw[i + 1] = c[1]; raw[i + 2] = c[2];
    }
  }
  return png(size, size, raw);
}

// ---------- PNG (RGB, 8-bit) ----------
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (bytes) => { let c = 0xffffffff; for (const b of bytes) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
function chunk(type, data) {
  const t = new TextEncoder().encode(type);
  const body = new Uint8Array(t.length + data.length); body.set(t); body.set(data, t.length);
  return Uint8Array.from([...u32(data.length), ...body, ...u32(crc32(body))]);
}
async function deflate(bytes) {
  const cs = new CompressionStream('deflate'); // zlib-wrapped, as PNG wants
  const out = new Response(new Blob([bytes]).stream().pipeThrough(cs));
  return new Uint8Array(await out.arrayBuffer());
}
async function png(w, h, raw) {
  const ihdr = Uint8Array.from([...u32(w), ...u32(h), 8, 2, 0, 0, 0]);
  const parts = [Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', await deflate(raw)), chunk('IEND', new Uint8Array(0))];
  const total = parts.reduce((s, p) => s + p.length, 0), out = new Uint8Array(total);
  let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

// ---------- Animated badges (/a) ----------
/** A posted animation → checked → { w, h, pal, frames: [Uint8Array], delays } or an error message. */
export function checkAnim(o) {
  if (!o || typeof o !== 'object' || !Array.isArray(o.frames) || !o.frames.length || o.frames.length > 24) return 'Not an animation.';
  if (!Array.isArray(o.delays) || o.delays.length !== o.frames.length) return 'Wrong timing.';
  const frames = [];
  let head = null;
  for (const f of o.frames) {
    const look = checkLook({ w: o.w, h: o.h, pal: o.pal, px: f });
    if (typeof look === 'string') return look;
    head = look;
    frames.push(look.px);
  }
  const delays = o.delays.map((d) => Math.max(2, Math.min(500, Math.round(Number(d) || 10))));
  return { w: head.w, h: head.h, pal: head.pal, frames, delays };
}
async function saveAnim(req, env, url) {
  if (Number(req.headers.get('content-length') || 0) > 90000) return json({ error: 'Too big.' }, 413);
  let body;
  try { body = await req.json(); } catch { return json({ error: 'Not JSON.' }, 400); }
  const an = checkAnim(body);
  if (typeof an === 'string') return json({ error: an }, 400);
  const stored = { w: an.w, h: an.h, pal: an.pal, frames: an.frames.map(b64), delays: an.delays };
  const text = JSON.stringify(stored);
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  const key = [...d.slice(0, 10)].map((b) => b.toString(16).padStart(2, '0')).join('');
  if (!(await env.LOOKS.get(`a:${key}`))) await env.LOOKS.put(`a:${key}`, text);
  return json({ url: `${url.origin}/a/${key}.gif` });
}
async function animation(key, env, req) {
  const cache = caches.default;
  const hit = await cache.match(req.url);
  if (hit) return req.method === 'HEAD' ? new Response(null, hit) : hit;
  const raw = await env.LOOKS.get(`a:${key}`);
  if (!raw) return new Response('Not found', { status: 404 });
  const o = JSON.parse(raw);
  const an = checkAnim({ ...o });
  if (typeof an === 'string') return new Response('Broken', { status: 500 });
  const res = new Response(gif(an, 5), { headers: { 'content-type': 'image/gif', 'cache-control': 'public, max-age=31536000, immutable', 'access-control-allow-origin': '*' } });
  await cache.put(req.url, res.clone());
  return req.method === 'HEAD' ? new Response(null, res) : res;
}

// ---------- GIF89a (the same encoder as the app's badge-gif.js) ----------
function lzw(indices, minSize) {
  const clear = 1 << minSize, eoi = clear + 1, out = [];
  let cur = 0, bits = 0, size = minSize + 1;
  const put = (code) => { cur |= code << bits; bits += size; while (bits >= 8) { out.push(cur & 255); cur >>>= 8; bits -= 8; } };
  let dict = new Map(), next = eoi + 1;
  put(clear);
  let prefix = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i], key = prefix * 4096 + k, hit = dict.get(key);
    if (hit !== undefined) { prefix = hit; continue; }
    put(prefix);
    if (next < 4096) { dict.set(key, next++); if (next > 1 << size && size < 12) size++; } else { put(clear); dict = new Map(); next = eoi + 1; size = minSize + 1; }
    prefix = k;
  }
  put(prefix); put(eoi);
  if (bits > 0) out.push(cur & 255);
  const blocks = [];
  for (let i = 0; i < out.length; i += 255) { const part = out.slice(i, i + 255); blocks.push(part.length); for (const b of part) blocks.push(b); }
  blocks.push(0);
  return blocks;
}
export function gif({ w, h, pal, frames, delays }, scale = 5) {
  const cols = [BG, ...pal.map((c) => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)])];
  let bitsPer = 1;
  while (1 << bitsPer < cols.length) bitsPer++;
  bitsPer = Math.max(2, bitsPer);
  const W = w * scale, H = h * scale, bytes = [];
  const push = (...xs) => { for (const x of xs) bytes.push(x); };
  const u16 = (n) => [n & 255, (n >> 8) & 255];
  const ascii = (t) => [...t].map((c) => c.charCodeAt(0));
  push(...ascii('GIF89a'), ...u16(W), ...u16(H), 0x80 | ((bitsPer - 1) << 4) | (bitsPer - 1), 0, 0);
  for (let i = 0; i < 1 << bitsPer; i++) push(...(cols[i] || [0, 0, 0]));
  push(0x21, 0xff, 11, ...ascii('NETSCAPE2.0'), 3, 1, 0, 0, 0);
  frames.forEach((f, n) => {
    push(0x21, 0xf9, 4, 0, ...u16(delays[n] || 10), 0, 0, 0x2c, 0, 0, 0, 0, ...u16(W), ...u16(H), 0);
    const big = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) { const gy = Math.floor(y / scale) * w; for (let x = 0; x < W; x++) big[y * W + x] = f[gy + Math.floor(x / scale)] || 0; }
    push(bitsPer);
    for (const b of lzw(big, bitsPer)) bytes.push(b);
  });
  bytes.push(0x3b);
  return Uint8Array.from(bytes);
}
