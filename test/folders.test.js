'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const F = require('../lib/system/folders');

const homes = { music: path.join('C:', 'Users', 'you', 'Music'), videos: path.join('C:', 'Users', 'you', 'Videos'), documents: path.join('C:', 'Users', 'you', 'Documents') };
const M = (...p) => path.join(homes.music, 'Nabbit', ...p), V = (...p) => path.join(homes.videos, 'Nabbit', ...p), D = (...p) => path.join(homes.documents, 'Nabbit', ...p);

test('folders: what kind a result is', () => {
  assert.strictEqual(F.kindOf('song.FLAC'), 'audio');
  assert.strictEqual(F.kindOf('mp4'), 'video');
  assert.strictEqual(F.kindOf('a.mid'), 'audio');
  assert.strictEqual(F.kindOf('scan.pdf'), 'other');
  assert.strictEqual(F.kindOf('cat.jpg'), 'other');
});

test('folders: songs in Music\\Nabbit, videos in Videos\\Nabbit, the rest in Documents\\Nabbit\\Misc', () => {
  const at = (input, result, purpose) => F.outDir({ homes, input, result, purpose });
  assert.strictEqual(at('', 'mp3', 'download'), M('Music'));
  assert.strictEqual(at('', 'mp4', 'download'), V('Videos'));
  assert.strictEqual(at('C:\\x\\a.flac', 'flac', 'master'), M('Masters'));
  assert.strictEqual(at('C:\\x\\a.mp4', 'wav', 'stems'), M('Stems'));
  assert.strictEqual(at('C:\\x\\a.flac', 'flac', 'pitch'), M('Pitch and Tempo'));
  // by what the result is: a video turned into an MP3 is music; a song's waveform picture is "other"
  assert.strictEqual(at('C:\\x\\clip.mp4', 'mp3', 'convert'), M('Converted'));
  assert.strictEqual(at('C:\\x\\clip.mp4', 'webm', 'convert'), V('Converted'));
  assert.strictEqual(at('C:\\x\\song.mp3', 'png', 'convert'), D('Misc'));
  assert.strictEqual(at('C:\\x\\clip.mkv', 'mkv', 'trim'), V('Trimmed'));
  assert.strictEqual(at('C:\\x\\song.wav', 'wav', 'trim'), M('Trimmed'));
  assert.strictEqual(at('C:\\x\\clip.mp4', 'mp4', 'compress'), V('Compressed'));
  assert.strictEqual(at('C:\\x\\song.wav', 'mp3', 'compress'), M('Compressed'));
  assert.strictEqual(at('C:\\x\\cat.png', 'webp', 'compress'), D('Misc'));
  assert.strictEqual(at('C:\\x\\clip.mp4', 'png', 'frame'), V('Frames'));
  // Next to the original instead (downloads have no original: still the Nabbit folders)
  const beside = path.join('D:', 'stuff');
  assert.strictEqual(F.outDir({ homes, layout: 'beside', input: path.join(beside, 'a.mp4'), result: 'mp3', purpose: 'convert' }), beside);
  assert.strictEqual(F.outDir({ homes, layout: 'beside', input: '', result: 'mp4', purpose: 'download' }), V('Videos'));
  // Every folder, for Settings
  const all = F.all(homes);
  assert.deepStrictEqual(all.map((f) => `${f.group}/${f.label}`), ['Music/Music', 'Music/Masters', 'Music/Stems', 'Music/Converted', 'Music/Trimmed', 'Music/Compressed', 'Music/Pitch and Tempo', 'Videos/Videos', 'Videos/Converted', 'Videos/Trimmed', 'Videos/Compressed', 'Videos/Frames', 'Documents/Misc']);
});

test('folders: a converter preset pointed at a folder (your own folders kept)', () => {
  const dir = M('Converted');
  assert.strictEqual(F.retarget('(p)(f)', dir), dir + path.sep + '(f)');
  assert.strictEqual(F.retarget('(path)(f) (n:i)', dir), dir + path.sep + '(f) (n:i)');
  assert.strictEqual(F.retarget('D:\\Mine\\(f)', dir), 'D:\\Mine\\(f)');
  assert.strictEqual(F.retarget('', dir), dir + path.sep + '(f)');
});

test('folders: one Nabbit folder you choose, with Music, Videos and Misc inside', () => {
  const root = path.join('D:', 'Media');
  const R = (...p) => path.join(root, 'Nabbit', ...p);
  const at = (input, result, purpose) => F.outDir({ homes, layout: 'folder', root, input, result, purpose });
  assert.strictEqual(at('', 'mp3', 'download'), R('Music', 'Downloads'));
  assert.strictEqual(at('', 'mp4', 'download'), R('Videos', 'Downloads'));
  assert.strictEqual(at('C:\\x\\a.flac', 'flac', 'master'), R('Music', 'Masters'));
  assert.strictEqual(at('C:\\x\\clip.mp4', 'png', 'frame'), R('Videos', 'Frames'));
  assert.strictEqual(at('C:\\x\\song.mp3', 'png', 'convert'), R('Misc'));
  // no folder chosen yet: Windows' folders
  assert.strictEqual(F.outDir({ homes, layout: 'folder', root: '', input: '', result: 'mp3', purpose: 'download' }), M('Music'));
  const all = F.all(homes, root);
  assert.deepStrictEqual(all.map((f) => `${f.group}/${f.label}`), ['Music/Downloads', 'Music/Masters', 'Music/Stems', 'Music/Converted', 'Music/Trimmed', 'Music/Compressed', 'Music/Pitch and Tempo', 'Videos/Downloads', 'Videos/Converted', 'Videos/Trimmed', 'Videos/Compressed', 'Videos/Frames', 'Misc/Misc']);
  assert.strictEqual(all[0].dir, R('Music', 'Downloads'));
  assert.strictEqual(F.rootFor('nabbit', root), '');
  assert.strictEqual(F.rootFor('folder', root), root);
});
