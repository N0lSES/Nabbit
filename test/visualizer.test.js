const test = require('node:test');
const assert = require('node:assert');
const VC = require('../src/visualizer-core');

test('parameters: filled in, bad ones and repeats left out', () => {
  const p = VC.normParams([
    { key: 'n', type: 'int', min: 8, max: 256, default: 64.4 },
    { key: 'gap', min: 0, max: 1, step: 0.1, default: 0.33 },
    { key: 'c', type: 'color', default: '#FF0000' },
    { key: 'on', type: 'toggle', default: 1 },
    { key: 'mode', type: 'select', options: ['a', { value: 'b', label: 'Bee' }], default: 'b' },
    { key: 'empty', type: 'select', options: [] },
    { key: 'bad key!' },
    { key: 'n', type: 'range' },
  ]);
  assert.deepEqual(p.map((x) => x.key), ['n', 'gap', 'c', 'on', 'mode']);
  assert.equal(p[0].default, 64);
  assert.equal(p[1].default, 0.3);
  assert.equal(p[1].label, 'gap');
  assert.equal(p[2].default, '#ff0000');
  assert.equal(p[3].default, true);
  assert.equal(p[4].options[1].label, 'Bee');
  assert.equal(p[4].default, 'b');
});

test('values: saved ones where they fit, defaults otherwise', () => {
  const p = VC.normParams([{ key: 'n', type: 'int', min: 8, max: 256, default: 64 }, { key: 'c', type: 'color', default: '#000000' }, { key: 'm', type: 'select', options: ['x', 'y'] }]);
  assert.deepEqual(VC.values(p, { n: 999, c: 'red', m: 'y', extra: 1 }), { n: 256, c: '#000000', m: 'y' });
  assert.deepEqual(VC.values(p, null), { n: 64, c: '#000000', m: 'x' });
  assert.equal(VC.value(p[0], 'abc'), 64);
});

test('the common settings are all there', () => {
  assert.deepEqual(VC.COMMON.map((d) => d.key), ['gain', 'smooth', 'beat', 'analyzer', 'bpo', 'release', 'dbFloor', 'res', 'fps']);
});

test('log bars and bands from a spectrum', () => {
  const spec = new Float32Array(1024);
  const hz = 48000 / 2048;
  spec[Math.round(100 / hz)] = 1; // a 100 Hz peak
  const bars = VC.logBins(spec, 48000, 2048, 16);
  assert.equal(bars.length, 16);
  assert.ok(Math.max(...bars) === 1);
  assert.ok(bars.indexOf(1) < 6, 'low bars');
  assert.ok(VC.band(spec, 48000, 2048, 30, 250) > 0);
  assert.equal(VC.band(spec, 48000, 2048, 4000, 16000), 0);
});

test('beats: a jump in the bass, not a steady level', () => {
  const b = VC.beatFinder();
  let hits = 0;
  for (let i = 0; i < 60; i++) hits += b.step(0.3, i / 60) > 0 ? 1 : 0;
  assert.ok(hits <= 1);
  assert.ok(b.step(0.9, 2) > 0);
  assert.equal(b.step(0.95, 2.05), 0, 'too soon after the last');
});

test('search parameters keep any name (the list can come later)', () => {
  const [p] = VC.normParams([{ key: 'preset', type: 'search', options: ['a', 'b'], default: 'b' }]);
  assert.equal(p.default, 'b');
  assert.deepEqual(p.options, ['a', 'b']);
  assert.equal(VC.value(p, 'not in the list yet'), 'not in the list yet');
  assert.equal(VC.value(p, 3), 'b');
});

