// Small badges in front of song titles in every list: where each song stands.
//   local   – a file in your library (shown in lists that mix your files with streamed songs)
//   saved   – in the cache: plays at once, offline too
//   ready   – looked up (or downloaded for now): starts almost at once
//   looking – being looked up
//   (none)  – needs looking up first: a few seconds
// Rows say what they are: data-play-url (a streamed song) or data-local (one of your files). Rows are
// found as lists draw (one observer for the whole page), asked about in one batch (main.js
// 'stream-status', which looks nothing up), and asked again when main says something changed.
(() => {
  if (!window.api || !window.api.streamStatus) return;
  const TITLE = '.r-title, .ap-t, .lp-un-tx > b, .rl-st > b, .sc-post-title, .t';
  const TIPS = {
    local: 'On this PC: plays from your library',
    saved: 'Saved on this PC: plays at once, offline too',
    ready: 'Ready: already looked up, starts almost at once',
    looking: 'Being looked up…',
  };
  const ICON = {
    local: '<svg viewBox="0 0 12 12" aria-hidden="true"><rect x="1.5" y="3" width="9" height="6" rx="1" fill="none" stroke="currentColor" stroke-width="1.3"/><circle cx="8.2" cy="6" r=".9" fill="currentColor"/></svg>',
    saved: '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M6 1.5v6M3.3 5 6 7.7 8.7 5M2 10.5h8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    ready: '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M6.8 1 2.5 7h3l-.6 4L9.5 5h-3z" fill="currentColor"/></svg>',
    looking: '',
  };
  const status = new Map(); // url → status (null: not anywhere yet)

  function paint(row, st) {
    const host = row.querySelector(TITLE) || row;
    // One badge in the title. Looked for anywhere in it: pointing at a long title (marquee.js) puts the
    // title's insides, badge too, in a sliding wrapper for a moment; a badge looked for only directly
    // in the title wasn't found then, and another went in each time. Extra ones (from then) taken out.
    if (host !== row) for (const x of row.querySelectorAll('.sb')) if (!host.contains(x)) x.remove(); // (one put in the wrong place)
    const had = host.querySelectorAll('.sb');
    let b = had[0] || null;
    for (let i = 1; i < had.length; i++) had[i].remove();
    if (!st) { if (b) b.remove(); return; }
    if (!b) { b = host.ownerDocument.createElement('span'); b.className = 'sb'; host.prepend(b); }
    if (b.dataset.sb !== st) { b.dataset.sb = st; b.title = TIPS[st]; b.innerHTML = ICON[st]; }
  }

  // An explicit song: a small "E" in front of its artist (the row's song: window.SongItems; marked by
  // YouTube Music, SoundCloud or your file's tags). Found anywhere in the line, as the badge is.
  const SUB = '.r-sub, .ap-s, .rl-st > i, .lp-un-tx > small, .sc-post-n > .sc-dim, .lp-tr > .a, .ml-a';
  function explicitMark(row) {
    const item = window.SongItems ? window.SongItems.get(row) : null;
    let host = row.querySelector(SUB);
    // No artist line shown (an album's own songs): after the title instead, on its line.
    const tail = !host || !String(host.textContent).replace(/\bE\b/, '').trim();
    if (tail) { if (host) for (const x of host.querySelectorAll('.exb')) x.remove(); host = row.querySelector(TITLE); }
    if (!host) return;
    const had = host.querySelectorAll('.exb');
    for (let i = 1; i < had.length; i++) had[i].remove();
    if (!(item && item.explicit)) { if (had[0]) had[0].remove(); return; }
    if (had[0]) return;
    const e = host.ownerDocument.createElement('span');
    e.className = tail ? 'exb exb-t' : 'exb';
    e.textContent = 'E';
    e.title = 'Explicit';
    e.setAttribute('aria-label', 'Explicit');
    if (tail) host.append(e); else host.prepend(e);
  }
  window.ExplicitMark = (el) => { const e = el.ownerDocument.createElement('span'); e.className = 'exb'; e.textContent = 'E'; e.title = 'Explicit'; e.setAttribute('aria-label', 'Explicit'); el.prepend(e); };
  let busy = false, again = false, againFresh = false;
  async function scan(fresh) {
    if (busy) { again = true; againFresh = againFresh || fresh; return; }
    busy = true;
    try {
      if (fresh) status.clear();
      const rows = [...document.querySelectorAll('[data-play-url], [data-local]')];
      const want = new Set();
      for (const r of rows) {
        explicitMark(r);
        if (r.dataset.local) { paint(r, 'local'); continue; }
        const u = r.dataset.playUrl;
        if (!u || !/^https:\/\//.test(u)) continue;
        // A streamed song you have as a file: it plays from your library (nothing to look up).
        const item = window.SongItems ? window.SongItems.get(r) : null;
        if (item && window.Player && window.Player.ownCopyOf && window.Player.ownCopyOf(item)) { paint(r, 'local'); continue; }
        if (status.has(u)) paint(r, status.get(u)); else want.add(u);
      }
      if (want.size) {
        const res = await window.api.streamStatus([...want]).catch(() => null);
        if (res) {
          for (const u of want) status.set(u, res[u] || null);
          for (const r of document.querySelectorAll('[data-play-url]')) {
            if (!want.has(r.dataset.playUrl)) continue;
            const item = window.SongItems ? window.SongItems.get(r) : null;
            if (item && window.Player && window.Player.ownCopyOf && window.Player.ownCopyOf(item)) continue;
            paint(r, status.get(r.dataset.playUrl));
          }
        }
      }
    } finally {
      busy = false;
      autoNext();
      if (again) { const f = againFresh; again = false; againFresh = false; setTimeout(() => scan(f), 50); }
    }
  }
  // ---------- Songs on screen, looked up ahead ----------
  // The songs you can see that aren't ready (not yours, saved, looked up or being looked up) are looked
  // up one after another, top to bottom, two at a time at most, a second and a half apart: by the time
  // one's picked, it usually starts at once. Not with Data saver, nor with Settings → Streaming → "Look
  // up songs on screen ahead" off; main.js keeps it to 40 a minute however it's asked (YouTube's bot
  // check), and holds it while YouTube is checking. A song that couldn't be looked up isn't tried again
  // for 10 minutes.
  const autoOn = () => { try { return localStorage.getItem('nabbit.autoLookup') !== '0'; } catch { return true; } };
  const tried = new Map(); // url → when it was last tried
  let autoRunning = 0, autoTimer = 0, autoLast = 0;
  function onScreen(r) {
    if (!r.isConnected || r.offsetParent === null) return false;
    const b = r.getBoundingClientRect();
    return b.height > 0 && b.bottom > 0 && b.top < innerHeight && b.right > 0 && b.left < innerWidth;
  }
  function autoNext() {
    clearTimeout(autoTimer);
    if (!autoOn() || document.visibilityState !== 'visible' || (window.NabbitLite && window.NabbitLite.dataSaver) || !window.Player || !window.Player.warm) return;
    if (autoRunning >= 2) return;
    const wait = autoLast + 1500 - Date.now();
    if (wait > 0) { autoTimer = setTimeout(autoNext, wait); return; }
    const now = Date.now();
    for (const r of document.querySelectorAll('[data-play-url]')) {
      const u = r.dataset.playUrl;
      if (!u || !/^https:\/\//.test(u) || !status.has(u) || status.get(u)) continue; // (not asked about yet, or not needed)
      if (now - (tried.get(u) || 0) < 10 * 60e3) continue;
      const item = window.SongItems ? window.SongItems.get(r) : null;
      if (item && window.Player.ownCopyOf && window.Player.ownCopyOf(item)) continue;
      if (!onScreen(r)) continue;
      tried.set(u, now);
      if (tried.size > 500) tried.delete(tried.keys().next().value);
      autoRunning++; autoLast = now;
      status.set(u, 'looking'); paint(r, 'looking');
      Promise.resolve(window.Player.warm(u, item)).catch(() => false).then((r) => {
        // Not now (too many lately, YouTube checking): tried again in a while, not counted as failed.
        if (r === 'busy') { tried.delete(u); status.delete(u); autoLast = Date.now() + 8000; }
      }).finally(() => { autoRunning--; later(true); autoNext(); });
      autoTimer = setTimeout(autoNext, 1500);
      return;
    }
  }
  // Scrolling brings others into view: looked at once it settles.
  let scrollT = 0;
  addEventListener('scroll', () => { clearTimeout(scrollT); scrollT = setTimeout(() => later(false), 400); }, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') later(false); });
  // Lists drawing (not the badges themselves going in): looked at once things settle.
  let t = 0;
  const later = (fresh) => { clearTimeout(t); t = setTimeout(() => scan(fresh), fresh ? 0 : 120); };
  new MutationObserver((muts) => {
    for (const m of muts) for (const n of m.addedNodes) if (n.nodeType === 1 && !n.classList.contains('sb')) { later(false); return; }
  }).observe(document.body, { childList: true, subtree: true });
  if (window.api.onStreamBadgesDirty) window.api.onStreamBadgesDirty(() => later(true));
  window.StreamBadges = { refresh: () => later(true) };
  // Settings → Streaming.
  const box = document.getElementById('st-autolook');
  if (box) {
    box.checked = autoOn();
    box.addEventListener('change', () => { try { localStorage.setItem('nabbit.autoLookup', box.checked ? '1' : '0'); } catch { /* not kept */ } if (box.checked) later(false); });
  }
  later(false);
})();
