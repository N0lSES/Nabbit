// Extra conversions for "Convert to anything" — the unusual formats. Inspired by the range of
// p2r3/convert, but written for Nabbit (no code taken from it). Everything runs on things Nabbit
// already has: ffmpeg's built-in encoders, plain JavaScript, and (Windows) Microsoft Word.
//
// A handler: { id, label, category, from: [exts], to: ext, terminal?, needsSound?, run(ctx, input, output) }
//   id        what the menu asks for (usually the extension; "spectrogram", "alac"… for special ones)
//   terminal  the result isn't converted further in a chain (special outputs, ZIPs, text art…)
//   direct    only from the original file, never after other steps (frames of a picture make no sense)
//   ctx       { ffmpeg, exec, probe, status, officeScript, tmpDir }
const fs = require('fs');
const path = require('path');

// ---------- What ffmpeg can read ----------
const AUDIO_IN = ['mp3', 'aac', 'm4a', 'm4b', 'ogg', 'oga', 'opus', 'flac', 'wav', 'wma', 'aiff', 'aif', 'aifc', 'ape', 'ac3',
  'eac3', 'dts', 'mka', 'caf', 'au', 'snd', 'w64', 'wv', 'tta', 'mpc', 'spx', 'amr', 'mp2', 'ra', 'voc', '3ga'];
const VIDEO_IN = ['mp4', 'mkv', 'mov', 'webm', 'avi', 'flv', 'wmv', 'm4v', 'mpg', 'mpeg', 'ts', 'mts', 'm2ts', 'vob', '3gp',
  '3gpp', '3g2', 'f4v', 'ogv', 'mxf', 'dv', 'asf', 'divx', 'y4m', 'rm', 'bik'];
const IMAGE_IN = ['png', 'jpg', 'jpeg', 'jfif', 'webp', 'bmp', 'tif', 'tiff', 'tga', 'ppm', 'pgm', 'pbm', 'pam', 'pnm', 'pcx',
  'sgi', 'rgb', 'ras', 'sun', 'xwd', 'qoi', 'jp2', 'j2k', 'hdr', 'exr', 'dds', 'psd', 'ico', 'gif', 'apng', 'avif'];
const SUB_IN = ['srt', 'vtt', 'ass', 'ssa'];
const SOUND_IN = [...AUDIO_IN, ...VIDEO_IN];

const ff = (ctx, args, duration = 0) => ctx.exec(ctx.ffmpeg, ['-hide_banner', '-nostdin', '-y', '-progress', 'pipe:1', ...args], { duration });
const ffSimple = (encoderArgs, { video = false } = {}) => async (ctx, input, output) => {
  const { duration } = await ctx.probe(input);
  await ff(ctx, ['-i', input, ...(video ? [] : ['-vn', '-map', '0:a:0', '-map_metadata', '0']), ...encoderArgs, output], duration);
};
const ffImage = (encoderArgs = []) => async (ctx, input, output) => {
  await ff(ctx, ['-i', input, '-frames:v', '1', '-update', '1', ...encoderArgs, output]);
};

const handlers = [];
const add = (h) => handlers.push({ category: 'Other', ...h });

// ---------- Audio ----------
for (const [to, label, args] of [
  ['m4a', 'M4A (AAC)', ['-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart']],
  ['opus', 'Opus', ['-c:a', 'libopus', '-b:a', '160k']],
  ['aiff', 'AIFF', ['-c:a', 'pcm_s16be']],
  ['caf', 'CAF (Apple Lossless)', ['-c:a', 'alac']],
  ['au', 'AU (Sun audio)', ['-c:a', 'pcm_s16be']],
  ['wv', 'WavPack', ['-c:a', 'wavpack']],
  ['tta', 'TTA (True Audio)', ['-c:a', 'tta']],
  ['ac3', 'AC3 (Dolby Digital)', ['-c:a', 'ac3', '-b:a', '448k']],
  ['eac3', 'E-AC3 (Dolby Digital Plus)', ['-c:a', 'eac3', '-b:a', '640k']],
  ['mp2', 'MP2', ['-c:a', 'mp2', '-b:a', '256k']],
  ['mka', 'MKA (Matroska audio, FLAC)', ['-c:a', 'flac']],
  ['wma', 'WMA', ['-c:a', 'wmav2', '-b:a', '192k']],
]) add({ id: to, label, category: 'Audio', from: SOUND_IN, to, needsSound: true, run: ffSimple(args) });
add({ id: 'alac', label: 'M4A (Apple Lossless)', category: 'Audio', from: SOUND_IN, to: 'm4a', needsSound: true, terminal: true, run: ffSimple(['-c:a', 'alac']) });

