// Quick downloads from the browser extension's download menu: the option lists it shows, and how a
// chosen set of options becomes a Nabbit job (no format lookup first, so the menu opens instantly).
// Pure functions; main.js runs the jobs.
const Formats = require('./formats');
const music = require('./music');

const MUSIC_FORMATS = [
  { group: 'Best', value: 'best:flac', label: 'Highest quality · FLAC (up to 48 kHz)' },
  { group: 'Best', value: 'best:mp3', label: 'Highest quality · MP3 320 (up to 48 kHz)' },
  { group: 'Original', value: 'orig:best', label: 'Best · Original' },
  { group: 'Original', value: 'orig:m4a', label: 'Best · M4A (AAC)' },
  { group: 'Original', value: 'orig:opus', label: 'Best · WEBM (Opus)' },
  { group: 'Remux (lossless)', value: 'remux:aac', label: 'AAC (remux)' },
  { group: 'Remux (lossless)', value: 'remux:ogg', label: 'OGG (remux)' },
  ...['mp3', 'aac', 'ogg', 'flac', 'wav'].map((x) => ({ group: 'Convert (re-encode)', value: `convert:${x}`, label: `${x.toUpperCase()} (convert)` })),
];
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
function options() {
  const rates = {};
  for (const ext of ['mp3', 'aac', 'ogg', 'flac', 'wav']) rates[ext] = Formats.ratesFor(ext);
  return {
    music: {
      formats: MUSIC_FORMATS,
      kbps: Formats.AUDIO_KBPS,
      bits: Formats.SAMPLE_BITS,
      lossless: Formats.LOSSLESS,
      rates,
      packages: [{ value: 'folder', label: 'Folder' }, { value: 'zip', label: 'Zip' }],
    },
    video: { qualities: VIDEO_QUALITIES, containers: VIDEO_CONTAINERS },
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
  const format = pick(MUSIC_FORMATS, String(o.format || ''), 'best:flac');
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
  };
}

// Video: yt-dlp format sorting picks the best streams up to the chosen height, preferring ones that
// fit the container (H.264 + AAC for MP4, VP9 / AV1 + Opus for WEBM).
function videoArgs({ quality, container }) {
  const sort = [quality === 'best' ? null : `res:${quality}`,
    container === 'mp4' ? 'vcodec:h264,ext:mp4:m4a' : container === 'webm' ? 'ext:webm:webm' : null].filter(Boolean).join(',');
  return { selector: 'bv*+ba/b', sort: sort || null, container };
}

// Music, one track: the same format choices as an album (selector + remux / convert step).
function trackJob(url, opts) {
  // "Highest quality possible" is for YouTube only; elsewhere it means the best original.
  const notYt = !/(^|\.)(youtube\.com|youtu\.be)\//i.test(String(url).replace(/^https?:\/\//, ''));
  const format = notYt && opts.format === 'best:flac' ? 'orig:best' : notYt && opts.format === 'best:mp3' ? 'convert:mp3' : opts.format;
  const fmt = music.albumFormat(format);
  return {
    url,
    music: true,
    selector: fmt.selector,
    post: fmt.post ? { ...fmt.post, audioKbps: opts.audioKbps, sampleBits: opts.sampleBits, sampleRate: opts.sampleRate } : null,
  };
}

module.exports = { MUSIC_FORMATS, VIDEO_QUALITIES, VIDEO_CONTAINERS, options, normalize, videoArgs, trackJob };