test('the MilkDrop frame: its script matches the hash its page allows', () => {
  const fs = require('node:fs');
  const crypto = require('node:crypto');
  const html = fs.readFileSync(require('node:path').join(__dirname, '..', 'src', 'milkdrop.html'), 'utf8');
  const code = /<script>([\s\S]*?)<\/script>/.exec(html)[1].replace(/\r\n/g, '\n'); // (as a browser reads it)
  const hash = crypto.createHash('sha256').update(code).digest('base64');
  assert.ok(html.includes(`'sha256-${hash}'`), 'edit the script → update the hash in its Content-Security-Policy');
  assert.ok(!/allow-same-origin/.test(fs.readFileSync(require('node:path').join(__dirname, '..', 'src', 'visualizers', 'milkdrop.js'), 'utf8')), 'the frame stays sealed');
});

test('image parameters: a kept picture\'s id, or none', () => {
  const [p] = VC.normParams([{ key: 'logo', type: 'image', none: 'Song cover' }]);
  assert.equal(p.default, '');
  assert.equal(p.none, 'Song cover');
  assert.equal(VC.value(p, '0123456789abcdef.png'), '0123456789abcdef.png');
  assert.equal(VC.value(p, '../../etc/passwd'), '');
});

test('filter bank: bands every 1/bpo octave, 0 dB at their centres', () => {
  const d = VC.bankDesign(48000, 24, 20, 20000);
  assert.ok(d.freqs.length > 230 && d.freqs.length < 245);
  assert.ok(Math.abs(d.freqs[24] / d.freqs[0] - 2) < 1e-4, 'an octave every 24');
  // A sine at band 30's centre: that band passes it whole, a band an octave away much less.
  const sr = 48000, run = (k, f) => {
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0, e = 0;
    for (let i = 0; i < sr; i++) { const x = Math.sin((2 * Math.PI * f * i) / sr); const y = d.b0[k] * x + d.b2[k] * x2 - d.a1[k] * y1 - d.a2[k] * y2; x2 = x1; x1 = x; y2 = y1; y1 = y; if (i > sr / 2) e = Math.max(e, Math.abs(y)); }
    return e;
  };
  const f = d.freqs[30];
  assert.ok(Math.abs(run(30, f) - 1) < 0.02);
  assert.ok(run(54, f) < 0.1);
  const src = VC.bankWorklet();
  assert.ok(/registerProcessor\('nabbit-bank'/.test(src));
  assert.equal(new Function(`${src.split('class NabbitBank')[0]}; return bankDesign;`)()(48000, 12).freqs.length, d.freqs.length / 2 | 0);
});

test('filter bank → bars: the average of the bands in a bar, between bands when a bar is narrower', () => {
  const freqs = Float32Array.from([50, 100, 200, 400]), levels = Float32Array.from([0.2, 0.8, 0.4, 0.1]);
  const wide = VC.bankBins(freqs, levels, 2, 40, 500);
  assert.ok(Math.abs(wide[0] - 0.5) < 1e-6); // 50 and 100 Hz
  const fine = VC.bankBins(freqs, levels, 40, 50, 100);
  assert.ok(fine[0] >= 0.2 && fine[39] <= 0.8 && fine[20] > fine[2], 'rising between 50 and 100 Hz');
});

test('CAVA-style bars: own bins for each bar, the long FFT for the bass', () => {
  const sr = 48000, small = new Float32Array(2048), big = new Float32Array(8192);
  big[Math.round(60 / (sr / 16384))] = 1; // a 60 Hz peak, seen by the long FFT
  const bars = VC.cavaBars(small, 4096, big, 16384, sr, 24, 30, 400, 200);
  const k = bars.indexOf(Math.max(...bars));
  assert.ok(k > 0 && k < 10, 'the peak lands low');
  assert.equal(bars.filter((x) => x > 0).length, 1, 'one bar, not smeared');
});

test('CAVA-style smoothing: Monstercat slopes, gravity, autosens', () => {
  const f = VC.cavaFilter();
  const o = { noise: 0.5, gravity: 1, monstercat: 1, waves: 0, autosens: false, sens: 1 };
  const b = new Float32Array(9); b[4] = 1;
  const out = f.step(b, 1 / 60, o);
  assert.ok(out[3] < out[4] && out[2] < out[3] && out[3] > 0, 'neighbours lifted, less further away');
  assert.ok(Math.abs(out[3] - out[5]) < 1e-9, 'both sides alike');
  // Silence afterwards: it eases on a moment (the integral), then falls away.
  let last = 0;
  for (let i = 0; i < 30; i++) last = f.step(new Float32Array(9), 1 / 60, o)[4];
  assert.ok(last < 0.05);
  // Autosens: too loud, it comes down.
  const g = VC.cavaFilter(), loud = { ...o, autosens: true, noise: 0 };
  for (let i = 0; i < 60; i++) { const x = new Float32Array(9).fill(5); g.step(x, 1 / 60, loud); }
  assert.ok(g.sens < 0.5);
});

test('response ranges: filled in, fill by average / peak / trigger, falloff', () => {
  const r = VC.normRange({ lo: 200, hi: 100, yLo: 0.9, yHi: 0.5, type: 'peak', falloff: 'linear', time: 0.5 });
  assert.equal(r.lo, 100); assert.equal(r.hi, 200); assert.equal(r.yLo, 0.5); assert.equal(r.yHi, 0.9);
  const bars = new Float32Array(64);
  const [i0, i1] = VC.rangeBars(r, 64);
  assert.ok(i1 > i0);
  bars[i0] = 0.7;
  assert.ok(Math.abs(VC.rangeFill(r, bars) - 0.5) < 1e-6, 'peak 0.7 is half way up 0.5 … 0.9');
  assert.ok(VC.rangeFill({ ...r, type: 'avg' }, bars) < 0.5);
  assert.equal(VC.rangeFill({ ...r, type: 'trigger' }, bars), 1);
  bars[i0] = 0.2;
  assert.equal(VC.rangeFill({ ...r, type: 'trigger' }, bars), 0);
  // Falling: linear takes its time, instant drops at once, integrate keeps adding.
  assert.ok(Math.abs(VC.rangeFall(0, 1, r, 0.25) - 0.5) < 1e-9);
  assert.equal(VC.rangeFall(0, 1, { ...r, falloff: 'instant' }, 0.25), 0);
  assert.ok(VC.rangeFall(0, 1, { ...r, falloff: 'exp' }, 0.25) < 1);
  assert.equal(VC.rangeFall(1, 2, { ...r, falloff: 'integrate' }, 0.5), 2.5);
  assert.equal(VC.rangeOut({ min: 10, max: 30 }, 0.5), 20);
});

test('response boxes: a group of responses; an old single one becomes the first', () => {
  const old = VC.normRange({ lo: 50, hi: 90, target: 'bounce', mode: 'set', min: 2, max: 8 });
  assert.equal(old.outs.length, 1);
  assert.deepEqual(old.outs[0], { on: true, target: 'bounce', mode: 'set', min: 2, max: 8 });
  const g = VC.normRange({ outs: [{ target: 'a' }, { target: 'b', mode: 'x', max: 'no' }] });
  assert.equal(g.outs.length, 2);
  assert.equal(g.outs[1].mode, 'add');
  assert.equal(g.outs[1].max, 1);
  assert.deepEqual(VC.normRange({}).outs, []);
});

test('response "hits only": a jump above the recent average, nothing for a steady level', () => {
  let avg = 0, out = 0;
  for (let i = 0; i < 120; i++) [out, avg] = VC.rangeHit(0.6, avg, 1 / 60);
  assert.ok(out < 0.05, 'steady bass: no hit');
  [out, avg] = VC.rangeHit(1, avg, 1 / 60);
  assert.ok(out > 0.9, 'a kick: a hit');
});

test('readout parameters: shown, never kept', () => {
  const [p] = VC.normParams([{ key: 'seen', label: 'Detected', type: 'readout', group: 'Person' }]);
  assert.strictEqual(p.type, 'readout');
  assert.strictEqual(p.transient, true);
  assert.strictEqual(VC.value(p, '82% sure'), '82% sure');
  assert.strictEqual(VC.value(p, 5), '');
  assert.deepStrictEqual(VC.values([p], { seen: 'old' }), { seen: '' });
});
