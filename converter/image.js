// Image conversions. Port of File Converter's ConversionJob_ImageMagick.cs
// (https://github.com/Th3Nekit/FileConverter, GPL-3.0). File Converter uses Magick.NET; Nabbit does
// the same operations with ffmpeg (decode, scale, rotate, encode) and Ghostscript (PDF pages).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { setting } = require('./presets');
const { writeJpegPdf } = require('./pdf');

const BASE_DPI_FOR_PDF = 200; // ConversionJob_ImageMagick.BaseDpiForPdfConversion
const nearly = (a, b, eps) => Math.abs(a - b) < eps;

// Fit (w, h) inside a box while keeping the aspect ratio (Magick's Scale(width, height)).
function fitInside(w, h, boxW, boxH) {
  const r = Math.min(boxW / w, boxH / h, 1e9);
  return [Math.max(1, Math.round(w * r)), Math.max(1, Math.round(h * r))];
}

// Works out the final size and rotation filter, in the same order as ConvertImage():
// scale → rotate → clamp to a power of 2 → clamp to a maximum size.
function planImage(preset, width, height, { ignoreScale = false, clampPowerOf2, maxSize } = {}) {
  let w = width;
  let h = height;
  const s = preset.settings;
  if (!ignoreScale && s.ImageScale !== undefined) {
    const scale = setting.float(preset, 'ImageScale') || 1;
    if (!nearly(scale, 1, 0.005)) [w, h] = [Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale))];
  }

  let rotate = '';
  const angle = s.ImageRotation !== undefined ? setting.float(preset, 'ImageRotation') : 0;
  if (!nearly(angle, 0, 0.05)) {
    // Same directions as the video presets: 90 = rotate left, 270 = rotate right.
    if (nearly(angle, 90, 0.05)) rotate = 'transpose=2';
    else if (nearly(angle, 180, 0.05)) rotate = 'hflip,vflip';
    else if (nearly(angle, 270, 0.05)) rotate = 'transpose=1';
    else throw new Error(`Unsupported image rotation: ${angle}°`);
    if (!nearly(angle, 180, 0.05)) [w, h] = [h, w];
  }

  const pow2 = clampPowerOf2 ?? (s.ImageClampSizePowerOf2 !== undefined && setting.bool(preset, 'ImageClampSizePowerOf2'));
  if (pow2) {
    const ref = Math.min(w, h);
    let size = 2;
    while (size * 2 <= ref) size *= 2;
    [w, h] = fitInside(w, h, size, size);
  }

  const max = maxSize ?? (s.ImageMaximumSize !== undefined ? setting.int(preset, 'ImageMaximumSize') : 0);
  if (max > 0) [w, h] = fitInside(w, h, Math.min(w, max), Math.min(h, max));

  const filters = [rotate, `scale=${w}:${h}:flags=lanczos`].filter(Boolean);
  return { width: w, height: h, filters };
}

// JPEG and PDF have no transparency: flatten onto white like an image editor would.
const FLATTEN_WHITE = 'format=rgba,split[fg][bgsrc];[bgsrc]lutrgb=r=255:g=255:b=255:a=255[bg];[bg][fg]overlay=format=auto,format=rgb24';

// ImageMagick-style quality (0-100) → encoder settings.
const jpegQScale = (q) => String(Math.min(31, Math.max(2, Math.round(2 + ((100 - q) * 29) / 100))));
const avifCrf = (q) => String(Math.min(63, Math.max(0, Math.round((63 * (100 - q)) / 100))));

async function encodeArgs(ctx, preset) {
  const quality = setting.int(preset, 'ImageQuality');
  switch (preset.outputType) {
    case 'png': // Magick quality 95 = max zlib compression with adaptive filtering
      return { flatten: false, args: ['-c:v', 'png', '-compression_level', '9', '-pred', 'mixed'] };
    case 'jpg':
      return { flatten: true, args: ['-c:v', 'mjpeg', '-q:v', jpegQScale(quality), '-pix_fmt', 'yuvj444p'] };
    case 'webp':
      return { flatten: false, args: ['-c:v', 'libwebp', '-quality', String(quality)] };
    case 'avif': {
      const enc = await ctx.hasEncoder('libaom-av1') ? 'libaom-av1' : await ctx.hasEncoder('libsvtav1') ? 'libsvtav1' : null;
      if (!enc) throw new Error('This ffmpeg build has no AV1 encoder, so AVIF output is not available.');
      const extra = enc === 'libaom-av1' ? ['-still-picture', '1', '-cpu-used', '6'] : [];
      return { flatten: false, args: ['-c:v', enc, '-crf', avifCrf(quality), ...extra, '-f', 'avif'] };
    }
    default:
      throw new Error(`Unsupported image output format: ${preset.outputType}`);
  }
}

