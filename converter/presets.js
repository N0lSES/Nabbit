// Conversion presets. The defaults (presets.default.json) were imported from File Converter's
// Settings.default.xml with scripts/import-presets.js. Default values below are ported from
// ConversionPreset.InitializeDefaultSettings and Helpers.GetExtensionCategory
// (https://github.com/Th3Nekit/FileConverter, GPL-3.0).
const fs = require('fs');
const path = require('path');

const DEFAULTS_FILE = path.join(__dirname, 'presets.default.json');

const FFMPEG_CUSTOM = { EnableFFMPEGCustomCommand: 'False', FFMPEGCustomCommand: '' };
const IMAGE = { ImageScale: '1', ImageRotation: '0', ImageClampSizePowerOf2: 'False', ImageMaximumSize: '0' };
const VIDEO = { EnableAudio: 'True', VideoScale: '1', VideoRotation: '0', ...FFMPEG_CUSTOM };

// Values used when a preset doesn't set a key.
const DEFAULT_SETTINGS = {
  aac: { AudioBitrate: '128', AudioChannelCount: '0', ...FFMPEG_CUSTOM },
  flac: { AudioChannelCount: '0', ...FFMPEG_CUSTOM },
  ogg: { AudioBitrate: '160', AudioChannelCount: '0', ...FFMPEG_CUSTOM },
  mp3: { AudioEncodingMode: 'Mp3VBR', AudioBitrate: '190', AudioChannelCount: '0', ...FFMPEG_CUSTOM },
  wav: { AudioEncodingMode: 'Wav16', AudioChannelCount: '0', ...FFMPEG_CUSTOM },
  avi: { ...VIDEO, VideoQuality: '20', AudioBitrate: '190' },
  mkv: { ...VIDEO, VideoQuality: '28', VideoEncodingSpeed: 'Medium', AudioBitrate: '128' },
  mp4: { ...VIDEO, VideoQuality: '28', VideoEncodingSpeed: 'Medium', AudioBitrate: '128' },
  mov: { ...VIDEO, VideoQuality: '28', VideoEncodingSpeed: 'Medium', AudioBitrate: '128' },
  ogv: { ...VIDEO, VideoQuality: '7', AudioBitrate: '160' },
  webm: { ...VIDEO, VideoQuality: '40', AudioBitrate: '160' },
  avif: { ...IMAGE, ImageQuality: '50' },
  jpg: { ...IMAGE, ImageQuality: '90' },
  webp: { ...IMAGE, ImageQuality: '40' },
  png: { ...IMAGE },
  gif: { VideoScale: '1', VideoRotation: '0', VideoFramesPerSecond: '15' },
  ico: {},
  pdf: {},
  mid: { ...require('./midi').DEFAULTS }, // audio → MIDI (converter/midi.js)
};

const CATEGORIES = {
  audio: ['aac', 'aiff', 'ape', 'cda', 'flac', 'mp3', 'm4a', 'm4b', 'oga', 'ogg', 'opus', 'wav', 'wma'],
  video: ['3gp', '3gpp', 'avi', 'bik', 'flv', 'm4v', 'mp4', 'mpg', 'mpeg', 'mov', 'mkv', 'ogv', 'rm', 'ts', 'vob', 'webm', 'wmv'],
  image: ['arw', 'avif', 'bmp', 'cr2', 'dds', 'dng', 'exr', 'heic', 'ico', 'jfif', 'jpg', 'jpeg', 'nef', 'png', 'psd', 'raf', 'tga', 'tif', 'tiff', 'svg', 'xcf', 'webp'],
  animatedImage: ['gif'],
  document: ['pdf', 'doc', 'docx', 'ppt', 'pptx', 'odp', 'ods', 'odt', 'xls', 'xlsx'],
};
const categoryOf = (ext) => Object.keys(CATEGORIES).find((c) => CATEGORIES[c].includes(ext)) || 'misc';


