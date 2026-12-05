// Nabbit's conversion engine. A JavaScript port of File Converter 2.3 CustomVer
// (https://github.com/Th3Nekit/FileConverter, GPL-3.0). This file mirrors ConversionJobFactory.cs
// (which converter handles which file) and ConversionJob.cs (output paths, timestamps,
// post-conversion action, cleanup on failure).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { categoryOf } = require('./presets');
const { generateFilePathFromTemplate, generateUniquePath } = require('./paths');
const { buildPasses } = require('./ffmpeg-args');
const { STREAM_TAG_INPUTS, writeFfmetadata } = require('./tags');
const { audioToMidi, settingsOf: midiSettings } = require('./midi');
const { convertImage, convertPdfToImages } = require('./image');
const { cdaTrack, trackInfo, safeName } = require('./cd');

const OFFICE = {
  word: ['doc', 'docx', 'odt'],
  excel: ['xls', 'xlsx', 'ods'],
  powerpoint: ['ppt', 'pptx', 'odp'],
};
const officeAppFor = (ext) => Object.keys(OFFICE).find((app) => OFFICE[app].includes(ext));
const IMAGE_OUTPUTS = ['avif', 'jpg', 'png', 'webp', 'pdf'];
const ARCHIVE_FOLDER = 'Conversion Archives';

const tmpFile = (name) => generateUniquePath(path.join(os.tmpdir(), name));

// Reserves output paths for `count` outputs (paged outputs use the (n:i)/(n:c) template tags).
// Paths reserved by jobs that are still running, so parallel jobs never pick the same output name.
const activeReservations = new Set();

// Every reserved path is remembered on ctx.reserved so a failed job can remove exactly its own files.
function reserveOutputs(ctx, preset, input, count) {
  const outputs = [];
  for (let i = 0; i < count; i++) {
    const p = generateFilePathFromTemplate(input, preset.outputType, preset.outputFileNameTemplate, i + 1, count);
    if (!path.isAbsolute(p)) throw new Error(`Output path must be absolute (use (p) for the input folder): ${p}`);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    outputs.push(generateUniquePath(p, [...outputs, ...activeReservations]));
  }
  ctx.reserved.push(...outputs);
  outputs.forEach((o) => activeReservations.add(o));
  return outputs;
}

// Runs ffmpeg passes, spreading progress across them.
async function runPasses(ctx, passes, duration, from = 0, to = 100) {
  const span = (to - from) / passes.length;
  try {
    for (let i = 0; i < passes.length; i++) {
      ctx.status(passes[i].name);
      await ctx.exec(ctx.ffmpeg, passes[i].args, { duration, range: [from + span * i, from + span * (i + 1)] });
    }
  } finally {
    for (const p of passes) if (p.fileToDelete) fs.rmSync(p.fileToDelete, { force: true });
  }
}

// ---------- Converters (ConversionJobFactory.Create) ----------

async function convertOffice(ctx, preset, input, app) {
  if (process.platform !== 'win32') throw new Error('Office documents can only be converted on Windows.');
  const toPdf = preset.outputType === 'pdf';
  const pdf = toPdf ? reserveOutputs(ctx, preset, input, 1)[0] : tmpFile(`${path.parse(input).name}.pdf`);
  ctx.status(`Exporting with Microsoft ${app[0].toUpperCase() + app.slice(1)}`);
  try {
    await ctx.exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', ctx.officeScript,
      '-App', app, '-InputPath', input, '-OutputPath', pdf], { range: toPdf ? [0, 100] : [0, 40], errors: { 2: `Microsoft ${app} is not installed.` } });
    if (!fs.existsSync(pdf)) throw new Error('Office did not produce a PDF.');
    if (toPdf) return [pdf];
    // Document → images: go through the intermediate PDF, like File Converter.
    const pdfPreset = { ...preset, inputTypes: ['pdf'] };
    return await convertPdfToImages(ctx, pdfPreset, pdf, (n) => reserveOutputs(ctx, preset, input, n));
  } finally {
    if (!toPdf) fs.rmSync(pdf, { force: true });
  }
}

async function convertIco(ctx, preset, input) {
  // Image → PNG clamped to a power of 2 and at most 256px, then PNG → ICO (ConversionJob_Ico).
  const [output] = reserveOutputs(ctx, preset, input, 1);
  const png = tmpFile(`${path.basename(output)}.png`);
  const pngPreset = { ...preset, outputType: 'png', settings: {} };
  try {
    ctx.status('Reading input image');
    await convertImage(ctx, pngPreset, input, png, { clampPowerOf2: true, maxSize: 256 });
    ctx.progress(50);
    await runPasses(ctx, buildPasses(preset, png, output), 0, 50, 100);
  } finally {
    fs.rmSync(png, { force: true });
  }
  return [output];
}

