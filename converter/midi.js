// Audio → MIDI. A JavaScript take on NFJones/audio-to-midi (https://github.com/NFJones/audio-to-midi,
// MIT license): the audio is cut into short time windows, each window is run through an FFT, the
// frequency bins are grouped into the MIDI notes they belong to, and the loud enough notes are written
// out as a MIDI file (one MIDI channel per audio channel).
// Differences from the original: a Hann window on each block, velocities scaled to the loudest note in
// the whole file (so quiet recordings still come out), notes limited to a pitch range, and (by default)
// only notes louder than the notes either side of them, so one tone doesn't light up its neighbours.
// Pure functions; converter/index.js decodes the audio with ffmpeg and calls these.

// ---------- Settings (preset keys, with defaults) ----------
const DEFAULTS = {
  MidiTimeWindow: '80',      // ms per analysis window (shorter = finer timing, coarser pitch)
  MidiActivation: '0.15',    // 0–1: notes quieter than this (relative to the loudest) are dropped
  MidiNoteCount: '4',        // keep the n loudest notes per window (0 = all)
  MidiCondense: 'True',      // join a note held across windows into one long note
  MidiCondenseMax: 'False',  // joined notes use the loudest velocity instead of the average
  MidiMaxNoteLength: '0',    // windows; 0 = no limit
  MidiTranspose: '0',        // semitones
  MidiMinNote: '21',         // A0 (lowest piano key)
  MidiMaxNote: '108',        // C8 (highest piano key)
  MidiBpm: '120',
  MidiSeparateChannels: 'False', // one MIDI channel per audio channel (else mixed to mono)
  MidiPeaksOnly: 'True',     // only notes louder than both neighbours (stops a note bleeding into the ones next to it)
  MidiHop: '0',              // ms between window starts; less than the window = overlapping windows (0 = no overlap)
  MidiVelocity: 'Linear',    // Linear: velocity follows loudness; Log: follows decibels (quiet notes keep a usable velocity)
  MidiRange: '60',           // Log only: dB below the loudest note that velocity spans
  MidiMaxVelocity: '127',    // velocity of the loudest note in the file
};

function settingsOf(preset) {
  const s = { ...DEFAULTS, ...(preset.settings || {}) };
  const num = (k, lo, hi) => Math.min(hi, Math.max(lo, Number(s[k]) || 0));
  const bool = (k) => String(s[k]).toLowerCase() === 'true';
  return {
    windowMs: num('MidiTimeWindow', 5, 2000) || 80,
    activation: num('MidiActivation', 0, 1),
    noteCount: Math.round(num('MidiNoteCount', 0, 128)),
    condense: bool('MidiCondense') || bool('MidiCondenseMax'),
    condenseMax: bool('MidiCondenseMax'),
    maxNoteLength: Math.round(num('MidiMaxNoteLength', 0, 1e6)),
    transpose: Math.round(num('MidiTranspose', -127, 127)),
    minNote: Math.round(num('MidiMinNote', 0, 127)),
    maxNote: Math.round(num('MidiMaxNote', 0, 127)),
    bpm: num('MidiBpm', 1, 1000) || 120,
    separateChannels: bool('MidiSeparateChannels'),
    peaksOnly: bool('MidiPeaksOnly'),
    hopMs: num('MidiHop', 0, 2000),
    logVelocity: String(s.MidiVelocity).toLowerCase() === 'log',
    rangeDb: num('MidiRange', 6, 200) || 60,
    maxVelocity: Math.round(num('MidiMaxVelocity', 1, 127)) || 127,
  };
}

// ---------- FFT (radix-2, in place) ----------
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k;
        const b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci;
        const ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti;
        re[a] += tr; im[a] += ti;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = ncr;
      }
    }
  }
}

const midiOf = (freq) => 69 + 12 * Math.log2(freq / 440);

// Samples between window starts (the hop), and the same in ms as the MIDI file sees it.
const stepOf = (o, sampleRate, block) =>
  o.hopMs > 0 && o.hopMs < o.windowMs ? Math.max(1, Math.round((sampleRate * o.hopMs) / 1000)) : block;
