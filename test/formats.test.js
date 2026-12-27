// Tests for the Downloader's format dropdowns (run: npm test)
const test = require('node:test');
const assert = require('node:assert');
const F = require('../downloader/formats');

// A trimmed-down YouTube `formats` list (separate video and audio streams, plus one combined)
const json = {
  duration: 600,
  formats: [
    { format_id: 'sb0', ext: 'mhtml', format_note: 'storyboard', vcodec: 'none', acodec: 'none' },
    { format_id: '139', ext: 'm4a', vcodec: 'none', acodec: 'mp4a.40.5', asr: 22050, abr: 48.8, filesize: 3660000 },
    { format_id: '140', ext: 'm4a', vcodec: 'none', acodec: 'mp4a.40.2', asr: 44100, abr: 129.5, filesize: 9710000 },
    { format_id: '251', ext: 'webm', vcodec: 'none', acodec: 'opus', asr: 48000, abr: 135.2, filesize_approx: 10100000 },
    { format_id: '18', ext: 'mp4', vcodec: 'avc1.42001E', acodec: 'mp4a.40.2', width: 640, height: 360, fps: 30, tbr: 520 },
    { format_id: '136', ext: 'mp4', vcodec: 'avc1.4d401f', acodec: 'none', width: 1280, height: 720, fps: 30, vbr: 1200 },
    { format_id: '298', ext: 'mp4', vcodec: 'avc1.4d4020', acodec: 'none', width: 1280, height: 720, fps: 60, vbr: 1800 },
    { format_id: '137', ext: 'mp4', vcodec: 'avc1.640028', acodec: 'none', width: 1920, height: 1080, fps: 30, vbr: 2500 },
    { format_id: '299', ext: 'mp4', vcodec: 'avc1.64002a', acodec: 'none', width: 1920, height: 1080, fps: 60, vbr: 4100 },
    { format_id: '299-drc', ext: 'mp4', vcodec: 'avc1.64002a', acodec: 'none', width: 1920, height: 1080, fps: 60, vbr: 3300 },
    { format_id: '303', ext: 'webm', vcodec: 'vp09.00.41.08', acodec: 'none', width: 1920, height: 1080, fps: 60, vbr: 3000 },
    { format_id: '401', ext: 'mp4', vcodec: 'av01.0.12M.08', acodec: 'none', width: 3840, height: 2160, fps: 60, vbr: 12000, dynamic_range: 'HDR10' },
  ],
};
const p = F.parseFormats(json);

test('splits video and audio, drops storyboards', () => {
  assert.strictEqual(p.video.length, 8);
  assert.strictEqual(p.audio.length, 3);
  assert.ok(!p.video.concat(p.audio).some((f) => f.id === 'sb0'));
});

test('format keys ordered by best quality; MP4 · H.264 is the default', () => {
  assert.deepStrictEqual(F.videoKeys(p), ['MP4 · AV1 · HDR10', 'MP4 · H.264', 'WEBM · VP9']);
  assert.strictEqual(F.defaultVideoKey(p), 'MP4 · H.264');
  assert.deepStrictEqual(F.audioKeys(p), ['WEBM · Opus', 'M4A · AAC']);
  assert.strictEqual(F.matchingAudioKey(p, 'MP4 · H.264'), 'M4A · AAC');
  assert.strictEqual(F.matchingAudioKey(p, 'WEBM · VP9'), 'WEBM · Opus');
});

test('cascading choices: resolution → fps → bitrate', () => {
  assert.deepStrictEqual(F.resolutions(p, 'MP4 · H.264'), [1080, 720, 360]);
  assert.deepStrictEqual(F.fpsList(p, 'MP4 · H.264', 1080), [60, 30]);
  assert.deepStrictEqual(F.videoBitrates(p, 'MP4 · H.264', 1080, 60).map((f) => f.id), ['299', '299-drc']);
  assert.deepStrictEqual(F.sampleRates(p, 'M4A · AAC'), [44100, 22050]);
  assert.deepStrictEqual(F.audioBitrates(p, 'M4A · AAC', 44100).map((f) => f.id), ['140']);
});

