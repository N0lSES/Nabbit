// Nabbit's main button: a light block with a soft bevel whose right end breaks up into dots, on a grid of 2 px
// cells. nabbitButton(b) draws it at the button's size: sixteen pictures under each other, the first at rest; the
// rest play while the mouse is on it (the styles do that). The same as the app's (src/look.js).
// eslint-disable-next-line no-unused-vars
function nabbitButton(b) {
  const w = b.offsetWidth, h = b.offsetHeight; if (w < 8 || h < 8) return;
  const lit = getComputedStyle(b).getPropertyValue('--text').trim() !== '#222222', key = [w, h, lit].join(); if (b.nabbitKey === key) return; b.nabbitKey = key;
  const D8 = [0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54, 22, 3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21];
  const at = (x, y) => (D8[(y & 7) * 8 + (x & 7)] + 0.5) / 64, END = 28, N = 16;
  const T = lit ? [[255, 255, 252], [241, 241, 236], [225, 225, 220], [190, 190, 185], [150, 150, 145]] : [[104, 104, 100], [66, 66, 63], [40, 40, 39], [28, 28, 27], [16, 16, 16]];
  const c = document.createElement('canvas'); c.width = w; c.height = h * N;
  const g = c.getContext('2d'), im = g.createImageData(w, h * N), fall = (d) => Math.max(0, Math.min(1, 1.3 - (d + 0.5) / 4));
  for (let f = 0; f < N; f++) for (let y = 0; y < h; y++) {
    const row = y >> 1, ph = row * 0.55, ebb = (Math.sin(f / N * Math.PI * 2 + ph) - Math.sin(ph)) * 5;
    for (let x = 0; x < w; x++) {
      const e = (x & ~1) - (w - END) - ebb; if (e >= 0 && at((x >> 1) - f, row) >= 1.06 - (e + 1) / (END - ebb)) continue;
      const v = (fall(Math.min(x, y)) - fall(h - 1 - y)) * 2, n = Math.sign(v) * Math.min(2, Math.floor(Math.abs(v) + at(x - f, y) * 0.98));
      im.data.set([...T[2 - n], 255], ((f * h + y) * w + x) * 4);
    }
  }
  g.putImageData(im, 0, 0); b.style.setProperty('--rs', `url(${c.toDataURL()})`);
}
