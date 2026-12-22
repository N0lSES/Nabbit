// OpenRGB: the SDK protocol against a pretend server, and the look (the same as the SignalRGB effect).
const test = require('node:test');
const assert = require('node:assert');
const net = require('net');
const O = require('../lib/system/openrgb');

const str = (s) => { const b = Buffer.from(`${s}\0`, 'utf8'); const h = Buffer.alloc(2); h.writeUInt16LE(b.length, 0); return Buffer.concat([h, b]); };
const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16LE(n, 0); return b; };
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0, 0); return b; };
const i32 = (n) => { const b = Buffer.alloc(4); b.writeInt32LE(n, 0); return b; };
function mode(name, nColors) {
  return Buffer.concat([str(name), i32(0), u32(1), u32(0), u32(100), u32(0), u32(nColors), u32(50), u32(0), u32(nColors ? 2 : 1), u16(nColors), Buffer.alloc(nColors * 4, 7)]);
}
// A controller's data as a protocol-1 server sends it: 2 modes (the 2nd active), a zone with a matrix, n LEDs.
function controller(name, n) {
  const body = Buffer.concat([
    i32(5), str(name), str('Vendor'), str('desc'), str('1.0'), str('SN'), str('HID: x'),
    u16(2), i32(1), mode('Direct', 0), mode('Rainbow', 2),
    u16(1), str('Keys'), i32(2), u32(n), u32(n), u32(n), u16(8 + 4 * n), u32(1), u32(n), ...Array.from({ length: n }, (_, i) => u32(n - 1 - i)),
    u16(n), ...Array.from({ length: n }, (_, i) => Buffer.concat([str(['Key: Escape', 'Key: A', 'Key: Left Ctrl', 'Key: Space'][i] || `LED ${i}`), u32(i)])),
    u16(n), Buffer.alloc(n * 4),
  ]);
  return Buffer.concat([u32(body.length + 4), body]);
}

test('a controller\'s data: name, LEDs, zones and the mode it was in', () => {
  const d = O.parseController(controller('Keyboard', 3));
  assert.deepEqual([d.name, d.vendor, d.leds, d.activeMode, d.typeName, d.zones[0].name, d.zones[0].count], ['Keyboard', 'Vendor', 3, 1, 'Keyboard', 'Keys', 3]);
  assert.deepEqual(d.modes.map((m) => [m.name, m.speedMax, m.colors.length]), [['Direct', 100, 0], ['Rainbow', 100, 2]]);
  assert.ok(d.activeModeData.toString().includes('Rainbow'));
  // The grid places the LEDs (this one: right to left).
  assert.deepEqual(O.layout(d).map((q) => q.x), [1, 0.5, 0]);
  assert.equal(O.keyLed(d, 'KeyA'), 1);
  assert.equal(O.keyLed(d, 'ControlLeft'), 2, 'Left Control found as "Left Ctrl"');
  assert.equal(O.keyLed(d, 'KeyZ'), -1);
  // Its own mode back, sped up and in other colours.
  const md = O.modeData(d.modes[1], { speed: 1, colors: [[1, 2, 3]] });
  assert.equal(md.readUInt32LE(0), md.length);
  assert.equal(md.readInt32LE(4), 1);
  assert.ok(md.includes(Buffer.from([1, 2, 3, 0])));
  assert.throws(() => O.parseController(Buffer.alloc(10)));
});

