// OpenRGB (Settings → Lights & screens): Nabbit lights your devices itself through OpenRGB's SDK server
// (OpenRGB → SDK Server → Start Server, port 6742 on this PC). Each device can have:
//   - one of Nabbit's music effects (EFFECTS below: the cover's colours flowing, pulsing on the beat, a
//     spectrum, a level meter, a rainbow on the tempo, a strobe, sparkles, one colour),
//   - its own built-in effect (the device's modes, as OpenRGB lists them: Rainbow wave, Breathing…), with
//     its speed and, where it takes colours, the song's cover colours,
//   - or nothing (left as it was).
// Keyboards can also light up where you type (TYPING: a flash on the key, a ripple, a row wave).
// Nabbit puts a device in its Direct mode while it lights it, and gives each one its own mode back when
// it stops.
// The protocol (OpenRGB's NetworkClient): each packet is "ORGB", the device's index, the packet's id and
// its length (all little-endian u32), then its data. Nabbit asks for protocol 1 (one fixed layout).
// Pure parts are tested (test/openrgb.test.js).
const net = require('net');

const PORT = 6742;
const PROTOCOL = 1;
const PKT = {
  REQUEST_CONTROLLER_COUNT: 0,
  REQUEST_CONTROLLER_DATA: 1,
  REQUEST_PROTOCOL_VERSION: 40,
  SET_CLIENT_NAME: 50,
  UPDATELEDS: 1050,
  SETCUSTOMMODE: 1100,
  UPDATEMODE: 1101,
};
// A mode's flags (OpenRGB's RGBController.h).
const MODE = { HAS_SPEED: 1 << 0, HAS_DIRECTION_LR: 1 << 1, HAS_DIRECTION_UD: 1 << 2, HAS_DIRECTION_HV: 1 << 3, HAS_BRIGHTNESS: 1 << 4, HAS_PER_LED_COLOR: 1 << 5, HAS_MODE_SPECIFIC_COLOR: 1 << 6, HAS_RANDOM_COLOR: 1 << 7 };
const COLOR_MODE = { NONE: 0, PER_LED: 1, MODE_SPECIFIC: 2, RANDOM: 3 };
const DEVICE_TYPE = ['Motherboard', 'RAM', 'Graphics card', 'Cooler', 'LED strip', 'Keyboard', 'Mouse', 'Mouse mat', 'Headset', 'Headset stand', 'Gamepad', 'Light', 'Speaker', 'Virtual', 'Storage', 'Case', 'Microphone', 'Accessory', 'Keypad'];

function packet(dev, id, data = Buffer.alloc(0)) {
  const h = Buffer.alloc(16);
  h.write('ORGB', 0, 'ascii');
  h.writeUInt32LE(dev >>> 0, 4);
  h.writeUInt32LE(id >>> 0, 8);
  h.writeUInt32LE(data.length, 12);
  return Buffer.concat([h, data]);
}
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0, 0); return b; };
const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16LE(n & 0xffff, 0); return b; };
const i32 = (n) => { const b = Buffer.alloc(4); b.writeInt32LE(n | 0, 0); return b; };
const str = (s) => { const b = Buffer.from(`${s}\0`, 'utf8'); return Buffer.concat([u16(b.length), b]); };

/**
 * A controller's data (protocol 1) → { name, vendor, type, typeName, leds, ledNames, activeMode, modes,
 * zones: [{ name, count, start, matrix: { height, width, map } | null }] }.
 */
