// Player effects (the Effects button on the play bar): a chain of Stereo, EQ (the graphic one from
// Mastering), the Mastering preset and VST3 plugins, each on or off and in any order, applied live to
// what the player plays. Then the output limiter (limiter-dsp.js; always last, so nothing passes its
// ceiling), then the play bar's volume, last of all.
// Uses the DSP in mastering.js (window.Mastering) and the EQ editor in eq-editor.js. Plugins run in a
// separate program (vsthost/ → bin\nabbit-vsthost.exe): blocks of audio go there and come back two
// blocks later. Nothing is routed through Web Audio until an effect is first turned on, and the audio
// clock is suspended while nothing plays.
(() => {
  const M = window.Mastering;
  const $ = (id) => document.getElementById(id);
  // The player's two players (they take turns for gapless playback); `media` is the one playing.
  const mediaEls = [$('lp-video'), $('lp-video-b')].filter(Boolean);
  let media = mediaEls[0];
  const btn = $('lp-fx');
  // The small window (open.js): no plugins, and the panel stays open at the side: { vst: false, dock: true, onToggle(open) }.
  const HOST = window.NabbitFxHost || {};
  const hidden = (k) => k === 'vst' && HOST.vst === false;
  if (!M || !media || !btn) return;
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  // ---------- Settings ----------
  const NAMES = { stereo: 'Stereo', eq: 'EQ', master: 'Mastering preset', vst: 'Plugins (VST3)' };
  const HINTS = {
    stereo: 'Mid level, stereo width and pan',
    eq: 'The Mastering EQ: drag the points',
    master: 'The Audio Tools chain at its preset: Stereo → Spectral compressor → EQ → Clipper',
    vst: 'Your VST3 effects, in their own windows',
  };
  // The extra ones (fx-more.js: Tape machine, Bitcrush, MP3 crunch; and plug-ins' effects), in the chain only
  // once added: 'x:tape', or 'x:<plug-in>/<effect>'. Their settings are in fx.xp, their names (for one whose
  // plug-in isn't on) in fx.xn.
  const X = window.NabbitFxMore || { LIST: [], get: () => null, values: () => ({}), readEffect: () => null };
  const plugFx = new Map(); // '<plug-in>/<effect>' → { id, name, what, params, presets, plugin, pluginName, open(port, rate) }
  const MAX_X = 12;
  const isX = (k) => typeof k === 'string' && /^x:[\w.-]{1,64}(\/[\w-]{1,40})?$/.test(k);
  const xdef = (k) => (isX(k) ? plugFx.get(k.slice(2)) || (k.includes('/') ? null : X.get(k.slice(2))) : null);
  const nameOf = (k) => { if (!isX(k)) return NAMES[k]; const d = xdef(k); return d ? d.name : (fx.xn && fx.xn[k.slice(2)]) || k.split('/').pop().replace('x:', ''); };
  // A kept chain → its order (Nabbit's own always there), what's on, and the extras' settings.
  function readChain(o) {
    const order = [], on = {}, xp = {}, xn = {};
    for (const k of Array.isArray(o.order) ? o.order : []) if ((k in NAMES || (isX(k) && order.filter(isX).length < MAX_X)) && !order.includes(k)) order.push(k);
    for (const k of Object.keys(NAMES)) if (!order.includes(k)) order.push(k);
    for (const k of order) {
      on[k] = !!(o.on && o.on[k]);
      if (!isX(k)) continue;
      const ref = k.slice(2), v = o.xp && o.xp[ref], keep = {};
      for (const [a, b] of Object.entries(v && typeof v === 'object' ? v : {}).slice(0, 16)) if (/^[\w-]{1,40}$/.test(a) && (typeof b === 'number' ? Number.isFinite(b) : typeof b === 'string' && b.length < 80)) keep[a] = b;
      xp[ref] = keep;
      if (o.xn && typeof o.xn[ref] === 'string') xn[ref] = o.xn[ref].slice(0, 40);
    }
    return { order, on, xp, xn };
  }
  const KEY = 'nabbit.lpFx';
  function fresh() {
    const d = M.normalize(null);
    return { xp: {}, xn: {}, order: ['stereo', 'eq', 'master', 'vst'], on: { stereo: false, eq: false, master: false, vst: false }, stereo: d.stereo, eq: d.eq, plugins: [], open: null, limit: { on: false, ceiling: -1, release: 80 } };
  }
  let fx = fresh();
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s) {
      const n = M.normalize({ stereo: s.stereo, eq: s.eq });
      const { order, on, xp, xn } = readChain(s);
      const plugins = (Array.isArray(s.plugins) ? s.plugins : []).filter((p) => p && typeof p.path === 'string')
        .map((p, i) => ({ id: Number(p.id) || i + 1, path: p.path, name: String(p.name || p.path), on: p.on !== false, comp: p.comp || '', ctrl: p.ctrl || '' }));
      const lm = s.limit || {};
      const limit = { on: !!lm.on, ceiling: Math.min(0, Math.max(-12, Number(lm.ceiling) || -1)), release: Math.min(1000, Math.max(10, Number(lm.release) || 80)) };
      fx = { order, on, xp, xn, stereo: n.stereo, eq: n.eq, plugins, open: s.open || null, limit };
    }
  } catch { /* defaults */ }
  let saveTimer = 0;
  const saveNow = () => { clearTimeout(saveTimer); saveTimer = 0; try { localStorage.setItem(KEY, JSON.stringify(fx, (k, v) => (k === 'proc' || k === 'error' ? undefined : v))); } catch { /* none */ } };
  // A playlist's own effects (while one of its songs plays): yours are kept aside, and come back after.
  // Changes made meanwhile are that playlist's (overlayEdit), not yours.
  let mine = null, overlayEdit = null, overlayT = 0, presetName = '';
  const pick = (f) => JSON.parse(JSON.stringify({ order: f.order, on: f.on, xp: f.xp, xn: f.xn, stereo: f.stereo, eq: f.eq, limit: f.limit }));
  const save = () => {
    if (mine) { clearTimeout(overlayT); overlayT = setTimeout(() => { if (mine && overlayEdit) overlayEdit(pick(fx)); }, 400); return; }
    clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 250);
  };
  // Closing Nabbit doesn't lose the last few changes.
  window.addEventListener('beforeunload', () => { if (mine) Object.assign(fx, mine); if (saveTimer || mine) saveNow(); });
  const pluginsOn = () => fx.plugins.filter((p) => p.on);
  const xOn = () => fx.order.filter((k) => isX(k) && fx.on[k] && xdef(k));
  const plainOn = () => ['stereo', 'eq', 'master'].some((k) => fx.on[k]) || xOn().length > 0;
  const chainOn = () => plainOn() || (fx.on.vst && pluginsOn().length > 0);
  const onNames = () => [...fx.order.filter((k) => fx.on[k] && (k !== 'vst' || pluginsOn().length) && (!isX(k) || xdef(k))).map(nameOf), ...(fx.limit.on ? ['Output limiter'] : [])];
  const anyOn = () => chainOn() || fx.limit.on;

  // ---------- Audio ----------
  // The player's element → the chain (an AudioWorklet: mastering.js's stages, in order, on the audio
  // thread) → the analyser (the EQ's spectrum) and the output volume → speakers. With every effect off
  // the chain is taken out of the path. The worklet is built from mastering.js's source in a Blob, so it
  // loads from file:// in the app and from the web in the demo alike.
  // Samples per block sent to the plugin host: small, so plugins (and their analysers) get audio ~94 times
  // a second at 48 kHz rather than in big lumps.
  const BLOCK = 512;
  let ctx = null, src = null, node = null, out = null, analyser = null, starting = null, failed = '', limNode = null;
  let beatAn = null, beatBuf = null, beatPrev = null; // the low end, unsmoothed, for Nabbit's dancing
  let meterL = null, meterR = null, scopeL = null, scopeR = null;
  let visTap = null; // the sound before the volume, for the visualizers (src/visualizer.js)
  const SCOPE_N = 8192;
  let volume = (Number(($('lp-vol') || {}).value || 80) / 100) ** 2; // the play bar's volume (0 … 1, already curved)
  const stats = { sent: 0, back: 0, late: 0, peak: 0 }; // what's going through the plugins (shown in their section)
  const PROC = `
const M = globalThis.Mastering;
const B = ${BLOCK};
class NabbitFx extends AudioWorkletProcessor {
  constructor() {
    super();
    this.s = null; this.vst = false;
    this.eq = new M.Eq(sampleRate, 2);
    this.master = new M.Chain(sampleRate, M.normalize(null));
    // Plugins: player-core.js's HostDelay (blocks out to the host, back a few blocks later; grows when late).
    this.hd = new globalThis.PlayerCore.HostDelay(B);
    this.stAt = 0; this.xAt = 0;
    this.xi = {}; // the extra effects in use: ref → { e } (Nabbit's own) or { hd, port } (a plug-in's: its worker answers)
    this.send = (seq, L, R) => this.port.postMessage({ seq, L, R }, [L.buffer, R.buffer]);
    this.port.onmessage = (e) => {
      const m = e.data;
      if (m.fx) { this.s = m.fx; this.eq.set(m.fx.eq); if (this.vst !== !!m.vst) { this.vst = !!m.vst; this.hd.reset(); } }
      else if (m.back) this.hd.receive(m.seq, m.L, m.R);
      if (m.fx) this.extras(m.fx.x || {});
      if (m.xport) this.plug(m.xport, m.port);
      if (m.xdrop) this.drop(m.xdrop);
    };
  }
  extras(x) {
    for (const r of Object.keys(this.xi)) if (!x[r]) { if (this.xi[r].hd) this.xi[r].hd.reset(); else delete this.xi[r]; }
    for (const r of Object.keys(x)) {
      if (r.includes('/')) { const i = this.xi[r]; if (i) i.port.postMessage({ p: x[r] }); continue; }
      const d = globalThis.NabbitFxMore.get(r);
      if (!d) continue;
      if (!this.xi[r]) this.xi[r] = { e: d.make(sampleRate) };
      this.xi[r].e.set(x[r]);
    }
  }
  plug(r, port) {
    this.drop(r);
    const hd = new globalThis.PlayerCore.HostDelay(B, { startBlocks: 4 });
    const i = this.xi[r] = { hd, port, send: (seq, L, R) => port.postMessage({ seq, L, R }, [L.buffer, R.buffer]) };
    port.onmessage = (e) => {
      const m = e.data;
      if (!m || !(m.L instanceof Float32Array) || !(m.R instanceof Float32Array) || m.L.length !== B || m.R.length !== B) return;
      for (const c of [m.L, m.R]) for (let k = 0; k < B; k++) { const v = c[k]; if (!(v > -1.5 && v < 1.5)) c[k] = v >= 1.5 ? 1.5 : v <= -1.5 ? -1.5 : 0; }
      hd.receive(m.seq, m.L, m.R);
    };
    if (this.s && this.s.x && this.s.x[r]) port.postMessage({ p: this.s.x[r] });
  }
  drop(r) { const i = this.xi[r]; if (i && i.port) { i.port.onmessage = null; i.port.close(); } delete this.xi[r]; }
  extra(r, L, R, n) {
    const i = this.xi[r];
    if (!i) return;
    if (i.e) { try { i.e.process(L, R, n); } catch { delete this.xi[r]; } return; }
    i.hd.process(L, R, n, currentTime, i.send);
  }
  process(inputs, outputs) {
    const L = outputs[0][0], R = outputs[0][1] || outputs[0][0];
    const inp = inputs[0];
    if (!inp || !inp.length) { L.fill(0); R.fill(0); return true; }
    L.set(inp[0]); R.set(inp[1] || inp[0]);
    const s = this.s;
    if (!s) return true;
    const n = L.length;
    // A bad sample (NaN / infinity) would stick in the filters' memory for good: it's made silence.
    for (let i = 0; i < n; i++) { if (!(L[i] > -1e9 && L[i] < 1e9)) L[i] = 0; if (!(R[i] > -1e9 && R[i] < 1e9)) R[i] = 0; }
    for (const k of s.order) {
      if (!s.on[k]) continue;
      if (k === 'stereo') M.stereoStage(L, R, n, s.stereo);
      else if (k === 'eq') this.eq.process([L, R], n);
      else if (k === 'master') this.master.process(L, R, n);
      else if (k === 'vst' && this.vst) this.hd.process(L, R, n, currentTime, this.send);
      else if (k[1] === ':') this.extra(k.slice(2), L, R, n);
    }
    // And if the chain itself ever goes bad, it starts afresh instead of staying broken.
    if (!Number.isFinite(L[0] + L[n - 1] + R[0] + R[n - 1])) {
      L.fill(0); R.fill(0);
      this.eq = new M.Eq(sampleRate, 2); if (s.eq) this.eq.set(s.eq);
      this.master = new M.Chain(sampleRate, M.normalize(null));
      for (const r of Object.keys(this.xi)) if (this.xi[r].e) delete this.xi[r];
      this.extras(s.x || {});
    }
    // How the plug-ins' effects keep up, once a second.
    if (currentTime - this.xAt > 1) {
      this.xAt = currentTime;
      let any = null;
      for (const r of Object.keys(this.xi)) { const i = this.xi[r]; if (i.hd && s.on['x:' + r]) { (any = any || {})[r] = { ...i.hd.st, delay: i.hd.delay / sampleRate }; i.hd.st.late = 0; i.hd.st.sent = 0; } }
      if (any) this.port.postMessage({ xs: any });
    }
    if (this.vst && currentTime - this.stAt > 0.5) {
      this.stAt = currentTime;
      this.port.postMessage({ stats: { ...this.hd.st, delay: this.hd.delay / sampleRate } });
      this.hd.st.peak = 0;
    }
    return true;
  }
}
registerProcessor('nabbit-fx', NabbitFx);
// The output limiter (limiter-dsp.js), after the chain: off, the sound passes straight through.
${window.NabbitLimiter ? window.NabbitLimiter.makeLimiter.toString() : 'function makeLimiter() { return { latency: 0, set() {}, reset() {}, reduction() { return 0; }, process() {} }; }'}
class NabbitLimitNode extends AudioWorkletProcessor {
  constructor() {
    super();
    this.lim = makeLimiter(sampleRate);
    this.at = 0;
    this.port.onmessage = (e) => { if (e.data && e.data.limit) { this.lim.set(e.data.limit); this.on = !!e.data.limit.on; } };
  }
  process(inputs, outputs) {
    const L = outputs[0][0], R = outputs[0][1] || outputs[0][0];
    const inp = inputs[0];
    if (!inp || !inp.length) { L.fill(0); R.fill(0); return true; }
    L.set(inp[0]); R.set(inp[1] || inp[0]);
    this.lim.process(L, R, L.length);
    // How much it's holding the sound down, about 12 times a second (for the panel's meter).
    if (this.on && currentTime - this.at > 0.08) { this.at = currentTime; this.port.postMessage({ gr: this.lim.reduction() }); }
    return true;
  }
}
registerProcessor('nabbit-limit', NabbitLimitNode);
// DJ mode's pitch shifter, one per player (pitch.js): off, the sound passes straight through.
class NabbitPitchNode extends AudioWorkletProcessor {
  static get parameterDescriptors() { return [{ name: 'ratio', defaultValue: 1, minValue: 0.25, maxValue: 4, automationRate: 'k-rate' }]; }
  constructor() {
    super();
    // The engines (pitch.js), made when first picked; one is used at a time. Their settings (formants,
    // a chord's voices, the robot's note) apply to whichever is in use.
    this.engines = {};
    this.extra = { formantRatio: 1, voices: null, targets: null, robotHz: 130.81 };
    this.ps = this.engine('pv');
    this.port.onmessage = (e) => {
      const m = e.data || {};
      if (m.algo && self.NabbitPitch.ALGOS[m.algo]) { const next = this.engine(m.algo); if (next !== this.ps) { const was = this.ps.on; this.ps.setOn(false); this.ps = next; this.ps.setOn(was); } }
      if (m.extra) { Object.assign(this.extra, m.extra); this.apply(); }
      if ('on' in m) this.ps.setOn(m.on);
    };
  }
  engine(a) { if (!this.engines[a]) { this.engines[a] = self.NabbitPitch.makeEngine(a, 2, sampleRate); } const e = this.engines[a]; this.ps = this.ps || e; this.apply(e); return e; }
  apply(e = this.ps) { if (!e) return; e.formantRatio = this.extra.formantRatio; if ('voices' in e) e.voices = this.extra.voices; if ('targets' in e) e.targets = this.extra.targets; if ('robotHz' in e) e.robotHz = this.extra.robotHz; }
  process(inputs, outputs, params) {
    const inp = inputs[0], out = outputs[0];
    if (!inp || !inp.length) { for (const o of out) o.fill(0); return true; }
    this.ps.ratio = params.ratio[0];
    // An engine that fails is replaced by a fresh one (silence for this block), never left dead.
    try { this.ps.process(inp, out); } catch (err) {
      for (const o of out) o.fill(0);
      const name = Object.keys(this.engines).find((k) => this.engines[k] === this.ps) || 'pv', was = this.ps.on;
      delete this.engines[name];
      this.ps = this.engine(name);
      this.ps.setOn(was);
      this.port.postMessage({ error: String(err && err.message || err) });
    }
    for (const o of out) for (let i = 0; i < o.length; i++) if (!(o[i] > -1e9 && o[i] < 1e9)) { o[i] = 0; this.ps.reset(); }
    return true;
  }
}
registerProcessor('nabbit-pitch', NabbitPitchNode);
// The time shaper, one per player (pitch.js): half-time / tripletize live; off, straight through.
class NabbitTimeNode extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ts = new self.NabbitPitch.TimeShaper(2, sampleRate);
    this.port.onmessage = (e) => {
      const m = e.data || {};
      if (m.reset) this.ts.reset();
      if (m.grid) { delete this.ts.grid.from; delete this.ts.grid.once; Object.assign(this.ts.grid, m.grid); }
      if ('shape' in m) this.ts.setShape(m.shape || null);
      if (m.clock) { this.ts.setClock(m.clock.song, m.clock.frame, m.clock.rate); if (this.sl) this.sl.setClock(m.clock.song, m.clock.frame, m.clock.rate, m.clock.playing); }
      // Live slice stretch / slice map: the song's audio (once), then its slices; null for off.
      if (m.pcm) { if (!this.sl) this.sl = new self.NabbitPitch.Slicer(sampleRate); this.sl.setPcm(m.pcm); }
      if (m.slices && this.sl) this.sl.setSlices(m.slices.cuts, m.slices.mode);
      if ('slices' in m) this.slOn = !!m.slices;
      if (m.drop) { this.sl = null; this.slOn = false; }
    };
  }
  process(inputs, outputs) {
    const inp = inputs[0], out = outputs[0];
    // Slicing: its own copy of the song, played on the player's clock (what comes in isn't used), then
    // the time shaper on that when it's on (DJ mode's transition effects).
    if (this.slOn && this.sl) {
      const N = out[0].length;
      if (!this.tmp || this.tmp[0].length !== N) this.tmp = [new Float32Array(N), new Float32Array(N)];
      try {
        this.sl.process(inp, this.tmp, currentFrame);
        try { this.ts.process(this.tmp, out, currentFrame); } catch { for (let c = 0; c < out.length; c++) out[c].set(this.tmp[c] || this.tmp[0]); }
      } catch (err) { for (const o of out) o.fill(0); const pcm = this.sl.pcm, { cuts, mode, clock } = this.sl; this.sl = new self.NabbitPitch.Slicer(sampleRate); this.sl.setPcm(pcm); this.sl.setSlices(cuts.slice(1), mode); this.sl.setClock(clock.song, clock.frame, clock.rate, clock.playing); }
      return true;
    }
    if (!inp || !inp.length) { for (const o of out) o.fill(0); return true; }
    try { this.ts.process(inp, out, currentFrame); } catch (err) { // off: the sound straight through (still kept, for when it's turned on)
      for (let c = 0; c < out.length; c++) out[c].set(inp[c] || inp[0]);
      const { shape, grid } = this.ts;
      this.ts = new self.NabbitPitch.TimeShaper(2, sampleRate); Object.assign(this.ts.grid, grid); this.ts.setShape(shape);
    }
    return true;
  }
}
registerProcessor('nabbit-time', NabbitTimeNode);
`;
  function ensureAudio() {
    if (ctx || starting) return starting;
    starting = (async () => {
      try {
        const code = await window.api.fxSource();
        // Settings → Streaming → Audio buffer (lite.js): small pieces (visualizers move every frame) to
        // big ones (no crackles when the PC is busy).
        const c = new AudioContext({ latencyHint: window.NabbitLite ? window.NabbitLite.latencyHint : 'balanced' });
        const url = URL.createObjectURL(new Blob([`globalThis.self = globalThis;\n${code}\n${PROC}`], { type: 'text/javascript' }));
        await c.audioWorklet.addModule(url);
        URL.revokeObjectURL(url);
        node = new AudioWorkletNode(c, 'nabbit-fx', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit', channelInterpretation: 'speakers' });
        node.port.onmessage = onWorklet;
        limNode = new AudioWorkletNode(c, 'nabbit-limit', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit', channelInterpretation: 'speakers' });
        limNode.port.onmessage = (e) => { if (e.data && typeof e.data.gr === 'number') showGr(e.data.gr); };
        limNode.port.postMessage({ limit: fx.limit });
        // Both players feed the chain (only the one playing makes a sound).
        src = c.createGain();
        // Each with its own level, for DJ mode's crossfades.
        // player → its pitch shifter (DJ key shifts; off: straight through) → its level → the chain.
        for (const m of mediaEls) {
          const g = c.createGain();
          let ps = null;
          try { ps = new AudioWorkletNode(c, 'nabbit-pitch', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit', channelInterpretation: 'speakers' }); } catch { ps = null; }
          const s0 = c.createMediaElementSource(m);
          // player → its time shaper (off: straight through) → its pitch shifter → its level → the chain.
          let tn = null;
          try { tn = new AudioWorkletNode(c, 'nabbit-time', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit', channelInterpretation: 'speakers' }); } catch { tn = null; }
          if (tn) { elTime.set(m, { node: tn, on: false }); s0.connect(tn); }
          const head = tn || s0;
          if (ps) { head.connect(ps); ps.connect(g); elPitch.set(m, { node: ps, on: false, algo: pitchAlgo, own: null }); ps.port.postMessage({ algo: pitchAlgo, extra: pitchExtra }); } else head.connect(g);
          // … → its ReplayGain level (Settings → Player: Even out loudness) → the chain.
          const rg = c.createGain();
          rg.gain.value = 10 ** ((rgWant.get(m) || 0) / 20);
          g.connect(rg);
          rg.connect(src);
          elRg.set(m, rg);
          elGain.set(m, g);
        }
        out = c.createGain();
        out.gain.value = volume;
        limNode.connect(out); // the chain → the limiter → the volume
        analyser = c.createAnalyser();
        analyser.fftSize = 8192;
        analyser.smoothingTimeConstant = 0.75;
        beatAn = c.createAnalyser();
        beatAn.fftSize = 2048;
        beatAn.smoothingTimeConstant = 0;
        visTap = c.createGain();
        out.connect(c.destination);
        // The output, after the volume, left and right: the volume meter and the oscilloscope.
        const split = c.createChannelSplitter(2);
        out.connect(split);
        meterL = c.createAnalyser(); meterR = c.createAnalyser();
        meterL.fftSize = meterR.fftSize = 2048;
        split.connect(meterL, 0);
        split.connect(meterR, 1);
        // The oscilloscope's own (longer: room for a whole bass cycle and then some).
        scopeL = c.createAnalyser(); scopeR = c.createAnalyser();
        scopeL.fftSize = scopeR.fftSize = SCOPE_N;
        split.connect(scopeL, 0);
        split.connect(scopeR, 1);

        ctx = c;
        c.addEventListener('statechange', () => { if (c.state === 'running') drawOutput(); });
        for (const m of mediaEls) m.volume = 1; // the volume now comes last, after the effects
        routed = null;
        route();
        tell();
        sync();
        // Your files now play through the local stream server (Web Audio gets silence from file:// audio).
        if (window.PlayerMedia) window.PlayerMedia.reroute();
        if (fx.on.vst && pluginsOn().length) startHost();
      } catch (e) {
        failed = `Effects couldn't start: ${e.message || e}`;
        paintIfOpen();
      } finally { starting = null; }
    })();
    return starting;
  }
  const elGain = new Map(); // player → its level (DJ mode's crossfades)
  const elRg = new Map(); // player → its ReplayGain level
  const rgWant = new Map(); // player → the ReplayGain wanted (dB), kept until the sound graph is up
  const elPitch = new Map(); // player → { node, on } (DJ mode's key shifts)
  const elTime = new Map(); // player → { node, on } (the time shaper)
  // The time shaper follows the song: its time, the audio clock's frame then, and the playback rate.
  function timeClock(el, reset = false) {
    const t = elTime.get(el);
    if (!t || !ctx || !(t.on || t.slOn)) return;
    t.node.port.postMessage({ reset, clock: { song: el.currentTime, frame: Math.round(ctx.currentTime * ctx.sampleRate), rate: el.playbackRate || 1, playing: !el.paused && !el.ended } });
  }
  for (const m of mediaEls) {
    for (const ev of ['play', 'playing', 'ratechange', 'timeupdate', 'pause', 'ended', 'waiting']) m.addEventListener(ev, () => timeClock(m));
    for (const ev of ['seeked', 'loadeddata']) m.addEventListener(ev, () => timeClock(m, true));
  }
  const ALGO_LATENCY = { pv: 2048, wsola: 4096, pro: 4096, mono: 4096, resynth: 2048, chord: 4096 };
  let pitchAlgo = 'pv';
  try { const a = localStorage.getItem('nabbit.pitchAlgo'); if (ALGO_LATENCY[a]) pitchAlgo = a; } catch { /* default */ }
  // A player's engine: its own (DJ mode / Speed: useAlgo) or Audio Tools' (pitchAlgo).
  const algoOf = (p) => (p && p.own) || pitchAlgo;
  const NEUTRAL = { formantRatio: 1, voices: null, targets: null, robotHz: 130.81 };
  // Switches a player's engine: with a short dip when it can be heard.
  function switchAlgo(el, p, a) {
    if (p.algo === a) return;
    p.algo = a;
    const g = elGain.get(el);
    if (!p.on || !g || !ctx || el.paused) { p.node.port.postMessage({ algo: a }); return; }
    const t = ctx.currentTime, level = p.dipping ? p.level : g.gain.value;
    g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value, t); g.gain.linearRampToValueAtTime(0, t + 0.025);
    setTimeout(() => { p.node.port.postMessage({ algo: a }); const t2 = ctx.currentTime; g.gain.cancelScheduledValues(t2); g.gain.setValueAtTime(0, t2); g.gain.linearRampToValueAtTime(level, t2 + 0.04); }, 35);
  }
  let pitchExtra = { formantRatio: 1, voices: null, targets: null, robotHz: 130.81 };
  // Through the chain when any effect is on; straight to the volume when none is.
  let routed = null;
  function route() {
    if (!ctx) return;
    vidRoute();
    const on = chainOn();
    if (on === routed) return;
    routed = on;
    try { src.disconnect(); } catch { /* not connected */ }
    try { node.disconnect(); } catch { /* not connected */ }
    const last = chainOn() ? node : src;
    if (last === node) src.connect(node);
    last.connect(limNode || out);
    last.connect(analyser);
    if (beatAn) last.connect(beatAn);
    if (visTap) last.connect(visTap);
  }
  // ---- Plug-ins' effects ----
  // Each runs in its plug-in's own worker (nothing of Nabbit's in reach): blocks of sound go there and back
  // on a line of their own between the audio thread and the worker. One that can't keep up, or throws, is
  // turned off; the song just plays without it.
  const ports = new WeakMap(); // a chain → the plug-in effects it has a line to
  const xDelay = new WeakMap(); // a chain → { ref: seconds }
  const slow = new Map(); // ref → seconds it's been too slow
  const xParams = () => Object.fromEntries(xOn().map((k) => [k.slice(2), X.values(xdef(k).params, fx.xp[k.slice(2)])]));
  function openPorts(nd) {
    if (!ports.has(nd)) ports.set(nd, new Set());
    const have = ports.get(nd);
    for (const k of xOn()) {
      const ref = k.slice(2), d = plugFx.get(ref);
      if (!d || have.has(ref)) continue;
      const ch = new MessageChannel();
      have.add(ref);
      d.open(ch.port1, ctx.sampleRate);
      nd.port.postMessage({ xport: ref, port: ch.port2 }, [ch.port2]);
    }
  }
  const chains = () => [node, ...[...vids.values()].map((v) => v.node)].filter(Boolean);
  function xStats(nd, xs) {
    xDelay.set(nd, Object.fromEntries(Object.entries(xs).map(([r, v]) => [r, v.delay])));
    for (const [r, v] of Object.entries(xs)) {
      const bad = v.sent > 20 && v.late > v.sent * 0.25;
      slow.set(r, bad ? (slow.get(r) || 0) + 1 : 0);
      if (slow.get(r) >= 4) plugFail(r, 'was too slow and made the music crackle');
    }
  }
  function plugFail(ref, why) {
    const d = plugFx.get(ref);
    if (!d || !fx.on[`x:${ref}`]) return;
    slow.delete(ref);
    fx.on[`x:${ref}`] = false;
    d.trouble = why;
    changed(); paintIfOpen();
    if (window.Player && window.Player.toast) window.Player.toast(`${d.name} is off: it ${why}.`);
    if (d.onTrouble) d.onTrouble(why);
  }
  // How late the extras make the sound (seconds).
  function xLate(nd) {
    let t = 0;
    for (const k of xOn()) { const d = xdef(k), r = k.slice(2); t += plugFx.has(r) ? (xDelay.get(nd) || {})[r] || (4 * BLOCK) / ctx.sampleRate : d.latency(ctx.sampleRate) / ctx.sampleRate; }
    return t;
  }
  // The settings, to the worklet.
  function tell() {
    if (limNode) limNode.port.postMessage({ limit: fx.limit });
    vidTell();
    if (!node) return;
    openPorts(node);
    node.port.postMessage({ fx: { order: fx.order, on: fx.on, stereo: fx.stereo, eq: fx.eq, x: xParams() }, vst: vstLive() && !vstOwner });
  }
  // The play bar's volume (player-mode.js calls this): true when it's applied here, after the effects.
  window.PlayerFx = {
    /** A plug-in's effect (extensions-ui.js), there to be added: def (fx-more.js readEffect) + { open(port, rate) }. */
    addPluginEffect(plugin, pluginName, def, open, onTrouble) {
      const ref = `${plugin}/${def.id}`;
      this.dropPluginEffect(ref);
      plugFx.set(ref, { ...def, plugin, pluginName, open, onTrouble, trouble: '' });
      if (fx.order.includes(`x:${ref}`)) fx.xn[ref] = def.name;
      changed(true); paintIfOpen();
      return ref;
    },
    /** Its plug-in stopped: kept in the chain, silent, until it's on again. */
    dropPluginEffect(ref) {
      if (!plugFx.delete(ref)) return;
      for (const nd of chains()) { const p = ports.get(nd); if (p && p.delete(ref)) nd.port.postMessage({ xdrop: ref }); }
      changed(true); paintIfOpen();
    },
    effectTrouble: (ref) => (plugFx.get(ref) || {}).trouble || '',
    effectFailed: (ref, why) => plugFail(ref, why),
    /** Puts an effect in the chain (at its end), on and open. */
    addEffect(ref) { return addX(ref); },
    inChain: (ref) => fx.order.includes(`x:${ref}`),
    // A video element's sound through the effects: → { on(bool), volume(0 … 1), get on, summary() },
    // or null when Web Audio can't start. The element's own volume is left at 1 (its volume is here).
    async video(el) {
      if (vids.has(el)) return vids.get(el).api;
      await ensureAudio();
      if (!ctx) return null;
      if (vids.has(el)) return vids.get(el).api;
      const opts = { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit', channelInterpretation: 'speakers' };
      const v = { src: ctx.createMediaElementSource(el), node: new AudioWorkletNode(ctx, 'nabbit-fx', opts), lim: new AudioWorkletNode(ctx, 'nabbit-limit', opts), out: ctx.createGain(), on: false, routedAs: null, el, fns: new Set(), pdelay: 0, ps: null, semi: 0, psOn: false, psT: 0 };
      v.out.connect(ctx.destination);
      v.notify = () => { for (const f of v.fns) { try { f(); } catch { /* theirs */ } } };
      v.node.port.onmessage = (e) => {
        const m = e.data;
        if (m.xs) { const was = v.on ? xLate(v.node) : 0; xStats(v.node, m.xs); if (v.on && Math.abs(xLate(v.node) - was) > 0.005) v.notify(); return; }
        if (m.stats) {
          if (vstOwner !== v) return;
          Object.assign(stats, m.stats);
          // (the plugins' delay grew: the picture can wait for it)
          if (Math.abs((m.stats.delay || 0) - v.pdelay) > 0.005) { v.pdelay = m.stats.delay || 0; v.notify(); }
          return;
        }
        toHost(m, v.node);
      };
      v.api = {
        on(b) { v.on = !!b; vidRoute(); sync(); v.notify(); },
        get isOn() { return v.on; },
        volume(g) { v.out.gain.setTargetAtTime(Math.max(0, Math.min(1, g)), ctx.currentTime, 0.015); }, // (as the element's own volume would)
        // The pitch alone, in semitones (0: as it is): its own shifter, before the effects, on or off.
        pitch(semi) {
          v.semi = Math.max(-12, Math.min(12, Number(semi) || 0));
          clearTimeout(v.psT);
          if (v.semi && !v.ps) { try { v.ps = new AudioWorkletNode(ctx, 'nabbit-pitch', opts); v.ps.port.postMessage({ algo: 'pv' }); } catch { return false; } }
          if (!v.ps) return true;
          v.ps.parameters.get('ratio').value = 2 ** (v.semi / 12);
          const set = (b) => { if (v.psOn === b) return; v.psOn = b; v.ps.port.postMessage({ on: b }); vidRoute(); v.notify(); };
          // (out of the way again only when it's been at 0 for a moment: not while the slider crosses it)
          if (v.semi) set(true); else v.psT = setTimeout(() => set(false), 1500);
          return true;
        },
        summary: vidSummary,
        // How late the effects make the sound (s), for the picture to wait for it: the Mastering preset
        // (2048 samples) and the plugins, when this video has them, or will once it plays (the music
        // isn't playing).
        delay() {
          const p = v.psOn ? ALGO_LATENCY.pv / ctx.sampleRate : 0;
          if (!v.on) return p;
          let d = p + (fx.on.master ? 2048 / ctx.sampleRate : 0) + xLate(v.node);
          if (vstLive() && (vstOwner === v || (!vstOwner && !playingNow()))) d += v.pdelay || (6 * BLOCK) / ctx.sampleRate;
          return d;
        },
        /** fn() when delay() or the summary may have changed. → a function that stops it. */
        onChange(fn) { v.fns.add(fn); return () => v.fns.delete(fn); },
      };
      vids.set(el, v);
      for (const ev of ['play', 'playing', 'pause', 'ended']) el.addEventListener(ev, sync);
      vidTell();
      vidRoute();
      sync();
      return v.api;
    },
    /** The effects panel, opened by something else (the video player's settings): beside anchor; onClose after. */
    openPanel(anchor, onClose = null) {
      panelAnchor = anchor || null;
      onPanelClose = onClose;
      // (in full screen only what's inside the full-screen element shows)
      const host = document.fullscreenElement || document.body;
      if (pop.parentNode !== host) host.append(pop);
      toggle(true);
    },
    closePanel() { toggle(false); },
    /** The effects as they are (for a playlist to keep: its own). */
    snapshot: () => pick(fx),
    /** A playlist's effects on (onEdit(snapshot): changed meanwhile), or yours back (null). */
    usePreset(snap, onEdit = null, name = '') {
      if (snap) {
        if (!mine) mine = pick(fx);
        const n = M.normalize({ stereo: snap.stereo, eq: snap.eq });
        const { order, on, xp, xn } = readChain({ ...snap, order: Array.isArray(snap.order) ? snap.order : Object.keys(NAMES) });
        const lm = snap.limit || {};
        Object.assign(fx, { order, on, xp, xn, stereo: n.stereo, eq: n.eq, limit: { on: !!lm.on, ceiling: Math.min(0, Math.max(-12, Number(lm.ceiling) || -1)), release: Math.min(1000, Math.max(10, Number(lm.release) || 80)) } });
        overlayEdit = onEdit; presetName = name;
      } else {
        if (!mine) return;
        Object.assign(fx, mine);
        mine = null; overlayEdit = null;
      }
      changed();
      if (!pop.classList.contains('hidden')) paint();
      btn.classList.toggle('preset', !!mine);
    },
    /** Whether a playlist's effects are on now. */
    get usingPreset() { return !!mine; },
    // How much the low end (the kick, ~40–160 Hz) rose since last asked: ≥ 0, about 0..1 for a hit;
    // null with no sound graph or nothing playing. Before the volume, so it doesn't follow the bar.
    pulse() {
      if (!beatAn || !playingNow() || ctx.state !== 'running') return null;
      if (!beatBuf) { beatBuf = new Uint8Array(beatAn.frequencyBinCount); beatPrev = new Float32Array(16); }
      beatAn.getByteFrequencyData(beatBuf);
      const hz = ctx.sampleRate / beatAn.fftSize, a = Math.max(1, Math.floor(40 / hz)), b = Math.min(15, Math.ceil(160 / hz));
      let f = 0;
      for (let k = a; k <= b; k++) { const v = beatBuf[k] / 255; f += Math.max(0, v - beatPrev[k]); beatPrev[k] = v; }
      return f / (b - a + 1);
    },
    // How full the sound is right now, 0 … 1 (the spectrum's average up to ~8 kHz, before the volume);
    // null with no sound graph or nothing playing. Doesn't disturb pulse() (Nabbit's dancing).
    energy() {
      if (!beatAn || !playingNow() || ctx.state !== 'running') return null;
      if (!this._eBuf) this._eBuf = new Uint8Array(beatAn.frequencyBinCount);
      beatAn.getByteFrequencyData(this._eBuf);
      const top = Math.min(this._eBuf.length, Math.ceil(8000 / (ctx.sampleRate / beatAn.fftSize)));
      let sum = 0;
      for (let k = 1; k < top; k++) sum += this._eBuf[k];
      return sum / (top - 1) / 255;
    },
    /** How loud the song is right now (RMS, 0 … ~0.7: linear, before the volume), or null when nothing plays. */
    rms() {
      if (!beatAn || !playingNow() || ctx.state !== 'running') return null;
      if (!this._rBuf) this._rBuf = new Float32Array(beatAn.fftSize);
      beatAn.getFloatTimeDomainData(this._rBuf);
      let e = 0;
      for (let i = 0; i < this._rBuf.length; i++) e += this._rBuf[i] * this._rBuf[i];
      return Math.sqrt(e / this._rBuf.length);
    },
    /** The sound as it leaves the effects, before the volume (for the visualizers to listen to): { ctx, node }, or null. */
    get tap() { return ctx && visTap ? { ctx, node: visTap } : null; },
    /** Whether a song is playing now. */
    get playing() { return playingNow(); },
    /** The chain's way in, for another sound to play through it (effects, volume, meters): { ctx, node }, or null. */
    get input() { return ctx && src ? { ctx, node: src } : null; },
    /** Another sound (the vinyl) starting (true) or stopping (false) through the chain. */
    external(on) { ext = Math.max(0, ext + (on ? 1 : -1)); sync(); if (on) drawOutput(); },
    // The spectrum in 16 bands, low to high (40 Hz – 16 kHz, log-spaced), 0 … 1 each; null with no
    // sound graph or nothing playing. For OpenRGB's Spectrum effect (lights-sync.js).
    bands() {
      if (!beatAn || !playingNow() || ctx.state !== 'running') return null;
      if (!this._bBuf) this._bBuf = new Uint8Array(beatAn.frequencyBinCount);
      beatAn.getByteFrequencyData(this._bBuf);
      const hz = ctx.sampleRate / beatAn.fftSize, out = new Array(16);
      for (let i = 0; i < 16; i++) {
        const f0 = 40 * 400 ** (i / 16), f1 = 40 * 400 ** ((i + 1) / 16);
        const a = Math.max(1, Math.floor(f0 / hz)), b = Math.max(a, Math.min(this._bBuf.length - 1, Math.floor(f1 / hz)));
        let m = 0;
        for (let k = a; k <= b; k++) if (this._bBuf[k] > m) m = this._bBuf[k];
        out[i] = Math.max(0, (m / 255 - 0.25) / 0.75); // the floor's hiss left out
      }
      return out;
    },
    // ReplayGain: a player's gain in dB (null or 0: none). Starts the sound graph when needed (a song
    // raised needs more than the player's own volume can do); glides there in a moment.
    replayGain(el, dB) {
      const v = Number.isFinite(dB) ? dB : 0;
      rgWant.set(el, v);
      const g = elRg.get(el);
      if (!g) { if (v !== 0) ensureAudio(); return; }
      g.gain.setTargetAtTime(10 ** (v / 20), ctx.currentTime, 0.08);
    },
    output(g) {
      volume = g;
      if (!out) return false;
      out.gain.setTargetAtTime(g, ctx.currentTime, 0.015);
      return true;
    },
    // DJ mode: a player's level now (level) or along an equal-power curve over secs (fade: 'in' / 'out').
    // The curve runs on the audio clock, so it holds still while paused. false when there's no graph.
    level(el, v) {
      const g = elGain.get(el);
      if (!g) return false;
      g.gain.cancelScheduledValues(0);
      g.gain.value = v;
      return true;
    },
    // DJ mode's pitch shifter on a player: ratio (2^(semitones / 12)) turns it on, null off. Turn it on or off
    // only while that player is silent (its delay appears or goes). false when there isn't one.
    // dip: it can be heard: a 25 ms fade down, the switch, and back up (its delay comes or goes in the gap).
    pitch(el, ratio, { dip = false } = {}) {
      const p = elPitch.get(el);
      if (!p || !ctx) return false;
      const on = ratio != null && ratio > 0;
      if (on) p.node.parameters.get('ratio').setValueAtTime(Math.max(0.25, Math.min(4, ratio)), ctx.currentTime);
      if (on === p.on) return true;
      p.on = on;
      const g = elGain.get(el);
      if (!dip || !g) { p.node.port.postMessage({ on }); return true; }
      // The level to come back to: taken before the first dip (switching again mid-dip mustn't take
      // the dipped level as the real one).
      const t = ctx.currentTime;
      if (!p.dipping) p.level = g.gain.value;
      p.dipping = true;
      const level = p.level;
      g.gain.cancelScheduledValues(t);
      g.gain.setValueAtTime(g.gain.value, t);
      g.gain.linearRampToValueAtTime(0, t + 0.025);
      clearTimeout(p.dipTimer);
      p.dipTimer = setTimeout(() => {
        p.node.port.postMessage({ on: p.on });
        const t2 = ctx.currentTime;
        g.gain.cancelScheduledValues(t2);
        g.gain.setValueAtTime(0, t2);
        g.gain.linearRampToValueAtTime(level, t2 + 0.04);
        setTimeout(() => { p.dipping = false; }, 50);
      }, 35);
      return true;
    },
    pitchOn: (el) => !!(elPitch.get(el) && elPitch.get(el).on),
    canPitch: () => elPitch.size > 0 && !!ctx,
    // Seconds a player's sound comes out later while its shifter is on (2048 samples).
    pitchLatency: (el) => (ctx && elPitch.get(el) && elPitch.get(el).on ? (ALGO_LATENCY[algoOf(elPitch.get(el))] || 2048) / ctx.sampleRate : 0),
    // A player's own engine (DJ mode's key shifts, Speed with Key lock), with plain settings (no formant
    // move, no chord) but for x's ({ targets, robotHz }: the song's key, for Chord and Resynth); null: back
    // to Audio Tools' engine and settings.
    useAlgo(el, a, x = null) {
      const p = elPitch.get(el);
      if (!p || !ctx) return false;
      const own = a && ALGO_LATENCY[a] ? a : null;
      const xk = own && x ? JSON.stringify(x) : '';
      if (own === p.own && xk === (p.xk || '')) return true;
      p.own = own; p.xk = xk;
      p.node.port.postMessage({ extra: own ? { ...NEUTRAL, ...x } : pitchExtra });
      switchAlgo(el, p, algoOf(p));
      return true;
    },
    // The pitch shifter's engine for every player: 'pv' (phase vocoder: smooth, best on full mixes) or
    // 'wsola' (time-domain: punchy, best on vocals and drums). Kept for next time. A player that's
    // shifting dips for a moment while it changes over (the delay changes too).
    get pitchAlgo() { return pitchAlgo; },
    // The metronome (Audio Tools' beat grid): a click at audio-clock time `when`, after the effects and
    // at the play bar's volume, so it lines up with what's heard. accent: the first beat of a bar.
    get now() { return ctx && ctx.state === 'running' ? ctx.currentTime : null; },
    clickAt(when, accent = false) {
      if (!ctx || !out) return false;
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine';
      o.frequency.value = accent ? 1760 : 1320;
      g.gain.setValueAtTime(0, when);
      g.gain.linearRampToValueAtTime(accent ? 0.55 : 0.32, when + 0.001);
      g.gain.exponentialRampToValueAtTime(0.0005, when + 0.05);
      o.connect(g); g.connect(out);
      o.start(when); o.stop(when + 0.06);
      return true;
    },
    // The time shaper on a player: { shape: { points, curves, cycle, steps }, bpm, offset, from?, once? }, or null for
    // off. false when there isn't one.
    timeShape(el, o) {
      const t = elTime.get(el);
      if (!t || !ctx) return false;
      const on = !!(o && o.shape && o.bpm > 0);
      if (!on && !t.on) return true;
      const key = on ? JSON.stringify(o) : '';
      if (key === t.key) return true;
      t.key = key;
      t.on = on;
      // from (song s): starts there (the cycles counted from it); once: one cycle, then silence.
      t.node.port.postMessage(on ? { grid: { bpm: o.bpm, offset: o.offset || 0, ...(o.from != null ? { from: o.from, once: !!o.once } : {}) }, shape: o.shape } : { shape: null });
      if (on) timeClock(el);
      return true;
    },
    // Live slice stretch / slice map on a player: { key (the song), pcm (interleaved stereo f32 at
    // sampleRate), cuts (samples), mode: 'map' | 'stretch' }, or null for off. false when it can't.
    slices(el, o) {
      const t = elTime.get(el);
      if (!t || !ctx) return false;
      if (!o || !o.pcm) {
        if (t.slOn) { t.slOn = false; t.slKey = ''; t.node.port.postMessage({ slices: null }); }
        return true;
      }
      if (t.pcmKey !== o.key) {
        // The other player lets go of its copy (only one song is sliced at a time).
        for (const [m, u] of elTime) if (m !== el && u.pcmKey) { u.pcmKey = ''; u.slOn = false; u.slKey = ''; u.node.port.postMessage({ drop: true }); }
        t.pcmKey = o.key; t.node.port.postMessage({ pcm: o.pcm });
      }
      const sk = `${o.key}|${o.mode}|${o.cuts.length}|${o.cuts[0]}|${o.cuts[o.cuts.length - 1]}`;
      if (sk !== t.slKey || !t.slOn) { t.slKey = sk; t.slOn = true; t.node.port.postMessage({ slices: { cuts: o.cuts, mode: o.mode } }); }
      timeClock(el);
      return true;
    },
    get sampleRate() { return ctx ? ctx.sampleRate : 0; },
    // The engines' other settings: formantRatio (Pro, Mono, Resynth, Chord), targets (Chord: the notes
    // held, in Hz; null for none), robotHz (Resynth's note).
    pitchExtra(x) { Object.assign(pitchExtra, x || {}); for (const p of elPitch.values()) if (!p.own) p.node.port.postMessage({ extra: pitchExtra }); },
    setPitchAlgo(a) {
      if (!ALGO_LATENCY[a] || a === pitchAlgo) return;
      pitchAlgo = a;
      try { localStorage.setItem('nabbit.pitchAlgo', a); } catch { /* not kept */ }
      for (const [el, p] of elPitch) if (!p.own) switchAlgo(el, p, a);
    },
    // delay (s): held where it is until then (a transition effect plays out at full level first).
    fade(el, dir, secs, delay = 0) {
      const g = elGain.get(el);
      if (!g || !ctx) return false;
      const n = 64, curve = new Float32Array(n);
      for (let i = 0; i < n; i++) { const x = i / (n - 1), a = (x * Math.PI) / 2; curve[i] = dir === 'in' ? Math.sin(a) : Math.cos(a); }
      g.gain.cancelScheduledValues(0);
      if (delay > 0) g.gain.setValueAtTime(dir === 'in' ? 0 : 1, ctx.currentTime);
      g.gain.setValueCurveAtTime(curve, ctx.currentTime + 0.005 + Math.max(0, delay), Math.max(0.05, secs));
      return true;
    },
    // Whether the player should play your files through the stream server (the effects are set up).
    routed: () => !!ctx,
    // Resolves once the effects are set up (so a song loaded now goes the right way from the start).
    ready: () => Promise.resolve(ensureAudio()).catch(() => {}),
    // The player switched to the other player (gapless).
    setActive(el) { if (mediaEls.includes(el)) { media = el; if (ctx) el.volume = 1; sync(); drawOutput(); } },
    // How far behind the player's clock the sound is (seconds): the processing buffer, the spectral
    // compressor's window (Mastering preset) and the plugins' delay. Lyrics and synced videos wait for it.
    delay() {
      if (!ctx || !routed) return 0;
      let d = ctx.baseLatency || 0;
      const on = (k) => fx.on[k];
      if (on('master')) d += 2048 / ctx.sampleRate;
      d += xLate(node);
      if (on('vst') && vstLive() && !vstOwner) d += stats.delay || (6 * BLOCK) / ctx.sampleRate;
      return d;
    },
  };
  // Something else playing through the chain (the vinyl's scratch sound: vinyl.js) counts as playing:
  // the clock runs, and the meters, scope and visualizers keep moving.
  let ext = 0;
  function playingNow() { return !media.paused || ext > 0; }
  // The clock only runs while something plays.
  function sync() {
    if (!ctx) return;
    const live = playingNow() || vidPlaying();
    pickOwner();
    if (live && ctx.state === 'suspended') ctx.resume().catch(() => {});
    else if (!live && ctx.state === 'running') ctx.suspend().catch(() => {});
  }

  // ---------- The video player's sound (video-player.js) ----------
  // Through the same effects, with the same settings, in a chain of its own (its own volume, and the
  // music's meters and visualizers left to the music): video → the chain (when an effect is on) → the
  // limiter (when on) → its volume → speakers. VST3 plugins stay with the music (they're one program,
  // fed by one chain). Once a video element goes through Web Audio it always does (that can't be undone),
  // so with the effects off it goes straight to its volume.
  const vids = new Map(); // element → { src, node, lim, out, on, routedAs }
  // (any video going through here counts, effects on or off: its sound needs the audio clock running)
  const vidPlaying = () => { for (const m of vids.keys()) if (!m.paused && !m.ended) return true; return false; };
  // The VST3 plugins are one program fed by one chain at a time: the music's, or a video's while it plays
  // and the music doesn't (vstOwner: that video, or null for the music). On a change their leftover
  // sound (a reverb's tail…) is flushed out with a second of silence, so none of it carries across.
  let vstOwner = null, flushSeq = 0;
  const vstLive = () => host.state === 'on' && loaded.size > 0 && fx.on.vst && pluginsOn().length > 0;
  const sentBy = new Map(); // a block's number → the chain it came from (the answer goes back there)
  function pickOwner() {
    let o = null;
    if (!playingNow()) for (const [m, v] of vids) if (v.on && !m.paused && !m.ended) { o = v; break; }
    if (o === vstOwner) return;
    vstOwner = o;
    sentBy.clear();
    if (vstLive()) {
      for (let i = 0; i < Math.ceil((ctx ? ctx.sampleRate : 48000) / BLOCK); i++) {
        const buf = new ArrayBuffer(8 + 8 * BLOCK), dv = new DataView(buf);
        dv.setUint32(0, 0xF0000000 + (flushSeq++ % 0x0FFFFFFF), true); dv.setUint32(4, BLOCK, true);
        window.api.vstAudio(new Uint8Array(buf));
      }
    }
    tell();
    route();
    for (const v of vids.values()) v.notify();
  }
  // A block from a chain to the plugins (only from the chain that has them).
  function toHost(m, from) {
    if (m.seq == null || host.state !== 'on') return;
    if ((from === node ? null : [...vids.values()].find((v) => v.node === from)) !== vstOwner) return;
    if (sentBy.size > 4096) sentBy.clear();
    sentBy.set(m.seq, from);
    const n = m.L.length;
    const buf = new ArrayBuffer(8 + 8 * n);
    const dv = new DataView(buf);
    dv.setUint32(0, m.seq, true); dv.setUint32(4, n, true);
    new Float32Array(buf, 8, n).set(m.L);
    new Float32Array(buf, 8 + 4 * n, n).set(m.R);
    window.api.vstAudio(new Uint8Array(buf));
  }
  function vidTell() {
    for (const v of vids.values()) {
      v.lim.port.postMessage({ limit: fx.limit });
      openPorts(v.node);
      v.node.port.postMessage({ fx: { order: fx.order, on: fx.on, stereo: fx.stereo, eq: fx.eq, x: xParams() }, vst: vstLive() && vstOwner === v });
    }
  }
  function vidRoute() {
    for (const v of vids.values()) {
      const chain = plainOn() || (fx.on.vst && pluginsOn().length > 0 && vstOwner === v);
      const way = `${v.psOn ? 'p' : ''}${!v.on ? '' : `${chain ? 'c' : ''}${fx.limit.on ? 'l' : ''}`}`;
      if (way === v.routedAs) continue;
      v.routedAs = way;
      for (const n of [v.src, v.ps, v.node, v.lim]) if (n) { try { n.disconnect(); } catch { /* not connected */ } }
      let at = v.src;
      if (way.includes('p')) { at.connect(v.ps); at = v.ps; }
      if (way.includes('c')) { at.connect(v.node); at = v.node; }
      if (way.includes('l')) { at.connect(v.lim); at = v.lim; }
      at.connect(v.out);
    }
  }
  // (what the video panel's "Sound effects" row shows)
  const vidSummary = () => {
    const names = onNames();
    return names.length ? names.join(' → ') : 'none turned on';
  };
  for (const m of mediaEls) for (const ev of ['play', 'playing', 'pause', 'ended']) m.addEventListener(ev, () => { if (m === media) sync(); });
  // Set up straight away (suspended until something plays): the volume meter and oscilloscope need it,
  // and your files then play through the stream server from the first song.
  setTimeout(() => ensureAudio(), 0);
  for (const m of mediaEls) for (const ev of ['play', 'playing']) m.addEventListener(ev, () => { ensureAudio(); if (m === media) drawOutput(); });

  // ---------- Volume meter (L/R) and oscilloscope, on the play bar ----------
  const vm = $('lp-vmeter'), osc = $('lp-osc');
  const css = (() => {
    const cache = new Map();
    let at = 0;
    return (n) => {
      const now = performance.now();
      if (now - at > 500) { cache.clear(); at = now; }
      if (!cache.has(n)) cache.set(n, getComputedStyle(document.documentElement).getPropertyValue(n).trim() || '#888');
      return cache.get(n);
    };
  })();
  const fit = (c) => {
    if (!c) return null;
    const w = c.clientWidth, h = c.clientHeight, d = window.devicePixelRatio || 1;
    if (!w || !h) return null;
    if (c.width !== Math.round(w * d) || c.height !== Math.round(h * d)) { c.width = Math.round(w * d); c.height = Math.round(h * d); }
    const g = c.getContext('2d');
    g.setTransform(d, 0, 0, d, 0, 0);
    return { g, w, h };
  };
  const bufL = new Float32Array(2048), bufR = new Float32Array(2048), mono = new Float32Array(2048);
  const lvl = { L: 0, R: 0, holdL: 0, holdR: 0, holdLAt: 0, holdRAt: 0, clipL: 0, clipR: 0 };
  let drawing = false, lastT = 0;
  const DB_MIN = -48;
  const xOfDb = (db, w) => Math.max(0, Math.min(1, (db - DB_MIN) / -DB_MIN)) * w;
  const volIn = $('lp-vol') || $('vol'); // (vol: the small window's)
  // The volume: two solid bars (left and right) up to the handle, brighter as far as the music is loud, and a thin line after
  // it. The handle is 0 dB: what effects push over that goes on past it, in the accent colour (nothing is held back; the
  // further it goes the closer it gets to the end). The canvas is a little longer than the slider, for that at full volume.
  const OVER = 10;
  function drawVolume(g, w, h) {
    const E = Math.floor(w / 2), W = E - OVER / 2, y0 = Math.max(0, Math.round((h - 18) / 4)), at = Math.round((Number(volIn.value) / 100) * (W - 2)), px = (x, y, a, b) => { if (a > 0) g.fillRect(x * 2, (y0 + y) * 2, a * 2, b * 2); };
    const cs = getComputedStyle(vm), text = cs.getPropertyValue('--text').trim() || '#ebebe6', tint = cs.getPropertyValue('--tint').trim() || text;
    const set = out ? out.gain.value : 0, room = E - at - 2;
    let far = 0;
    g.clearRect(0, 0, w, h);
    [['L', 1], ['R', 5]].forEach(([ch, y]) => {
      const db = lvl[ch] > 1e-6 && set > 1e-4 ? 20 * Math.log10(lvl[ch] / set) : -120, n = Math.round(xOfDb(db, 1) * at);
      g.fillStyle = text; g.globalAlpha = 1; px(0, y, n, 3); g.globalAlpha = 0.45; px(n, y, at - n, 3);
      if (db > 0.05) { g.globalAlpha = 1; g.fillStyle = tint; const past = Math.max(1, Math.round(room * (1 - Math.exp((-db * 1.6) / room)))); far = Math.max(far, past); px(at + 2, y, past, 3); }
    });
    g.fillStyle = text; g.globalAlpha = 0.45; px(at + 2 + far, 4, W - at - 2 - far, 1);
    g.globalAlpha = 1; g.fillStyle = tint; px(at, 0, 2, 9);
  }
  if (volIn) { // moved while nothing plays, or set from elsewhere
    const again = () => { const v = window.NabbitLook && window.NabbitLook.on && fit(vm); if (v) drawVolume(v.g, v.w, v.h); };
    volIn.addEventListener('input', again); new MutationObserver(again).observe(volIn, { attributes: true, attributeFilter: ['style'] }); new ResizeObserver(again).observe(vm); if (window.NabbitLook) window.NabbitLook.onTheme(again);
  }
  function drawMeter(t, dt, live) {
    const v = fit(vm);
    if (!v) return;
    const { g, w, h } = v;
    const fall = 10 ** ((-24 * dt) / 20); // 24 dB a second
    for (const [ch, an, buf] of [['L', meterL, bufL], ['R', meterR, bufR]]) {
      let pk = 0;
      if (live && an) { an.getFloatTimeDomainData(buf); for (let i = 0; i < buf.length; i++) { const a = Math.abs(buf[i]); if (a > pk) pk = a; } }
      lvl[ch] = Math.max(pk, lvl[ch] * fall);
      if (pk >= 0.999) lvl[`clip${ch}`] = t; // reached full scale: clipping at the output
      if (lvl[ch] >= lvl[`hold${ch}`] || t - lvl[`hold${ch}At`] > 1200) { lvl[`hold${ch}`] = lvl[ch]; lvl[`hold${ch}At`] = t; }
    }
    if (window.NabbitLook && window.NabbitLook.on) { drawVolume(g, w, h); return; }
    g.clearRect(0, 0, w, h);
    const bh = Math.floor((h - 2) / 2), red = css('--red'), text = css('--text'), line = css('--line');
    const m = 6; // the clip light at the right end
    [['L', 1], ['R', 1 + bh + 1]].forEach(([ch, y]) => {
      const W = w - m - 2;
      g.fillStyle = line; g.fillRect(0, y, W, bh);
      const db = lvl[ch] > 1e-6 ? 20 * Math.log10(lvl[ch]) : -120;
      // The whole bar turns red once that side reaches 0 dB (clipping), for a moment after.
      const clipping = t - lvl[`clip${ch}`] < 1500;
      const x = xOfDb(db, W);
      g.fillStyle = clipping ? red : text; g.fillRect(0, y, x, bh);
      const hdb = lvl[`hold${ch}`] > 1e-6 ? 20 * Math.log10(lvl[`hold${ch}`]) : -120;
      if (hdb > DB_MIN) { g.fillStyle = clipping ? red : text; g.fillRect(Math.max(0, xOfDb(hdb, W) - 1), y, 1.5, bh); }
      g.fillStyle = clipping ? red : line;
      g.fillRect(w - m, y, m, bh);
    });
    if (t - Math.max(lvl.clipL, lvl.clipR) < 1500) vm.parentElement.classList.add('clip'); else vm.parentElement.classList.remove('clip');
  }
  // The oscilloscope: left and right merged into one, like FL Studio's waveforms. Each column is drawn
  // from the left channel's value to the right one's: where they're the same (mono) it's a thin line,
  // where they differ it opens up, and where they're opposite (inverted bass, wide stereo) it's a full
  // shape. It shows one cycle of the lowest C (C1, 32.7 Hz, about 30 ms): room for a whole bass note.
  // Locked to C, like a strobe tuner: each frame starts where a whole number of C3 cycles has gone by,
  // so a C (C3 and up) stands still and other notes drift left or right, faster the further they are
  // from C.
  const OSC_TIP = 'Oscilloscope: the last 30 ms of what you hear, left and right channels in one. Mono is a thin line; where the sides differ (stereo, inverted bass) it opens up. Locked to C: a C stands still, other notes drift left or right.';
  if (osc) { osc.removeAttribute('aria-hidden'); osc.setAttribute('aria-label', 'Oscilloscope, spectrum or loudness meters (click to switch)'); }
  const scL = new Float32Array(SCOPE_N), scR = new Float32Array(SCOPE_N);
  // ---------- The sidebar's three views (a click goes to the next; remembered) ----------
  // Oscilloscope → spectrum → loudness meters → oscilloscope.
  const VIEWS = ['scope', 'spectrum', 'loudness'];
  const VIEW_TIP = {
    scope: OSC_TIP,
    spectrum: 'Spectrum: how loud each frequency is, 20 Hz (left) to 20 kHz (right), on a log scale. Click for the loudness meters.',
    loudness: 'Loudness: VU meters, left and right. The needles show how loud it sounds (the average level, not the peaks); 0 VU is −14 dBFS, about where streaming services set songs, and red past it is loud. Click for the oscilloscope.',
  };
  let view = 'scope';
  try { const v0 = localStorage.getItem('nabbit.vizView'); if (VIEWS.includes(v0)) view = v0; } catch { /* default */ }
  const viewTip = () => { if (osc) osc.title = view === 'scope' ? `${OSC_TIP} Click for the spectrum.` : VIEW_TIP[view]; };
  if (osc) {
    viewTip();
    osc.style.cursor = 'pointer';
    osc.addEventListener('click', () => {
      view = VIEWS[(VIEWS.indexOf(view) + 1) % VIEWS.length];
      try { localStorage.setItem('nabbit.vizView', view); } catch { /* not kept */ }
      viewTip();
      const v = fit(osc);
      if (v) { v.g.globalAlpha = 1; v.g.fillStyle = css('--panel'); v.g.fillRect(0, 0, v.w, v.h); }
      if (!drawing) drawOutput(); // shown even when paused (the last picture)
    });
  }
  function drawOsc(dt, live) {
    if (view === 'spectrum') return drawSpectrum(dt, live);
    if (view === 'loudness') return drawLoudness(dt, live);
    return drawScope(dt, live);
  }
  // The spectrum: 20 Hz – 20 kHz (log), −90 – 0 dB; it rises at once and falls back 60 dB a second.
  let specCols = null, specRaw = null;
  const SPEC_LO = -90;
  function drawSpectrum(dt, live) {
    const v = fit(osc);
    if (!v) return;
    const { g, w, h } = v;
    const n = Math.max(2, Math.floor(w));
    if (!specCols || specCols.length !== n) specCols = new Float32Array(n).fill(SPEC_LO);
    if (live && analyser) {
      if (!specRaw) specRaw = new Float32Array(analyser.frequencyBinCount);
      analyser.getFloatFrequencyData(specRaw);
    }
    const hz = ctx ? ctx.sampleRate / analyser.fftSize : 48000 / 8192;
    const fall = 60 * dt;
    for (let x = 0; x < n; x++) {
      let m = SPEC_LO;
      if (live && specRaw) {
        const f0 = 20 * 1000 ** (x / n), f1 = 20 * 1000 ** ((x + 1) / n);
        const a = Math.floor(f0 / hz), b = Math.max(a, Math.floor(f1 / hz));
        for (let k = a; k <= b && k < specRaw.length; k++) if (specRaw[k] > m) m = specRaw[k];
        m += 6;
      }
      specCols[x] = Math.max(m, specCols[x] - fall, SPEC_LO);
    }
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    g.fillStyle = css('--panel'); g.fillRect(0, 0, w, h);
    // 100 Hz, 1 kHz and 10 kHz.
    g.fillStyle = css('--line');
    for (const f of [100, 1000, 10000]) g.fillRect(Math.round((Math.log10(f / 20) / 3) * n), 0, 1, h);
    const yOf = (db) => h - 1 - Math.max(0, Math.min(1, (db - SPEC_LO) / -SPEC_LO)) * (h - 3);
    g.fillStyle = css('--text');
    g.globalAlpha = 0.28;
    g.beginPath(); g.moveTo(0, h);
    for (let x = 0; x < n; x++) g.lineTo(x, yOf(specCols[x]));
    g.lineTo(n, h); g.closePath(); g.fill();
    g.globalAlpha = 0.95;
    g.strokeStyle = css('--text'); g.lineWidth = 1;
    g.beginPath();
    for (let x = 0; x < n; x++) { const y = yOf(specCols[x]); if (x) g.lineTo(x + 0.5, y); else g.moveTo(0.5, y); }
    g.stroke();
    g.globalAlpha = 1;
  }
  // Loudness: two VU meters, left and right, with needles. A VU meter shows the average level (RMS)
  // with a needle that takes about 300 ms to get there, so it reads how loud it sounds rather than its
  // peaks. 0 VU is −14 dBFS RMS (about where streaming services set songs); the scale runs −20 to +3,
  // red from 0 up.
  const vu = { L: 0.0, R: 0.0, vL: 0, vR: 0 };
  const VU_REF = -14, VU_LO = -20, VU_HI = 3;
  // A VU scale is even in voltage, not in dB: where a level sits along it (0 … 1).
  const lin = (db) => 10 ** (db / 20);
  const vuPos = (db) => Math.max(0, Math.min(1, (lin(db) - lin(VU_LO)) / (lin(VU_HI) - lin(VU_LO))));
  function vuFeed(dt, live) {
    for (const [ch, an, buf] of [['L', meterL, bufL], ['R', meterR, bufR]]) {
      let target = 0;
      if (live && an) {
        an.getFloatTimeDomainData(buf);
        let e = 0;
        for (let i = 0; i < buf.length; i++) e += buf[i] * buf[i];
        const rms = Math.sqrt(e / buf.length);
        target = rms > 1e-6 ? vuPos(20 * Math.log10(rms) - VU_REF) : 0;
      }
      // The needle: a little mass on a spring, damped (gets there in about 300 ms, overshoots a hair).
      const k = 180, c = 22;
      let x = vu[ch], v = vu[`v${ch}`];
      const steps = Math.max(1, Math.ceil(dt / 0.004)), h = dt / steps;
      for (let i = 0; i < steps; i++) { v += (k * (target - x) - c * v) * h; x += v * h; }
      vu[ch] = Math.max(-0.02, Math.min(1.04, x)); vu[`v${ch}`] = v;
    }
  }
  function drawLoudness(dt, live) {
    const v = fit(osc);
    if (!v) return;
    const { g, w, h } = v;
    vuFeed(dt, live);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    g.fillStyle = css('--panel'); g.fillRect(0, 0, w, h);
    const text = css('--text'), muted = css('--muted'), red = css('--red');
    const font = css('--mono') || 'monospace';
    const A0 = (-140 * Math.PI) / 180, A1 = (-40 * Math.PI) / 180; // the arc, from upper left to upper right
    const angle = (p) => A0 + (A1 - A0) * p;
    const half = w / 2;
    for (const [ch, i] of [['L', 0], ['R', 1]]) {
      const cx = half * i + half * 0.5, cy = h - 6;
      const r = Math.min(half * 0.6, h - 17);
      // The scale: an arc, ticks, red from 0 VU up.
      g.lineWidth = 1;
      g.strokeStyle = muted; g.globalAlpha = 0.7;
      g.beginPath(); g.arc(cx, cy, r, A0, angle(vuPos(0)));
      g.stroke();
      g.strokeStyle = red; g.globalAlpha = 0.9;
      g.beginPath(); g.arc(cx, cy, r, angle(vuPos(0)), A1); g.stroke();
      for (const db of [-20, -10, -7, -5, -3, -2, -1, 0, 1, 2, 3]) {
        const a = angle(vuPos(db)), big = db === -20 || db === -10 || db === 0 || db === 3;
        const r0 = r + 1, r1 = r + (big ? 5 : 3.5);
        g.strokeStyle = db > 0 ? red : muted; g.globalAlpha = db > 0 ? 0.95 : 0.8;
        g.beginPath(); g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); g.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); g.stroke();
      }
      g.globalAlpha = 0.85;
      g.font = `7px ${font}`;
      g.fillStyle = muted;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      for (const [db, lab] of [[-20, '−20'], [0, '0']]) {
        const a = angle(vuPos(db));
        g.fillText(lab, cx + Math.cos(a) * (r + 10), cy + Math.sin(a) * (r + 9));
      }
      // The needle.
      const a = angle(Math.max(0, Math.min(1, vu[ch])));
      g.globalAlpha = 1;
      g.strokeStyle = red; g.lineWidth = 1.6; g.lineCap = 'round';
      g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * (r + 2), cy + Math.sin(a) * (r + 2)); g.stroke();
      g.lineCap = 'butt';
      g.fillStyle = text;
      g.font = `8px ${font}`;
      g.fillText(ch, cx, cy - 1);
    }
    g.globalAlpha = 1;
    g.textAlign = 'left'; g.textBaseline = 'alphabetic';
  }
  function drawScope(dt, live) {
    const v = fit(osc);
    if (!v) return;
    const { g, w, h } = v;
    // Cleared each frame (no afterglow: only what's playing now).
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    g.fillStyle = css('--panel'); g.fillRect(0, 0, w, h);
    g.globalAlpha = 0.5; g.fillStyle = css('--line'); g.fillRect(0, Math.round(h / 2), w, 1);
    g.globalAlpha = 1;
    if (!live || !scopeL) return;
    scopeL.getFloatTimeDomainData(scL); scopeR.getFloatTimeDomainData(scR);
    const N = SCOPE_N, last = N - 1;
    const sr = ctx ? ctx.sampleRate : 48000;
    const span = sr / 32.70320; // one C1 cycle shown (about 30 ms)
    // Starts on a C3 cycle (7.6 ms): new every frame (a C1-sized step would only change every other
    // frame, ~30 fps), and C3 and up still stand still.
    const Q = sr / 130.8128;
    const absEnd = (ctx ? ctx.currentTime : 0) * sr; // the newest sample, counted from the start
    const A = Math.floor((absEnd - span - 1) / Q) * Q; // the latest C-aligned start with the whole span after it
    const s0 = Math.max(0, A - (absEnd - last)), end = Math.min(last, s0 + span);
    let pk = 0.02;
    for (let i = Math.floor(s0); i <= end; i++) pk = Math.max(pk, Math.abs(scL[i]), Math.abs(scR[i]));
    const mid = h / 2, gain = (mid - 5) / Math.max(pk, 0.15); // (room for the thick trace at the peaks)
    g.fillStyle = css('--text');
    const light = matchMedia('(prefers-color-scheme: light)').matches && !document.documentElement.classList.contains('dark');
    g.globalCompositeOperation = light ? 'source-over' : 'lighter';
    const per = (end - s0) / w, TH = 4.5;
    for (let x = 0; x < w; x++) {
      const j0 = s0 + x * per, j1 = j0 + Math.max(1, per);
      let top = -Infinity, bot = Infinity;
      for (let j = j0; j <= j1 && j <= end; j += Math.max(0.5, per / 4)) {
        const i = Math.floor(j), f = j - i;
        const l = scL[i] + (scL[Math.min(last, i + 1)] - scL[i]) * f;
        const r = scR[i] + (scR[Math.min(last, i + 1)] - scR[i]) * f;
        top = Math.max(top, l, r); bot = Math.min(bot, l, r);
      }
      if (top === -Infinity) continue;
      const y0 = mid - top * gain, y1 = mid - bot * gain;
      // A thick trace (4.5 px), like a scope's beam: the stereo shape as it is, the line bolder.
      g.globalAlpha = 0.95; g.fillRect(x, y0 - TH / 2, 1, Math.max(TH, y1 - y0 + TH));
    }
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
  }
  // Every screen frame while something plays and the play bar shows; a second more after it stops,
  // so the meter falls back and the trace fades.
  let stopAt = 0;
  function drawOutput() {
    if (drawing) return;
    drawing = true;
    stopAt = 0; // a pause from before doesn't count (the audio clock may take a moment to start again)
    lastT = performance.now();
    const step = (t) => {
      const dt = Math.min(0.1, (t - lastT) / 1000);
      lastT = t;
      const live = playingNow() && !!ctx && ctx.state === 'running';
      if (live) stopAt = 0; else if (!stopAt) stopAt = t;
      // (Performance mode: the meters and scope stop; they start again when it's over.)
      if (window.NabbitLite && window.NabbitLite.perf) { drawing = false; return; }
      const barShown = !$('lp-bar').classList.contains('hidden') && !document.hidden;
      if (barShown) { drawMeter(t, dt, live); drawOsc(dt, live); }
      // Keeps going while the song is meant to play (the clock resuming), else stops a moment after.
      if (!live && !playingNow() && t - stopAt > 1500) { drawing = false; return; }
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  // Performance mode over: the meters start again (if something's playing).
  if (window.NabbitLite && window.NabbitLite.onChange) window.NabbitLite.onChange(() => { if (!window.NabbitLite.perf && playingNow()) drawOutput(); });
  // The EQ's spectrum: what's heard, in 300 columns from 20 Hz to 20 kHz on a log scale (dB).
  let specBuf = null;
  const spectrum = () => {
    if (!analyser || !playingNow()) return null;
    if (!specBuf) specBuf = new Float32Array(analyser.frequencyBinCount);
    analyser.getFloatFrequencyData(specBuf);
    const cols = new Float32Array(300), hz = ctx.sampleRate / analyser.fftSize;
    for (let i = 0; i < 300; i++) {
      const f0 = 20 * 1000 ** (i / 300), f1 = 20 * 1000 ** ((i + 1) / 300);
      let a = Math.floor(f0 / hz), b = Math.max(a, Math.floor(f1 / hz));
      let m = -200;
      for (let k = a; k <= b && k < specBuf.length; k++) if (specBuf[k] > m) m = specBuf[k];
      cols[i] = m + 6; // roughly the Mastering tool's scale
    }
    return cols;
  };

  // ---------- Plugins (the host program) ----------
  let host = { state: 'off', error: '' }; // off | starting | on | missing | stopped
  const loaded = new Set();
  let procAt = 0, procOrder = 0; // the host's last report (time) and how many plugins it's running
  function onWorklet(e) {
    const m = e.data;
    if (m.xs) { xStats(node, m.xs); return; }
    if (m.stats) { if (!vstOwner) Object.assign(stats, m.stats); return; }
    toHost(m, node);
  }
  if (window.api.onVstAudio) {
    window.api.onVstAudio((u8) => {
      if (!node) return;
      const ab = u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);
      if (ab.byteLength < 8) return;
      const dv = new DataView(ab);
      const seq = dv.getUint32(0, true), n = dv.getUint32(4, true);
      if (ab.byteLength < 8 + 8 * n) return;
      // (to the chain that sent it; the silence that flushed the plugins goes nowhere)
      const to = sentBy.get(seq);
      if (!to) return;
      sentBy.delete(seq);
      to.port.postMessage({ back: true, seq, L: new Float32Array(ab.slice(8, 8 + 4 * n)), R: new Float32Array(ab.slice(8 + 4 * n, 8 + 8 * n)) });
    });
    window.api.onVstEvent((m) => {
      if (m.ev === 'proc') {
        // The host's report, about once a second while audio reaches it: each plugin's blocks, result and levels.
        procAt = performance.now();
        procOrder = m.order;
        for (const r of m.plugins || []) { const p = fx.plugins.find((x) => x.id === r.id); if (p) p.proc = r; }
        return;
      }
      if (m.ev === 'state') {
        const p = fx.plugins.find((x) => x.id === m.id);
        if (p) { p.comp = m.comp || ''; p.ctrl = m.ctrl || ''; save(); }
      } else if (m.ev === 'exit') {
        loaded.clear();
        host = { state: 'stopped', error: 'The plugin host stopped (a plugin may have crashed). The music plays on without the plugins.' };
        tell();
        paintIfOpen();
      }
    });
  }
  async function startHost() {
    if (!window.api.vstStart || !ctx || host.state === 'starting') return;
    host = { state: 'starting', error: '' };
    paintIfOpen();
    const r = await window.api.vstStart(ctx.sampleRate, BLOCK).catch((e) => ({ ok: false, error: String(e.message || e) }));
    if (!r.ok) { host = { state: 'missing', error: r.error || "The plugin host couldn't start." }; paintIfOpen(); return; }
    host = { state: 'on', error: '' };
    for (const p of fx.plugins) await loadPlugin(p);
    sendOrder();
    for (const v of vids.values()) v.notify();
    paintIfOpen();
  }
  async function loadPlugin(p) {
    if (loaded.has(p.id) || host.state !== 'on') return;
    p.error = '';
    const r = await window.api.vstLoad(p.id, p.path, p.comp, p.ctrl).catch((e) => ({ ok: false, error: String(e.message || e) }));
    if (r.ok) { loaded.add(p.id); p.name = r.name || p.name; p.vendor = r.vendor || ''; p.editor = !!r.editor; save(); }
    else p.error = r.error || "Couldn't load.";
  }
  function sendOrder() {
    if (host.state === 'on') window.api.vstCmd('order', fx.on.vst ? fx.plugins.filter((p) => p.on && loaded.has(p.id)).map((p) => p.id) : []);
    tell();
  }
  // Settings are saved from the plugin when its window closes, and every half minute while it plays.
  setInterval(async () => {
    if (host.state !== 'on' || (media.paused && !vidPlaying())) return;
    for (const p of fx.plugins) {
      if (!loaded.has(p.id)) continue;
      const r = await window.api.vstState(p.id).catch(() => null);
      if (r && r.ok) { p.comp = r.comp || ''; p.ctrl = r.ctrl || ''; }
    }
    save();
  }, 30000);

  function changed(quiet = false) {
    if (anyOn()) ensureAudio();
    route();
    if (ctx && fx.on.vst && pluginsOn().length && (host.state === 'off')) startHost();
    sendOrder();
    btn.classList.toggle('on', anyOn());
    btn.title = anyOn() ? `Effects: ${onNames().join(' → ')}` : 'Effects';
    if (!quiet) save();
    for (const v of vids.values()) v.notify();
  }

  // ---------- Panel ----------
  const pop = el('div', 'lp-fxpop hidden');
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', 'Effects');
  document.body.append(pop);
  function slider(label, min, max, step, get, set, fmt, dflt) {
    const row = el('label', 'lp-fx-sl');
    const v = el('em', '', fmt(get()));
    const r = el('input');
    r.type = 'range'; r.min = String(min); r.max = String(max); r.step = String(step); r.value = String(get());
    r.addEventListener('input', () => { set(Number(r.value)); v.textContent = fmt(get()); changed(); });
    r.addEventListener('dblclick', () => { r.value = String(dflt); r.dispatchEvent(new Event('input')); });
    r.title = 'Double-click to reset';
    row.append(el('span', '', label), r, v);
    return row;
  }
  function stereoBody() {
    const s = fx.stereo;
    const f = document.createDocumentFragment();
    f.append(
      slider('Mid', 0, 100, 1, () => s.mid, (x) => { s.mid = x; }, (x) => `${x}%`, 100),
      slider('Width', 0, 200, 1, () => s.width, (x) => { s.width = x; }, (x) => `${x}%`, 100),
      slider('Pan', -100, 100, 1, () => s.pan, (x) => { s.pan = x; }, (x) => (x ? `${Math.abs(x)}${x < 0 ? 'L' : 'R'}` : 'C'), 0),
    );
    return f;
  }
  let eqEd = null, statTimer = 0;
  function eqBody() {
    const f = document.createDocumentFragment();
    const cv = el('canvas', 'lp-fx-eqcv');
    cv.setAttribute('aria-label', 'EQ: drag a point to change a band, scroll to change its width, double-click to turn it on or off');
    const read = el('div', 'lp-fx-read');
    const tools = el('div', 'lp-fx-cuts');
    const flat = el('button', 'lp-fx-chip', 'Flat');
    flat.type = 'button';
    // Flat: the Flat preset (every band back where it starts, at 0 dB, the cuts off).
    flat.title = 'The Flat preset: every band back to its place at 0 dB';
    flat.addEventListener('click', () => { if (window.EqPresets) window.EqPresets.apply(fx.eq.bands, window.EqPresets.BUILT_IN[0]); else for (const b of fx.eq.bands) if (b.type !== 'hp' && b.type !== 'lp') b.gain = 0; changed(); if (eqEd) { eqEd.dirty(); eqEd.draw(); eqEd.read(); } if (pick) pick.refresh(); });
    tools.append(flat);
    // Presets (eq-presets.js): built-in ones and your own.
    // Picking one switches the EQ on (you want to hear it).
    const pick = window.EqPresets ? window.EqPresets.mount(tools, { bands: () => fx.eq.bands, changed: () => {
      if (!fx.on.eq) { fx.on.eq = true; changed(); paint(); return; }
      changed(); if (eqEd) { eqEd.dirty(); eqEd.draw(); eqEd.read(); }
    } }) : null;
    f.append(cv, read, tools);
    requestAnimationFrame(() => {
      eqEd = window.NabbitEqEditor(cv, { bands: () => fx.eq.bands, on: () => fx.on.eq, sampleRate: () => (ctx ? ctx.sampleRate : 48000), spectrum, changed: () => { changed(); if (pick) pick.refresh(); }, readout: read, height: 150 });
      eqEd.draw();
      // The spectrum moves while the song plays and the EQ is showing (about 30 times a second).
      const ed = eqEd;
      let last = 0;
      const loop = (t) => {
        if (eqEd !== ed || !cv.isConnected) return;
        if (!media.paused && routed !== null && t - last > 33) { last = t; ed.draw(); }
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
    });
    return f;
  }
  function vstBody() {
    const f = document.createDocumentFragment();
    if (host.error) f.append(el('p', 'lp-fx-note err', host.error));
    if (host.state === 'stopped') {
      const again = el('button', 'lp-fx-chip', 'Start the plugins again');
      again.type = 'button';
      again.addEventListener('click', () => { host = { state: 'off', error: '' }; ensureAudio(); startHost(); });
      f.append(again);
    }
    // What's going through: blocks sent to the plugins, blocks back, and the level going in.
    const list = el('ol', 'lp-fx-plugs');
    const stat = el('p', 'lp-fx-note lp-fx-stat');
    const showStat = () => {
      if (host.state !== 'on') { stat.textContent = host.state === 'starting' ? 'Starting the plugin host…' : ''; return; }
      const db = stats.peak > 1e-6 ? `${(20 * Math.log10(stats.peak)).toFixed(0)} dB` : 'silent';
      const reached = performance.now() - procAt < 2500;
      stat.textContent = media.paused ? 'Plugins ready · play something to send them audio'
        : `Sending audio · ${stats.sent} blocks out, ${stats.back} back${stats.late ? `, ${stats.late} late` : ''} · level in ${db}${stats.delay ? ` · ${Math.round(stats.delay * 1000)} ms behind` : ''}`
          + (stats.sent > 4 && !reached ? ' · the host isn\'t receiving it' : reached && !procOrder ? ' · the host has no plugins switched on' : '');
      for (const row of list.querySelectorAll('.lp-fx-plug')) {
        const p = fx.plugins.find((x) => String(x.id) === row.dataset.id);
        const line = row.querySelector('.lp-fx-proc');
        if (!p || !line) continue;
        const r = p.proc;
        const dbs = (x) => (x > 1e-6 ? `${(20 * Math.log10(x)).toFixed(0)} dB` : 'silent');
        line.textContent = !reached || !r || !p.on ? '' : r.res !== 0 ? `The plugin refused the audio (code ${r.res})` : `${r.inCh}→${r.outCh} ch · in ${dbs(r.in)} → out ${dbs(r.out)} · ${r.blocks} blocks/s`;
        line.classList.toggle('err', reached && !!r && r.res !== 0);
      }
    };
    showStat();
    clearInterval(statTimer);
    statTimer = setInterval(() => { if (!stat.isConnected) { clearInterval(statTimer); return; } showStat(); }, 500);
    f.append(stat);
    fx.plugins.forEach((p, i) => {
      const li = el('li', 'lp-fx-plug' + (p.on ? ' on' : '') + (p.error ? ' bad' : ''));
      const sw = el('button', 'lp-fx-sw small', p.on ? 'On' : 'Off');
      sw.type = 'button';
      sw.setAttribute('aria-pressed', String(p.on));
      sw.addEventListener('click', () => { p.on = !p.on; changed(); paint(); });
      const name = el('button', 'lp-fx-pname', p.name);
      name.type = 'button';
      name.title = p.error ? p.error : `${p.vendor ? `${p.vendor} · ` : ''}${p.path}\nClick to open its window`;
      name.addEventListener('click', async () => {
        if (!fx.on.vst) { fx.on.vst = true; changed(); }
        ensureAudio();
        if (host.state !== 'on') await startHost();
        await loadPlugin(p);
        sendOrder();
        if (loaded.has(p.id)) window.api.vstCmd('editor', p.id);
        paint();
      });
      const mv = (d) => {
        const b = el('button', 'lp-fx-mv', d < 0 ? '↑' : '↓');
        b.type = 'button';
        b.disabled = d < 0 ? i === 0 : i === fx.plugins.length - 1;
        b.addEventListener('click', () => { const j = i + d; [fx.plugins[i], fx.plugins[j]] = [fx.plugins[j], fx.plugins[i]]; changed(); paint(); });
        return b;
      };
      const rm = el('button', 'lp-fx-mv', '✕');
      rm.type = 'button';
      rm.setAttribute('aria-label', `Remove ${p.name}`);
      rm.addEventListener('click', () => { if (loaded.has(p.id)) { window.api.vstCmd('unload', p.id); loaded.delete(p.id); } fx.plugins.splice(i, 1); changed(); paint(); });
      li.dataset.id = String(p.id);
      li.append(sw, name, mv(-1), mv(1), rm, el('p', 'lp-fx-note lp-fx-proc'));
      if (p.error) li.append(el('p', 'lp-fx-note err', p.error));
      list.append(li);
    });
    f.append(list);
    // Adding a plugin: a list of your VST3 plugins that opens in the panel (not a drop-down: those
    // close whenever anything on the page scrolls, like the lyrics).
    const add = el('div', 'lp-fx-add');
    const pick = el('button', 'lp-fx-pick', 'Add a plugin ▾');
    pick.type = 'button';
    pick.setAttribute('aria-expanded', 'false');
    const more = el('button', 'lp-fx-chip', 'Add folder…');
    more.type = 'button';
    more.title = 'A folder with more VST3 plugins (C:\\Program Files\\Common Files\\VST3 is always looked in)';
    add.append(pick, more);
    const menu = el('div', 'lp-fx-menu hidden');
    menu.setAttribute('role', 'listbox');
    const filter = el('input', 'lp-fx-find');
    filter.type = 'text';
    filter.placeholder = 'Find a plugin…';
    filter.setAttribute('aria-label', 'Find a plugin');
    const items = el('div', 'lp-fx-items');
    menu.append(filter, items);
    f.append(add, menu);
    let found = [];
    const fill = (info) => {
      if (info) found = info.plugins || [];
      items.textContent = '';
      const q = filter.value.trim().toLowerCase();
      const list = found.filter((pl) => !q || pl.name.toLowerCase().includes(q));
      for (const pl of list) {
        const it = el('button', 'lp-fx-it', pl.name);
        it.type = 'button';
        it.title = pl.path;
        it.setAttribute('role', 'option');
        it.addEventListener('click', () => addPlugin(pl));
        items.append(it);
      }
      if (!list.length) items.append(el('p', 'lp-fx-note', found.length ? 'No match.' : 'No VST3 plugins found. Add a folder that has some.'));
    };
    const openMenu = (open) => {
      menu.classList.toggle('hidden', !open);
      pick.setAttribute('aria-expanded', String(open));
      if (open) { filter.value = ''; fill(); filter.focus(); }
    };
    pick.addEventListener('click', () => openMenu(menu.classList.contains('hidden')));
    filter.addEventListener('input', () => fill());
    filter.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); openMenu(false); pick.focus(); }
      else if (e.key === 'Enter') { const first = items.querySelector('.lp-fx-it'); if (first) first.click(); }
    });
    if (window.api.vstInfo) window.api.vstInfo().then((info) => { fill(info); if (info && !info.host && !host.error && !pop.querySelector('.lp-fx-nohost')) { const n = el('p', 'lp-fx-note err lp-fx-nohost', "The plugin host isn't built yet: see vsthost\\README.md."); add.before(n); } }).catch(() => {});
    async function addPlugin(pl) {
      openMenu(false);
      const id = Math.max(0, ...fx.plugins.map((x) => x.id)) + 1;
      const p = { id, path: pl.path, name: pl.name, on: true, comp: '', ctrl: '' };
      fx.plugins.push(p);
      fx.on.vst = true;
      changed();
      ensureAudio();
      if (host.state === 'on') { await loadPlugin(p); sendOrder(); } else await startHost();
      paint();
    }
    more.addEventListener('click', async () => { const info = await window.api.vstAddFolder().catch(() => null); if (info) fill(info); });
    return f;
  }
  function paint() {
    pop.textContent = '';
    eqEd = null;
    const head = el('div', 'lp-fx-head');
    head.append(el('b', '', 'Effects'), el('span', 'dim', 'top to bottom, then the volume'));
    pop.append(head);
    if (failed) pop.append(el('p', 'lp-fx-note err', failed));
    if (mine) pop.append(el('p', 'lp-fx-note', `The playlist “${presetName || 'this playlist'}”’s own effects: what you change here is saved to it. Yours come back after its songs.`));
    const list = el('ol', 'lp-fx-chain');
    const shown = fx.order.filter((k) => !hidden(k));
    shown.forEach((k, i) => {
      const li = el('li', 'lp-fx-item' + (fx.on[k] ? ' on' : '') + (fx.open === k ? ' open' : ''));
      const top = el('div', 'lp-fx-top');
      const sw = el('button', 'lp-fx-sw', fx.on[k] ? 'On' : 'Off');
      sw.type = 'button';
      sw.setAttribute('aria-pressed', String(fx.on[k]));
      sw.setAttribute('aria-label', `${nameOf(k)} on`);
      sw.addEventListener('click', () => { fx.on[k] = !fx.on[k]; { const d = xdef(k); if (d && d.trouble) d.trouble = ''; } changed(); paint(); });
      const d = xdef(k), gone = isX(k) && !d;
      if (gone) sw.disabled = true;
      const label = k === 'vst' && fx.plugins.length ? `${NAMES[k]} · ${fx.plugins.length}` : nameOf(k);
      const name = el('button', 'lp-fx-name', label);
      name.type = 'button';
      name.title = isX(k) ? (d ? d.what : 'Its plug-in isn’t on') : HINTS[k];
      const hasBody = k !== 'master';
      if (hasBody) name.addEventListener('click', () => { fx.open = fx.open === k ? null : k; save(); paint(); });
      else name.classList.add('flat');
      const mv = (d) => {
        const b = el('button', 'lp-fx-mv', d < 0 ? '↑' : '↓');
        b.type = 'button';
        b.disabled = d < 0 ? i === 0 : i === shown.length - 1;
        b.setAttribute('aria-label', `Move ${nameOf(k)} ${d < 0 ? 'up' : 'down'}`);
        b.addEventListener('click', () => { const a = fx.order.indexOf(k), z = fx.order.indexOf(shown[i + d]); [fx.order[a], fx.order[z]] = [fx.order[z], fx.order[a]]; changed(); paint(); });
        return b;
      };
      top.append(sw, name);
      if (isX(k) && k.includes('/')) top.append(el('span', 'lp-fx-tag', 'Plug-in'));
      top.append(mv(-1), mv(1));
      li.append(top);
      if (k === 'master') li.append(el('p', 'lp-fx-note', HINTS.master));
      if (hasBody && fx.open === k) {
        const body = el('div', 'lp-fx-body');
        body.append(isX(k) ? xBody(k) : k === 'stereo' ? stereoBody() : k === 'eq' ? eqBody() : vstBody());
        li.append(body);
      }
      list.append(li);
    });
    pop.append(list, limitBox(), adder());
  }
  // ---- The extra effects: one picked from the list goes in the chain ----
  function addX(ref) {
    const d = xdef(`x:${ref}`), k = `x:${ref}`;
    if (!d) return false;
    if (!fx.order.includes(k)) {
      if (fx.order.filter(isX).length >= MAX_X) return false;
      fx.order.push(k);
      fx.xp[ref] = X.values(d.params, null);
      fx.xn[ref] = d.name;
    }
    fx.on[k] = true; fx.open = k; d.trouble = '';
    changed(); paintIfOpen();
    return true;
  }
  function adder() {
    const sel = el('select', 'lp-fx-sel lp-fx-more');
    sel.setAttribute('aria-label', 'Add an effect');
    const own = X.LIST.filter((d) => !fx.order.includes(`x:${d.id}`)), theirs = [...plugFx].filter(([ref]) => !fx.order.includes(`x:${ref}`));
    const none = new Option(own.length || theirs.length ? '+ Add an effect…' : 'Every effect is in the chain', '');
    sel.append(none);
    sel.disabled = !(own.length || theirs.length);
    const group = (label, list) => { if (!list.length) return; const g = el('optgroup'); g.label = label; for (const [ref, d] of list) { const o = new Option(d.name, ref); o.title = d.what || ''; g.append(o); } sel.append(g); };
    group('Nabbit', own.map((d) => [d.id, d]));
    group('Plug-ins', theirs);
    sel.addEventListener('change', () => { if (sel.value) { addX(sel.value); paint(); } });
    const box = el('div', 'lp-fx-adder');
    box.append(sel);
    return box;
  }
  function xBody(k) {
    const f = document.createDocumentFragment(), ref = k.slice(2), d = xdef(k);
    const out = el('button', 'lp-fx-out', 'Take out');
    out.type = 'button';
    out.title = 'Takes it out of the chain (it goes back in the list)';
    out.addEventListener('click', () => { fx.order = fx.order.filter((x) => x !== k); delete fx.on[k]; delete fx.xp[ref]; delete fx.xn[ref]; if (fx.open === k) fx.open = null; changed(); paint(); });
    const foot = el('div', 'lp-fx-foot');
    if (!d) { foot.append(el('span', '', 'Its plug-in isn’t on (Settings → Plug-ins & themes).'), out); f.append(foot); return f; }
    const vals = () => (fx.xp[ref] = X.values(d.params, fx.xp[ref]));
    vals();
    if (d.trouble) f.append(el('p', 'lp-fx-note err', `Turned off: it ${d.trouble}. Turn it on to try again.`));
    const names = Object.keys(d.presets), chips = el('div', 'lp-fx-cuts');
    const mark = () => { for (const c of chips.children) c.classList.toggle('on', d.params.every((p) => X.values(d.params, d.presets[c.textContent])[p.key] === fx.xp[ref][p.key])); };
    for (const n of names) {
      const c = el('button', 'lp-fx-chip', n);
      c.type = 'button';
      c.addEventListener('click', () => { fx.xp[ref] = X.values(d.params, d.presets[n]); changed(); paint(); });
      chips.append(c);
    }
    if (names.length) { f.append(chips); mark(); }
    for (const p of d.params) {
      if (p.options) {
        const row = el('label', 'lp-fx-sl lp-fx-op'), s = el('select', 'lp-fx-sel');
        for (const o of p.options) s.append(new Option(o.label, o.value));
        s.value = vals()[p.key];
        s.addEventListener('change', () => { fx.xp[ref][p.key] = s.value; changed(); mark(); });
        row.append(el('span', '', p.label), s);
        f.append(row);
      } else {
        const dp = Math.min(3, (String(p.step).split('.')[1] || '').length);
        const row = slider(p.label, p.min, p.max, p.step, () => vals()[p.key], (x) => { fx.xp[ref][p.key] = x; mark(); }, (x) => `${x.toFixed(dp)}${p.unit}`, p.default);
        row.classList.add('lp-fx-wide');
        f.append(row);
      }
    }
    foot.append(el('span', '', d.pluginName ? `From ${d.pluginName}` : ref === 'mp3' ? 'From Poop Deck, after the Maim plug-in' : d.what), out);
    f.append(foot);
    return f;
  }
  // The output limiter: not in the chain's order (it's always last, after every effect).
  let grEl = null, grBar = null, grHold = 0;
  function limitBox() {
    const lm = fx.limit;
    const box = el('div', 'lp-fx-item lp-fx-limit' + (lm.on ? ' on' : '') + (fx.open === 'limit' ? ' open' : ''));
    const top = el('div', 'lp-fx-top');
    const sw = el('button', 'lp-fx-sw', lm.on ? 'On' : 'Off');
    sw.type = 'button';
    sw.setAttribute('aria-pressed', String(lm.on));
    sw.setAttribute('aria-label', 'Output limiter on');
    sw.addEventListener('click', () => { lm.on = !lm.on; changed(); paint(); });
    const name = el('button', 'lp-fx-name', 'Output limiter');
    name.type = 'button';
    name.title = 'Last of all, before the volume: nothing goes past its ceiling (no clipping from EQ boosts, effects or Even out loudness)';
    name.addEventListener('click', () => { fx.open = fx.open === 'limit' ? null : 'limit'; save(); paint(); });
    grEl = el('span', 'lp-fx-gr', lm.on ? '0.0 dB' : '');
    grEl.title = 'How much the limiter is turning the sound down right now';
    grBar = el('i', 'lp-fx-grbar');
    const meter = el('span', 'lp-fx-grm');
    meter.append(grBar);
    if (!lm.on) meter.classList.add('hidden');
    top.append(sw, name, meter, grEl);
    box.append(top);
    if (fx.open === 'limit') {
      const body = el('div', 'lp-fx-body');
      body.append(
        slider('Ceiling', -12, 0, 0.1, () => lm.ceiling, (x) => { lm.ceiling = x; }, (x) => `${x.toFixed(1)} dB`, -1),
        slider('Release', 10, 1000, 5, () => lm.release, (x) => { lm.release = x; }, (x) => `${Math.round(x)} ms`, 80),
        el('p', 'lp-fx-note', 'The loudest the sound can get. A short release keeps it punchy; a long one smoother.'),
      );
      box.append(body);
    }
    return box;
  }
  // The meter: down at once, back up gently (so it can be read).
  function showGr(db) {
    if (!grEl || !grEl.isConnected) return;
    const now = performance.now();
    if (db < grHold || now - (showGr.at || 0) > 400) { grHold = db; showGr.at = now; }
    grEl.textContent = `${grHold > -0.05 ? '0.0' : grHold.toFixed(1)} dB`;
    grEl.classList.toggle('hot', grHold < -0.5);
    grBar.style.width = `${Math.min(100, (-grHold / 12) * 100)}%`;
  }
  const paintIfOpen = () => { if (!pop.classList.contains('hidden')) paint(); };
  let panelAnchor = null;
  function place() {
    if (HOST.dock) return;
    const r = (panelAnchor && panelAnchor.isConnected ? panelAnchor : btn).getBoundingClientRect();
    pop.style.right = `${Math.max(8, window.innerWidth - r.right - 60)}px`;
    pop.style.bottom = `${window.innerHeight - r.top + 10}px`;
  }
  function toggle(open = pop.classList.contains('hidden')) {
    if (open) { paint(); place(); }
    pop.classList.toggle('hidden', !open);
    btn.setAttribute('aria-expanded', String(open));
    if (HOST.onToggle) HOST.onToggle(open);
    if (!open) { panelAnchor = null; if (pop.parentNode !== document.body) document.body.append(pop); }
    if (!open && onPanelClose) { const f = onPanelClose; onPanelClose = null; f(); }
  }
  let onPanelClose = null;
  btn.setAttribute('aria-haspopup', 'dialog');
  btn.addEventListener('click', (e) => { e.stopPropagation(); toggle(); });
  // A dropdown's list (selects.js draws it on top of the page, outside this panel) counts as inside.
  document.addEventListener('mousedown', (e) => { if (!HOST.dock && !pop.classList.contains('hidden') && !pop.contains(e.target) && !btn.contains(e.target) && !(panelAnchor && panelAnchor.contains(e.target)) && !(e.target.closest && e.target.closest('.dd-pop, .pk-pop'))) toggle(false); });
  document.addEventListener('keydown', (e) => { if (!HOST.dock && e.key === 'Escape' && !pop.classList.contains('hidden')) toggle(false); });
  window.addEventListener('resize', () => { if (!pop.classList.contains('hidden')) place(); });
  btn.classList.toggle('on', anyOn());
  btn.title = anyOn() ? `Effects: ${onNames().join(' → ')}` : 'Effects';
})();
