// Smooth scrolling: a mouse wheel's notches glide (each one adds to where the page is heading, and
// it eases there) instead of jumping a step at a time. Everywhere that scrolls up and down; a
// touchpad (already smooth), Ctrl + wheel (zoom), sideways scrolling and anything that handles the
// wheel itself (sliders, the EQ, waveforms) are left as they are. Settings → Appearance → Smooth
// scrolling; off with Reduce effects.
// Also NabbitMotion.enter(el): a view's content slides in (the player's lists, when you go somewhere).
(() => {
  const KEY = 'nabbit.smoothScroll';
  let on = true;
  try { on = localStorage.getItem(KEY) !== '0'; } catch { /* on */ }
  const lite = () => !!(window.NabbitLite && window.NabbitLite.reduceFx) || matchMedia('(prefers-reduced-motion: reduce)').matches;

  // The element the wheel scrolls: the nearest one up from the pointer that can scroll that way.
  function scroller(from, dy) {
    for (let n = from; n && n !== document.documentElement; n = n.parentElement) {
      if (!(n instanceof Element)) continue;
      if (n.scrollHeight <= n.clientHeight + 1) continue;
      const oy = getComputedStyle(n).overflowY;
      if (oy !== 'auto' && oy !== 'scroll' && oy !== 'overlay') continue;
      const g = glide.get(n), top = g ? g.to : n.scrollTop, max = n.scrollHeight - n.clientHeight; // (where it's heading, mid-glide)
      if ((dy < 0 && top > 0) || (dy > 0 && top < max - 1)) return n;
    }
    const s = document.scrollingElement;
    if (s && s.scrollHeight > s.clientHeight + 1) return s;
    return null;
  }
  // A mouse wheel (notches), not a touchpad: line steps, or pixel steps in whole notches (120 a notch).
  const notchy = (e) => e.deltaMode === 1 || (e.wheelDeltaY && Math.abs(e.wheelDeltaY) % 120 === 0 && Math.abs(e.deltaY) >= 40);

  // Each list heads for its target: most of the rest of the way each frame (about a fifth of a second
  // to get there), never slower than 3 px a frame at the end, so it lands exactly and stops instead of
  // creeping. More notches on the way (fast scrolling) just move the target further: the speed carries
  // on. Moved by something else meanwhile (a list filling in above, the scrollbar): the target moves
  // with it.
  const glide = new Map(); // element → { to, at (where we last put it) }
  let raf = 0, lastT = 0;
  function step(t) {
    raf = 0;
    const dt = Math.min(0.05, lastT ? (t - lastT) / 1000 : 0.016); lastT = t;
    const k = 1 - Math.exp(-dt / 0.07);
    for (const [n, g] of glide) {
      const now = n.scrollTop;
      if (Math.abs(now - g.at) > 2) g.to += now - g.at;
      const max = n.scrollHeight - n.clientHeight;
      g.to = Math.max(0, Math.min(max, g.to));
      const rem = g.to - now;
      if (Math.abs(rem) <= 3) { n.scrollTo({ top: g.to, behavior: 'instant' }); glide.delete(n); continue; }
      const mv = Math.sign(rem) * Math.max(3, Math.abs(rem) * k);
      // (instant: a list with CSS smooth scrolling would otherwise ease each step again, and lag behind)
      n.scrollTo({ top: Math.round(now + mv), behavior: 'instant' });
      g.at = n.scrollTop;
      if (Math.abs(g.at - now) < 0.5) glide.delete(n); // can't go further (an end)
    }
    if (glide.size) raf = requestAnimationFrame(step); else lastT = 0;
  }
  // The Player's tabs (they scroll sideways when the window's narrow): the wheel moves them along.
  addEventListener('wheel', (e) => {
    const row = e.target instanceof Element ? e.target.closest('.lp-prov') : null;
    if (!row || e.ctrlKey || row.scrollWidth <= row.clientWidth + 1) return;
    e.preventDefault();
    row.scrollLeft += e.deltaY || e.deltaX;
  }, { passive: false });
  addEventListener('wheel', (e) => {
    if (!on || e.defaultPrevented || e.ctrlKey || e.shiftKey || !e.deltaY || Math.abs(e.deltaX) > Math.abs(e.deltaY) || lite() || !notchy(e)) return;
    const t = e.target;
    if (t instanceof Element && t.closest('input[type="range"], select, textarea, [data-own-wheel]')) return;
    const n = scroller(t, e.deltaY);
    if (!n) return;
    e.preventDefault();
    const px = e.deltaMode === 1 ? e.deltaY * 40 : e.deltaY;
    const g = glide.get(n) || { to: n.scrollTop, at: n.scrollTop };
    // Turning round mid-glide: from where it is, not from beyond.
    if (Math.sign(px) !== Math.sign(g.to - n.scrollTop) && g.to !== n.scrollTop) g.to = n.scrollTop;
    g.to += px;
    glide.set(n, g);
    if (!raf) raf = requestAnimationFrame(step);
  }, { passive: false });

  function enter(el) {
    if (!el || lite()) return;
    el.classList.remove('view-in');
    void el.offsetWidth; // start it again
    el.classList.add('view-in');
  }
  addEventListener('animationend', (e) => { if (e.animationName === 'view-in' && e.target instanceof Element) e.target.classList.remove('view-in'); });

  const box = document.getElementById('st-smooth');
  if (box) { box.checked = on; box.addEventListener('change', () => { on = box.checked; try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* not kept */ } }); }
  window.NabbitMotion = { enter, get smooth() { return on; } };
})();