function parseController(buf) {
  let o = 0;
  const need = (n) => { if (o + n > buf.length) throw new Error('short controller data'); };
  const rU16 = () => { need(2); const v = buf.readUInt16LE(o); o += 2; return v; };
  const rU32 = () => { need(4); const v = buf.readUInt32LE(o); o += 4; return v; };
  const rI32 = () => { need(4); const v = buf.readInt32LE(o); o += 4; return v; };
  const rStr = () => { const n = rU16(); need(n); const s = buf.toString('utf8', o, o + n).replace(/\0+$/, ''); o += n; return s; };
  rU32(); // its size
  const type = rI32();
  const name = rStr(), vendor = rStr();
  rStr(); rStr(); rStr(); rStr(); // description, version, serial, location
  const nm = rU16();
  const activeMode = rI32();
  const modes = [];
  for (let i = 0; i < nm; i++) {
    const at = o;
    const m = { index: i, name: rStr(), value: rI32(), flags: rU32(), speedMin: rU32(), speedMax: rU32(), colorsMin: rU32(), colorsMax: rU32(), speed: rU32(), direction: rU32(), colorMode: rU32() };
    const nc = rU16();
    m.colors = [];
    for (let k = 0; k < nc; k++) { need(4); m.colors.push([buf[o], buf[o + 1], buf[o + 2]]); o += 4; }
    m.raw = Buffer.from(buf.subarray(at, o));
    modes.push(m);
  }
  const zones = [];
  const nz = rU16();
  let start = 0;
  for (let i = 0; i < nz; i++) {
    const zn = rStr(); rI32(); rU32(); rU32();
    const count = rU32();
    const ml = rU16();
    let matrix = null;
    if (ml >= 8) {
      need(ml);
      const end = o + ml;
      const height = rU32(), width = rU32();
      const map = [];
      for (let k = 0; k < height * width && o + 4 <= end; k++) map.push(rU32());
      o = end;
      matrix = { height, width, map };
    } else { need(ml); o += ml; }
    zones.push({ name: zn, count, start, matrix });
    start += count;
  }
  const nl = rU16();
  const ledNames = [];
  for (let i = 0; i < nl; i++) { ledNames.push(rStr()); rU32(); }
  const colors = rU16();
  return { name, vendor, type, typeName: DEVICE_TYPE[type] || 'Device', leds: colors || nl, ledNames, activeMode, activeModeData: modes[activeMode] ? modes[activeMode].raw : null, modes, zones };
}

/**
 * Where each LED sits on its device, 0 … 1 across and down: from a zone's grid when it has one
 * (keyboards), else along the zone, the zones one under another.
 */
function layout(dev) {
  const pos = new Array(dev.leds).fill(null);
  const zs = dev.zones.length ? dev.zones : [{ count: dev.leds, start: 0, matrix: null }];
  zs.forEach((z, zi) => {
    if (z.matrix && z.matrix.width && z.matrix.height) {
      const { width: w, height: h, map } = z.matrix;
      for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
        const v = map[r * w + c];
        if (v === 0xffffffff || v == null || v >= z.count || z.start + v >= pos.length) continue;
        pos[z.start + v] = { x: w > 1 ? c / (w - 1) : 0.5, y: h > 1 ? r / (h - 1) : 0.5 };
      }
    }
    for (let k = 0; k < z.count && z.start + k < pos.length; k++) {
      if (pos[z.start + k]) continue;
      pos[z.start + k] = { x: z.count > 1 ? k / (z.count - 1) : 0.5, y: zs.length > 1 ? zi / (zs.length - 1) : 0.5 };
    }
  });
  for (let i = 0; i < pos.length; i++) if (!pos[i]) pos[i] = { x: dev.leds > 1 ? i / (dev.leds - 1) : 0.5, y: 0.5 };
  return pos;
}

/** n colours ([r,g,b]) → an UPDATELEDS packet's data. */
function ledsData(colors) {
  const n = colors.length;
  const b = Buffer.alloc(4 + 2 + n * 4);
  b.writeUInt32LE(b.length, 0);
  b.writeUInt16LE(n, 4);
  colors.forEach((c, i) => { b[6 + i * 4] = c[0] & 255; b[7 + i * 4] = c[1] & 255; b[8 + i * 4] = c[2] & 255; b[9 + i * 4] = 0; });
  return b;
}
/** An UPDATEMODE packet's data: the mode, its speed (0 … 1 of its range) and colours changed if given. */
function modeData(m, o = {}) {
  let speed = m.speed;
  if (o.speed != null && m.flags & MODE.HAS_SPEED) {
    const k = Math.max(0, Math.min(1, o.speed));
    speed = Math.round(m.speedMin + (m.speedMax - m.speedMin) * k); // some devices count down (min > max): the same sum
  }
  let colors = m.colors;
  if (o.colors && m.colorMode === COLOR_MODE.MODE_SPECIFIC && m.colorsMax > 0) {
    const n = Math.max(m.colorsMin || 1, Math.min(m.colorsMax, Math.max(m.colors.length, 1)));
    colors = Array.from({ length: n }, (_, i) => o.colors[i % o.colors.length].map((v) => Math.round(v)));
  }
  const body = Buffer.concat([str(m.name), i32(m.value), u32(m.flags), u32(m.speedMin), u32(m.speedMax), u32(m.colorsMin), u32(m.colorsMax), u32(speed), u32(m.direction), u32(m.colorMode),
    u16(colors.length), ...colors.map((c) => Buffer.from([c[0] & 255, c[1] & 255, c[2] & 255, 0]))]);
  const all = Buffer.concat([u32(0), i32(m.index), body]);
  all.writeUInt32LE(all.length, 0);
  return all;
}

