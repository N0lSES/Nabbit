// Unit tests for the converter engine port (run: npm test). Expected values come from
// File Converter's C# code: ConversionJob_FFMPEG.cs, PathHelpers.cs, ConversionJob_ImageMagick.cs.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const os = require('os');
const fs = require('fs');
const { buildPasses, splitCommand } = require('../converter/ffmpeg-args');
const { generateFilePathFromTemplate, generateUniquePath } = require('../converter/paths');
const { planImage } = require('../converter/image');
const presets = require('../converter/presets');

const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'nabbit-test-'));
const all = presets.loadPresets(userData);
const get = (name) => all.find((p) => p.name === name);
const sep = path.sep;
const IN = `${sep}videos${sep}clip.mov`;

test('imports every File Converter preset except DVD ripping, plus To Mov, the two To Midi and CD to Wav', () => {
  assert.strictEqual(all.length, 72);
  assert.ok(!all.some((p) => p.name.startsWith('Tempo - Pitch/')));
  assert.ok(!all.some((p) => /Extract DVD/.test(p.name)));
  const cd = all.filter((p) => /^Extract CDA to /.test(p.name));
  assert.deepStrictEqual(cd.map((p) => p.outputType).sort(), ['flac', 'mp3', 'ogg', 'wav']);
  assert.ok(cd.every((p) => p.inputTypes.join() === 'cda' && p.outputFileNameTemplate === '(p:m)CDA Extraction\\(f)'));
});

test('To Mp4: libx264 with CRF 51-quality, AAC VBR and even-size scale', () => {
  const [pass] = buildPasses(get('To Mp4'), IN, 'out.mp4');
  const a = pass.args.join(' ');
  assert.match(a, /-c:v libx264 -preset medium -crf 21 /); // VideoQuality 30 → CRF 21
  assert.match(a, /-c:a aac -qscale:a 1\.3 /); // 155 kbps → 1.3
  assert.match(a, /-vf scale=trunc\(iw\*1\/2\)\*2:trunc\(ih\*1\/2\)\*2,format=yuv420p/);
});

test('To Mp4 with NVENC keeps scaling on the CPU (2.3 CustomVer fix)', () => {
  const a = buildPasses(get('Scale 75%/To Mp4'), IN, 'o.mp4', { hwAccel: 'cuda' })[0].args.join(' ');
  assert.match(a, /-c:v h264_nvenc -preset p4 -rc constqp -qp 21/);
  assert.match(a, /-vf scale=trunc\(iw\*0\.75\/2\)\*2/);
  assert.doesNotMatch(a, /scale_cuda/);
});

test('To Mp3: libmp3lame VBR index from bitrate table, ID3 tags', () => {
  const a = buildPasses(get('To Mp3'), IN, 'o.mp3')[0].args.join(' ');
  assert.match(a, /-codec:a libmp3lame -q:a 2 /); // 190 → V2
  assert.match(a, /-id3v2_version 3 -write_id3v1 1/);
});

test('To Gif: palette pass then paletteuse pass, temp palette deleted', () => {
  const passes = buildPasses(get('To Gif'), IN, 'o.gif');
  assert.strictEqual(passes.length, 2);
  assert.match(passes[0].args.join(' '), /fps=15,palettegen/);
  assert.ok(passes[0].fileToDelete.endsWith(' - palette.png'));
  assert.match(passes[1].args.join(' '), /paletteuse/);
});

test('Rotation: 90° = transpose=2 (left), 270° = transpose=1 (right)', () => {
  assert.match(buildPasses(get('Rotate left/To Webm'), IN, 'o.webm')[0].args.join(' '), /-vf transpose=2/);
  assert.match(buildPasses(get('Rotate right/To Webm'), IN, 'o.webm')[0].args.join(' '), /-vf transpose=1/);
});

test('Webm quality 63 means lossless', () => {
  const p = { ...get('To Webm'), settings: { ...get('To Webm').settings, VideoQuality: '63' } };
  assert.match(buildPasses(p, IN, 'o.webm')[0].args.join(' '), /-lossless 1/);
});

test('Custom ffmpeg command overrides other settings', () => {
  const p = { ...get('To Mp3'), settings: { ...get('To Mp3').settings, EnableFFMPEGCustomCommand: 'True', FFMPEGCustomCommand: '-b:a 192k -filter:a "atempo=0.75"' } };
  const a = buildPasses(p, IN, 'o.mp3')[0].args;
  assert.ok(a.includes('-filter:a') || a.join(' ').includes('atempo'));
  assert.deepStrictEqual(splitCommand('-vf "scale=1:2, x" -q 3'), ['-vf', 'scale=1:2, x', '-q', '3']);
});

test('Output template tags', () => {
  const p = generateFilePathFromTemplate(`${sep}docs${sep}report.pdf`, 'png', '(p)(f) (n:i) of (n:c)', 2, 5);
  assert.strictEqual(p, `${sep}docs${sep}report 2 of 5.png`);
  assert.strictEqual(generateFilePathFromTemplate(IN, 'mp4', '(p)(F)-(i)-(O)'), `${sep}videos${sep}CLIP-mov-MP4.mp4`);
  assert.strictEqual(generateFilePathFromTemplate(IN, 'mp4', ''), `${sep}videos${sep}clip.mp4`);
});

test('Unique paths count up from (2)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nabbit-u-'));
  const f = path.join(dir, 'a.mp4');
  fs.writeFileSync(f, '');
  assert.strictEqual(generateUniquePath(f), path.join(dir, 'a (2).mp4'));
  assert.strictEqual(generateUniquePath(f, [path.join(dir, 'a (2).mp4')]), path.join(dir, 'a (3).mp4'));
});

