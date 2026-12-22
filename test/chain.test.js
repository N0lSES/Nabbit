const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const os = require('os');
const fs = require('fs');
const C = require('../converter/chain');
const S = require('../lib/system/shellmenu');
const all = require('../converter/presets').loadPresets(fs.mkdtempSync(path.join(os.tmpdir(), 'nabbit-chain-test-')));

const labels = (ext) => C.routes(all, ext).map(C.label);

test('convert to anything: chains of presets', () => {
  assert.deepEqual(C.route(all, 'png', 'mp4').steps, [{ preset: 'To Gif' }, { preset: 'To Mp4' }]);
  assert.deepEqual(C.route(all, 'mp3', 'flac').steps, [{ preset: 'To Flac' }]); // To Flac takes any audio now
  assert.deepEqual(C.route(all, 'mkv', 'mid').steps, [{ preset: 'To Midi' }]); // the plain preset, not "(single note)"
  assert.ok(labels('png').includes('MP4 (via GIF)'));
  assert.ok(labels('docx').includes('PNG') && labels('docx').includes('PDF'));
  // Pictures have no sound: no audio through them.
  assert.ok(!labels('png').some((l) => /^(MP3|WAV|MID)/.test(l)));
  // A step that makes one file per page is always the last one.
  assert.ok(C.routes(all, 'pdf').every((r) => r.steps.length === 1));
  assert.equal(C.route(all, 'mp4', 'mp4'), null);
});

test('convert to anything: the unusual formats', () => {
  // Presets first; extra handlers fill the gaps.
  assert.deepEqual(C.route(all, 'mp3', 'wv').steps, [{ extra: 'wv' }]);
  assert.deepEqual(C.route(all, 'csv', 'yaml').steps, [{ extra: 'json' }, { extra: 'yaml' }]);
  assert.deepEqual(C.route(all, 'md', 'pdf').steps, [{ extra: 'html' }, { extra: 'pdf' }]);
  assert.deepEqual(C.route(all, 'png', 'wmv').steps, [{ preset: 'To Gif' }, { extra: 'wmv' }]);
  assert.deepEqual(C.route(all, 'flac', 'spectrogram').steps, [{ extra: 'spectrogram' }]);
  // Special outputs that only make sense from the original file.
  assert.equal(C.route(all, 'png', 'contactsheet'), null);
  assert.equal(C.route(all, 'png', 'subtitles'), null);
  assert.ok(C.route(all, 'mkv', 'subtitles'));
  assert.equal(C.label(C.route(all, 'png', 'mp4')), 'MP4 (via GIF)');
  assert.equal(C.route(all, 'mp4', 'wv').category, 'Audio');
});