const stepMs = (o) => o.frameMs || (o.hopMs > 0 && o.hopMs < o.windowMs ? o.hopMs : o.windowMs);

/**
 * Analyses one channel. Returns per window a Float32Array of loudness per MIDI note (0–127)
 * — the average magnitude of the FFT bins that fall in that note.
 */
function analyseChannel(samples, sampleRate, o, onProgress = () => {}) {
  const block = Math.max(16, Math.round((sampleRate * o.windowMs) / 1000));
  const step = stepOf(o, sampleRate, block);
  let size = 1;
  while (size < block) size <<= 1;
  // Which note each FFT bin belongs to (or -1), worked out once.
  const binNote = new Int16Array(size / 2).fill(-1);
  for (let k = 1; k < size / 2; k++) {
    const p = Math.round(midiOf((k * sampleRate) / size));
    if (p >= 0 && p <= 127) binNote[k] = p;
  }
  const noteBin = Float64Array.from({ length: 128 }, (_, p) => (440 * 2 ** ((p - 69) / 12) * size) / sampleRate);
  const hann = new Float32Array(block);
  for (let i = 0; i < block; i++) hann[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (block - 1 || 1));
  const windows = Math.ceil(samples.length / step);
  const out = [];
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  const sum = new Float32Array(128);
  const cnt = new Uint16Array(128);
  for (let w = 0; w < windows; w++) {
    re.fill(0); im.fill(0);
    const off = w * step;
    for (let i = 0; i < block && off + i < samples.length; i++) re[i] = samples[off + i] * hann[i]; // last block padded with silence
    fft(re, im);
    sum.fill(0); cnt.fill(0);
    for (let k = 1; k < size / 2; k++) {
      const p = binNote[k];
      if (p < 0) continue;
      sum[p] += Math.hypot(re[k], im[k]);
      cnt[p]++;
    }
    const notes = new Float32Array(128);
    for (let p = 0; p < 128; p++) {
      if (cnt[p]) { notes[p] = sum[p] / cnt[p]; continue; }
      // Low notes are narrower than an FFT bin, so some own no bin: read the spectrum at the
      // note's pitch instead (between the two nearest bins), or they'd look silent.
      const k = noteBin[p];
      if (k < 1 || k >= size / 2 - 1) continue;
      const k0 = Math.floor(k);
      const frac = k - k0;
      notes[p] = Math.hypot(re[k0], im[k0]) * (1 - frac) + Math.hypot(re[k0 + 1], im[k0 + 1]) * frac;
    }
    out.push(notes);
    if (w % 200 === 0) onProgress(w / windows);
  }
  return out;
}

/**
 * Loudness per window → notes per window: [{ pitch, velocity }] (velocity 1–127).
 * peak: the loudest value in the whole file (velocities are relative to it).
 */
function velocityOf(value, peak, o) {
  if (!(peak > 0) || !(value > 0)) return 0;
  const rel = o.logVelocity ? 1 + (20 * Math.log10(value / peak)) / o.rangeDb : value / peak;
  return rel > 0 ? Math.round(rel * o.maxVelocity) : 0;
}

function pickNotes(frames, peak, o) {
  const limit = o.activation * 127;
  return frames.map((f) => {
    let notes = [];
    for (let p = o.minNote; p <= o.maxNote; p++) {
      if (o.peaksOnly && ((p > 0 && f[p] < f[p - 1]) || (p < 127 && f[p] < f[p + 1]))) continue;
      const v = velocityOf(f[p], peak, o);
      if (v > 0 && v >= limit) {
        const pitch = p + o.transpose;
        if (pitch >= 0 && pitch <= 127) notes.push({ pitch, velocity: Math.min(127, v) });
      }
    }
    if (o.noteCount > 0 && notes.length > o.noteCount) {
      notes = notes.sort((a, b) => b.velocity - a.velocity).slice(0, o.noteCount);
    }
    return notes;
  });
}

// ---------- MIDI file (SMF format 0) ----------
const TICKS_PER_BEAT = 480;

/**
 * channels: per MIDI channel, notes per window (from pickNotes). All channels have the same windows.
 * Returns the .mid file as a Buffer.
 */
