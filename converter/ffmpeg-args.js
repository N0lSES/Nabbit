// Builds ffmpeg command lines for a preset. Ported from File Converter's
// ConversionJob_FFMPEG.cs and ConversionJob_FFMPEG.Converters.cs
// (https://github.com/Th3Nekit/FileConverter, GPL-3.0).
// Arguments are built as arrays (no shell), so paths never need quoting.
const os = require('os');
const path = require('path');
const { setting } = require('./presets');
const { generateUniquePath } = require('./paths');
const { audioKeepArgs } = require('./tags');

const BASE_ARGS = ['-hide_banner', '-nostdin', '-n', '-progress', 'pipe:1'];
// Lets Windows read MP3 tags. src: http://jonhall.info/how_to/create_id3_tags_using_ffmpeg
const MP3_METADATA = ['-id3v2_version', '3', '-write_id3v1', '1'];
// AAC has no standard tag system; ApeV2 is compatible. src: http://eolindel.free.fr/foobar/tags.shtml
const AAC_METADATA = ['-write_apetag', '1'];

const num = (x) => String(Number(x.toFixed(2))); // C# float.ToString("#.##")
const nearly = (a, b, eps) => Math.abs(a - b) < eps;

// ---------- Quality tables (Converters.cs) ----------
const MP3_VBR = { 245: 0, 225: 1, 190: 2, 175: 3, 165: 4, 130: 5, 115: 6, 100: 7, 85: 8, 65: 9 };
const OGG_VBR = { 500: 10, 320: 9, 256: 8, 224: 7, 192: 6, 160: 5, 128: 4, 112: 3, 96: 2, 80: 1, 64: 0, 48: -1, 32: -2 };
const AAC_VBR = { 460: '3.9', 340: '3', 256: '2.2', 224: '1.9', 192: '1.6', 155: '1.3', 128: '1', 112: '0.9', 96: '0.75', 80: '0.6', 64: '0.45', 48: '0.3', 32: '0.2', 16: '0.1' };
const WAV_CODEC = { Wav8: 'pcm_s8le', Wav16: 'pcm_s16le', Wav24: 'pcm_s24le', Wav32: 'pcm_s32le' };
const X264_PRESET = { UltraFast: 'ultrafast', SuperFast: 'superfast', VeryFast: 'veryfast', Faster: 'faster', Fast: 'fast', Medium: 'medium', Slow: 'slow', Slower: 'slower', VerySlow: 'veryslow' };
const NVENC_PRESET = { UltraFast: 'p1', SuperFast: 'p2', VeryFast: 'p3', Faster: 'p4', Fast: 'p4', Medium: 'p4', Slow: 'p5', Slower: 'p6', VerySlow: 'p7' };
const AMF_QUALITY = { UltraFast: 'speed', SuperFast: 'speed', VeryFast: 'speed', Faster: 'speed', Fast: 'speed', Medium: 'balanced', Slow: 'balanced', Slower: 'quality', VerySlow: 'quality' };

function lookup(table, key, what) {
  if (!(key in table)) throw new Error(`Unknown ${what}: ${key}`);
  return table[key];
}
const mp3VbrIndex = (b) => lookup(MP3_VBR, b, 'MP3 VBR bitrate');
const oggVbrIndex = (b) => lookup(OGG_VBR, b, 'Ogg VBR bitrate');
const aacQuality = (b) => lookup(AAC_VBR, b, 'AAC VBR bitrate');
const h264Crf = (q) => 51 - q;
const mpeg4Q = (q) => 31 - q;
const webmCrf = (q) => 63 - q;

// ---------- Shared pieces ----------
const encapsulate = (option, value) => (value ? [option, value] : []);

function audioChannelArgs(preset) {
  const channels = setting.int(preset, 'AudioChannelCount');
  return channels > 0 ? ['-ac', String(channels)] : [];
}

// Builds the -vf content: scale, rotation and pixel format.
// target = { height, fps } overrides the preset's scale factor with an exact height and adds a frame rate.
function transformArgs(preset, hwAccel = 'off', target = null) {
  const scale = setting.float(preset, 'VideoScale') || 1;
  const parts = [];
  const h264 = ['mkv', 'mp4', 'mov'].includes(preset.outputType);
  if (target && target.height) {
    parts.push(hwAccel === 'cuda' ? `scale_cuda=-2:${target.height}:format=yuv420p` : `scale=-2:${target.height}:flags=lanczos`);
  } else if (h264) {
    // H.264 needs even dimensions.
    parts.push(hwAccel === 'cuda'
      ? `scale_cuda=trunc(iw*${num(scale)}/2)*2:trunc(ih*${num(scale)}/2)*2:format=yuv420p`
      : `scale=trunc(iw*${num(scale)}/2)*2:trunc(ih*${num(scale)}/2)*2`);
  } else if (!nearly(scale, 1, 0.005)) {
    parts.push(`scale=iw*${num(scale)}:ih*${num(scale)}`);
  }

  const rotation = setting.float(preset, 'VideoRotation');
  if (!nearly(rotation, 0, 0.05)) {
    if (nearly(rotation, 90, 0.05)) parts.push('transpose=2'); // 90° counter-clockwise
    else if (nearly(rotation, 180, 0.05)) parts.push('vflip,hflip');
    else if (nearly(rotation, 270, 0.05)) parts.push('transpose=1'); // 90° clockwise
    else throw new Error(`Unsupported rotation: ${rotation}°`);
  }

  if (target && target.fps) parts.push(`fps=${target.fps}`);
  // Force yuv420p for broad player compatibility (scale_cuda already sets it).
  if (h264 && hwAccel !== 'cuda') parts.push('format=yuv420p');
  return parts.join(',');
}

