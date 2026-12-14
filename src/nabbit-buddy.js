// Nabbit's pet (Settings → Nabbit → Pet): a little friend that follows him about, a step behind. Pets
// are earned from loot crates (xp.js); the ones you have come from main.js (xp-get: pets). Each walks,
// hops, crawls, floats or flies (pets-data.js), bobs along when music plays, and keeps out of the way
// while he's flying or held.
(() => {
  const PETS = window.NABBIT_PETS || [];
  if (!PETS.length) return;
  const $ = (id) => document.getElementById(id);
  const KEY = 'nabbit.pet';
  const SC = 3; // (screen pixels per pixel of its)
  let BOX = 14 * SC; // (its box: its size × SC)
  let have = new Set(), petId = '';
  try { petId = localStorage.getItem(KEY) || ''; } catch { /* none */ }

  // Each pet's frames as pictures (made once): a and b, and a hand-drawn one's animations (anims: each a
  // list of frames).
  const pics = new Map();
  function picsOf(p) {
    if (!pics.has(p.id)) {
      const n = p.size || 14;
      const one = (rows) => {
        const c = document.createElement('canvas');
        c.width = c.height = n;
        const g = c.getContext('2d');
        rows.forEach((r, y) => [...r].forEach((ch, x) => { if (ch !== '.' && p.pal[ch]) { g.fillStyle = p.pal[ch]; g.fillRect(x, y, 1, 1); } }));
        return c.toDataURL();
      };
      const anims = {};
      for (const [k, v] of Object.entries(p.anims || {})) anims[k] = v.f.map(one);
      pics.set(p.id, { a: one(p.a), b: one(p.b), size: n, anims });
    }
    return pics.get(p.id);
  }
  // Which picture a frame key names: 'a', 'b', or 'walk:2' (an animation's frame).
  const picOf = (pp, k) => { const i = k.indexOf(':'); return i < 0 ? pp[k] : (pp.anims[k.slice(0, i)] || [])[Number(k.slice(i + 1))] || pp.a; };
  // An animation's frame by the time (looping), as a key.
  const loopKey = (p, name, t) => { const A = p.anims[name]; return `${name}:${Math.floor((t * 1000) / (A.ms || 120)) % A.f.length}`; };

  // ---------- How a pet moves (here and in Nabbit's room) ----------
  // Its state: hopping, just landed, a fidget playing, a click's reaction.
  function newState() { return { hopT: 0, wasUp: false, land: 0, fidget: null, fidgetAt: performance.now() + 4000, react: 0 }; }
  const REACT_MS = 520;
  // The picture (a frame key) and how far up (screen px, 3 per pixel of its), from: moving, music on.
  // busy: something's playing (keep drawing every frame).
  function pose(p, st, now, dt, moving, music) {
    const A = p.anims || {}, t = now / 1000, still = calm.matches;
    const air = p.move === 'fly' || p.move === 'float';
    const fidgets = Object.keys(A).filter((k) => A[k].fidget);
    // Clicked: a jump (then, for one that has them, its fidget: the frog ribbits, the slime squishes).
    if (st.react) {
      const ph = (now - st.react) / REACT_MS;
      if (ph < 1) {
        const k = A.jump ? 'jump:0' : air && A.walk ? loopKey(p, 'walk', t) : 'b';
        return { k, up: Math.sin(ph * Math.PI) * (air ? 14 : 20), busy: true };
      }
      st.react = 0; st.hopT = 0;
      if (A.land) st.land = now;
      if (fidgets.length) st.fidget = { k: fidgets.includes('ribbit') ? 'ribbit' : fidgets[0], at: now + (A.land ? 120 : 0) };
    }
    let k = 'a', up = 0;
    if (air) {
      up = Math.sin(t * (p.move === 'fly' ? 6 : 2.2)) * (p.move === 'fly' ? 5 : 4);
      k = moving && A.walk ? loopKey(p, 'walk', t) : A.idle ? loopKey(p, 'idle', t) : p.move === 'fly' ? (Math.floor(t * 8) % 2 ? 'b' : 'a') : 'a';
    } else if (p.move === 'hop') {
      if (moving || st.hopT > 0) { st.hopT += dt; const ph = (st.hopT % 0.42) / 0.42; up = Math.sin(ph * Math.PI) * 12; k = up > 2 ? (A.jump ? 'jump:0' : 'b') : 'a'; if (!moving && ph > 0.95) st.hopT = 0; }
      // (a hand-drawn one squashes a moment as it lands)
      if (st.wasUp && up <= 2 && A.land) st.land = now;
      st.wasUp = up > 2;
    } else {
      k = moving ? (A.walk ? loopKey(p, 'walk', t) : Math.floor(t * (p.move === 'crawl' ? 3 : 7)) % 2 ? 'b' : 'a') : A.idle ? loopKey(p, 'idle', t) : 'a';
    }
    const landing = A.land && now - st.land < 130 && up <= 2;
    if (landing) k = 'land:0';
    // Music on and standing still: it bobs along (a hand-drawn one in its dance pose, if it has one).
    if (music && !moving && !still) {
      const beat = (Math.sin(t * Math.PI * 4) + 1) / 2;
      if (!air) up += beat * 3;
      if (p.move !== 'fly' && beat > 0.6 && p.move !== 'crawl') k = A.bob ? 'bob:0' : 'b';
      st.fidget = null;
    } else if (!moving && !air && st.hopT === 0 && !landing) {
      // Standing about, a hand-drawn one does its own thing now and then (the frog ribbits, or snaps up a fly).
      if (st.fidget) {
        const i = Math.floor((now - st.fidget.at) / (A[st.fidget.k].ms || 120));
        if (i >= A[st.fidget.k].f.length) { st.fidget = null; st.fidgetAt = now + 5000 + Math.random() * 9000; } else if (i >= 0) k = `${st.fidget.k}:${i}`;
      } else if (fidgets.length && now > st.fidgetAt && !still) st.fidget = { k: fidgets[Math.floor(Math.random() * fidgets.length)], at: now };
    } else st.fidget = null;
    return { k, up, busy: st.hopT > 0 || landing || !!st.fidget || !!A.idle };
  }
  // A frame key's rows (to tell what's drawn where: clicks).
  const rowsOf = (p, k) => { const i = k.indexOf(':'); return i < 0 ? p[k] || p.a : ((p.anims || {})[k.slice(0, i)] || { f: [] }).f[Number(k.slice(i + 1))] || p.a; };

  const el = document.createElement('div');
  el.id = 'nabbit-buddy';
  el.setAttribute('aria-hidden', 'true');
  Object.assign(el.style, { position: 'fixed', left: '0', top: '0', width: `${BOX}px`, height: `${BOX}px`, zIndex: '59', pointerEvents: 'none',
    backgroundSize: '100% 100%', imageRendering: 'pixelated', willChange: 'transform', display: 'none' });
  document.body.append(el);

  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let seen = true, seenAt = 0;
  let x = -100, y = 0, face = 1, frame = 'a', lastTf = '', lastFrame = '', last = performance.now(), on = false;
  const st = newState(); // (how it's moving: pose())
  const pet = () => PETS.find((p) => p.id === petId && have.has(p.id)) || null;
  function setPet(id) {
    petId = id || '';
    try { localStorage.setItem(KEY, petId); } catch { /* not kept */ }
    const p = pet();
    on = !!p;
    el.style.display = on ? 'block' : 'none';
    BOX = ((p && p.size) || 14) * SC;
    el.style.width = el.style.height = `${BOX}px`;
    lastFrame = ''; Object.assign(st, newState());
    if (on && window.NabbitPet && window.NabbitPet.pos) { const n = window.NabbitPet.pos; x = n.x - n.face * 40; y = n.ground - BOX; }
    paintUi();
    if (on) requestAnimationFrame(tick);
  }

  function tick(now) {
    if (!on) return;
    const p = pet();
    const N_ = window.NabbitPet && window.NabbitPet.pos;
    // (Whether he's shown: looked at twice a second, not every frame — reading styles each frame stutters.)
    if (now - seenAt > 500) { seenAt = now; const nb = document.getElementById('nabbit-pet'); const cs = nb && getComputedStyle(nb); seen = !!nb && !document.documentElement.classList.contains('perf-mode') && cs.display !== 'none' && cs.visibility !== 'hidden'; }
    if (!p || !N_ || !seen) {
      el.style.display = 'none';
      setTimeout(() => requestAnimationFrame(tick), 500);
      return;
    }
    el.style.display = 'block';
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const P = window.Player, music = !!(P && P.isPlaying);
    // A spot a step behind him (the side he's walking away from), on the floor, or over his shoulder for fliers.
    const side = N_.face || 1;
    const air = p.move === 'fly' || p.move === 'float';
    const wantX = Math.max(4, Math.min(innerWidth - BOX - 4, N_.x + N_.size / 2 - BOX / 2 - side * (N_.size / 2 + (air ? 10 : 22))));
    const floor = N_.ground - BOX;
    const away = N_.state === 'held' || N_.state === 'fly';
    const A = p.anims || {};
    const t = now / 1000;
    // One that holds on (anims.hold): while he's picked up or flying, it hangs on to his side.
    if (away && A.hold) {
      const hx = N_.x + N_.size / 2 - side * N_.size * 0.3 - BOX / 2, hy = N_.y + N_.size * 0.32;
      x += (hx - x) * 0.5; y += (hy - y) * 0.5;
      face = side; st.fidget = null;
      show(p, 'hold:0', side);
      requestAnimationFrame(tick);
      return;
    }
    const gap = wantX - x, far = Math.abs(gap);
    const speed = { walk: 110, hop: 130, crawl: 32, float: 90, fly: 160 }[p.move] || 100;
    let moving = false;
    if (far > 6 && !away) {
      const step = Math.sign(gap) * Math.min(far, speed * (far > 220 ? 2.2 : 1) * dt);
      x += step;
      moving = true;
      if (Math.abs(step) > 0.01) face = Math.sign(step);
    }
    // How it moves up and down, and which picture (pose(): the room's pet moves the same way).
    const r = pose(p, st, now, dt, moving, music);
    const up = (air ? (p.move === 'fly' ? 46 : 30) : 0) + r.up;
    frame = r.k;
    if (!moving && p.faces !== 0) face = N_.x + N_.size / 2 > x + BOX / 2 ? 1 : -1; // looks at him
    y = floor - up;
    show(p, frame, face);
    const busy = moving || music || air || r.busy;
    const hidden = document.hidden || !document.hasFocus();
    if (busy && !hidden) requestAnimationFrame(tick); else setTimeout(() => requestAnimationFrame(tick), hidden ? 200 : 60);
  }

  let shownKey = 'a', shownFlip = 1;
  function show(p, k, fc) {
    shownKey = k;
    const pk = `${p.id}:${k}`;
    if (pk !== lastFrame) { el.style.backgroundImage = `url(${picOf(picsOf(p), k)})`; lastFrame = pk; }
    const flip = p.faces === 0 ? 1 : fc * p.faces;
    shownFlip = flip;
    const tf = `translate(${Math.round(x)}px, ${Math.round(y)}px) scaleX(${flip})`;
    if (tf !== lastTf) { el.style.transform = tf; lastTf = tf; }
  }

  // Settings → Nabbit → Pet: the ones you have; the rest shown locked.
  function paintUi() {
    const sel = $('nb-pet');
    if (!sel) return;
    sel.replaceChildren();
    const add = (v, text, dis = false) => { const o = document.createElement('option'); o.value = v; o.textContent = text; o.disabled = dis; sel.append(o); };
    add('', 'None');
    const mine = PETS.filter((p) => have.has(p.id)), locked = PETS.filter((p) => !have.has(p.id));
    for (const p of mine) add(p.id, `${p.name}${p.rarity !== 'common' ? ` · ${p.rarity}` : ''}`);
    if (locked.length) {
      const g = document.createElement('optgroup');
      g.label = 'From loot crates';
      for (const p of locked) { const o = document.createElement('option'); o.value = p.id; o.textContent = `🔒 ${p.name} · ${p.rarity}`; o.disabled = true; g.append(o); }
      sel.append(g);
    }
    sel.value = pet() ? petId : '';
    sel.title = `${mine.length ? 'Your pet follows Nabbit around' : 'Level up for loot crates: pets come from them'}${PETS.some((q) => !q.drawn) ? ' (some pets are still placeholders)' : ''}`;
    // The preview: the pet beside him.
    const stage = document.querySelector('#st-nabbit .nb-stage');
    if (stage) {
      let im = stage.querySelector('.nb-pet-prev');
      const p = pet();
      if (!p) { if (im) im.remove(); }
      else {
        if (!im) { im = document.createElement('img'); im.className = 'nb-pet-prev'; im.alt = ''; stage.append(im); }
        im.src = picsOf(p).a;
        im.style.width = im.style.height = `${(p.size || 14) * 2}px`;
        im.style.transform = p.faces === -1 ? 'scaleX(-1)' : '';
      }
    }
  }
  if ($('nb-pet')) $('nb-pet').addEventListener('change', (e) => setPet(e.target.value));

  async function load() {
    try { const v = await window.api.xpGet(); have = new Set(Array.isArray(v.pets) ? v.pets : []); } catch { /* none */ }
    setPet(petId);
  }
  // A crate gave a pet: it's yours, and it comes along straight away.
  addEventListener('nabbit-unlocked', (e) => {
    const it = e.detail || {};
    if (it.kind !== 'pet') return;
    const id = String(it.id || '').replace(/^pet:/, '');
    have.add(id);
    setPet(id);
  });
  addEventListener('resize', () => { x = Math.min(x, innerWidth - BOX - 4); });
  // Clicked (on it, not the space round it: it lets clicks through there): it jumps, and does its thing.
  addEventListener('pointerdown', (e) => {
    const p = pet();
    if (!on || !p || e.button !== 0 || el.style.display === 'none') return;
    const n = p.size || 14;
    let cx = Math.floor((e.clientX - x) / SC);
    const cy = Math.floor((e.clientY - y) / SC);
    if (cx < 0 || cy < 0 || cx >= n || cy >= n) return;
    if (shownFlip < 0) cx = n - 1 - cx;
    const row = rowsOf(p, shownKey)[cy] || '';
    // (a pixel's width of leeway: they're small)
    if (![cx - 1, cx, cx + 1].some((c) => row[c] && row[c] !== '.')) return;
    e.preventDefault(); e.stopPropagation();
    if (!st.react) st.react = performance.now();
    requestAnimationFrame(tick);
  }, true);
  if (window.api && window.api.xpGet) load();
  window.NabbitBuddy = { set: setPet, pose, newState, pet: () => pet(), get id() { return pet() ? petId : ''; }, pics: (id) => { const p = PETS.find((q) => q.id === id); return p ? picsOf(p) : null; } };
})();
