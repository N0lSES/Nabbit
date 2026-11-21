const test = require('node:test');
const assert = require('node:assert');
const B = require('../downloader/better');

const rows = [
  { type: 'songs', kind: 'Video', title: 'Night Drive (Official Video)', artist: 'studio.b', duration: 221, url: 'https://music.youtube.com/watch?v=vid' },
  { type: 'songs', kind: 'Song', title: 'Night Drive (Extended Club Mix)', artist: 'studio.b', duration: 402, url: 'https://music.youtube.com/watch?v=ext' },
  { type: 'songs', kind: 'Song', title: 'Night Drive', artist: 'studio.b', duration: 214, url: 'https://music.youtube.com/watch?v=song' },
  { type: 'songs', kind: 'Song', title: 'Night Drive', artist: 'Someone Else', duration: 190, url: 'https://music.youtube.com/watch?v=other' },
];

test('finds the same song on YouTube Music', () => {
  // SoundCloud titles often carry the artist and extras.
  assert.strictEqual(B.pickMatch(rows, { kind: 'track', title: 'studio.b - Night Drive [FREE DOWNLOAD]', artist: 'studio.b', duration: 215 }).url, 'https://music.youtube.com/watch?v=song');
  assert.strictEqual(B.pickMatch(rows, { kind: 'track', title: 'Night Drive (feat. Ana)', artist: 'studio.b', duration: 213 }).url, 'https://music.youtube.com/watch?v=song');
  // A different length is a different version; a different artist is a different song.
  assert.strictEqual(B.pickMatch(rows, { kind: 'track', title: 'Night Drive', artist: 'studio.b', duration: 300 }), null);
  assert.strictEqual(B.pickMatch(rows, { kind: 'track', title: 'Night Drive', artist: 'Nobody', duration: 214 }), null);
  assert.strictEqual(B.pickMatch(rows, { kind: 'track', title: 'Day Ride', artist: 'studio.b', duration: 214 }), null);
});

test('finds the same album', () => {
  const albums = [
    { type: 'albums', kind: 'Album', title: 'Night Drive', artist: 'studio.b', tracks: 4, url: 'https://music.youtube.com/browse/MPREb_a' },
    { type: 'albums', kind: 'EP', title: 'Night Drive', artist: 'studio.b', tracks: 12, url: 'https://music.youtube.com/browse/MPREb_b' },
  ];
  assert.strictEqual(B.pickMatch(albums, { kind: 'album', title: 'Night Drive', artist: 'studio.b', count: 12 }).url, 'https://music.youtube.com/browse/MPREb_b');
});

test('compares the best audio of each site', () => {
  const sc = B.bestAudio({ formats: [
    { format_id: 'hls_opus_64', acodec: 'opus', vcodec: 'none', abr: 64, asr: 48000, ext: 'opus' },
    { format_id: 'http_mp3_128', acodec: 'mp3', vcodec: 'none', abr: 128, asr: 44100, ext: 'mp3' },
  ] });
  assert.deepStrictEqual(sc, { abr: 128, asr: 44100, codec: 'MP3', ext: 'mp3', original: false });
  const yt = B.bestAudio({ formats: [
    { format_id: '140', acodec: 'mp4a.40.2', vcodec: 'none', abr: 129.5, asr: 44100, ext: 'm4a' },
    { format_id: '251', acodec: 'opus', vcodec: 'none', abr: 160.2, asr: 48000, ext: 'webm' },
    { format_id: '18', acodec: 'mp4a.40.2', vcodec: 'avc1', tbr: 600, asr: 44100, ext: 'mp4' },
  ] });
  assert.deepStrictEqual(yt, { abr: 160, asr: 48000, codec: 'Opus', ext: 'webm', original: false });
  assert.ok(B.isBetter(sc, yt));
  assert.strictEqual(B.qualityLabel(yt), '48 kHz · 160 kbps Opus');
  // About the same: no notice.
  assert.ok(!B.isBetter({ abr: 160, asr: 44100 }, { abr: 165, asr: 44100 }));
  // SoundCloud's original upload always wins.
  const orig = B.bestAudio({ formats: [{ format_id: 'download', ext: 'wav' }, { format_id: 'http_mp3_128', acodec: 'mp3', abr: 128 }] });
  assert.ok(orig.original);
  assert.ok(!B.isBetter(orig, yt));
});

test('YouTube: the Opus stream wins unless the other is clearly higher', () => {
  const fmts = (aac, opus) => ({ formats: [
    { format_id: '140', acodec: 'mp4a.40.2', vcodec: 'none', abr: aac, asr: 44100, ext: 'm4a' },
    { format_id: '251', acodec: 'opus', vcodec: 'none', abr: opus, asr: 48000, ext: 'webm' }] });
  assert.strictEqual(B.bestAudio(fmts(130, 121), { preferOpus: true }).codec, 'Opus');
  assert.strictEqual(B.bestAudio(fmts(130, 121)).codec, 'AAC');
  assert.strictEqual(B.bestAudio(fmts(256, 140), { preferOpus: true }).codec, 'AAC'); // Premium-level AAC
});