// Splits a custom command string into arguments, honouring "double" and 'single' quotes.
function splitCommand(cmd) {
  const out = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m;
  while ((m = re.exec(cmd))) out.push(m[1] ?? m[2] ?? m[3]);
  return out;
}

// Target bitrates (Downloader "Convert"): replace the preset's quality setting with a bitrate.
const vbr = (target, fallback) => (target && target.videoKbps
  ? ['-b:v', `${target.videoKbps}k`, '-maxrate', `${Math.round(target.videoKbps * 1.5)}k`, '-bufsize', `${target.videoKbps * 2}k`]
  : fallback);
// Output sample rate (Downloader "Convert"), capped at what the codec supports.
const RATE_MAX = { mp3: 48000, aac: 96000, vorbis: 192000, flac: 655350, pcm: 384000 };
const arate = (target, codec) => (target && target.sampleRate ? ['-ar', String(Math.min(target.sampleRate, RATE_MAX[codec] || 192000))] : []);
const abr = (target, fallback) => (target && target.audioKbps ? ['-b:a', `${target.audioKbps}k`] : fallback);

/**
 * Returns the ffmpeg passes for converting `input` to `output` with `preset`.
 * Each pass: { name, args, fileToDelete? }
 * hwAccel: 'off' | 'cuda' (NVIDIA NVENC) | 'amf' (AMD), used for MP4/MKV/MOV only.
 * target: optional { height, fps, videoKbps, audioKbps, sampleBits, sampleRate } from the Downloader; each set value overrides the preset.
 */
