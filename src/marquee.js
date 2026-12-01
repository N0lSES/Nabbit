// Text cut short with "…" (a long title, a file name), anywhere in the app: point at it and move along
// it to read the rest. Where the pointer is across the text sets how far along it shows: its left end
// the start, its right end the end, in between it follows. Leaving it puts it back.
// Nothing to set up: anything the styles cut short with an ellipsis counts.
//
// While you read, the text sits in a small wrapper that slides (a transform: drawn by the graphics
// card, so it always shows the moment it changes). Leaving takes the wrapper away again.
'use strict';
(function () {
  let el = null; // the text being read
  let inner = null; // its wrapper while it's read
  let zone = null; // where the pointer may be while reading it (the text's box, a hair larger)
  let dist = 0; // how far it can slide (px)

  // How far the text can slide (px), or 0 when it fits or isn't cut short.
  function overflow(e) {
    const cs = getComputedStyle(e);
    if (cs.textOverflow !== 'ellipsis' || cs.overflowX === 'visible' || !/nowrap|pre/.test(cs.whiteSpace)) return 0;
    if (!/^(block|inline-block|list-item|flow-root|table-cell)$/.test(cs.display)) return 0; // only a block of text clips
    const over = e.scrollWidth - e.clientWidth; // what shows only (text clipped further in doesn't count)
    return e.clientWidth > 0 && over > 1 ? over + 1 : 0;
  }
  // The box that cuts the text under the pointer short (the nearest one).
  function textAt(t) {
    for (let e = t, n = 0; e && e !== document.body && n < 6; e = e.parentElement, n++) {
      if (!(e instanceof HTMLElement) || e.matches('input, textarea, select') || e.classList.contains('mq-in')) continue;
      if (overflow(e)) return e;
    }
    return null;
  }
  // Put the text in the wrapper (again, if the app rewrote it meanwhile).
  function wrap() {
    if (inner && inner.parentNode === el && el.childNodes.length === 1) return;
    unwrapNow(el, inner);
    inner = document.createElement('span');
    inner.className = 'mq-in';
    while (el.firstChild) inner.append(el.firstChild);
    el.append(inner);
  }
  function unwrapNow(e, w) {
    if (!e || !w || w.parentNode !== e) return;
    while (w.firstChild) e.insertBefore(w.firstChild, w);
    w.remove();
  }
  function stop() {
    if (!el) return;
    const e = el, w = inner;
    el = null; inner = null; zone = null; dist = 0;
    if (w && w.parentNode === e) w.style.transform = '';
    // Slid back: the text out of its wrapper, and the "…" again.
    setTimeout(() => { if (e !== el) { unwrapNow(e, w); e.classList.remove('mq-on'); } }, 150);
  }
  function begin(t) {
    stop();
    // A wrapper left from a moment ago (it was sliding back): out first, so it measures as it is.
    const old = t.querySelector(':scope > .mq-in');
    if (old) unwrapNow(t, old);
    t.classList.remove('mq-on');
    dist = overflow(t);
    if (!dist) return;
    el = t;
    el.classList.add('mq-on');
    wrap();
    const r = el.getBoundingClientRect();
    zone = { left: r.left - 3, right: r.right + 3, top: r.top - 3, bottom: r.bottom + 3 };
  }
  function follow(x) {
    wrap();
    const r = el.getBoundingClientRect();
    if (!(r.width > 0)) return;
    const f = Math.min(1, Math.max(0, ((x - r.left) / r.width - 0.06) / 0.88)); // a little slack at each end
    inner.style.transform = `translateX(${-(f * dist).toFixed(1)}px)`;
  }
  const inZone = (x, y) => zone && x >= zone.left && x <= zone.right && y >= zone.top && y <= zone.bottom;
  // Looking for cut-short text only when the pointer comes onto something new (pointerover), not on
  // every move: that look reads styles and sizes, which is slow when done all the time.
  let lastOver = null;
  window.addEventListener('pointerover', (e) => {
    if (e.target === lastOver) return;
    lastOver = e.target;
    if (el && el.isConnected && inZone(e.clientX, e.clientY)) return;
    const t = textAt(e.target);
    if (!t) { stop(); return; }
    if (t !== el) { begin(t); if (!el) return; }
    follow(e.clientX);
  }, { capture: true, passive: true });
  window.addEventListener('pointermove', (e) => {
    if (!el) return;
    if (!el.isConnected) { el = null; inner = null; zone = null; return; }
    if (inZone(e.clientX, e.clientY)) follow(e.clientX);
    else stop();
  }, { capture: true, passive: true });
  document.documentElement.addEventListener('mouseleave', stop);
  addEventListener('blur', stop);
  // Only when what holds the text scrolls (the text moved away from the pointer); lyrics or a list
  // elsewhere scrolling leave it alone.
  document.addEventListener('scroll', (e) => {
    if (!el || e.target === el) return;
    const t = e.target === document ? document.documentElement : e.target;
    if (t && t.contains && t.contains(el)) stop();
  }, { capture: true, passive: true });
  // For checking: what it's reading now.
  window.Marquee = { stop, state: () => (el ? { text: el.textContent.slice(0, 40), shift: inner ? inner.style.transform : '', max: dist } : null) };
})();
