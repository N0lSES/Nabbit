// MilkDrop presets, played by Butterchurn (github.com/jberg/butterchurn, MIT): the classic Winamp
// visualizer's presets in WebGL. They run in a sealed frame (src/milkdrop.html: a preset's equations
// become code there, never in the app's page); this sends it the sound each frame and what to show.
// N: next preset, Shift+N or B: the one before. Presets change by themselves (every so often, or on a
// big beat) unless that's off.
(() => {
  'use strict';
  if (!window.Visualizer) return;
  const QUALITY = { low: [32, 24], normal: [48, 36], high: [64, 48], ultra: [96, 72] };
  // Every value a preset has (MilkDrop's names; Butterchurn's defaults where a preset leaves one out):
  // [key, label, kind ('r' range / 'i' whole number / 't' on-off), min, max, step]. Each preset's own
  // values fill them in; what you change is kept for that preset (localStorage 'nabbit-milkdrop-edits').
  const B = [
    ['Motion', [['zoom', 'Zoom', 'r', 0.5, 2, 0.001, 1], ['zoomexp', 'Zoom curve', 'r', 0.1, 5, 0.01, 1], ['rot', 'Rotate', 'r', -1, 1, 0.001, 0], ['cx', 'Centre x', 'r', 0, 1, 0.01, 0.5], ['cy', 'Centre y', 'r', 0, 1, 0.01, 0.5],
      ['dx', 'Move x', 'r', -1, 1, 0.001, 0], ['dy', 'Move y', 'r', -1, 1, 0.001, 0], ['sx', 'Stretch x', 'r', 0.5, 2, 0.001, 1], ['sy', 'Stretch y', 'r', 0.5, 2, 0.001, 1],
      ['warp', 'Warp', 'r', 0, 5, 0.01, 1], ['warpanimspeed', 'Warp speed', 'r', 0, 5, 0.01, 1], ['warpscale', 'Warp scale', 'r', 0.1, 10, 0.01, 1]]],
    ['Look', [['decay', 'Decay', 'r', 0.8, 1, 0.001, 0.98], ['gammaadj', 'Gamma', 'r', 0.5, 4, 0.01, 2], ['brighten', 'Brighten', 't', 0, 1, 1, 0], ['darken', 'Darken', 't', 0, 1, 1, 0],
      ['solarize', 'Solarize', 't', 0, 1, 1, 0], ['invert', 'Invert', 't', 0, 1, 1, 0], ['wrap', 'Wrap edges', 't', 0, 1, 1, 1], ['darken_center', 'Darken centre', 't', 0, 1, 1, 0], ['red_blue', 'Red/blue stereo', 't', 0, 1, 1, 0], ['fshader', 'Feedback shader', 'r', 0, 1, 0.01, 0]]],
    ['Echo', [['echo_zoom', 'Echo zoom', 'r', 0.5, 4, 0.01, 2], ['echo_alpha', 'Echo amount', 'r', 0, 1, 0.01, 0], ['echo_orient', 'Echo flip', 'i', 0, 3, 1, 0]]],
    ['Waveform', [['wave_mode', 'Mode', 'i', 0, 7, 1, 0], ['wave_a', 'Opacity', 'r', 0, 1, 0.01, 0.8], ['wave_scale', 'Size', 'r', 0, 10, 0.01, 1], ['wave_smoothing', 'Smoothing', 'r', 0, 1, 0.01, 0.75], ['wave_mystery', 'Mystery', 'r', -1, 1, 0.01, 0],
      ['wave_r', 'Red', 'r', 0, 1, 0.01, 1], ['wave_g', 'Green', 'r', 0, 1, 0.01, 1], ['wave_b', 'Blue', 'r', 0, 1, 0.01, 1], ['wave_x', 'Position x', 'r', 0, 1, 0.01, 0.5], ['wave_y', 'Position y', 'r', 0, 1, 0.01, 0.5],
      ['additivewave', 'Additive', 't', 0, 1, 1, 0], ['wave_dots', 'Dots', 't', 0, 1, 1, 0], ['wave_thick', 'Thick', 't', 0, 1, 1, 0], ['wave_brighten', 'Brighten', 't', 0, 1, 1, 1],
      ['modwavealphabyvolume', 'Opacity by volume', 't', 0, 1, 1, 0], ['modwavealphastart', 'Volume start', 'r', 0, 2, 0.01, 0.75], ['modwavealphaend', 'Volume end', 'r', 0, 2, 0.01, 0.95]]],
    ['Motion vectors', [['mv_x', 'Columns', 'i', 0, 64, 1, 12], ['mv_y', 'Rows', 'i', 0, 48, 1, 9], ['mv_dx', 'Offset x', 'r', -1, 1, 0.01, 0], ['mv_dy', 'Offset y', 'r', -1, 1, 0.01, 0], ['mv_l', 'Length', 'r', 0, 5, 0.01, 0.9],
      ['mv_r', 'Red', 'r', 0, 1, 0.01, 1], ['mv_g', 'Green', 'r', 0, 1, 0.01, 1], ['mv_b', 'Blue', 'r', 0, 1, 0.01, 1], ['mv_a', 'Opacity', 'r', 0, 1, 0.01, 1]]],
    ['Borders', [['ob_size', 'Outer size', 'r', 0, 0.5, 0.001, 0.01], ['ob_r', 'Outer red', 'r', 0, 1, 0.01, 0], ['ob_g', 'Outer green', 'r', 0, 1, 0.01, 0], ['ob_b', 'Outer blue', 'r', 0, 1, 0.01, 0], ['ob_a', 'Outer opacity', 'r', 0, 1, 0.01, 0],
      ['ib_size', 'Inner size', 'r', 0, 0.5, 0.001, 0.01], ['ib_r', 'Inner red', 'r', 0, 1, 0.01, 0.25], ['ib_g', 'Inner green', 'r', 0, 1, 0.01, 0.25], ['ib_b', 'Inner blue', 'r', 0, 1, 0.01, 0.25], ['ib_a', 'Inner opacity', 'r', 0, 1, 0.01, 0]]],
    ['Blur', [['b1n', 'Blur 1 min', 'r', 0, 1, 0.01, 0], ['b1x', 'Blur 1 max', 'r', 0, 1, 0.01, 1], ['b2n', 'Blur 2 min', 'r', 0, 1, 0.01, 0], ['b2x', 'Blur 2 max', 'r', 0, 1, 0.01, 1], ['b3n', 'Blur 3 min', 'r', 0, 1, 0.01, 0], ['b3x', 'Blur 3 max', 'r', 0, 1, 0.01, 1], ['b1ed', 'Blur 1 edge darken', 'r', 0, 1, 0.01, 0.25]]],
  ];
  const W = [['enabled', 'On', 't', 0, 1, 1, 0], ['samples', 'Samples', 'i', 2, 512, 1, 512], ['sep', 'Separation', 'i', 0, 256, 1, 0], ['scaling', 'Scale', 'r', 0, 5, 0.01, 1], ['smoothing', 'Smoothing', 'r', 0, 1, 0.01, 0.5],
    ['r', 'Red', 'r', 0, 1, 0.01, 1], ['g', 'Green', 'r', 0, 1, 0.01, 1], ['b', 'Blue', 'r', 0, 1, 0.01, 1], ['a', 'Opacity', 'r', 0, 1, 0.01, 1],
    ['spectrum', 'Spectrum', 't', 0, 1, 1, 0], ['usedots', 'Dots', 't', 0, 1, 1, 0], ['thick', 'Thick', 't', 0, 1, 1, 0], ['additive', 'Additive', 't', 0, 1, 1, 0]];
  const S = [['enabled', 'On', 't', 0, 1, 1, 0], ['sides', 'Sides', 'i', 3, 100, 1, 4], ['num_inst', 'Copies', 'i', 1, 1024, 1, 1], ['x', 'Position x', 'r', 0, 1, 0.01, 0.5], ['y', 'Position y', 'r', 0, 1, 0.01, 0.5],
    ['rad', 'Size', 'r', 0, 2, 0.01, 0.1], ['ang', 'Angle', 'r', 0, 6.283, 0.01, 0], ['additive', 'Additive', 't', 0, 1, 1, 0], ['thickoutline', 'Thick outline', 't', 0, 1, 1, 0],
    ['textured', 'Textured', 't', 0, 1, 1, 0], ['tex_zoom', 'Texture zoom', 'r', 0.01, 10, 0.01, 1], ['tex_ang', 'Texture angle', 'r', 0, 6.283, 0.01, 0],
    ['r', 'Red', 'r', 0, 1, 0.01, 1], ['g', 'Green', 'r', 0, 1, 0.01, 0], ['b', 'Blue', 'r', 0, 1, 0.01, 0], ['a', 'Opacity', 'r', 0, 1, 0.01, 1],
    ['r2', 'Edge red', 'r', 0, 1, 0.01, 0], ['g2', 'Edge green', 'r', 0, 1, 0.01, 1], ['b2', 'Edge blue', 'r', 0, 1, 0.01, 0], ['a2', 'Edge opacity', 'r', 0, 1, 0.01, 0],
    ['border_r', 'Border red', 'r', 0, 1, 0.01, 1], ['border_g', 'Border green', 'r', 0, 1, 0.01, 1], ['border_b', 'Border blue', 'r', 0, 1, 0.01, 1], ['border_a', 'Border opacity', 'r', 0, 1, 0.01, 0.1]];
  // Parameter key → where it lives in the preset: { part: 'b' | 'w' | 's', i, key, kind }.
  const WHERE = new Map();
  const VALUE_PARAMS = [];
  const add = (pk, group, [key, label, kind, min, max, step, def], where) => {
    WHERE.set(pk, { ...where, key, kind, min, max, def });
    VALUE_PARAMS.push(kind === 't' ? { key: pk, label, type: 'toggle', default: !!def, group, transient: true, folded: true, hint: key }
      : { key: pk, label, type: kind === 'i' ? 'int' : 'range', min, max, step, default: def, group, transient: true, folded: true, hint: key });
  };
  for (const [group, list] of B) for (const row of list) add(`b_${row[0]}`, `Preset · ${group}`, row, { part: 'b' });
  for (let i = 0; i < 4; i++) for (const row of W) add(`w${i}_${row[0]}`, `Preset · Custom wave ${i + 1}`, row, { part: 'w', i });
  for (let i = 0; i < 4; i++) for (const row of S) add(`s${i}_${row[0]}`, `Preset · Custom shape ${i + 1}`, row, { part: 's', i });
  const EDITS = 'nabbit-milkdrop-edits';
  let edits = {};
  try { edits = JSON.parse(localStorage.getItem(EDITS) || '{}') || {}; } catch { edits = {}; }
  const keepEdits = () => { try { localStorage.setItem(EDITS, JSON.stringify(edits)); } catch { /* not kept */ } };
  const toNum = (w, v) => (w.kind === 't' ? (v ? 1 : 0) : Number(v));
  const fromNum = (w, v) => (w.kind === 't' ? Number(v) !== 0 : Number(v));
  const toBytes = (src, out) => {
    // Butterchurn's sound: 1024 samples, 0 … 255 (128: silence), the newest at the end.
    const off = src.length - out.length;
    for (let i = 0; i < out.length; i++) { const v = src[off + i]; out[i] = v >= 1 ? 255 : v <= -1 ? 0 : (v * 128 + 128) | 0; }
    return out;
  };

  // The person: about 15 times a second, the music video's frame is looked at (PersonMask), and the
  // frame (smaller) and where the person is go to the sealed frame, which draws them in.
  function personTick(v, p) {
    const s = v.state, PM = window.PersonMask;
    if (!PM) return;
    if (!PM.ready) {
      v.readout('pSeen', PM.error && s.personFailed ? 'Didn\'t load' : 'Loading…');
      // (says which step it's on, so one that hangs is clear)
      if (s.personLoading && PM.stage && PM.stage !== s.personStage) { s.personStage = PM.stage; v.note(`Loading the person finder: ${PM.stage}…`); }
      // (once it's failed, not again until the switch is turned off and on: its message stays up)
      if (!s.personLoading && !s.personFailed) {
        s.personLoading = true;
        v.note('Loading the person finder…');
        PM.start().then(() => v.note('')).catch(() => { s.personFailed = true; v.note(`The person finder didn't load: ${PM.error}`); }).finally(() => { s.personLoading = false; });
      }
      return;
    }
    const now = performance.now();
    if (s.personBusy || now - (s.personAt || 0) < 66) return;
    const video = window.Player && window.Player.musicVideo ? window.Player.musicVideo() : null;
    if (!video) {
      if (s.personOn) { s.personOn = false; s.post({ type: 'person', off: true }); }
      v.readout('pSeen', 'No music video');
      if (!s.personHinted) { s.personHinted = true; v.note('Turn on the music video (the Video button) to put its person in.'); setTimeout(() => v.note(''), 5000); }
      return;
    }
    s.personHinted = false;
    s.personAt = now;
    let r = null;
    try { r = PM.segment(video, p.pSure); } catch (e) { console.warn('[person]', e && e.message); return; }
    if (!r) return;
    // Somebody there (with a little give, so it doesn't flicker).
    s.personSeen = s.personSeen ? r.cover >= 0.007 : r.cover >= 0.012;
    // The reading in the window (Person → Detected), a few times a second.
    if (now - (s.readAt || 0) > 250) {
      s.readAt = now;
      const pc = (x) => `${Math.round(x * 100)}%`;
      v.readout('pSeen', s.personSeen ? `${pc(r.peak)} sure · ${pc(r.cover)} of frame` : `Nobody · best ${pc(r.peak)}`);
    }
    const vw = video.videoWidth, vh = video.videoHeight, W = 512, H = Math.max(2, Math.round((W * vh) / Math.max(1, vw)));
    s.personBusy = true;
    createImageBitmap(video, { resizeWidth: W, resizeHeight: H, resizeQuality: 'low' }).then((bmp) => {
      s.personOn = true;
      s.post({ type: 'person', frame: bmp, mask: r.mask, mw: r.w, mh: r.h, show: !p.pEmpty || s.personSeen,
        opts: { mode: p.pMode, style: p.pStyle, opacity: p.pOpacity, sure: p.pSure, soft: p.pSoft } }, [bmp, r.mask.buffer]);
    }).catch(() => {}).finally(() => { s.personBusy = false; });
  }

  window.Visualizer.register({
    id: 'milkdrop',
    name: 'MilkDrop (Butterchurn)',
    description: 'MilkDrop presets, played by Butterchurn. N: next preset, B: the one before. Under "Preset ·" are every value of the preset playing: changes are kept for that preset (double-click a name: back to the preset\'s own; Reset all: the preset as it came). Its equations can still move a value each frame, as in MilkDrop.',
    context: 'dom',
    params: [
      { key: 'preset', label: 'Preset', type: 'search', options: [], default: '', group: 'Preset', keep: true },
      { key: 'blend', label: 'Blend', type: 'range', min: 0, max: 10, step: 0.1, default: 2.7, group: 'Preset', hint: 'Seconds to fade from one preset into the next' },
      { key: 'auto', label: 'Auto-change', type: 'toggle', default: true, group: 'Changing' },
      { key: 'every', label: 'Every (s)', type: 'int', min: 5, max: 300, step: 1, default: 25, group: 'Changing' },
      { key: 'onBeat', label: 'On big beats', type: 'toggle', default: true, group: 'Changing', hint: 'Waits for a strong beat once it\'s time (up to 5 s more)' },
      { key: 'shuffle', label: 'Shuffle', type: 'toggle', default: true, group: 'Changing', hint: 'Off: in order' },
      { key: 'quality', label: 'Detail', type: 'select', group: 'Picture', default: 'normal', options: [{ value: 'low', label: 'Low' }, { value: 'normal', label: 'Normal' }, { value: 'high', label: 'High' }, { value: 'ultra', label: 'Ultra' }], hint: 'The warp mesh: finer is smoother and slower' },
      { key: 'fxaa', label: 'Smooth edges', type: 'toggle', default: false, group: 'Picture' },
      // The person in the music video, cut out (src/person-mask.js) and put into the visuals.
      { key: 'person', label: 'Person from the music video', type: 'toggle', default: false, group: 'Person', hint: 'Cuts the singer (or whoever is in frame) out of the music video playing and puts them into the visuals. Turn on the music video first (the Video button)' },
      { key: 'pMode', label: 'Put them', type: 'select', default: 'feedback', group: 'Person', options: [{ value: 'feedback', label: 'Into the visuals' }, { value: 'overlay', label: 'Over the top' }, { value: 'both', label: 'Both' }], hint: 'Into the visuals: the preset warps and trails them like the rest. Over the top: clear, on top' },
      { key: 'pStyle', label: 'Look', type: 'select', default: 'video', group: 'Person', options: [{ value: 'video', label: 'As in the video' }, { value: 'neon', label: 'Neon silhouette' }, { value: 'glow', label: 'Glowing outline' }, { value: 'tint', label: 'Tinted' }] },
      { key: 'pOpacity', label: 'Strength', type: 'range', min: 0, max: 1, step: 0.01, default: 0.8, group: 'Person' },
      { key: 'pSure', label: 'How sure', type: 'range', min: 0.1, max: 0.9, step: 0.01, default: 0.45, group: 'Person', hint: 'Higher: only what is surely a person (less of the background)' },
      { key: 'pSeen', label: 'Detected', type: 'readout', group: 'Person', hint: 'Live: how sure the person finder is that someone is in the video now (its surest part), and how much of the frame passes How sure. Set How sure below the first number when someone is there, above it when nobody is' },
      { key: 'pSoft', label: 'Soft edges', type: 'range', min: 0, max: 0.4, step: 0.01, default: 0.12, group: 'Person' },
      { key: 'pEmpty', label: 'Hide when nobody\'s there', type: 'toggle', default: true, group: 'Person' },
      ...VALUE_PARAMS,
    ],
    setup(v) {
      const s = v.state;
      s.names = []; s.history = []; s.since = 0; s.ready = false; s.loaded = false;
      s.mono = new Uint8Array(1024); s.left = new Uint8Array(1024); s.right = new Uint8Array(1024);
      const f = document.createElement('iframe');
      f.className = 'vis-frame';
      f.setAttribute('sandbox', 'allow-scripts');
      f.setAttribute('aria-hidden', 'true');
      f.tabIndex = -1;
      f.src = 'milkdrop.html';
      v.el.append(f);
      s.frame = f;
      s.post = (m, t) => { try { f.contentWindow.postMessage(m, '*', t); } catch { /* gone */ } };
      s.onMsg = (e) => {
        if (e.source !== f.contentWindow) return;
        const m = e.data || {};
        if (m.type === 'ready') { s.ready = true; s.sendOpts(); s.post({ type: 'size', w: v.width, h: v.height }); s.load(); }
        else if (m.type === 'presets') {
          s.names = m.names || [];
          s.loaded = true;
          v.setOptions('preset', s.names);
          v.note('');
          const want = v.params.preset && s.names.includes(v.params.preset) ? v.params.preset : s.pickNext(true);
          s.show(want, 0);
        } else if (m.type === 'loaded') {
          // The preset's own values become each one's default (double-click: back to it), and what
          // you changed goes on top.
          if (m.name !== v.params.preset) return;
          const o = m.orig || {}, ed = edits[m.name] || {};
          const shape = {}, vals = {};
          for (const [pk, w] of WHERE) {
            const src = w.part === 'b' ? o.b : (o[w.part] || [])[w.i];
            const p = VALUE_PARAMS.find((x) => x.key === pk);
            let n = src && src[w.key] != null && Number.isFinite(Number(src[w.key])) ? Number(src[w.key]) : (p.type === 'toggle' ? (p.default ? 1 : 0) : p.default);
            const orig = fromNum(w, n);
            shape[pk] = w.kind === 't' ? { default: orig } : { default: n, min: Math.min(w.min, n), max: Math.max(w.max, n) };
            const e = w.part === 'b' ? (ed.b || {})[w.key] : ((ed[w.part] || {})[w.i] || {})[w.key];
            vals[pk] = e != null ? fromNum(w, e) : orig;
          }
          s.orig = o;
          v.redefine(shape);
          v.setMany(vals);
        } else if (m.type === 'missing') s.show(s.pickNext(true), 0);
        else if (m.type === 'error') { v.note(/createFramebuffer|getContext|webgl/i.test(m.message) ? 'MilkDrop needs WebGL 2, and this PC\'s graphics aren\'t giving it one right now. Restarting Nabbit or updating the graphics driver usually helps.' : `MilkDrop stopped: ${String(m.message).split('\n')[0]}`); console.error('[milkdrop]', m.message); }
      };
      addEventListener('message', s.onMsg);
      s.sendOpts = () => { const q = QUALITY[v.params.quality] || QUALITY.normal; s.post({ type: 'opts', opts: { meshWidth: q[0], meshHeight: q[1], fxaa: v.params.fxaa } }); };
      s.load = async () => {
        if (!window.api.milkdropLib) { v.note('MilkDrop isn’t available here.'); return; }
        v.note('Loading MilkDrop presets…');
        let r;
        try { r = await window.api.milkdropLib(); } catch (e) { r = { ok: false, error: e.message }; }
        if (!s.frame) return;
        if (!r || !r.ok) { v.note(r && r.missing ? `MilkDrop needs ${r.missing}: run npm install in Nabbit's folder (build.bat does it), then restart.` : `MilkDrop didn’t load${r && r.error ? `: ${r.error}` : ''}.`); return; }
        s.post({ type: 'lib', code: r.code });
      };
      s.pickNext = (random, back = false) => {
        const n = s.names;
        if (!n.length) return '';
        if (back) { s.history.pop(); return s.history.pop() || n[0]; }
        if (random || v.params.shuffle) {
          let k = Math.floor(Math.random() * n.length);
          if (n.length > 1 && n[k] === v.params.preset) k = (k + 1) % n.length;
          return n[k];
        }
        return n[(n.indexOf(v.params.preset) + 1) % n.length];
      };
      s.show = (name, blend = v.params.blend) => {
        if (!name) return;
        s.since = 0;
        if (s.history[s.history.length - 1] !== name) { s.history.push(name); if (s.history.length > 100) s.history.shift(); }
        if (v.params.preset !== name) v.set('preset', name);
        s.post({ type: 'preset', name, blend, edits: edits[name] || null });
      };
    },
    resize(v) { v.state.post({ type: 'size', w: v.width, h: v.height }); },
    change(v, key, value) {
      const s = v.state;
      if (key === 'preset') { if (s.loaded && s.names.includes(value)) { s.history.push(value); s.since = 0; s.post({ type: 'preset', name: value, blend: v.params.blend, edits: edits[value] || null }); } }
      else if (WHERE.has(key)) {
        // A preset value: kept for this preset (or forgotten, back at the preset's own), and sent.
        const w = WHERE.get(key), name = v.params.preset;
        if (!name) return;
        const n = toNum(w, value);
        const src = w.part === 'b' ? (s.orig && s.orig.b) : ((s.orig && s.orig[w.part]) || [])[w.i];
        const own = src && src[w.key] != null && Number.isFinite(Number(src[w.key])) ? Number(src[w.key]) : (s.orig ? w.def : null); // (left out of the preset: Butterchurn's default)
        const ed = edits[name] || (edits[name] = {});
        const bucket = w.part === 'b' ? (ed.b || (ed.b = {})) : ((ed[w.part] || (ed[w.part] = {}))[w.i] || (ed[w.part][w.i] = {}));
        if (own != null && Math.abs(own - n) < 1e-9) delete bucket[w.key]; else bucket[w.key] = n;
        // Empty ones go.
        if (w.part !== 'b' && !Object.keys(bucket).length) delete ed[w.part][w.i];
        for (const k of ['b', 'w', 's']) if (ed[k] && !Object.keys(ed[k]).length) delete ed[k];
        if (!Object.keys(ed).length) delete edits[name];
        keepEdits();
        s.post({ type: 'edit', part: w.part, i: w.i, key: w.key, value: n, edits: edits[name] || null });
      }
      else if (key === 'quality' || key === 'fxaa') s.sendOpts();
    },
    // Reset all: the preset as it came (your changes to it forgotten), the other settings at their defaults.
    reset(v) {
      const s = v.state, name = v.params.preset;
      if (name) { delete edits[name]; keepEdits(); }
      s.sendOpts();
      if (name && s.loaded) s.post({ type: 'preset', name, blend: 0, edits: null });
    },
    draw(v, a, p) {
      const s = v.state;
      if (!s.ready) return;
      // The sound (after Sensitivity), newest 1024 samples.
      s.post({ type: 'audio', mono: toBytes(a.wave, s.mono), left: toBytes(a.left, s.left), right: toBytes(a.right, s.right) });
      if (p.person) { s.personRead = ''; personTick(v, p); } else { if (s.personRead !== 'off') { s.personRead = 'off'; v.readout('pSeen', 'Off'); } s.personFailed = false; if (s.personOn) { s.personOn = false; s.post({ type: 'person', off: true }); } }
      if (!s.loaded || !p.auto || !a.playing) return;
      s.since += a.dt;
      if (s.since >= p.every && (!p.onBeat || a.beat > 0.35 || s.since >= p.every + 5)) s.show(s.pickNext(false));
    },
    key(v, e) {
      const s = v.state;
      if (!s.loaded) return false;
      if ((e.key === 'n' && !e.shiftKey) || e.key === 'ArrowRight' && e.shiftKey) { s.show(s.pickNext(false)); return true; }
      if (e.key === 'N' || e.key === 'b' || e.key === 'B') { s.show(s.pickNext(false, true)); return true; }
      return false;
    },
    dispose(v) {
      const s = v.state;
      removeEventListener('message', s.onMsg);
      if (s.frame) { s.frame.remove(); s.frame = null; }
    },
  });
})();
