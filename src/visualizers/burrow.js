// Burrow: rings of bars around a hole, digging in and out with the music. Each ring listens to its own part
// of the sound (the bass inside, the highs outside) and turns against its neighbours; the beat shakes them.
(() => {
  'use strict';
  if (!window.Visualizer) return;
  const TAU = Math.PI * 2;
  const COLORS = { ember: ['#ff2a1f', '#ff7a2f', '#ffc46b'], ice: ['#2f7dff', '#58c7ff', '#d9f4ff'], moss: ['#2f9e5b', '#9fd356', '#f0f7c4'], mono: ['#77777a', '#b9b9b6', '#ffffff'] };
  window.Visualizer.register({
    id: 'burrow', name: 'Burrow', description: 'Rings of bars that dig in on the beat.',
    params: [
      { key: 'bars', label: 'Bars', type: 'int', min: 24, max: 200, default: 96, group: 'Rings' },
      { key: 'rings', label: 'Rings', type: 'int', min: 1, max: 8, default: 5, group: 'Rings' },
      { key: 'thick', label: 'Thickness', type: 'range', min: 0.2, max: 1, step: 0.05, default: 0.45, group: 'Rings' },
      { key: 'size', label: 'Size', type: 'range', min: 40, max: 130, step: 1, default: 100, group: 'Rings' },
      { key: 'spin', label: 'Spin', type: 'range', min: 0, max: 100, step: 1, default: 30, group: 'Motion' },
      { key: 'react', label: 'Reaction', type: 'range', min: 0, max: 200, step: 1, default: 100, group: 'Motion', hint: 'How far the bars reach' },
      { key: 'kick', label: 'Beat', type: 'range', min: 0, max: 100, step: 1, default: 60, group: 'Motion', hint: 'How hard the beat pushes' },
      { key: 'colors', label: 'Colors', type: 'select', group: 'Colors', default: 'ember', options: [{ value: 'ember', label: 'Ember' }, { value: 'ice', label: 'Ice' }, { value: 'moss', label: 'Moss' }, { value: 'mono', label: 'Mono' }, { value: 'own', label: 'My own' }] },
      { key: 'c1', label: 'Inside', type: 'color', default: '#ff2a1f', group: 'Colors', hint: 'With "My own"' },
      { key: 'c2', label: 'Middle', type: 'color', default: '#ff7a2f', group: 'Colors' },
      { key: 'c3', label: 'Outside', type: 'color', default: '#ffc46b', group: 'Colors' },
      { key: 'back', label: 'Background', type: 'color', default: '#050506', group: 'Colors' },
      { key: 'hole', label: 'Circle in the middle', type: 'toggle', default: true, group: 'Rings' },
    ],
    setup(v) { v.state.turn = 0; v.state.beat = 0; v.state.lv = []; },
    draw(v, a, p) {
      const { ctx, width: w, height: h, state: s } = v;
      s.beat = Math.max(a.beat ? 1 : 0, s.beat - a.dt * 3.2);
      s.turn += a.dt * (p.spin / 100) * (0.5 + a.level * 1.2);
      ctx.fillStyle = p.back;
      ctx.fillRect(0, 0, w, h);
      const R = Math.min(w, h) * 0.47 * (p.size / 100), kick = s.beat * p.kick / 100, react = p.react / 100;
      const cols = p.colors === 'own' ? [p.c1, p.c2, p.c3] : COLORS[p.colors] || COLORS.ember;
      const r0 = R * 0.2, gap = (R * 0.86 - r0) / p.rings, all = a.bins(p.rings * 24, 35, 14000);
      ctx.lineCap = 'butt';
      for (let r = 0; r < p.rings; r++) {
        const base = r0 + gap * r, n = Math.max(12, Math.round(p.bars * (base + gap) / R)), dir = r % 2 ? -1 : 1, off = s.turn * dir * (1 - r * 0.07);
        const lv = s.lv[r] && s.lv[r].length === n ? s.lv[r] : (s.lv[r] = new Float32Array(n));
        ctx.strokeStyle = cols[Math.min(2, Math.floor((r / p.rings) * 3))];
        ctx.lineWidth = Math.max(1, (TAU * (base + gap * 0.3) / n) * p.thick);
        ctx.beginPath();
        for (let i = 0; i < n; i++) {
          // its 24 bins there and back around the ring, so it has no seam
          const x = (i / n) * 48, k = x < 24 ? x : 48 - x, k0 = Math.min(23, Math.floor(k)), k1 = Math.min(23, k0 + 1), f = k - k0;
          const want = all[r * 24 + k0] * (1 - f) + all[r * 24 + k1] * f;
          lv[i] += (want - lv[i]) * (want > lv[i] ? 0.6 : 0.16);
          const t = (i / n) * TAU + off, len = gap * (0.1 + lv[i] * 0.95 * react + kick * 0.18 * (1 - r / (p.rings + 2)));
          const c = Math.cos(t), y = Math.sin(t), from = base + kick * gap * 0.12;
          ctx.moveTo(w / 2 + c * from, h / 2 + y * from);
          ctx.lineTo(w / 2 + c * (from + len), h / 2 + y * (from + len));
        }
        ctx.stroke();
      }
      if (p.hole) {
        ctx.strokeStyle = cols[2]; ctx.lineWidth = Math.max(1.5, R * 0.006);
        ctx.beginPath(); ctx.arc(w / 2, h / 2, r0 * (0.72 + kick * 0.18 + a.bass * 0.08), 0, TAU); ctx.stroke();
      }
    },
  });
})();