function normalize(p) {
  return {
    name: String(p.name),
    outputType: String(p.outputType).toLowerCase(),
    inputTypes: (p.inputTypes || []).map((t) => String(t).toLowerCase()),
    inputPostConversionAction: p.inputPostConversionAction || 'None',
    outputFileNameTemplate: p.outputFileNameTemplate || '(p)(f)',
    settings: { ...(DEFAULT_SETTINGS[String(p.outputType).toLowerCase()] || {}), ...(p.settings || {}) },
  };
}

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

// Built-in presets added after the first release. Existing users get them added to their presets.json once.
const ADDED_LATER = ['To Mov'];

// Built-in presets that were taken out. They're removed from existing users' presets.json too.
const REMOVED = (name) => /^Tempo - Pitch\//.test(String(name || ''));

// Built-in presets whose settings changed. A user copy still holding the old built-in settings
// (never edited) gets the new ones; edited copies are left alone.
const UPGRADED = {
  'To Midi': { MidiTimeWindow: '80', MidiActivation: '0.15', MidiNoteCount: '4', MidiMinNote: '21', MidiMaxNote: '108' },
};

// Built-in presets that now accept more file types. A user copy with exactly the old list gets the new one.
const WIDENED = {
  'To Flac': ['wav', 'ape', 'wma', 'aiff', 'flac'], // was lossless only; FLAC is now offered for every audio / video file
};
const sameSet = (a, b) => Array.isArray(a) && a.length === b.length && b.every((x) => a.includes(x));

function upgradeChanged(list, defaults) {
  let changed = false;
  for (const p of list) {
    const was = WIDENED[p && p.name];
    const wide = was && sameSet(p.inputTypes, was) && defaults.find((d) => d.name === p.name);
    if (wide) { p.inputTypes = [...wide.inputTypes]; changed = true; }
  }
  for (const p of list) {
    const old = UPGRADED[p && p.name];
    const now = old && defaults.find((d) => d.name === p.name);
    if (!now || !p.settings || !Object.entries(old).every(([k, v]) => String(p.settings[k]) === v)) continue;
    p.settings = { ...p.settings, ...now.settings };
    changed = true;
  }
  return changed;
}

// User presets live in <userData>/presets.json. It's created from the defaults the first time.
// presets-seen.json remembers which built-in presets the user has already been given, so new built-ins
// are added automatically while presets the user deleted stay deleted.
function userPresetsFile(userDataDir) {
  const file = path.join(userDataDir, 'presets.json');
  const seenFile = path.join(userDataDir, 'presets-seen.json');
  const defaults = readJson(DEFAULTS_FILE);
  if (!fs.existsSync(file)) {
    fs.mkdirSync(userDataDir, { recursive: true });
    fs.copyFileSync(DEFAULTS_FILE, file);
    fs.writeFileSync(seenFile, JSON.stringify(defaults.map((p) => p.name), null, 2));
    return file;
  }
  try {
    // Installs from before presets-seen.json: they have seen every default except the ones added later.
    const seen = fs.existsSync(seenFile) ? readJson(seenFile)
      : defaults.map((p) => p.name).filter((n) => !ADDED_LATER.includes(n));
    const fresh = defaults.filter((p) => !seen.includes(p.name));
    let list = readJson(file);
    const upgraded = upgradeChanged(list, defaults);
    const kept = list.filter((p) => !(p && REMOVED(p.name)));
    const removed = kept.length !== list.length;
    list = kept;
    if (fresh.length || upgraded || removed) {
      const names = new Set(list.map((p) => p.name));
      for (const p of fresh) {
        if (names.has(p.name)) continue;
        // Put it right after its sibling (e.g. "To Mov" after "To Mp4") when that exists.
        const after = list.findIndex((x) => (x.outputType === 'mp4' && x.name === p.name.replace(/Mov/, 'Mp4'))
          || (p.outputType === 'mid' && x.name === 'To Midi'));
        list.splice(after >= 0 ? after + 1 : list.length, 0, p);
      }
      fs.writeFileSync(file, JSON.stringify(list, null, 2) + '\n');
    }
    if (fresh.length || !fs.existsSync(seenFile)) fs.writeFileSync(seenFile, JSON.stringify(defaults.map((p) => p.name), null, 2));
  } catch {
    // An unreadable presets.json is handled by loadPresets (falls back to the defaults).
  }
  return file;
}