test('sizes: exact, approximate, and from bitrate × duration', () => {
  const byId = (id) => p.video.concat(p.audio).find((f) => f.id === id);
  assert.deepStrictEqual(byId('140').size, { bytes: 9710000, estimated: false });
  assert.strictEqual(byId('251').size.estimated, true);
  assert.strictEqual(Math.round(byId('299').size.bytes), 4100 * 1000 * 600 / 8);
  assert.strictEqual(F.formatBytes(byId('140').size), '9.3 MB');
  assert.strictEqual(F.formatBytes(byId('299').size), '≈ 293 MB');
});

test('combined formats, merge container, tech line bitrate follows the selection', () => {
  const v = p.video.find((f) => f.id === '299');
  const a = p.audio.find((f) => f.id === '140');
  const combined = p.video.find((f) => f.id === '18');
  assert.ok(combined.hasAudio && !v.hasAudio);
  assert.strictEqual(F.mergeContainer(v, a), 'mp4');
  assert.strictEqual(F.mergeContainer(p.video.find((f) => f.id === '303'), p.audio.find((f) => f.id === '251')), 'webm');
  assert.strictEqual(F.mergeContainer(v, p.audio.find((f) => f.id === '251')), 'mkv');
  assert.deepStrictEqual(F.techLine(v, a), { resolution: '1920x1080', fps: '60 fps', bitrate: '4.2 Mbps' });
  assert.strictEqual(F.techLine(combined, a).bitrate, '520 kbps'); // combined: audio already inside
});

test('video dropdown groups: Original, Remux (copyable), Convert (re-encode)', () => {
  const g = F.videoGroups(p);
  assert.deepStrictEqual(g.map((x) => x.group), ['Remux (lossless)', 'Convert (re-encode)', 'Original']);
  assert.deepStrictEqual(g[0].items.map((i) => i.label), ['MP4 (remux)', 'MOV (remux)', 'MKV (remux)', 'WEBM (remux)']);
  assert.deepStrictEqual(g[1].items.map((i) => i.label),
    ['MP4 (convert)', 'MOV (convert)', 'MKV (convert)', 'WEBM (convert)', 'AVI (convert)', 'OGV (convert)', 'GIF (convert)']);
});

test('remux pools only hold streams that can be copied', () => {
  assert.ok(F.videoPool(p, 'remux:mp4').every((f) => f.ext === 'mp4'));
  assert.ok(F.videoPool(p, 'remux:webm').every((f) => f.ext === 'webm'));
  assert.strictEqual(F.videoPool(p, 'convert:avi').length, p.video.length);
  // Audio for a WebM remux must be WebM audio (Opus); for MP4, M4A
  const originals = (groups) => groups.find((g) => g.group === 'Original').items.map((i) => i.value);
  assert.deepStrictEqual(originals(F.audioGroups(p, 'remux:webm', false)), ['WEBM · Opus']);
  assert.deepStrictEqual(originals(F.audioGroups(p, 'remux:mp4', false)), ['M4A · AAC']);
  // Remux/Convert audio formats are always listed; with a video selected they're marked audio-only
  assert.deepStrictEqual(F.audioGroups(p, 'MP4 · H.264', false).map((g) => g.group),
    ['Remux (lossless) · audio only', 'Convert (re-encode) · audio only', 'Original']);
});

test('audio-only dropdown groups', () => {
  const g = F.audioGroups(p, '__none__', true);
  assert.deepStrictEqual(g.map((x) => x.group), ['Best', 'Remux (lossless)', 'Convert (re-encode)', 'Original']);
  assert.deepStrictEqual(g[0].items.map((i) => i.value), ['best:flac', 'best:mp3']);
  assert.deepStrictEqual(g[1].items.map((i) => i.label), ['AAC (remux)', 'OGG (remux)']);
  assert.deepStrictEqual(g[2].items.map((i) => i.label), ['AAC (convert)', 'MP3 (convert)', 'OGG (convert)', 'FLAC (convert)', 'WAV (convert)']);
  // With a video picked there's no "Best" (it's audio only).
  assert.ok(!F.audioGroups(p, 'MP4 · H.264', false).some((x) => x.group === 'Best'));
  assert.ok(F.audioPool(p, 'remux:ogg', '__none__').every((a) => a.codec === 'Opus'));
});

