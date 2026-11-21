const test = require('node:test');
const assert = require('node:assert');
const M = require('../converter/midi');

const sine = (freq, seconds, rate = 22050, amp = 0.5) =>
  Float32Array.from({ length: Math.round(seconds * rate) }, (_, i) => amp * Math.sin((2 * Math.PI * freq * i) / rate));

// Reads note-on / note-off events back out of a format-0 MIDI file.
function events(buf) {
  assert.equal(buf.toString('latin1', 0, 4), 'MThd');
  let i = 22;
  let t = 0;
  const out = [];
  const vlq = () => { let n = 0; let c; do { c = buf[i++]; n = (n << 7) | (c & 0x7f); } while (c & 0x80); return n; };
  while (i < buf.length) {
    t += vlq();
    if (buf[i] === 0xff) { i += 3 + buf[i + 2]; continue; }
    out.push({ t, on: (buf[i] & 0xf0) === 0x90, pitch: buf[i + 1], vel: buf[i + 2] });
    i += 3;
  }
  return out;
}

test('a 440 Hz tone becomes one long A4', () => {
  const { midi, notes } = M.audioToMidi([sine(440, 1)], 22050, { settings: {} });
  assert.ok(notes > 0);
  const ev = events(midi);
  const ons = ev.filter((e) => e.on);
  assert.deepEqual([...new Set(ons.map((e) => e.pitch))], [69]);
  assert.equal(ons.length, 1); // condensed into one note
  assert.ok(ons[0].vel > 100);
  assert.equal(ev.at(-1).on, false);
});

test('a melody, single-note mode', () => {
  const rate = 22050;
  const parts = [261.63, 329.63, 392].map((f) => sine(f, 0.5, rate));
  const all = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let off = 0;
  for (const p of parts) { all.set(p, off); off += p.length; }
  const { midi } = M.audioToMidi([all], rate, { settings: { MidiNoteCount: '1', MidiTimeWindow: '60', MidiBpm: '60' } });
  const ons = events(midi).filter((e) => e.on);
  assert.deepEqual(ons.map((e) => e.pitch), [60, 64, 67]);
  // 60 bpm, 480 ticks per beat: 1 s = 480 ticks; notes start ~0.5 s apart.
  assert.ok(Math.abs(ons[1].t - 240) <= 30 && Math.abs(ons[2].t - 480) <= 30);
});

test('silence gives no notes; settings are clamped', () => {
  assert.equal(M.audioToMidi([new Float32Array(22050)], 22050, { settings: {} }).notes, 0);
  const s = M.settingsOf({ settings: { MidiTimeWindow: '-5', MidiActivation: '7', MidiTranspose: '12' } });
  assert.equal(s.windowMs, 5);
  assert.equal(s.activation, 1);
  assert.equal(s.transpose, 12);
});

const builtIn = (name) => require('../converter/presets.default.json').find((p) => p.name === name);

test('log velocity: the loudest note gets the max velocity, 30 dB down gets half', () => {
  const o = M.settingsOf({ settings: { MidiVelocity: 'Log', MidiRange: '60', MidiMaxVelocity: '110' } });
  assert.equal(M.velocityOf(1, 1, o), 110);
  assert.equal(M.velocityOf(10 ** (-30 / 20), 1, o), 55);
  assert.equal(M.velocityOf(10 ** (-70 / 20), 1, o), 0);
});

test('To Midi: overlapping windows give fine timing, and velocities top out at 110', () => {
  const rate = 22050;
  const all = new Float32Array(rate * 1.5);
  all.set(sine(440, 1, rate), Math.round(rate * 0.5)); // A4 from 0.5 s to 1.5 s
  const { midi } = M.audioToMidi([all], rate, builtIn('To Midi'));
  const ons = events(midi).filter((e) => e.on);
  const a4 = ons.filter((e) => e.pitch === 69);
  assert.ok(a4.length >= 1);
  const top = Math.max(...ons.map((e) => e.vel));
  assert.ok(top >= 100 && top <= 110, `max velocity ${top}`); // held notes average their frames, so just under 110
  // 120 bpm, 480 ticks per beat: 0.5 s = 480 ticks; the window is 46 ms, so the onset lands within ~50 ms.
  assert.ok(Math.abs(a4[0].t - 480) <= 50, `onset at ${a4[0].t}`);
});

test('an unedited old To Midi preset is upgraded; an edited one is kept', () => {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const P = require('../converter/presets');
  const defaults = require('../converter/presets.default.json');
  const oldMidi = { ...builtIn('To Midi (clean)'), name: 'To Midi' };
  for (const edited of [false, true]) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nabbit-midi-'));
    const mine = JSON.parse(JSON.stringify(oldMidi));
    if (edited) mine.settings.MidiNoteCount = '2';
    const list = defaults.filter((p) => !p.name.startsWith('To Midi')).concat([mine]);
    fs.writeFileSync(path.join(dir, 'presets.json'), JSON.stringify(list));
    fs.writeFileSync(path.join(dir, 'presets-seen.json'), JSON.stringify(defaults.map((p) => p.name).filter((n) => n !== 'To Midi (clean)')));
    const got = P.loadPresets(dir);
    const midi = got.find((p) => p.name === 'To Midi');
    assert.equal(midi.settings.MidiHop, edited ? '0' : '11.6');
    assert.equal(midi.settings.MidiNoteCount, edited ? '2' : '0');
    const names = got.map((p) => p.name);
    assert.equal(names[names.indexOf('To Midi') + 1], 'To Midi (clean)');
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