// ---------- With ImageMagick (as File Converter does, through Magick.NET) ----------
// Inputs only ImageMagick reads (ffmpeg has no decoder for them).
const MAGICK_ONLY = ['cr2', 'nef', 'arw', 'raf', 'orf', 'rw2', 'pef', 'srw', 'nrw', 'crw', '3fr', 'svg', 'svgz', 'xcf', 'heic', 'heif', 'jxl', 'eps'];

// The picture to read: the first frame (GIFs, multi-page TIFFs, icons); a PSD's [0] is the whole
// picture. GIMP files are layers: flattened onto their canvas.
function magickInput(input) {
  const ext = path.extname(input).slice(1).toLowerCase();
  if (ext === 'xcf') return ['-background', 'none', input, '-layers', 'flatten'];
  return ['-background', 'none', `${input}[0]`];
}

// Size after scale → rotate → power of 2 → maximum size (ConvertImage's order). Any angle works here
// (ImageMagick widens the canvas to fit); 90 turns left like the video presets.
function planMagick(preset, width, height, { ignoreScale = false, clampPowerOf2, maxSize } = {}) {
  const s = preset.settings;
  let w = width;
  let h = height;
  if (!ignoreScale && s.ImageScale !== undefined) {
    const scale = setting.float(preset, 'ImageScale') || 1;
    if (!nearly(scale, 1, 0.005)) [w, h] = [Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale))];
  }
  const angle = s.ImageRotation !== undefined ? setting.float(preset, 'ImageRotation') : 0;
  const turn = nearly(angle, 0, 0.05) ? 0 : angle;
  if (turn) {
    const r = (turn * Math.PI) / 180;
    const c = Math.abs(Math.cos(r)), n = Math.abs(Math.sin(r));
    [w, h] = [Math.max(1, Math.round(w * c + h * n)), Math.max(1, Math.round(w * n + h * c))];
  }
  const pow2 = clampPowerOf2 ?? (s.ImageClampSizePowerOf2 !== undefined && setting.bool(preset, 'ImageClampSizePowerOf2'));
  if (pow2) {
    const ref = Math.min(w, h);
    let size = 2;
    while (size * 2 <= ref) size *= 2;
    [w, h] = fitInside(w, h, size, size);
  }
  const max = maxSize ?? (s.ImageMaximumSize !== undefined ? setting.int(preset, 'ImageMaximumSize') : 0);
  if (max > 0) [w, h] = fitInside(w, h, Math.min(w, max), Math.min(h, max));
  return { width: w, height: h, turn };
}

// What to write: the preset's format and quality (ConvertImage's switch).
function magickOutput(preset) {
  const q = String(Math.max(1, Math.min(100, setting.int(preset, 'ImageQuality') || 90)));
  const white = ['-background', 'white', '-alpha', 'remove', '-alpha', 'off'];
  switch (preset.outputType) {
    case 'png': return ['-quality', '95'];
    case 'jpg': return [...white, '-quality', q];
    case 'webp': return ['-quality', q];
    case 'avif': return ['-quality', q];
    case 'pdf': return [...white, '-units', 'PixelsPerInch', '-density', String(BASE_DPI_FOR_PDF)];
    default: throw new Error(`Unsupported image output format: ${preset.outputType}`);
  }
}

async function magickSize(ctx, input) {
  const out = await ctx.run(ctx.magick, [...magickInput(input), '-auto-orient', '-format', '%w %h', 'info:']);
  const [w, h] = String(out).trim().split(/\s+/).map(Number);
  if (!(w > 0 && h > 0)) throw new Error(`Can't read image: ${path.basename(input)}`);
  return { width: w, height: h };
}

