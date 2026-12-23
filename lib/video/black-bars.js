// Black bars that are part of a video's own picture (a 4:3 show inside a 16:9 file, a wide film with bars
// above and below, a few black pixels at the sides): found from frames all through the file, so what's
// trimmed off is black everywhere, not only in the scene you're in (video-main.js: vp-bars).
const COUNT = 16;      // frames looked at, spread over the file
const LIT = 30;        // brighter than this (of 255) isn't black
const SPECK = 0.004;   // that much of a line may be brighter (noise) and it's still a black one
const AGREE = 4;       // frames that must show the picture starting at the same place

// How many black lines there are along each side of one frame (grey, w × h bytes) → { l, r, t, b }, or null: all black.
function blackLines(buf, w, h) {
  const rows = new Uint32Array(h), cols = new Uint32Array(w);
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) if (buf[i] > LIT) { rows[y]++; cols[x]++; }
  const run = (a, len, back) => { let k = 0; while (k < a.length && a[back ? a.length - 1 - k : k] <= len * SPECK) k++; return k; };
  const t = run(rows, w), l = run(cols, h);
  if (t === h || l === w) return null;
  return { l, r: run(cols, h, true), t, b: run(rows, w, true) };
}

// Every frame's → the bars to trim, as parts of the width and height ({ l, r, t, b }, 0: none).
// A side's bar goes only as far as it's black in every frame, and only counts when several frames'
// pictures really start there (titles on black don't). Wide bars come in pairs, the same on both sides;
// one alone, or more than makes sense, is part of the scene.
function barsOf(frames, w, h) {
  const seen = frames.filter(Boolean), out = { l: 0, r: 0, t: 0, b: 0 };
  if (seen.length < AGREE) return out;
  const side = (k, len) => {
    const least = Math.min(...seen.map((f) => f[k])), slack = Math.max(2, len * 0.002);
    return least >= 1 && seen.filter((f) => f[k] <= least + slack).length >= AGREE ? least / len : 0;
  };
  for (const [a, b, len] of [['l', 'r', w], ['t', 'b', h]]) {
    let x = side(a, len), y = side(b, len);
    const thin = 0.02;
    if ((x > thin || y > thin) && (Math.abs(x - y) > 0.025 || x + y > 0.6)) { x = x <= thin ? x : 0; y = y <= thin ? y : 0; }
    out[a] = x; out[b] = y;
  }
  return out;
}

const times = (duration) => Array.from({ length: COUNT }, (_, i) => Math.round(duration * (0.04 + (0.9 * i) / (COUNT - 1)) * 10) / 10);
// One frame near t (the keyframe before it: quick), grey, w × h.
const frameArgs = (file, t, w, h) => ['-hide_banner', '-nostdin', '-v', 'error', '-noaccurate_seek', '-ss', String(t), '-i', file, '-map', '0:v:0', '-frames:v', '1', '-vf', `scale=${w}:${h}:out_range=pc,format=gray`, '-f', 'rawvideo', 'pipe:1'];

module.exports = { blackLines, barsOf, times, frameArgs, COUNT };
