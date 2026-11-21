const test = require('node:test');
const assert = require('node:assert');
const T = require('../converter/tags');
const { buildPasses } = require('../converter/ffmpeg-args');

test('converting audio keeps tags and cover art', () => {
  const mp3 = { outputType: 'mp3', settings: { AudioBitrate: '190' } };
  const withCover = buildPasses(mp3, 'in.flac', 'out.mp3', { media: { cover: { index: 1, codec: 'png' } } })[0].args;
  assert.ok(withCover.join(' ').includes('-map 0:a:0 -map 0:1 -map_metadata 0 -c:v copy -disposition:v:0 attached_pic'));
  assert.ok(!withCover.includes('-vn'));
  // From OGG / Opus the tags are on the audio stream.
  const fromOpus = buildPasses(mp3, 'in.opus', 'out.mp3', { media: { tagsOnStream: true } })[0].args;
  assert.ok(fromOpus.join(' ').includes('-vn -map 0:a:0 -map_metadata 0:s:a:0'));
  // OGG output with a cover: tags + picture from the ffmetadata file.
  const ogg = buildPasses({ outputType: 'ogg', settings: { AudioBitrate: '160' } }, 'in.mp3', 'out.ogg', { media: { cover: { index: 1 } }, metaFile: 'm.ffmeta' })[0].args;
  assert.ok(ogg.join(' ').includes('-i in.mp3 -f ffmetadata -i m.ffmeta -map 0:a:0 -map_metadata:s:a:0 1'));
  // WAV / AAC: no cover possible, tags kept.
  assert.ok(buildPasses({ outputType: 'wav', settings: {} }, 'in.mp3', 'o.wav', { media: { cover: { index: 1 } } })[0].args.join(' ').includes('-vn -map 0:a:0 -map_metadata 0'));
});

test('ffmetadata escaping', () => {
  assert.equal(T.ffmetadata({ LYRICS: 'a=b; #c\\d\ne', empty: '' }), ';FFMETADATA1\nLYRICS=a\\=b\\; \\#c\\\\d\\\ne\n');
});
