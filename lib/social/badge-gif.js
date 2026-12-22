// Animated GIFs of Nabbit's status badge (Discord): his little pixel grids, a frame each, made big with
// whole pixels, on his dark square. Written for Nabbit (the GIF89a format: LZW-coded frames, a
// palette, NETSCAPE looping). The look server (workers/nabbit-look/worker.js) has the same encoder.
//   encode({ w, h, pal: ['#rrggbb' …] (≤ 16), frames: [Uint8Array w × h (0 = background, k = pal[k - 1])],
//            delays: [centiseconds], scale, bg }) → Buffer
'use strict';

const BG = '#141218';
const rgb = (c) => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];

/** LZW for GIF: the indices of one frame → the image data's sub-blocks. */
function lzw(indices, minSize) {
  const clear = 1 << minSize, eoi = clear + 1;
  const out = [];
  let cur = 0, bits = 0, size = minSize + 1;
  const put = (code) => { cur |= code << bits; bits += size; while (bits >= 8) { out.push(cur & 255); cur >>>= 8; bits -= 8; } };
  let dict = new Map(), next = eoi + 1;
  put(clear);
  let prefix = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i], key = prefix * 4096 + k;
    const hit = dict.get(key);
    if (hit !== undefined) { prefix = hit; continue; }
    put(prefix);
    if (next < 4096) {
      dict.set(key, next++);
      if (next > 1 << size && size < 12) size++;
    } else {
      put(clear);
      dict = new Map(); next = eoi + 1; size = minSize + 1;
    }
    prefix = k;
  }
  put(prefix);
  put(eoi);
  if (bits > 0) out.push(cur & 255);
  // Sub-blocks of up to 255 bytes, then a 0.
  const blocks = [];
  for (let i = 0; i < out.length; i += 255) { const part = out.slice(i, i + 255); blocks.push(part.length, ...part); }
  blocks.push(0);
  return blocks;
}

function encode({ w, h, pal, frames, delays, scale = 4, bg = BG }) {
  if (!Array.isArray(frames) || !frames.length) throw new Error('No frames.');
  const cols = [rgb(bg), ...pal.map(rgb)];
  let bitsPer = 1;
  while (1 << bitsPer < cols.length) bitsPer++;
  bitsPer = Math.max(2, bitsPer);
  const W = w * scale, H = h * scale;
  const bytes = [];
  const u16 = (n) => [n & 255, (n >> 8) & 255];
  bytes.push(...Buffer.from('GIF89a'), ...u16(W), ...u16(H), 0x80 | ((bitsPer - 1) << 4) | (bitsPer - 1), 0, 0);
  for (let i = 0; i < 1 << bitsPer; i++) bytes.push(...(cols[i] || [0, 0, 0]));
  bytes.push(0x21, 0xff, 11, ...Buffer.from('NETSCAPE2.0'), 3, 1, 0, 0, 0); // loop for ever
  frames.forEach((f, n) => {
    const d = Math.max(2, Math.min(65535, Math.round(Number(delays && delays[n]) || 10)));
    bytes.push(0x21, 0xf9, 4, 0, ...u16(d), 0, 0); // no transparency, the frame replaces the last
    bytes.push(0x2c, 0, 0, 0, 0, ...u16(W), ...u16(H), 0);
    const big = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) { const gy = Math.floor(y / scale) * w; for (let x = 0; x < W; x++) big[y * W + x] = f[gy + Math.floor(x / scale)] || 0; }
    bytes.push(bitsPer, ...lzw(big, bitsPer));
  });
  bytes.push(0x3b);
  return Buffer.from(bytes);
}

module.exports = { encode, lzw, BG };