test('download plans', () => {
  const v = (id) => p.video.find((f) => f.id === id);
  const a = (id) => p.audio.find((f) => f.id === id);
  assert.deepStrictEqual(F.planDownload('MP4 · H.264', v('299'), 'M4A · AAC', a('140')), { videoId: '299', audioId: '140', merge: 'mp4', post: null });
  assert.deepStrictEqual(F.planDownload('remux:mkv', v('299'), 'M4A · AAC', a('140')), { videoId: '299', audioId: '140', merge: 'mkv', post: null });
  assert.deepStrictEqual(F.planDownload('remux:mkv', v('18'), '', null), { videoId: '18', audioId: null, merge: null, post: { type: 'remux', ext: 'mkv' } });
  assert.deepStrictEqual(F.planDownload('convert:avi', v('299'), 'M4A · AAC', a('140')), { videoId: '299', audioId: '140', merge: 'mkv', post: { type: 'convert', preset: 'To Avi', ext: 'avi' } });
  assert.deepStrictEqual(F.planDownload('convert:gif', v('299'), 'M4A · AAC', a('140')).audioId, null);
  assert.deepStrictEqual(F.planDownload('__none__', null, 'remux:aac', a('140')), { videoId: null, audioId: '140', merge: null, post: { type: 'remux', ext: 'aac' } });
  assert.deepStrictEqual(F.planDownload('__none__', null, 'convert:mp3', a('251')).post, { type: 'convert', preset: 'To Mp3', ext: 'mp3' });
});

test('MOV remux: H.264/H.265 MP4 streams with M4A audio, merged straight into .mov', () => {
  assert.ok(F.videoPool(p, 'remux:mov').every((f) => f.ext === 'mp4' && /H\.26[45]/.test(f.codec)));
  assert.ok(!F.videoPool(p, 'remux:mov').some((f) => f.codec === 'AV1')); // AV1 in MOV isn't widely playable
  const groups = F.audioGroups(p, 'remux:mov', false);
  assert.deepStrictEqual(groups.find((g) => g.group === 'Original').items.map((i) => i.value), ['M4A · AAC']);
  const v = p.video.find((f) => f.id === '299');
  const a = p.audio.find((f) => f.id === '140');
  assert.deepStrictEqual(F.planDownload('remux:mov', v, 'M4A · AAC', a), { videoId: '299', audioId: '140', merge: 'mov', post: null });
});

test('remux: any standard resolution / FPS, out-of-range ones re-encode from the closest stream', () => {
  const pool = F.videoPool(p, 'remux:mkv');
  const heights = F.remuxHeights(pool);
  assert.deepStrictEqual(heights.filter((h) => !h.oor).map((h) => h.height), [2160, 1080, 720, 360]);
  assert.ok(heights.find((h) => h.height === 1440).oor && heights.find((h) => h.height === 4320).oor);
  // 1440p: downscale from 2160p (smallest stream at or above); 480p from 720p
  assert.deepStrictEqual(F.sourceFor(pool, 1440, 60), { height: 2160, fps: 60 });
  assert.deepStrictEqual(F.sourceFor(pool, 480, 30), { height: 720, fps: 30 });
  // 4320p: nothing larger, so upscale from the largest
  assert.deepStrictEqual(F.sourceFor(pool, 4320, 60), { height: 2160, fps: 60 });
  // FPS at 1080p: 60 and 30 are real, 120 and 24 are out of range
  const fps = F.remuxFps(pool, 1080);
  assert.deepStrictEqual(fps.filter((f) => !f.oor).map((f) => f.fps), [60, 30]);
  assert.ok(fps.find((f) => f.fps === 120).oor && fps.find((f) => f.fps === 24).oor);
  // In range: no transform. Out of range: transform with the requested values.
  assert.strictEqual(F.remuxStreams(pool, 1080, 60).transform, null);
  const r = F.remuxStreams(pool, 1080, 24);
  assert.deepStrictEqual(r.transform, { height: 1080, fps: 24 });
  assert.ok(r.streams.every((s) => s.height === 1080 && s.fps === 30)); // 24 fps from the 30 fps stream
  const v = r.streams[0];
  const a = p.audio.find((f) => f.id === '140');
  assert.deepStrictEqual(F.planDownload('remux:mp4', v, 'M4A · AAC', a, r.transform),
    { videoId: v.id, audioId: '140', merge: 'mkv', post: { type: 'reencode', ext: 'mp4', height: 1080, fps: 24 } });
  assert.deepStrictEqual(F.techLine(v, a, { height: 1440, fps: 60 }), { resolution: '2560x1440', fps: '60 fps', bitrate: null });
});

