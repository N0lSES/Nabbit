// The person in a video (the music video playing), for MilkDrop's "person" backdrop
// (src/visualizers/milkdrop.js). Google's MediaPipe image segmenter (Apache-2.0) with its selfie model:
// for each frame, how sure it is that each pixel is a person. main.js ('person-lib') hands over the
// library, its WebAssembly and the model as data; they're loaded from blob: addresses (nothing is
// fetched from the web here). Based on VisualizerMask, made for Nabbit by a friend of the project.
(() => {
  'use strict';
  let job = null, seg = null, lastTs = -1, error = '', stage = '';
  // Each step has a time limit, so a step that never finishes says which one it was.
  const limit = (p, ms, what) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error(`${what} took too long`)), ms))]);
  const urls = [];
  const blobUrl = (data, type) => { const u = URL.createObjectURL(new Blob([data], { type })); urls.push(u); return u; };

  async function load() {
    if (!window.api || !window.api.personLib) throw new Error('not available here');
    stage = 'getting the library and model (the model downloads the first time)';
    const r = await limit(window.api.personLib(), 90000, 'Getting the model');
    if (!r || !r.ok) throw new Error(r && r.missing ? `${r.missing} isn't installed (npm install in Nabbit's folder)` : (r && r.error) || "couldn't load");
    stage = 'loading MediaPipe';
    const mp = await limit(import(blobUrl(r.bundle, 'text/javascript')), 30000, 'Loading MediaPipe');
    const files = { wasmLoaderPath: blobUrl(r.loader, 'text/javascript'), wasmBinaryPath: blobUrl(r.wasm, 'application/wasm') };
    const make = (delegate) => mp.ImageSegmenter.createFromOptions(files, {
      baseOptions: { modelAssetBuffer: new Uint8Array(r.model), delegate },
      runningMode: 'VIDEO', outputCategoryMask: false, outputConfidenceMasks: true,
    });
    // The graphics card when it can, else the processor.
    stage = 'starting on the graphics card';
    try { seg = await limit(make('GPU'), 30000, 'Starting on the graphics card'); } catch (e) {
      console.warn('[person] GPU didn\'t work, using the CPU:', e && e.message);
      stage = 'starting on the processor';
      seg = await limit(make('CPU'), 30000, 'Starting on the processor');
    }
    stage = '';
    return seg;
  }

  window.PersonMask = {
    get ready() { return !!seg; },
    get error() { return error; },
    /** What it's doing while it loads (for the visualizer's note). */
    get stage() { return stage; },
    /** Loads it (once); → true when ready. */
    async start() {
      if (seg) return true;
      if (!job) job = load().catch((e) => { error = String((e && e.message) || e); job = null; throw e; });
      await job;
      return !!seg;
    },
    /**
     * One frame of `video` → { mask: Uint8Array (0–255, how sure it's a person), w, h, cover (0–1 of
     * the frame that's surely a person), peak (0–1: how sure it is of its surest part), inside (0–1:
     * how sure, on average, of what passed `sure`) } or null.
     */
    segment(video, sure = 0.45) {
      if (!seg || !video || video.readyState < 2 || !video.videoWidth) return null;
      const now = performance.now();
      const ts = now > lastTs ? now : lastTs + 0.01;
      lastTs = ts;
      const res = seg.segmentForVideo(video, ts);
      try {
        const m = res.confidenceMasks && res.confidenceMasks[0];
        if (!m) return null;
        const f = m.getAsFloat32Array(), n = m.width * m.height;
        const out = new Uint8Array(n), hist = new Uint32Array(256);
        let on = 0, sum = 0;
        for (let i = 0; i < n; i++) { const v = f[i]; const b = v <= 0 ? 0 : v >= 1 ? 255 : (v * 255) | 0; if (v >= sure) { on++; sum += v; } out[i] = b; hist[b]++; }
        // How sure it is someone's there: its surest pixels (the top 2 %, so one stray pixel doesn't count).
        let left = Math.max(1, Math.round(n * 0.02)), peak = 0;
        for (let b = 255; b >= 0; b--) { left -= hist[b]; if (left <= 0) { peak = b / 255; break; } }
        return { mask: out, w: m.width, h: m.height, cover: n ? on / n : 0, peak, inside: on ? sum / on : 0 };
      } finally { res.close(); }
    },
    stop() {
      try { if (seg) seg.close(); } catch { /* fine */ }
      seg = null; job = null;
      while (urls.length) URL.revokeObjectURL(urls.pop());
    },
  };
})();