// ---------- Video ----------
const H264 = ['-c:v', 'libx264', '-preset', 'medium', '-crf', '23', '-pix_fmt', 'yuv420p', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2'];
for (const [to, label, args] of [
  ['flv', 'FLV (Flash video)', [...H264, '-c:a', 'aac', '-b:a', '160k']],
  ['ts', 'TS (MPEG transport stream)', [...H264, '-c:a', 'aac', '-b:a', '160k']],
  ['m4v', 'M4V', [...H264, '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart']],
  ['3gp', '3GP (old phones)', ['-c:v', 'libx264', '-profile:v', 'baseline', '-crf', '26', '-pix_fmt', 'yuv420p',
    '-vf', "scale='min(640,iw)':-2", '-c:a', 'aac', '-b:a', '96k', '-ac', '1']],
  ['mpg', 'MPG (MPEG-2, DVD-style)', ['-c:v', 'mpeg2video', '-q:v', '3', '-c:a', 'mp2', '-b:a', '224k']],
  ['wmv', 'WMV (Windows Media)', ['-c:v', 'wmv2', '-q:v', '3', '-c:a', 'wmav2', '-b:a', '192k']],
]) add({ id: to, label, category: 'Video', from: [...VIDEO_IN, 'gif', 'apng'], to, run: ffSimple(args, { video: true }) });
add({ id: 'apng', label: 'APNG (animated PNG)', category: 'Image', from: [...VIDEO_IN, 'gif'], to: 'png', terminal: true, direct: true,
  run: ffSimple(['-an', '-vf', "fps=15,scale='min(640,iw)':-2", '-plays', '0', '-f', 'apng'], { video: true }) });

// ---------- Images (ffmpeg's built-in image encoders; first frame of an animation / video) ----------
// A video's first frame as PNG / JPG (the image presets only take pictures).
add({ id: 'png', label: 'PNG', category: 'Image', from: VIDEO_IN, to: 'png', run: ffImage() });
add({ id: 'jpg', label: 'JPG', category: 'Image', from: VIDEO_IN, to: 'jpg', run: ffImage(['-q:v', '2']) });
for (const [to, label, args] of [
  ['bmp', 'BMP', []],
  ['tiff', 'TIFF', ['-compression_algo', 'lzw']],
  ['tga', 'TGA (Targa)', []],
  ['ppm', 'PPM (Netpbm)', []],
  ['pgm', 'PGM (Netpbm, grayscale)', []],
  ['pam', 'PAM (Netpbm)', []],
  ['pcx', 'PCX (PC Paintbrush)', []],
  ['sgi', 'SGI', []],
  ['ras', 'RAS (Sun raster)', ['-c:v', 'sunrast', '-f', 'image2']],
  ['xwd', 'XWD (X Window dump)', []],
  ['qoi', 'QOI', []],
  ['jp2', 'JPEG 2000', ['-c:v', 'jpeg2000', '-pred', '1']],
  ['hdr', 'HDR (Radiance)', []],
]) add({ id: to, label, category: 'Image', from: [...IMAGE_IN, ...VIDEO_IN], to, run: ffImage(args) });

// ---------- Visualise sound ----------
add({ id: 'spectrogram', label: 'Spectrogram picture (PNG)', category: 'Visualise', from: SOUND_IN, to: 'png', terminal: true, needsSound: true,
  run: async (ctx, input, output) => ff(ctx, ['-i', input, '-lavfi', 'showspectrumpic=s=1920x1080:legend=1', '-frames:v', '1', output]) });
add({ id: 'waveform', label: 'Waveform picture (PNG)', category: 'Visualise', from: SOUND_IN, to: 'png', terminal: true, needsSound: true,
  run: async (ctx, input, output) => ff(ctx, ['-i', input, '-filter_complex', 'aformat=channel_layouts=mono,showwavespic=s=1920x480:colors=white', '-frames:v', '1', output]) });
add({ id: 'visualizer', label: 'Visualizer video (MP4)', category: 'Visualise', from: SOUND_IN, to: 'mp4', terminal: true, needsSound: true,
  run: async (ctx, input, output) => {
    const { duration } = await ctx.probe(input);
    await ff(ctx, ['-i', input, '-filter_complex', '[0:a]showwaves=s=1280x720:mode=cline:rate=30:colors=white,format=yuv420p[v]',
      '-map', '[v]', '-map', '0:a', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-c:a', 'aac', '-b:a', '192k', '-shortest', output], duration);
  } });
add({ id: 'contactsheet', label: 'Contact sheet (PNG, 16 frames)', category: 'Visualise', from: [...VIDEO_IN, 'gif'], to: 'png', terminal: true, direct: true,
  run: async (ctx, input, output) => {
    const { duration } = await ctx.probe(input);
    const fps = duration > 0 ? Math.max(0.001, 16 / duration) : 1;
    await ff(ctx, ['-i', input, '-vf', `fps=${fps.toFixed(4)},scale=480:-2,tile=4x4:padding=4:margin=4`, '-frames:v', '1', output], duration);
  } });
add({ id: 'frames', label: 'Frames (ZIP of PNGs, 1 per second)', category: 'Visualise', from: [...VIDEO_IN, 'gif'], to: 'zip', terminal: true, direct: true,
  run: async (ctx, input, output) => {
    const dir = fs.mkdtempSync(path.join(ctx.tmpDir, 'frames-'));
    try {
      const { duration } = await ctx.probe(input);
      await ff(ctx, ['-i', input, '-vf', 'fps=1', '-frames:v', '600', path.join(dir, 'frame-%04d.png')], duration);
      const files = fs.readdirSync(dir).sort().map((name) => ({ path: path.join(dir, name), name }));
      if (!files.length) throw new Error('No frames could be read.');
      require('../downloader/music').writeZip(files, output);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  } });

// ---------- Subtitles ----------
for (const [to, label, codec] of [['srt', 'SRT subtitles', 'srt'], ['vtt', 'WebVTT subtitles', 'webvtt'], ['ass', 'ASS subtitles', 'ass']]) {
  add({ id: to, label, category: 'Text', from: SUB_IN, to, run: async (ctx, input, output) => ff(ctx, ['-i', input, '-c:s', codec, output]) });
}
add({ id: 'subtitles', label: 'Subtitles (SRT, from the video)', category: 'Text', terminal: true, direct: true, from: ['mkv', 'mp4', 'mov', 'm4v', 'webm', 'ts', 'mts', 'm2ts', 'vob', 'avi', 'ogv'], to: 'srt',
  run: async (ctx, input, output) => {
    try {
      await ff(ctx, ['-i', input, '-map', '0:s:0', '-c:s', 'srt', output]);
    } catch {
      throw new Error('This video has no text subtitles to extract.');
    }
  } });

// ---------- Pictures as text ----------
add({ id: 'ascii', label: 'ASCII art (TXT)', category: 'Text', from: [...IMAGE_IN, ...VIDEO_IN], to: 'txt', terminal: true,
  run: async (ctx, input, output) => {
    const raw = path.join(ctx.tmpDir, `ascii-${process.pid}-${Date.now()}.gray`);
    const cols = 100;
    try {
      // Characters are about twice as tall as wide: halve the height.
      await ff(ctx, ['-i', input, '-frames:v', '1', '-vf', `scale=${cols}:-2,scale=${cols}:ih/2`, '-pix_fmt', 'gray', '-f', 'rawvideo', raw]);
      fs.writeFileSync(output, asciiArt(fs.readFileSync(raw), cols));
    } finally {
      fs.rmSync(raw, { force: true });
    }
  } });

const RAMP = '@%#*+=-:. ';
function asciiArt(gray, cols) {
  const lines = [];
  for (let y = 0; y * cols < gray.length; y++) {
    let line = '';
    for (let x = 0; x < cols; x++) line += RAMP[Math.min(RAMP.length - 1, Math.floor((gray[y * cols + x] / 256) * RAMP.length))];
    lines.push(line.replace(/\s+$/, ''));
  }
  return `${lines.join('\r\n')}\r\n`;
}

// ---------- Data (JSON / CSV / TSV / YAML / XML) ----------
function parseDelimited(text, sep) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  const data = rows.filter((r) => r.some((c) => c !== ''));
  if (!data.length) return [];
  const [head, ...body] = data;
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}
function toDelimited(value, sep) {
  const list = Array.isArray(value) ? value : [value];
  if (!list.every((x) => x && typeof x === 'object' && !Array.isArray(x))) throw new Error('Only a list of objects (rows) can become a table.');
  const cols = [...new Set(list.flatMap((x) => Object.keys(x)))];
  const cell = (v) => {
    const s = v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
    return /["\r\n]/.test(s) || s.includes(sep) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [cols.map(cell).join(sep), ...list.map((x) => cols.map((c) => cell(x[c])).join(sep))].join('\r\n') + '\r\n';
}
function toYaml(v, indent = '') {
  const scalar = (x) => {
    if (x === null || x === undefined) return 'null';
    if (typeof x === 'number' || typeof x === 'boolean') return String(x);
    const s = String(x);
    return s === '' || /^[\s\-?:,[\]{}#&*!|>'"%@`]|[:#]\s|\s$|^(true|false|null|yes|no|~|[-+]?\d[\d.e+-]*)$/i.test(s) || s.includes('\n') ? JSON.stringify(s) : s;
  };
  if (Array.isArray(v)) {
    if (!v.length) return '[]';
    return v.map((x) => (x && typeof x === 'object' && Object.keys(x).length
      ? `${indent}- ${toYaml(x, `${indent}  `).trimStart()}` : `${indent}- ${x && typeof x === 'object' ? (Array.isArray(x) ? '[]' : '{}') : scalar(x)}`)).join('\n');
  }
  if (v && typeof v === 'object') {
    const keys = Object.keys(v);
    if (!keys.length) return '{}';
    return keys.map((k) => {
      const x = v[k];
      const key = scalar(k);
      if (x && typeof x === 'object' && (Array.isArray(x) ? x.length : Object.keys(x).length)) return `${indent}${key}:\n${toYaml(x, `${indent}  `)}`;
      return `${indent}${key}: ${x && typeof x === 'object' ? (Array.isArray(x) ? '[]' : '{}') : scalar(x)}`;
    }).join('\n');
  }
  return `${indent}${scalar(v)}`;
}
const xmlName = (k) => { const n = String(k).replace(/[^\w.-]/g, '_'); return /^[A-Za-z_]/.test(n) ? n : `_${n}`; };
const xmlText = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function toXml(v, name = 'root', indent = '') {
  const tag = xmlName(name);
  // A list at the top: one <items> root holding an <item> per entry (XML needs a single root).
  if (Array.isArray(v) && name === 'root') return `<items>\n${v.map((x) => toXml(x, 'item', '  ')).join('\n')}\n</items>`;
  if (Array.isArray(v)) return v.map((x) => toXml(x, name, indent)).join('\n');
  if (v && typeof v === 'object') {
    const inner = Object.entries(v).map(([k, x]) => (Array.isArray(x)
      ? x.map((y) => toXml(y, k, `${indent}  `)).join('\n') : toXml(x, k, `${indent}  `))).join('\n');
    return `${indent}<${tag}>\n${inner}\n${indent}</${tag}>`;
  }
  return `${indent}<${tag}>${v == null ? '' : xmlText(v)}</${tag}>`;
}
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
const readTable = (file, sep) => parseDelimited(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''), sep);
const write = (file, text) => fs.writeFileSync(file, text, 'utf8');
add({ id: 'json', label: 'JSON', category: 'Data', from: ['csv', 'tsv'], to: 'json',
  run: async (_c, i, o) => write(o, `${JSON.stringify(readTable(i, i.toLowerCase().endsWith('.tsv') ? '\t' : ','), null, 2)}\n`) });
add({ id: 'csv', label: 'CSV', category: 'Data', from: ['json', 'tsv'], to: 'csv',
  run: async (_c, i, o) => write(o, toDelimited(i.toLowerCase().endsWith('.tsv') ? readTable(i, '\t') : readJson(i), ',')) });
add({ id: 'tsv', label: 'TSV', category: 'Data', from: ['json', 'csv'], to: 'tsv',
  run: async (_c, i, o) => write(o, toDelimited(i.toLowerCase().endsWith('.csv') ? readTable(i, ',') : readJson(i), '\t')) });
add({ id: 'yaml', label: 'YAML', category: 'Data', from: ['json'], to: 'yaml', terminal: true, run: async (_c, i, o) => write(o, `${toYaml(readJson(i))}\n`) });
add({ id: 'xml', label: 'XML', category: 'Data', from: ['json'], to: 'xml', terminal: true,
  run: async (_c, i, o) => write(o, `<?xml version="1.0" encoding="UTF-8"?>\n${toXml(readJson(i))}\n`) });

// ---------- Text & documents ----------
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function markdownToHtml(md) {
  const inline = (s) => esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, '<img alt="$1" src="$2">')
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<a href="$2">$1</a>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>');
  const out = [];
  let list = null;
  let para = [];
  let code = null;
  const flush = () => {
    if (para.length) { out.push(`<p>${inline(para.join(' '))}</p>`); para = []; }
    if (list) { out.push(`</${list}>`); list = null; }
  };
  for (const line of md.replace(/\r/g, '').split('\n')) {
    if (code !== null) {
      if (/^```/.test(line)) { out.push(`<pre><code>${esc(code.join('\n'))}</code></pre>`); code = null; } else code.push(line);
      continue;
    }
    let m;
    if (/^```/.test(line)) { flush(); code = []; } else if ((m = /^(#{1,6})\s+(.*)$/.exec(line))) { flush(); out.push(`<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`); } else if ((m = /^\s*([-*+]|\d+\.)\s+(.*)$/.exec(line))) {
      if (para.length) { out.push(`<p>${inline(para.join(' '))}</p>`); para = []; }
      const kind = /\d/.test(m[1]) ? 'ol' : 'ul';
      if (list !== kind) { if (list) out.push(`</${list}>`); out.push(`<${kind}>`); list = kind; }
      out.push(`<li>${inline(m[2])}</li>`);
    } else if (/^\s*(---|\*\*\*)\s*$/.test(line)) { flush(); out.push('<hr>'); } else if ((m = /^>\s?(.*)$/.exec(line))) { flush(); out.push(`<blockquote>${inline(m[1])}</blockquote>`); } else if (!line.trim()) flush();
    else para.push(line.trim());
  }
  if (code !== null) out.push(`<pre><code>${esc(code.join('\n'))}</code></pre>`);
  flush();
  return out.join('\n');
}
const page = (title, body) => `<!DOCTYPE html>\n<html><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>body{font:16px/1.6 "Segoe UI",system-ui,sans-serif;max-width:820px;margin:40px auto;padding:0 20px;color:#111}
pre{background:#f4f4f4;padding:12px;overflow:auto}code{font-family:Consolas,monospace}blockquote{border-left:3px solid #ccc;margin:0;padding-left:12px;color:#555}</style>
</head><body>\n${body}\n</body></html>\n`;
const readText = (file) => fs.readFileSync(file, 'utf8').replace(/^﻿/, '');
add({ id: 'html', label: 'HTML', category: 'Document', from: ['md', 'markdown', 'txt'], to: 'html',
  run: async (_c, i, o) => {
    const title = path.parse(i).name;
    write(o, page(title, /\.(md|markdown)$/i.test(i) ? markdownToHtml(readText(i)) : `<pre>${esc(readText(i))}</pre>`));
  } });
add({ id: 'txt', label: 'TXT (plain text)', category: 'Document', from: ['html', 'htm', 'md', 'markdown'], to: 'txt',
  run: async (_c, i, o) => {
    let t = readText(i);
    if (/\.html?$/i.test(i)) {
      t = t.replace(/<(script|style)[\s\S]*?<\/\1>/gi, '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|h\d|li|tr)>/gi, '\n')
        .replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&')
        .replace(/\n{3,}/g, '\n\n');
    }
    write(o, t.trim() + '\n');
  } });
// Word opens these and saves PDFs (Windows, with Microsoft Word).
add({ id: 'pdf', label: 'PDF', category: 'Document', from: ['txt', 'rtf', 'html', 'htm'], to: 'pdf', windowsOnly: true,
  run: async (ctx, input, output) => {
    if (process.platform !== 'win32') throw new Error('This needs Microsoft Word on Windows.');
    ctx.status('Exporting with Microsoft Word');
    await ctx.exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', ctx.officeScript,
      '-App', 'word', '-InputPath', input, '-OutputPath', output], { errors: { 2: 'Microsoft Word is not installed.' } });
    if (!fs.existsSync(output)) throw new Error('Word did not produce a PDF.');
  } });

const byId = new Map(handlers.map((h) => [h.id, h]));
const inputs = () => [...new Set(handlers.flatMap((h) => h.from))].sort();

module.exports = { handlers, byId, inputs, asciiArt, parseDelimited, toDelimited, toYaml, toXml, markdownToHtml, SOUND_IN, AUDIO_IN, VIDEO_IN, IMAGE_IN };