test('convert: every format, any size / fps passed to the Converter preset', () => {
  const pool = F.videoPool(p, 'convert:mp4');
  assert.strictEqual(pool.length, p.video.length); // any source stream
  const { streams, transform } = F.remuxStreams(pool, 1440, 120);
  const a = p.audio.find((f) => f.id === '140');
  assert.deepStrictEqual(F.planDownload('convert:mp4', streams[0], 'M4A · AAC', a, transform).post,
    { type: 'convert', preset: 'To Mp4', ext: 'mp4', height: 1440, fps: 120 });
  // No size change: plain conversion with the preset
  const same = F.remuxStreams(pool, 1080, 60);
  assert.deepStrictEqual(F.planDownload('convert:webm', same.streams[0], 'M4A · AAC', a, same.transform).post,
    { type: 'convert', preset: 'To Webm', ext: 'webm' });
});

test('sample rates offered per output format', () => {
  assert.deepStrictEqual(F.ratesFor('mp3'), [48000, 44100, 32000, 22050]);
  assert.ok(F.ratesFor('flac').includes(192000) && F.ratesFor('aac').includes(96000) && !F.ratesFor('aac').includes(176400));
  const a = p.audio.find((f) => f.id === '251');
  assert.deepStrictEqual(F.planDownload('__none__', null, 'convert:flac', a, { sampleRate: 96000, sampleBits: 24 }).post,
    { type: 'convert', preset: 'To Flac', ext: 'flac', sampleBits: 24, sampleRate: 96000 });
});

test("SoundCloud: the artist's original file is listed and picked first", () => {
  const json = { duration: 200, formats: [
    { format_id: 'hls_mp3_1_0', ext: 'mp3', acodec: 'mp3', vcodec: 'none', abr: 128 },
    { format_id: 'hls_aac_160k', ext: 'm4a', acodec: 'mp4a.40.2', vcodec: 'none', abr: 160 },
    { format_id: 'download', ext: 'wav', filesize: 35280000, format_note: 'original' },
  ] };
  const p = F.parseFormats(json);
  const orig = p.audio.find((a) => a.id === 'download');
  assert.ok(orig && orig.original);
  assert.equal(orig.key, 'WAV · Original file');
  assert.equal(orig.codec, 'WAV');
  assert.equal(F.audioKeys(p)[0], orig.key);
  assert.equal(F.matchingAudioKey(p, null), orig.key);
  assert.equal(p.video.length, 0);
  // Without an original file, AAC 160k beats MP3 128k.
  const q = F.parseFormats({ ...json, formats: json.formats.slice(0, 2) });
  assert.match(F.matchingAudioKey(q, null), /AAC/);
});

