// The Effects panel's extra effects (fx-more.js) and plug-ins' ones: safe at every setting, the same length
// late as they say, and what a plug-in hands over checked.
const test = require('node:test');
const assert = require('node:assert');
const vm = require('node:vm');
const F = require('../lib/audio/fx-more.js');
const E = require('../lib/system/extensions.js');

const SR = 48000;
function render(fx, secs = 2, make = (t) => 0.4 * Math.sin(2 * Math.PI * 220 * t) + 0.2 * Math.sin(2 * Math.PI * 3100 * t)) {
  const N = SR * secs, out = new Float32Array(N), inp = new Float32Array(N);
  let peak = 0, bad = 0;
  for (let i = 0; i < N; i += 128) {
    const L = new Float32Array(128), R = new Float32Array(128);
    for (let j = 0; j < 128 && i + j < N; j++) { L[j] = R[j] = inp[i + j] = make((i + j) / SR); }
    fx.process(L, R, 128);
    for (let j = 0; j < 128 && i + j < N; j++) { if (!Number.isFinite(L[j]) || !Number.isFinite(R[j])) bad++; peak = Math.max(peak, Math.abs(L[j]), Math.abs(R[j])); out[i + j] = L[j]; }
  }
  return { inp, out, peak, bad };
}
const rms = (x) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);

test('extra effects: every preset and both ends of every slider: no bad samples, never far louder than the song', () => {
  for (const d of F.LIST) {
    const tries = [...Object.values(d.presets), ...d.params.flatMap((p) => [{ [p.key]: p.min }, { [p.key]: p.max }])];
    for (const t of tries) {
      const fx = d.make(SR); fx.set(F.values(d.params, t));
      const r = render(fx, 1);
      assert.strictEqual(r.bad, 0, `${d.id} ${JSON.stringify(t)}`);
      assert.ok(r.peak < 1.2, `${d.id} ${JSON.stringify(t)}: ${r.peak}`);
      assert.ok(rms(r.out) < rms(r.inp) * 1.5, `${d.id} ${JSON.stringify(t)} level`);
    }
  }
});

test('extra effects: silence in, near silence out; loud in stays under control', () => {
  for (const d of F.LIST) {
    const fx = d.make(SR); fx.set(F.values(d.params, null));
    assert.ok(render(fx, 1, () => 0).peak < 0.02, d.id);
    const loud = d.make(SR); loud.set(F.values(d.params, Object.values(d.presets).at(-1)));
    assert.ok(render(loud, 1, (t) => Math.sign(Math.sin(2 * Math.PI * 90 * t))).peak < 2, d.id);
  }
});

test('extra effects: mix at 0 is the song itself, exactly as late as the effect says', () => {
  for (const d of F.LIST) {
    const fx = d.make(SR); fx.set({ ...F.values(d.params, null), mix: 0 });
    const r = render(fx, 1), late = d.latency(SR);
    for (let i = 4000; i < 8000; i++) assert.ok(Math.abs(r.out[i] - r.inp[i - late]) < 1e-6, `${d.id} at ${i}`);
  }
});

test('bitcrush: 2 bits is a handful of levels; a lower rate holds each one', () => {
  const fx = F.get('crush').make(SR); fx.set({ bits: 2, rate: 4, mix: 100 });
  const { out } = render(fx, 1);
  assert.ok(new Set(out).size <= 5);
  let run = 0, most = 0;
  for (let i = 1; i < out.length; i++) { run = out[i] === out[i - 1] ? run + 1 : 0; most = Math.max(most, run); }
  assert.ok(most >= 11);
});

test('a plug-in\'s effect: checked', () => {
  const d = F.readEffect({ id: 'x', name: '  My   effect ', params: [{ key: 'a', min: 0, max: 10, default: 99 }, { key: 'a' }, { key: '__proto__' }, { key: 'b', options: ['one', 'two'], default: 'two' }, { key: 'bad key' }], presets: { P: { a: -5, b: 'nope' } } });
  assert.strictEqual(d.name, 'My effect');
  assert.deepStrictEqual(d.params.map((p) => [p.key, p.default]), [['a', 10], ['b', 'two']]);
  assert.deepStrictEqual(d.presets, { P: { a: 0, b: 'two' } });
  for (const bad of [null, {}, { id: '../x' }, { id: '' }]) assert.throws(() => F.readEffect(bad));
  assert.deepStrictEqual(F.values(d.params, { a: NaN, b: 3 }), { a: 10, b: 'two' });
});

test('the example effect and visualizer: valid plug-ins that run', () => {
  for (const [kind, want] of [['effect', 'effect'], ['visualizer', 'visualizer'], ['timer', 'player']]) assert.ok(E.pluginManifest(JSON.parse(E.EXAMPLES[kind]['plugin.json'])).permissions.includes(want));
  let fx = null, vis = null;
  vm.runInNewContext(E.EXAMPLES.effect['plugin.js'], { nabbit: { effect: (d) => { fx = d; } }, Float32Array, Math });
  const d = F.readEffect(fx), run = fx.make(SR);
  for (const p of Object.values(d.presets)) { run.set(p); const r = render(run, 1); assert.strictEqual(r.bad, 0); assert.ok(r.peak < 1.6); }
  vm.runInNewContext(E.EXAMPLES.visualizer['plugin.js'], { nabbit: { visualizer: (x) => { vis = x; } }, Math });
  let points = 0;
  const v = { ctx: { fillRect() {}, beginPath() {}, stroke() {}, lineTo(x, y) { assert.ok(Number.isFinite(x + y)); points++; } }, width: 800, height: 600, state: {} };
  vis.setup(v);
  vis.draw(v, { dt: 0.016, beat: 1, level: 0.5, bins: (n) => new Float32Array(n).fill(0.5) }, { rings: 5, speed: 0.6, color: '#fff' });
  assert.strictEqual(points, 5 * 97);
});

test('a plug-in file: its folder taken off, only plain files, its script there', () => {
  const f = (name, data = 'x') => ({ name, data: Buffer.from(data) });
  const mf = JSON.stringify({ id: 'cool', name: 'Cool', permissions: ['effect'] });
  const r = E.readPluginZip([f('cool-main/plugin.json', mf), f('cool-main/plugin.js'), f('cool-main/run.exe'), f('cool-main/../../evil.js'), f('__MACOSX/x.js'), f('other/file.js')]);
  assert.strictEqual(r.manifest.id, 'cool');
  assert.deepStrictEqual(r.files.map((x) => x.name), ['plugin.json', 'plugin.js']);
  assert.throws(() => E.readPluginZip([f('plugin.json', mf)]), /plugin\.js is missing/);
  assert.throws(() => E.readPluginZip([f('readme.md')]), /plugin\.json/);
  assert.throws(() => E.readPluginZip([f('plugin.json', '{')]), /valid JSON/);
});
