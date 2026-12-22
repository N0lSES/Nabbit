const test = require('node:test');
const assert = require('node:assert');
const L = require('../lib/system/lights');

test('lights: GameSense address and events', () => {
  assert.equal(L.gsAddress('{"address":"127.0.0.1:51248","encryptedAddress":"x"}'), 'http://127.0.0.1:51248');
  assert.equal(L.gsAddress('{"address":"evil.example:80"}'), null);
  assert.equal(L.gsAddress('nope'), null);
  const b = L.gsBind();
  assert.equal(b.handlers[0]['device-type'], 'screened');
  assert.equal(b.handlers[0].datas[0].lines[2]['has-progress-bar'], true);
  const e = L.gsNowPlaying({ title: 'A very long song title that goes on and on and on forever', artist: 'X', position: 30, duration: 120, playing: true }, 7);
  assert.equal(e.data.frame.progress, 25);
  assert.equal(e.data.frame.title.length, 40);
  assert.ok(L.gsNowPlaying({ title: 'T', position: 0, duration: 0, playing: false }).data.frame.title.startsWith('|| '));
  // Screens' fonts: plain letters only.
  assert.equal(L.gsNowPlaying({ title: 'Café “Noir” — Live…', artist: 'Beyoncé', position: 0, duration: 0, playing: true }).data.frame.title, 'Cafe "Noir" - Live...');
});

test('lights: SignalRGB events', () => {
  assert.equal(L.signalUrl('c:ff0000:00ff00'), 'http://localhost:16034/canvas/event?sender=nabbit&event=c%3Aff0000%3A00ff00');
  assert.equal(L.colorEvent([255, 0, 16], [0, 300, -5]), 'c:ff0010:00ff00');
  // 120 BPM, first beat at 0.1 s, 1.0 s in → 1.8 beats → the next in 0.2 beat = 100 ms.
  assert.equal(L.bpmEvent({ bpm: 120, offset: 0.1, time: 1.0, rate: 1 }), 'bpm:120.00:100');
  assert.equal(L.bpmEvent({ bpm: 120, offset: 0, time: 1.0, rate: 2 }), 'bpm:240.00:250');
  assert.equal(L.bpmEvent(null), null);
  assert.equal(L.energyEvent(1.7), 'e:1.00');
});

test('lights: a cover’s colours', () => {
  const px = [];
  for (let i = 0; i < 700; i++) px.push(220, 30, 40, 255); // red
  for (let i = 0; i < 300; i++) px.push(20, 60, 230, 255); // blue
  for (let i = 0; i < 900; i++) px.push(5, 5, 5, 255); // black: left out
  const [a, b] = L.coverColors(px);
  assert.ok(a[0] > 200 && a[2] < 90, `first ${a}`);
  assert.ok(b[2] > 200 && b[0] < 60, `second ${b}`);
  const [c, d] = L.coverColors([]);
  assert.deepEqual(c, [226, 35, 26]); assert.ok(d[0] < c[0]);
});
