// Visualizers (Player → the play bar's visualizer button, or V): the whole window drawn to the music,
// the play bar along the bottom. Pick one at the top; Parameters opens a window of its settings (and
// the ones every visualizer has: sensitivity, smoothing, beat threshold, resolution, frame rate),
// changed live and kept (localStorage 'nabbit-vis').
//
// Making one — a file in src/visualizers/, loaded after this one in index.html:
//
//   Visualizer.register({
//     id: 'bars', name: 'Bars', description: 'optional',
//     context: '2d',                // or 'webgl' / 'webgl2', or 'dom' (v.el: a box to fill yourself; no canvas)
//     params: [                     // shown in the Parameters window (visualizer-core.js normParam)
//       { key: 'count', label: 'Bars', type: 'int', min: 8, max: 256, default: 64, group: 'Shape' },
//       { key: 'color', label: 'Colour', type: 'color', default: '#ff3344' },
//       { key: 'mirror', label: 'Mirror', type: 'toggle', default: false },
//       { key: 'mode', label: 'Mode', type: 'select', options: ['line', 'fill'], default: 'fill' },
//       { key: 'gap', label: 'Gap', type: 'range', min: 0, max: 1, step: 0.01, default: 0.2, hint: 'shown on hover' },
//       { key: 'preset', label: 'Preset', type: 'search', options: [], default: '' }, // type to find in a long list
//     ],
//     setup(v) { … },               // once; v = { canvas, ctx (2d / gl), width, height, dpr, params, state: {} }
//     resize(v) { … },              // the size changed (v.width / v.height in canvas pixels)
//     draw(v, a, p) { … },          // every frame: a = the sound (below), p = its parameters' values
//     change(v, key, value) { … },  // a parameter changed (optional; p in draw() is already new)
//     tuning: [ …params ],          // optional: a Tuning window for the numbers behind it (v.tune)
//     key(v, e) { … },              // a key pressed while it shows (true: handled)
//     dispose(v) { … },             // switched away or closed
//   });
//   Parameter flags: keep (Reset all leaves it), transient (not kept: the visualizer fills it in),
//   folded (its group starts folded). A def.reset(v) runs instead of change() for each on Reset all.
//   type 'image' (a picture you choose: its id, '' for none; v.image(id) → the <img>).
//   v also has: v.setMany({ key: value }), v.redefine({ key: { default, min, max … } }), v.set(key, value) (a parameter changed by the visualizer itself: kept, and the window
//   shows it), v.setOptions(key, options) (a select's or search's list, once known), v.common (the
//   shared settings' values), v.note(text) (a line shown over it; '' clears it), v.readout(key, text)
//   (type 'readout': a live line in the window, shown not set: a meter, a reading).
//
// The sound, a, each frame: time / dt (seconds), playing, sampleRate,
//   spectrum (Float32Array 0 … 1, 1024 linear bins to half the sample rate), bins(n, fmin?, fmax?) → n
//   log-spaced bars (from the filter bank when it's the analyzer: fine detail in the bass), bank
//   ({ freqs, levels } or null), cava(n, fmin, fmax, bassCut) (CAVA-style bars: linear, for
//   VisualizerCore.cavaFilter), wave / left / right (Float32Array −1 … 1, 2048 samples), level (loudness 0 … 1),
//   bass / mid / treble (0 … 1), beat (0 = none, > 0 how hard, on the frame it lands),
//   song { title, artist, album, cover } (cover: a data:/https: URL or null).
// A visualizer that throws is stopped, and its error shown.
(() => {
  'use strict';
  const VC = window.VisualizerCore;
  const $ = (id) => document.getElementById(id);
  const h = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const KEY = 'nabbit-vis';
  const defs = new Map(); // id → definition (params normalised)
  let saved = { current: '', params: {}, common: {}, panel: null };
  try { saved = Object.assign(saved, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch { /* fresh */ }
  const store = () => { try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* not kept */ } };
  // The shared settings (Audio & display), kept for each visualizer: each can start from its own
  // defaults (def.commonDefaults).
  if (saved.common && !saved.commonBy) { saved.commonBy = {}; delete saved.common; } // (they were one set for all)
  saved.commonBy = saved.commonBy || {};
  const commonDefs = (d = cur) => (d && d.commonDefaults ? VC.COMMON.map((x) => (x.key in d.commonDefaults ? { ...x, default: VC.value(x, d.commonDefaults[x.key]) } : x)) : VC.COMMON);
  const commonSaved = (d = cur) => (d ? saved.commonBy[d.id] || (saved.commonBy[d.id] = {}) : {});
  const common = () => VC.values(commonDefs(), commonSaved());
  const paramsOf = (d) => VC.values(d.params, saved.params[d.id]);

  // ---------- The sound ----------
  const FFT = 2048;
  let an = null, anL = null, anR = null, anCtx = null, tapNode = null, split = null;
  let anS = null, anB = null, linS = null, linB = null, linFrame = -1, frameNo = 0;
  // The two FFTs as linear magnitudes, read once a frame (only when a visualizer asks).
  let dbS = null, dbB = null;
  function linear() {
    if (linFrame === frameNo || !anS) return;
    linFrame = frameNo;
    if (!dbS || dbS.length !== linS.length) { dbS = new Float32Array(linS.length); dbB = new Float32Array(linB.length); }
    anS.getFloatFrequencyData(dbS); anB.getFloatFrequencyData(dbB);
    for (let i = 0; i < dbS.length; i++) linS[i] = dbS[i] > -200 ? 10 ** (dbS[i] / 20) : 0;
    for (let i = 0; i < dbB.length; i++) linB[i] = dbB[i] > -200 ? 10 ** (dbB[i] / 20) : 0;
  }
  const spec = new Float32Array(FFT / 2), specDb = new Float32Array(FFT / 2);
  const wave = new Float32Array(FFT), left = new Float32Array(FFT), right = new Float32Array(FFT);
  const smooth = new Float32Array(FFT / 2);
  const binsBuf = new Map();
  let beats = VC.beatFinder();
  function listen() {
    const tap = window.PlayerFx && window.PlayerFx.tap;
    if (!tap) return false;
    if (tap.node === tapNode && an) return true;
    bankStop();
    anCtx = tap.ctx; tapNode = tap.node;
    an = anCtx.createAnalyser(); an.fftSize = FFT; an.smoothingTimeConstant = 0;
    split = anCtx.createChannelSplitter(2);
    anL = anCtx.createAnalyser(); anR = anCtx.createAnalyser(); anL.fftSize = anR.fftSize = FFT;
    tapNode.connect(an); tapNode.connect(split); split.connect(anL, 0); split.connect(anR, 1);
    // For CAVA-style bars: a medium FFT, and a long one for the bass.
    anS = anCtx.createAnalyser(); anS.fftSize = 4096; anS.smoothingTimeConstant = 0;
    anB = anCtx.createAnalyser(); anB.fftSize = 16384; anB.smoothingTimeConstant = 0;
    tapNode.connect(anS); tapNode.connect(anB);
    linS = new Float32Array(2048); linB = new Float32Array(8192);
    return true;
  }
  // The filter bank (visualizer-core.js bankWorklet): its own AudioWorklet on the player's sound.
  let bankNode = null, bankFreqs = null, bankDb = null, bankLv = null, bankKey = '', bankBusy = false;
  const bankCtxs = new WeakSet(); // audio contexts with the module added
  async function bankStart(c) {
    if (bankBusy || !anCtx || !tapNode) return;
    bankBusy = true;
    try {
      if (!bankCtxs.has(anCtx)) {
        const url = URL.createObjectURL(new Blob([VC.bankWorklet()], { type: 'text/javascript' }));
        try { await anCtx.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
        bankCtxs.add(anCtx);
      }
      if (bankNode || !tapNode) return;
      const node = new AudioWorkletNode(anCtx, 'nabbit-bank', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], channelCount: 2, channelCountMode: 'explicit', processorOptions: { bpo: Number(c.bpo) || 24, release: c.release / 1000 } });
      node.port.onmessage = (e) => {
        if (e.data.freqs) { bankFreqs = e.data.freqs; bankLv = new Float32Array(bankFreqs.length); bankDb = null; }
        else if (e.data.db) bankDb = e.data.db;
      };
      tapNode.connect(node);
      node.connect(anCtx.destination); // (silent: it only listens; connected so it keeps running)
      bankNode = node;
      bankKey = `${c.bpo}|${c.release}`;
    } catch (e) { console.warn('[visualizer] filter bank:', e); } finally { bankBusy = false; }
  }
  function bankStop() {
    if (!bankNode) return;
    try { if (tapNode) tapNode.disconnect(bankNode); } catch { /* gone */ }
    try { bankNode.disconnect(); } catch { /* gone */ }
    try { bankNode.port.postMessage({ stop: true }); } catch { /* gone */ } // its processor ends (process → false)
    bankNode.port.onmessage = null;
    bankNode = null; bankFreqs = null; bankDb = null; bankLv = null; bankKey = '';
  }
  const bankOn = () => !!(bankNode && bankFreqs && bankLv);
  const bankBand = (f0, f1) => { let s0 = 0, c0 = 0; for (let k = 0; k < bankFreqs.length; k++) if (bankFreqs[k] >= f0 && bankFreqs[k] < f1) { s0 += bankLv[k]; c0++; } return c0 ? s0 / c0 : 0; };
  function unlisten() {
    bankStop();
    // Only ours: the effects chain feeds the tap, and nothing else listens to it.
    if (tapNode) for (const n of [an, split, anS, anB]) { try { if (n) tapNode.disconnect(n); } catch { /* gone */ } }
    // Every connection of ours goes, the splitter's to its two analysers too: an analyser still fed
    // (even by a silent splitter) is run by the audio thread for good, and every opening left two more
    // behind (the app slowed down the more the visualizer was opened and closed).
    for (const n of [split, an, anL, anR, anS, anB]) { try { if (n) n.disconnect(); } catch { /* gone */ } }
    an = anL = anR = tapNode = split = anS = anB = null;
  }
  const song = { title: '', artist: '', album: '', cover: null };
  let songOf = null;
  function readSong() {
    const t = window.Player && window.Player.current;
    if (t === songOf) return;
    songOf = t;
    Object.assign(song, { title: (t && t.title) || '', artist: (t && t.artist) || '', album: (t && t.album) || '', cover: null });
    // The cover as the player has it (else as the Now playing panel shows it).
    const shown = () => { const m = /url\(["']?(.*?)["']?\)/.exec(getComputedStyle(document.getElementById('lp-cover') || document.body).backgroundImage || ''); return m ? m[1] : null; };
    if (t && window.Player.cover) window.Player.cover(t).then((u) => { if (songOf === t) song.cover = u || shown(); }).catch(() => { if (songOf === t) song.cover = shown(); });
  }
  const sound = { time: 0, dt: 0, playing: false, sampleRate: 48000, spectrum: spec, wave, left, right, level: 0, bass: 0, mid: 0, treble: 0, beat: 0, song,
    bins(n, fmin = 30, fmax = 16000) {
      n = Math.max(1, Math.min(2048, n | 0));
      const k = `${n}|${fmin}|${fmax}`;
      if (!binsBuf.has(k)) { if (binsBuf.size > 8) binsBuf.clear(); binsBuf.set(k, new Float32Array(n)); }
      if (bankOn()) return VC.bankBins(bankFreqs, bankLv, n, fmin, fmax, binsBuf.get(k));
      return VC.logBins(spec, this.sampleRate, FFT, n, fmin, fmax, binsBuf.get(k));
    },
    /** CAVA-style bars (visualizer-core.js cavaBars): n bars of linear magnitude (not 0 … 1: put them
     *  through VisualizerCore.cavaFilter), fmin … fmax, the long FFT below bassCut. */
    cava(n, fmin = 30, fmax = 16000, bassCut = 200) {
      n = Math.max(1, Math.min(512, n | 0));
      const k = `c${n}|${fmin}|${fmax}|${bassCut}`;
      if (!binsBuf.has(k)) { if (binsBuf.size > 8) binsBuf.clear(); binsBuf.set(k, new Float32Array(n)); }
      const out = binsBuf.get(k);
      if (!this.playing || !anS) { out.fill(0); return out; }
      linear();
      return VC.cavaBars(linS, 4096, linB, 16384, this.sampleRate, n, fmin, fmax, bassCut, out);
    },
    /** The filter bank, when it's the analyzer: { freqs (Hz), levels (0 … 1) }, else null. */
    get bank() { return bankOn() ? { freqs: bankFreqs, levels: bankLv } : null; } };
  function hear(t, dt, c) {
    frameNo++;
    const live = listen() && !!(window.PlayerFx && window.PlayerFx.playing);
    sound.time = t; sound.dt = dt; sound.playing = live;
    if (!live) {
      // Silence: everything falls away smoothly.
      for (let i = 0; i < spec.length; i++) spec[i] = smooth[i] *= 0.9;
      wave.fill(0); left.fill(0); right.fill(0);
      sound.level *= 0.9; sound.bass *= 0.9; sound.mid *= 0.9; sound.treble *= 0.9; sound.beat = 0;
      if (bankLv) for (let i = 0; i < bankLv.length; i++) bankLv[i] *= 0.9;
      return;
    }
    sound.sampleRate = anCtx.sampleRate;
    an.getFloatFrequencyData(specDb);
    an.getFloatTimeDomainData(wave);
    anL.getFloatTimeDomainData(left); anR.getFloatTimeDomainData(right);
    const g = c.gain, k = c.smooth;
    // dB → 0 … 1 (−90 … −10 dB), times the sensitivity, smoothed over time.
    for (let i = 0; i < spec.length; i++) {
      const v = Math.min(1, Math.max(0, (specDb[i] + 90) / 80) * g);
      smooth[i] = smooth[i] * k + v * (1 - k);
      spec[i] = smooth[i];
    }
    if (g !== 1) for (const b of [wave, left, right]) for (let i = 0; i < b.length; i++) b[i] *= g;
    let e = 0;
    for (let i = 0; i < wave.length; i++) e += wave[i] * wave[i];
    sound.level = Math.min(1, Math.sqrt(e / wave.length) * 2.5);
    const sr = sound.sampleRate;
    // The filter bank: started (or set again) to match the settings, its levels in 0 … 1.
    if (c.analyzer === 'bank') {
      const want = `${c.bpo}|${c.release}`;
      if (!bankNode) bankStart(c);
      else if (want !== bankKey) { bankKey = want; bankNode.port.postMessage({ bpo: Number(c.bpo) || 24, release: c.release / 1000 }); }
      if (bankDb && bankLv && bankDb.length === bankLv.length) {
        // dB → 0 … 1: the top at −15 dB, the bottom Range below it (narrower bands hold less: evened out,
        // so the levels look alike whatever the bands per octave), on about the FFT's scale.
        const range = c.dbFloor, adj = 15 + 10 * Math.log10((Number(c.bpo) || 24) / 24);
        for (let i = 0; i < bankLv.length; i++) {
          const v = Math.min(1, Math.max(0, (bankDb[i] + adj + range) / range) * g);
          bankLv[i] = bankLv[i] * k + v * (1 - k);
        }
      }
    } else if (bankNode) bankStop();
    if (bankOn()) {
      sound.bass = bankBand(30, 250); sound.mid = bankBand(250, 4000); sound.treble = bankBand(4000, 16000);
      sound.beat = beats.step(bankBand(40, 160), t, c.beat);
    } else {
      sound.bass = VC.band(spec, sr, FFT, 30, 250);
      sound.mid = VC.band(spec, sr, FFT, 250, 4000);
      sound.treble = VC.band(spec, sr, FFT, 4000, 16000);
      sound.beat = beats.step(VC.band(spec, sr, FFT, 40, 160), t, c.beat);
    }
  }

  // ---------- The view ----------
  let box = null, stage = null, canvas = null, top = null, pick = null, panel = null, empty = null, errBox = null;
  let noteBox = null, noteText = '';
  const images = new Map(); // id → Promise<HTMLImageElement | null>
  function loadImage(id) {
    if (!id || !window.api.visImageGet) return Promise.resolve(null);
    if (!images.has(id)) {
      images.set(id, window.api.visImageGet(id).then((u) => new Promise((ok) => {
        if (!u) { ok(null); return; }
        const im = new Image();
        im.onload = () => ok(im); im.onerror = () => ok(null);
        im.src = u;
      })).catch(() => null));
      if (images.size > 12) images.delete(images.keys().next().value);
    }
    return images.get(id);
  }
  function showNote(text) {
    noteText = String(text || '');
    if (!noteBox) return;
    noteBox.textContent = noteText;
    noteBox.classList.toggle('hidden', !noteText);
  }
  let cur = null, view = null, raf = 0, rafWin = window, t0 = 0, lastT = 0, lastDraw = 0, barHome = null, idle = 0;
  // Popped out (popout.js): its window; the play bar stays in the app's window then.
  let popWin = null, popBtn = null;
  const W = () => (box && box.ownerDocument.defaultView) || window; // the window it's drawn in
  const runLoop = () => { rafWin.cancelAnimationFrame(raf); rafWin = W(); raf = rafWin.requestAnimationFrame(frame); };
  function placeBar() {
    const lb = $('lp-bar');
    if (!lb) return;
    if (box && !popWin) {
      if (lb.parentElement !== box) { barHome = { parent: lb.parentElement, next: lb.nextSibling }; box.append(lb); lb.classList.add('in-fsl', 'in-vis'); }
    } else if (barHome && lb.parentElement !== barHome.parent) {
      barHome.parent.insertBefore(lb, barHome.next && barHome.next.parentNode === barHome.parent ? barHome.next : null);
      lb.classList.remove('in-fsl', 'in-vis');
      barHome = null;
    }
  }
  function fillPick() {
    if (!pick) return;
    pick.replaceChildren();
    if (!defs.size) { pick.append(h('option', null, 'No visualizers yet')); pick.disabled = true; return; }
    pick.disabled = false;
    // (plug-ins' in a group of their own, first)
    const own = [...defs.values()].filter((d) => !d.plugin), theirs = [...defs.values()].filter((d) => d.plugin);
    const add = (to, list) => { for (const d of list) { const o = h('option', null, d.name); o.value = d.id; if (d.plugin) o.title = `From ${d.plugin}`; to.append(o); } };
    if (theirs.length) { const a = h('optgroup'), b = h('optgroup'); a.label = 'From your plug-ins'; b.label = 'Nabbit'; add(a, theirs); add(b, own); pick.append(a, b); } else add(pick, own);
    pick.value = cur ? cur.id : '';
  }
  function open() {
    if (box) return;
    box = h('div', 'vis');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', 'Visualizer');
    stage = h('div', 'vis-stage');
    empty = h('div', 'vis-empty');
    empty.append(h('b', null, 'No visualizers yet'), h('span', null, 'They go in src/visualizers/ (see src/visualizer.js for how). The sound and the Parameters window are ready for them.'));
    errBox = h('pre', 'vis-err hidden');
    noteBox = h('div', 'vis-note hidden');
    top = h('div', 'vis-top');
    pick = h('select', 'vis-pick');
    pick.setAttribute('aria-label', 'Visualizer');
    pick.onchange = () => use(pick.value);
    const params = h('button', 'vis-b', 'Parameters');
    params.type = 'button';
    params.onclick = () => (panel ? closePanel() : openPanel());
    tuneBtn = h('button', 'vis-b hidden', 'Tuning');
    tuneBtn.type = 'button';
    tuneBtn.title = 'How it reacts, in detail (the numbers behind the look)';
    tuneBtn.onclick = () => (tunePanel ? closeTune() : openTune());
    respBtn = h('button', 'vis-b', 'Response');
    respBtn.type = 'button';
    respBtn.title = 'Boxes on the spectrum that move the settings (R)';
    respBtn.onclick = () => (respPanel ? closeResp() : openResp());
    const full = h('button', 'vis-b', 'Full screen');
    full.type = 'button';
    full.onclick = () => setFull(!fullOn);
    popBtn = h('button', 'vis-b', 'Pop out');
    popBtn.type = 'button';
    popBtn.title = 'In a window of its own (another screen, …); again to put it back';
    popBtn.onclick = () => (popWin ? popIn() : popOut());
    const x = h('button', 'fsl-x', '✕');
    x.type = 'button'; x.title = 'Close (Esc)'; x.setAttribute('aria-label', 'Close the visualizer');
    x.onclick = close;
    top.append(h('span', 'vis-name', 'Visualizer'), pick, ...presetUI(), params, tuneBtn, respBtn, full, popBtn, h('span', 'vis-gap'), x);
    box.append(stage, empty, errBox, noteBox, top);
    box.addEventListener('mousemove', wake);
    box.addEventListener('dblclick', (e) => { if (e.target === stage || e.target === canvas) full.click(); });
    document.body.append(box);
    // (Nabbit and his pet stay behind it: the visualizer is the whole window)
    document.body.classList.add('vis-on');
    $('lp-vis') && $('lp-vis').setAttribute('aria-pressed', 'true');
    placeBar();
    fillPick();
    use(saved.current && defs.has(saved.current) ? saved.current : (defs.keys().next().value || ''));
    if (saved.panelOpen) openPanel();
    if (saved.tuneOpen) openTune();
    if (saved.respOpen) openResp();
    wake();
    t0 = lastT = performance.now();
    runLoop();
  }
  // ---------- Popped out (popout.js) ----------
  // The whole visualizer moves into a window of its own (its panels too); the one playing starts again
  // there (MilkDrop's frame can't move while running). Closing that window closes the visualizer;
  // "Back in window" puts it back over the app.
  function moveTo(doc) {
    const id = cur && cur.id;
    stop();
    doc.body.append(box);
    if (id) use(id);
    runLoop();
  }
  function popOut() {
    if (!box || popWin || !window.NabbitPop) return;
    const w = window.NabbitPop.open('visualizer', { title: 'Nabbit · Visualizer', width: 960, height: 560, onClose: () => { popWin = null; close(); } });
    if (!w) return;
    if (fullOn) setFull(false);
    popWin = w;
    document.body.classList.remove('vis-on', 'vis-idle');
    placeBar(); // the play bar stays in the app
    w.document.body.classList.add('vis-on');
    moveTo(w.document);
    popBtn.textContent = 'Back in window';
    $('lp-vis') && $('lp-vis').setAttribute('aria-pressed', 'false');
    wake();
  }
  function popIn() {
    if (!box || !popWin) return;
    popWin = null;
    moveTo(document);
    window.NabbitPop.close('visualizer', true);
    document.body.classList.add('vis-on');
    placeBar();
    popBtn.textContent = 'Pop out';
    $('lp-vis') && $('lp-vis').setAttribute('aria-pressed', 'true');
    wake();
  }
  function close() {
    if (!box) return;
    rafWin.cancelAnimationFrame(raf); raf = 0;
    if (popWin) { popWin = null; window.NabbitPop.close('visualizer', true); }
    stop();
    closePanel(true);
    closeTune(true);
    closeResp(true);
    const was = box;
    box = null;
    placeBar();
    was.remove();
    stage = canvas = top = pick = empty = errBox = noteBox = tuneBtn = respBtn = presetSel = presetSave = presetDel = presetName = popBtn = null;
    unlisten();
    document.body.classList.remove('vis-on', 'vis-idle');
    $('lp-vis') && $('lp-vis').setAttribute('aria-pressed', 'false');
    if (fullOn) setFull(false);
  }
  const toggle = () => (box ? close() : open());
  // The controls hide when the mouse rests (and come back when it moves).
  function wake() {
    if (!box) return;
    const body = box.ownerDocument.body;
    body.classList.remove('vis-idle');
    clearTimeout(idle);
    idle = setTimeout(() => { if (box && !panel && !top.matches(':hover') && !(barHome && $('lp-bar').matches(':hover'))) box.ownerDocument.body.classList.add('vis-idle'); }, 2500);
  }

  // ---------- Running one ----------
  function stop() {
    if (cur && view && cur.dispose) { try { cur.dispose(view); } catch (e) { console.warn('[visualizer]', e); } }
    if (canvas) { canvas.remove(); if (canvas.tagName === 'CANVAS') canvas.width = canvas.height = 0; } // (its memory now, not whenever it's collected)
    cur = view = canvas = null;
    showNote('');
  }
  function fail(e, where) {
    console.error(`[visualizer ${cur ? cur.id : ''}] ${where}:`, e);
    if (errBox) { errBox.textContent = `${cur ? cur.name : 'The visualizer'} stopped (${where}):\n${(e && (e.stack || e.message)) || e}`; errBox.classList.remove('hidden'); }
    if (cur && view && cur.dispose) { try { cur.dispose(view); } catch { /* already broken */ } }
    view = null; // cur stays picked; nothing more is drawn until it's picked again (or reloaded)
  }
  function use(id) {
    stop();
    if (errBox) errBox.classList.add('hidden');
    const d = defs.get(id);
    if (empty) empty.classList.toggle('hidden', !!d);
    if (!d) { if (panel) paintPanel(); return; }
    saved.current = id; store();
    cur = d;
    const dom = d.context === 'dom';
    canvas = h(dom ? 'div' : 'canvas', dom ? 'vis-canvas vis-dom' : 'vis-canvas');
    stage.append(canvas);
    let ctx = null;
    if (!dom) {
      try {
        ctx = d.context === '2d' ? canvas.getContext('2d') : canvas.getContext(d.context, { antialias: true, preserveDrawingBuffer: false, premultipliedAlpha: false });
      } catch (e) { ctx = null; }
    }
    view = { canvas: dom ? null : canvas, el: dom ? canvas : null, ctx, gl: d.context === '2d' || dom ? null : ctx, width: 0, height: 0, dpr: 1, params: paramsOf(d), tune: tuneOf(d), state: {}, def: d };
    if (tuneBtn) tuneBtn.classList.toggle('hidden', !d.tuning.length);
    if (tunePanel) { if (d.tuning.length) paintTune(); else closeTune(true); }
    respOut = []; respLive = []; respSel = 0;
    if (respPanel) paintResp();
    const me = view;
    Object.assign(view, {
      get common() { return common(); },
      set(key, val) {
        const pd = d.params.find((x) => x.key === key);
        if (!pd || view !== me) return;
        val = VC.value(pd, val);
        me.params[key] = val;
        if (!pd.transient) { (saved.params[d.id] || (saved.params[d.id] = {}))[key] = val; store(); }
        const row = rows.get(key);
        if (row && row._set) row._set(val);
      },
      // Many at once (shown, not kept: for transient ones).
      setMany(map) { for (const [k, val] of Object.entries(map || {})) me.set(k, val); },
      // Parameters changed in shape (their default, range, list …): { key: { default, min, max, options … } }.
      redefine(map) {
        let any = false;
        for (const [key, patch] of Object.entries(map || {})) {
          const i = d.params.findIndex((x) => x.key === key);
          if (i < 0) continue;
          const np = VC.normParam({ ...d.params[i], ...patch });
          if (!np) continue;
          const was = d.params[i];
          d.params[i] = np;
          if (view === me) me.params[key] = VC.value(np, me.params[key]);
          // The window's row changed in place where it can be (painting it all again would lose
          // where its lists are scrolled to).
          const row = rows.get(key);
          if (!(row && row._redef && was.type === np.type && row._redef(np))) any = true;
        }
        if (any && panel && cur === d) paintPanel();
      },
      setOptions(key, options) { me.redefine({ [key]: { options } }); },
      note(text) { if (view === me) showNote(text); },
      // A readout parameter's line (shown live in the window while it's open; not kept).
      readout(key, text) {
        if (view !== me) return;
        me.params[key] = String(text || '');
        const row = rows.get(key);
        if (row && row._show && panel && cur === d) row._show(me.params[key]);
      },
      // A picture chosen with an image parameter (its id) → an <img> once loaded, or null.
      image(id) { return loadImage(id); },
    });
    if (!dom && !ctx) { fail(new Error(`This computer can't make a ${d.context} canvas.`), 'setup'); return; }
    size(true);
    try { if (d.setup) d.setup(view); } catch (e) { fail(e, 'setup'); return; }
    if (panel) paintPanel();
    if (pick) pick.value = id;
    fillPresets();
  }
  function size(quiet) {
    if (!canvas || !view) return;
    const k = Number(common().res) || 1;
    const dpr = k === 2 ? (W().devicePixelRatio || 1) : k;
    const w = Math.max(1, Math.round(stage.clientWidth * dpr)), hh = Math.max(1, Math.round(stage.clientHeight * dpr));
    if (w === view.width && hh === view.height && dpr === view.dpr) return;
    if (view.canvas) { canvas.width = w; canvas.height = hh; }
    view.width = w; view.height = hh; view.dpr = dpr;
    if (!quiet && cur.resize) { try { cur.resize(view); } catch (e) { fail(e, 'resize'); } }
  }
  function frame(now) {
    if (!box) return;
    raf = rafWin.requestAnimationFrame(frame);
    const c = common();
    const fps = Number(c.fps) || 0;
    if (fps && now - lastDraw < 1000 / fps - 2) return;
    lastDraw = now;
    const dt = Math.min(0.25, (now - lastT) / 1000);
    lastT = now;
    readSong();
    hear((now - t0) / 1000, dt, c);
    if (!cur || !view) return;
    const was = view.width;
    size(false);
    if (!view) return;
    if (was === 0 && cur.resize) { try { cur.resize(view); } catch (e) { fail(e, 'resize'); return; } }
    // The Response boxes move settings: drawn with those, your own left as they are.
    let drawn = view.params;
    try { drawn = respStep(view.params, dt); } catch (e) { console.warn('[visualizer] response:', e); }
    try { cur.draw(view, sound, drawn); } catch (e) { fail(e, 'draw'); }
    if (respPanel) drawResp();
    if (tunePanel && cur && cur.tuneGraph && view) drawGraph();
  }

  // ---------- The Parameters window ----------
  // ---------- Full screen (main.js 'win-fullscreen': a glass window can't use the page's own) ----------
  let fullOn = false;
  function setFull(on) {
    // Popped out: that window's own full screen.
    if (popWin && box) {
      const d = box.ownerDocument;
      return (d.fullscreenElement ? d.exitFullscreen() : d.documentElement.requestFullscreen()).catch(() => {});
    }
    const api = window.api;
    fullOn = !!on;
    if (api && api.winFullscreen) return api.winFullscreen(on).then((r) => { fullOn = !!r; }, () => {});
    return (on ? document.documentElement.requestFullscreen() : document.fullscreenElement ? document.exitFullscreen() : Promise.resolve()).catch(() => {});
  }

  // ---------- Presets (the top bar's Preset menu): every setting of a visualizer under a name ----------
  // Its Parameters, Tuning, Audio & display and Response boxes, kept for each visualizer
  // (saved.presets[id] = [{ name, data }]). "Default" is the visualizer as it comes; then its built-in
  // ones (def.presets: [{ name, data }], the same shape: chosen as "b:<name>", can't be deleted, and
  // saving one keeps your copy under that name); then yours.
  let presetSel = null, presetSave = null, presetDel = null, presetName = null;
  const presetsOf = (d = cur) => { saved.presets = saved.presets || {}; return d ? saved.presets[d.id] || (saved.presets[d.id] = []) : []; };
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const builtIns = (d = cur) => (d && Array.isArray(d.presets) ? d.presets : []);
  const findPreset = (v) => (String(v).startsWith('b:') ? builtIns().find((p) => p.name === v.slice(2)) : presetsOf().find((p) => p.name === v));
  function presetData() {
    const params = {};
    for (const p of cur.params) if (!p.transient) params[p.key] = view ? view.params[p.key] : paramsOf(cur)[p.key];
    const R = respOf();
    return { params, tuning: { ...(view ? view.tune : tuneOf(cur)) }, common: { ...common() }, response: clone({ adj: R.adj, ranges: R.ranges }) };
  }
  // A preset in use (null: the defaults): every setting replaced, and the visualizer told.
  function applyPreset(data) {
    const d = cur;
    if (!d) return;
    saved.params[d.id] = data ? { ...data.params } : {};
    saved.tuning = saved.tuning || {};
    saved.tuning[d.id] = data ? { ...data.tuning } : {};
    saved.commonBy[d.id] = data ? { ...data.common } : {};
    saved.response = saved.response || {};
    const resp = data ? clone(data.response || { adj: {}, ranges: [] }) : d.responseDefaults ? clone(d.responseDefaults) : { adj: {}, ranges: [] };
    resp.instant = true;
    saved.response[d.id] = resp;
    store();
    respOut = []; respLive = []; respSel = 0;
    beats = VC.beatFinder();
    if (view) {
      const was = view.params;
      view.params = paramsOf(d);
      for (const p of d.params) if (p.transient) view.params[p.key] = was[p.key];
      view.tune = tuneOf(d);
      if (d.change) {
        // The kept ones (a MilkDrop preset) first, then the rest.
        const order = [...d.params].filter((p) => !p.transient).sort((a, b) => (b.keep ? 1 : 0) - (a.keep ? 1 : 0));
        for (const p of order) { try { d.change(view, p.key, view.params[p.key]); } catch (e) { fail(e, 'change'); break; } }
      }
    }
    if (panel) paintPanel();
    if (tunePanel) paintTune();
    if (respPanel) paintResp();
  }
  function fillPresets() {
    if (!presetSel || !cur) return;
    const list = presetsOf();
    presetSel.replaceChildren();
    const o0 = h('option', null, 'Default'); o0.value = ''; presetSel.append(o0);
    for (const p of builtIns()) { const o = h('option', null, p.name); o.value = `b:${p.name}`; presetSel.append(o); }
    for (const p of list) { const o = h('option', null, p.name); o.value = p.name; presetSel.append(o); }
    saved.presetSel = saved.presetSel || {};
    const want = saved.presetSel[cur.id] || '';
    presetSel.value = want && findPreset(want) ? want : '';
    if (presetDel) presetDel.disabled = !presetSel.value || presetSel.value.startsWith('b:');
  }
  function presetUI() {
    presetSel = h('select', 'vis-pick vis-preset');
    presetSel.setAttribute('aria-label', 'Preset');
    presetSel.title = 'Every setting of this visualizer, saved under a name';
    presetSel.onchange = () => {
      const name = presetSel.value, p = name ? findPreset(name) : null;
      saved.presetSel = saved.presetSel || {};
      saved.presetSel[cur.id] = name;
      applyPreset(p ? clone(p.data) : null);
      if (presetDel) presetDel.disabled = !name || name.startsWith('b:');
    };
    presetSave = h('button', 'vis-b', 'Save preset');
    presetSave.type = 'button';
    presetSave.title = 'Save every setting as a preset (a name already there is replaced)';
    presetName = h('input', 'vis-preset-name hidden');
    presetName.type = 'text'; presetName.placeholder = 'Preset name'; presetName.maxLength = 60; presetName.spellcheck = false;
    const done = (keep) => {
      const name = presetName.value.trim();
      presetName.classList.add('hidden'); presetSave.textContent = 'Save preset';
      if (!keep || !name || !cur) return;
      if (/^default$/i.test(name)) { presetName.value = ''; return; }
      const list = presetsOf(), data = presetData(), at = list.findIndex((p) => p.name === name);
      if (at >= 0) list[at].data = data; else list.push({ name, data });
      saved.presetSel = saved.presetSel || {};
      saved.presetSel[cur.id] = name;
      store(); fillPresets();
    };
    presetSave.onclick = () => {
      if (!presetName.classList.contains('hidden')) { done(true); return; }
      presetName.value = (presetSel.value || '').replace(/^b:/, '');
      presetName.classList.remove('hidden'); presetSave.textContent = 'Save';
      presetName.focus(); presetName.select();
    };
    presetName.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); done(true); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(false); } };
    presetDel = h('button', 'vis-b', 'Delete');
    presetDel.type = 'button';
    presetDel.title = 'Delete this preset (the settings stay as they are)';
    presetDel.onclick = () => {
      const name = presetSel.value;
      if (!name || !cur || name.startsWith('b:')) return;
      const list = presetsOf(), at = list.findIndex((p) => p.name === name);
      if (at >= 0) list.splice(at, 1);
      saved.presetSel[cur.id] = '';
      store(); fillPresets();
    };
    return [presetSel, presetName, presetSave, presetDel];
  }

  // ---------- The Response window (after the idea of Sound Keys) ----------
  // Boxes drawn on the spectrum: how much of a box the bars fill drives one of the visualizer's
  // settings (more filled, a bigger effect). Each box: its frequencies (left / right) and levels
  // (bottom / top); Average of the bars, their Peak, or a Trigger (all or nothing); how its effect
  // falls away; the setting it moves and from what to what (added to your setting, or in place of
  // it). Kept for each visualizer (saved.response[id]).
  const RN = 72; // bars across 20 Hz … 20 kHz
  const respBars = new Float32Array(RN), respRaw = new Float32Array(RN);
  let respPanel = null, respBtn = null, respSel = 0, respOut = [], respLive = [], respAvg = [];
  const respChecked = new WeakSet();
  const RESP_COLORS = ['#4caf50', '#ffb300', '#29b6f6', '#ef5350', '#ab47bc', '#26a69a', '#ff7043', '#d4e157'];
  const respOf = (d = cur) => {
    if (!d) return { adj: {}, ranges: [] };
    saved.response = saved.response || {};
    // (a visualizer can come with boxes of its own: def.responseDefaults, until you change them)
    const r = saved.response[d.id] || (saved.response[d.id] = d.responseDefaults ? JSON.parse(JSON.stringify(d.responseDefaults)) : { adj: {}, ranges: [] });
    // Made safe once, in place: the window's controls hold these very objects (new copies each frame
    // would leave a change made there going nowhere).
    if (!respChecked.has(r)) {
      r.ranges = (r.ranges || []).map(VC.normRange);
      // No smoothing on the responses (once, for boxes made before): they follow the sound at once.
      if (!r.instant) { for (const x of r.ranges) x.falloff = 'instant'; r.instant = true; if (r.adj) delete r.adj.q; }
      respChecked.add(r);
    }
    r.adj = r.adj || {};
    return r;
  };
  const ADJ = VC.normParams([
    { key: 'fall', label: 'Fall (ms)', type: 'int', min: 0, max: 1000, step: 5, default: 0, group: 'Spectrum', hint: 'How long a bar takes to fall (0: instant). The boxes read this spectrum, whatever the visualizer\'s own sound settings are' },
    { key: 'range', label: 'Range (dB)', type: 'int', min: 20, max: 120, step: 1, default: 70, group: 'Spectrum', hint: 'From the quietest level shown to the top' },
    { key: 'scale', label: 'Scale', type: 'range', min: 0.1, max: 5, step: 0.01, default: 1, group: 'Spectrum' },
    { key: 'sub', label: 'Sub bass', type: 'range', min: 0, max: 4, step: 0.01, default: 1, group: 'Spectrum', hint: 'Below 60 Hz' },
    { key: 'bass', label: 'Bass', type: 'range', min: 0, max: 4, step: 0.01, default: 1, group: 'Spectrum', hint: '60 … 250 Hz' },
    { key: 'mid', label: 'Mid', type: 'range', min: 0, max: 4, step: 0.01, default: 1, group: 'Spectrum', hint: '250 Hz … 4 kHz' },
    { key: 'treble', label: 'Treble', type: 'range', min: 0, max: 4, step: 0.01, default: 1, group: 'Spectrum', hint: 'Above 4 kHz' },
  ]);
  const respTargets = (d = cur) => (d ? d.params.filter((p) => (p.type === 'range' || p.type === 'int') && !p.transient) : []);
  // Each frame: the response spectrum, each box's output, and the settings it moves (→ the params drawn with).
  function respStep(base, dt) {
    const R = respOf();
    if (!R.ranges.length && !respPanel) return base;
    const adj = VC.values(ADJ, R.adj);
    // Its own spectrum, straight from the sound (the long FFT below 250 Hz, the medium one above): the
    // same for every visualizer, whatever its own analyzer, smoothing or sensitivity.
    const span = Math.log(VC.RESP_FMAX / VC.RESP_FMIN);
    const live = sound.playing && !!anS;
    if (live) linear();
    const kFall = adj.fall > 0 ? Math.exp(-dt / (adj.fall / 1000)) : 0;
    const sr = sound.sampleRate;
    for (let i = 0; i < RN; i++) {
      const f0 = VC.RESP_FMIN * Math.exp((i / RN) * span), f1 = VC.RESP_FMIN * Math.exp(((i + 1) / RN) * span);
      let v = 0;
      if (live) {
        const big = f1 <= 250, arr = big ? dbB : dbS, hz = sr / (big ? 16384 : 4096);
        const a0 = Math.max(1, Math.floor(f0 / hz)), a1 = Math.min(arr.length - 1, Math.max(a0, Math.floor(f1 / hz)));
        let m = -200;
        for (let k = a0; k <= a1; k++) if (arr[k] > m) m = arr[k];
        if (a1 === a0 && a0 + 1 < arr.length) { const t = f0 / hz - a0; m = arr[a0] + (arr[a0 + 1] - arr[a0]) * Math.max(0, Math.min(1, t)); }
        v = Math.max(0, (m + adj.range + 10) / adj.range);
      }
      const fc = Math.sqrt(f0 * f1);
      const g = fc < 60 ? adj.sub : fc < 250 ? adj.bass : fc < 4000 ? adj.mid : adj.treble;
      v = Math.min(1, v * g * adj.scale);
      respRaw[i] = Math.max(v, respRaw[i] * kFall);
      respBars[i] = respRaw[i];
    }
    const out = { ...base };
    const targets = respTargets();
    R.ranges.forEach((r, i) => {
      let fill = r.on ? VC.rangeFill(r, respBars) : 0;
      if (r.type === 'hit') { const [o, avg] = VC.rangeHit(fill, respAvg[i] ?? fill, dt); respAvg[i] = avg; fill = o; }
      respLive[i] = fill;
      respOut[i] = VC.rangeFall(fill, respOut[i] || 0, r, dt);
      if (!r.on) return;
      // Each response in the box's group moves its setting.
      for (const o of r.outs) {
        const t = o.on && targets.find((p) => p.key === o.target);
        if (!t) continue;
        const v = VC.rangeOut(o, respOut[i]);
        out[t.key] = VC.value(t, o.mode === 'set' ? v : (out[t.key] ?? t.default) + v);
      }
    });
    respOut.length = R.ranges.length; respLive.length = R.ranges.length;
    return out;
  }
  function openResp() {
    if (!box || respPanel || !cur) return;
    respPanel = h('div', 'vis-panel vis-resp');
    respPanel.setAttribute('role', 'dialog');
    respPanel.setAttribute('aria-label', 'Visualizer response');
    box.append(respPanel);
    paintResp();
    const p = saved.respPanel;
    if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) { respPanel.style.left = `${p.x}px`; respPanel.style.top = `${p.y}px`; }
    saved.respOpen = true; store();
    if (box) box.ownerDocument.body.classList.remove('vis-idle');
  }
  function closeResp(keepFlag) {
    if (!respPanel) return;
    respPanel.remove(); respPanel = null;
    if (!keepFlag) { saved.respOpen = false; store(); }
    wake();
  }
  // The spectrum canvas: where things are.
  const RC = { W: 1040, H: 440, meters: 130 }; // canvas pixels; the meters on the right
  const rx = (f) => (Math.log(f / VC.RESP_FMIN) / Math.log(VC.RESP_FMAX / VC.RESP_FMIN)) * (RC.W - RC.meters);
  const rf = (x) => VC.RESP_FMIN * (VC.RESP_FMAX / VC.RESP_FMIN) ** Math.min(1, Math.max(0, x / (RC.W - RC.meters)));
  const ry = (v) => RC.H - 24 - v * (RC.H - 34);
  const rv = (y) => Math.min(1, Math.max(0, (RC.H - 24 - y) / (RC.H - 34)));
  function drawResp() {
    const cv = respPanel && respPanel.querySelector('.vis-resp-cv');
    if (!cv) return;
    const c = cv.getContext('2d'), W = RC.W - RC.meters, H = RC.H, R = respOf();
    c.clearRect(0, 0, RC.W, H);
    c.fillStyle = 'rgba(10,20,40,.85)'; c.fillRect(0, 0, RC.W, H);
    // Grid: frequencies and levels.
    c.strokeStyle = 'rgba(80,110,255,.25)'; c.lineWidth = 1; c.fillStyle = 'rgba(200,210,255,.6)'; c.font = '18px monospace';
    for (const f of [30, 50, 100, 200, 500, 1000, 2000, 5000, 10000]) { const x = rx(f); c.beginPath(); c.moveTo(x, 0); c.lineTo(x, H - 24); c.stroke(); c.fillText(f >= 1000 ? `${f / 1000}k` : String(f), x + 3, H - 6); }
    for (let k = 1; k < 10; k++) { const y = ry(k / 10); c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); }
    // Bars, red (low) to blue (high).
    const bw = W / RN;
    for (let i = 0; i < RN; i++) {
      const v = respBars[i];
      c.fillStyle = `hsl(${(i / RN) * 240},90%,52%)`;
      c.fillRect(i * bw + 1, ry(v), bw - 2, ry(0) - ry(v));
    }
    // The boxes: filled as full as they are; the chosen one with handles.
    R.ranges.forEach((r, i) => {
      const x0 = rx(r.lo), x1 = rx(r.hi), y0 = ry(r.yHi), y1 = ry(r.yLo);
      const fill = Math.min(1, respLive[i] || 0);
      c.globalAlpha = r.on ? 0.25 : 0.08; c.fillStyle = r.color;
      c.fillRect(x0, y1 - (y1 - y0) * fill, x1 - x0, (y1 - y0) * fill);
      c.globalAlpha = r.on ? 1 : 0.4; c.strokeStyle = r.color; c.lineWidth = i === respSel ? 3 : 2;
      c.strokeRect(x0, y0, x1 - x0, y1 - y0);
      c.fillStyle = r.color; c.fillText(String(i + 1), x0 + 4, y0 + 18);
      if (i === respSel) for (const [hx, hy] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]]) c.fillRect(hx - 6, hy - 6, 12, 12);
      c.globalAlpha = 1;
    });
    // Each box's output, as a meter on the right.
    const mw = RC.meters / Math.max(1, R.ranges.length);
    R.ranges.forEach((r, i) => {
      const o = r.falloff === 'integrate' ? (respOut[i] || 0) % 1 : Math.min(1, respOut[i] || 0);
      const x = W + 10 + i * mw;
      c.fillStyle = 'rgba(255,255,255,.08)'; c.fillRect(x, ry(1), mw - 8, ry(0) - ry(1));
      c.fillStyle = r.color; c.globalAlpha = r.on ? 1 : 0.3; c.fillRect(x, ry(o), mw - 8, ry(0) - ry(o)); c.globalAlpha = 1;
    });
    if (!R.ranges.length) { c.fillStyle = 'rgba(255,255,255,.8)'; c.font = '24px sans-serif'; c.fillText('Drag across the spectrum to draw a box', 24, 44); }
  }
  function paintResp() {
    if (!respPanel || !cur) return;
    const oldBody = respPanel.querySelector('.vis-pb'), keepY = oldBody ? oldBody.scrollTop : 0;
    respPanel.replaceChildren();
    const R = respOf();
    const head = h('div', 'vis-ph');
    head.append(h('b', null, `Response · ${cur.name}`));
    const x = h('button', 'vis-px', '✕');
    x.type = 'button'; x.title = 'Close'; x.onclick = () => closeResp();
    head.append(x);
    head.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      e.preventDefault();
      const r = respPanel.getBoundingClientRect(), b = box.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
      head.setPointerCapture(e.pointerId);
      const mv = (ev) => { const xx = Math.max(0, Math.min(b.width - 120, ev.clientX - b.left - dx)), yy = Math.max(0, Math.min(b.height - 40, ev.clientY - b.top - dy)); respPanel.style.left = `${xx}px`; respPanel.style.top = `${yy}px`; saved.respPanel = { x: xx, y: yy }; };
      const up = () => { head.removeEventListener('pointermove', mv); head.removeEventListener('pointerup', up); store(); };
      head.addEventListener('pointermove', mv); head.addEventListener('pointerup', up);
    });
    respPanel.append(head);
    const body = h('div', 'vis-pb');
    const cv = h('canvas', 'vis-resp-cv');
    cv.width = RC.W; cv.height = RC.H;
    body.append(cv, h('p', 'vis-desc', 'Drag across the spectrum to draw a box; drag a box to move it, its corners to reshape it. The more the bars fill a box, the more its setting moves (the meters on the right). Delete removes the chosen box.'));
    boxDrag(cv);
    // The boxes, as tabs.
    const tabs = h('div', 'vis-resp-tabs');
    R.ranges.forEach((r, i) => {
      const t = h('button', `vis-b${i === respSel ? ' on' : ''}`, `${i + 1}`);
      t.type = 'button'; t.style.borderColor = r.color;
      t.title = `Box ${i + 1}${r.outs.length ? ` → ${r.outs.map((o) => (respTargets().find((p) => p.key === o.target) || {}).label || o.target || '—').join(', ')}` : ''}`;
      if (!r.on) t.classList.add('off');
      t.onclick = () => { respSel = i; paintResp(); };
      tabs.append(t);
    });
    const add = h('button', 'vis-b', '+ Box');
    add.type = 'button'; add.disabled = R.ranges.length >= 8;
    add.onclick = () => { addRange(R, { lo: 40, hi: 120, yLo: 0.45, yHi: 0.9 }); };
    tabs.append(add);
    body.append(tabs);
    // The chosen box's settings, then its group of responses (what it moves).
    const r = R.ranges[respSel];
    if (r) {
      const targets = respTargets();
      const defs = VC.normParams([
        { key: 'on', label: 'Active', type: 'toggle', default: true },
        { key: 'type', label: 'Type', type: 'select', options: [{ value: 'avg', label: 'Average of range' }, { value: 'peak', label: 'Peak of range' }, { value: 'trigger', label: 'On/off trigger' }, { value: 'hit', label: 'Hits only (kicks)' }], default: 'avg', hint: 'Hits only: how far it jumps above what it was a moment ago, so a kick moves it and the bass that\'s always there doesn\'t' },
        { key: 'falloff', label: 'Falloff', type: 'select', options: [{ value: 'instant', label: 'Instant' }, { value: 'linear', label: 'Linear' }, { value: 'exp', label: 'Exponential' }, { value: 'integrate', label: 'None (keeps adding)' }], default: 'instant' },
        { key: 'time', label: 'Falloff time (s)', type: 'range', min: 0.01, max: 10, step: 0.01, default: 0.4 },
        { key: 'lo', label: 'From Hz', type: 'int', min: 20, max: 20000, default: 40 },
        { key: 'hi', label: 'To Hz', type: 'int', min: 20, max: 20000, default: 120 },
        { key: 'yLo', label: 'Bottom', type: 'range', min: 0, max: 1, step: 0.01, default: 0.4 },
        { key: 'yHi', label: 'Top', type: 'range', min: 0, max: 1, step: 0.01, default: 0.9 },
        { key: 'color', label: 'Colour', type: 'color', default: '#4caf50' },
      ]);
      body.append(section(`Box ${respSel + 1}`, defs, { ...r, lo: Math.round(r.lo), hi: Math.round(r.hi) }, (d, v) => {
        r[d.key] = v;
        const outs = r.outs;
        Object.assign(r, VC.normRange(r));
        r.outs = outs;
        store();
        if (d.key === 'on' || d.key === 'color') paintResp();
      }, 'common-resp'));
      r.outs.forEach((o, j) => {
        const t = targets.find((p) => p.key === o.target);
        const span = t ? t.max - t.min : 1;
        const odefs = VC.normParams([
          { key: 'on', label: 'Active', type: 'toggle', default: true },
          { key: 'target', label: 'Moves', type: 'select', options: [{ value: '', label: '(nothing)' }, ...targets.map((p) => ({ value: p.key, label: `${p.group ? `${p.group} · ` : ''}${p.label}` }))], default: '' },
          { key: 'mode', label: 'How', type: 'select', options: [{ value: 'add', label: 'Added to the setting' }, { value: 'set', label: 'In place of the setting' }], default: 'add' },
          { key: 'min', label: 'Empty box', type: 'range', min: t ? -span : -100, max: t ? t.max + span : 100, step: t ? t.step : 0.01, default: 0, hint: 'The value (or what\'s added) when the box is empty' },
          { key: 'max', label: 'Full box', type: 'range', min: t ? -span : -100, max: t ? t.max + span : 100, step: t ? t.step : 0.01, default: 1, hint: 'The value (or what\'s added) when the box is full' },
        ]);
        const sec = section(`Response ${j + 1}${t ? ` · ${t.label}` : ''}`, odefs, o, (d, v) => {
          o[d.key] = v;
          if (d.key === 'target' && v) {
            // A new setting: a quarter of its range added, from nothing.
            const nt = respTargets().find((p) => p.key === v);
            if (nt) { o.mode = 'add'; o.min = 0; o.max = VC.value({ type: 'range', min: -1e6, max: 1e6, step: nt.step }, (nt.max - nt.min) * 0.25); }
          }
          Object.assign(o, VC.normOut(o));
          store();
          if (d.key === 'target') paintResp();
        }, `common-resp-out${j}`);
        const rm = h('button', 'vis-b vis-resp-rm', 'Remove');
        rm.type = 'button';
        rm.onclick = () => { r.outs.splice(j, 1); store(); paintResp(); };
        sec.append(rm);
        sec.classList.add('vis-resp-out');
        body.append(sec);
      });
      const row = h('div', 'vis-resp-tabs');
      const addOut = h('button', 'vis-b', '+ Response');
      addOut.type = 'button'; addOut.title = 'One more setting this box moves';
      addOut.disabled = r.outs.length >= 12;
      addOut.onclick = () => { r.outs.push(VC.normOut({ target: '', mode: 'add', min: 0, max: 1 })); store(); paintResp(); };
      const del = h('button', 'vis-b', 'Delete box');
      del.type = 'button';
      del.onclick = () => { R.ranges.splice(respSel, 1); respSel = Math.max(0, respSel - 1); store(); paintResp(); };
      row.append(addOut, del);
      body.append(row);
    }
    // The spectrum as the boxes see it.
    body.append(section('Spectrum', ADJ, VC.values(ADJ, R.adj), (d, v) => { R.adj[d.key] = v; store(); }, 'common-resp-adj'));
    respPanel.append(body);
    if (keepY) body.scrollTop = keepY;
  }
  function addRange(R, o, paint = true) {
    if (R.ranges.length >= 8) return;
    const used = new Set(R.ranges.map((r) => r.color));
    // (a new box moves the first setting it can, a quarter of its range: change it below)
    const ts = respTargets(), t = ts.find((p) => /bounce|height|diameter|size|zoom|scale|glow/i.test(p.key)) || ts[0];
    R.ranges.push(VC.normRange({ falloff: 'instant', ...o, color: RESP_COLORS.find((c) => !used.has(c)) || RESP_COLORS[0], outs: [{ target: t ? t.key : '', min: 0, max: t ? (t.max - t.min) * 0.25 : 1 }] }));
    respSel = R.ranges.length - 1;
    store();
    if (paint) paintResp();
  }
  // Drawing and shaping boxes on the canvas.
  function boxDrag(cv) {
    const at = (e) => { const r = cv.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * RC.W, ((e.clientY - r.top) / r.height) * RC.H]; };
    cv.addEventListener('pointerdown', (e) => {
      const R = respOf(), [px, py] = at(e);
      if (px > RC.W - RC.meters) return;
      e.preventDefault();
      let mode = 'new', idx = -1, corner = null;
      const sel = R.ranges[respSel];
      if (sel) {
        const xs = [rx(sel.lo), rx(sel.hi)], ys = [ry(sel.yHi), ry(sel.yLo)];
        for (const cx of [0, 1]) for (const cy of [0, 1]) if (Math.abs(px - xs[cx]) < 14 && Math.abs(py - ys[cy]) < 14) { mode = 'corner'; idx = respSel; corner = [cx, cy]; }
      }
      if (mode === 'new') {
        for (let i = R.ranges.length - 1; i >= 0; i--) { const r = R.ranges[i]; if (px >= rx(r.lo) && px <= rx(r.hi) && py >= ry(r.yHi) && py <= ry(r.yLo)) { mode = 'move'; idx = i; break; } }
      }
      if (mode === 'new' && R.ranges.length >= 8) return;
      if (mode === 'new') { addRange(R, { lo: rf(px), hi: rf(px + 1), yLo: rv(py), yHi: rv(py - 1) }, false); idx = respSel; mode = 'corner'; corner = [1, 0]; }
      respSel = idx;
      const r0 = { ...R.ranges[idx] }, x0 = px, y0 = py;
      const mv = (ev) => {
        const [qx, qy] = at(ev), r = R.ranges[idx];
        if (!r) return;
        if (mode === 'move') {
          const dxl = Math.log(rf(rx(r0.lo) + (qx - x0)) / r0.lo), dv = rv(qy) - rv(y0);
          let lo = r0.lo * Math.exp(dxl), hi = r0.hi * Math.exp(dxl);
          if (lo < VC.RESP_FMIN) { hi *= VC.RESP_FMIN / lo; lo = VC.RESP_FMIN; }
          if (hi > VC.RESP_FMAX) { lo *= VC.RESP_FMAX / hi; hi = VC.RESP_FMAX; }
          let yLo = r0.yLo + dv, yHi = r0.yHi + dv;
          if (yLo < 0) { yHi -= yLo; yLo = 0; }
          if (yHi > 1) { yLo -= yHi - 1; yHi = 1; }
          Object.assign(r, { lo, hi, yLo, yHi });
        } else {
          const f = rf(qx), v = rv(qy);
          if (corner[0] === 0) r.lo = f; else r.hi = f;
          if (corner[1] === 0) r.yHi = v; else r.yLo = v;
          // Dragged past the other side: the corners swap.
          if (r.lo > r.hi) { [r.lo, r.hi] = [r.hi, r.lo]; corner[0] = 1 - corner[0]; }
          if (r.yLo > r.yHi) { [r.yLo, r.yHi] = [r.yHi, r.yLo]; corner[1] = 1 - corner[1]; }
        }
      };
      let done = false;
      const up = () => {
        if (done) return; done = true;
        W().removeEventListener('pointermove', mv, true); W().removeEventListener('pointerup', up, true); W().removeEventListener('mouseup', up, true);
        if (R.ranges[idx]) { const outs = R.ranges[idx].outs; Object.assign(R.ranges[idx], VC.normRange(R.ranges[idx])); R.ranges[idx].outs = outs; }
        store(); paintResp();
      };
      W().addEventListener('pointermove', mv, true); W().addEventListener('pointerup', up, true); W().addEventListener('mouseup', up, true);
    });
  }

  // ---------- The Tuning window (a visualizer's def.tuning: the numbers behind how it moves) ----------
  let tunePanel = null, tuneBtn = null;
  const tuneOf = (d) => VC.values(d.tuning || [], (saved.tuning || {})[d.id]);
  function openTune() {
    if (!box || tunePanel || !cur || !cur.tuning.length) return;
    tunePanel = h('div', 'vis-panel vis-tune');
    tunePanel.setAttribute('role', 'dialog');
    tunePanel.setAttribute('aria-label', 'Visualizer tuning');
    box.append(tunePanel);
    paintTune();
    const p = saved.tunePanel;
    if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) { tunePanel.style.left = `${p.x}px`; tunePanel.style.top = `${p.y}px`; }
    saved.tuneOpen = true; store();
    if (box) box.ownerDocument.body.classList.remove('vis-idle');
  }
  function closeTune(keepFlag) {
    if (!tunePanel) return;
    tunePanel.remove(); tunePanel = null;
    if (!keepFlag) { saved.tuneOpen = false; store(); }
    wake();
  }
  function drawGraph() {
    const g = tunePanel.querySelector('.vis-graph');
    if (!g) return;
    let d = null;
    try { d = cur.tuneGraph(view); } catch { d = null; }
    const c = g.getContext('2d'), W = g.width, H = g.height;
    c.clearRect(0, 0, W, H);
    c.fillStyle = 'rgba(127,127,127,.12)'; c.fillRect(0, 0, W, H);
    if (!d) return;
    g._hz = d.hz || null;
    if (d.hz) {
      // Frequency marks (log scale from lo to hi) and the range's two ends.
      const { lo, hi } = d.hz, oct = Math.log2(hi / lo);
      c.font = '20px monospace'; c.fillStyle = 'rgba(200,200,200,.6)'; c.strokeStyle = 'rgba(200,200,200,.18)'; c.lineWidth = 1;
      for (const f0 of [20, 30, 40, 50, 60, 80, 100, 150, 200, 300, 500, 1000, 2000, 5000, 10000]) {
        if (f0 <= lo * 1.05 || f0 >= hi * 0.95) continue;
        const x = (Math.log2(f0 / lo) / oct) * W;
        c.beginPath(); c.moveTo(x, 0); c.lineTo(x, H); c.stroke();
        c.fillText(f0 >= 1000 ? `${f0 / 1000}k` : String(f0), x + 3, 20);
      }
      c.fillStyle = 'rgba(255,255,255,.85)';
      c.fillText(`${Math.round(lo)} Hz`, 6, H - 8);
      const t = `${Math.round(hi)} Hz`;
      c.fillText(t, W - 6 - c.measureText(t).width, H - 8);
      c.fillStyle = 'rgba(255,255,255,.5)'; c.fillRect(0, 0, 4, H); c.fillRect(W - 4, 0, 4, H);
    }
    const line = (arr, color, fill) => {
      if (!arr || !arr.length) return;
      c.beginPath();
      for (let i = 0; i < arr.length; i++) { const x = (i / Math.max(1, arr.length - 1)) * W, y = H - Math.min(1.1, Math.max(0, arr[i])) / 1.1 * (H - 4) - 2; i ? c.lineTo(x, y) : c.moveTo(x, y); }
      if (fill) { c.lineTo(W, H); c.lineTo(0, H); c.closePath(); c.fillStyle = fill; c.fill(); } else { c.strokeStyle = color; c.lineWidth = 2; c.stroke(); }
    };
    line(d.raw, null, 'rgba(160,160,160,.45)');
    line(d.out, getComputedStyle(document.documentElement).getPropertyValue('--red').trim() || '#e33', null);
  }
  function paintTune() {
    if (!tunePanel || !cur) return;
    const oldBody = tunePanel.querySelector('.vis-pb'), keepY = oldBody ? oldBody.scrollTop : 0;
    tunePanel.replaceChildren();
    const head = h('div', 'vis-ph');
    head.append(h('b', null, `Tuning · ${cur.name}`));
    const x = h('button', 'vis-px', '✕');
    x.type = 'button'; x.title = 'Close'; x.onclick = () => closeTune();
    head.append(x);
    head.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      e.preventDefault();
      const r = tunePanel.getBoundingClientRect(), b = box.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
      head.setPointerCapture(e.pointerId);
      const mv = (ev) => {
        const xx = Math.max(0, Math.min(b.width - 120, ev.clientX - b.left - dx)), yy = Math.max(0, Math.min(b.height - 40, ev.clientY - b.top - dy));
        tunePanel.style.left = `${xx}px`; tunePanel.style.top = `${yy}px`; saved.tunePanel = { x: xx, y: yy };
      };
      const up = () => { head.removeEventListener('pointermove', mv); head.removeEventListener('pointerup', up); store(); };
      head.addEventListener('pointermove', mv);
      head.addEventListener('pointerup', up);
    });
    tunePanel.append(head);
    const body = h('div', 'vis-pb');
    body.append(h('p', 'vis-desc', 'The numbers behind how it moves. Changes show at once and are kept. Copy all puts these, the Parameters and the Response boxes on the clipboard as text.'));
    if (cur.tuneGraph) {
      const g = h('canvas', 'vis-graph');
      g.width = 600; g.height = 150;
      g.title = 'Drag the left or right part to move the lowest or highest frequency';
      // Dragging: the left third moves the lowest frequency, the right third the highest (log scale).
      g.addEventListener('pointerdown', (e) => {
        const hz = g._hz;
        if (!hz || !view) return;
        const r = g.getBoundingClientRect(), side = (e.clientX - r.left) / r.width < 0.5 ? 'lo' : 'hi';
        const key = side === 'lo' ? hz.loKey : hz.hiKey, x0 = e.clientX, lo0 = hz.lo, hi0 = hz.hi, span = Math.log2(hi0 / lo0);
        const def = cur.tuning.find((t) => t.key === key);
        if (!def) return;
        e.preventDefault();
        g.setPointerCapture(e.pointerId);
        g.classList.add('drag');
        const mv = (ev) => {
          const k = ((ev.clientX - x0) / r.width) * span;
          let val = (side === 'lo' ? lo0 : hi0) * 2 ** k;
          if (side === 'lo') val = Math.min(val, hi0 / 1.5); else val = Math.max(val, lo0 * 1.5);
          val = VC.value(def, val);
          view.tune[key] = val;
          saved.tuning = saved.tuning || {};
          (saved.tuning[cur.id] || (saved.tuning[cur.id] = {}))[key] = val;
        };
        let done = false;
        const up = () => {
          if (done) return;
          done = true;
          W().removeEventListener('pointermove', mv, true); W().removeEventListener('pointerup', up, true); W().removeEventListener('mouseup', up, true); g.removeEventListener('lostpointercapture', up);
          g.classList.remove('drag'); store(); paintTune();
        };
        W().addEventListener('pointermove', mv, true);
        W().addEventListener('pointerup', up, true);
        W().addEventListener('mouseup', up, true);
        g.addEventListener('lostpointercapture', up);
      });
      body.append(g, h('p', 'vis-desc vis-graph-k', 'Grey: the sound coming in. Colour: the wave it makes (low to high, one side). Drag its left or right half to change the lowest or highest Hz.'));
    }
    body.append(section('Tuning', cur.tuning, view ? view.tune : tuneOf(cur), (d, v) => {
      saved.tuning = saved.tuning || {};
      (saved.tuning[cur.id] || (saved.tuning[cur.id] = {}))[d.key] = v; store();
      if (view) view.tune[d.key] = v;
    }, `tune:${cur.id}`));
    tunePanel.append(body);
    if (keepY) body.scrollTop = keepY;
    const foot = h('div', 'vis-pf');
    const reset = h('button', 'vis-b', 'Reset tuning');
    reset.type = 'button';
    reset.onclick = () => { if (saved.tuning) delete saved.tuning[cur.id]; store(); if (view) view.tune = tuneOf(cur); paintTune(); };
    const copy = h('button', 'vis-b', 'Copy all');
    copy.type = 'button';
    copy.onclick = () => {
      const params = {};
      for (const d of cur.params) if (!d.transient) params[d.key] = view ? view.params[d.key] : paramsOf(cur)[d.key];
      const R = respOf();
      const text = JSON.stringify({ visualizer: cur.id, params, tuning: view ? view.tune : tuneOf(cur), common: common(), response: { adj: R.adj, ranges: R.ranges } }, null, 1);
      navigator.clipboard.writeText(text).then(() => { copy.textContent = 'Copied'; setTimeout(() => { copy.textContent = 'Copy all'; }, 1200); }, () => {});
    };
    // Every preset you saved for this visualizer, as text (to build them in: def.presets).
    const copyP = h('button', 'vis-b', 'Copy presets');
    copyP.type = 'button';
    copyP.title = 'Your saved presets of this visualizer, on the clipboard as text';
    copyP.onclick = () => {
      const text = JSON.stringify({ visualizer: cur.id, presets: presetsOf() }, null, 1);
      navigator.clipboard.writeText(text).then(() => { copyP.textContent = `Copied ${presetsOf().length}`; setTimeout(() => { copyP.textContent = 'Copy presets'; }, 1500); }, () => {});
    };
    foot.append(reset, copy, copyP);
    tunePanel.append(foot);
  }

  function openPanel() {
    if (!box || panel) return;
    panel = h('div', 'vis-panel');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Visualizer parameters');
    box.append(panel);
    paintPanel();
    const p = saved.panel;
    if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) place(p.x, p.y);
    saved.panelOpen = true; store();
    if (box) box.ownerDocument.body.classList.remove('vis-idle');
  }
  function closePanel(keepOpenFlag) {
    if (!panel) return;
    panel.remove();
    panel = null;
    if (!keepOpenFlag) { saved.panelOpen = false; store(); }
    wake();
  }
  function place(x, y) {
    const r = panel.getBoundingClientRect(), b = box.getBoundingClientRect();
    x = Math.max(0, Math.min(b.width - Math.min(r.width, 120), x));
    y = Math.max(0, Math.min(b.height - 40, y));
    panel.style.left = `${x}px`; panel.style.top = `${y}px`; panel.style.right = 'auto';
    return { x, y };
  }
  const rows = new Map(); // parameter key → its row (the visualizer's own), for v.set()
  function control(def, val, onChange) {
    const row = h('div', `vis-row vis-${def.type}`);
    const lab = h('label', 'vis-lab', def.label);
    if (def.hint) row.title = def.hint;
    let input, out = null;
    if (def.type === 'range' || def.type === 'int') {
      input = h('input');
      Object.assign(input, { type: 'range', min: def.min, max: def.max, step: def.step, value: val });
      out = h('input', 'vis-num');
      out.type = 'text'; out.inputMode = 'decimal'; out.spellcheck = false;
      const showNum = (v) => { out.value = def.type === 'int' ? String(v) : String(Number(v.toFixed(4))); };
      showNum(val);
      input.oninput = () => { const v = VC.value(def, input.value); showNum(v); onChange(v); };
      out.onchange = () => { const v = VC.value(def, out.value); input.value = v; showNum(v); onChange(v); };
      out.onkeydown = (e) => { if (e.key === 'Enter') out.blur(); };
      row._set = (v) => { input.value = v; showNum(v); };
      row._redef = (nd) => { Object.assign(input, { min: nd.min, max: nd.max, step: nd.step }); def = nd; lab.title = `${nd.hint ? `${nd.hint}. ` : ''}Double-click for the default (${nd.default}).`; return true; };
    } else if (def.type === 'color') {
      input = h('input'); input.type = 'color'; input.value = val;
      out = h('span', 'vis-out', val);
      input.oninput = () => { out.textContent = input.value; onChange(VC.value(def, input.value)); };
      row._set = (v) => { input.value = v; out.textContent = v; };
    } else if (def.type === 'image') {
      // A picture: its thumbnail, Choose… and the visualizer's own (none / the song's cover).
      input = h('button', 'vis-b vis-img-pick', 'Choose…');
      input.type = 'button';
      const thumb = h('span', 'vis-thumb');
      const clear = h('button', 'vis-b vis-img-clear', def.none);
      clear.type = 'button';
      let curId = val;
      const show = (id) => {
        curId = id;
        thumb.style.backgroundImage = '';
        thumb.textContent = id ? '' : '—';
        clear.classList.toggle('on', !id);
        if (id && window.api.visImageGet) window.api.visImageGet(id).then((u) => { if (curId === id && u) thumb.style.backgroundImage = `url("${u}")`; }).catch(() => {});
      };
      input.onclick = async () => {
        if (!window.api.visImagePick) return;
        let r = null;
        try { r = await window.api.visImagePick(); } catch { r = null; }
        if (r && r.id) { show(r.id); onChange(r.id); }
      };
      clear.onclick = () => { if (curId) { show(''); onChange(''); } };
      row._set = (v) => show(v);
      show(val);
      const wrap = h('span', 'vis-img');
      wrap.append(thumb, input, clear);
      const id1 = `vis-p-${Math.random().toString(36).slice(2, 8)}`;
      input.id = id1; lab.htmlFor = id1;
      if (def.hint) row.title = def.hint;
      lab.ondblclick = (e) => { e.preventDefault(); clear.click(); };
      row.append(lab, wrap);
      return row;
    } else if (def.type === 'search') {
      // A long list (presets …): a box to narrow it as you type, and the list under it, the one in use
      // lit. Click one to use it.
      input = h('input', 'vis-search');
      input.type = 'search'; input.spellcheck = false; input.placeholder = def.options.length ? `Search ${def.options.length.toLocaleString()}…` : 'Loading…';
      const list = h('div', 'vis-list');
      list.setAttribute('role', 'listbox');
      let cur = val;
      const MAX = 400;
      const paint = () => {
        const q = input.value.trim().toLowerCase();
        const words = q.split(/\s+/).filter(Boolean);
        const hits = words.length ? def.options.filter((o) => { const l = o.toLowerCase(); return words.every((w) => l.includes(w)); }) : def.options;
        list.replaceChildren();
        let on = null;
        for (const o of hits.slice(0, MAX)) {
          const b = h('button', `vis-li${o === cur ? ' on' : ''}`, o);
          b.type = 'button'; b.title = o;
          b.setAttribute('role', 'option');
          b.onclick = () => { if (o !== cur) { cur = o; for (const x of list.querySelectorAll('.on')) x.classList.remove('on'); b.classList.add('on'); onChange(o); } };
          if (o === cur) on = b;
          list.append(b);
        }
        if (hits.length > MAX) list.append(h('div', 'vis-li-more', `${(hits.length - MAX).toLocaleString()} more: type to narrow it down`));
        if (!hits.length) list.append(h('div', 'vis-li-more', def.options.length ? 'None match.' : 'Loading…'));
        if (on) requestAnimationFrame(() => { list.scrollTop = on.offsetTop - list.clientHeight / 2 + on.offsetHeight / 2; });
      };
      input.oninput = paint;
      input.onkeydown = (e) => { if (e.key === 'Escape' && input.value) { input.value = ''; paint(); e.stopPropagation(); } };
      row._set = (v) => {
        cur = v;
        let on = null;
        for (const x of list.querySelectorAll('.vis-li')) { const m = x.textContent === v; x.classList.toggle('on', m); if (m) on = x; }
        // Brought into view only if it's out of it (a click in the list leaves it where it is).
        if (on && (on.offsetTop < list.scrollTop || on.offsetTop + on.offsetHeight > list.scrollTop + list.clientHeight)) list.scrollTop = on.offsetTop - list.clientHeight / 2 + on.offsetHeight / 2;
      };
      lab.classList.add('vis-lab-top');
      row.append(lab, input, list);
      paint();
      const id0 = `vis-p-${Math.random().toString(36).slice(2, 8)}`;
      input.id = id0; lab.htmlFor = id0;
      lab.ondblclick = null;
      if (def.hint) row.title = def.hint;
      return row;
    } else if (def.type === 'readout') {
      // A live line the visualizer writes (v.readout): nothing to change, no default to go back to.
      const txt = h('span', 'vis-read-val', val || '—');
      row._set = () => {};
      row._show = (t) => { const x = t || '—'; if (txt.textContent !== x) txt.textContent = x; };
      row.append(lab, txt);
      return row;
    } else if (def.type === 'toggle') {
      input = h('input'); input.type = 'checkbox'; input.checked = val;
      input.onchange = () => onChange(input.checked);
      row._set = (v) => { input.checked = v; };
      row._redef = (nd) => { def = nd; lab.title = `${nd.hint ? `${nd.hint}. ` : ''}Double-click for the default (${nd.default ? 'on' : 'off'}).`; return true; };
    } else {
      input = h('select');
      for (const o of def.options) { const op = h('option', null, o.label); op.value = o.value; input.append(op); }
      input.value = val;
      input.onchange = () => onChange(VC.value(def, input.value));
      row._set = (v) => { input.value = v; };
    }
    const id = `vis-p-${Math.random().toString(36).slice(2, 8)}`;
    input.id = id; lab.htmlFor = id;
    // Double-click the name: back to its default.
    lab.ondblclick = (e) => { e.preventDefault(); row._set(def.default); onChange(def.default); };
    lab.title = `${def.hint ? `${def.hint}. ` : ''}Double-click for the default (${def.type === 'toggle' ? (def.default ? 'on' : 'off') : def.default}).`;
    row.append(lab, input);
    if (out) row.append(out);
    return row;
  }
  // Its groups fold away (click the group's name; remembered).
  function section(title, list, vals, onChange, id) {
    const sec = h('div', 'vis-sec');
    let group = null, box2 = sec;
    sec.append(h('div', 'vis-sec-h', title));
    saved.folds = saved.folds || {};
    for (const d of list) {
      if (d.group !== group) {
        group = d.group;
        if (group && group !== title) {
          const k = `${id}:${group}`;
          const folded = k in saved.folds ? !!saved.folds[k] : !!d.folded;
          const hd = h('button', `vis-grp${folded ? ' folded' : ''}`, group);
          hd.type = 'button';
          hd.setAttribute('aria-expanded', String(!folded));
          box2 = h('div', `vis-grp-b${folded ? ' hidden' : ''}`);
          const b = box2;
          hd.onclick = () => { const f = !b.classList.contains('hidden'); b.classList.toggle('hidden', f); hd.classList.toggle('folded', f); hd.setAttribute('aria-expanded', String(!f)); saved.folds[k] = f; store(); };
          sec.append(hd, box2);
        } else box2 = sec;
      }
      const r = control(d, vals[d.key], (v) => onChange(d, v));
      if (!id || !/^common/.test(id)) rows.set(d.key, r);
      box2.append(r);
    }
    return sec;
  }
  function paintPanel() {
    if (!panel) return;
    const oldBody = panel.querySelector('.vis-pb'), keepY = oldBody ? oldBody.scrollTop : 0;
    panel.replaceChildren();
    rows.clear();
    const head = h('div', 'vis-ph');
    head.append(h('b', null, cur ? cur.name : 'Parameters'));
    const x = h('button', 'vis-px', '✕');
    x.type = 'button'; x.title = 'Close'; x.onclick = () => closePanel();
    head.append(x);
    // Dragged by its heading.
    head.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      e.preventDefault();
      const r = panel.getBoundingClientRect(), b = box.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
      head.setPointerCapture(e.pointerId);
      const mv = (ev) => { saved.panel = place(ev.clientX - b.left - dx, ev.clientY - b.top - dy); };
      const up = () => { head.removeEventListener('pointermove', mv); head.removeEventListener('pointerup', up); store(); };
      head.addEventListener('pointermove', mv);
      head.addEventListener('pointerup', up);
    });
    panel.append(head);
    const body = h('div', 'vis-pb');
    if (cur) {
      if (cur.description) body.append(h('p', 'vis-desc', cur.description));
      if (cur.params.length) {
        body.append(section(cur.name, cur.params, view ? view.params : paramsOf(cur), (d, v) => {
          if (!d.transient) { const mine = saved.params[cur.id] || (saved.params[cur.id] = {}); mine[d.key] = v; store(); }
          if (view) { view.params[d.key] = v; if (cur.change) { try { cur.change(view, d.key, v); } catch (e) { fail(e, 'change'); } } }
        }, cur.id));
      } else body.append(h('p', 'vis-desc', 'This visualizer has no parameters of its own.'));
    }
    body.append(section('Audio & display', commonDefs(), common(), (d, v) => {
      commonSaved()[d.key] = v; store();
      if (d.key === 'beat') beats = VC.beatFinder();
    }, 'common'));
    panel.append(body);
    if (keepY) body.scrollTop = keepY; // painted again (a new preset's values …): stays where you were
    // Reset, and the values as text (to copy into a visualizer's defaults, or share).
    const foot = h('div', 'vis-pf');
    const reset = h('button', 'vis-b', 'Reset all');
    reset.type = 'button';
    reset.onclick = () => {
      // Everything back to its default, except what's marked to keep (the preset in use …).
      if (cur) {
        const keep = {};
        for (const d of cur.params) if (d.keep && saved.params[cur.id] && d.key in saved.params[cur.id]) keep[d.key] = saved.params[cur.id][d.key];
        saved.params[cur.id] = keep;
        if (view) { const was = view.params; view.params = paramsOf(cur); for (const d of cur.params) if (d.keep) view.params[d.key] = was[d.key]; }
      }
      if (cur) saved.commonBy[cur.id] = {};
      store();
      if (cur && view) {
        if (cur.reset) { try { cur.reset(view); } catch (e) { fail(e, 'reset'); } } else if (cur.change) for (const d of cur.params) { if (d.keep) continue; try { cur.change(view, d.key, view.params[d.key]); } catch (e) { fail(e, 'change'); break; } }
      }
      paintPanel();
    };
    const copy = h('button', 'vis-b', 'Copy values');
    copy.type = 'button';
    copy.onclick = () => { navigator.clipboard.writeText(JSON.stringify(cur ? { [cur.id]: view ? view.params : paramsOf(cur), common: common() } : { common: common() }, null, 2)).then(() => { copy.textContent = 'Copied'; setTimeout(() => { copy.textContent = 'Copy values'; }, 1200); }, () => {}); };
    const paste = h('button', 'vis-b', 'Paste');
    paste.type = 'button';
    paste.title = 'Values copied earlier (Copy values)';
    paste.onclick = async () => {
      let j = null;
      try { j = JSON.parse(await navigator.clipboard.readText()); } catch { j = null; }
      if (!j || typeof j !== 'object') { paste.textContent = 'Nothing to paste'; setTimeout(() => { paste.textContent = 'Paste'; }, 1200); return; }
      if (cur && j[cur.id] && typeof j[cur.id] === 'object') {
        const got = {};
        for (const d of cur.params) if (Object.prototype.hasOwnProperty.call(j[cur.id], d.key)) got[d.key] = VC.value(d, j[cur.id][d.key]);
        const keepSaved = {};
        for (const d of cur.params) if (!d.transient && d.key in got) keepSaved[d.key] = got[d.key];
        saved.params[cur.id] = { ...(saved.params[cur.id] || {}), ...keepSaved };
        if (view) {
          Object.assign(view.params, got);
          // The kept ones first (a preset), then the rest on it.
          const order = [...cur.params].sort((a, b) => (b.keep ? 1 : 0) - (a.keep ? 1 : 0));
          if (cur.change) for (const d of order) { if (!(d.key in got)) continue; try { cur.change(view, d.key, view.params[d.key]); } catch (e) { fail(e, 'change'); break; } }
        }
      }
      if (j.common && typeof j.common === 'object' && cur) saved.commonBy[cur.id] = VC.values(commonDefs(), j.common);
      store();
      paintPanel();
    };
    foot.append(reset, copy, paste);
    panel.append(foot);
  }

  // ---------- Keys, the button ----------
  addEventListener('keydown', (e) => {
    if (e.target && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName))) return;
    if (box && e.key === 'Escape') { if (box.ownerDocument.querySelector('.dd-pop:not(.hidden)')) return; e.preventDefault(); e.stopPropagation(); if (panel) closePanel(); else if (tunePanel) closeTune(); else if (respPanel) closeResp(); else close(); return; }
    // Delete: the chosen Response box.
    if (box && respPanel && (e.key === 'Delete' || e.key === 'Backspace')) { const R = respOf(); if (R.ranges[respSel]) { e.preventDefault(); R.ranges.splice(respSel, 1); respSel = Math.max(0, respSel - 1); store(); paintResp(); } return; }
    if (box && (e.key === 'r' || e.key === 'R') && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); respPanel ? closeResp() : openResp(); return; }
    if (box && e.code === 'Space') { e.preventDefault(); e.stopPropagation(); const n = $('lp-play'); if (n) n.click(); return; }
    if (box && (e.key === 'p' || e.key === 'P') && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); panel ? closePanel() : openPanel(); return; }
    if (box && cur && view && cur.key && !e.ctrlKey && !e.metaKey && !e.altKey && !/^[vV]$/.test(e.key)) {
      let done = false;
      try { done = !!cur.key(view, e); } catch (err) { fail(err, 'key'); }
      if (done) { e.preventDefault(); e.stopPropagation(); return; }
    }
    if ((e.key === 'v' || e.key === 'V') && !e.ctrlKey && !e.metaKey && !e.altKey && (box || document.body.classList.contains('mode-player'))) {
      if (!box && window.NabbitLyricsFull && window.NabbitLyricsFull.on) return;
      e.preventDefault(); e.stopPropagation(); toggle();
    }
  }, true);
  const btn = $('lp-vis');
  if (btn) btn.addEventListener('click', () => { if (window.NabbitLyricsFull && window.NabbitLyricsFull.on) window.NabbitLyricsFull.close(); toggle(); });
  // Leaving full screen doesn't close it (the visualizer was open in the window first).

  window.Visualizer = {
    /** Adds a visualizer (see the top of this file). Registering an id again replaces it (live, if it's showing). */
    register(def) {
      if (!def || typeof def.id !== 'string' || !/^[\w-]{1,40}$/.test(def.id) || typeof def.draw !== 'function') { console.warn('[visualizer] not registered (it needs an id and a draw function):', def && def.id); return false; }
      const d = { ...def, name: String(def.name || def.id), context: ['2d', 'webgl', 'webgl2', 'dom'].includes(def.context) ? def.context : '2d', params: VC.normParams(def.params), tuning: VC.normParams(def.tuning) };
      defs.set(d.id, d);
      fillPick();
      if (box && (!cur || cur.id === d.id)) use(d.id);
      return true;
    },
    /** Takes one away (its plug-in stopped); if it's showing, the first one shows instead. */
    unregister(id) {
      if (!defs.delete(id)) return;
      if (box && cur && cur.id === id) use([...defs.keys()][0]);
      fillPick();
    },
    get list() { return [...defs.values()].map((d) => ({ id: d.id, name: d.name })); },
    open, close, toggle,
    get on() { return !!box; },
  };
})();