test('convert to anything in the right-click menu', () => {
  const { text } = S.buildReg({ launch: ['N.exe'], icon: 'N.exe,0', presets: all });
  // One "Convert to" menu: the presets, then "Other ▸" with the rest, then Open in Converter.
  assert.ok(!text.includes('Convert to anything'));
  const C1 = '.mp3\\shell\\Nabbit\\shell\\c3convert';
  assert.ok(text.includes(`${C1}\\shell\\p000]`));
  assert.ok(text.includes(`${C1}\\shell\\q]\r\n"MUIVerb"="Other"\r\n"SubCommands"=""\r\n"CommandFlags"=dword:00000020`));
  assert.ok(text.includes(`${C1}\\shell\\zopen]`));
  // Short Other list: flat, with a line before each new group; formats a preset makes aren't repeated.
  assert.ok(/\.mp3\\shell\\Nabbit\\shell\\c3convert\\shell\\q\\shell\\a\d{3}\]\r\n"MUIVerb"="Spectrogram picture \(PNG\)"\r\n"CommandFlags"/.test(text));
  assert.ok(!/\.mp3\\shell\\Nabbit\\shell\\c3convert\\shell\\q\\shell\\a\d{3}\]\r\n"MUIVerb"="(AAC|OGG|WAV|MID)"/.test(text));
  // FLAC is a common format; the MIDI presets are under Other.
  assert.ok(text.includes(`"--nabbit-convert=To Flac\\"`) || text.includes('--nabbit-convert=To Flac'));
  const top = [...text.matchAll(/\.mp3\\shell\\Nabbit\\shell\\c3convert\\shell\\p\d{3}\]\r\n"MUIVerb"="([^"]*)"/g)].map((m) => m[1]);
  assert.deepEqual(top, ['Ogg', 'Flac', 'Wav', 'Mp3', 'Aac']);
  const other = [...text.matchAll(/\.mp3\\shell\\Nabbit\\shell\\c3convert\\shell\\q\\shell\\a\d{3}\]\r\n"MUIVerb"="([^"]*)"/g)].map((m) => m[1]);
  assert.ok(['Midi', 'Midi (clean)', 'Midi (single note)'].every((m) => other.includes(m)));
  assert.ok(!other.some((l) => /^FLAC/.test(l)));
  // Videos: the audio formats are in their own Audio ▸ (common ones, then Other ▸ with the rest).
  const V = '.mp4\\shell\\Nabbit\\shell\\c3convert';
  const vTop = [...text.matchAll(/\.mp4\\shell\\Nabbit\\shell\\c3convert\\shell\\p(\d{3})\]\r\n"MUIVerb"="([^"]*)"/g)].map((m) => m[2]);
  assert.ok(vTop.includes('Audio') && vTop.includes('Mp4') && !vTop.some((l) => /^(Ogg|Flac|Wav|Mp3|Aac|Midi)/.test(l)));
  const aKey = `p${String(vTop.indexOf('Audio')).padStart(3, '0')}`;
  const vAudio = [...text.matchAll(new RegExp(`\\.mp4\\\\shell\\\\Nabbit\\\\shell\\\\c3convert\\\\shell\\\\${aKey}\\\\shell\\\\p\\d{3}\\]\\r\\n"MUIVerb"="([^"]*)"`, 'g'))].map((m) => m[1]);
  assert.deepEqual(vAudio, ['Ogg', 'Flac', 'Wav', 'Mp3', 'Aac']);
  assert.ok(text.includes(`${V}\\shell\\${aKey}\\shell\\q]\r\n"MUIVerb"="Other"`));
  assert.ok(!text.includes(`${V}\\shell\\q\\shell\\g1]\r\n"MUIVerb"="Audio"`));
  // Video and audio files: "Open In Trimmer" in the Nabbit submenu; the old top-level entry is cleared.
  assert.ok(text.includes('.mp4\\shell\\Nabbit\\shell\\c1trim]\r\n"MUIVerb"="Open In Trimmer"'));
  assert.ok(!text.includes('.mp4\\shell\\NabbitTrim]\r\n"MUIVerb"'));
  assert.ok(text.includes('[-HKEY_CURRENT_USER\\Software\\Classes\\SystemFileAssociations\\.mp4\\shell\\NabbitTrim]'));
  // Long Other list: a submenu per group.
  // Videos: no image / document formats under Other (keeps the menu small enough for Explorer), so
  // their Other list is short and flat; the order is Open In Trimmer, Compress, Convert to.
  assert.ok(!/\.mkv\\shell\\Nabbit\\shell\\c3convert\\shell\\q\\shell\\a\d{3}\]\r\n"MUIVerb"="(JPEG 2000|BMP|PDF \(via PNG\))"/.test(text));
  assert.ok(/\.mkv\\shell\\Nabbit\\shell\\c3convert\\shell\\q\\shell\\a\d{3}\]\r\n"MUIVerb"="Contact sheet/.test(text));
  assert.ok(text.indexOf('.mkv\\shell\\Nabbit\\shell\\c1trim]') > 0 && text.includes('.mkv\\shell\\Nabbit\\shell\\c2compress]'));
  assert.ok(text.includes('.wv\\shell\\Nabbit]')); // unusual inputs get the menu too
  assert.ok(text.includes('"MUIVerb"="MP4 (via GIF)"'));
  assert.ok(text.includes('\\"--nabbit-chain=mp4\\"'));
  assert.deepEqual(S.parseArgs(['N.exe', '--nabbit-chain=mid', 'a.mp4'], () => true), { action: 'chain', value: 'mid', file: 'a.mp4' });
  assert.equal(S.parseArgs(['N.exe', '--nabbit-chain=../x', 'a.mp4'], () => true), null);
});
