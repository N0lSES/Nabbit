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

test('matching across writings: Japanese titles and artists credited in another script', () => {
  const B = require('../downloader/better');
  const rows = [
    { url: 'https://music.youtube.com/watch?v=a', title: '恋愛サーキュレーション', artist: 'Kana Hanazawa', duration: 255, kind: 'Song' },
    { url: 'https://music.youtube.com/watch?v=b', title: 'ピースサイン - Peace Sign', artist: 'Kenshi Yonezu', duration: 239, kind: 'Song' },
    { url: 'https://music.youtube.com/watch?v=c', title: '怪物', artist: 'YOASOBI', duration: 205, kind: 'Song' },
  ];
  // The series credited instead of the singer: found by the title and length.
  assert.strictEqual(B.pickMatch(rows, { kind: 'track', title: '恋愛サーキュレーション', artist: '物語シリーズ', duration: 255 }).url, 'https://music.youtube.com/watch?v=a');
  // …but not when the length is off.
  assert.strictEqual(B.pickMatch(rows, { kind: 'track', title: '恋愛サーキュレーション', artist: '物語シリーズ', duration: 270 }), null);
  assert.strictEqual(B.pickMatch(rows, { kind: 'track', title: 'ピースサイン', artist: 'Kenshi Yonezu', duration: 239 }).url, 'https://music.youtube.com/watch?v=b');
  assert.strictEqual(B.pickMatch(rows, { kind: 'track', title: '怪物', artist: 'YOASOBI', duration: 205 }).url, 'https://music.youtube.com/watch?v=c');
  // A different song that only shares a character isn't taken.
  assert.strictEqual(B.pickMatch(rows, { kind: 'track', title: '怪談', artist: 'YOASOBI', duration: 205 }), null);
  assert.equal(B.scriptOf('米津玄師'), 'cjk'); assert.equal(B.scriptOf('Kenshi'), 'latin');
});

test('a fan upload on YouTube when YouTube Music has no copy: the song, not a cover or a sped-up one', () => {
  const v = (id, title, duration, channel) => ({ id: id.padEnd(11, 'x'), title, duration, channel });
  const list = [v('a', 'Studio B - Exit 47 (Cover)', 304, 'someone'), v('b', 'Exit 47 sped up', 200, 'Studio B'), v('c', 'Studio B - Exit 47 [Lyrics]', 306, 'fan'),
    v('d', 'Exit 47', 305, 'Studio B - Topic'), v('e', 'Studio B - Exit 47', 400, 'fan2'), v('f', 'Other - Exit 47', 304, 'x')];
  assert.equal(B.pickUpload(list, { title: 'Exit 47', artist: 'Studio B', duration: 304 }).id, 'dxxxxxxxxxx');
  assert.equal(B.pickUpload(list.filter((x) => x.id[0] !== 'd'), { title: 'Exit 47', artist: 'Studio B', duration: 304 }).id, 'cxxxxxxxxxx');
  // A cover when a cover is what's wanted.
  assert.equal(B.pickUpload(list, { title: 'Exit 47 (Cover)', artist: 'Studio B', duration: 304 }).id, 'axxxxxxxxxx');
  assert.equal(B.pickUpload(list, { title: 'Nothing Like It', artist: 'Studio B', duration: 304 }), null);
  // Loosely: the artist spelt differently but the length agrees; a live one only when nothing else is there.
  assert.equal(B.pickUpload([v('g', 'Exit 47 (audio)', 303, 'randomfan')], { title: 'Exit 47', artist: 'Studyo Bee', duration: 304 }).id, 'gxxxxxxxxxx');
  assert.equal(B.pickUpload([v('h', 'Studio B - Exit 47 (Live)', 310, 'x'), v('i', 'Studio B - Exit 47 HQ', 312, 'x')], { title: 'Exit 47', artist: 'Studio B', duration: 304 }).id, 'ixxxxxxxxxx');
});