async function convertGif(ctx, preset, input, ext, opts = {}) {
  // Still images other than PNG go through an intermediate PNG first (ConversionJob_Gif).
  const [output] = reserveOutputs(ctx, preset, input, 1);
  let source = input;
  let png = null;
  if (categoryOf(ext) === 'image' && ext !== 'png') {
    png = tmpFile(`${path.basename(output)}.png`);
    ctx.status('Reading input image');
    await convertImage(ctx, { ...preset, outputType: 'png', settings: {} }, input, png);
    source = png;
  }
  try {
    const { duration } = await ctx.probe(source);
    await runPasses(ctx, buildPasses(preset, source, output, opts), duration, png ? 20 : 0, 100);
  } finally {
    if (png) fs.rmSync(png, { force: true });
  }
  return [output];
}

async function convertToImage(ctx, preset, input, ext) {
  if (ext === 'pdf' && preset.outputType !== 'pdf') {
    return convertPdfToImages(ctx, preset, input, (n) => reserveOutputs(ctx, preset, input, n));
  }
  const [output] = reserveOutputs(ctx, preset, input, 1);
  ctx.status('Converting image');
  await convertImage(ctx, preset, input, output);
  return [output];
}

async function convertMedia(ctx, preset, input, opts) {
  const [output] = reserveOutputs(ctx, preset, input, 1);
  await convertMediaTo(ctx, preset, input, output, opts);
  return [output];
}

// `input` → `output` with an FFmpeg preset, its progress between from and to.
async function convertMediaTo(ctx, preset, input, output, opts, from = 0, to = 100) {
  const info = await ctx.probe(input);
  const ext = path.extname(input).slice(1).toLowerCase();
  const media = { cover: info.cover || null, tagsOnStream: STREAM_TAG_INPUTS.includes(ext) };
  // OGG output with a cover: every tag plus the picture go through an ffmetadata file.
  let metaFile = null;
  let coverJpg = null;
  try {
    if (preset.outputType === 'ogg' && info.cover) {
      coverJpg = tmpFile(`${path.parse(input).name} - cover.jpg`);
      ctx.status('Reading cover art');
      await ctx.exec(ctx.ffmpeg, ['-hide_banner', '-nostdin', '-y', '-i', input, '-map', `0:${info.cover.index}`, '-frames:v', '1', '-c:v', 'mjpeg', '-q:v', '2', coverJpg], { range: [0, 2] });
      const jpeg = fs.readFileSync(coverJpg);
      metaFile = writeFfmetadata(tmpFile(`${path.parse(input).name}.ffmeta`), {
        ...info.tags,
        METADATA_BLOCK_PICTURE: pictureBlock(jpeg, info.cover.width, info.cover.height),
      });
    }
    await runPasses(ctx, buildPasses(preset, input, output, { ...opts, media, metaFile }), info.duration, from, to);
  } finally {
    for (const f of [metaFile, coverJpg]) if (f) fs.rmSync(f, { force: true });
  }
}

// An audio CD track (ConversionJob_ExtractCDA): the sound read from the drive into a WAV file, then
// converted with the preset. When MusicBrainz knows the disc, the file is named "03 Title" in an
// "Artist - Album" folder, and tagged (with the album's cover where the format holds one).
async function convertCda(ctx, preset, input, opts) {
  const where = cdaTrack(input);
  if (!where) throw new Error("Couldn't tell which CD track this is (the name should end in a number, like Track03.cda).");
  if (!ctx.cd) throw new Error('Audio CDs can only be read on Windows.');
  ctx.status('Reading the CD');
  const toc = await ctx.cd.toc(where.drive);
  ctx.status('Looking the CD up on MusicBrainz');
  const rel = await ctx.cd.lookup(toc).catch(() => null);
  const info = trackInfo(rel, where.track);
  let out = preset;
  let named = input;
  if (info) {
    named = path.join(path.dirname(input), `${info.name}.cda`);
    const folder = safeName([rel.albumArtist, rel.album].filter(Boolean).join(' - '));
    if (folder && /\(f\)$/i.test(preset.outputFileNameTemplate)) out = { ...preset, outputFileNameTemplate: preset.outputFileNameTemplate.replace(/\(f\)$/i, `${folder}${path.sep}(f)`) };
  }
  const [output] = reserveOutputs(ctx, out, named, 1);
  const wav = tmpFile(`${path.parse(output).name}.wav`);
  const flac = tmpFile(`${path.parse(output).name}.flac`);
  try {
    ctx.status(`Reading track ${where.track} from the CD`);
    await ctx.cd.read(where.drive, where.track, wav, [0, 60]);
    let source = wav;
    if (info) {
      // Tags (and the cover) go on a lossless copy first; the preset's conversion keeps them.
      ctx.status('Tagging');
      const cover = rel.releaseId ? await ctx.cd.cover(rel.releaseId).catch(() => null) : null;
      const tags = Object.entries(info.tags).flatMap(([k, v]) => ['-metadata', `${k}=${v}`]);
      await ctx.exec(ctx.ffmpeg, ['-hide_banner', '-nostdin', '-y', '-i', wav, ...(cover ? ['-i', cover] : []), '-map', '0:a',
        ...(cover ? ['-map', '1:v', '-c:v', 'copy', '-disposition:v:0', 'attached_pic'] : []), '-c:a', 'flac', ...tags, flac], { range: [60, 64] });
      source = flac;
    }
    ctx.status('Converting');
    await convertMediaTo(ctx, preset, source, output, opts, info ? 64 : 60, 100);
  } finally {
    for (const f of [wav, flac]) fs.rmSync(f, { force: true });
  }
  return [output];
}

