// Quick downloads from the browser extension's download menu: the option lists it shows, and how a
// chosen set of options becomes a Nabbit job (no format lookup first, so the menu opens instantly).
// Pure functions; main.js runs the jobs.
const Formats = require('./formats');
const music = require('./music');

// The same choices, in the same order and words, as an album in the Music Downloader (src/renderer.js).
const inGroup = (group, items) => items.map((x) => ({ group, ...x }));
const MUSIC_FORMATS = [
  ...inGroup('Best', Formats.BEST_ITEMS),
  ...inGroup('Remux (lossless)', [{ value: 'remux:aac', label: 'AAC (remux)' }, { value: 'remux:ogg', label: 'OGG (remux)' }]),
  ...inGroup('Convert (re-encode)', ['aac', 'mp3', 'ogg', 'flac', 'wav'].map((x) => ({ value: `convert:${x}`, label: `${x.toUpperCase()} (convert)` }))),
  ...inGroup('Original', [{ value: 'orig:best', label: 'Best · Original file if offered' }, { value: 'orig:m4a', label: 'Best · M4A (AAC)' }, { value: 'orig:opus', label: 'Best · WEBM (Opus)' }]),
];
const SLSK_FORMATS = inGroup('Soulseek', Formats.SLSK_ITEMS); // (once you're signed in to it)
// What each starts on, until something else is picked: as in the app.
const DEFAULTS = { youtube: 'best:mp3', other: 'orig:best', video: { quality: 'best', container: 'mp4' } };
// What this Nabbit can do for the extension, so a newer one doesn't offer an older app what it hasn't got.
const CAN = ['play', 'queue', 'later', 'convert', 'extras', 'audio'];
const VIDEO_QUALITIES = [
  { value: 'best', label: 'Best quality' },
  ...[2160, 1440, 1080, 720, 480, 360].map((h) => ({ value: String(h), label: `${h}p` })),
];
const VIDEO_CONTAINERS = [
  { value: 'mp4', label: 'MP4' },
  { value: 'mkv', label: 'MKV' },
  { value: 'webm', label: 'WEBM' },
];

// Everything the menu needs to draw its dropdowns.
function options({ soulseek = false } = {}) {
  const rates = {};
  for (const ext of ['mp3', 'aac', 'ogg', 'flac', 'wav']) rates[ext] = Formats.ratesFor(ext);
  return {
    music: {
      formats: soulseek ? [...SLSK_FORMATS, ...MUSIC_FORMATS] : MUSIC_FORMATS,
      kbps: Formats.AUDIO_KBPS,
      bits: Formats.SAMPLE_BITS,
      lossless: Formats.LOSSLESS,
      rates,
      packages: [{ value: 'folder', label: 'Folder' }, { value: 'zip', label: 'Zip' }],
    },
    video: { qualities: VIDEO_QUALITIES, containers: VIDEO_CONTAINERS, audio: [{ value: 'convert:mp3', label: 'Only the sound · MP3' }, { value: 'orig:m4a', label: 'Only the sound · M4A' }] },
    defaults: DEFAULTS,
    can: CAN,
  };
}

const pick = (list, v, fallback) => (list.some((x) => x.value === v) ? v : fallback);

// Checks the menu's choices; unknown values fall back to the defaults.
function normalize(mode, o = {}) {
  if (mode === 'video') {
    return {
      quality: pick(VIDEO_QUALITIES, String(o.quality || ''), 'best'),
      container: pick(VIDEO_CONTAINERS, String(o.container || ''), 'mp4'),
    };
  }
  const format = pick([...MUSIC_FORMATS, ...SLSK_FORMATS], String(o.format || ''), DEFAULTS.youtube);
  const [kind, ext] = format.split(':');
  const convert = kind === 'convert';
  const lossless = convert && Formats.LOSSLESS.includes(ext);
  const kbps = Number(o.kbps);
  const bits = Number(o.bits);
  const rate = Number(o.sampleRate);
  return {
    format,
    audioKbps: convert && !lossless && Formats.AUDIO_KBPS.includes(kbps) ? kbps : null,
    sampleBits: lossless ? (Formats.SAMPLE_BITS.includes(bits) ? bits : 16) : null,
    sampleRate: convert && Formats.ratesFor(ext).includes(rate) ? rate : null,
    package: o.package === 'zip' ? 'zip' : 'folder',
    cover: o.cover !== false,
    lyrics: o.lyrics !== false,
  };
}

// Video: yt-dlp format sorting picks the best streams up to the chosen height, preferring ones that
// fit the container (H.264 + AAC for MP4, VP9 / AV1 + Opus for WEBM).
function videoArgs({ quality, container }) {
  // (Best: the tallest first. By codec alone, MP4 stopped at the 1080p that YouTube has in H.264.)
  const sort = [quality === 'best' ? (container === 'mkv' ? null : 'res,fps') : `res:${quality}`,
    container === 'mp4' ? 'vcodec:h264,ext:mp4:m4a' : container === 'webm' ? 'ext:webm:webm' : null].filter(Boolean).join(',');
  return { selector: 'bv*+ba/b', sort: sort || null, container };
}

// Music, one track: the same format choices as an album (selector + remux / convert step).
function trackJob(url, opts) {
  // "Highest quality possible" is for YouTube only; elsewhere it means the best original.
  const notYt = !/(^|\.)(youtube\.com|youtu\.be)\//i.test(String(url).replace(/^https?:\/\//, ''));
  const format = notYt && opts.format === 'best:flac' ? 'orig:best' : notYt && opts.format === 'best:mp3' ? 'convert:mp3' : /^slsk:/.test(opts.format) ? 'orig:best' : opts.format; // (Soulseek's: what it falls back on)
  const fmt = music.albumFormat(format);
  return {
    url,
    music: true,
    cover: opts.cover !== false,
    lyrics: opts.lyrics !== false,
    selector: fmt.selector,
    post: fmt.post ? { ...fmt.post, audioKbps: opts.audioKbps, sampleBits: opts.sampleBits, sampleRate: opts.sampleRate } : null,
  };
}

module.exports = { MUSIC_FORMATS, DEFAULTS, VIDEO_QUALITIES, VIDEO_CONTAINERS, options, normalize, videoArgs, trackJob };
