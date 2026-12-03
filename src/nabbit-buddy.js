// Nabbit's pet (Settings → Nabbit → Pet): a little friend that follows him about, a step behind. Pets
// are earned from loot crates (xp.js); the ones you have come from main.js (xp-get: pets). Each walks,
// hops, crawls, floats or flies (pets-data.js), bobs along when music plays, and keeps out of the way
// while he's flying or held.
(() => {
  const PETS = window.NABBIT_PETS || [];
  if (!PETS.length) return;
  const $ = (id) => document.getElementById(id);
  const KEY = 'nabbit.pet';
  const SC = 3, N = 14, BOX = N * SC;
  let have = new Set(), petId = '';
  try { petId = localStorage.getItem(KEY) || ''; } catch { /* none */ }

  // Each pet's two frames as pictures (made once).
  const pics = new Map();
  function picsOf(p) {
    if (!pics.has(p.id)) {
      const one = (rows) => {
        const c = document.createElement('canvas');
        c.width = c.height = N;
        const g = c.getContext('2d');
        rows.forEach((r, y) => [...r].forEach((ch, x) => { if (ch !== '.' && p.pal[ch]) { g.fillStyle = p.pal[ch]; g.fillRect(x, y, 1, 1); } }));
        return c.toDataURL();
      };
      pics.set(p.id, { a: one(p.a), b: one(p.b) });
    }
    return pics.get(p.id);
  }

  const el = document.createElement('div');
  el.id = 'nabbit-buddy';
  el.setAttribute('aria-hidden', 'true');
  Object.assign(el.style, { position: 'fixed', left: '0', top: '0', width: `${BOX}px`, height: `${BOX}px`, zIndex: '59', pointerEvents: 'none',
    backgroundSize: '100% 100%', imageRendering: 'pixelated', willChange: 'transform', display: 'none' });
  document.body.append(el);

  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let seen = true, seenAt = 0;
  let x = -100, y = 0, face = 1, frame = 'a', lastTf = '', lastFrame = '', hopT = 0, last = performance.now(), on = false;
  const pet = () => PETS.find((p) => p.id === petId && have.has(p.id)) || null;
  function setPet(id) {
    petId = id || '';
    try { localStorage.setItem(KEY, petId); } catch { /* not kept */ }
    const p = pet();
    on = !!p;
    el.style.display = on ? 'block' : 'none';
    lastFrame = '';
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
    const gap = wantX - x, far = Math.abs(gap);
    const speed = { walk: 110, hop: 130, crawl: 32, float: 90, fly: 160 }[p.move] || 100;
    let moving = false;
    if (far > 6 && !away) {
      const step = Math.sign(gap) * Math.min(far, speed * (far > 220 ? 2.2 : 1) * dt);
      x += step;
      moving = true;
      if (Math.abs(step) > 0.01) face = Math.sign(step);
    }
    // How it moves up and down.
    let up = 0;
    const t = now / 1000;
    if (air) {
      up = (p.move === 'fly' ? 46 : 30) + Math.sin(t * (p.move === 'fly' ? 6 : 2.2)) * (p.move === 'fly' ? 5 : 4);
      frame = p.move === 'fly' ? (Math.floor(t * 8) % 2 ? 'b' : 'a') : 'a';
    } else if (p.move === 'hop') {
      if (moving || hopT > 0) { hopT += dt; const ph = (hopT % 0.42) / 0.42; up = Math.sin(ph * Math.PI) * 12; frame = up > 2 ? 'b' : 'a'; if (!moving && ph > 0.95) hopT = 0; } else frame = 'a';
    } else {
      frame = moving ? (Math.floor(t * (p.move === 'crawl' ? 3 : 7)) % 2 ? 'b' : 'a') : 'a';
    }
    // Music on and standing still: it bobs along.
    if (music && !moving && !calm.matches) {
      const beat = (Math.sin(t * Math.PI * 4) + 1) / 2;
      if (!air) up += beat * 3;
      if (p.move !== 'fly') frame = beat > 0.6 && p.move !== 'crawl' ? 'b' : frame;
    }
    if (!moving && p.faces !== 0) face = N_.x + N_.size / 2 > x + BOX / 2 ? 1 : -1; // looks at him
    y = floor - up;
    const pk = `${p.id}:${frame}`;
    if (pk !== lastFrame) { el.style.backgroundImage = `url(${picsOf(p)[frame]})`; lastFrame = pk; }
    const flip = p.faces === 0 ? 1 : face * p.faces;
    const tf = `translate(${Math.round(x)}px, ${Math.round(y)}px) scaleX(${flip})`;
    if (tf !== lastTf) { el.style.transform = tf; lastTf = tf; }
    const busy = moving || music || air || hopT > 0;
    const hidden = document.hidden || !document.hasFocus();
    if (busy && !hidden) requestAnimationFrame(tick); else setTimeout(() => requestAnimationFrame(tick), hidden ? 200 : 60);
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
    sel.title = `${mine.length ? 'Your pet follows Nabbit around' : 'Level up for loot crates: pets come from them'} (the pets are AI-generated placeholders for now)`;
    // The preview: the pet beside him.
    const stage = document.querySelector('#st-nabbit .nb-stage');
    if (stage) {
      let im = stage.querySelector('.nb-pet-prev');
      const p = pet();
      if (!p) { if (im) im.remove(); }
      else {
        if (!im) { im = document.createElement('img'); im.className = 'nb-pet-prev'; im.alt = ''; stage.append(im); }
        im.src = picsOf(p).a;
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
  if (window.api && window.api.xpGet) load();
  window.NabbitBuddy = { set: setPet, get id() { return pet() ? petId : ''; }, pics: (id) => { const p = PETS.find((q) => q.id === id); return p ? picsOf(p) : null; } };
})();
