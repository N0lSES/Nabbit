// The accent colour from the album art (Settings → Appearance → "Accent follows the album art"): while a
// song plays, the app's accent (--red: highlights, meters, the waveform …) takes the cover's most vivid
// colour, made bright enough to read on the theme. A grey cover, nothing playing, or the setting off:
// your own accent (renderer.js applyAccent) again. Worked out from a small copy of the cover the player
// already shows (no extra looking up); kept per cover.
(() => {
  const KEY = 'nabbit.artAccent';
  // Off unless you've turned it on.
  const on = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };
  const cover = document.getElementById('lp-cover');
  if (!cover) return;
  const picked = new Map(); // cover address → '#rrggbb' or '' (no clear colour)
  let shown = '', job = 0;

  const toHex = (r, g, b) => `#${[r, g, b].map((x) => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, '0')).join('')}`;
  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
    if (mx === mn) return [0, 0, l];
    const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [h / 6, s, l];
  }
  function hslToRgb(h, s, l) {
    if (!s) return [l * 255, l * 255, l * 255];
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
    const f = (t) => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
    return [f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255];
  }
  // The theme is light (its background bright): a darker accent to read on it.
  const lightTheme = () => {
    const m = /(\d+)\D+(\d+)\D+(\d+)/.exec(getComputedStyle(document.body).backgroundColor || '');
    return m ? (Number(m[1]) + Number(m[2]) + Number(m[3])) / 3 > 140 : false;
  };

  // The cover's colour: hues in 24 buckets, each pixel counting by how vivid it is; the strongest bucket's
  // average, its lightness and saturation brought into a readable range. '' when it's mostly grey.
  function colourOf(img) {
    const c = document.createElement('canvas');
    c.width = c.height = 40;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0, 40, 40);
    const px = g.getImageData(0, 0, 40, 40).data;
    const buckets = Array.from({ length: 24 }, () => ({ w: 0, r: 0, g: 0, b: 0 }));
    let total = 0;
    for (let i = 0; i < px.length; i += 4) {
      const [h, s, l] = rgbToHsl(px[i], px[i + 1], px[i + 2]);
      total++;
      if (s < 0.3 || l < 0.12 || l > 0.9) continue;
      const w = s * (1 - Math.abs(l - 0.5) * 1.4);
      const k = buckets[Math.floor(h * 24) % 24];
      k.w += w; k.r += px[i] * w; k.g += px[i + 1] * w; k.b += px[i + 2] * w;
    }
    const best = buckets.reduce((a, b) => (b.w > a.w ? b : a));
    if (best.w < total * 0.03) return '';
    const [h, s0] = rgbToHsl(best.r / best.w, best.g / best.w, best.b / best.w);
    const s = Math.max(0.6, Math.min(0.95, s0 * 1.15));
    const l = lightTheme() ? 0.42 : 0.6;
    return toHex(...hslToRgb(h, s, l));
  }
  // Your accent being put back by Settings (it does that whenever any setting changes): the cover's again
  // right after, while this is on.
  const own = typeof window.applyAccent === 'function' ? window.applyAccent : null;
  if (own) window.applyAccent = (hex) => { own(hex); if (on() && shown) { const keep = shown; shown = ''; set(keep); } };
  function set(hex) {
    if (hex === shown) return;
    shown = hex;
    const root = document.documentElement.style;
    if (!hex) { if (own) { let v = ''; try { v = localStorage.getItem('nabbit.accentPick') || ''; } catch { /* default */ } own(v); } return; }
    root.setProperty('--red', hex); root.setProperty('--tint', hex);
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    root.setProperty('--on-red', 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? '#0c0c0c' : '#fff');
    document.dispatchEvent(new CustomEvent('nabbit-accent', { detail: hex }));
  }
  function update() {
    if (!on()) { set(''); return; }
    const m = /url\(["']?(.*?)["']?\)/.exec(cover.style.backgroundImage || '');
    const src = m ? m[1] : '';
    if (!src) return; // (between songs: the colour stays until the next cover)
    if (picked.has(src)) { set(picked.get(src)); return; }
    const mine = ++job;
    const img = new Image();
    if (/^https?:/.test(src)) img.crossOrigin = 'anonymous';
    img.onload = () => {
      let hex = '';
      try { hex = colourOf(img); } catch { hex = ''; } // (a picture from a site that doesn't allow reading it)
      picked.set(src, hex);
      if (picked.size > 60) picked.delete(picked.keys().next().value);
      if (mine === job) set(hex);
    };
    img.onerror = () => { picked.set(src, ''); if (mine === job) set(''); };
    img.src = src;
  }
  new MutationObserver(update).observe(cover, { attributes: true, attributeFilter: ['style'] });
  // Settings → Appearance.
  const box = document.getElementById('st-artaccent');
  if (box) {
    box.checked = on();
    box.addEventListener('change', () => { try { localStorage.setItem(KEY, box.checked ? '1' : '0'); } catch { /* not kept */ } shown = null; update(); });
  }
  window.ArtAccent = { update, colourOf };
  update();
})();
