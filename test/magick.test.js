const test = require('node:test');
const assert = require('node:assert');
const { pickRelease } = require('../lib/tools/magick');
const { planMagick, magickOutput, magickInput } = require('../converter/image');

test('ImageMagick: the portable Q16-HDRI x64 build and its GitHub digest', () => {
  const rel = { tag_name: '7.1.2-40', assets: [
    { name: 'ImageMagick-7.1.2-40-portable-Q16-x64.7z', digest: 'sha256:' + 'a'.repeat(64) },
    { name: 'ImageMagick-7.1.2-40-portable-Q16-HDRI-x64.7z', digest: 'sha256:' + 'B'.repeat(64), browser_download_url: 'https://example/x.7z' },
  ] };
  assert.deepStrictEqual(pickRelease(rel), { tag: '7.1.2-40', sha256: 'b'.repeat(64), url: 'https://example/x.7z' });
  assert.strictEqual(pickRelease({ tag_name: '7.1.2-40', assets: [{ name: 'ImageMagick-7.1.2-40-portable-Q16-HDRI-x64.7z' }] }), null); // no digest: not used
  assert.strictEqual(pickRelease({ tag_name: 'nightly' }), null);
});

const P = (settings, outputType = 'png') => ({ outputType, settings });
test('ImageMagick plan: scale, rotate, power of 2, maximum size (File Converter order)', () => {
  assert.deepStrictEqual(planMagick(P({ ImageScale: '0.5', ImageRotation: '0' }), 1000, 600), { width: 500, height: 300, turn: 0 });
  assert.deepStrictEqual(planMagick(P({ ImageScale: '1', ImageRotation: '90' }), 1000, 600), { width: 600, height: 1000, turn: 90 });
  assert.deepStrictEqual(planMagick(P({ ImageScale: '1', ImageClampSizePowerOf2: 'True' }), 1000, 600), { width: 512, height: 307, turn: 0 });
  assert.deepStrictEqual(planMagick(P({ ImageScale: '1', ImageMaximumSize: '256' }), 1000, 600), { width: 256, height: 154, turn: 0 });
  assert.deepStrictEqual(planMagick(P({}), 10, 10, { clampPowerOf2: true, maxSize: 256 }), { width: 8, height: 8, turn: 0 });
});

test('ImageMagick output: quality, white under JPEG and PDF, 200 dpi PDF pages', () => {
  assert.deepStrictEqual(magickOutput(P({ ImageQuality: '80' }, 'jpg')), ['-background', 'white', '-alpha', 'remove', '-alpha', 'off', '-quality', '80']);
  assert.deepStrictEqual(magickOutput(P({}, 'png')), ['-quality', '95']);
  assert.ok(magickOutput(P({}, 'pdf')).join(' ').endsWith('-density 200'));
  assert.deepStrictEqual(magickInput('C:\\a\\b.gif'), ['-background', 'none', 'C:\\a\\b.gif[0]']);
  assert.deepStrictEqual(magickInput('C:\\a\\b.xcf'), ['-background', 'none', 'C:\\a\\b.xcf', '-layers', 'flatten']);
});

test('preset editor saves only valid presets', () => {
  const { cleanPreset } = require('../converter/presets');
  const ok = cleanPreset({ name: ' Mine ', outputType: 'MP3', inputTypes: ['.WAV', 'flac', 'bad ext!'], outputFileNameTemplate: '(p:m)(f)', inputPostConversionAction: 'Nope', settings: { AudioBitrate: 190, 'bad key': 1 } });
  assert.deepStrictEqual(ok, { name: 'Mine', outputType: 'mp3', inputTypes: ['wav', 'flac'], inputPostConversionAction: 'None', outputFileNameTemplate: '(p:m)(f)', settings: { AudioBitrate: '190' } });
  assert.throws(() => cleanPreset({ name: 'x', outputType: 'exe', inputTypes: ['a'] }), /unknown output type/);
  assert.throws(() => cleanPreset({ name: 'x', outputType: 'mp3', inputTypes: [] }), /at least one/);
  assert.throws(() => cleanPreset({ name: 'x', outputType: 'mp3', inputTypes: ['wav'], outputFileNameTemplate: '(f)' }), /must start with a folder/);
});