test('the client against a pretend OpenRGB: devices, Direct mode, colours, and its own mode back', async () => {
  const got = [];
  const server = net.createServer((sock) => {
    let buf = Buffer.alloc(0);
    sock.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      while (buf.length >= 16) {
        const dev = buf.readUInt32LE(4), id = buf.readUInt32LE(8), size = buf.readUInt32LE(12);
        if (buf.length < 16 + size) return;
        const data = buf.subarray(16, 16 + size);
        buf = buf.subarray(16 + size);
        got.push({ dev, id, data });
        if (id === O.PKT.REQUEST_PROTOCOL_VERSION) sock.write(O.packet(0, id, u32(4)));
        if (id === O.PKT.REQUEST_CONTROLLER_COUNT) sock.write(O.packet(0, id, u32(2)));
        if (id === O.PKT.REQUEST_CONTROLLER_DATA) sock.write(O.packet(dev, id, dev === 0 ? controller('Keyboard', 4) : controller('Mouse', 2)));
      }
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const c = new O.Client({ port: server.address().port });
  try {
    const devs = await c.open();
    assert.deepEqual(devs.map((d) => [d.name, d.leds]), [['Keyboard', 4], ['Mouse', 2]]);
    // Asked in protocol 1 (one fixed layout), named itself, both devices in Direct mode.
    assert.equal(got.find((p) => p.id === O.PKT.REQUEST_CONTROLLER_DATA).data.readUInt32LE(0), 1);
    assert.equal(got.find((p) => p.id === O.PKT.SET_CLIENT_NAME).data.toString(), 'Nabbit\0');
    c.setLeds(devs[0], [[255, 0, 0], [0, 255, 0], [0, 0, 255], [1, 2, 3]]);
    c.setLeds(devs[1], [[9, 9, 9], [9, 9, 9]]);
    c.setLeds(devs[0], [[255, 0, 0], [0, 255, 0], [0, 0, 255], [1, 2, 3]]);
    c.release();
    await new Promise((r) => setTimeout(r, 100));
    assert.deepEqual(got.filter((p) => p.id === O.PKT.SETCUSTOMMODE).map((p) => p.dev), [0, 1], 'Direct mode once each');
    const leds = got.find((p) => p.id === O.PKT.UPDATELEDS).data;
    assert.deepEqual([leds.readUInt32LE(0), leds.readUInt16LE(4), leds[6], leds[11], leds[16]], [22, 4, 255, 255, 255]);
    const back = got.filter((p) => p.id === O.PKT.UPDATEMODE);
    assert.deepEqual(back.map((p) => [p.dev, p.data.readInt32LE(4)]), [[0, 1], [1, 1]]);
    assert.ok(back[0].data.toString().includes('Rainbow'));
  } finally { c.close(); server.close(); }
});

test('the look: the cover\'s colours, brighter on the beat, the idle colour when nothing plays', () => {
  const s = O.newState();
  O.event(s, 'c:0000ff:00ff00', 0);
  O.event(s, 'play', 0);
  O.event(s, 'bpm:120.00:0', 0);
  for (let t = 0; t < 3000; t += 33) O.step(s, t, 0.033);
  assert.ok(s.c1[2] > 240 && s.c1[0] < 10, 'glided to the new colour');
  const onBeat = O.step(s, 3000, 0.001), offBeat = O.step(s, 3400, 0.001);
  assert.ok(onBeat.level > offBeat.level, 'the beat lifts it');
  const pos = Array.from({ length: 10 }, (_, i) => ({ x: i / 9, y: 0.5 }));
  O.bands(s, Array.from({ length: 16 }, (_, i) => (i < 4 ? 1 : 0)));
  O.step(s, 3010, 0.05);
  for (const [id, e] of Object.entries(O.EFFECTS)) {
    const leds = e.paint(s, onBeat, pos, { colors: id === 'meter' ? 'cover' : 'rainbow' });
    assert.equal(leds.length, 10, id);
    assert.ok(leds.every((c) => c.length === 3 && c.every((v) => Number.isInteger(v) && v >= 0 && v <= 255)), id);
  }
  // Spectrum: the bass (left) lit, the treble (right) dim.
  const sp = O.EFFECTS.spectrum.paint(s, onBeat, pos, {});
  assert.ok(Math.max(...sp[0]) > Math.max(...sp[9]));
  // Typing: the key flashes on a keyboard that has it.
  const kb = { index: 3, ledNames: ['Key: A', 'Key: B'], leds: 2 };
  O.keyHit(s, [kb], 'KeyB', 5000);
  const lit = O.typing(s, kb, [{ x: 0, y: 0.5 }, { x: 1, y: 0.5 }], [[0, 0, 0], [0, 0, 0]], { typing: 'flash', typingColor: 'white' }, 5000);
  assert.deepEqual(lit, [[0, 0, 0], [255, 255, 255]]);
  O.event(s, 'stop', 4000);
  for (let t = 4000; t < 8000; t += 33) O.step(s, t, 0.033);
  assert.ok(s.c1[0] > 200, 'back to the idle red');
});