function buildPasses(preset, input, output, { hwAccel = 'off', target = null, media = null, metaFile = null } = {}) {
  const pass = (args, name = 'Conversion', fileToDelete = null) => ({ name, args, fileToDelete });
  const io = (encoderArgs, pre = []) => [...BASE_ARGS, ...pre, '-i', input, ...encoderArgs, output];
  // Audio outputs: keep the tags and the cover art (media: what probing the input found).
  const keep = audioKeepArgs(preset.outputType, media || {}, metaFile);
  const audioIo = (encoderArgs) => [...BASE_ARGS, '-i', input, ...keep.inputs, ...keep.args, ...encoderArgs, output];
  const audioBitrate = setting.int(preset, 'AudioBitrate');
  const videoQuality = setting.int(preset, 'VideoQuality');
  const audioOn = setting.bool(preset, 'EnableAudio');

  if (setting.bool(preset, 'EnableFFMPEGCustomCommand')) {
    // A custom command overrides every other setting.
    return [pass(io(splitCommand(setting.str(preset, 'FFMPEGCustomCommand'))))];
  }

  switch (preset.outputType) {
    case 'aac': // https://trac.ffmpeg.org/wiki/Encode/AAC
      return [pass(audioIo(['-c:a', 'aac', ...abr(target, ['-q:a', aacQuality(audioBitrate)]), ...arate(target, 'aac'), ...audioChannelArgs(preset), ...AAC_METADATA]))];

    case 'avi': { // https://trac.ffmpeg.org/wiki/Encode/MPEG-4
      const audio = audioOn ? ['-c:a', 'libmp3lame', ...abr(target, ['-qscale:a', String(mp3VbrIndex(audioBitrate))]), ...arate(target, 'mp3')] : ['-an'];
      return [pass(io(['-c:v', 'mpeg4', '-vtag', 'xvid', ...vbr(target, ['-qscale:v', String(mpeg4Q(videoQuality))]), ...audio,
        ...encapsulate('-vf', transformArgs(preset, 'off', target)), ...MP3_METADATA]))];
    }

    case 'flac': { // http://taer-naguur.blogspot.fr/2013/11/flac-audio-encoding-with-ffmpeg.html
      // Optional sample size from the Downloader: 16-bit or 24-bit (24-bit FLAC is stored as s32).
      const bits = target && target.sampleBits;
      const depth = bits === 24 ? ['-sample_fmt', 's32', '-bits_per_raw_sample', '24'] : bits === 16 ? ['-sample_fmt', 's16'] : [];
      return [pass(audioIo(['-compression_level', '12', ...depth, ...arate(target, 'flac'), ...audioChannelArgs(preset)]))];
    }

    case 'gif': { // http://blog.pkh.me/p/21-high-quality-gif-with-ffmpeg.html
      const palette = generateUniquePath(path.join(os.tmpdir(), `${path.basename(input)} - palette.png`));
      // GIF: an explicit frame rate replaces the preset's (default 15 fps).
      let filters = transformArgs(preset, 'off', target && { height: target.height });
      filters += (filters ? ',' : '') + `fps=${(target && target.fps) || setting.int(preset, 'VideoFramesPerSecond') || 15}`;
      return [
        pass([...BASE_ARGS, '-i', input, '-vf', `${filters},palettegen`, palette], 'Indexing colors', palette),
        pass([...BASE_ARGS, '-i', input, '-i', palette, '-lavfi', `${filters}[x];[x][1:v]paletteuse`, output]),
      ];
    }

    case 'ico':
      return [pass(io([]))];

    case 'mp3': {
      const mode = setting.str(preset, 'AudioEncodingMode');
      const codec = target && target.audioKbps ? ['-codec:a', 'libmp3lame', '-b:a', `${target.audioKbps}k`]
        : mode === 'Mp3CBR'
          ? ['-codec:a', 'libmp3lame', '-b:a', `${audioBitrate}k`]
          : ['-codec:a', 'libmp3lame', '-q:a', String(mp3VbrIndex(audioBitrate))];
      return [pass(audioIo([...codec, ...arate(target, 'mp3'), ...audioChannelArgs(preset), ...MP3_METADATA]))];
    }

    case 'mkv':
    case 'mov':
    case 'mp4': { // https://trac.ffmpeg.org/wiki/Encode/H.264
      const speed = setting.str(preset, 'VideoEncodingSpeed') || 'Medium';
      // Scaling stays on the CPU with CUDA (avoids the scale_cuda filter failures fixed in 2.3 CustomVer).
      const filterAccel = hwAccel === 'cuda' ? 'off' : hwAccel;
      const audio = audioOn ? ['-c:a', 'aac', ...abr(target, ['-qscale:a', aacQuality(audioBitrate)]), ...arate(target, 'aac')] : ['-an'];
      const qp = h264Crf(videoQuality);
      const kbps = target && target.videoKbps;
      let video = ['-c:v', 'libx264', '-preset', lookup(X264_PRESET, speed, 'encoding speed'), ...vbr(target, ['-crf', String(qp)])];
      if (hwAccel === 'cuda') video = ['-c:v', 'h264_nvenc', '-preset', lookup(NVENC_PRESET, speed, 'encoding speed'),
        ...(kbps ? ['-rc', 'vbr', ...vbr(target)] : ['-rc', 'constqp', '-qp', String(qp)])];
      if (hwAccel === 'amf') video = ['-c:v', 'h264_amf', '-usage', 'transcoding', '-quality', lookup(AMF_QUALITY, speed, 'encoding speed'),
        ...(kbps ? ['-rc', 'vbr_peak', ...vbr(target)] : ['-qp_i', String(qp), '-qp_p', String(qp), '-qp_b', String(Math.min(51, qp + 2))])];
      return [pass(io([...video, ...audio, ...encapsulate('-vf', transformArgs(preset, filterAccel, target))]))];
    }

    case 'ogg':
      return [pass(audioIo(['-codec:a', 'libvorbis', ...abr(target, ['-qscale:a', String(oggVbrIndex(audioBitrate))]), ...arate(target, 'vorbis'), ...audioChannelArgs(preset)]))];

    case 'ogv': { // https://trac.ffmpeg.org/wiki/TheoraVorbisEncodingGuide
      const audio = audioOn ? ['-codec:a', 'libvorbis', ...abr(target, ['-qscale:a', String(oggVbrIndex(audioBitrate))]), ...arate(target, 'vorbis')] : ['-an'];
      return [pass(io(['-codec:v', 'libtheora', ...vbr(target, ['-qscale:v', String(videoQuality)]), ...audio, ...encapsulate('-vf', transformArgs(preset, 'off', target))]))];
    }

    case 'wav':
      // A sample size chosen in the Downloader (16 / 24-bit) replaces the preset's WAV encoding.
      const mode = target && target.sampleBits ? `Wav${target.sampleBits}` : setting.str(preset, 'AudioEncodingMode') || 'Wav16';
      return [pass(audioIo(['-acodec', lookup(WAV_CODEC, mode, 'WAV encoding'), ...arate(target, 'pcm'), ...audioChannelArgs(preset)]))];

    case 'webm': { // https://trac.ffmpeg.org/wiki/Encode/VP9
      // Maximum quality (63) means lossless.
      const quality = vbr(target, videoQuality === 63 ? ['-lossless', '1'] : ['-crf', String(webmCrf(videoQuality)), '-b:v', '0']);
      const audio = audioOn ? ['-c:a', 'libvorbis', ...abr(target, ['-qscale:a', String(oggVbrIndex(audioBitrate))]), ...arate(target, 'vorbis')] : ['-an'];
      return [pass(io(['-c:v', 'libvpx-vp9', ...quality, ...audio, ...encapsulate('-vf', transformArgs(preset, 'off', target))]))];
    }

    default:
      throw new Error(`No ffmpeg converter for output type ${preset.outputType}`);
  }
}

module.exports = { buildPasses, splitCommand, BASE_ARGS };
