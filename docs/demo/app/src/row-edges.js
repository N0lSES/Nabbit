// A song row's edges: point at the left edge and a red action slides out (Remove, Unlove …), at the
// right edge another (Play next). The middle of the row is as it was. Used by the queue, playlists,
// Loved and the library (player-mode.js).
//   RowEdges.attach(row, { left: { label, title, fn }, right: { label, title, fn } })  (either may be left out)
(() => {
  const EDGE = 44; // px from an edge where its action shows
  function attach(row, o = {}) {
    if (!row || (!o.left && !o.right)) return;
    row.classList.add('re-host');
    const make = (side, a) => {
      if (!a) return null;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `re-btn re-${side}${a.cls ? ` ${a.cls}` : ''}`;
      b.textContent = a.label;
      b.title = a.title || a.label;
      b.tabIndex = -1;
      b.addEventListener('click', (e) => { e.stopPropagation(); e.preventDefault(); row.classList.remove('re-on-left', 're-on-right'); a.fn(); });
      for (const ev of ['dblclick', 'mousedown', 'pointerdown']) b.addEventListener(ev, (e) => e.stopPropagation());
      b.addEventListener('contextmenu', (e) => { e.stopPropagation(); e.preventDefault(); });
      row.append(b);
      return b;
    };
    const L = make('left', o.left), R = make('right', o.right);
    row.addEventListener('pointermove', (e) => {
      const r = row.getBoundingClientRect(), x = e.clientX - r.left;
      // (Once out, it stays while the pointer is over it.)
      const lw = L && row.classList.contains('re-on-left') ? Math.max(EDGE, L.offsetWidth) : EDGE;
      const rw = R && row.classList.contains('re-on-right') ? Math.max(EDGE, R.offsetWidth) : EDGE;
      row.classList.toggle('re-on-left', !!L && x < lw);
      row.classList.toggle('re-on-right', !!R && x > r.width - rw);
    });
    row.addEventListener('pointerleave', () => row.classList.remove('re-on-left', 're-on-right'));
  }
  window.RowEdges = { attach };
})();