// ---------- The music: shared by all the effects ----------
const mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
function hsv(h, s = 1, v = 1) {
  h = ((h % 1) + 1) % 1;
  const i = Math.floor(h * 6), f = h * 6 - i, p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s);
  const [r, g, b] = [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][i % 6];
  return [r * 255, g * 255, b * 255];
}
const hexRgb = (h) => { const v = parseInt(String(h || '').replace('#', ''), 16); return Number.isNaN(v) ? null : [(v >> 16) & 255, (v >> 8) & 255, v & 255]; };
const newState = () => ({ c1: [226, 35, 26], c2: [255, 140, 60], t1: [226, 35, 26], t2: [255, 140, 60], bpm: 0, beatAt: 0, energy: 0, energyT: 0, state: 'stop', lastEvent: 0, flowT: 0, hue: 0,
  bands: new Array(16).fill(0), bandsT: new Array(16).fill(0), sparks: [], keys: [], lastBeatN: -1 });
/** One of the events Nabbit sends its lighting (c:…, bpm:…, e:…, play / pause / stop) → into the state. */
function event(s, ev, now) {
  const p = String(ev).split(':');
  s.lastEvent = now;
  if (p[0] === 'c' && p.length === 3) { const a = hexRgb(p[1]), b = hexRgb(p[2]); if (a && b) { s.t1 = a; s.t2 = b; } }
  else if (p[0] === 'bpm' && p.length === 3) { s.bpm = Number(p[1]) || 0; s.beatAt = now + (Number(p[2]) || 0); }
  else if (p[0] === 'e') s.energyT = Math.max(0, Math.min(1, Number(p[1]) || 0));
  else if (ev === 'play' || ev === 'pause' || ev === 'stop') s.state = ev;
}
/** The spectrum (16 bands, 0 … 1, low to high) as it is now. */
function bands(s, arr) {
  if (!Array.isArray(arr)) return;
  for (let i = 0; i < 16; i++) s.bandsT[i] = Math.max(0, Math.min(1, Number(arr[i]) || 0));
}
/** The effects' clock, dt seconds on. o: { pulse, speed, idle } → { level, beat, rawBeat, idle, newBeat }. */
function step(s, now, dt, o = {}) {
  const idle = s.state !== 'play' || now - s.lastEvent > 30000;
  const ic = o.idle || [226, 35, 26];
  const k = 1 - Math.exp(-dt * 3);
  s.c1 = mix(s.c1, idle ? ic : s.t1, k);
  s.c2 = mix(s.c2, idle ? mix(ic, [0, 0, 0], 0.5) : s.t2, k);
  s.energy += (s.energyT - s.energy) * (1 - Math.exp(-dt * 8));
  for (let i = 0; i < 16; i++) {
    const t = idle ? 0 : s.bandsT[i];
    s.bands[i] = t > s.bands[i] ? t : s.bands[i] + (t - s.bands[i]) * (1 - Math.exp(-dt * 6)); // up at once, down gently
  }
  let beat = 0, beatN = s.lastBeatN;
  if (!idle && s.bpm > 0) {
    const period = 60000 / s.bpm;
    const since = (((now - s.beatAt) % period) + period) % period;
    beat = Math.exp(-since / (period * 0.22));
    beatN = Math.floor((now - s.beatAt) / period);
  }
  const amt = o.pulse != null ? o.pulse : 0.6;
  let level = idle ? 0.35 + 0.15 * Math.sin(now / 1400) : 0.45 + 0.35 * s.energy + amt * 0.4 * beat;
  level = Math.max(0.05, Math.min(1, level));
  const sp = o.speed != null ? o.speed : 0.35;
  s.flowT += dt * (0.05 + sp * (idle ? 0.2 : 0.6 + s.energy));
  // The rainbow turns once every 8 beats (slowly with no tempo).
  s.hue += dt * (s.bpm > 0 && !idle ? (s.bpm / 60 / 8) * (0.5 + sp) : 0.03 + sp * 0.05);
  const newBeat = beatN !== s.lastBeatN;
  s.lastBeatN = beatN;
  return { level, beat: beat * amt, rawBeat: beat, idle, newBeat: newBeat && !idle && s.bpm > 0, dt };
}

