// Oneko, a built-in plug-in (Settings → Plug-ins & themes): the little cat from Neko / oneko.js that chases
// your cursor around the window, sits when it catches up, scratches, yawns and falls asleep when you leave
// it be. The art is Kenji Gotoh's (Neko, 1989); the sprite sheet is adryd325's oneko.gif (oneko.js, MIT licence), fetched once by main.js; the
// chasing here is Nabbit's own. Off by default. It stays away while Reduce effects or Performance mode is on.
(() => {
  const api = window.api;
  const box = document.getElementById('st-px-plugins');
  if (!api || !api.onekoSprite) return;
  const KEY = 'nabbit.oneko';
  const get = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };
  const set = (v) => { try { localStorage.setItem(KEY, v ? '1' : '0'); } catch { /* not kept */ } };
  const toast = (t) => { if (window.Player && window.Player.toast) window.Player.toast(t); };

  // Where each pose is on the sheet (8 × 4 cells of 32 px): [column, row], as negative offsets.
  const POSES = {
    idle: [[-3, -3]],
    alert: [[-7, -3]],
    scratchSelf: [[-5, 0], [-6, 0], [-7, 0]],
    scratchWallN: [[0, 0], [0, -1]],
    scratchWallS: [[-7, -1], [-6, -2]],
    scratchWallE: [[-2, -2], [-2, -3]],
    scratchWallW: [[-4, 0], [-4, -1]],
    tired: [[-3, -2]],
    sleeping: [[-2, 0], [-2, -1]],
    N: [[-1, -2], [-1, -3]],
    NE: [[0, -2], [0, -3]],
    E: [[-3, 0], [-3, -1]],
    SE: [[-5, -1], [-5, -2]],
    S: [[-6, -3], [-7, -2]],
    SW: [[-5, -3], [-6, -1]],
    W: [[-4, -2], [-4, -3]],
    NW: [[-1, 0], [-1, -1]],
  };
  const SPEED = 10, NEAR = 48, TICK = 100;

  let cat = null, timer = 0, sprite = '';
  let x = 0, y = 0, mx = 0, my = 0, frame = 0, rest = 0, act = null, actFrame = 0;
  const pose = (name, n) => {
    const p = POSES[name] || POSES.idle;
    const [c, r] = p[n % p.length];
    cat.style.backgroundPosition = `${c * 32}px ${r * 32}px`;
  };
  const place = () => { cat.style.transform = `translate(${Math.round(x - 16)}px, ${Math.round(y - 16)}px)`; };
  function idle() {
    rest++;
    // Bored after a while: a nap, a scratch, or (by a window edge) scratching the edge.
    if (rest > 10 && !act && Math.random() < 1 / 200) {
      const can = ['sleeping', 'scratchSelf'];
      if (x < 32) can.push('scratchWallW');
      if (y < 64) can.push('scratchWallN');
      if (x > innerWidth - 32) can.push('scratchWallE');
      if (y > innerHeight - 32) can.push('scratchWallS');
      act = can[Math.floor(Math.random() * can.length)];
      actFrame = 0;
    }
    if (act === 'sleeping') {
      if (actFrame < 8) pose('tired', 0);
      else pose('sleeping', Math.floor(actFrame / 4));
      if (actFrame > 192) act = null;
    } else if (act) {
      pose(act, actFrame);
      if (actFrame > 9) act = null;
    } else pose('idle', 0);
    actFrame++;
  }
  function tick() {
    if (!cat || document.hidden) return;
    frame++;
    const dx = x - mx, dy = y - my, d = Math.hypot(dx, dy);
    if (d < SPEED || d < NEAR) { idle(); return; }
    act = null; actFrame = 0;
    // Woken up (or caught napping): a moment's surprise before it runs.
    if (rest > 1) { pose('alert', 0); rest = Math.min(rest, 7) - 1; return; }
    rest = 0;
    const dir = (dy / d > 0.5 ? 'N' : '') + (dy / d < -0.5 ? 'S' : '') + (dx / d > 0.5 ? 'W' : '') + (dx / d < -0.5 ? 'E' : '');
    pose(dir || 'idle', frame);
    x = Math.min(Math.max(16, x - (dx / d) * SPEED), innerWidth - 16);
    y = Math.min(Math.max(16, y - (dy / d) * SPEED), innerHeight - 16);
    place();
  }
  const onMove = (e) => { mx = e.clientX; my = e.clientY; };

  async function start() {
    if (cat) return;
    if (!sprite) {
      try { sprite = await api.onekoSprite(); } catch (e) {
        toast('Oneko needs the internet once, to get its picture. Try again when you’re online.');
        return false;
      }
    }
    if (cat || !get() || hiddenByLite()) return true;
    cat = document.createElement('div');
    cat.id = 'oneko';
    cat.setAttribute('aria-hidden', 'true');
    cat.style.backgroundImage = `url("${sprite}")`;
    x = innerWidth - 48; y = innerHeight - 48; mx = x; my = y; rest = 0; act = null;
    document.body.append(cat);
    place(); pose('idle', 0);
    addEventListener('mousemove', onMove, { passive: true });
    timer = setInterval(tick, TICK);
    return true;
  }
  function stop() {
    clearInterval(timer); timer = 0;
    removeEventListener('mousemove', onMove);
    if (cat) cat.remove();
    cat = null;
  }
  const hiddenByLite = () => !!(window.NabbitLite && window.NabbitLite.reduceFx);
  const sync = () => { if (get() && !hiddenByLite()) start(); else stop(); };
  if (window.NabbitLite && window.NabbitLite.onChange) window.NabbitLite.onChange(sync);
  addEventListener('resize', () => { if (cat) { x = Math.min(x, innerWidth - 16); y = Math.min(y, innerHeight - 16); place(); } });

  // ---------- Its switch, first in Settings → Plug-ins & themes ----------
  function paint() {
    if (!box || box.querySelector('.st-ext-builtin')) return;
    const on = Object.assign(document.createElement('input'), { type: 'checkbox', checked: get() });
    on.onchange = async () => {
      set(on.checked);
      if (on.checked) {
        const ok = await start();
        if (ok === false) { set(false); on.checked = false; }
        else if (hiddenByLite()) toast('Oneko is on: it comes out when Reduce effects and Performance mode are off.');
      } else stop();
    };
    const row = document.createElement('div');
    row.className = 'st-ext-p st-ext-builtin';
    const lab = document.createElement('label');
    lab.className = 'check';
    const b = document.createElement('b'); b.textContent = 'Oneko';
    const v = document.createElement('span'); v.className = 'st-ext-v'; v.textContent = 'built in';
    lab.append(on, b, v);
    const p = document.createElement('p');
    p.className = 'hint small';
    p.textContent = 'oneko (REAL). The cat from Neko: art by Kenji Gotoh (Neko for the Mac, 1989), the sprite sheet from oneko.js by adryd325 (fetched once).';
    row.append(lab, p);
    box.prepend(row);
  }
  // (The plug-in list is rebuilt when Settings opens: put the switch back each time.)
  if (box) new MutationObserver(() => paint()).observe(box, { childList: true });
  paint();
  if (get()) setTimeout(sync, 1200);
  window.NabbitOneko = { start, stop, get on() { return get(); } };
})();
