// Long lists, built as you scroll (used across the app): the first rows straight away, then the next
// ones a screenful or so before they're reached, so a playlist of 5,000 songs opens as fast as one of 50.
//
//   const h = LazyList.fill(container, count, (i) => rowElement, { first, step, onChunk })
//   h.upTo(i)   builds every row up to i (to scroll to one or mark it)
//   h.built     how many are built
//
// Filling the same container again (or emptying it) drops what was left to build. Lists that can run
// to thousands of rows use LazyList.virtual (below) instead: only what's on screen is in the page.
'use strict';
(function () {
  const jobs = new WeakMap(); // container → its job
  function fill(box, count, make, { first = 80, step = 160, onChunk = null, margin = '1600px' } = {}) {
    const old = jobs.get(box);
    if (old) old.stop();
    let built = 0, stopped = false;
    const sentinel = document.createElement(box.tagName === 'OL' || box.tagName === 'UL' ? 'li' : 'div');
    sentinel.className = 'lazy-more';
    sentinel.setAttribute('aria-hidden', 'true');
    const add = (n) => {
      if (stopped) return;
      const end = Math.min(count, built + n);
      if (end <= built) return;
      const f = document.createDocumentFragment();
      for (let i = built; i < end; i++) { const r = make(i); if (r) f.append(r); }
      const from = built;
      built = end;
      if (sentinel.parentNode === box) box.insertBefore(f, sentinel); else box.append(f);
      if (built >= count) { io.disconnect(); sentinel.remove(); }
      if (onChunk) onChunk(from, end);
    };
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      // The container was emptied or refilled by someone else: nothing more to do.
      if (!sentinel.isConnected) { job.stop(); return; }
      add(step);
      // Still in view (a fast scroll, a tall window): keep going on the next frame.
      requestAnimationFrame(() => {
        if (stopped || !sentinel.isConnected) return;
        const r = sentinel.getBoundingClientRect();
        if (r.top < innerHeight + 1600) { io.unobserve(sentinel); io.observe(sentinel); }
      });
    }, { rootMargin: margin });
    const job = {
      stop() { stopped = true; io.disconnect(); sentinel.remove(); if (jobs.get(box) === job) jobs.delete(box); },
      upTo(i) { if (i >= built) add(i + 1 - built + step); },
      get built() { return built; },
    };
    jobs.set(box, job);
    add(first);
    if (built < count) { box.append(sentinel); io.observe(sentinel); }
    return job;
  }
  // ---------- Windowed lists ----------
  // For lists that can run to thousands (a playlist): only the rows on screen (and a few either side)
  // are in the page, placed where they belong, so scrolling costs the same at row 10 or row 10,000.
  // Rows are all one height (rowH, else the first row's). Rows made once are kept (up to `keep`) so
  // scrolling back doesn't rebuild them.
  //
  //   const v = LazyList.virtual(box, count, (i) => rowElement, { rowH, overscan, onShow })
  //   v.refresh(i)   rebuild row i (its data changed)    v.scrollTo(i)   bring row i into view
  //   v.rows()       the rows in the page now
  function virtual(box, count, make, { rowH = 0, overscan = 12, onShow = null, keep = 1500 } = {}) {
    // The list may scroll itself (a box with a max height) or sit in something that scrolls.
    let self = false;
    const old = jobs.get(box);
    if (old) old.stop();
    const made = new Map(); // i → row
    const shown = new Map(); // i → row, in the page
    let scroller = null, stopped = false, frame = 0, padL = 0, padR = 0, padT = 0;
    const rowAt = (i) => {
      let r = made.get(i);
      if (!r) {
        r = make(i);
        r.style.position = 'absolute';
        r.style.left = `${padL}px`;
        r.style.right = `${padR}px`;
        r.style.height = `${rowH}px`;
        r.style.top = `${padT + i * rowH}px`;
        made.set(i, r);
      }
      return r;
    };
    function findScroller() {
      const own = getComputedStyle(box).overflowY;
      if (own === 'auto' || own === 'scroll') { self = true; return box; }
      for (let e = box.parentElement; e; e = e.parentElement) {
        const o = getComputedStyle(e).overflowY;
        if (o === 'auto' || o === 'scroll') return e;
      }
      return document.scrollingElement;
    }
    function update() {
      frame = 0;
      if (stopped) return;
      if (!box.isConnected) { job.stop(); return; }
      const top = self ? padT - box.scrollTop : box.getBoundingClientRect().top - (scroller === document.scrollingElement ? 0 : scroller.getBoundingClientRect().top) + padT;
      const h = scroller === document.scrollingElement ? innerHeight : scroller.clientHeight;
      const from = Math.max(0, Math.floor(-top / rowH) - overscan);
      const to = Math.min(count - 1, Math.ceil((h - top) / rowH) + overscan);
      for (const [i, r] of shown) if (i < from || i > to) { r.remove(); shown.delete(i); }
      const added = [];
      const f = document.createDocumentFragment();
      for (let i = from; i <= to; i++) if (!shown.has(i)) { const r = rowAt(i); shown.set(i, r); f.append(r); added.push(i); }
      if (added.length) box.append(f);
      // Kept rows far away go (they're made again if you come back).
      if (made.size > keep) for (const i of made.keys()) { if (made.size <= keep) break; if (!shown.has(i) && Math.abs(i - from) > keep / 2) made.delete(i); }
      if (added.length && onShow) onShow(added);
    }
    const soon = () => { if (!frame && !stopped) frame = requestAnimationFrame(update); };
    let ro = null;
    function start() {
      if (stopped) return;
      if (!box.isConnected) { requestAnimationFrame(start); return; }
      scroller = findScroller();
      const cs = getComputedStyle(box);
      padL = parseFloat(cs.paddingLeft) || 0; padR = parseFloat(cs.paddingRight) || 0; padT = parseFloat(cs.paddingTop) || 0;
      if (!rowH && count) { const r0 = make(0); box.append(r0); rowH = r0.getBoundingClientRect().height || 40; r0.remove(); }
      rowH = rowH || 40;
      box.style.position = 'relative';
      if (self) {
        // Scrolls itself: a marker at the end gives it its full length.
        const end = document.createElement(box.tagName === 'OL' || box.tagName === 'UL' ? 'li' : 'div');
        end.className = 'lazy-more';
        end.style.cssText = `position:absolute;left:0;width:1px;height:1px;top:${padT + count * rowH + (parseFloat(cs.paddingBottom) || 0) - 1}px`;
        box.append(end);
        // A list that grows up to a max height (its rows are all out of the flow): its own length, capped by that.
        if (cs.maxHeight !== 'none') { box.style.boxSizing = 'border-box'; box.style.height = `${padT + count * rowH + (parseFloat(cs.paddingBottom) || 0) + (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0)}px`; }
      } else {
        box.style.boxSizing = 'border-box';
        box.style.height = `${padT + count * rowH + (parseFloat(cs.paddingBottom) || 0)}px`;
      }
      (scroller === document.scrollingElement ? window : scroller).addEventListener('scroll', soon, { passive: true });
      ro = new ResizeObserver(soon);
      ro.observe(scroller === document.scrollingElement ? document.documentElement : scroller);
      update();
    }
    const job = {
      stop() {
        stopped = true;
        if (scroller) (scroller === document.scrollingElement ? window : scroller).removeEventListener('scroll', soon);
        if (ro) ro.disconnect();
        if (jobs.get(box) === job) jobs.delete(box);
      },
      refresh(i) { made.delete(i); const r = shown.get(i); if (r) { const n = rowAt(i); r.replaceWith(n); shown.set(i, n); if (onShow) onShow([i]); } },
      scrollTo(i, block = 'center') {
        if (!scroller) return;
        const top = self ? padT + i * rowH : box.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop + padT + i * rowH;
        scroller.scrollTop = block === 'center' ? top - scroller.clientHeight / 2 + rowH / 2 : top;
        update();
      },
      rows() { return [...shown.values()]; },
      get built() { return count; },
      upTo() {},
      update,
    };
    jobs.set(box, job);
    start();
    return job;
  }
  window.LazyList = { fill, virtual };
})();