// The colours an effect paints with, at p (0 … 1): the cover's two, your own two, or the rainbow.
function palette(s, o = {}) {
  if (o.colors === 'rainbow') return (p) => hsv(s.hue + p * 0.5);
  if (o.colors === 'custom') { const a = hexRgb(o.color1) || [255, 0, 80], b = hexRgb(o.color2) || [0, 120, 255]; return (p) => mix(b, a, p); }
  return (p) => mix(s.c2, s.c1, p);
}
const clamp = (c, k) => c.map((v) => Math.max(0, Math.min(255, Math.round(v * k))));

// ---------- Nabbit's effects ----------
// Each paints (s, f, pos, o) → a colour per LED. pos: layout(); o: the options (colors, pulse, speed…).
const EFFECTS = {
  flow: {
    name: 'Flow', about: 'The two colours drifting across, flashing on the beat',
    paint(s, f, pos, o) {
      const pal = palette(s, o), x = Math.sin(s.flowT) * 0.5 + 0.5;
      return pos.map((q) => {
        let c = pal(0.5 + 0.5 * Math.cos((q.x - x) * Math.PI * 2));
        if (f.beat > 0.05) c = mix(c, pal(1), Math.min(1, f.beat * 0.6));
        return clamp(c, f.level);
      });
    },
  },
  pulse: {
    name: 'Pulse', about: 'All one colour, a bright pulse on every beat',
    paint(s, f, pos, o) {
      const pal = palette(s, o);
      const k = f.idle ? f.level : Math.min(1, 0.2 + Math.max(f.rawBeat * (o.pulse != null ? o.pulse : 0.6) * 1.3, s.energy * 0.5));
      return pos.map((q) => clamp(pal(0.7 + 0.3 * q.x), k));
    },
  },
  spectrum: {
    name: 'Spectrum', about: 'Bass on the left to treble on the right, each column as loud as its band',
    paint(s, f, pos, o) {
      const pal = palette(s, o), rows = pos.some((q) => Math.abs(q.y - 0.5) > 0.01);
      return pos.map((q) => {
        const b = q.x * 15, i = Math.min(15, Math.floor(b)), v = s.bands[i] + ((s.bands[Math.min(15, i + 1)] || 0) - s.bands[i]) * (b - i);
        if (f.idle) return clamp(pal(q.x), 0.3);
        // Rows: fills from the bottom up. One row: as bright as its band.
        return clamp(pal(q.x), rows ? (1 - q.y <= v * 1.15 + 0.04 ? 1 : 0.06) : Math.max(0.06, v));
      });
    },
  },
  meter: {
    name: 'Level meter', about: 'Fills left to right with how loud it is, amber then red at the top',
    paint(s, f, pos, o) {
      const lvl = f.idle ? 0 : Math.min(1, s.energy * 1.7);
      const pal = palette(s, o);
      return pos.map((q) => {
        if (q.x > lvl + 0.001) return [0, 0, 0];
        const c = !o.colors || o.colors === 'cover' ? (q.x > 0.85 ? [255, 30, 20] : q.x > 0.65 ? [255, 180, 0] : pal(0.3 + q.x * 0.7)) : pal(q.x);
        return clamp(c, 1);
      });
    },
  },
  rainbow: {
    name: 'Rainbow', about: 'A rainbow wave, moving with the tempo',
    paint(s, f, pos) { return pos.map((q) => clamp(hsv(s.hue + q.x * 0.6 + q.y * 0.15), Math.min(1, 0.4 + 0.6 * f.level + f.beat * 0.2))); },
  },
  strobe: {
    name: 'Strobe', about: 'A flash on every beat, dark between',
    paint(s, f, pos, o) {
      const pal = palette(s, o), k = f.idle ? f.level * 0.6 : Math.pow(f.rawBeat, 3);
      return pos.map(() => clamp(o.colors === 'white' ? [255, 255, 255] : pal(1), k));
    },
  },
  sparkle: {
    name: 'Sparkle', about: 'LEDs twinkling, more of them when the music is busy',
    paint(s, f, pos, o) {
      const pal = palette(s, o), dt = f.dt || 0.033;
      const rate = f.idle ? 0.5 : 2 + s.energy * 30 + (f.newBeat ? 20 : 0);
      const want = rate * dt * Math.max(1, pos.length / 20);
      for (let k = 0; k < want && s.sparks.length < pos.length * 2; k++) s.sparks.push({ i: Math.floor(Math.random() * pos.length), life: 1, c: Math.random() });
      const out = pos.map(() => clamp(pal(0.2), 0.12 * f.level));
      s.sparks = s.sparks.filter((x) => (x.life -= dt * 1.8) > 0);
      for (const x of s.sparks) if (x.i < out.length) out[x.i] = clamp(pal(0.5 + x.c * 0.5), Math.max(x.life, 0.12));
      return out;
    },
  },
  solid: {
    name: 'One colour', about: 'The main colour, still (it changes with the song)',
    paint(s, f, pos, o) { const c = palette(s, o)(1); return pos.map(() => clamp(c, f.idle ? 0.5 : 1)); },
  },
};

