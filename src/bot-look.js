// The Discord bot's look (Settings → Music → Sharing → Discord bot): your Nabbit as its profile.
//   banner: him full body with his pet beside him, standing about: he blinks, the pet fidgets (its own
//           two frames; floaters and fliers bob).
//   avatar: just his head (with his hat and glasses): he blinks.
// Both as small pixel grids, one palette each; main.js makes them into GIFs (badge-gif.js) and gives
// them to the bot when they change. Sent again whenever his look or his pet changes.
(() => {
  if (!window.api || !window.api.dbotLook) return;
  const RF = { willReadFrequently: true };
  const BG = '#141218', FLOOR = '#1c1922', FLOOR_LINE = '#25212d';

  // A set of canvases as palette indexes (0 = the background), one palette for all of them: every colour
  // they use, near-identical shades (his edges' blends) merged, the commonest first, 63 at most.
  function grids(canvases) {
    const bgK = parseInt(BG.slice(1), 16), datas = canvases.map((c) => c.getContext('2d', RF).getImageData(0, 0, c.width, c.height).data);
    const count = new Map();
    for (const d of datas) for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 128) continue;
      const k = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
      if (k !== bgK) count.set(k, (count.get(k) || 0) + 1);
    }
    const dist = (k, p) => (((k >> 16) & 255) - ((p >> 16) & 255)) ** 2 + (((k >> 8) & 255) - ((p >> 8) & 255)) ** 2 + ((k & 255) - (p & 255)) ** 2;
    const pal = [];
    for (const [k] of [...count.entries()].sort((a, b) => b[1] - a[1])) if (pal.length < 63 && !pal.some((p) => dist(k, p) < 120)) pal.push(k);
    const memo = new Map();
    const near = (k) => {
      if (memo.has(k)) return memo.get(k);
      let best = 1, bd = Infinity;
      pal.forEach((p, i) => { const dd = dist(k, p); if (dd < bd) { bd = dd; best = i + 1; } });
      memo.set(k, best);
      return best;
    };
    const frames = datas.map((d) => {
      let bin = '';
      for (let i = 0; i < d.length; i += 4) {
        const k = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
        bin += d[i + 3] < 128 || k === bgK ? '\0' : String.fromCharCode(near(k));
      }
      return btoa(bin);
    });
    return { pal: pal.map((k) => `#${k.toString(16).padStart(6, '0')}`), frames };
  }
  const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', RF); g.imageSmoothingEnabled = false; return [c, g]; };

  // The pet's frame as a canvas (its size: 14 × 14, a hand-drawn one 20 × 20), turned to face him (he
  // stands to its right).
  function petCanvas(p, which) {
    const n = p.size || 14;
    const [c, g] = canvas(n, n);
    const flip = p.faces === -1;
    (p[which] || p.a).forEach((row, y) => [...row].forEach((ch, x) => {
      if (ch === '.' || !p.pal[ch]) return;
      g.fillStyle = p.pal[ch];
      g.fillRect(flip ? n - 1 - x : x, y, 1, 1);
    }));
    return c;
  }
  // How far down a sprite's lowest pixel is (so it stands on the floor).
  const footOf = (c) => {
    const d = c.getContext('2d', RF).getImageData(0, 0, c.width, c.height).data;
    for (let y = c.height - 1; y >= 0; y--) for (let x = 0; x < c.width; x++) if (d[(y * c.width + x) * 4 + 3] >= 128) return y;
    return c.height - 1;
  };

  // The banner: 120 × 48 (5 : 2, as Discord shows it), him right of the middle (your avatar covers the
  // bottom left), the pet a step to his left.
  const BW = 120, BH = 48, FLOOR_Y = 45;
  function banner(art, pet) {
    const he = { stand: art.stand, blink: art.blink }, heFoot = footOf(art.stand);
    const P = pet ? { a: petCanvas(pet, 'a'), b: petCanvas(pet, 'b') } : null;
    const pFoot = P ? { a: footOf(P.a), b: footOf(P.b) } : null;
    const airy = pet && (pet.move === 'float' || pet.move === 'fly');
    const shot = (eyes, pf, bob = 0) => {
      const [c, g] = canvas(BW, BH);
      g.fillStyle = BG; g.fillRect(0, 0, BW, BH);
      g.fillStyle = FLOOR; g.fillRect(0, FLOOR_Y + 1, BW, BH - FLOOR_Y - 1);
      g.fillStyle = FLOOR_LINE; g.fillRect(0, FLOOR_Y + 1, BW, 1);
      g.drawImage(he[eyes], 66, FLOOR_Y - heFoot);
      if (P) {
        const pc = P[pf];
        // Walkers stand on the floor (each frame's own feet: a hop is up in the air); floaters hover.
        // (a hand-drawn one's b is a pose on the ground, not a hop)
        const n = pc.width, hopB = pf === 'b' && pet.move === 'hop' && !pet.drawn;
        const y = airy ? FLOOR_Y - (n - 1) - 6 + bob : FLOOR_Y - (hopB ? 13 : pFoot[pf]);
        g.drawImage(pc, 64 - n, y);
      }
      return c;
    };
    // He stands, blinks now and then; the pet fidgets (or bobs) in between.
    const seq = [
      ['stand', 'a', 0, 120], ['blink', 'a', 0, 12], ['stand', 'a', 0, 50],
      ['stand', 'b', airy ? -1 : 0, 25], ['stand', 'a', 0, 25], ['stand', 'b', airy ? -1 : 0, 25], ['stand', 'a', 0, 90],
      ['blink', 'a', 0, 12], ['stand', 'a', 0, 18], ['blink', 'a', 0, 12], ['stand', 'a', airy ? 1 : 0, 70],
    ];
    const G = grids(seq.map(([eyes, pf, bob]) => shot(eyes, P ? pf : 'a', bob)));
    return { w: BW, h: BH, pal: G.pal, frames: G.frames, delays: seq.map((x) => x[3]), bg: BG };
  }

  // The avatar: his head (rows above his body, hat and glasses on), centred in a square with room for
  // the round crop Discord puts on it.
  function avatar(art) {
    const NECK = 26; // his body starts below this row (nabbit-pet.js art(): the head and ears are above)
    const box = (c) => {
      const d = c.getContext('2d', RF).getImageData(0, 0, 40, NECK).data;
      let x0 = 40, x1 = -1, y0 = NECK, y1 = -1;
      for (let y = 0; y < NECK; y++) for (let x = 0; x < 40; x++) if (d[(y * 40 + x) * 4 + 3] >= 128) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      return { x0, x1, y0, y1 };
    };
    const b = box(art.stand);
    const S = Math.max(b.x1 - b.x0 + 1, b.y1 - b.y0 + 1) + 8; // a margin: the circle doesn't clip his ears
    const ox = Math.floor((S - (b.x1 - b.x0 + 1)) / 2) - b.x0, oy = Math.floor((S - (b.y1 - b.y0 + 1)) / 2) - b.y0 + 1;
    const shot = (c) => {
      const [o, g] = canvas(S, S);
      g.fillStyle = BG; g.fillRect(0, 0, S, S);
      g.drawImage(c, 0, 0, 40, NECK, ox, oy, 40, NECK);
      return o;
    };
    const seq = [['stand', 280], ['blink', 12], ['stand', 40], ['blink', 12], ['stand', 160], ['blink', 12]];
    const G = grids(seq.map(([k]) => shot(art[k])));
    return { w: S, h: S, pal: G.pal, frames: G.frames, delays: seq.map((x) => x[1]), bg: BG };
  }

  // For friends' apps (listening together): him and his pet on a clear background, 4 frames side by side
  // (64 × 48 each: standing, blinking, the pet's other frame, standing), as a PNG.
  const SW = 64, SH = 48;
  function sheet(art, pet) {
    const [c, g] = canvas(SW * 4, SH);
    const P = pet ? { a: petCanvas(pet, 'a'), b: petCanvas(pet, 'b') } : null;
    const airy = pet && (pet.move === 'float' || pet.move === 'fly');
    const heFoot = footOf(art.stand), FY = SH - 1;
    [['stand', 'a'], ['blink', 'a'], ['stand', 'b'], ['stand', 'a']].forEach(([eyes, pf], i) => {
      const ox = i * SW;
      g.drawImage(art[eyes], ox + 22, FY - heFoot);
      if (P) {
        const pc = P[pf];
        const n = pc.width, hopB = pf === 'b' && pet.move === 'hop' && !pet.drawn;
        const y = airy ? FY - (n - 1) - 6 + (pf === 'b' ? -1 : 0) : FY - (hopB ? 13 : footOf(pc));
        g.drawImage(pc, ox + Math.max(1, 18 - n), y);
      }
    });
    return c.toDataURL('image/png');
  }

  function make() {
    const N = window.NabbitPet;
    if (!N || !N.profileArt || !N.frames()) return null;
    const art = N.profileArt();
    const B = window.NabbitBuddy, id = B && B.id;
    const pet = id ? (window.NABBIT_PETS || []).find((p) => p.id === id) : null;
    return { banner: banner(art, pet), avatar: avatar(art), sheet: sheet(art, pet) };
  }
  window.NabbitBotLook = { make }; // (for testing)

  // Sent when his look or his pet changes (checked every few seconds; quiet otherwise).
  let last = '';
  function check() {
    const N = window.NabbitPet, B = window.NabbitBuddy;
    if (!N) return;
    const k = `${N.lookKey}|${(B && B.id) || ''}`;
    if (k === last) return;
    try { const o = make(); if (!o) return; last = k; window.api.dbotLook(o); } catch (e) { console.warn('Bot look:', e); }
  }
  setTimeout(check, 4000);
  setInterval(check, 5000);
})();
