// Nabbit, roaming: a flat pixel bunny (floating head, ball hands) hops along the bottom of the window (on top of
// the play bar when it's showing): crouch, spring, land, again, then a rest where he blinks.
// Pick him up and drag him anywhere: he dangles and swings as you move him. Let go and he's thrown
// with the speed you let go at: he tumbles through the air, bounces off the edges of the window and
// the floor, skids to a stop kicking up dust, and if it was a real fall he lies there a moment, then
// gets back up and carries on. While music plays he dances on the beat. Still (standing,
// blinking) when Windows is set to reduce motion. The sprite matches scripts/nabbit-sprite.py.
// His scarf is the accent colour (Settings → Appearance), and so is the logo's: both follow it.
(() => {
  // The accent colour, and a darker shade of it for the scarf's fold.
  // Canvases whose pixels are read back (his pixel art is made by reading them): kept in memory, not
  // on the graphics card, so reading them doesn't stall drawing (Chrome's "multiple readback" warning).
  const RF = { willReadFrequently: true };
  function accent() {
    const v = getComputedStyle(document.documentElement).getPropertyValue('--red').trim() || '#ff2a1f';
    const c = document.createElement('canvas').getContext('2d');
    c.fillStyle = v;
    const hex = c.fillStyle; // normalised to #rrggbb
    const m = /^#([0-9a-f]{6})$/i.exec(hex);
    if (!m) return [v, v];
    const n = parseInt(m[1], 16), dark = [16, 8, 0].map((sh) => Math.round(((n >> sh) & 255) * 0.74).toString(16).padStart(2, '0')).join('');
    return [hex, `#${dark}`];
  }
  // The roaming Nabbit: a floating head (two tall ears, one tipped out, big hollow ring eyes) over a
  // small body with stubby legs, no arms, and a ball for each hand floating at his sides. Flat: a paper
  // white fill and a line in his colour (the accent, or his own). A 40 × 40 box, ×2 on screen.
  const SIZE = 40, SCALE = 2;
  let COL = null; // { fill, line, mono } as [r, g, b]
  // His colours from one: the line is the colour itself, darkened when it's too pale to show against
  // the white fill; mono is the colour as it is (the logo).
  function colours(hex) {
    const n = parseInt(hex.slice(1), 16), r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
    const mono = [r, g, b].map((v) => Math.round(v * 255));
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const line = lum > 0.62 ? mono.map((v) => Math.round(v * (0.62 / lum) * 0.8)) : mono;
    return { fill: PAPER, line, mono };
  }
  // One drawing of him, smooth: the shapes in units of a 40 × 40 box (feet on its bottom edge), drawn
  // at px pixels a unit. hd: the head this many units lower (a bob) or higher; hy: the hands (hyL the
  // left one more); by: the body; legs: apart or together; headOnly: just the head (the logo, icons).
  // Layers: the outline (each shape grown by its width, so overlaps join up), the flat fill cut to the
  // shape, the ring eyes; then the whole picture is pixelated (below). mono: line art in one colour,
  // his outline and eyes (the logo). → a small canvas, one pixel per PIX units.
  // His eyes (uneven: the right one a pixel higher), placed so each ring is centred on a pixel corner
  // once he's shrunk towards his feet and pixelated: round rings, no stray pixels.
  const eyesAt = (hc) => [[16.67, hc + 1.89], [25.56, hc + 0.78]];
  const PAPER = [244, 241, 234]; // his fill: flat, no gradient
  const OW = 1.15, PIX = 1; // the outline's width and the size of his pixels, in units
  function art(opts = {}, px = 4, col = COL, wear = null) {
    const { hd = 0, hy = 0, hyL = 0, by = 0, legs = 'apart', blink = false, headOnly = false, mono = false, hollow = false, pix = PIX, mouth = '', itemsOnly = false } = opts;
    const N = 40, S = Math.round(N * px);
    const hc = 15.6 + hd, bc = 31.3 + by, lx = legs === 'apart' ? 2.5 : 1.5;
    // Shrunk a little towards his feet, so the ears have room above him when he jumps.
    const k = 0.9, oy = 39 - 38.6 * k; // y → oy + y * k; x about the middle
    const parts = [
      ['ell', 20, hc, 10.6, 6.9],
      ['cap', 15.6, hc - 4.2, 10.8, hc - 11.6, 2.5], // the left ear, tipped out
      ['cap', 23.6, hc - 4.2, 24.5, hc - 12.2, 2.5], // the right, upright
    ];
    if (!headOnly) parts.push(
      ['ell', 20, bc - 0.9, 4.3, 4.2],
      ['cap', 20 - lx, bc + 1.2, 20 - lx, bc + 5.6, 1.75], ['cap', 20 + lx, bc + 1.2, 20 + lx, bc + 5.6, 1.75],
      ['cir', 11.4, bc - 0.4 + hy + hyL, 2.1], ['cir', 28.6, bc - 0.4 + hy, 2.1], // the hands, floating: no arms
    );
    const mk = () => { const c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d', RF); g.setTransform(px * k, 0, 0, px * k, (20 - 20 * k) * px, oy * px); return [c, g]; };
    const shape = (g, grow) => {
      for (const p of parts) {
        g.beginPath();
        if (p[0] === 'ell') { g.ellipse(p[1], p[2], p[3] + grow, p[4] + grow, 0, 0, Math.PI * 2); g.fill(); }
        else if (p[0] === 'cir') { g.arc(p[1], p[2], p[3] + grow, 0, Math.PI * 2); g.fill(); }
        else { g.lineCap = 'round'; g.lineWidth = 2 * (p[5] + grow); g.moveTo(p[1], p[2]); g.lineTo(p[3], p[4]); g.stroke(); }
      }
    };
    const rgb = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
    const [out, g] = mk();
    // The post-process: the finished drawing averaged down into square pixels (PIX units each), each
    // pixel either solid or empty, so he comes out as real pixel art (shown with pixelated scaling).
    const pixelate = (cut = 100) => {
      const n = Math.round(N / pix), o = document.createElement('canvas');
      o.width = o.height = n;
      const og = o.getContext('2d', RF);
      og.imageSmoothingEnabled = true; og.imageSmoothingQuality = 'high';
      og.drawImage(out, 0, 0, n, n);
      const d = og.getImageData(0, 0, n, n), a = d.data;
      for (let i = 0; i < a.length; i += 4) {
        if (a[i + 3] < cut) { a[i + 3] = 0; continue; }
        a[i + 3] = 255; // solid (the colour read back is already its own)
      }
      og.putImageData(d, 0, 0);
      return o;
    };
    if (mono) {
      // Line art in one colour, drawn pixel by pixel: his shape as pixels, a one-pixel line round it
      // (every empty pixel touching it), and a round one-pixel ring for each eye.
      g.fillStyle = g.strokeStyle = '#000';
      shape(g, 0);
      const n = Math.round(N / PIX), sm = document.createElement('canvas');
      sm.width = sm.height = n;
      const sg = sm.getContext('2d', RF);
      sg.imageSmoothingQuality = 'high';
      sg.drawImage(out, 0, 0, n, n);
      const src = sg.getImageData(0, 0, n, n).data, inside = new Uint8Array(n * n);
      for (let i = 0; i < n * n; i++) inside[i] = src[i * 4 + 3] >= 128 ? 1 : 0;
      const img = sg.createImageData(n, n), d = img.data, [cr, cg, cb] = col.mono;
      const put = (x, y) => { const i = (y * n + x) * 4; d[i] = cr; d[i + 1] = cg; d[i + 2] = cb; d[i + 3] = 255; };
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        if (inside[y * n + x]) continue;
        let edge = false;
        for (let dy = -1; dy <= 1 && !edge; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < n && Y < n && inside[Y * n + X]) { edge = true; break; } }
        if (edge) put(x, y);
      }
      // The eyes, where they land on the pixel grid (the drawing is shrunk by k towards his feet).
      const u = (v) => v / PIX;
      // Where his eyes are on him (uneven: the right one a little higher), the right one at least a pixel up.
      const at = eyesAt(hc).map(([ex, ey]) => [Math.floor(u(20 - 20 * k + ex * k)) + 0.5, Math.floor(u(oy + ey * k)) + 0.5]);
      if (at[1][1] >= at[0][1]) at[1][1] = at[0][1] - 1;
      for (const [X, Y] of at) {
        const R = 2.25; // centred on a pixel: round
        for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const dd = Math.hypot(x + 0.5 - X, y + 0.5 - Y); if (Math.abs(dd - R) < 0.6 && inside[y * n + x]) put(x, y); }
      }
      sg.putImageData(img, 0, 0);
      return sm;
    }
    // A pixel outfit (the hoodie, catalog ones) goes on after the drawing: then the neck, glasses and hat
    // are drawn after it (withCosmetics), so they sit on top of it.
    const pxBody = !!(wear && !headOnly && !itemsOnly && pix === PIX && pixelItem(wear.body));
    const W = wear && !headOnly ? clothes(pxBody ? { ...wear, neck: '', eyes: '', hat: '' } : wear, hc, bc, hy, hyL) : { back: [], front: [] };
    if (itemsOnly) {
      // Just what he wears in front (no him): laid over a pixel outfit.
      for (const it of W.front) {
        if (it.clip) { g.save(); g.beginPath(); g.ellipse(20, bc - 0.9, 4.3, 4.2, 0, 0, Math.PI * 2); g.rect(20 - 6, bc + 0.4, 12, 8); g.clip(); fillOf(g, it); g.restore(); continue; }
        fillOf(g, it);
      }
      return pixelate();
    }
    // The outline.
    g.fillStyle = g.strokeStyle = rgb(col.line);
    shape(g, OW);
    if (hollow) {
      // No fill (the logo): his outline and eyes, drawn and pixelated just as on him.
      g.globalCompositeOperation = 'destination-out'; shape(g, 0); g.globalCompositeOperation = 'source-over';
      g.strokeStyle = rgb(col.line); g.lineWidth = 1.05;
      for (const [ex, ey] of eyesAt(hc)) { g.beginPath(); g.arc(ex, ey, 2.65, 0, Math.PI * 2); g.stroke(); }
      return pixelate();
    }
    for (const it of W.back) fillOf(g, it);
    // The fill: flat paper white (col.fill), cut to his shape.
    const [fc, f] = mk();
    f.fillStyle = rgb(col.fill || PAPER); f.fillRect(-10, -10, 60, 60);
    const [mc, m] = mk(); // his shape, as one mask
    m.fillStyle = m.strokeStyle = '#000';
    shape(m, 0);
    f.setTransform(1, 0, 0, 1, 0, 0);
    f.globalCompositeOperation = 'destination-in';
    f.drawImage(mc, 0, 0);
    g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(fc, 0, 0);
    g.setTransform(px * k, 0, 0, px * k, (20 - 20 * k) * px, oy * px);
    // The eyes: white inside (so they show whatever his fur colour), then the rings (a line when blinking).
    if (!blink) { g.fillStyle = rgb(PAPER); for (const [ex, ey] of eyesAt(hc)) { g.beginPath(); g.arc(ex, ey, 2.65, 0, Math.PI * 2); g.fill(); } }
    g.strokeStyle = rgb(col.line); g.lineWidth = 1.05; g.lineCap = 'round';
    for (const [ex, ey] of eyesAt(hc)) {
      g.beginPath();
      if (blink) { g.moveTo(ex - 2.4, ey); g.lineTo(ex + 2.4, ey); } else g.arc(ex, ey, 2.65, 0, Math.PI * 2);
      g.stroke();
    }

    // What he wears in front: an outfit (kept to his body), then the neck, the glasses and the hat.
    for (const it of W.front) {
      if (it.clip) { g.save(); g.beginPath(); g.ellipse(20, bc - 0.9, 4.3, 4.2, 0, 0, Math.PI * 2); g.rect(20 - 6, bc + 0.4, 12, 8); g.clip(); fillOf(g, it); g.restore(); continue; }
      fillOf(g, it);
    }
    const o = pixelate();
    // Singing: a mouth under his eyes, put on as whole pixels (drawn smooth, so small, it would blur
    // away): open ("Ahh", "Nah"), round ("Noo") or wide ("Mi").
    if (mouth && pix === PIX) {
      const og = o.getContext('2d', RF);
      og.fillStyle = rgb(col.line);
      const cx = Math.round(20 - 20 * k + 21.1 * k), cy = Math.round(oy + (hc + 5.2) * k);
      const dots = mouth === 'o' ? [[0, 0], [1, 0], [0, 1], [1, 1]]
        : mouth === 'wide' ? [[-1, 0], [0, 0], [1, 0], [2, 0], [-1, -1], [2, -1]]
          : [[0, -1], [1, -1], [-1, 0], [0, 0], [1, 0], [2, 0], [0, 1], [1, 1]];
      for (const [dx, dy] of dots) og.fillRect(cx + dx - 1, cy + dy, 1, 1);
    }
    if (!wear || pix !== PIX) return o;
    const over = pxBody ? () => art({ ...opts, itemsOnly: true }, px, col, { ...wear, body: '' }) : null;
    return withCosmetics(o, wear, Math.round(hd * k), Math.round(by * k), over);
  }
  // ---------- Cosmetics: the catalog ----------
  // Approved items that come with Nabbit (cosmetics/, read by main.js), worn once unlocked. Each is a
  // 40 × 40 PNG, the size of his sprite: the item alone, drawn where it sits on him standing. Its slot
  // (hat, eyes, neck, body) comes from its .json, else from where it sits. Grey pixels take his clothes colour (Settings → Nabbit): the most common grey
  // is the colour itself, darker greys its shade, lighter its highlights. Any other colour stays as drawn.
  // Hats and glasses move with his head, the rest with his body. Worn as "c:<id>" in his look.
  const COSM = new Map(); // id → { name, slot, layer, dye, author, px: ImageData, base }
  // Built-in clothes drawn as pixels (src/assets/clothes): worn like the rest, free for everyone. id → the same as above.
  const PIXEL_ITEMS = { hoodie: 'assets/clothes/hoodie.png', beanie: 'assets/clothes/beanie.png', cap: 'assets/clothes/cap.png', capback: 'assets/clothes/cap-backwards.png', glasses: 'assets/clothes/glasses.png' };
  const BUILT = new Map();
  const dyedCache = new Map();
  function slotOf(d) {
    let y0 = 40, y1 = -1;
    for (let y = 0; y < 40; y++) for (let x = 0; x < 40; x++) if (d.data[(y * 40 + x) * 4 + 3] > 40) { y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    if (y1 < 0) return 'hat';
    const mid = (y0 + y1) / 2;
    if (y1 <= 15 || mid < 15) return 'hat'; // above his face
    if (mid < 24) return 'eyes';
    if (y1 - y0 <= 5 && mid < 30) return 'neck';
    return 'body';
  }
  const isGrey = (r, g, b) => Math.max(r, g, b) - Math.min(r, g, b) <= 12;
  function baseGrey(d) {
    const n = new Map();
    for (let i = 0; i < d.data.length; i += 4) if (d.data[i + 3] > 40 && isGrey(d.data[i], d.data[i + 1], d.data[i + 2])) { const v = Math.round((d.data[i] + d.data[i + 1] + d.data[i + 2]) / 3 / 8); n.set(v, (n.get(v) || 0) + 1); }
    let best = -1, bv = 16;
    for (const [v, c] of n) if (c > best) { best = c; bv = v; }
    return bv * 8 + 4;
  }
  // The item in his clothes colour (c: [r, g, b]) → a 40 × 40 canvas. Kept per colour.
  function dyed(id, it, c) {
    const key = `${id}|${it.dye ? c.join(',') : ''}`;
    if (dyedCache.has(key)) return dyedCache.get(key);
    const out = document.createElement('canvas');
    out.width = out.height = 40;
    const g = out.getContext('2d'), img = g.createImageData(40, 40), src = it.px.data, dst = img.data, base = it.base;
    for (let i = 0; i < src.length; i += 4) {
      const r = src[i], gg = src[i + 1], b = src[i + 2];
      dst[i + 3] = src[i + 3];
      if (!it.dye || !isGrey(r, gg, b)) { dst[i] = r; dst[i + 1] = gg; dst[i + 2] = b; continue; }
      const v = (r + gg + b) / 3;
      const t = v >= base ? (v - base) / Math.max(1, 255 - base) * 0.9 : Math.max(-0.75, (v - base) / Math.max(base, 64));
      for (let k = 0; k < 3; k++) dst[i + k] = Math.round(t < 0 ? c[k] * (1 + t) : c[k] + (255 - c[k]) * t);
    }
    g.putImageData(img, 0, 0);
    if (dyedCache.size > 300) dyedCache.clear();
    dyedCache.set(key, out);
    return out;
  }
  // His drawing with the cosmetics he wears put on: back ones behind him, the rest in front.
  // dHead / dBody: how many pixels his head / body sit lower than standing in this pose.
  // over: draws the neck, glasses and hat that aren't pixels, to lay over a pixel outfit (→ a canvas).
  function withCosmetics(o, w, dHead, dBody, over) {
    const on = ['body', 'neck', 'eyes', 'hat'].map((k) => [k, w[k], pixelItem(w[k])]).filter(([, , it]) => it);
    if (!on.length) return o;
    const c = w.clothRgb || [43, 42, 58];
    const out = document.createElement('canvas');
    out.width = o.width; out.height = o.height;
    const g = out.getContext('2d');
    const put = (layer) => { for (const [k, v, it] of on) if (it.layer === layer) g.drawImage(dyed(v, it, c), 0, k === 'hat' || k === 'eyes' ? dHead : dBody); };
    put('back');
    g.drawImage(o, 0, 0);
    // In front, from the body up: the outfit, then the neck, glasses and hat over it.
    for (const [k, v, it] of on) if (k === 'body' && it.layer !== 'back') g.drawImage(dyed(v, it, c), 0, dBody);
    if (over) g.drawImage(over(), 0, 0);
    for (const [k, v, it] of on) if (k !== 'body' && it.layer !== 'back') g.drawImage(dyed(v, it, c), 0, k === 'hat' || k === 'eyes' ? dHead : dBody);
    return out;
  }
  // The pixel item for a slot's value: a built-in pixel one, or an unlocked one from the catalog ("c:<id>").
  function pixelItem(v) {
    if (typeof v !== 'string' || !v) return null;
    if (v.startsWith('c:')) { const it = COSM.get(v.slice(2)); return it && it.unlocked ? it : null; }
    return BUILT.get(v) || null;
  }
  async function loadBuilt() {
    for (const [id, url] of Object.entries(PIXEL_ITEMS)) {
      try {
        const im = new Image();
        im.src = url;
        await im.decode();
        const cv = document.createElement('canvas');
        cv.width = cv.height = 40;
        const g = cv.getContext('2d', RF);
        g.drawImage(im, 0, 0, 40, 40);
        const px = g.getImageData(0, 0, 40, 40);
        BUILT.set(id, { name: id, slot: slotOf(px), layer: 'front', dye: true, unlocked: true, px, base: baseGrey(px) });
      } catch { /* not drawn */ }
    }
    dyedCache.clear();
    painted = '';
    paint();
  }
  // The catalog and which are unlocked (at start, and when Nabbit's settings are opened).
  async function loadCosmetics() {
    if (!window.api || !window.api.cosmeticsList) return;
    let list = [];
    try { list = await window.api.cosmeticsList(); } catch { return; }
    if (!Array.isArray(list)) list = [];
    const next = new Map();
    for (const c of list) {
      try {
        const im = new Image();
        im.src = c.png;
        await im.decode();
        if (im.naturalWidth !== 40 || im.naturalHeight !== 40) { console.warn(`Nabbit cosmetic ${c.name}: ${im.naturalWidth} × ${im.naturalHeight}, needs 40 × 40`); continue; }
        const cv = document.createElement('canvas');
        cv.width = cv.height = 40;
        const g = cv.getContext('2d', RF);
        g.drawImage(im, 0, 0);
        const px = g.getImageData(0, 0, 40, 40);
        next.set(c.id, { ...c, slot: c.slot || slotOf(px), px, base: baseGrey(px) });
      } catch { /* not a picture */ }
    }
    const same = next.size === COSM.size && [...next.keys()].every((k) => COSM.has(k) && COSM.get(k).png === next.get(k).png && COSM.get(k).unlocked === next.get(k).unlocked);
    if (same) return;
    COSM.clear();
    for (const [k, v] of next) COSM.set(k, v);
    dyedCache.clear();
    cosmeticOptions();
    painted = '';
    paint();
  }
  // Settings → Nabbit: the catalog in each slot's list, under "Unlockables": locked ones shown, not wearable.
  function cosmeticOptions() {
    for (const k of ['hat', 'eyes', 'neck', 'body']) {
      const sel = document.getElementById(`nb-${k}`);
      if (!sel) continue;
      sel.querySelector('optgroup.nb-cosm')?.remove();
      const mine = [...COSM.entries()].filter(([, c]) => c.slot === k).sort((a, b) => a[1].name.localeCompare(b[1].name));
      if (mine.length) {
        const grp = document.createElement('optgroup');
        grp.className = 'nb-cosm'; grp.label = 'Unlockables';
        for (const [id, c] of mine) {
          const o = new Option(`${c.unlocked ? '' : '🔒 '}${c.name}${c.author ? ` · by ${c.author}` : ''}`, `c:${id}`);
          o.disabled = !c.unlocked;
          grp.append(o);
        }
        sel.append(grp);
      }
      const v = look[k] || '';
      sel.value = v.startsWith('c:') && !(COSM.get(v.slice(2)) || {}).unlocked ? '' : v;
    }
  }
  // ---------- Clothes ----------
  // Each piece: { path (Path2D, in the drawing's units), fill, edge?, outline? (his line round it, for
  // what sticks out past him), clip? (kept to his body) }. c: the clothes colour [r, g, b].
  const DARK = '#1b1820', GOLD = '#ffcc33', GOLD_D = '#c98d12';
  const ITEMS = {
    hat: [['', 'None'], ['beanie', 'Beanie'], ['cap', 'Cap'], ['capback', 'Backwards cap'], ['tophat', 'Top hat'], ['crown', 'Crown'], ['bow', 'Bow'], ['phones', 'Headphones']],
    eyes: [['', 'None'], ['glasses', 'Glasses'], ['shades', 'Shades'], ['monocle', 'Monocle']],
    neck: [['', 'None'], ['scarf', 'Scarf'], ['bowtie', 'Bow tie'], ['chain', 'Chain']],
    body: [['', 'None'], ['shirt', 'T-shirt'], ['cape', 'Cape'], ['hoodie', 'Hoodie']],
  };
  const hex = (c) => `#${c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;
  const shade = (c, t) => hex(c.map((v) => (t < 0 ? v * (1 + t) : v + (255 - v) * t)));
  function outlineOf(g, it, line) {
    g.save(); g.strokeStyle = line; g.fillStyle = line; g.lineJoin = 'round'; g.lineCap = 'round';
    g.lineWidth = 2 * OW + (it.stroke || 0); g.stroke(it.path); g.fill(it.path); g.restore();
  }
  function fillOf(g, it) {
    g.save();
    if (it.stroke) { g.strokeStyle = it.fill; g.lineWidth = it.stroke; g.lineCap = 'round'; g.lineJoin = 'round'; g.stroke(it.path); }
    else { g.fillStyle = it.fill; g.fill(it.path); }
    if (it.edge) { g.strokeStyle = it.edge; g.lineWidth = 0.55; g.lineJoin = 'round'; g.stroke(it.path); }
    g.restore();
  }
  function clothes(w, hc, bc, hy, hyL) {
    const c = w.clothRgb, C = hex(c), Cd = shade(c, -0.35), Cl = shade(c, 0.3);
    const back = [], front = [];
    const P = (fn) => { const p = new Path2D(); fn(p); return p; };
    const top = hc - 6.6; // the top of his head
    const nb = bc - 5.1; // the top of his body (his neck)
    // ---- outfit ----
    if (w.body === 'cape') back.push({ path: P((p) => { p.moveTo(16.2, nb + 0.6); p.lineTo(23.8, nb + 0.6); p.quadraticCurveTo(27.5, bc + 2, 26.8, bc + 4.6); p.quadraticCurveTo(20, bc + 6, 13.2, bc + 4.6); p.quadraticCurveTo(12.5, bc + 2, 16.2, nb + 0.6); }), fill: C, edge: Cd, outline: true });
    if (w.body === 'shirt') front.push({ path: P((p) => p.rect(14, nb - 1, 12, bc + 0.5 - nb + 1)), fill: C, clip: true });
    // ---- neck ----
    if (w.neck === 'scarf') {
      front.push({ path: P((p) => { p.roundRect(14.8, nb - 0.7, 10.4, 2.4, 1.1); }), fill: C, edge: Cd, outline: true });
      front.push({ path: P((p) => { p.roundRect(15.6, nb + 0.6, 2.2, 4.4, 0.8); }), fill: Cl, edge: Cd, outline: true });
    }
    if (w.neck === 'bowtie') front.push({ path: P((p) => { const y = nb + 0.9; p.moveTo(20, y); p.lineTo(16.8, y - 1.7); p.lineTo(16.8, y + 1.7); p.closePath(); p.moveTo(20, y); p.lineTo(23.2, y - 1.7); p.lineTo(23.2, y + 1.7); p.closePath(); p.moveTo(20.9, y); p.arc(20, y, 0.9, 0, 7); }), fill: C, edge: Cd });
    if (w.neck === 'chain') {
      front.push({ path: P((p) => { p.moveTo(16.4, nb + 0.4); p.quadraticCurveTo(20, nb + 4.2, 23.6, nb + 0.4); }), fill: GOLD, stroke: 0.75 });
      front.push({ path: P((p) => p.arc(20, nb + 2.9, 1.15, 0, 7)), fill: GOLD, edge: GOLD_D });
    }
    // ---- glasses ----
    const E = eyesAt(hc);
    if (w.eyes === 'shades') {
      front.push({ path: P((p) => { for (const [x, y] of E) p.roundRect(x - 3.3, y - 2.2, 6.6, 4.2, 1.6); }), fill: DARK, outline: true });
      front.push({ path: P((p) => { p.moveTo(20.4, hc + 0.9); p.lineTo(22.6, hc + 0.5); }), fill: DARK, stroke: 0.9 });
      front.push({ path: P((p) => { for (const [x, y] of E) { p.moveTo(x - 2.2, y - 0.8); p.lineTo(x - 0.8, y - 1.6); } }), fill: 'rgba(255,255,255,.55)', stroke: 0.6 });
    }
    if (w.eyes === 'monocle') {
      front.push({ path: P((p) => p.arc(E[1][0], E[1][1], 3.1, 0, 7)), fill: GOLD, stroke: 0.8 });
      front.push({ path: P((p) => { p.moveTo(E[1][0] + 1.6, E[1][1] + 2.7); p.quadraticCurveTo(E[1][0] + 2.6, hc + 6.5, E[1][0] + 0.6, hc + 7.6); }), fill: GOLD, stroke: 0.45 });
    }
    // ---- hats ----
    if (w.hat === 'tophat') {
      front.push({ path: P((p) => p.rect(16.6, top - 6.4, 6.6, 7.8)), fill: DARK, outline: true });
      front.push({ path: P((p) => p.ellipse(19.9, top + 1.4, 5.8, 1.3, 0, 0, Math.PI * 2)), fill: DARK, outline: true });
      front.push({ path: P((p) => p.rect(16.6, top - 0.4, 6.6, 1.3)), fill: C });
    }
    if (w.hat === 'crown') front.push({ path: P((p) => { const y = top + 1.6; p.moveTo(15.6, y); p.lineTo(15.4, y - 4.4); p.lineTo(17.6, y - 2.4); p.lineTo(19.9, y - 5.4); p.lineTo(22.2, y - 2.4); p.lineTo(24.4, y - 4.4); p.lineTo(24.2, y); p.closePath(); }), fill: GOLD, edge: GOLD_D, outline: true });
    if (w.hat === 'crown') front.push({ path: P((p) => p.arc(19.9, top + 0.2, 0.75, 0, 7)), fill: C });
    if (w.hat === 'bow') {
      const x = 13.4, y = hc - 8.6;
      front.push({ path: P((p) => { p.moveTo(x, y); p.lineTo(x - 3.6, y - 2.2); p.lineTo(x - 3.4, y + 2); p.closePath(); p.moveTo(x, y); p.lineTo(x + 3.4, y - 2.6); p.lineTo(x + 3.6, y + 1.6); p.closePath(); }), fill: C, edge: Cd, outline: true });
      front.push({ path: P((p) => p.arc(x, y, 1.05, 0, 7)), fill: Cd });
    }
    if (w.hat === 'phones') {
      front.push({ path: P((p) => { p.moveTo(9.9, hc - 0.5); p.bezierCurveTo(9.6, top - 5.4, 30.4, top - 5.4, 30.1, hc - 0.5); }), fill: DARK, stroke: 1.3 });
      front.push({ path: P((p) => { p.roundRect(7.4, hc - 2.6, 3.6, 5.6, 1.5); p.roundRect(29, hc - 2.6, 3.6, 5.6, 1.5); }), fill: C, edge: Cd, outline: true });
    }
    return { back, front };
  }
  // The outline of a drawing as points (display pixels from its middle): the corners of its solid edge
  // pixels' hull, so the floor, the walls and the top meet him and not his box.
  function hullOf(c, scale) {
    const S = c.width, a = c.getContext('2d').getImageData(0, 0, S, S).data, pts = [];
    for (let y = 0; y < S; y++) {
      let l = -1, r = -1;
      for (let x = 0; x < S; x++) if (a[(y * S + x) * 4 + 3] > 110) { if (l < 0) l = x; r = x; }
      if (l >= 0) pts.push([l, y], [r + 1, y], [l, y + 1], [r + 1, y + 1]);
    }
    pts.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
    const cross = (o, p, q) => (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0]);
    const lo = [], hi = [];
    for (const p of pts) { while (lo.length > 1 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
    for (const p of pts.slice().reverse()) { while (hi.length > 1 && cross(hi[hi.length - 2], hi[hi.length - 1], p) <= 0) hi.pop(); hi.push(p); }
    return [...lo.slice(0, -1), ...hi.slice(0, -1)].map(([x, y]) => [(x - S / 2) * scale, (y - S / 2) * scale]);
  }
  // ---------- His look (Settings → Nabbit), kept ----------
  // colour: '' follows the accent, else #rrggbb; fur: his fill ('' his own paper white); cloth: the clothes colour;
  // hat, eyes, neck, body: what he wears.
  const LOOK0 = { colour: '', fur: '', cloth: '#2b2a3a', hat: '', eyes: '', neck: '', body: '' };
  let look = { ...LOOK0 };
  try { look = { ...LOOK0, ...JSON.parse(localStorage.getItem('nabbit.look') || '{}') }; } catch { /* the default */ }
  const isHex = (v) => /^#[0-9a-f]{6}$/i.test(v || '');
  const rgbOf = (v) => { const n = parseInt(v.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
  const wearing = () => ({ ...look, clothRgb: rgbOf(isHex(look.cloth) ? look.cloth : LOOK0.cloth) });
  function frame(o) {
    const c = art(o, 4, COL, wearing());
    return { url: c.toDataURL(), hull: hullOf(c, (SIZE * SCALE) / c.width) };
  }
  // The art for anything else (the icon files: scripts/nabbit-icons.html draws them with this).
  window.NabbitArt = { draw: (o, px, hex) => { const c = colours(hex || '#ff2a1f'); return art(o, px, o && o.oneColour ? { ...c, line: c.mono } : c); }, logo: (size, hex) => logo(size, colours(hex || '#ff2a1f')), colours };
  let F = {};
  // The logo (titlebar, sidebar): his head as he is, without the fill (his outline and eyes), in the accent colour.
  const logos = [...document.querySelectorAll('img[src$="assets/icon.png"]')];
  // Drawn for the size it's shown at (device pixels), so each of its pixels is one on the screen: as
  // fine as the screen allows, nothing stretched. → a canvas size × size.
  function logo(size, ac = colours(accent()[0])) {
    const col = { ...ac, line: ac.mono }; // one colour: the accent
    const draw = (pix) => {
      const c = art({ headOnly: true, hollow: true, pix }, 4, col);
      const h = hullOf(c, 1), xs = h.map((p) => p[0]), ys = h.map((p) => p[1]);
      return { c, x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
    };
    // About 23 units across his head and ears: the pixel size that fills the square (less a pixel each side).
    let pix = 23.5 / Math.max(4, size - 2), r = draw(pix);
    const over = Math.max(r.x1 - r.x0, r.y1 - r.y0) / Math.max(4, size - 2);
    if (over > 1) { pix *= over; r = draw(pix); }
    const o = document.createElement('canvas');
    o.width = o.height = size;
    const w = r.x1 - r.x0, hgt = r.y1 - r.y0;
    o.getContext('2d').drawImage(r.c, Math.round(r.c.width / 2 + r.x0), Math.round(r.c.height / 2 + r.y0), Math.ceil(w), Math.ceil(hgt), Math.round((size - w) / 2), Math.round((size - hgt) / 2), Math.ceil(w), Math.ceil(hgt));
    return o;
  }
  function paintLogos() {
    const dpr = window.devicePixelRatio || 1;
    for (const img of logos) {
      const css = img.clientWidth || parseFloat(getComputedStyle(img).width) || 16;
      img.src = logo(Math.max(8, Math.round(css * dpr))).toDataURL();
    }
  }
  // Moved to another screen or zoomed: drawn again for the new pixel size.
  let dprWas = window.devicePixelRatio;
  addEventListener('resize', () => { if (window.devicePixelRatio !== dprWas) { dprWas = window.devicePixelRatio; paintLogos(); } });
  let painted = '', paintN = 0; // paintN: each time his pictures are made again (pixel clothes loading in too)
  function paint() {
    const [a] = accent();
    const key = `${a}|${JSON.stringify(look)}`;
    if (key === painted) return;
    painted = key;
    COL = colours(isHex(look.colour) ? look.colour : a);
    if (isHex(look.fur)) COL.fill = rgbOf(look.fur); // his fur colour (Settings → Nabbit)
    F = {
      stand: frame(), blink: frame({ blink: true }),
      crouch: frame({ hd: 2, hy: 1.2, by: 0.5, legs: 'together' }), // squashed, ready to spring
      air: frame({ hd: -1, hy: -2, legs: 'together' }), // head and hands trailing up
      nod: frame({ hd: 2.4, hy: 0.8 }), nodBlink: frame({ hd: 2.4, hy: 0.8, blink: true }), // the head bob
      step: frame({ hd: 2.4, hy: 0.8, hyL: -1.8, legs: 'together' }),
    };
    // Singing: head up and hands raised, or down on the beat, with each mouth.
    for (const m of ['open', 'o', 'wide']) {
      F[`sing_${m}`] = frame({ hd: -0.8, hy: -1.6, hyL: -0.6, mouth: m });
      F[`singNod_${m}`] = frame({ hd: 1.6, hy: -0.4, mouth: m });
      F[`talk_${m}`] = frame({ mouth: m }); // talking: standing, just the mouth
    }
    paintN++;
    el.style.filter = ''; // flat: no glow
    lastFrame = '';
    paintLogos();
    preview();
    clearTimeout(discordTimer);
    discordTimer = setTimeout(() => toDiscord(isHex(look.colour) ? look.colour : a), 800);
  }
  // Him as he looks, for Discord (Settings → Discord): 512 px, on a dark square. main.js keeps it.
  let discordTimer = null;
  function toDiscord(colour) {
    if (!window.api || !window.api.discordLook) return;
    const c = art({}, 4, COL, wearing());
    const out = document.createElement('canvas');
    out.width = out.height = 512;
    const g = out.getContext('2d', RF);
    g.fillStyle = '#141218';
    g.fillRect(0, 0, 512, 512);
    g.imageSmoothingEnabled = false;
    g.drawImage(c, 26, 26, 460, 460);
    window.api.discordLook({ png: out.toDataURL('image/png'), colour, grid: gridOf(c) });
  }
  // ---------- His status badge (Discord, the stream widget: nabbit-badge.js, badge-dance.js) ----------
  // The poses he loops through, as he looks now (40 × 40 each), and asleep (eyes shut, sunk down).
  let badgeKey = '', badgeC = null;
  function badgePoseCanvases() {
    const k = `${painted}#${paintN}`;
    if (k !== badgeKey || !badgeC) {
      badgeKey = k;
      const wr = wearing();
      badgeC = {
        stand: art({}, 4, COL, wr), nod: art({ hd: 2.4, hy: 0.8 }, 4, COL, wr), step: art({ hd: 2.4, hy: 0.8, hyL: -1.8, legs: 'together' }, 4, COL, wr),
        sleep: art({ blink: true, hd: 2.2, hy: 1.4, by: 0.6, legs: 'together' }, 4, COL, wr),
      };
    }
    return badgeC;
  }
  // A Z (4 × 4), for asleep.
  const ZED = [[0, 0], [1, 0], [2, 0], [3, 0], [2, 1], [1, 2], [0, 3], [1, 3], [2, 3], [3, 3]];
  // frames: [{ key, rot, up, flip, z }] → { w: 48, h: 48, pal, frames: [base64 w × h] } (one palette for
  // all of them, 16 colours at most: what the look server takes).
  function badgeGrids(frames) {
    const P = badgePoseCanvases(), W = 48, n = Math.min(24, frames.length);
    const sheet = document.createElement('canvas');
    sheet.width = W; sheet.height = W * n;
    const g = sheet.getContext('2d', RF);
    g.imageSmoothingEnabled = false;
    const [lr, lg, lb] = COL.line;
    for (let i = 0; i < n; i++) {
      const f = frames[i], c = P[f.key] || P.stand;
      g.save();
      g.beginPath(); g.rect(0, i * W, W, W); g.clip();
      g.translate(24, i * W + 45 - (f.up || 0));
      g.rotate(((f.rot || 0) * Math.PI) / 180);
      if (f.flip) g.scale(-1, 1);
      g.drawImage(c, -20, -40);
      g.restore();
      if (f.z != null) {
        // Three Zs floating up and to the side, the oldest fading out at the top.
        g.fillStyle = `rgb(${lr},${lg},${lb})`;
        for (let k = 0; k < 3; k++) {
          const t = (f.z + k * 2) % 6;
          const zx = 33 + t * 1.2, zy = i * W + 18 - t * 3;
          if (t < 5) for (const [dx, dy] of ZED) g.fillRect(Math.round(zx + dx), Math.round(zy + dy), 1, 1);
        }
      }
    }
    const grid = gridOf(sheet);
    const all = atob(grid.px), each = W * W;
    return { w: W, h: W, pal: grid.pal, frames: Array.from({ length: n }, (_, i) => btoa(all.slice(i * each, (i + 1) * each))) };
  }
  // Him as a small pixel grid (his own pixels: 40 × 40, 16 colours at most), for Nabbit's look server:
  // Discord shows your Nabbit from there when you have no share link. { w, h, pal, px (base64) }.
  function gridOf(c) {
    const w = c.width, h = c.height, d = c.getContext('2d').getImageData(0, 0, w, h).data;
    const count = new Map();
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] >= 128) { const k = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2]; count.set(k, (count.get(k) || 0) + 1); }
    // Near-identical shades (the edges' blends) share one colour, so a small detail in its own colour
    // keeps its place among the 16.
    const dist = (k, p) => (((k >> 16) & 255) - ((p >> 16) & 255)) ** 2 + (((k >> 8) & 255) - ((p >> 8) & 255)) ** 2 + ((k & 255) - (p & 255)) ** 2;
    const pal = [];
    for (const [k] of [...count.entries()].sort((a, b) => b[1] - a[1])) { if (pal.length < 16 && !pal.some((p) => dist(k, p) < 400)) pal.push(k); }
    const near = (k) => { let best = 0, bd = Infinity; for (let j = 0; j < pal.length; j++) { const p = pal[j], dd = (((k >> 16) & 255) - ((p >> 16) & 255)) ** 2 + (((k >> 8) & 255) - ((p >> 8) & 255)) ** 2 + ((k & 255) - (p & 255)) ** 2; if (dd < bd) { bd = dd; best = j; } } return best; };
    let bin = '';
    for (let i = 0; i < d.length; i += 4) bin += String.fromCharCode(d[i + 3] >= 128 ? near((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]) + 1 : 0);
    return { w, h, pal: pal.map((k) => `#${k.toString(16).padStart(6, '0')}`), px: btoa(bin) };
  }
  // ---------- Settings → Nabbit ----------
  const PALETTE = [['#ff2a1f', 'Red'], ['#ff7a1a', 'Orange'], ['#ffc21a', 'Amber'], ['#2ee66b', 'Green'], ['#1ad9c4', 'Teal'], ['#3d8bff', 'Blue'], ['#9b5cff', 'Violet'], ['#ff3fa4', 'Pink']];
  const CLOTH = [['#2b2a3a', 'Charcoal'], ['#f4f1ea', 'White'], ...PALETTE];
  // Fur: his own white first (''), then bunny colours and soft pastels.
  const FUR = [['#f1dfc0', 'Cream'], ['#c9a27c', 'Tan'], ['#8a5a3c', 'Brown'], ['#b8b5ae', 'Grey'], ['#4a4652', 'Dark grey'], ['#f6c6d4', 'Pink'], ['#c6dcf6', 'Blue'], ['#d8c8f4', 'Lavender'], ['#c8f0dc', 'Mint'], ['#f6eaa8', 'Yellow']];
  const $id = (i) => document.getElementById(i);
  function setLook(o) {
    look = { ...look, ...o };
    try { localStorage.setItem('nabbit.look', JSON.stringify(look)); } catch { /* not kept */ }
    paint();
    syncUi();
  }
  function preview() {
    const cv = $id('nb-preview');
    if (!cv || !COL) return;
    const c = art({ blink: false }, 4, COL, wearing());
    const g = cv.getContext('2d', RF);
    g.clearRect(0, 0, cv.width, cv.height);
    g.imageSmoothingEnabled = false; // his pixels, sharp
    g.drawImage(c, 0, 0, cv.width, cv.height);
  }
  function swatches(box, list, cur, pick, auto) {
    box.textContent = '';
    const add = (val, name, cls) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = `st-sw${cls ? ` ${cls}` : ''}`; b.title = name;
      b.setAttribute('role', 'radio'); b.setAttribute('aria-label', name);
      if (val) b.style.setProperty('--sw', val);
      b.dataset.v = val;
      b.addEventListener('click', () => pick(val));
      box.append(b);
    };
    if (auto) add('', 'The accent colour', 'nb-sw-auto');
    for (const [v, n] of list) add(v, n);
  }
  function syncUi() {
    if (!$id('st-nabbit')) return;
    const mark = (box, v) => { for (const b of $id(box).children) { const on = b.dataset.v === (v || ''); b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); } };
    mark('nb-colours', isHex(look.colour) ? look.colour.toLowerCase() : '');
    mark('nb-cloth-colours', (look.cloth || '').toLowerCase());
    if ($id('nb-fur-colours')) mark('nb-fur-colours', isHex(look.fur) ? look.fur.toLowerCase() : '');
    if ($id('nb-fur') && document.activeElement !== $id('nb-fur')) $id('nb-fur').value = isHex(look.fur) ? look.fur : '#f4f1ea';
    if (document.activeElement !== $id('nb-colour')) $id('nb-colour').value = isHex(look.colour) ? look.colour : accent()[0];
    if (document.activeElement !== $id('nb-cloth')) $id('nb-cloth').value = isHex(look.cloth) ? look.cloth : LOOK0.cloth;
    for (const k of ['hat', 'eyes', 'neck', 'body']) { const v = look[k] || ''; $id(`nb-${k}`).value = v.startsWith('c:') && !(COSM.get(v.slice(2)) || {}).unlocked ? '' : v; } // (a locked one isn't worn)
  }
  if ($id('st-nabbit')) {
    swatches($id('nb-colours'), PALETTE, look.colour, (v) => setLook({ colour: v }), true);
    swatches($id('nb-cloth-colours'), CLOTH, look.cloth, (v) => setLook({ cloth: v }));
    if ($id('nb-fur-colours')) {
      swatches($id('nb-fur-colours'), FUR, look.fur, (v) => setLook({ fur: v }), true);
      const auto = $id('nb-fur-colours').querySelector('.nb-sw-auto');
      if (auto) { auto.title = 'His own white'; auto.setAttribute('aria-label', 'His own white'); auto.classList.add('nb-sw-fur0'); }
    }
    // Dragging in the colour picker sends many changes a frame: only the latest is drawn, once a frame
    // (redrawing him for each one made the picker lag).
    const latest = (key) => { let v = null, f = 0; return (e) => { v = e.target.value; if (!f) f = requestAnimationFrame(() => { f = 0; setLook({ [key]: v }); }); }; };
    $id('nb-colour').addEventListener('input', latest('colour'));
    $id('nb-cloth').addEventListener('input', latest('cloth'));
    if ($id('nb-fur')) $id('nb-fur').addEventListener('input', latest('fur'));
    for (const k of ['hat', 'eyes', 'neck', 'body']) {
      const sel = $id(`nb-${k}`);
      for (const [v, n] of ITEMS[k]) { const o = document.createElement('option'); o.value = v; o.textContent = n; sel.append(o); }
      sel.addEventListener('change', () => setLook({ [k]: sel.value }));
    }
    const any = (list) => list[Math.floor(Math.random() * list.length)][0];
    // (Unlocked cosmetics are in the draw too.)
    const pool = (k) => [...ITEMS[k], ...[...COSM.entries()].filter(([, c]) => c.slot === k && c.unlocked).map(([id, c]) => [`c:${id}`, c.name])];
    $id('nb-random').addEventListener('click', () => setLook({
      colour: Math.random() < 0.25 ? '' : any(PALETTE), fur: Math.random() < 0.5 ? '' : any(FUR), cloth: any(CLOTH),
      hat: any(pool('hat')), eyes: Math.random() < 0.5 ? '' : any(pool('eyes')), neck: Math.random() < 0.4 ? '' : any(pool('neck')), body: Math.random() < 0.4 ? '' : any(pool('body')),
    }));
    $id('nb-reset').addEventListener('click', () => setLook({ ...LOOK0 }));
    // Unlocked something meanwhile: the lists catch up when you come back.
    addEventListener('focus', () => { if ($id('st-nabbit') && $id('st-nabbit').offsetParent) loadCosmetics(); });
  }
  loadBuilt(); // the pixel clothes
  loadCosmetics(); // the catalog, once at start
  addEventListener('nabbit-unlocked', () => loadCosmetics()); // a loot crate opened (xp-ui.js)
  window.NabbitPet = {
    get look() { return { ...look }; }, setLook,
    // His pictures as he looks now (the mini player draws him): { stand, blink, nod, crouch, air } data URLs.
    frames() { paint(); return F.stand ? { stand: F.stand.url, blink: F.blink.url, nod: F.nod.url, step: F.step.url, crouch: F.crouch.url, air: F.air.url, sing: F.sing_open.url } : null; },
    // Changes whenever his pictures do (the mini player and the paw cursor fetch them again then).
    get lookKey() { return `${painted}#${paintN}`; },
    // Where he is (his box's top-left, px), which way he faces, what he's doing and where the floor is
    // (his pet follows him: nabbit-buddy.js).
    get pos() { return { x, y, face, state, size: SIZE * SCALE, ground: ground() }; },
    // His status badge (nabbit-badge.js): the dance he's doing
    // to this song, his poses as pictures, and an animation as pixel grids for a GIF.
    get danceStyle() { try { return danceStyle(); } catch { return 'groove'; } },
    badgePoses() { const p = badgePoseCanvases(); return Object.fromEntries(Object.entries(p).map(([k, c]) => [k, c.toDataURL()])); },
    badgeGrids(frames) { return badgeGrids(frames); },
    // Him standing, eyes open and shut, as he looks now with what he wears (40 × 40 pixel canvases): the
    // Discord bot's banner and avatar (bot-look.js).
    profileArt() { const wr = wearing(); return { stand: art({}, 4, COL, wr), blink: art({ blink: true }, 4, COL, wr) }; },
  };
  // Settings → Appearance sets the accent on the page's root (and the theme can change it).
  new MutationObserver(() => paint()).observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'class', 'data-theme'] });
  new MutationObserver(() => paint()).observe(document.body, { attributes: true, attributeFilter: ['class', 'data-theme'] });

  const el = document.createElement('div');
  el.id = 'nabbit-pet';
  el.setAttribute('aria-hidden', 'true');
  Object.assign(el.style, {
    position: 'fixed', left: '0', top: '0', width: `${SIZE * SCALE}px`, height: `${SIZE * SCALE}px`, zIndex: '60', // over the play bar (50), under dialogs
    cursor: 'grab', touchAction: 'none', transformOrigin: '50% 50%', // he turns about his middle
    backgroundSize: '100% 100%', imageRendering: 'pixelated', willChange: 'transform',
  });
  document.body.append(el);

  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let x = Math.random() * (innerWidth - 100) + 20, face = 1, target = x, state = 'idle', until = 0, lastFrame = '';
  paint();
  syncUi();
  const show = (k) => { if (k !== lastFrame) { el.style.backgroundImage = `url(${F[k].url})`; lastFrame = k; } };
  // Where he stands: the top of the play bar when it's showing, else the bottom of the window.
  // Kept, not measured each frame (measuring makes the page lay itself out again, every frame, after
  // anything changes, which is slow on slower PCs): read again when the bar or the window changes.
  let groundY = null;
  function ground() {
    if (groundY == null) {
      const bar = document.getElementById('lp-bar');
      groundY = innerHeight;
      if (bar && !bar.classList.contains('hidden')) { const b = bar.getBoundingClientRect(); if (b.height > 0) groundY = b.top; }
    }
    return groundY;
  }
  {
    const again = () => { groundY = null; };
    addEventListener('resize', again);
    const bar = document.getElementById('lp-bar');
    if (bar) { new ResizeObserver(again).observe(bar); new MutationObserver(again).observe(bar, { attributes: true, attributeFilter: ['class', 'style'] }); }
    new MutationObserver(again).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  }
  // Off somewhere (mostly a short way, sometimes across the window), or a rest.
  function next(now) {
    if (state === 'go' || calm.matches) {
      state = 'idle';
      until = now + 1200 + Math.random() * 4000;
      return;
    }
    state = 'go';
    const w = innerWidth - SIZE * SCALE - 16;
    const span = Math.random() < 0.25 ? w : 90 + Math.random() * 240;
    target = Math.max(8, Math.min(w, x + (Math.random() < 0.5 ? -1 : 1) * span));
    face = target < x ? -1 : 1;
    hopStart(now);
  }
  // One hop: crouch, a jump forward in an arc, land (a crouch again), then the next.
  const CROUCH = 110, AIR = 380, LAND = 120;
  let hop = null;
  function hopStart(now) {
    const left = target - x;
    const len = Math.sign(left) * Math.min(Math.abs(left), 34 + Math.random() * 24);
    hop = { t0: now, from: x, len, high: 14 + Math.random() * 10 };
  }
  // ---------- The beat ----------
  // While music plays he dances: a head bob on every beat, a sway across two, a step on the
  // off-bars and a little hop to turn round every other bar. The beat comes from the song's grid
  // (yours, or the DJ analysis if it's done) when there is one, else it's followed live from the
  // kick drum: hits every 10 ms over the last 8 s, the tempo (60–200 BPM) where they repeat best,
  // and where the beats fall in it.
  const BIN = 10, NB = 800;
  const env = new Float32Array(NB);
  let envAt = 0, fluxAvg = 0, live = null, nextFit = 0, hearing = 0;
  // The tempo is settled once per song: the first readings (one a second) vote, and once five of six
  // agree it's locked for the whole song. After that each reading only nudges where the beats fall (a
  // quarter of the way each time), and one at half or double the tempo counts as agreeing. Quiet parts
  // keep the locked grid going. Only a new tempo that holds for 15 readings in a row (a real change in
  // the song) unlocks it; a new song, or 4 s of silence, starts over.
  const lock = { song: '', period: 0, votes: [], strikes: 0, alt: [] };
  function resetLock(song) { lock.song = song; lock.period = 0; lock.votes = []; lock.strikes = 0; lock.alt = []; live = null; }
  const median = (xs) => { const a = xs.slice().sort((x, y) => x - y); return a[Math.floor(a.length / 2)]; };
  function listen(now) {
    const fx = window.PlayerFx;
    const f = fx && fx.pulse ? fx.pulse() : null;
    const song = (window.Player && window.Player.songId) || '';
    if (song !== lock.song) resetLock(song);
    if (f == null) { if (lock.period && hearing && now - hearing > 4000) resetLock(song); return; }
    hearing = now;
    const bin = Math.floor(now / BIN);
    if (!envAt || bin - envAt > NB) { env.fill(0); envAt = bin; }
    while (envAt < bin) { envAt++; env[envAt % NB] = 0; }
    fluxAvg += (f - fluxAvg) * 0.02;
    env[bin % NB] = Math.max(env[bin % NB], Math.max(0, f - fluxAvg * 1.2));
    if (now > nextFit) { nextFit = now + 1000; fit(bin); }
  }
  function fit(bin) {
    const n = NB, e = new Float32Array(n);
    for (let i = 0; i < n; i++) e[i] = env[(bin - n + 1 + i + NB * 2) % NB];
    let e0 = 0; for (let i = 0; i < n; i++) e0 += e[i] * e[i];
    if (e0 < 1e-6) { if (!lock.period) live = null; return; }
    // The tempo: where the hits line up with themselves a beat later, leaning towards ~120 BPM.
    let best = 0, bestL = 0;
    const score = new Float32Array(101);
    for (let L = 30; L <= 100; L++) {
      let a = 0; for (let i = L; i < n; i++) a += e[i] * e[i - L];
      a /= (n - L);
      const w = Math.exp(-0.5 * (Math.log2((6000 / L) / 120) / 0.9) ** 2);
      score[L] = a;
      if (a * w > best) { best = a * w; bestL = L; }
    }
    if (!bestL || score[bestL] / (e0 / n) < 0.12) { if (!lock.period) live = null; return; }
    let L = bestL;
    if (bestL > 30 && bestL < 100) { const y0 = score[bestL - 1], y1 = score[bestL], y2 = score[bestL + 1], d = y0 - 2 * y1 + y2; if (d < 0) L = bestL + Math.max(-0.5, Math.min(0.5, (0.5 * (y0 - y2)) / d)); }
    let period = L * BIN;
    if (lock.period) {
      const m = [0.5, 1, 2].reduce((a, k) => (Math.abs(Math.log((period * k) / lock.period)) < Math.abs(Math.log((period * a) / lock.period)) ? k : a), 1);
      if (Math.abs(period * m - lock.period) / lock.period <= 0.04) { lock.strikes = 0; lock.alt = []; period = lock.period; }
      else {
        lock.strikes++; lock.alt.push(period);
        if (lock.strikes < 15) period = lock.period; // a passing disagreement: the grid holds
        else { const alt = median(lock.alt); resetLock(lock.song); lock.period = alt; period = alt; }
      }
    } else {
      lock.votes.push(period);
      if (lock.votes.length > 10) lock.votes.shift();
      if (lock.votes.length >= 6) {
        const m = median(lock.votes);
        if (lock.votes.filter((v) => Math.abs(v - m) / m <= 0.03).length >= 5) { lock.period = m; period = m; }
      }
    }
    // Where the beats fall at this tempo: the phase that lands on the most (and the latest) hits.
    const Lp = period / BIN;
    let bp = 0, bph = 0;
    for (let ph = 0; ph < Math.ceil(Lp); ph++) {
      let a = 0;
      for (let k = 0; ; k++) { const i = Math.round(n - 1 - ph - k * Lp); if (i < 0) break; a += e[i] * (1 + (k < 8 ? 1 : 0)); }
      if (a > bp) { bp = a; bph = ph; }
    }
    const lastBeat = (bin - bph) * BIN;
    if (live && Math.abs(live.period - period) / period < 0.001) {
      // Same tempo: the beats nudged a little towards where they're heard (counted from the first beat,
      // so the bars carry on).
      const k = Math.round((lastBeat - live.at) / period);
      let d = lastBeat - (live.at + k * period);
      d -= Math.round(d / period) * period;
      live = { period, at: live.at + d * (lock.period ? 0.25 : 0.5) };
    } else if (live && Math.abs(live.period - period) / period < 0.06) {
      // Settling (or just locked) near the tempo it had: the count carries on.
      const k = Math.round((lastBeat - live.at) / live.period);
      live = { period, at: lastBeat - k * period };
    } else live = { period, at: lastBeat };
  }
  // Where in the beat he is now: { n (beats so far), ph (0..1 through this one), period (ms) }, or null.
  function beatNow(now) {
    const P = window.Player;
    const g = P && P.beat;
    if (g && g.bpm > 0) {
      const b = (g.time - g.offset) / (60 / g.bpm);
      return { n: Math.floor(b), ph: b - Math.floor(b), period: (60000 / g.bpm) / g.rate };
    }
    if (!live || now - hearing > 300) return null;
    const b = (now - live.at) / live.period;
    return { n: Math.floor(b), ph: b - Math.floor(b), period: live.period };
  }
  window.NabbitBeat = () => beatNow(performance.now()); // (look.js: the pixel logo dances to it)
  // The logos (title bar, sidebar) dance too, to the same beat: a nod down on each beat and a sway
  // over two, a little bigger on the sidebar's. Still when nothing's playing.
  let logoStill = true;
  function logoDance(bt) {
    if ((window.NabbitLite && window.NabbitLite.reduceFx)) bt = null; // Reduce effects: the logos stay still
    if (!bt) {
      if (!logoStill) { for (const img of logos) { img.style.transform = ''; img.classList.remove('dancing'); } logoStill = true; }
      return;
    }
    logoStill = false;
    const nod = bt.ph < 0.3 ? 1 - bt.ph / 0.3 : 0; // down on the beat, back up by a third of the way
    const sway = Math.sin(Math.PI * ((((bt.n % 2) + 2) % 2) + bt.ph)); // one way and back over two beats
    for (const img of logos) {
      img.classList.add('dancing');
      const k = (img.clientWidth || 16) / 30; // 1 on the sidebar's 30 px logo
      img.style.transform = `translateY(${(nod * 2.5 * k).toFixed(2)}px) rotate(${(sway * 7).toFixed(2)}deg) scale(${(1 + nod * 0.06).toFixed(3)}, ${(1 - nod * 0.08).toFixed(3)})`;
    }
  }
  let danceX = 0;
  // His dance by the song's genre (dance-style.js): its genre tag (your files), else its Last.fm tags
  // (a streamed song, with your Last.fm key: looked up once a song).
  let dStyle = 'groove', dSong = '';
  function danceStyle() {
    const P = window.Player, DS = window.NabbitDanceStyle;
    if (!P || !DS) return 'groove';
    const id = P.songId;
    if (id === dSong) return dStyle;
    dSong = id;
    dStyle = DS.styleOf(P.genre);
    const info = P.nowInfo;
    if (dStyle === 'groove' && info && info.title && window.api && window.api.songInfo) {
      window.api.songInfo({ artist: String(info.artist || '').split(/\s*(?:,|&| x | feat\.?)\s*/i)[0], title: info.title, lfOnly: true })
        .then((r) => { if (dSong === id && r && r.lf && r.lf.tags) dStyle = DS.styleOf(r.lf.tags); }).catch(() => {});
    }
    return dStyle;
  }
  function dance(now, bt) {
    const style = danceStyle();
    if (style !== 'groove') return danceAs(style, now, bt);
    const bar = Math.floor(bt.n / 4), inBar = ((bt.n % 4) + 4) % 4, ph = bt.ph;
    // The bob: down on the beat, back up by a third of the way through it.
    let key = ph < 0.3 ? 'nod' : 'stand';
    // The sway: one way and back over two beats.
    let rot = 6 * Math.sin(Math.PI * ((((bt.n % 2) + 2) % 2) + ph));
    let up = 0;
    const off = bar % 2 === 1;
    // Every other bar, the last beat's a hop that turns him round.
    if (off && inBar === 3) {
      up = Math.sin(Math.PI * ph) * 12; key = ph < 0.12 || ph > 0.88 ? 'nod' : 'air'; rot *= 0.3;
      if (ph > 0.5 && danceX !== bt.n) { danceX = bt.n; face = -face; }
    } else if (off && (inBar === 0 || inBar === 2)) {
      // A step on the beat (feet together, a little along), on the off-bars.
      if (ph < 0.3) { key = 'step'; x += face * 14 * (0.3 - ph) * 0.06; }
    }
    if (key === 'stand' && now % 3900 < 120) key = 'blink';
    if (key === 'nod' && now % 3900 < 120) key = 'nodBlink';
    return { key, rot, up };
  }
  // The genre dances. Each returns his pose (key), lean (rot, degrees) and lift (up, pixels) for this
  // moment of the beat (bt.n beats in, bt.ph through this one).
  let stepSide = 1, stepBeat = -1;
  function danceAs(style, now, bt) {
    const ph = bt.ph, n = bt.n, inBar = ((n % 4) + 4) % 4;
    let key = 'stand', rot = 0, up = 0;
    if (style === 'headbang') {
      // Down hard on every half beat, leaning into it.
      const h = (ph * 2) % 1;
      key = h < 0.35 ? 'nod' : 'stand';
      rot = face * (h < 0.35 ? 10 * (1 - h / 0.35) : 0) + 2 * Math.sin(Math.PI * 2 * ph);
    } else if (style === 'bounce') {
      // A deep bounce on every beat (down on it, up between), shoulders one way then the other.
      key = ph < 0.25 ? 'nod' : 'stand';
      up = Math.sin(Math.PI * ph) * 6;
      rot = (n % 2 === 0 ? 1 : -1) * 7 * Math.sin(Math.PI * Math.min(1, ph * 1.4));
    } else if (style === 'twostep') {
      // A step to the side on every beat (out on one, back on the next), pumping down on it.
      if (stepBeat !== n) { stepBeat = n; stepSide = n % 2 === 0 ? 1 : -1; }
      key = ph < 0.3 ? 'step' : 'stand';
      if (ph < 0.3) x += stepSide * face * 0.55;
      up = ph > 0.3 ? Math.sin(Math.PI * (ph - 0.3) / 0.7) * 3 : 0;
      rot = stepSide * 4;
      if (inBar === 3 && ph > 0.5 && danceX !== n) { danceX = n; face = -face; } // turns round each bar
    } else {
      // sway: one slow lean over the whole bar and back over the next, no hops, a soft nod on the one.
      const t = ((n % 8) + 8) % 8 + ph;
      rot = 9 * Math.sin((Math.PI * t) / 4);
      key = inBar === 0 && ph < 0.25 ? 'nod' : 'stand';
    }
    if (key === 'stand' && now % 3900 < 120) key = 'blink';
    if (key === 'nod' && now % 3900 < 120) key = 'nodBlink';
    return { key, rot, up };
  }
  // ---------- Singing along ----------
  // Now and then (every half a minute or so, Settings → Nabbit) he sings a bar or two with the song:
  // one syllable a beat (or held over two), with rests, on notes of the song's key (its pentatonic
  // scale, from the DJ analysis), and lands on the key's root. The voices are recordings (Ahh, Nah and
  // Noo sung on E4, Mi on G4) played faster or slower for each note. Only when the key is known.
  const VOICES = [['ahh', 64, 'open'], ['nah', 64, 'open'], ['noo', 64, 'o'], ['mi', 67, 'wide']].map(([n, midi, mouth]) => {
    const a = new Audio(`assets/sing/${n}.mp3`);
    a.preload = 'auto';
    return { n, midi, mouth, a };
  });
  let singOn = true;
  try { singOn = localStorage.getItem('nabbit.sing') !== '0'; } catch { /* on */ }
  // His voice (the sounds when he sings, talks and bumps into things): Settings → Nabbit. Off keeps the
  // singing and the speech bubbles, silent.
  let voiceOn = true;
  try { voiceOn = localStorage.getItem('nabbit.voice') !== '0'; } catch { /* on */ }
  // In another window (alt-tabbed) or minimised: no singing, no comments. What he's in the middle of stops.
  const away = () => document.hidden || !document.hasFocus();
  const goneAway = () => { phrase = null; hush(performance.now(), true); if (talk) endTalk(); };
  addEventListener('blur', goneAway);
  document.addEventListener('visibilitychange', () => { if (document.hidden) goneAway(); });
  let phrase = null, nextSing = 0, singSong = '', voice = null;
  // Camelot ("8B", "5A") → the key's root (0 = C) and whether it's minor.
  function keyOfCamelot(cam) {
    const m = /^(\d{1,2})([AB])$/.exec(String(cam || ''));
    if (!m) return null;
    const major = ((((Number(m[1]) - 8) * 7) % 12) + 12) % 12;
    return m[2] === 'A' ? { tonic: (major + 9) % 12, minor: true } : { tonic: major, minor: false };
  }
  // His range: around his own voice (E4), so the notes aren't too squeaky or too slow.
  const LOW = 57, HIGH = 72;
  function makePhrase(bt, key, shift) {
    const steps = key.minor ? [0, 3, 5, 7, 10] : [0, 2, 4, 7, 9];
    const notes = [];
    for (let m = LOW; m <= HIGH; m++) if (steps.includes((((m - key.tonic - shift) % 12) + 12) % 12)) notes.push(m);
    const roots = notes.filter((m) => (((m - key.tonic - shift) % 12) + 12) % 12 === 0);
    if (!notes.length || !roots.length) return null;
    const near = (list, to) => list.reduce((a, b) => (Math.abs(b - to) < Math.abs(a - to) ? b : a));
    const len = Math.random() < 0.55 ? 4 : 8;
    // Starts on the root or the fifth near the middle of his range, steps about, ends on a root.
    let i = notes.indexOf(near(Math.random() < 0.6 ? roots : notes.filter((m) => [0, 7].includes((((m - key.tonic - shift) % 12) + 12) % 12)).concat(roots), 64));
    let v = VOICES[Math.floor(Math.random() * VOICES.length)];
    const out = [];
    for (let b = 0; b < len;) {
      const last = b >= len - 2;
      if (b > 0 && !last && Math.random() < 0.18) { out.push(null); b++; continue; }
      const hold = last ? len - b : Math.random() < 0.22 && b + 2 < len - 1 ? 2 : 1;
      if (last) i = notes.indexOf(near(roots, notes[i]));
      if (Math.random() < 0.4) v = VOICES[Math.floor(Math.random() * VOICES.length)];
      out.push({ midi: notes[i], v, beats: hold });
      for (let k = 1; k < hold; k++) out.push(false); // held over
      b += hold;
      const step = [-2, -1, -1, 1, 1, 2][Math.floor(Math.random() * 6)];
      i = Math.max(0, Math.min(notes.length - 1, i + step));
    }
    return { from: bt.n + 1, notes: out, played: -1 };
  }
  function hush(now, quick) {
    if (!voice) return;
    voice.fadeAt = Math.min(voice.fadeAt, now);
    voice.endAt = Math.min(voice.endAt, now + (quick ? 40 : 90));
  }
  // How loud the song is right now (its RMS over the last half second or so, before the volume): he sings
  // at the song's own level, so a quiet song gets a quiet Nabbit and a loud master a loud one.
  let loud = 0.15, loudAt = 0;
  function hearLoud(now) {
    if (now - loudAt < 50) return;
    const dt = loudAt ? Math.min(0.5, (now - loudAt) / 1000) : 0.05;
    loudAt = now;
    const r = window.PlayerFx && window.PlayerFx.rms ? window.PlayerFx.rms() : null;
    if (r == null) return;
    loud += (r - loud) * (1 - Math.exp(-dt / 0.5));
  }
  function sing(n, now, period) {
    const vol = window.Player ? window.Player.volume : 0;
    if (!(vol > 0.001)) return;
    hush(now, true);
    try {
      // Voice off (Settings → Nabbit): he still sings, mouth and all, without a sound.
      const rate = 2 ** ((n.midi - n.v.midi) / 12);
      const a = voiceOn ? n.v.a.cloneNode() : null;
      if (a) {
        a.preservesPitch = false;
        a.playbackRate = rate;
        // His voice well under the song (about 10 dB: the song carries it, he's in the background); the
        // recordings' level is about 0.2 RMS (−14 dB). Never past half his full voice.
        a.volume = Math.min(1, vol * Math.min(0.5, (loud * 0.32) / 0.2));
        a.play().catch(() => {});
      }
      const dur = ((n.v.a.duration || 0.75) / rate) * 1000;
      const end = now + Math.min(dur, n.beats * period - 40);
      voice = { a, mouth: n.v.mouth, vol: a ? a.volume : 0, fadeAt: end - 90, endAt: end, mouthUntil: Math.min(end, now + dur * 0.85) };
    } catch { /* no audio output */ }
    tootle();
  }
  // Each frame: a phrase started at a bar's first beat now and then, the next note on each beat, the
  // voice faded out at its end. → the mouth to show ('open' | 'o' | 'wide'), or null.
  function singTick(now, bt) {
    if (bt && singOn) hearLoud(now);
    if (voice) {
      if (now >= voice.endAt) { try { if (voice.a) voice.a.pause(); } catch { /* gone */ } voice = null; }
      else if (now >= voice.fadeAt && voice.a) voice.a.volume = Math.max(0, voice.vol * (1 - (now - voice.fadeAt) / Math.max(1, voice.endAt - voice.fadeAt)));
    }
    const P = window.Player, g = bt && P && P.beat;
    const song = (P && P.songId) || '';
    if (song !== singSong) { singSong = song; phrase = null; hush(now, true); nextSing = now + 10000 + Math.random() * 15000; }
    if (!bt || !singOn || calm.matches || !g || !g.camelot || away()) { if (phrase) { phrase = null; hush(now); } return voice && now < voice.mouthUntil ? voice.mouth : null; }
    const key = keyOfCamelot(g.camelot);
    if (!phrase && key && now > nextSing && ((bt.n % 4) + 4) % 4 === 3 && bt.ph > 0.5) phrase = makePhrase(bt, key, Math.round(g.shift || 0));
    if (phrase) {
      const k = bt.n - phrase.from;
      if (k >= phrase.notes.length || k < -1) { phrase = null; nextSing = now + 22000 + Math.random() * 30000; }
      else if (k >= 0 && k !== phrase.played && bt.ph < 0.35) {
        phrase.played = k;
        const n = phrase.notes[k];
        if (n) sing(n, now, bt.period);
        else if (n === null) hush(now);
      }
    }
    return voice && now < voice.mouthUntil ? voice.mouth : null;
  }
  // Music notes floating up from him while he sings, in his colour.
  const GLYPHS = [
    ['..#...', '..##..', '..#.#.', '..#..#', '..#...', '###...', '###...', '.#....'],
    ['.#####', '.#...#', '.#...#', '.#...#', '##..##', '##..##'],
  ];
  let notesUp = [];
  function tootle() {
    if (calm.matches) return;
    const b = el.getBoundingClientRect();
    const col = COL ? `rgb(${COL.line.join(',')})` : '#ff2a1f';
    notesUp.push({ x: b.left + b.width * (face > 0 ? 0.72 : 0.28) + (Math.random() - 0.5) * 10, y: b.top + b.height * 0.25, vx: face * (8 + Math.random() * 22), vy: -(40 + Math.random() * 25),
      life: 0, max: 1.5 + Math.random() * 0.5, g: GLYPHS[Math.random() < 0.6 ? 0 : 1], col, wob: Math.random() * 6 });
    if (notesUp.length > 24) notesUp.shift();
  }
  function drawNotes(dt) {
    notesUp = notesUp.filter((m) => (m.life += dt) < m.max);
    for (const m of notesUp) {
      m.x += (m.vx + Math.sin(m.life * 5 + m.wob) * 14) * dt; m.y += m.vy * dt;
      dg.globalAlpha = Math.min(1, (m.max - m.life) / 0.5) * Math.min(1, m.life / 0.15);
      dg.fillStyle = m.col;
      const px = 2, x0 = Math.round(m.x / px) * px, y0 = Math.round(m.y / px) * px;
      m.g.forEach((row, yy) => { for (let xx = 0; xx < row.length; xx++) if (row[xx] === '#') dg.fillRect(x0 + xx * px, y0 + yy * px, px, px); });
    }
  }
  if ($id('nb-sing')) { $id('nb-sing').checked = singOn; $id('nb-sing').addEventListener('change', (e) => { window.NabbitPet.sings = e.target.checked; if (!singOn) { phrase = null; hush(performance.now(), true); } }); }
  if ($id('nb-voice')) { $id('nb-voice').checked = voiceOn; $id('nb-voice').addEventListener('change', (e) => { window.NabbitPet.talkSounds = e.target.checked; if (!voiceOn) hush(performance.now(), true); }); }
  window.NabbitPet && Object.defineProperty(window.NabbitPet, 'talkSounds', { get: () => voiceOn, set: (v) => { voiceOn = !!v; try { localStorage.setItem('nabbit.voice', voiceOn ? '1' : '0'); } catch { /* not kept */ } }, configurable: true });
  window.NabbitPet && Object.defineProperty(window.NabbitPet, 'sings', { get: () => singOn, set: (v) => { singOn = !!v; try { localStorage.setItem('nabbit.sing', singOn ? '1' : '0'); } catch { /* not kept */ } }, configurable: true });

  // ---------- Dust ----------
  // Little square puffs (pixel-sized) where he lands, bounces, hits a wall or skids.
  const dust = document.createElement('canvas');
  dust.setAttribute('aria-hidden', 'true');
  Object.assign(dust.style, { position: 'fixed', inset: '0', pointerEvents: 'none', zIndex: '59', imageRendering: 'pixelated', display: 'none' });
  document.body.append(dust);
  const dg = dust.getContext('2d');
  let motes = [];
  const fitDust = () => { dust.width = innerWidth; dust.height = innerHeight; };
  fitDust();
  addEventListener('resize', fitDust);
  // n motes at (px, py); side: which way they mostly go (−1 left, 1 right, 0 both).
  let shadeAt = -1e9, shadeV = '#9c9c98';
  function puff(px, py, n, side) {
    if (calm.matches || (window.NabbitLite && window.NabbitLite.reduceFx)) return; // Reduce effects: no dust
    // The theme's grey, read at most once a second (reading styles each frame is slow).
    const nowS = performance.now();
    if (nowS - shadeAt > 1000) { shadeAt = nowS; shadeV = getComputedStyle(document.documentElement).getPropertyValue('--muted').trim() || '#9c9c98'; }
    const shade = shadeV;
    for (let i = 0; i < Math.round(n); i++) {
      const dir = side || (Math.random() < 0.5 ? -1 : 1);
      motes.push({ x: px + (Math.random() - 0.5) * 18, y: py - Math.random() * 4, vx: dir * (40 + Math.random() * 160), vy: -(30 + Math.random() * 120),
        life: 0, max: 0.45 + Math.random() * 0.45, size: 3 * (1 + Math.floor(Math.random() * 2)), color: shade });
    }
    if (motes.length > 300) motes = motes.slice(-300);
  }
  let dustDirty = false, dustBox = null;
  function drawDust(dt) {
    // Nothing to draw: the canvas is taken out of the picture (a window-sized layer over everything
    // costs the graphics card on every frame, even empty).
    if (!motes.length && !notesUp.length) { if (dustDirty) { dg.clearRect(0, 0, dust.width, dust.height); dustDirty = false; dust.style.display = 'none'; } return; }
    if (!dustDirty) dust.style.display = '';
    dustDirty = true;
    // Only the part drawn on last frame is cleared (not the whole window).
    if (notesUp.length || !dustBox) dg.clearRect(0, 0, dust.width, dust.height);
    else dg.clearRect(dustBox[0], dustBox[1], dustBox[2] - dustBox[0], dustBox[3] - dustBox[1]);
    dustBox = null;
    drawNotes(dt);
    motes = motes.filter((m) => (m.life += dt) < m.max);
    for (const m of motes) {
      m.vy += 260 * dt; m.vx *= 1 - 2.5 * dt; m.vy *= 1 - 1.5 * dt;
      m.x += m.vx * dt; m.y += m.vy * dt;
      dg.globalAlpha = 0.75 * (1 - m.life / m.max);
      dg.fillStyle = m.color;
      const mx = Math.round(m.x / 3) * 3, my = Math.round(m.y / 3) * 3;
      dg.fillRect(mx, my, m.size, m.size);
      if (!dustBox) dustBox = [mx - 2, my - 2, mx + m.size + 2, my + m.size + 2];
      else { dustBox[0] = Math.min(dustBox[0], mx - 2); dustBox[1] = Math.min(dustBox[1], my - 2); dustBox[2] = Math.max(dustBox[2], mx + m.size + 2); dustBox[3] = Math.max(dustBox[3], my + m.size + 2); }
    }
    dg.globalAlpha = 1;
  }

  // ---------- Picking him up ----------
  // held: follows the pointer (swinging with how fast you move him); fall: drops to the ground;
  // down: lies there if it was a real fall; getup: back on his feet, then on his way.
  // Lie on the side he's already tipping to (facing that way), so he never flips over first.
  function sideFromTurn(turn) {
    const r = ((((turn + 180) % 360) + 360) % 360) - 180;
    if (Math.abs(r) > 15) face = r > 0 ? 1 : -1;
  }
  // How far he reaches from the middle of his box, turned rot° and facing face: { down, up, left, right } (px).
  function reach(key, turn) {
    const h = (F[key] || F.stand).hull, a = (turn * Math.PI) / 180, c = Math.cos(a), sn = Math.sin(a);
    let down = -1e9, up = -1e9, left = -1e9, right = -1e9;
    for (const [px, py] of h) {
      const lx = px * face, dx = lx * c - py * sn, dy = lx * sn + py * c;
      if (dy > down) down = dy; if (-dy > up) up = -dy; if (dx > right) right = dx; if (-dx > left) left = -dx;
    }
    return { down, up, left, right };
  }
  let curRot = 0; // his turn last frame (for how far he reaches)
  let y = 0, vx = 0, vy = 0, tilt = 0, spin = 0, grab = null, downAt = 0, fallFrom = 0, hard = false, trail = [];
  el.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0) return;
    ev.preventDefault();
    el.setPointerCapture(ev.pointerId);
    const b = el.getBoundingClientRect();
    grab = { dx: ev.clientX - b.left, dy: ev.clientY - b.top, lastX: ev.clientX };
    trail = [];
    state = 'held'; hop = null; tilt = 0;
    el.style.cursor = 'grabbing';
  });
  el.addEventListener('pointermove', (ev) => {
    if (state !== 'held' || !grab) return;
    x = ev.clientX - grab.dx;
    y = ev.clientY - grab.dy;
    tilt = Math.max(-35, Math.min(35, tilt + (ev.clientX - grab.lastX) * 1.2));
    grab.lastX = ev.clientX;
    // The last tenth of a second of movement: the throw's speed when you let go.
    const t = performance.now();
    trail.push([t, x, y]);
    while (trail.length > 2 && t - trail[0][0] > 100) trail.shift();
  });
  const drop = () => {
    if (state !== 'held') return;
    // Thrown at the speed he was moving (a still let-go just drops him).
    const t = performance.now();
    const a = trail[0], z = trail[trail.length - 1];
    vx = vy = 0;
    if (a && z && z[0] - a[0] > 10 && t - z[0] < 80) { const s2 = (z[0] - a[0]) / 1000; vx = (z[1] - a[1]) / s2; vy = (z[2] - a[2]) / s2; }
    const cap = 2600, sp = Math.hypot(vx, vy);
    if (sp > cap) { vx *= cap / sp; vy *= cap / sp; }
    state = 'fly'; grab = null; fallFrom = y; hard = sp > 900; spin = tilt;
    if (Math.abs(vx) > 20) face = vx < 0 ? -1 : 1;
    el.style.cursor = 'grab';
  };
  // Thrown by the music (the first drop: drop-throw.js): up and away, tumbling, as if you'd flung him.
  // Not while you're holding him, already flying, or with reduced motion.
  function fling(o = {}) {
    if (calm.matches || state === 'held' || state === 'fly' || state === 'skid' || state === 'down' || state === 'getup') return false;
    const dir = o.dir || (x > innerWidth / 2 ? -1 : 1);
    vx = dir * (o.vx != null ? o.vx : 700 + Math.random() * 600);
    vy = -(o.vy != null ? o.vy : 1100 + Math.random() * 500);
    state = 'fly'; hop = null; fallFrom = y; hard = true; spin = 0; face = dir;
    if (o.say && !talk) say(o.say);
    return true;
  }
  el.addEventListener('pointerup', drop);
  el.addEventListener('pointercancel', drop);
  el.addEventListener('lostpointercapture', drop);

  let last = performance.now();
  // ---------- Talking ----------
  // A speech bubble over his head: it pops up, the words type in a letter at a time (each one hops
  // into place) while his mouth moves and he chatters in his voice (assets/voice), it stays long enough to read,
  // then it pops away. NabbitPet.say(text, { by }) — nabbit-talk.js has him read out comments.
  const bub = document.createElement('div');
  bub.className = 'nb-bubble hidden';
  bub.setAttribute('role', 'status');
  bub.setAttribute('aria-live', 'polite');
  const bubIn = document.createElement('div'), bubText = document.createElement('div'), bubBy = document.createElement('div');
  bubIn.className = 'nb-bin'; bubText.className = 'nb-btext'; bubBy.className = 'nb-bby';
  bubIn.append(bubText, bubBy);
  bub.append(bubIn);
  document.body.append(bub);
  let talk = null;
  // His talking voice: 30 short syllables (assets/voice/1–30.wav), a random one every few letters,
  // each a touch higher or lower, at the player's volume.
  const TALK = Array.from({ length: 30 }, (_, i) => { const a = new Audio(`assets/voice/${i + 1}.wav`); a.preload = 'auto'; return a; });
  let lastSyl = -1;
  function blip() {
    const vol = window.Player ? window.Player.volume : 0.5;
    if (!(vol > 0.001) || !window.NabbitPet || window.NabbitPet.talkSounds === false) return;
    try {
      let i = Math.floor(Math.random() * TALK.length);
      if (i === lastSyl) i = (i + 1) % TALK.length;
      lastSyl = i;
      const a = TALK[i].cloneNode();
      a.preservesPitch = false;
      a.playbackRate = 0.92 + Math.random() * 0.2;
      a.volume = Math.min(1, vol * 0.55);
      a.play().catch(() => {});
    } catch { /* no audio output */ }
  }
  // Thrown into a wall or the floor: one of his syllables, louder and higher the harder he hits
  // (speed in px/s). Not more than one every 150 ms, so a run of small bounces doesn't chatter.
  let lastOuch = 0;
  function ouch(speed) {
    const now = performance.now();
    if (speed < 260 || now - lastOuch < 150) return;
    lastOuch = now;
    const vol = window.Player ? window.Player.volume : 0.5;
    if (!(vol > 0.001) || !window.NabbitPet || window.NabbitPet.talkSounds === false) return;
    const p = Math.min(1, (speed - 260) / 2200);
    try {
      let i = Math.floor(Math.random() * TALK.length);
      if (i === lastSyl) i = (i + 1) % TALK.length;
      lastSyl = i;
      const a = TALK[i].cloneNode();
      a.preservesPitch = false;
      a.playbackRate = 1.05 + p * 0.45 + Math.random() * 0.08;
      a.volume = Math.min(1, vol * (0.35 + p * 0.5));
      a.play().catch(() => {});
    } catch { /* no audio output */ }
  }
  function say(text, opts = {}) {
    const words = String(text || '').replace(/\s+/g, ' ').trim();
    if (!words || away()) return false; // not while you're in another window
    if (talk) endTalk(true);
    bubText.textContent = '';
    bubBy.textContent = opts.by ? `— ${opts.by}` : '';
    bubBy.classList.remove('on');
    bub.classList.remove('hidden', 'out');
    bubIn.classList.remove('pop'); void bubIn.offsetWidth; bubIn.classList.add('pop');
    const now = performance.now();
    talk = { chars: [...words], i: 0, nextAt: now + 260, holdUntil: 0, n: 0, quick: calm.matches };
    if (talk.quick) { bubText.textContent = words; talk.i = talk.chars.length; bubBy.classList.add('on'); }
    return true;
  }
  function endTalk(now) {
    if (!talk) return;
    talk = null;
    if (now === true) { bub.classList.add('hidden'); return; }
    bub.classList.add('out');
    setTimeout(() => { if (!talk) bub.classList.add('hidden'); }, 260);
  }
  // Each frame: the next letters, and the mouth to show (or null).
  function talkTick(now) {
    if (!talk) return null;
    if (talk.i < talk.chars.length) {
      while (talk.i < talk.chars.length && now >= talk.nextAt) {
        const ch = talk.chars[talk.i++];
        // Letters go into a word (kept on one line); a space ends it, where the line may wrap.
        if (ch === ' ') { bubText.append(' '); talk.word = null; } else {
          if (!talk.word) { talk.word = document.createElement('span'); talk.word.className = 'nb-w'; bubText.append(talk.word); }
          const sp = document.createElement('span');
          sp.className = 'nb-ch';
          sp.textContent = ch;
          talk.word.append(sp);
        }
        talk.nextAt += /[.!?]/.test(ch) ? 220 : /[,;:]/.test(ch) ? 120 : 30;
        if (/[\p{L}\p{N}]/u.test(ch) && talk.n++ % 4 === 0) blip(); // a syllable every few letters
      }
      if (talk.i >= talk.chars.length) { bubBy.classList.add('on'); talk.holdUntil = now + Math.max(2600, talk.chars.length * 55); }
      const c = talk.chars[talk.i - 1] || ' ';
      return /[\s.,!?;:]/.test(c) ? null : ['open', 'o', 'open', 'wide'][Math.floor(now / 90) % 4];
    }
    if (now >= talk.holdUntil) endTalk(now);
    return null;
  }
  function placeBubble() {
    if (bub.classList.contains('hidden')) return;
    const w = bub.offsetWidth, hgt = bub.offsetHeight, half = (SIZE * SCALE) / 2;
    const cx = x + half, top = y + 8;
    const left = Math.max(8, Math.min(innerWidth - w - 8, cx - w / 2));
    const above = top - hgt - 8 > 8;
    bub.classList.toggle('below', !above);
    bub.style.setProperty('--tail', `${Math.round(Math.max(14, Math.min(w - 14, cx - left)))}px`);
    bub.style.transform = `translate(${Math.round(left)}px, ${Math.round(above ? top - hgt - 8 : y + SIZE * SCALE + 6)}px)`;
  }
  if (window.NabbitPet) {
    Object.assign(window.NabbitPet, { say, fling, beat: () => beatNow(performance.now()), hush: () => endTalk(performance.now()) });
    Object.defineProperty(window.NabbitPet, 'talking', { get: () => !!talk, configurable: true });
  }

  function tick(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    let key = 'stand', up = 0, rot = 0;
    listen(now);
    const bt = !calm.matches && (state === 'idle' || state === 'go' || state === 'dance') ? beatNow(now) : null;
    logoDance(calm.matches ? null : (bt || beatNow(now)));
    if (bt && state !== 'dance' && (state === 'idle' || !hop || now - hop.t0 >= CROUCH + AIR + LAND)) { state = 'dance'; hop = null; }
    if (!bt && state === 'dance') { state = 'idle'; until = now + 600; }
    const sang = singTick(now, state === 'dance' ? bt : null), talking = talkTick(now);
    const mouthNow = sang || (state === 'dance' ? talking : null);
    // How far his (turned) square reaches from its middle: the floor and the window's sides are kept
    // to that, so a tumbling or lying Nabbit rests on the floor instead of sinking into it.
    const half = (SIZE * SCALE) / 2, r0 = reach(lastFrame || 'stand', curRot);
    const floor = ground() - half - r0.down;
    const minX = 8 + r0.left - half, maxX = innerWidth - 8 - half - r0.right;
    if (state === 'held') {
      key = 'air';
      tilt *= 0.9; // the swing settles
      rot = tilt;
    } else if (state === 'fly') {
      // Through the air: gravity, a little air drag, tumbling with his sideways speed.
      vy += 2200 * dt;
      vx *= 1 - 0.35 * dt;
      x += vx * dt; y += vy * dt;
      spin += vx * dt * 0.9;
      rot = spin;
      key = 'air';
      // Off the sides and the top: bounced back, with a puff of dust.
      if (x < minX && vx < 0) { ouch(-vx); x = minX; vx = -vx * 0.55; puff(x + half - r0.left, y + SIZE * SCALE / 2, Math.abs(vx) / 90, 1); hard = true; }
      if (x > maxX && vx > 0) { ouch(vx); x = maxX; vx = -vx * 0.55; puff(x + half + r0.right, y + SIZE * SCALE / 2, Math.abs(vx) / 90, -1); hard = true; }
      if (y < r0.up - half && vy < 0) { ouch(-vy); y = r0.up - half; vy = -vy * 0.4; }
      if (y >= floor && vy > 0) {
        y = floor;
        // A drop from high enough, or a throw: he says so (a gentle set-down stays quiet).
        if (vy > 420 || floor - fallFrom > 60) ouch(Math.hypot(vy, vx * 0.5));
        puff(x + SIZE * SCALE / 2, ground(), Math.min(26, 4 + vy / 70 + Math.abs(vx) / 120), 0);
        if (vy > 420) { vy = -vy * 0.36; vx *= 0.75; hard = true; } // a bounce
        else {
          vy = 0;
          state = Math.abs(vx) > 40 ? 'skid' : 'landed';
          sideFromTurn(spin);
          if (floor - fallFrom > 60) hard = true;
        }
      }
    } else if (state === 'skid') {
      // Sliding along the floor to a stop, dust behind him.
      vx *= 1 - 5 * dt;
      x += vx * dt;
      key = 'crouch';
      rot = hard ? face * 90 * 0.9 : 0; // the side he'll lie on
      if (Math.random() < 0.6) puff(x + SIZE * SCALE / 2 - Math.sign(vx) * 16, ground(), 1, -Math.sign(vx));
      if (x < minX || x > maxX) { x = Math.max(minX, Math.min(maxX, x)); vx = -vx * 0.4; }
      if (Math.abs(vx) < 30) state = 'landed';
    } else if (state === 'landed') {
      spin = 0;
      if (hard && !calm.matches) { state = 'down'; downAt = now; key = 'blink'; rot = face * 90; } else { state = 'idle'; until = now + 600; }
    } else if (state === 'down') {
      key = 'blink'; rot = face * 90;
      if (now - downAt > 900) { state = 'getup'; downAt = now; }
    } else if (state === 'getup') {
      const u = Math.min(1, (now - downAt) / 320);
      key = u < 1 ? 'crouch' : 'stand';
      rot = face * 90 * (1 - u) * (1 - u);
      if (u >= 1) { state = 'idle'; until = now + 500 + Math.random() * 1200; }
    } else if (state === 'dance') {
      ({ key, rot, up } = dance(now, bt));
      if (mouthNow && key !== 'air') key = `${key === 'nod' || key === 'nodBlink' || key === 'step' ? 'singNod' : 'sing'}_${mouthNow}`;
    } else if (state === 'go' && hop && !calm.matches) {
      const t = now - hop.t0;
      if (t < CROUCH) key = 'crouch';
      else if (t < CROUCH + AIR) {
        const u = (t - CROUCH) / AIR;
        key = 'air';
        x = hop.from + hop.len * u;
        up = Math.sin(u * Math.PI) * hop.high;
      } else if (t < CROUCH + AIR + LAND) { key = 'crouch'; x = hop.from + hop.len; }
      else {
        x = hop.from + hop.len;
        if (Math.abs(target - x) < 1) next(now); else hopStart(now);
      }
    } else {
      if (state === 'go') state = 'idle';
      if (now > until && !talk) next(now); // he stops to talk
      if (now % 4200 < 140) key = 'blink';
    }
    if (talking && !sang && (key === 'stand' || key === 'blink')) key = `talk_${talking}`;
    show(key);
    // keep the box as turned this frame inside the window
    const r1 = reach(key, rot);
    const floor1 = ground() - half - r1.down;
    x = Math.max(8 + r1.left - half, Math.min(innerWidth - 8 - half - r1.right, x));
    if (state !== 'held' && state !== 'fly') y = floor1 - up;
    drawDust(dt);
    if (state !== 'held') y = Math.min(y, floor1);
    y = Math.max(r1.up - half, y);
    curRot = rot;
    // Written only when it changed (each write makes the page work out its styles again).
    const tf = `translate(${Math.round(x)}px, ${Math.round(y)}px) rotate(${rot.toFixed(1)}deg) scaleX(${face})`;
    if (tf !== lastTf) { el.style.transform = tf; lastTf = tf; }
    placeBubble();
    nextTick();
  }
  // Every screen frame while he's doing something (dancing, held, flying, falling, hopping); a calmer
  // 20 a second while he stands about; 5 a second while you're in another window (or it's minimised).
  let lastTf = '';
  function nextTick() {
    // (Music playing counts as busy: he listens for the beat every frame.)
    const P = window.Player;
    const busy = state === 'held' || state === 'fly' || state === 'skid' || state === 'dance' || state === 'getup' || (state === 'go' && hop) || talk || motes.length
      || !!(P && P.isPlaying);
    const away = document.hidden || !document.hasFocus();
    // Performance mode (perf.js): he's napping (hidden): twice a second, just to notice it's over.
    if (document.documentElement.classList.contains('perf-mode')) { setTimeout(() => requestAnimationFrame(tick), 500); return; }
    if (busy && !away) requestAnimationFrame(tick);
    else setTimeout(() => requestAnimationFrame(tick), away ? 200 : 50);
  }
  requestAnimationFrame(tick);
})();
