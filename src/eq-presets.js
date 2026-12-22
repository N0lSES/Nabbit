// EQ presets for the 9-band EQ (mastering.js's bands: low cut, low shelf, five bells, high shelf, high
// cut), in the player's Effects and in Audio Tools · Mastering. Built-in ones (Bass boost, Vocal, Rock…)
// set the bands to their usual places and gains; your own save every band as it is. A preset picker
// with Save and Delete goes beside the EQ (mount). Loads as window.EqPresets, or as a module (tests).
'use strict';
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(() => require('../lib/audio/mastering'));
  else root.EqPresets = factory(() => root.Mastering);
})(typeof self !== 'undefined' ? self : this, (getM) => {
  // gains: low shelf 80, bells 200 · 500 · 1.2k · 3k · 7k, high shelf 12k (dB). cut: a low cut at that Hz.
  const BUILT_IN = [
    { name: 'Flat', gains: [0, 0, 0, 0, 0, 0, 0] },
    { name: 'Bass boost', gains: [6, 2.5, 0, 0, 0, 0, 0] },
    { name: 'Bass cut', gains: [-6, -2.5, 0, 0, 0, 0, 0] },
    { name: 'Treble boost', gains: [0, 0, 0, 0, 1, 2.5, 5] },
    { name: 'Treble cut', gains: [0, 0, 0, 0, -1, -2.5, -5] },
    { name: 'Loudness', gains: [5, 1, -1, -1.5, 0, 2.5, 4] },
    { name: 'Vocal', gains: [-2, -1, 0.5, 2, 3, 1.5, 0], cut: 60 },
    { name: 'Rock', gains: [4, 1, -2, -1, 2, 3, 3] },
    { name: 'Pop', gains: [1, 2.5, 3, 1, -1, -0.5, 1] },
    { name: 'Hip-hop', gains: [6, 3, -1, -1, 1, 1.5, 2] },
    { name: 'Electronic', gains: [5, 1, -1.5, 0, 1.5, 3, 4] },
    { name: 'Jazz', gains: [3, 1.5, -1, -1.5, 1, 2, 3] },
    { name: 'Classical', gains: [3, 1, 0, -1, -1, 2, 3] },
    { name: 'Acoustic', gains: [3, 1.5, 1, 2, 2, 1.5, 2] },
    { name: 'Speech', gains: [-4, -2, 1, 3, 3, 1, -2], cut: 80 },
    { name: 'Headphones', gains: [2, 0, 0, 0, -1.5, -1, 1] },
    { name: 'Small speakers', gains: [4, 2, 0, 0, 1, 1, 2], cut: 45 },
    { name: 'Late night', gains: [-3, -1, 0, 1, 1, 0, -3] },
  ];
  const fresh = () => getM().normalize(null).eq.bands;
  const near = (a, b) => Math.abs(a - b) < 0.06;
  /** A built-in preset's bands (from the usual places). */
  function bandsOf(p) {
    const out = fresh();
    if (Array.isArray(p.bands)) return p.bands.map((b, i) => ({ ...out[i], ...b }));
    p.gains.forEach((g, i) => { out[i + 1].gain = g; });
    if (p.cut) { out[0].on = true; out[0].freq = p.cut; }
    return out;
  }
  /** Puts a preset into bands (the same array: the player and Mastering keep theirs). */
  function apply(bands, p) {
    const next = bandsOf(p);
    for (let i = 0; i < bands.length && i < next.length; i++) Object.assign(bands[i], next[i]);
    return bands;
  }
  /** The preset these bands are (its name), or '' (changed by hand: Custom). */
  function match(bands, list) {
    for (const p of list) {
      const b = bandsOf(p);
      if (b.length === bands.length && b.every((x, i) => x.type === bands[i].type && !!x.on === !!bands[i].on && near(x.gain, bands[i].gain) && Math.abs(x.freq - bands[i].freq) < 0.5 && near(x.q, bands[i].q))) return p.name;
    }
    return '';
  }
  // Yours, kept on this PC: [{ name, bands }].
  const KEY = 'nabbit.eqPresets';
  const yours = () => { try { const l = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(l) ? l.filter((p) => p && p.name && Array.isArray(p.bands)) : []; } catch { return []; } };
  const keepYours = (l) => { try { localStorage.setItem(KEY, JSON.stringify(l.slice(0, 60))); } catch { /* not kept */ } };
  const mounted = new Set();

  /**
   * The picker beside an EQ: a list of presets (built-in, then yours), Save (names this one) and Delete
   * (one of yours). o: { bands: () => array, changed: () => {} }. → { refresh() } (after the bands change
   * some other way: dragging a point, Flat).
   */
  function mount(box, o) {
    const doc = box.ownerDocument;
    const h = (tag, cls, text) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
    const wrap = h('span', 'eqp');
    const sel = h('select', 'eqp-sel');
    sel.setAttribute('aria-label', 'EQ preset');
    const save = h('button', 'lp-fx-chip eqp-save', 'Save');
    save.type = 'button'; save.title = 'Keep these settings as a preset of your own';
    const del = h('button', 'lp-fx-chip eqp-del', 'Delete');
    del.type = 'button'; del.title = 'Delete this preset of yours';
    const name = h('input', 'eqp-name');
    name.type = 'text'; name.maxLength = 40; name.placeholder = 'Name, then Enter'; name.setAttribute('aria-label', 'Name for the preset');
    name.hidden = true;
    wrap.append(sel, save, del, name);
    box.append(wrap);
    function fill() {
      const mine = yours();
      const now = match(o.bands(), mine) || match(o.bands(), BUILT_IN);
      sel.textContent = '';
      if (!now) sel.append(Object.assign(h('option', '', 'Custom'), { value: '' }));
      const g1 = h('optgroup'); g1.label = 'Presets';
      for (const p of BUILT_IN) g1.append(Object.assign(h('option', '', p.name), { value: `b:${p.name}` }));
      sel.append(g1);
      if (mine.length) {
        const g2 = h('optgroup'); g2.label = 'Yours';
        for (const p of mine) g2.append(Object.assign(h('option', '', p.name), { value: `y:${p.name}` }));
        sel.append(g2);
      }
      const isMine = mine.some((p) => p.name === now) && match(o.bands(), mine) === now;
      sel.value = now ? `${isMine ? 'y' : 'b'}:${now}` : '';
      del.hidden = !isMine;
    }
    sel.addEventListener('change', () => {
      const [k, ...rest] = sel.value.split(':');
      const n = rest.join(':');
      const p = (k === 'y' ? yours() : BUILT_IN).find((x) => x.name === n);
      if (!p) return;
      apply(o.bands(), p);
      o.changed();
      for (const m of mounted) m.fill();
    });
    save.addEventListener('click', () => { name.hidden = false; name.value = ''; name.focus(); });
    const done = () => { name.hidden = true; };
    name.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); done(); return; }
      if (e.key !== 'Enter') return;
      const n = name.value.trim().slice(0, 40);
      if (!n) { done(); return; }
      const l = yours().filter((p) => p.name !== n);
      l.push({ name: n, bands: o.bands().map((b) => ({ ...b })) });
      keepYours(l);
      done();
      for (const m of mounted) m.fill();
    });
    name.addEventListener('blur', done);
    del.addEventListener('click', () => {
      const n = sel.value.startsWith('y:') ? sel.value.slice(2) : '';
      if (!n) return;
      keepYours(yours().filter((p) => p.name !== n));
      for (const m of mounted) m.fill();
    });
    const m = { fill, el: wrap };
    mounted.add(m);
    fill();
    return { refresh: () => { if (!wrap.isConnected) { mounted.delete(m); return; } fill(); } };
  }
  return { BUILT_IN, bandsOf, apply, match, mount };
});
