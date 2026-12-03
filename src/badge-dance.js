// Nabbit's status badge (Discord, and the stream widget for OBS): his pose at a moment of the beat, the
// same dances as in the app (nabbit-pet.js) but without walking about, so they loop in place.
//   pose(style, n, ph) → { key, rot (degrees), up (px, of his 40), flip (bool) }
//     style: groove | headbang | bounce | twostep | sway (dance-style.js); n: beats so far; ph: 0..1 into this one
//   sleep(i) → { key, up, z } for frame i of the asleep loop (paused): breathing, Zs floating up
//   LOOP[style]: { beats, perBeat }: how long one loop of it is, and how many pictures a beat it needs
// Loads as a CommonJS module (main.js, tests) and as window.NabbitBadgeDance (the page, the widget).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NabbitBadgeDance = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const LOOP = { groove: { beats: 2, perBeat: 4 }, headbang: { beats: 1, perBeat: 6 }, bounce: { beats: 2, perBeat: 4 }, twostep: { beats: 2, perBeat: 4 }, sway: { beats: 4, perBeat: 3 } };
  const STYLES = Object.keys(LOOP);
  function pose(style, n, ph) {
    n = Math.floor(Number(n) || 0); ph = Math.max(0, Math.min(0.9999, Number(ph) || 0));
    const odd = ((n % 2) + 2) % 2 === 1;
    let key = 'stand', rot = 0, up = 0, flip = false;
    if (style === 'headbang') {
      const h = (ph * 2) % 1;
      key = h < 0.35 ? 'nod' : 'stand';
      rot = h < 0.35 ? 10 * (1 - h / 0.35) : 0;
    } else if (style === 'bounce') {
      key = ph < 0.25 ? 'nod' : 'stand';
      up = Math.sin(Math.PI * ph) * 4;
      rot = (odd ? -1 : 1) * 7 * Math.sin(Math.PI * Math.min(1, ph * 1.4));
    } else if (style === 'twostep') {
      key = ph < 0.3 ? 'step' : 'stand';
      up = ph > 0.3 ? Math.sin((Math.PI * (ph - 0.3)) / 0.7) * 2 : 0;
      rot = (odd ? -1 : 1) * 4;
      flip = odd;
    } else if (style === 'sway') {
      const t = (((n % 4) + 4) % 4) + ph;
      rot = 9 * Math.sin((Math.PI * t) / 2);
      key = ((n % 4) + 4) % 4 === 0 && ph < 0.25 ? 'nod' : 'stand';
    } else {
      key = ph < 0.3 ? 'nod' : 'stand';
      rot = 6 * Math.sin(Math.PI * ((odd ? 1 : 0) + ph));
    }
    return { key, rot, up, flip };
  }
  const SLEEP_FRAMES = 6;
  function sleep(i) {
    i = ((Math.floor(Number(i) || 0) % SLEEP_FRAMES) + SLEEP_FRAMES) % SLEEP_FRAMES;
    return { key: 'sleep', up: i < 3 ? 0 : -1, z: i };
  }
  /** The frames of one loop: [{ key, rot, up, flip }] and the time each shows for at bpm (ms). */
  function loop(style, bpm) {
    const L = LOOP[style] || LOOP.groove, out = [];
    for (let b = 0; b < L.beats; b++) for (let k = 0; k < L.perBeat; k++) out.push(pose(style, b, k / L.perBeat));
    const beatMs = 60000 / Math.max(50, Math.min(220, Number(bpm) || 110));
    return { frames: out, ms: beatMs / L.perBeat };
  }
  /** A tempo rounded to the nearest 5 (60–200), so a few loops cover every song. */
  const bucket = (bpm) => Math.max(60, Math.min(200, Math.round((Number(bpm) || 110) / 5) * 5));
  return { LOOP, STYLES, pose, sleep, SLEEP_FRAMES, loop, bucket };
});
