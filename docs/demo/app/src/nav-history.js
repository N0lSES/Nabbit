// Back and forward through where you've been in Nabbit, like a browser: the mouse's back / forward
// buttons, Alt+← / Alt+→ and the keyboard's Back / Forward keys. Each place records how to get back to
// it (Nav.record(key, go)): Toolbox tools, Player mode and its tabs, Local Files' views, artist and album
// pages (Player and Music Downloader). Going back or forward runs that place's go() without recording.
(() => {
  const MAX = 100;
  let list = [], at = -1, restoring = false, lastInput = 0;
  // leave(): what to do when going somewhere else from here (a panel over the page: closed).
  const leaving = () => { const e = list[at]; if (e && e.leave) { try { e.leave(); } catch { /* fine */ } } };
  function record(key, go, o = {}) {
    if (restoring || !key || typeof go !== 'function') return;
    if (list[at] && list[at].key === key) { list[at].go = go; list[at].leave = o.leave || null; return; }
    leaving();
    list = list.slice(0, at + 1);
    list.push({ key, go, leave: o.leave || null });
    if (list.length > MAX) list = list.slice(list.length - MAX);
    at = list.length - 1;
    Scroll.arrive(key);
  }
  function move(d) {
    const i = at + d;
    if (i < 0 || i >= list.length) return false;
    leaving();
    at = i;
    restoring = true;
    try { list[i].go(); } catch (e) { console.warn('Back / forward:', e); } finally { restoring = false; }
    Scroll.arrive(list[i].key);
    return true;
  }

  // ---------- Scroll positions ----------
  // Each place remembers how far down its lists were scrolled (kept between runs too), and coming back
  // to it (back / forward, or its tab or view again) scrolls them there again, once what they show has
  // loaded. Scrolling, clicking or a place scrolling somewhere itself (Scroll.cancel) stops that.
  const Scroll = (() => {
    const STORE = 'nabbit.scroll';
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(STORE) || '{}') || {}; } catch { saved = {}; }
    let here = null, timer = null, saveT = null, until = 0, alias = null;
    // A list's name: its id, else its nearest named box and its class (it's rebuilt on each visit).
    const idOf = (el) => {
      if (!(el instanceof Element)) return null;
      if (el.id) return `#${el.id}`;
      const up = el.parentElement && el.parentElement.closest('[id]');
      const cls = [...el.classList].filter((c) => !/^(on|open|sel|active|all|hidden|flash|busy)$/.test(c))[0];
      return up && cls ? `#${up.id} .${cls}` : null;
    };
    const find = (cid) => { try { return document.querySelector(cid); } catch { return null; } };
    const keep = () => {
      clearTimeout(saveT);
      saveT = setTimeout(() => {
        const keys = Object.keys(saved);
        if (keys.length > 300) for (const k of keys.slice(0, keys.length - 300)) delete saved[k];
        try { localStorage.setItem(STORE, JSON.stringify(saved)); } catch { /* not kept */ }
      }, 800);
    };
    addEventListener('scroll', (e) => {
      if (!here || Date.now() < until) return; // still putting them back
      const el = e.target, cid = idOf(el);
      if (!cid || el.clientHeight < 60) return;
      const top = Math.round(el.scrollTop);
      const k = (saved[here] = saved[here] || {});
      if (top > 0) k[cid] = top; else delete k[cid];
      if (!Object.keys(k).length) { delete saved[here]; } else { delete saved[here]; saved[here] = k; } // latest last (oldest go first)
      keep();
    }, true);
    function cancel() { clearInterval(timer); timer = null; until = 0; }
    // Arrived at key: its lists scrolled back to where they were, as their contents load (up to 4 s).
    function arrive(key) {
      cancel();
      if (alias) { try { key = alias(key) || key; } catch { /* as it is */ } }
      if (key === here) return;
      here = key;
      const want = saved[key];
      if (!want) return;
      const left = new Map(Object.entries(want));
      const t0 = Date.now();
      until = t0 + 4000;
      const step = () => {
        for (const [cid, top] of left) {
          const el = find(cid);
          if (!el || !el.clientHeight) continue;
          if (el.scrollHeight - el.clientHeight >= top - 2) { el.scrollTop = top; left.delete(cid); }
          else el.scrollTop = el.scrollHeight; // a list that fills in as it's scrolled: further down
        }
        if (!left.size || Date.now() - t0 > 4000) cancel();
      };
      timer = setInterval(step, 80);
      setTimeout(step, 0);
    }
    // You scrolling or clicking: you're in charge from there.
    for (const ev of ['wheel', 'pointerdown', 'touchstart']) addEventListener(ev, () => { if (timer && Date.now() - (until - 4000) > 150) cancel(); }, { capture: true, passive: true });
    // Two names for one place (Local Files, and the library view it shows): fn(key) → the one to use.
    return { arrive, cancel, alias: (fn) => { alias = fn; } };
  })();
  const back = () => move(-1), forward = () => move(1);
  // One press can arrive twice (the mouse event, and Windows' app command from main.js): once only.
  function from(dir) {
    const now = Date.now();
    if (now - lastInput < 350) return;
    lastInput = now;
    if (dir === 'back') back(); else forward();
  }
  // Mouse buttons 4 and 5 (back, forward): on release, and their press doesn't do anything else.
  addEventListener('mousedown', (e) => { if (e.button === 3 || e.button === 4) e.preventDefault(); }, true);
  addEventListener('mouseup', (e) => {
    if (e.button !== 3 && e.button !== 4) return;
    e.preventDefault();
    from(e.button === 3 ? 'back' : 'forward');
  }, true);
  addEventListener('keydown', (e) => {
    if (e.key === 'BrowserBack' || (e.altKey && !e.ctrlKey && !e.shiftKey && !e.metaKey && e.key === 'ArrowLeft')) { e.preventDefault(); from('back'); }
    else if (e.key === 'BrowserForward' || (e.altKey && !e.ctrlKey && !e.shiftKey && !e.metaKey && e.key === 'ArrowRight')) { e.preventDefault(); from('forward'); }
  }, true);
  if (window.api && window.api.onNavHistory) window.api.onNavHistory((dir) => from(dir));
  window.Nav = { record, back, forward, cancelScroll: () => Scroll.cancel(), scrollAlias: (fn) => Scroll.alias(fn), get restoring() { return restoring; }, get canBack() { return at > 0; }, get canForward() { return at < list.length - 1; } };
})();