test('highest quality possible: source and result', () => {
  const q = (audio) => ({ video: [], audio });
  const aac = { id: '140', codec: 'AAC', ext: 'm4a', kbps: 130, asr: 44100 };
  const opus = { id: '251', codec: 'Opus', ext: 'webm', kbps: 121, asr: 48000 };
  // The stream "OGG (remux)" uses: Opus, even next to a higher-bitrate AAC; else the best there is.
  assert.strictEqual(F.bestSource(q([aac, opus])).id, '251');
  assert.strictEqual(F.bestSource(q([{ ...aac, kbps: 256 }, opus])).id, '251');
  assert.strictEqual(F.bestSource(q([aac])).id, '140');
  // Result: FLAC 16-bit or MP3 320 at the source rate, at most 48 kHz; same format kept; MP3 kept for FLAC.
  const mp3 = { id: 'http_mp3_128', codec: 'MP3', ext: 'mp3', kbps: 128, asr: 44100 };
  assert.deepStrictEqual(F.bestOutcome(opus), { keep: false, ext: 'flac', lossless: true, bits: 16, rate: 48000 });
  assert.deepStrictEqual(F.bestOutcome(opus, 'mp3'), { keep: false, ext: 'mp3', lossless: false, kbps: 320, rate: 48000 });
  assert.strictEqual(F.bestOutcome({ codec: 'WAV', ext: 'wav', asr: 96000 }).rate, 48000);
  assert.ok(F.bestOutcome(mp3).keep);
  assert.ok(F.bestOutcome(mp3, 'mp3').keep);
  assert.ok(F.bestOutcome({ codec: 'FLAC', ext: 'flac', original: true }).keep);
  assert.deepStrictEqual(F.planDownload('__none__', null, 'best:mp3', opus).post, { type: 'best', ext: 'mp3' });
  assert.deepStrictEqual(F.planDownload('__none__', null, 'best:flac', opus), { videoId: null, audioId: '251', merge: null, post: { type: 'best', ext: 'flac' } });
});

test('simplePick: one click takes the streams you would have picked', () => {
  const v = (id, height, ext, vcodec, fps = 30, more = {}) => ({ format_id: id, ext, vcodec, acodec: 'none', height, width: height * 2, fps, vbr: 1000, filesize: height * 1000, ...more });
  const a = (id, ext, acodec, abr, more = {}) => ({ format_id: id, ext, vcodec: 'none', acodec, abr, filesize: 500, ...more });
  const p = F.parseFormats({ duration: 60, formats: [v('401', 2160, 'mp4', 'av01.0'), v('313', 2160, 'webm', 'vp9'), v('701', 2160, 'mp4', 'av01.0', 30, { dynamic_range: 'HDR10' }),
    v('137', 1080, 'mp4', 'avc1.64'), v('299', 1080, 'mp4', 'avc1.64', 60), v('303', 1080, 'webm', 'vp9', 60), v('136', 720, 'mp4', 'avc1.64'),
    a('140', 'm4a', 'mp4a.40.2', 129, { language: 'en', language_preference: 10 }), a('140-1', 'm4a', 'mp4a.40.2', 130, { language: 'es', language_preference: -1 }),
    a('140-drc', 'm4a', 'mp4a.40.2', 129, { language: 'en', language_preference: 10 }), a('251', 'webm', 'opus', 140, { language: 'en', language_preference: 10 })] });
  const ids = (max) => { const s = F.simplePick(p, max); return [s.v.id, s.a.id, s.merge, s.height]; };
  assert.deepEqual(ids(0), ['401', '140', 'mp4', 2160]);
  assert.deepEqual(ids(1080), ['299', '140', 'mp4', 1080]);
  assert.deepEqual(ids(720), ['136', '140', 'mp4', 720]);
  assert.deepEqual(ids(360), ['136', '140', 'mp4', 720], 'nothing that small: the smallest there is');
  assert.equal(F.simplePick(p, 720).size.bytes, 720500);
  const both = F.parseFormats({ formats: [{ format_id: 'x', ext: 'mp4', height: 480, vcodec: 'avc1', acodec: 'mp4a.40.2' }] });
  assert.deepEqual([F.simplePick(both).a, F.simplePick(both).merge], [null, null]);
  assert.equal(F.simplePick({ video: [], audio: [] }), null);
});