// ---------- Typing: keyboards light up where you type ----------
// A key (KeyboardEvent.code: KeyA, Digit1, ShiftLeft…) → the name OpenRGB gives that key's LED.
const KEY_NAMES = {
  Escape: 'Escape', Backquote: '`', Minus: '-', Equal: '=', Backspace: 'Backspace', Tab: 'Tab', BracketLeft: '[', BracketRight: ']', Backslash: '\\ (ANSI)',
  CapsLock: 'Caps Lock', Semicolon: ';', Quote: "'", Enter: 'Enter', ShiftLeft: 'Left Shift', Comma: ',', Period: '.', Slash: '/', ShiftRight: 'Right Shift',
  ControlLeft: 'Left Control', MetaLeft: 'Left Windows', AltLeft: 'Left Alt', Space: 'Space', AltRight: 'Right Alt', MetaRight: 'Right Windows', ContextMenu: 'Menu',
  ControlRight: 'Right Control', PrintScreen: 'Print Screen', ScrollLock: 'Scroll Lock', Pause: 'Pause/Break', Insert: 'Insert', Home: 'Home', PageUp: 'Page Up',
  Delete: 'Delete', End: 'End', PageDown: 'Page Down', ArrowUp: 'Up Arrow', ArrowLeft: 'Left Arrow', ArrowDown: 'Down Arrow', ArrowRight: 'Right Arrow',
  NumLock: 'Num Lock', NumpadDivide: 'Number Pad /', NumpadMultiply: 'Number Pad *', NumpadSubtract: 'Number Pad -', NumpadAdd: 'Number Pad +',
  NumpadEnter: 'Number Pad Enter', NumpadDecimal: 'Number Pad .', IntlBackslash: '\\ (ISO)',
};
function keyName(code) {
  code = String(code || '');
  let m;
  if ((m = /^Key([A-Z])$/.exec(code))) return m[1];
  if ((m = /^Digit(\d)$/.exec(code))) return m[1];
  if ((m = /^F(\d{1,2})$/.exec(code))) return `F${m[1]}`;
  if ((m = /^Numpad(\d)$/.exec(code))) return `Number Pad ${m[1]}`;
  return KEY_NAMES[code] || null;
}
const normKey = (s) => String(s || '').toLowerCase().replace(/^key:\s*/, '').trim();
const KEY_ALT = { 'left control': 'left ctrl', 'right control': 'right ctrl', 'left windows': 'left win', 'right windows': 'right win', '\\ (ansi)': '\\', '\\ (iso)': '\\', 'number pad enter': 'num enter', 'pause/break': 'pause' };
/** The LED for a key on a device (by OpenRGB's LED names: "Key: A"…), or -1. */
function keyLed(dev, code) {
  const want = keyName(code);
  if (!want || !dev.ledNames) return -1;
  const w = normKey(want);
  if (!dev._keys) { dev._keys = new Map(); dev.ledNames.forEach((n, i) => { const k = normKey(n); if (!dev._keys.has(k)) dev._keys.set(k, i); }); }
  if (dev._keys.has(w)) return dev._keys.get(w);
  const alt = KEY_ALT[w];
  return alt && dev._keys.has(alt) ? dev._keys.get(alt) : -1;
}
/** A key pressed: kept (for the typing effect) on each keyboard that has it. */
function keyHit(s, devices, code, now) {
  for (const d of devices) {
    const i = keyLed(d, code);
    if (i >= 0) s.keys.push({ dev: d.index, i, at: now });
  }
  if (s.keys.length > 300) s.keys.splice(0, s.keys.length - 300);
}
const TYPING = {
  off: { name: 'Off' },
  flash: { name: 'Key flash', about: 'The key you press lights up, then fades' },
  ripple: { name: 'Ripple', about: 'A ring spreads out from the key you press' },
  wave: { name: 'Row wave', about: 'The key and its row light up, fading out sideways' },
};
/** The typing effect over a keyboard's colours (out), for presses on it. o: { typing, typingColor, typingCustom, typingFade }. */
function typing(s, dev, pos, out, o, now) {
  const kind = o.typing || 'off';
  if (kind === 'off' || !TYPING[kind]) return out;
  const life = (o.typingFade || 0.6) * 1000;
  const col = o.typingColor === 'white' ? [255, 255, 255] : o.typingColor === 'custom' ? hexRgb(o.typingCustom) || [255, 255, 255] : s.c1.map((v) => Math.min(255, v * 1.2 + 40));
  for (const k of s.keys) {
    if (k.dev !== dev.index) continue;
    const age = now - k.at;
    if (age < 0 || age > life * (kind === 'ripple' ? 1.6 : 1)) continue;
    const t = age / life, p0 = pos[k.i];
    if (!p0) continue;
    if (kind === 'flash') { out[k.i] = mix(out[k.i], col, 1 - t).map(Math.round); continue; }
    for (let i = 0; i < pos.length; i++) {
      const q = pos[i];
      let a = 0;
      if (kind === 'ripple') {
        const d = Math.hypot((q.x - p0.x) * 2, q.y - p0.y), r = t * 0.9;
        a = Math.max(0, 1 - Math.abs(d - r) / 0.08) * (1 - t / 1.6);
        if (i === k.i && t < 0.25) a = 1;
      } else if (kind === 'wave') {
        if (Math.abs(q.y - p0.y) > 0.05) continue;
        a = Math.max(0, 1 - Math.abs(q.x - p0.x) / Math.max(0.05, t * 0.6)) * (1 - t);
      }
      if (a > 0) out[i] = mix(out[i], col, Math.min(1, a)).map(Math.round);
    }
  }
  return out;
}
/** The keys pressed longer ago than any effect shows: forgotten. */
function forgetKeys(s, now, o = {}) { const life = (o.typingFade || 0.6) * 1000 * 1.7; s.keys = s.keys.filter((k) => now - k.at < life); }

