// The stem splitter's own process (Electron utilityProcess, started by main.js when needed): runs the
// ONNX model with onnxruntime-node, on the GPU through DirectML when it can (else the CPU), around
// stems.js's signal processing. Audio comes and goes as raw interleaved f32 files, so nothing big
// crosses between processes. A crash here (a GPU driver, say) doesn't take Nabbit down.
//
// Messages in: { id, cmd: 'run' | 'probe' | 'cancel', ... }; out: { id, type: 'progress' | 'log' | 'done' | 'error', ... }.
'use strict';
const fs = require('fs');
const path = require('path');
const S = require('./stems');

const port = process.parentPort;
const post = (m) => port.postMessage(m);
let ort = null;
const sessions = new Map(); // `${model}|${device}` → { s, device }
const cancelled = new Set();

function loadOrt() {
  if (ort) return ort;
  try { ort = require('onnxruntime-node'); } catch (e) {
    throw new Error(`ONNX Runtime isn't installed (${e.code || e.message}). Run "npm install" in Nabbit's folder, then restart Nabbit.`);
  }
  return ort;
}
async function sessionFor(id, model, device) {
  const key = `${model}|${device}`;
  if (sessions.has(key)) return sessions.get(key);
  // One model loaded at a time (they're big, and GPU memory is shared with everything else).
  for (const [k, v] of sessions) { try { await v.s.release(); } catch { /* gone */ } sessions.delete(k); }
  const o = loadOrt();
  let s = null, used = device;
  if (device === 'gpu') {
    try {
      // DirectML wants these two off / sequential.
      s = await o.InferenceSession.create(model, { executionProviders: ['dml'], graphOptimizationLevel: 'all', enableMemPattern: false, executionMode: 'sequential' });
    } catch (e) {
      post({ id, type: 'log', line: `The GPU (DirectML) couldn't load this model, so the CPU is used: ${e.message}` });
    }
  }
  if (!s) { s = await o.InferenceSession.create(model, { executionProviders: ['cpu'], graphOptimizationLevel: 'all' }); used = 'cpu'; }
  const v = { s, device: used };
  sessions.set(key, v);
  return v;
}
// The model as run(feeds) for stems.js. A GPU that fails on the first run falls back to the CPU.
function runner(id, ses, model) {
  let cur = ses, first = true;
  return async (feeds) => {
    if (cancelled.has(id)) throw new Error('Cancelled');
    const T = loadOrt().Tensor;
    const make = () => Object.fromEntries(Object.entries(feeds).map(([k, v]) => [k, new T('float32', v.data, v.dims)]));
    let out;
    try { out = await cur.s.run(make()); } catch (e) {
      if (!(first && cur.device === 'gpu')) throw e;
      post({ id, type: 'log', line: `The GPU (DirectML) failed on this model, so the CPU is used: ${e.message}` });
      cur = await sessionFor(id, model, 'cpu');
      post({ id, type: 'device', device: 'cpu' });
      out = await cur.s.run(make());
    }
    first = false;
    return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, { data: v.data, dims: v.dims }]));
  };
}
const inputDims = (s, name) => {
  try { const m = s.inputMetadata; const e = Array.isArray(m) ? m.find((x) => x.name === name) : m && m[name]; return e && (e.shape || e.dimensions); } catch { return null; }
};

async function run(msg) {
  const { id, model, kind, params, device = 'gpu', overlap = 0.25, inFile, outDir, instrumental } = msg;
  const ses = await sessionFor(id, model, device);
  post({ id, type: 'device', device: ses.device });
  const [left, right] = S.deinterleave(fs.readFileSync(inFile));
  const s = ses.s, ins = s.inputNames, outs = s.outputNames;
  const onProgress = (p) => { if (cancelled.has(id)) throw new Error('Cancelled'); post({ id, type: 'progress', p }); };
  let res;
  if (kind === 'mdx') {
    res = await S.separateMdx({ params, left, right, onProgress, run: runner(id, ses, model), io: { input: ins[0], output: outs[0] } });
  } else {
    const dims = kind === 'wave' ? inputDims(s, ins[0]) : null;
    const segment = dims && Number(dims[dims.length - 1]) > 1000 ? Number(dims[dims.length - 1]) : undefined;
    const io = kind === 'htdemucs'
      ? { x: 'x', xt: 'xt', xOut: outs.includes('x_out') ? 'x_out' : outs[0], xtOut: outs.includes('xt_out') ? 'xt_out' : outs[1] }
      : { mix: ins[0], out: outs[0], segment };
    res = await S.separateDemucs({ kind, left, right, overlap, onProgress, run: runner(id, ses, model), io, names: params && params.stems });
    if (instrumental) res = S.addInstrumental(res);
  }
  fs.mkdirSync(outDir, { recursive: true });
  const stems = res.names.map((name, i) => {
    const file = path.join(outDir, `${i}.f32`);
    fs.writeFileSync(file, S.interleave(res.stems[name][0], res.stems[name][1]));
    return { name, file };
  });
  post({ id, type: 'done', stems, device: ses.device });
}

async function probe({ id, model }) {
  const o = loadOrt();
  const s = await o.InferenceSession.create(model, { executionProviders: ['cpu'] });
  const r = { inputs: s.inputNames, outputs: s.outputNames, dims: s.inputNames.map((n) => inputDims(s, n)) };
  try { await s.release(); } catch { /* gone */ }
  post({ id, type: 'done', ...r, kind: S.detectKind(r.inputs, r.outputs) });
}

port.on('message', async (e) => {
  const msg = e.data || {};
  if (msg.cmd === 'cancel') { cancelled.add(msg.target); return; }
  try {
    if (msg.cmd === 'run') await run(msg);
    else if (msg.cmd === 'probe') await probe(msg);
    else if (msg.cmd === 'ping') { loadOrt(); post({ id: msg.id, type: 'done', ok: true }); }
  } catch (err) {
    post({ id: msg.id, type: 'error', message: err && err.message ? err.message : String(err) });
  } finally { cancelled.delete(msg.id); }
});