async function convertWithMagick(ctx, preset, input, output, opts) {
  const { width, height } = await magickSize(ctx, input);
  const plan = planMagick(preset, width, height, opts);
  const args = [...magickInput(input), '-auto-orient'];
  if (plan.turn) args.push('-rotate', String(-plan.turn));
  args.push('-filter', 'Lanczos', '-resize', `${plan.width}x${plan.height}!`, ...magickOutput(preset), output);
  await ctx.exec(ctx.magick, args, { errors: {} });
}

// Converts one still image (or the first frame of a GIF) to the preset's image format.
async function convertImage(ctx, preset, input, output, opts = {}) {
  const ext = path.extname(input).slice(1).toLowerCase();
  if (ctx.magick) {
    try {
      await convertWithMagick(ctx, preset, input, output, opts);
      return;
    } catch (e) {
      fs.rmSync(output, { force: true });
      if (MAGICK_ONLY.includes(ext)) throw e;
      if (ctx.log) ctx.log(`ImageMagick couldn't (${String(e.message).split('\n')[0]}); trying ffmpeg.`);
    }
  } else if (MAGICK_ONLY.includes(ext)) {
    throw new Error(`.${ext} pictures need ImageMagick (Settings → Converter → ImageMagick).`);
  }
  const info = await ctx.probe(input);
  if (!info.width || !info.height) throw new Error(`Can't read image: ${path.basename(input)}`);
  const plan = planImage(preset, info.width, info.height, opts);

  if (preset.outputType === 'pdf') {
    // Image → PDF page at 200 dpi (Magick's Density setting).
    const jpg = path.join(os.tmpdir(), `nabbit-${process.pid}-${Date.now()}.jpg`);
    try {
      await ctx.exec(ctx.ffmpeg, ['-hide_banner', '-nostdin', '-y', '-i', input, '-frames:v', '1',
        '-filter_complex', `${plan.filters.join(',')},${FLATTEN_WHITE}`, '-c:v', 'mjpeg', '-q:v', '2', jpg]);
      writeJpegPdf([{ data: fs.readFileSync(jpg), width: plan.width, height: plan.height }], BASE_DPI_FOR_PDF, output);
    } finally {
      fs.rmSync(jpg, { force: true });
    }
    return;
  }

  const enc = await encodeArgs(ctx, preset);
  const vf = plan.filters.join(',') + (enc.flatten ? `,${FLATTEN_WHITE}` : '');
  await ctx.exec(ctx.ffmpeg, ['-hide_banner', '-nostdin', '-n', '-i', input, '-frames:v', '1', '-update', '1',
    '-filter_complex', vf, ...enc.args, output]);
}

// Renders every page of a PDF to PNG with Ghostscript. Returns the page files in order.
async function renderPdfPages(ctx, pdf, dpi) {
  if (!ctx.gs) throw new Error('Ghostscript is missing, so PDF pages can\'t be read. Run "npm run setup".');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nabbit-pdf-'));
  await ctx.exec(ctx.gs, ['-dSAFER', '-dBATCH', '-dNOPAUSE', '-dQUIET', '-sDEVICE=png16m',
    `-r${Math.round(dpi)}`, '-dTextAlphaBits=4', '-dGraphicsAlphaBits=4',
    `-sOutputFile=${path.join(dir, 'page-%05d.png')}`, pdf]);
  const pages = fs.readdirSync(dir).filter((f) => f.endsWith('.png')).sort().map((f) => path.join(dir, f));
  if (!pages.length) throw new Error('Ghostscript produced no pages.');
  return { dir, pages };
}

// PDF → one image per page (ConvertPdf). `outputsFor(count)` returns the output path for each page.
async function convertPdfToImages(ctx, preset, pdf, outputsFor) {
  let dpi = BASE_DPI_FOR_PDF;
  const scale = setting.float(preset, 'ImageScale') || 1;
  if (!nearly(scale, 1, 0.005)) dpi *= scale;
  ctx.status('Reading document');
  const { dir, pages } = await renderPdfPages(ctx, pdf, dpi);
  try {
    const outputs = outputsFor(pages.length);
    for (let i = 0; i < pages.length; i++) {
      ctx.status(`Writing page ${i + 1}/${pages.length}`);
      await convertImage(ctx, preset, pages[i], outputs[i], { ignoreScale: true });
      ctx.progress(((i + 1) / pages.length) * 100);
    }
    return outputs;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

module.exports = { convertImage, convertPdfToImages, planImage, planMagick, magickOutput, magickInput, MAGICK_ONLY };