// ---------- The connection ----------
class Client {
  constructor({ host = '127.0.0.1', port = PORT, name = 'Nabbit' } = {}) {
    this.host = host; this.port = port; this.name = name;
    this.sock = null; this.buf = Buffer.alloc(0); this.waiting = []; this.devices = []; this.proto = 0;
  }
  connect(ms = 1500) {
    return new Promise((resolve, reject) => {
      const sock = net.connect({ host: this.host, port: this.port });
      const t = setTimeout(() => { sock.destroy(); reject(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })); }, ms);
      sock.once('connect', () => { clearTimeout(t); this.sock = sock; sock.setNoDelay(true); resolve(); });
      sock.once('error', (e) => { clearTimeout(t); reject(e); });
      sock.on('data', (d) => this.take(d));
      sock.on('close', () => { this.sock = null; for (const w of this.waiting.splice(0)) w.reject(new Error('closed')); });
      sock.on('error', () => {});
    });
  }
  take(d) {
    this.buf = Buffer.concat([this.buf, d]);
    while (this.buf.length >= 16) {
      if (this.buf.toString('ascii', 0, 4) !== 'ORGB') { this.close(); return; }
      const size = this.buf.readUInt32LE(12);
      if (this.buf.length < 16 + size) return;
      const id = this.buf.readUInt32LE(8), data = this.buf.subarray(16, 16 + size);
      this.buf = this.buf.subarray(16 + size);
      const i = this.waiting.findIndex((w) => w.id === id);
      if (i >= 0) { const [w] = this.waiting.splice(i, 1); clearTimeout(w.timer); w.resolve(data); }
    }
  }
  send(dev, id, data) { if (this.sock) this.sock.write(packet(dev, id, data)); }
  ask(dev, id, data, ms = 2000) {
    return new Promise((resolve, reject) => {
      if (!this.sock) { reject(new Error('not connected')); return; }
      const w = { id, resolve, reject, timer: setTimeout(() => { this.waiting = this.waiting.filter((x) => x !== w); reject(new Error('timeout')); }, ms) };
      this.waiting.push(w);
      this.send(dev, id, data);
    });
  }
  /** Connects, says who it is, lists the devices (each with its LEDs' layout). */
  async open() {
    await this.connect();
    try { const v = await this.ask(0, PKT.REQUEST_PROTOCOL_VERSION, u32(PROTOCOL), 1000); this.proto = Math.min(PROTOCOL, v.readUInt32LE(0)); } catch { this.proto = 0; }
    this.send(0, PKT.SET_CLIENT_NAME, Buffer.from(`${this.name}\0`, 'utf8'));
    const n = (await this.ask(0, PKT.REQUEST_CONTROLLER_COUNT)).readUInt32LE(0);
    this.devices = [];
    for (let i = 0; i < Math.min(n, 64); i++) {
      try {
        const d = parseController(await this.ask(i, PKT.REQUEST_CONTROLLER_DATA, this.proto ? u32(this.proto) : Buffer.alloc(0)));
        if (d.leds > 0) { d.index = i; d.pos = layout(d); d.lit = null; this.devices.push(d); }
      } catch { /* that one couldn't be read: left alone */ }
    }
    return this.devices;
  }
  /** Lit by Nabbit (its Direct mode), switched once. */
  direct(d) { if (d.lit !== 'direct') { this.send(d.index, PKT.SETCUSTOMMODE); d.lit = 'direct'; } }
  setLeds(d, colors) { this.direct(d); this.send(d.index, PKT.UPDATELEDS, ledsData(colors)); }
  /** One of its own modes, with its speed and colours (o: { speed, colors }). */
  setMode(d, m, o = {}) { this.send(d.index, PKT.UPDATEMODE, modeData(m, o)); d.lit = `mode:${m.index}`; }
  /** A device (or all) back in the mode it had before Nabbit. */
  release(d) {
    for (const x of d ? [d] : this.devices) {
      const m = x.modes[x.activeMode];
      if (m && x.lit) this.send(x.index, PKT.UPDATEMODE, modeData(m));
      x.lit = null;
    }
  }
  close() { if (this.sock) { this.sock.destroy(); this.sock = null; } }
}

module.exports = { PORT, PKT, MODE, COLOR_MODE, packet, parseController, layout, ledsData, modeData, step, event, bands, newState, palette, hsv, EFFECTS, TYPING, keyName, keyLed, keyHit, typing, forgetKeys, Client };
