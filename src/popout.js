// Pop-out windows (the visualizer, full-screen lyrics, the mini library): a window of its own you can
// put on another screen, with a view of this page moved into it. It's the same page underneath (the
// same player, the same sound): nothing plays twice, and the view keeps working as it did, its events
// and all. main.js lets these open (window.open, named "nabbit-pop-…") and keeps this page running at
// full speed while one is open, as the main window may be minimised.
// NabbitPop.open(name, { title, width, height, onClose }) → the window (or null), with the app's styles
// and look; keys pressed in it go to this page too (Space, the arrows, …); NabbitPop.close(name, quiet).
(() => {
  const pops = new Map(); // name → { w, onClose, quiet }
  const SKIP_BODY = new Set(['vis-on', 'vis-idle', 'fsl-on', 'pop-win', 'vp-in-pip']);

  // The page's look: its styles, the <html> attributes (theme, accent …) and the <body> classes, kept in step.
  function dress(w, title) {
    const d = w.document;
    d.title = title;
    const base = d.createElement('base');
    base.href = document.baseURI;
    d.head.append(base);
    const cs = d.createElement('meta');
    cs.setAttribute('charset', 'utf-8');
    d.head.append(cs);
    for (const n of document.head.querySelectorAll('link[rel="stylesheet"], style')) d.head.append(d.importNode(n, true));
    const sync = () => {
      const src = document.documentElement, dst = d.documentElement;
      for (const a of [...dst.attributes]) if (!src.hasAttribute(a.name)) dst.removeAttribute(a.name);
      for (const a of src.attributes) if (dst.getAttribute(a.name) !== a.value) dst.setAttribute(a.name, a.value);
      const keep = [...d.body.classList].filter((c) => SKIP_BODY.has(c));
      d.body.className = [...document.body.classList].filter((c) => !SKIP_BODY.has(c)).concat(keep).join(' ');
      d.documentElement.classList.remove('fsl-on');
    };
    sync();
    d.body.classList.add('pop-win');
    const mo = new MutationObserver(sync);
    mo.observe(document.documentElement, { attributes: true });
    mo.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    w.addEventListener('pagehide', () => mo.disconnect());
    // Dropdowns made in it get the app's style (selects.js).
    if (window.NabbitSelects) window.NabbitSelects.watch(d);
    if (window.NabbitRanges) window.NabbitRanges.watch(d); // (sliders: their filled part)
  }

  // Keys pressed in it reach this page's shortcuts (not while typing in a box there).
  function forwardKeys(w) {
    for (const type of ['keydown', 'keyup']) {
      w.addEventListener(type, (e) => {
        const t = e.target;
        if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
        if (e.defaultPrevented) return;
        const ev = new KeyboardEvent(type, { key: e.key, code: e.code, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey, altKey: e.altKey, metaKey: e.metaKey, repeat: e.repeat, bubbles: true, cancelable: true });
        document.dispatchEvent(ev);
        if (ev.defaultPrevented) e.preventDefault();
      });
    }
    // Messages to it (a sandboxed frame inside, MilkDrop's) reach this page's listeners.
    w.addEventListener('message', (e) => {
      try { window.dispatchEvent(new MessageEvent('message', { data: e.data, origin: e.origin, source: e.source, ports: [...e.ports] })); } catch { /* not passed on */ }
    });
  }

  function open(name, { title = 'Nabbit', width = 900, height = 560, onClose } = {}) {
    const had = pops.get(name);
    if (had && !had.w.closed) { had.w.focus(); return had.w; }
    let w = null;
    try { w = window.open('', `nabbit-pop-${name}`, `width=${Math.round(width)},height=${Math.round(height)}`); } catch { w = null; }
    if (!w) return null;
    dress(w, title);
    forwardKeys(w);
    const rec = { w, onClose, quiet: false };
    pops.set(name, rec);
    const gone = () => {
      if (pops.get(name) !== rec) return;
      pops.delete(name);
      clearInterval(poll);
      if (!rec.quiet && rec.onClose) { try { rec.onClose(); } catch (e) { console.warn('[pop-out]', e); } }
    };
    w.addEventListener('pagehide', gone);
    const poll = setInterval(() => { if (w.closed) gone(); }, 1000);
    return w;
  }
  // quiet: without its onClose (the view was put back first).
  function close(name, quiet = false) {
    const rec = pops.get(name);
    if (!rec) return;
    rec.quiet = quiet;
    try { rec.w.close(); } catch { /* gone */ }
  }
  // Is this element in a pop-out? Its window (for requestAnimationFrame, sizes and listeners).
  const winOf = (el) => (el && el.ownerDocument && el.ownerDocument.defaultView) || window;

  window.NabbitPop = { open, close, winOf, isOpen: (name) => { const r = pops.get(name); return !!(r && !r.w.closed); } };
  // Closing the app's window closes them.
  addEventListener('beforeunload', () => { for (const name of [...pops.keys()]) close(name, true); });
})();