function loadPresets(userDataDir) {
  let list;
  try {
    list = readJson(userPresetsFile(userDataDir));
    if (!Array.isArray(list)) throw new Error('presets.json must contain a list');
  } catch (e) {
    console.error(`presets.json is invalid (${e.message}); using built-in defaults.`);
    list = readJson(DEFAULTS_FILE);
  }
  return list.filter((p) => p && p.name && DEFAULT_SETTINGS[String(p.outputType).toLowerCase()]).map(normalize);
}

function resetPresets(userDataDir) {
  fs.copyFileSync(DEFAULTS_FILE, path.join(userDataDir, 'presets.json'));
  fs.writeFileSync(path.join(userDataDir, 'presets-seen.json'), JSON.stringify(readJson(DEFAULTS_FILE).map((p) => p.name), null, 2));
}

// Typed setting getters (File Converter's GetSettingsValue<T>).
const setting = {
  str: (preset, key) => preset.settings[key] ?? '',
  int: (preset, key) => parseInt(preset.settings[key], 10) || 0,
  float: (preset, key) => parseFloat(preset.settings[key]) || 0,
  bool: (preset, key) => String(preset.settings[key]).toLowerCase() === 'true',
};

// The preset editor's list, checked before it replaces presets.json (a bad entry never gets in).
const ACTIONS = ['None', 'MoveInArchiveFolder', 'Delete'];
function cleanPreset(p) {
  if (!p || typeof p !== 'object') throw new Error('A preset is missing.');
  const name = String(p.name || '').trim().slice(0, 120);
  if (!name) throw new Error('Every preset needs a name.');
  const outputType = String(p.outputType || '').toLowerCase();
  if (!DEFAULT_SETTINGS[outputType]) throw new Error(`"${name}": unknown output type .${outputType}`);
  const inputTypes = [...new Set((Array.isArray(p.inputTypes) ? p.inputTypes : []).map((t) => String(t).toLowerCase().replace(/^\./, '').trim()).filter((t) => /^[a-z0-9]{1,8}$/.test(t)))];
  if (!inputTypes.length) throw new Error(`"${name}": pick at least one kind of file it converts.`);
  const outputFileNameTemplate = String(p.outputFileNameTemplate || '(p)(f)').slice(0, 400);
  if (!/^\((p|path|p:[a-z]+)\)|^[a-z]:[\\/]|^\\\\/i.test(outputFileNameTemplate)) throw new Error(`"${name}": the file name must start with a folder, like (p) (the original's folder) or C:\\…`);
  const inputPostConversionAction = ACTIONS.includes(p.inputPostConversionAction) ? p.inputPostConversionAction : 'None';
  const settings = {};
  for (const [k, v] of Object.entries(p.settings && typeof p.settings === 'object' ? p.settings : {})) {
    if (/^[A-Za-z][A-Za-z0-9]{0,40}$/.test(k) && v != null) settings[k] = String(v).slice(0, 2000);
  }
  return { name, outputType, inputTypes, inputPostConversionAction, outputFileNameTemplate, settings };
}
function savePresets(userDataDir, list) {
  if (!Array.isArray(list) || !list.length) throw new Error('Keep at least one preset.');
  const clean = list.slice(0, 500).map(cleanPreset);
  const seen = new Set();
  for (const p of clean) {
    const k = p.name.toLowerCase();
    if (seen.has(k)) throw new Error(`Two presets are called "${p.name}". Give each its own name.`);
    seen.add(k);
  }
  const file = userPresetsFile(userDataDir);
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(clean, null, 2) + '\n');
  fs.renameSync(tmp, file);
  return loadPresets(userDataDir);
}
// What the editor needs to know: the output types and each one's default settings.
const editorInfo = () => ({ outputTypes: Object.keys(DEFAULT_SETTINGS), defaults: DEFAULT_SETTINGS, categories: CATEGORIES, actions: ACTIONS });

module.exports = { loadPresets, resetPresets, savePresets, cleanPreset, editorInfo, userPresetsFile, categoryOf, setting, CATEGORIES };
