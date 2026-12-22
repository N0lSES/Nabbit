// Lights & screens (Settings → Lights & screens): what Nabbit tells SignalRGB and SteelSeries GG.
// Pure parts (tested in test/lights.test.js); main.js sends them, src/lights-sync.js decides when.
//
// SignalRGB: events to Nabbit's own effect (src/assets/signalrgb/Nabbit.html, copied into
// Documents\WhirlwindFX\Effects), as POST http://localhost:16034/canvas/event?sender=nabbit&event=…
// SteelSeries GG (GameSense): the song on OLED screens (keyboards, mice, the Arctis base station):
// title, artist and a progress bar, through the local GameSense server named in coreProps.json.

const GAME = 'NABBIT';

/** coreProps.json's text → "http://127.0.0.1:PORT" (or null). */
function gsAddress(text) {
  try {
    const j = JSON.parse(String(text || ''));
    const a = String(j.address || '').trim();
    return /^(127\.0\.0\.1|localhost):\d{2,5}$/.test(a) ? `http://${a}` : null;
  } catch { return null; }
}

const gsMetadata = () => ({ game: GAME, game_display_name: 'Nabbit', developer: 'Nabbit', deinitialize_timer_length_ms: 15000 });

// The song on a screen: title (wrapping to 2 rows on taller screens isn't asked: screens are 3 rows
// at most), artist, then the progress bar.
const gsBind = () => ({
  game: GAME,
  event: 'NOW_PLAYING',
  value_optional: true,
  handlers: [{
    'device-type': 'screened',
    zone: 'one',
    mode: 'screen',
    datas: [{
      lines: [
        { 'has-text': true, 'context-frame-key': 'title' },
        { 'has-text': true, 'context-frame-key': 'artist' },
        { 'has-progress-bar': true, 'context-frame-key': 'progress' },
      ],
    }],
  }],
});

// Screens are small: long names are shortened (they scroll on some devices; on others they'd be cut).
// Their fonts only have plain letters: accents are taken off (é → e), curly quotes and dashes made
// plain, and "..." for the ellipsis.
const plain = (s) => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/…/g, '...');
const short = (s, n = 40) => { s = plain(s).replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 3)}...` : s; };

/** { title, artist, position, duration, playing } → the GameSense event. */
function gsNowPlaying(now, tick = 0) {
  const pct = now.duration > 0 ? Math.max(0, Math.min(100, Math.round((now.position / now.duration) * 100))) : 0;
  return {
    game: GAME,
    event: 'NOW_PLAYING',
    // value changes every time (GameSense skips an event whose value hasn't changed).
    data: { value: tick % 100, frame: { title: short(`${now.playing ? '' : '|| '}${now.title || 'Nabbit'}`), artist: short(now.artist || ''), progress: pct } },
  };
}

// ---------- SignalRGB ----------
const SIGNAL = 'http://localhost:16034/canvas/event';
const signalUrl = (event) => `${SIGNAL}?sender=nabbit&event=${encodeURIComponent(event)}`;
const hex = (c) => c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
/** Two [r,g,b] colours → "c:rrggbb:rrggbb". */
const colorEvent = (a, b) => `c:${hex(a)}:${hex(b)}`;
/** The beat → "bpm:BPM:MS" (MS until the next beat, as heard). beat: { bpm, offset, time, rate }. */
function bpmEvent(beat) {
  if (!beat || !(beat.bpm > 0)) return null;
  const rate = beat.rate > 0 ? beat.rate : 1;
  const b = ((beat.time - (beat.offset || 0)) * beat.bpm) / 60; // beats since the first
  const toNext = ((Math.ceil(b + 1e-6) - b) * 60) / beat.bpm / rate;
  return `bpm:${(beat.bpm * rate).toFixed(2)}:${Math.round(toNext * 1000)}`;
}
const energyEvent = (e) => `e:${Math.max(0, Math.min(1, Number(e) || 0)).toFixed(2)}`;

/**
 * A cover's pixels ([r,g,b,a, …]) → its two main colours, bright enough to light with: the most
 * common vivid colour, and the next that's clearly different (else a darker take on the first).
 */
function coverColors(px) {
  const bins = new Map();
  for (let i = 0; i + 3 < px.length; i += 4) {
    const r = px[i], g = px[i + 1], b = px[i + 2], a = px[i + 3];
    if (a < 128) continue;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const sat = max ? (max - min) / max : 0;
    if (max < 40) continue; // near black: not a light colour
    const k = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
    const w = 1 + sat * 3; // vivid colours count for more
    const e = bins.get(k) || { n: 0, r: 0, g: 0, b: 0, sat: 0 };
    e.n += w; e.r += r * w; e.g += g * w; e.b += b * w; e.sat += sat * w;
    bins.set(k, e);
  }
  const list = [...bins.values()].map((e) => ({ c: [e.r / e.n, e.g / e.n, e.b / e.n], n: e.n, sat: e.sat / e.n })).sort((a, b) => b.n * (0.3 + b.sat) - a.n * (0.3 + a.sat));
  if (!list.length) return [[226, 35, 26], [120, 20, 15]];
  // Lights look washed out with greys: push the colour's saturation and brightness up a bit.
  const vivid = (c) => {
    const max = Math.max(...c) || 1, min = Math.min(...c);
    const s = (max - min) / max, k = 255 / max;
    const boost = s < 0.25 ? 1 : 1.25;
    return c.map((v) => Math.min(255, (min + (v - min) * boost) * k));
  };
  const first = list[0].c;
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const other = list.find((x) => dist(x.c, first) > 90);
  const one = vivid(first);
  return [one, other ? vivid(other.c) : one.map((v) => v * 0.45)];
}

module.exports = { GAME, gsAddress, gsMetadata, gsBind, gsNowPlaying, signalUrl, colorEvent, bpmEvent, energyEvent, coverColors };