function writeMidi(channels, o) {
  const msToTicks = (ms) => Math.round((ms * TICKS_PER_BEAT * o.bpm) / 60000);
  const events = []; // { tick, order, bytes }
  channels.forEach((windows, ch) => {
    const active = new Map(); // pitch → { on (event), count, total, max, since }
    const off = (pitch, tick) => { events.push({ tick, order: 0, bytes: [0x80 | ch, pitch, 0] }); active.delete(pitch); };
    windows.forEach((notes, w) => {
      const tick = msToTicks(w * stepMs(o));
      const now = new Map(notes.map((n) => [n.pitch, n.velocity]));
      if (!o.condense) for (const pitch of [...active.keys()]) off(pitch, tick);
      for (const [pitch, a] of [...active]) {
        if (!now.has(pitch) || (o.maxNoteLength > 0 && w - a.since >= o.maxNoteLength)) off(pitch, tick);
      }
      for (const [pitch, velocity] of now) {
        const a = active.get(pitch);
        if (a) {
          // Held note: update the velocity of its note-on (average, or the loudest).
          a.count++; a.total += velocity; a.max = Math.max(a.max, velocity);
          a.on.bytes[2] = o.condenseMax ? a.max : Math.max(1, Math.round(a.total / a.count));
        } else {
          const on = { tick, order: 1, bytes: [0x90 | ch, pitch, velocity] };
          events.push(on);
          active.set(pitch, { on, count: 1, total: velocity, max: velocity, since: w });
        }
      }
    });
    const end = msToTicks((windows.length - 1) * stepMs(o) + o.windowMs);
    for (const pitch of [...active.keys()]) off(pitch, end);
  });
  events.sort((a, b) => a.tick - b.tick || a.order - b.order);

  const vlq = (n) => {
    const bytes = [n & 0x7f];
    while ((n >>= 7)) bytes.unshift((n & 0x7f) | 0x80);
    return bytes;
  };
  const tempo = Math.round(60000000 / o.bpm);
  const track = [
    0, 0xff, 0x51, 3, (tempo >> 16) & 0xff, (tempo >> 8) & 0xff, tempo & 0xff, // tempo
    0, 0xff, 0x58, 4, 4, 2, 24, 8, // 4/4
  ];
  let last = 0;
  for (const e of events) {
    track.push(...vlq(e.tick - last), ...e.bytes);
    last = e.tick;
  }
  track.push(0, 0xff, 0x2f, 0); // end of track
  const header = Buffer.from([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, (TICKS_PER_BEAT >> 8) & 0xff, TICKS_PER_BEAT & 0xff]);
  const len = Buffer.alloc(4);
  len.writeUInt32BE(track.length);
  return Buffer.concat([header, Buffer.from('MTrk'), len, Buffer.from(track)]);
}

/**
 * The whole conversion, on decoded audio.
 * channelSamples: Float32Array per audio channel (mono: one). Returns { midi: Buffer, notes: count }.
 */
function audioToMidi(channelSamples, sampleRate, preset, onProgress = () => {}) {
  const o = settingsOf(preset);
  const block = Math.max(16, Math.round((sampleRate * o.windowMs) / 1000));
  o.frameMs = (stepOf(o, sampleRate, block) * 1000) / sampleRate; // exact hop, so timing doesn't drift
  const n = channelSamples.length;
  const frames = channelSamples.slice(0, 16).map((s, i) =>
    analyseChannel(s, sampleRate, o, (f) => onProgress((i + f) / n)));
  let peak = 0;
  for (const ch of frames) for (const f of ch) for (let p = o.minNote; p <= o.maxNote; p++) if (f[p] > peak) peak = f[p];
  const channels = frames.map((ch) => pickNotes(ch, peak, o));
  const midi = writeMidi(channels, o);
  const notes = channels.reduce((s, ch) => s + ch.reduce((t, w) => t + w.length, 0), 0);
  return { midi, notes };
}

module.exports = { DEFAULTS, settingsOf, velocityOf, fft, analyseChannel, pickNotes, writeMidi, audioToMidi };