// Audio → MIDI (converter/midi.js): ffmpeg decodes to raw 32-bit float samples, then the notes are
// worked out in JavaScript.
const MIDI_SAMPLE_RATE = 22050; // up to ~11 kHz: well above the highest piano note (C8, 4186 Hz)
async function convertToMidi(ctx, preset, input) {
  const [output] = reserveOutputs(ctx, preset, input, 1);
  const { duration } = await ctx.probe(input);
  const channels = midiSettings(preset).separateChannels ? 2 : 1;
  const raw = tmpFile(`${path.parse(input).name}.f32`);
  try {
    ctx.status('Decoding audio');
    await ctx.exec(ctx.ffmpeg, ['-hide_banner', '-nostdin', '-y', '-progress', 'pipe:1', '-i', input, '-vn', '-ac', String(channels),
      '-ar', String(MIDI_SAMPLE_RATE), '-f', 'f32le', raw], { duration, range: [0, 35] });
    const buf = fs.readFileSync(raw);
    const all = new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length - (buf.length % 4)));
    const perChannel = Array.from({ length: channels }, () => new Float32Array(Math.floor(all.length / channels)));
    for (let i = 0; i < perChannel[0].length; i++) for (let c = 0; c < channels; c++) perChannel[c][i] = all[i * channels + c];
    ctx.status('Finding notes');
    const { midi, notes } = audioToMidi(perChannel, MIDI_SAMPLE_RATE, preset, (f) => ctx.progress(35 + f * 60));
    if (!notes) throw new Error('No notes found (the audio may be silent, or the activation level too high).');
    fs.writeFileSync(output, midi);
    return [output];
  } finally {
    fs.rmSync(raw, { force: true });
  }
}

// FLAC / Vorbis picture block (front cover, JPEG), base64 — as in METADATA_BLOCK_PICTURE tags.
function pictureBlock(jpeg, width, height) {
  const mime = Buffer.from('image/jpeg');
  const desc = Buffer.from('Cover');
  const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return b; };
  return Buffer.concat([u32(3), u32(mime.length), mime, u32(desc.length), desc,
    u32(width), u32(height), u32(24), u32(0), u32(jpeg.length), jpeg]).toString('base64');
}

// ---------- Job lifecycle (ConversionJob.cs) ----------

/**
 * Converts one file. Returns the list of files written.
 * ctx: { ffmpeg, gs, officeScript, exec, probe, hasEncoder, status, progress, trash }
 * opts: { hwAccel: 'off' | 'cuda' | 'amf' }
 */
async function convertFile(ctx, preset, input, opts = {}) {
  const ext = path.extname(input).slice(1).toLowerCase();
  if (!preset.inputTypes.includes(ext)) throw new Error(`"${preset.name}" can't convert .${ext} files.`);

  const app = officeAppFor(ext);
  let outputs = [];
  try {
    if (app) outputs = await convertOffice(ctx, preset, input, app);
    else if (ext === 'cda') outputs = await convertCda(ctx, preset, input, opts);
    else if (preset.outputType === 'mid') outputs = await convertToMidi(ctx, preset, input);
    else if (preset.outputType === 'ico') outputs = await convertIco(ctx, preset, input);
    else if (preset.outputType === 'gif') outputs = await convertGif(ctx, preset, input, ext, opts);
    else if (IMAGE_OUTPUTS.includes(preset.outputType)) outputs = await convertToImage(ctx, preset, input, ext);
    else outputs = await convertMedia(ctx, preset, input, opts);
  } catch (err) {
    // Remove partial outputs, as File Converter does when a conversion fails.
    for (const p of ctx.reserved) fs.rmSync(p, { force: true });
    throw err;
  }

  const missing = outputs.filter((p) => !fs.existsSync(p));
  if (missing.length) throw new Error(`Output file was not created: ${missing[0]}`);

  // A CD track isn't a file to keep dates from, move or delete (File Converter: no post action either).
  if (ext === 'cda') { ctx.progress(100); return outputs; }

  // Match the original file's timestamps.
  const stat = fs.statSync(input);
  for (const p of outputs) fs.utimesSync(p, stat.atime, stat.mtime);

  // Post-conversion action on the input file.
  if (preset.inputPostConversionAction === 'MoveInArchiveFolder') {
    const archive = path.join(path.dirname(input), ARCHIVE_FOLDER);
    fs.mkdirSync(archive, { recursive: true });
    fs.renameSync(input, generateUniquePath(path.join(archive, path.basename(input))));
  } else if (preset.inputPostConversionAction === 'Delete') {
    await ctx.trash(input); // Recycle Bin rather than a permanent delete
  }

  ctx.progress(100);
  return outputs;
}

async function convert(ctx, preset, input, opts) {
  ctx.reserved = [];
  try {
    return await convertFile(ctx, preset, input, opts);
  } finally {
    ctx.reserved.forEach((o) => activeReservations.delete(o));
  }
}

module.exports = { convert };
