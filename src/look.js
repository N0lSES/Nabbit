// Nabbit's look: the parts CSS can't draw by itself. Everything here sits on one grid of 2 px cells and uses one
// dither pattern (BAYER): a cell is on or off, never half see-through.
//   main buttons   a light block with a soft bevel; its right end breaks up into dots, which stream off it on hover
//   titles         drifting a little all the time, with dithered edges
//   the logo       the same pixels; it dances to the song's beat
//   background     grunge, the page's name very large and faint, and (fx.js) drifting points tied to the mouse
//   mouse light    a dithered patch of light on the panel under the mouse
//   strokes        the rough brush stroke under what's picked (drawn once per theme; look.css places it)
// The styles are in look.css. Classic (a theme preset) is Nabbit's older look, styles.css alone, and a plug-in theme with
// styles of its own is made for that one: this and look.css are switched off for both.
(() => {
  'use strict';
  const root = document.documentElement, link = document.getElementById('look-css');
  const BAYER = [0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54, 22, 3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21];
  const at = (x, y) => (BAYER[(y & 7) * 8 + (x & 7)] + 0.5) / 64;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const still = () => calm.matches || !!(window.NabbitLite && window.NabbitLite.reduceFx);
  const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
  const probe = canvas(1, 1).getContext('2d', { willReadFrequently: true });
  const rgb = (c) => { probe.fillStyle = '#000'; probe.fillStyle = c; probe.fillRect(0, 0, 1, 1); return [...probe.getImageData(0, 0, 1, 1).data].slice(0, 3); };
  // What has it switched off: 'plugin' (a theme with styles of its own), 'classic' (Settings → Look → Theme preset).
  const off = new Set();
  if (link) { let c = false; try { c = localStorage.getItem('nabbit.preset') === 'classic'; } catch { /* the usual */ } if (root.dataset.look === 'small') c = new URLSearchParams(location.search).get('classic') === '1'; if (c) { off.add('classic'); link.disabled = true; } }
  const on = () => !!link && !link.disabled;
  const themed = new Set(); // told when the colours change
  const tell = (f) => { themed.add(f); return f; };

  // ---------- The colours in use ----------
  let ink = [235, 235, 230], light = false;
  function readInk() {
    ink = rgb(getComputedStyle(document.body).color); light = ink[0] + ink[1] + ink[2] < 384;
    root.classList.toggle('k-light', light);
    root.style.setProperty('--stroke', stroke(24, 4)); root.style.setProperty('--stroke-s', stroke(12, 3)); root.style.setProperty('--pick', fade(ink));
    const own = ink; ink = [235, 235, 230]; root.style.setProperty('--stroke-dark', stroke(24, 4)); root.style.setProperty('--stroke-dark-s', stroke(12, 3)); root.style.setProperty('--pick-dark', fade(ink)); ink = own;
  }
  // The stroke's right end: solid, then thinning out row by row. The rest of it is a plain bar (look.css).
  function stroke(w, h) {
    const c = canvas(w, h), g = c.getContext('2d'); g.fillStyle = `rgb(${ink})`;
    for (let y = 0; y < h; y++) { const wob = 0.78 + 0.5 * Math.abs(Math.sin((y + 1) * 12.9898) % 1); for (let x = 0; x < w; x++) if (at(x, y) < Math.min(1, (1 - x / w) * 1.7) * wob) g.fillRect(x, y, 1, 1); }
    return `url(${c.toDataURL()})`;
  }

  // The right end of a picked row or card: its light tint thinning out in dots.
  function fade(c) {
    const cv = canvas(24, 8), g = cv.getContext('2d'); g.fillStyle = `rgba(${c},.1)`;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 24; x++) if (at(x, y) < 1 - (x + 0.5) / 24) g.fillRect(x, y, 1, 1);
    return `url(${cv.toDataURL()})`;
  }

  // ---------- Text drawn on canvases: the same font and size as the page ----------
  const font = Object.getOwnPropertyDescriptor(CanvasRenderingContext2D.prototype, 'font');
  Object.defineProperty(CanvasRenderingContext2D.prototype, 'font', { configurable: true, enumerable: true, get() { return font.get.call(this); }, set(v) { font.set.call(this, on() && /Space Mono|Silkscreen|IBM VGA|Consolas|monospace/.test(v) && parseFloat(v.match(/([\d.]+)px/)?.[1] || 0) < 30 ? "16px 'IBM VGA', Consolas, monospace" : v); } });

  // ---------- Main buttons ----------
  const small = root.dataset.look === 'small'; // the small window (open.html): its own page, the same parts
  const MAIN = 'button.primary, .search-btn, #lp-playall, button.solid', END = 28, FRAMES = 16;
  const made = new Map(); // size and colours → the picture
  function raise(b) {
    const w = b.offsetWidth, h = b.offsetHeight; if (w < 8 || h < 8 || !on()) return;
    const c = rgb(getComputedStyle(b).getPropertyValue('--text')), key = [w, h, c].join(); if (b.kKey === key) return; b.kKey = key;
    if (!made.has(key)) { made.set(key, block(w, h, c)); if (made.size > 80) made.delete(made.keys().next().value); }
    b.style.setProperty('--rs', made.get(key));
  }
  // Sixteen pictures under each other: the first is the button at rest, the rest play while the mouse is on it.
  function block(w, h, c) {
    const lum = c[0] + c[1] + c[2] > 384, mix = (k, to) => c.map((v) => Math.round(v + (to - v) * k)), tiny = w < 40;
    const T = lum ? [mix(1, 255), mix(0.5, 255), mix(0.04, 0), mix(0.19, 0), mix(0.36, 0)] : [mix(0.32, 255), mix(0.15, 255), mix(0.03, 255), mix(0.18, 0), mix(0.5, 0)];
    const cv = canvas(w, h * FRAMES), g = cv.getContext('2d'), im = g.createImageData(w, h * FRAMES), fall = (d) => Math.max(0, Math.min(1, 1.3 - (d + 0.5) / 4));
    for (let f = 0; f < FRAMES; f++) for (let y = 0; y < h; y++) {
      const row = y >> 1, ph = row * 0.55, ebb = tiny ? 0 : (Math.sin(f / FRAMES * Math.PI * 2 + ph) - Math.sin(ph)) * 5;
      for (let x = 0; x < w; x++) {
        const e = (x & ~1) - (w - END) - ebb; if (!tiny && e >= 0 && at((x >> 1) - f, row) >= 1.06 - (e + 1) / (END - ebb)) continue;
        const v = (fall(Math.min(x, y)) - fall(h - 1 - y)) * 2, n = Math.sign(v) * Math.min(2, Math.floor(Math.abs(v) + at(x - f, y) * 0.98));
        im.data.set([...T[2 - n], 255], ((f * h + y) * w + x) * 4);
      }
    }
    g.putImageData(im, 0, 0); return `url(${cv.toDataURL()})`;
  }
  const sized = new ResizeObserver((l) => { for (const e of l) raise(e.target); });

  // ---------- Titles ----------
  // Nabbit's own titles are pictures (assets/look: name, width, where the second word starts); names that change use
  // the font when it's on the PC, else Michroma.
  const PICS = {"Video Downloader":["video-downloader",770,264],"Music Downloader":["music-downloader",765,259],"Converter":["converter",414,0],"Trimmer":["trimmer",335,0],"Compressor":["compressor",511,0],"Audio Tools":["audio-tools",492,264],"Apps":["apps",231,0],"Settings":["settings",348,0],"General":["general",327,0],"Look":["look",214,0],"Music":["music",242,0],"Downloads":["downloads",473,0],"Player":["player",277,0],"Video":["video",247,0],"Home":["home",241,0],"Playlists":["playlists",361,0],"Albums":["albums",315,0],"Artists":["artists",279,0],"Songs":["songs",272,0],"Shows":["shows",290,0],"Videos":["videos",295,0],"Movies & TV":["movies-tv",521,394],"Effects":["effects",292,0],"Nabbed":["nabbed",326,0],"Nabbshot":["nabbshot",405,0],"Noodle":["noodle",299,0],"Streamtap":["streamtap",433,0],"Nabbit":["nabbit",272,0],"Welcome":["welcome",387,0],"Charts":["charts",283,0],"Clean up":["clean-up",375,264],"Last.fm":["last-fm",308,0],"Song info":["song-info",397,240],"Search":["search",300,0],"Favourites":["favourites",439,0],"Keep watching":["keep-watching",623,243],"History":["history",301,0],"Queue":["queue",277,0],"Server":["server",276,0],"Statistics":["statistics",388,0],"Discover":["discover",369,0],"Up next":["up-next",332,142],"My songs":["my-songs",411,150],"Lyrics":["lyrics",264,0],"Playlist Converter":["playlist-converter",744,330],"Jobs":["jobs",210,0],"Up late":["up-late",301,142],"Good morning":["good-morning",581,244],"Good afternoon":["good-afternoon",650,244],"Good evening":["good-evening",575,244],"Friends":["friends",314,0],"My list":["my-list",275,150],"Song":["song",223,0],"Hopped":["hopped",327,0],"Your home":["your-home",444,209],"Your music server":["your-music-server",736,471]};
  const pics = new Map();
  function picture(text) {
    const p = PICS[text]; if (!p) return null;
    if (!pics.has(text)) { const i = new Image(); i.src = `assets/look/t-${p[0]}.png`; pics.set(text, i.decode().then(() => i, () => null)); }
    return pics.get(text);
  }
  const FONT = "'Sui Generis', Michroma, sans-serif";
  const HEADS = small ? '#title, #tags h2' : '.hud-title h1, .set-head h1, .nh-hello > :first-child, .lp-home .ap-name, .si-title, .ch-when, .hp-title, .hp-top1-t, .apn-name, .vh-hero h2, .vh-show-top h2, .vh-page-h h2, .mtv-bar h2, .mtv-page-h, .mtv-hero-t h2, .mtv-top-info h1';
  const heads = new Map(); // element → its drawing
  function heading(el) {
    const words = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data).join('').trim(), had = heads.get(el);
    if (el.querySelector(':scope > :not(canvas)')) return; // (a title with a button or a link in it stays as it is)
    if (had && had.words === words && had.cv.parentElement === el) return;
    if (had) had.cv.remove();
    if (!words) { heads.delete(el); return; }
    const cv = canvas(1, 1), me = { words, cv, el, src: null, W: 0, H: 0 }; cv.className = 'k-head'; cv.setAttribute('aria-hidden', 'true');
    heads.set(el, me); el.classList.add('k-titled'); el.append(cv);
    Promise.resolve(picture(words) || document.fonts.load(`700 20px ${FONT}`).then(() => null, () => null)).then((pic) => { if (heads.get(el) !== me) return; me.pic = pic; fitHead(me); run(); });
  }
  // (the size a title was given in look.css: --big, in px)
  function fitHead(me) {
    const { el, cv } = me; if (!el.offsetWidth) return false;
    const cells = Math.round(parseFloat(getComputedStyle(el).fontSize) / 2), S = 4, big = canvas(1, 1), g = big.getContext('2d');
    // The picture was drawn at 68 px, four times the 17 cells of a page's title.
    let w; if (me.pic) w = me.pic.width * cells * S / 68; else { g.font = `700 ${cells * S}px ${FONT}`; w = g.measureText(me.words).width + 8 * S; }
    const room = (el.parentElement.clientWidth || 1e4) / 2 * S, k = Math.min(1, room > 80 * S ? room / w : 1); w *= k;
    const W = Math.ceil(w / S) + 8, H = Math.round(cells * k * 1.6) + 4; big.width = W * S; big.height = H * S;
    if (me.pic) { const h = me.pic.height * (w / me.pic.width); g.drawImage(me.pic, 4 * S, (H * S - h) / 2, w, h); } else { g.font = `700 ${cells * S * k}px ${FONT}`; g.textBaseline = 'middle'; g.fillStyle = g.strokeStyle = '#fff'; g.fillText(me.words, 4 * S, H * S / 2); if (!document.fonts.check("700 20px 'Sui Generis'")) { g.lineWidth = cells * S * k * 0.07; g.strokeText(me.words, 4 * S, H * S / 2); } } // (Michroma has one weight: thickened)
    Object.assign(me, { src: big, W, H, mid: canvas(W, H), at: el.offsetWidth }); cv.width = W; cv.height = H;
    Object.assign(cv.style, { width: `${W * 2}px`, height: `${H * 2}px` }); me.last = -1e9; return true;
  }
  function drawHead(me, ms) {
    const { W, H, src, mid, cv } = me, t = ms / 1000, wave = (s) => Math.sin(t * 2 * Math.PI / s), m = mid.getContext('2d', { willReadFrequently: true });
    m.setTransform(1, 0, 0, 1, 0, 0); m.clearRect(0, 0, W, H); m.imageSmoothingQuality = 'high';
    m.translate(W / 2 + wave(11.3) * 1.2, H / 2 + wave(8.1) * 0.7); m.rotate(wave(13.7) * (W > 220 ? 0.35 : 0.6) * Math.PI / 180); m.drawImage(src, -W / 2, -H / 2, W, H);
    const a = m.getImageData(0, 0, W, H), d = a.data, c = me.ink || (me.ink = rgb(getComputedStyle(me.el).getPropertyValue('--text')));
    for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i += 4) { if (d[i + 3] / 255 < 0.42 + at(x, y) * 0.2) { d[i + 3] = 0; continue; } d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255; }
    cv.getContext('2d').putImageData(a, 0, 0);
  }
  tell(() => { for (const h of heads.values()) { h.ink = null; h.last = -1e9; } run(); });

  // "Nabbit" beside the logo: drawn by hand (a font gets lumpy this small). It drifts in whole cells.
  const NAME = ['###...##.........##......##......##......', '###...##.........##......##......##.##...', '####..##.........##......##.........##...', '####..##.######..######..######..##.#####', '##.##.##.#######.#######.#######.##.#####', '##.##.##......##.##...##.##...##.##.##...', '##..####..######.##...##.##...##.##.##...', '##..####.##...##.##...##.##...##.##.##...', '##...###.#######.#######.#######.##.#####', '##...###..######.######..######..##..####'];
  function drawName(cv, ms) {
    const w = NAME[0].length, h = NAME.length, W = w + 4, H = h + 4, g = cv.getContext('2d'), t = ms / 1000, wave = (s) => Math.sin(t * 2 * Math.PI / s), has = (x, y) => (y >= 0 && y < h && NAME[y][x] === '#' ? 1 : 0);
    if (cv.width !== W) { cv.width = W; cv.height = H; }
    const dx = 2 + Math.round(wave(11.3) * 1.2), up = 2 + wave(8.1) * 0.7, tilt = wave(13.7) * 0.6; g.clearRect(0, 0, W, H); g.fillStyle = `rgb(${ink})`;
    for (let x = 0; x < w; x++) { const top = up + tilt * (x / (w - 1) * 2 - 1), k = Math.floor(top), part = top - k; for (let y = 0; y < H; y++) if (has(x, y - k) * (1 - part) + has(x, y - k - 1) * part >= 0.42 + at(x + dx, y) * 0.2) g.fillRect(x + dx, y, 1, 1); }
  }

  // ---------- The logo ----------
  const FACE = ['...........##....', '..###.....#..#...', '.#...#....#..#...', '.#...#....#..#...', '.#....#...#..#...', '..#....#..#..#...', '..#....####..#...', '...#.........##..', '..#............#.', '.#..............#', '.#..............#', '.#..............#', '.#..............#', '..#............#.', '...##........##..', '.....########....'], EYE = ['.##.', '#..#', '#..#', '.##.'], EYES = [[4, 9], [10, 8]], PAD = 4, SIDE = 17 + PAD * 2, inside = [];
  for (let y = 0; y < FACE.length; y++) for (let x = 0; x < 17; x++) { // what's inside the line: dithered, darker towards the chin
    const wall = (dx) => { for (let a = x + dx; a >= 0 && a < 17; a += dx) if (FACE[y][a] === '#') return true; return false; };
    if (FACE[y][x] !== '#' && y > 7 && wall(1) && wall(-1) && !EYES.some(([a, b]) => x >= a - 1 && x < a + 5 && y >= b - 1 && y < b + 5 && !((x === a - 1 || x === a + 4) && (y === b - 1 || y === b + 4)))) inside.push([x, y]);
  }
  function pose(beat) {
    const n = Math.floor(beat), p = beat - n, odd = n % 2, set = Math.floor(n / 8) % 4, si = Math.sin, pi = Math.PI;
    if (set === 0) return { nod: p < 0.3 ? 1 : 0, turn: 6 * si(pi * (odd + p)), up: 0 };
    if (set === 1) return { nod: p < 0.25 ? 1 : 0, up: si(pi * p) * 2.4, turn: (odd ? -1 : 1) * 7 * si(pi * Math.min(1, p * 1.4)) };
    if (set === 2) return { nod: p < 0.3 ? 1 : 0, up: p > 0.3 ? si(pi * (p - 0.3) / 0.7) * 1.4 : 0, turn: (odd ? -1 : 1) * 4, flip: !!odd };
    return { turn: 9 * si(pi * (n % 4 + p) / 2), nod: n % 4 === 0 && p < 0.25 ? 1 : 0, up: 0 };
  }
  const song = { beat: 0, k: 0, last: 0 };
  function drawLogo(cv, ms) {
    const dt = Math.min(100, ms - song.last); song.last = ms;
    const b = window.NabbitBeat ? window.NabbitBeat() : null, go = !!b && !still();
    song.k = Math.max(0, Math.min(1, song.k + (go ? dt : -dt) / 300)); if (b) song.beat = b.n + b.ph; else if (!song.k) song.beat = 0;
    const g = cv.getContext('2d'), k = song.k, t = ms / 1000, wave = (s) => Math.sin(t * 2 * Math.PI / s), q = pose(Math.max(0, song.beat));
    if (cv.width !== SIDE) cv.width = cv.height = SIDE;
    const tilt = Math.sin((q.turn * k + wave(13.7) * 3 * (1 - k)) * Math.PI / 180), ox = PAD + Math.round(wave(11.3) * 0.8 * (1 - k)), oy = PAD + 1 - Math.round(q.up * k) + Math.round(wave(8.1) * 0.7 * (1 - k)), flip = q.flip && k > 0.5;
    const put = (x, y) => { if (flip) x = 16 - x; return [Math.round(x + (15 - y) * tilt * 1.25) + ox, Math.round(y + (x - 8) * tilt * 1.25 + (15 - y) * 0.14 * q.nod * k) + oy]; };
    g.clearRect(0, 0, SIDE, SIDE); g.fillStyle = `rgb(${ink})`; g.globalAlpha = 0.42;
    for (const [x, y] of inside) { const [c, d] = put(x, y); if (at(c, d) < (y - 7) / 7 * (0.42 + 0.25 * q.nod * k)) g.fillRect(c, d, 1, 1); }
    g.globalAlpha = 1;
    FACE.forEach((r, y) => { for (let x = 0; x < 17; x++) if (r[x] === '#') {
      const [a, c] = put(x, y); g.fillRect(a, c, 1, 1);
      for (const [i, j] of [[1, 0], [0, 1], [1, 1], [-1, 1]]) if (FACE[y + j] && FACE[y + j][x + i] === '#') { const [e, f] = put(x + i, y + j); if (Math.abs(e - a) > 1 || Math.abs(f - c) > 1) g.fillRect(Math.round((a + e) / 2), Math.round((c + f) / 2), 1, 1); } // never a gap in the line
    } });
    for (const [x, y] of EYES) { const [a, c] = put(x + 1.5, y + 1.5), l = Math.round(a - 1.5), u = Math.round(c - 1.5); EYE.forEach((r, j) => { for (let i = 0; i < 4; i++) if (r[i] === '#') g.fillRect(l + i, u + j, 1, 1); }); }
  }

  // ---------- One clock for everything that moves (about 16 pictures a second; none in the background) ----------
  let raf = 0, name = null, logo = null;
  const seen = (el) => el.isConnected && el.offsetWidth > 0;
  function frame(ms) {
    raf = 0; if (!on() || document.hidden) return;
    const quiet = still(), t = quiet ? 0 : ms;
    for (const [el, h] of heads) {
      if (!el.isConnected) { heads.delete(el); continue; }
      if (!seen(el)) continue;
      if ((!h.src || Math.abs(h.at - el.offsetWidth) > 1) && !fitHead(h)) continue;
      if (quiet ? h.last === -1e9 : ms - h.last > 60) { drawHead(h, t); h.last = ms; }
    }
    if (name && seen(name) && (ms - (name.kAt || -1e9) > 60 || quiet)) { drawName(name, t); name.kAt = ms; }
    if (logo && seen(logo) && (ms - (logo.kAt || -1e9) > 32 || quiet)) { drawLogo(logo, t); logo.kAt = ms; }
    if (!quiet) { if (document.hasFocus() || song.k) raf = requestAnimationFrame(frame); else setTimeout(run, 400); }
  }
  function run() { if (!raf) raf = requestAnimationFrame(frame); }
  for (const ev of ['focus', 'visibilitychange', 'resize']) (ev === 'visibilitychange' ? document : window).addEventListener(ev, run);
  calm.addEventListener('change', run); if (window.NabbitLite) window.NabbitLite.onChange(run);

  // ---------- The background ----------
  let back = null, wall = null, word = '';
  const dust = new Image(); dust.src = 'assets/look/grunge.png';
  // The grunge picture has edges. Each piece runs into the next through a band of scattered dots, and every other row starts elsewhere.
  function grime(W, H) {
    const w = dust.width, h = dust.height, B = 88, X = w - B, Y = h - B, t = canvas(w, h).getContext('2d', { willReadFrequently: true }), out = new Uint8Array(W * H); t.drawImage(dust, 0, 0); const a = t.getImageData(0, 0, w, h).data;
    const chance = (x, y) => { const n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453; return n - Math.floor(n); };
    for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) {
      const c = chance(x, y); let r = Math.floor(y / Y), v = y - r * Y; if (r && v < B && c > v / B) { r--; v += Y; }
      let u = x + (r % 3) * 184, k = Math.floor(u / X); u -= k * X; if (k && u < B && chance(y, x) > u / B) u += X;
      out[i] = a[(v * w + u) * 4 + 3];
    }
    return out;
  }
  async function paintBack() {
    if (!wall || !on() || !wall.clientWidth) return;
    try { await dust.decode(); } catch { return; }
    const W = Math.ceil(wall.clientWidth / 2), H = Math.ceil(wall.clientHeight / 2), pic = word ? await picture(word) : null, my = word;
    const g = canvas(W, H).getContext('2d', { willReadFrequently: true }), n = canvas(W, H).getContext('2d', { willReadFrequently: true });
    if (pic && my === word) { // the last word along the bottom, the first one (of two) at the top
      const cut = PICS[word][2], S = 1.44, h = pic.height * S;
      if (cut) { g.drawImage(pic, 0, 0, cut, pic.height, W * 0.42, -14, cut * S, h); }
      g.drawImage(pic, cut, 0, pic.width - cut, pic.height, -12, H - h + 10, (pic.width - cut) * S, h);
    }
    n.filter = 'blur(9px)'; n.drawImage(g.canvas, 0, 0); n.drawImage(g.canvas, 0, 0);
    const big = g.getImageData(0, 0, W, H).data, near = n.getImageData(0, 0, W, H).data, dirt = grime(W, H), im = g.createImageData(W, H), o = im.data;
    for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i += 4) {
      const inWord = big[i + 3] > 128, a = inWord ? (at(x, y) < 0.55 ? 23 : 0) : dirt[i >> 2] && near[i + 3] / 255 * 0.9 < at(x, y) ? 26 : 0;
      o[i] = ink[0]; o[i + 1] = ink[1]; o[i + 2] = ink[2]; o[i + 3] = a;
    }
    wall.width = W; wall.height = H; wall.getContext('2d').putImageData(im, 0, 0);
  }
  const page = () => {
    const b = document.body; if (small) return b.dataset.kind === 'video' ? '' : 'Song'; if (b.classList.contains('mode-player')) return 'Player'; if (b.classList.contains('mode-video')) return 'Video';
    const h = document.querySelector('.content > .panel.active h1'); return h ? [...h.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data).join('').trim() : '';
  };
  let later = 0; const backSoon = (ms = 60) => { clearTimeout(later); later = setTimeout(paintBack, ms); };
  tell(() => backSoon(0));

  // ---------- The light under the mouse ----------
  const LIT = small ? '#lyr, .lp-fxpop, .menu, #tags' : '.searchbar, .video-card, .mu-album, .mu-results, .na-list, .vf-picks, .vf-many, .dl-options, .drop, .file-list:not(:empty), .cp-queue, .cp-set, .tm-segs, .ed-tool, .bq, .pc-in, .pc-box, .st-group, .recent, .lp-now, .hm-card, .hp-card, .hp-hero, .si-card, .cu-group, .cu-miss, .lp-fxpop, .lp-dj-pop, .lp-ctx, .lp-minilib, .gs-panel, .pk-pop, .rc-menu, .vp-set, .vp-keys, .vp-upnext, .vp-eps, .vh-recs-note, .vh-follow, .settings-box', R = 44;
  let lamp = null, lit = null, box = null, boxAt = 0, mouse = null, lampRaf = 0;
  function shine() {
    lampRaf = 0; const p = mouse && on() && !still() ? mouse.target.closest && mouse.target.closest(LIT) : null;
    if (!p) { if (lit) { lamp.style.visibility = 'hidden'; lit = null; } return; }
    const now = performance.now(); if (p !== lit || now - boxAt > 200) { box = p.getBoundingClientRect(); boxAt = now; }
    lit = p; const cx = mouse.clientX >> 1, cy = mouse.clientY >> 1, g = lamp.getContext('2d'), D = R * 2;
    lamp.style.transform = `translate(${(cx - R) * 2}px, ${(cy - R) * 2}px)`; lamp.style.visibility = 'visible'; g.clearRect(0, 0, D, D); g.fillStyle = `rgb(${ink})`;
    const x0 = Math.max(0, Math.ceil(box.left / 2) - cx + R), x1 = Math.min(D, Math.floor(box.right / 2) - cx + R), y0 = Math.max(0, Math.ceil(box.top / 2) - cy + R), y1 = Math.min(D, Math.floor(box.bottom / 2) - cy + R);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const f = 1 - Math.hypot(x - R, y - R) / R; if (f > 0 && at(x + cx - R, y + cy - R) < f * f * (3 - 2 * f) * 0.8) g.fillRect(x, y, 1, 1); }
  }
  document.addEventListener('mousemove', (e) => { mouse = e; if (!lampRaf) lampRaf = requestAnimationFrame(shine); }, { passive: true });
  document.documentElement.addEventListener('mouseleave', () => { mouse = null; if (!lampRaf) lampRaf = requestAnimationFrame(shine); });

  // ---------- Finding what's new on the page ----------
  let waiting = false;
  function scan() {
    waiting = false; if (!on()) return;
    for (const b of document.querySelectorAll(MAIN)) if (!b.kSized) { b.kSized = true; sized.observe(b); }
    document.querySelectorAll(HEADS).forEach(heading);
    const w = page(); if (w !== word) { word = w; backSoon(); }
    run();
  }
  const soon = () => { if (!waiting) { waiting = true; setTimeout(scan, 80); } };

  // ---------- The title bar's light/dark switch and Jobs ----------
  function bar() {
    const t = document.getElementById('k-theme'), j = document.getElementById('k-jobs'), toggle = document.getElementById('recent-toggle'), count = document.getElementById('jobs-count'), jobs = document.getElementById('jobs');
    if (t) t.addEventListener('click', () => { const b = document.querySelector(`#theme-switch [data-theme="${light ? 'dark' : 'light'}"]`); if (b) b.click(); });
    if (!j || !toggle) return;
    j.addEventListener('mousedown', (e) => e.stopPropagation()); j.addEventListener('click', () => toggle.click());
    const show = () => j.setAttribute('aria-expanded', toggle.getAttribute('aria-expanded')); new MutationObserver(show).observe(toggle, { attributes: true, attributeFilter: ['aria-expanded'] }); show();
    const n = j.querySelector('b'), fill = j.querySelector('i'), busy = () => {
      const num = count && !count.classList.contains('hidden') ? count.textContent.trim() : ''; n.textContent = num; j.classList.toggle('busy', !!num && count.classList.contains('busy'));
      const w = [...(jobs ? jobs.querySelectorAll('.job:not(.ok):not(.err) .bar > div') : [])].map((d) => parseFloat(d.style.width) || 0); fill.style.setProperty('--p', `${w.length ? w.reduce((a, b) => a + b, 0) / w.length : 0}%`);
    };
    if (count) new MutationObserver(busy).observe(count, { childList: true, characterData: true, subtree: true, attributes: true });
    if (jobs) new MutationObserver(busy).observe(jobs, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class'] });
    busy();
  }

  function start() {
    const el = (tag, cls) => { const e = document.createElement(tag); e.className = cls; e.setAttribute('aria-hidden', 'true'); return e; };
    back = el('div', 'k-back'); wall = el('canvas', 'k-wall'); back.append(wall); document.body.prepend(back); document.body.append(el('div', 'k-edge')); lamp = el('canvas', 'k-lamp'); lamp.width = lamp.height = R * 2; document.body.append(lamp);
    const l = document.querySelector(small ? '#bar > img' : '.brand .logo'), nm = document.querySelector('.brand-name');
    if (l) { logo = el('canvas', 'k-logo'); l.after(logo); } if (nm) { name = el('canvas', 'k-name'); nm.append(name); }
    new ResizeObserver(() => backSoon(120)).observe(wall);
    bar(); switched();
    new MutationObserver(soon).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['class', 'data-kind'] });
    new MutationObserver(colours).observe(root, { attributes: true, attributeFilter: ['data-preset', 'data-ext-theme', 'data-film'] });
    matchMedia('(prefers-color-scheme: light)').addEventListener('change', colours);
  }
  let c1 = 0; const recolour = () => { readInk(); made.clear(); document.querySelectorAll(MAIN).forEach((b) => { b.kKey = ''; raise(b); }); for (const f of themed) f(ink, light); };
  function colours() { recolour(); clearTimeout(c1); c1 = setTimeout(recolour, 340); } // (the theme fades over 0.3 s)
  function switched() { root.classList.toggle('k-on', on()); colours(); scan(); window.dispatchEvent(new Event('resize')); }

  window.NabbitLook = {
    get on() { return on(); }, set on(v) { if (link && link.disabled === !!v) { link.disabled = !v; switched(); } },
    block(why, yes) { if (yes) off.add(why); else off.delete(why); this.on = !off.size; },
    get ink() { return ink; }, get light() { return light; }, at, still, raise, rgb, onTheme: tell,
  };
  if (small) window.nabbitClassic = (yes) => window.NabbitLook.block('classic', yes);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