test('Image sizing: scale, rotate, power-of-2 clamp, max size (ICO)', () => {
  assert.deepStrictEqual(planImage(get('Scale 25%/To Png'), 1024, 768).width, 256);
  const rot = planImage(get('Rotate left/To Png'), 1024, 768);
  assert.deepStrictEqual([rot.width, rot.height], [768, 1024]);
  const ico = planImage({ settings: {} }, 1024, 768, { clampPowerOf2: true, maxSize: 256 });
  assert.deepStrictEqual([ico.width, ico.height], [256, 192]);
});

test('exact size / fps override for conversions from the Downloader', () => {
  const a = buildPasses(get('To Mp4'), IN, 'o.mp4', { target: { height: 1440, fps: 120 } })[0].args.join(' ');
  assert.match(a, /-vf scale=-2:1440:flags=lanczos,fps=120,format=yuv420p/);
  const g = buildPasses(get('To Gif'), IN, 'o.gif', { target: { height: 240, fps: 24 } })[0].args.join(' ');
  assert.match(g, /scale=-2:240:flags=lanczos,fps=24,palettegen/);
  const w = buildPasses(get('To Avi'), IN, 'o.avi', { target: { fps: 25 } })[0].args.join(' ');
  assert.match(w, /-vf fps=25/);
});

test('target bitrates replace the preset quality setting', () => {
  const mp4 = buildPasses(get('To Mp4'), IN, 'o.mp4', { target: { videoKbps: 4000, audioKbps: 192 } })[0].args.join(' ');
  assert.match(mp4, /-c:v libx264 -preset medium -b:v 4000k -maxrate 6000k -bufsize 8000k/);
  assert.match(mp4, /-c:a aac -b:a 192k/);
  assert.doesNotMatch(mp4, /-crf/);
  const nv = buildPasses(get('To Mp4'), IN, 'o.mp4', { hwAccel: 'cuda', target: { videoKbps: 8000 } })[0].args.join(' ');
  assert.match(nv, /h264_nvenc .* -rc vbr -b:v 8000k/);
  assert.match(buildPasses(get('To Mp3'), IN, 'o.mp3', { target: { audioKbps: 320 } })[0].args.join(' '), /libmp3lame -b:a 320k/);
  assert.match(buildPasses(get('To Webm'), IN, 'o.webm', { target: { videoKbps: 1500 } })[0].args.join(' '), /libvpx-vp9 -b:v 1500k/);
});

test('output sample rate, capped at what each codec supports', () => {
  const ar = (name, rate) => (buildPasses(get(name), IN, 'o', { target: { sampleRate: rate } })[0].args.join(' ').match(/-ar (\d+)/) || [])[1];
  assert.strictEqual(ar('To Flac', 96000), '96000');
  assert.strictEqual(ar('To Wav', 192000), '192000');
  assert.strictEqual(ar('To Mp3', 96000), '48000'); // MP3 tops out at 48 kHz
  assert.strictEqual(ar('To Aac', 192000), '96000'); // AAC at 96 kHz
  assert.strictEqual(ar('To Mp3', undefined), undefined); // no target: keep the source rate
});

test('The old Tempo / Pitch presets are removed from a saved presets.json', () => {
  const P = require('../converter/presets');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nabbit-tp-'));
  const defaults = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'converter', 'presets.default.json'), 'utf8'));
  const old = { ...defaults.find((x) => x.name === 'To Mp3'), name: 'Tempo - Pitch/To Mp3 (25% slower)' };
  fs.writeFileSync(path.join(dir, 'presets.json'), JSON.stringify([...defaults, old]));
  fs.writeFileSync(path.join(dir, 'presets-seen.json'), JSON.stringify(defaults.map((x) => x.name)));
  const got = P.loadPresets(dir);
  assert.ok(!got.some((x) => x.name.startsWith('Tempo - Pitch/')));
  assert.strictEqual(got.length, defaults.length);
  assert.ok(!JSON.parse(fs.readFileSync(path.join(dir, 'presets.json'), 'utf8')).some((x) => x.name.startsWith('Tempo - Pitch/')));
});

test('A saved To Flac with the old lossless-only inputs gets every audio / video type', () => {
  const P = require('../converter/presets');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nabbit-flac-'));
  const defaults = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'converter', 'presets.default.json'), 'utf8'));
  const saved = defaults.map((x) => (x.name === 'To Flac' ? { ...x, inputTypes: ['wav', 'ape', 'wma', 'aiff', 'flac'] } : x));
  fs.writeFileSync(path.join(dir, 'presets.json'), JSON.stringify(saved));
  fs.writeFileSync(path.join(dir, 'presets-seen.json'), JSON.stringify(defaults.map((x) => x.name)));
  const flac = P.loadPresets(dir).find((x) => x.name === 'To Flac');
  assert.ok(['mp3', 'ogg', 'm4a', 'mp4', 'mkv'].every((t) => flac.inputTypes.includes(t)));
  // A copy the user edited themselves is left alone.
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'nabbit-flac2-'));
  fs.writeFileSync(path.join(dir2, 'presets.json'), JSON.stringify(defaults.map((x) => (x.name === 'To Flac' ? { ...x, inputTypes: ['wav'] } : x))));
  fs.writeFileSync(path.join(dir2, 'presets-seen.json'), JSON.stringify(defaults.map((x) => x.name)));
  assert.deepStrictEqual(P.loadPresets(dir2).find((x) => x.name === 'To Flac').inputTypes, ['wav']);
});
