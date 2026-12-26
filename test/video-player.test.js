// The Video section's playback plans (video-player.js).
const test = require('node:test');
const assert = require('node:assert');
const V = require('../lib/video/video-player.js');

const probe = (format, file, video, audio = [{ codec_type: 'audio', codec_name: 'aac' }], extra = {}) => V.probeInfo({
  format: { format_name: format, duration: '600', size: '1000' },
  streams: [...(video ? [{ codec_type: 'video', ...video }] : []), ...audio, ...(extra.streams || [])],
  chapters: extra.chapters || [],
}, file);

test('reads a file: picture, sound tracks, subtitles, chapters', () => {
  const i = probe('matroska,webm', 'a.mkv', { codec_name: 'h264', profile: 'High', level: 41, pix_fmt: 'yuv420p', width: 1920, height: 1080, avg_frame_rate: '24000/1001' },
    [{ codec_type: 'audio', codec_name: 'ac3', channels: 6, tags: { language: 'jpn', title: 'Main' }, disposition: { default: 1 } }, { codec_type: 'audio', codec_name: 'aac', channels: 2, tags: { language: 'eng' } }],
    { streams: [{ codec_type: 'subtitle', codec_name: 'subrip', tags: { language: 'eng' }, disposition: { default: 1 } }, { codec_type: 'subtitle', codec_name: 'hdmv_pgs_subtitle' }, { codec_type: 'video', codec_name: 'mjpeg', disposition: { attached_pic: 1 } }],
      chapters: [{ start_time: '0', end_time: '90', tags: { title: 'Intro' } }, { start_time: '90', end_time: '600', tags: { title: 'Main' } }] });
  assert.strictEqual(i.video.codec, 'h264');
  assert.ok(Math.abs(i.video.fps - 23.976) < 0.01);
  assert.deepStrictEqual(i.audio.map((a) => [a.codec, a.lang, a.def]), [['ac3', 'Japanese', true], ['aac', 'English', false]]);
  assert.deepStrictEqual(i.subs.map((s) => [s.codec, s.picture]), [['subrip', false], ['hdmv_pgs_subtitle', true]]);
  assert.deepStrictEqual(i.chapters.map((c) => c.title), ['Intro', 'Main']);
  assert.strictEqual(i.duration, 600);
});

test('how it plays: as it is, repacked, or converted', () => {
  const h264 = { codec_name: 'h264', profile: 'High', pix_fmt: 'yuv420p' };
  assert.deepStrictEqual(V.plan(probe('mov,mp4,m4a,3gp,3g2,mj2', 'a.mp4', h264)), { mode: 'direct' });
  assert.deepStrictEqual(V.plan(probe('matroska,webm', 'a.webm', { codec_name: 'vp9', pix_fmt: 'yuv420p' }, [{ codec_type: 'audio', codec_name: 'opus' }])), { mode: 'direct' });
  // MKV: repacked (the picture as it is)
  assert.deepStrictEqual(V.plan(probe('matroska,webm', 'a.mkv', h264)), { mode: 'remux', audio: 'copy' });
  // AC3 / DTS sound: repacked with AAC
  assert.deepStrictEqual(V.plan(probe('mov,mp4,m4a,3gp,3g2,mj2', 'a.mp4', h264, [{ codec_type: 'audio', codec_name: 'ac3' }])), { mode: 'remux', audio: 'aac' });
  // another sound track (not the first): repacked; MP3 into a stream: AAC
  const two = probe('mov,mp4,m4a,3gp,3g2,mj2', 'a.mp4', h264, [{ codec_type: 'audio', codec_name: 'aac' }, { codec_type: 'audio', codec_name: 'mp3' }]);
  assert.deepStrictEqual(V.plan(two, 1), { mode: 'remux', audio: 'aac' });
  // H.265: converted, unless this computer's player shows it
  const hevc = probe('mov,mp4,m4a,3gp,3g2,mj2', 'a.mp4', { codec_name: 'hevc', pix_fmt: 'yuv420p' });
  assert.strictEqual(V.plan(hevc).mode, 'transcode');
  assert.strictEqual(V.plan(hevc, 0, { hevc: true }).mode, 'direct');
  // 10-bit / 4:4:4 H.264, MPEG-2, WMV: converted
  assert.strictEqual(V.plan(probe('matroska,webm', 'a.mkv', { codec_name: 'h264', profile: 'High 10', pix_fmt: 'yuv420p10le' })).mode, 'transcode');
  assert.strictEqual(V.plan(probe('mpeg', 'a.mpg', { codec_name: 'mpeg2video', pix_fmt: 'yuv420p' })).mode, 'transcode');
  // sound only
  assert.deepStrictEqual(V.plan(probe('matroska,webm', 'a.mka', null, [{ codec_type: 'audio', codec_name: 'flac' }])), { mode: 'remux', audio: 'copy' });
});

test('each stream: the picture or the sound, from where, as fragmented MP4', () => {
  const i = probe('matroska,webm', 'in.mkv', { codec_name: 'hevc', pix_fmt: 'yuv420p', height: 2160, sample_aspect_ratio: '1:1' }, [{ codec_type: 'audio', codec_name: 'ac3' }, { codec_type: 'audio', codec_name: 'eac3' }]);
  const tv = V.trackArgs('in.mkv', { mode: 'transcode', audio: 'aac' }, 'v', 42.5, 1, i).join(' ');
  assert.ok(tv.includes('-ss 42.500 -i in.mkv -map 0:v:0 -an'));
  assert.ok(tv.includes('-c:v libx264') && tv.includes('-bf 0') && tv.includes('scale=-2:1080'));
  assert.ok(tv.endsWith('-movflags frag_keyframe+empty_moov+default_base_moof -frag_duration 1000000 -f mp4 pipe:1'));
  const rv = V.trackArgs('in.mkv', { mode: 'remux', audio: 'aac' }, 'v', 0, 0, i).join(' ');
  assert.ok(rv.includes('-c:v copy -bsf:v hevc_metadata=sample_aspect_ratio=1/1') && !rv.includes('-ss'));
  const ra = V.trackArgs('in.mkv', { mode: 'remux', audio: 'aac' }, 'a', 10, 1, i).join(' ');
  assert.ok(ra.includes('-ss 10.000 -i in.mkv -map 0:a:1 -vn'));
  assert.ok(ra.includes('-c:a aac') && ra.includes('-af aresample=async=1:first_pts=0'));
  assert.ok(V.trackArgs('in.mkv', { mode: 'remux', audio: 'copy' }, 'a', 0, 0, i).join(' ').includes('-c:a copy'));
});

test('each stream\'s type for the player', () => {
  const i = probe('matroska,webm', 'a.mkv', { codec_name: 'h264', profile: 'Main', level: 31, pix_fmt: 'yuv420p' }, [{ codec_type: 'audio', codec_name: 'ac3' }]);
  assert.deepStrictEqual(V.trackMimes(i, { mode: 'remux', audio: 'aac' }), { v: 'video/mp4; codecs="avc1.4D401F"', a: 'audio/mp4; codecs="mp4a.40.2"' });
  assert.strictEqual(V.trackMimes(i, { mode: 'transcode', audio: 'aac' }).v, 'video/mp4; codecs="avc1.640033"');
  const o = probe('matroska,webm', 'a.mkv', { codec_name: 'vp9', pix_fmt: 'yuv420p10le' }, [{ codec_type: 'audio', codec_name: 'opus' }]);
  assert.deepStrictEqual(V.trackMimes(o, { mode: 'remux', audio: 'copy' }), { v: 'video/mp4; codecs="vp09.02.40.10"', a: 'audio/mp4; codecs="opus"' });
});

test('where the picture and the sound start, and where each is put', async () => {
  const i = probe('matroska,webm', 'a.mkv', { codec_name: 'hevc', pix_fmt: 'yuv420p10le' }, [{ codec_type: 'audio', codec_name: 'eac3' }]);
  const run = { keyframe: async () => 931.472, delay: async () => 0.083 };
  // repacked, seek to 938.05: the picture from 938.05 (it starts at the keyframe 931.472, 0.083 late),
  // the sound from the keyframe (its AAC lead-in placed before it)
  const r = await V.planStreams(i, { mode: 'remux', audio: 'aac' }, 938.05, 0, run);
  assert.deepStrictEqual(r.tracks.map((t) => [t.kind, t.ss, +t.offset.toFixed(4)]), [['v', 938.05, 931.389], ['a', 931.472, +(931.472 - V.AAC_PRIMING).toFixed(4)]]);
  // no keyframe answer: as asked
  const n = await V.planStreams(i, { mode: 'remux', audio: 'aac' }, 20, 0, { keyframe: async () => null, delay: async () => 0 });
  assert.deepStrictEqual(n.tracks.map((t) => [t.kind, t.ss, t.offset > 19.9]), [['v', 20, true], ['a', 20, true]]);
  // converted: both from where asked
  const c = await V.planStreams(i, { mode: 'transcode', audio: 'aac' }, 50, 0, run);
  assert.deepStrictEqual(c.tracks.map((t) => [t.kind, t.ss]), [['v', 50], ['a', 50]]);
  assert.strictEqual(c.tracks[0].offset, 50);
  // sound only
  const s = await V.planStreams(probe('matroska,webm', 'a.mka', null, [{ codec_type: 'audio', codec_name: 'flac' }]), { mode: 'remux', audio: 'copy' }, 5, 0, run);
  assert.deepStrictEqual(s.tracks.map((t) => [t.kind, t.ss, t.offset]), [['a', 5, 5]]);
});

test('keyframe at or before a time; subtitles; previews; clock', () => {
  assert.strictEqual(V.keyframeAt('30.000000,K__\n30.041667,___\n', 31.3), 30);
  assert.strictEqual(V.keyframeAt('', 31.3), 31.3);
  assert.strictEqual(V.keyframeAt('32.0,K__', 31.3), 31.3); // (never after)
  const cues = V.parseVtt('WEBVTT\n\n00:00:01.000 --> 00:00:04.000\nHello <i>there</i> {\\an8}<font color="red">x</font>\n\n1:02:03.500 --> 1:02:05.000 line:90%\nTwo\nrows\n\n00:00:09.000 --> 00:00:08.000\nbackwards\n');
  assert.deepStrictEqual(cues, [{ start: 1, end: 4, text: 'Hello <i>there</i> x' }, { start: 3723.5, end: 3725, text: 'Two\nrows' }]);
  assert.strictEqual(V.thumbTimes(30).length, 12);
  assert.strictEqual(V.thumbTimes(7200).length, 120);
  assert.strictEqual(V.clock(3723.9), '1:02:03');
  assert.strictEqual(V.clock(65), '1:05');
});


test('where ffmpeg starts a copied picture (framecrc)', () => {
  const t = '#software: Lavf\n#tb 0: 1/1000\n#media_type 0: video\n#codec_id 0: hevc\n#dimensions 0: 1424x1080\n#sar 0: 1/1\n#stream#, dts,        pts, duration,     size, hash\n0,      62146,      62229,       42,   123456, 0123abcd\n';
  assert.strictEqual(V.keyframeOf(t), 62.229);
  assert.strictEqual(V.keyframeOf(''), null);
  const k = V.keyframeArgs('a.mkv', 66.65).join(' ');
  assert.ok(k.includes('-copyts -start_at_zero -ss 66.650 -i a.mkv -map 0:v:0 -c copy -frames:v 1 -f framecrc -'));
});


test('the picture keeps the shape its container says', () => {
  const i = probe('matroska,webm', 'a.mkv', { codec_name: 'h264', pix_fmt: 'yuv420p', sample_aspect_ratio: '4:3' });
  assert.strictEqual(i.video.sar, '4:3');
  assert.ok(V.trackArgs('a.mkv', { mode: 'remux', audio: 'aac' }, 'v', 0, 0, i).join(' ').includes('-bsf:v h264_metadata=sample_aspect_ratio=4/3'));
  assert.strictEqual(V.firstPts('0.083000\n0.29\n'), 0.083);
});

test('moving pictures: a still is not a music video, a moving one is', () => {
  const px = 32 * 18;
  const frames = (k, f) => { const b = Buffer.alloc(px * k); for (let i = 0; i < k; i++) for (let j = 0; j < px; j++) b[i * px + j] = f(i, j); return b; };
  assert.strictEqual(V.motionOf(frames(6, () => 80)).verdict, false);
  assert.strictEqual(V.motionOf(frames(6, (i, j) => 80 + ((i + j) % 2))).verdict, false); // encoder noise
  assert.strictEqual(V.motionOf(frames(6, (i, j) => (i * 37 + j * 3) % 256)).verdict, true);
  assert.strictEqual(V.motionOf(frames(2, (i) => i * 50)).verdict, null); // one pair: too few to tell
  assert.strictEqual(V.motionOf(Buffer.alloc(0)).verdict, null);
  assert.ok(V.motionArgs('a.mp4').includes('nokey'));
  assert.ok(!V.motionArgs('a.mp4', true).includes('nokey'));
});

test('subtitles: right-to-left marks around English lines are dropped (their ? . - were flipped)', () => {
  const vtt = 'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\n\u202B- Aren\'t you Patrick Star?\u202C\n\n00:00:03.000 --> 00:00:04.000\n\u200F\u05E9\u05DC\u05D5\u05DD?\n';
  const c = V.parseVtt(vtt);
  assert.strictEqual(c[0].text, "- Aren't you Patrick Star?");
  assert.strictEqual(c[1].text, '\u200F\u05E9\u05DC\u05D5\u05DD?'); // (Hebrew keeps its marks)
});

test('episodes: read from file and folder names', () => {
  const e = (f) => V.episodeOf(f);
  const sb = e('F:\\Videos\\Spongebob\\SpongeBob SquarePants (1999) S02 (1080p AMZN WEB-DL x265)\\SpongeBob SquarePants (1999) - S02E07-E08 - Mermaid Man & Barnacle Boy III & Squirrel Jokes (1080p AMZN WEB-DL x265 RCVR).mkv');
  assert.deepStrictEqual([sb.show, sb.season, sb.ep, sb.ep2, sb.title], ['SpongeBob SquarePants', 2, 7, 8, 'Mermaid Man & Barnacle Boy III & Squirrel Jokes']);
  const s5 = e('F:\\x\\SpongeBob SquarePants (1999) S05E09 The Krusty Sponge (1080p AMZN Webrip x265 10bit EAC3 2.0 - Frys) [TAoE].mkv');
  assert.strictEqual(s5.key, sb.key);
  assert.strictEqual(s5.title, 'The Krusty Sponge');
  assert.deepStrictEqual(Object.values(e('D:/TV/The.Office.US.S03E12.Traveling.Salesmen.720p.WEB-DL.mkv')).slice(0, 5), ['The Office US', 'the office us', 3, 12, null]);
  assert.strictEqual(e('D:/TV/Friends/Season 2/Friends 2x07 The One Where Ross Finds Out.avi').title, 'The One Where Ross Finds Out');
  assert.deepStrictEqual([e('D:/A/[SubsPlease] Frieren - 07 (1080p) [AB12].mkv').show, e('D:/A/[SubsPlease] Frieren - 07 (1080p) [AB12].mkv').ep], ['Frieren', 7]);
  const lost = e('D:/TV/Lost/Season 01/Episode 05.mp4');
  assert.deepStrictEqual([lost.show, lost.season, lost.ep], ['Lost', 1, 5]);
  assert.strictEqual(e('D:/TV/Lost/Season 01/S01E06.mp4').show, 'Lost');
  assert.strictEqual(e('D:/Movies/Inception (2010) 1080p BluRay.mkv'), null);
  assert.strictEqual(e('D:/Movies/Blade Runner 2049 (2017).mkv'), null);
  assert.strictEqual(V.epLabel(sb), 'S02E07-E08');
});
test('shows: grouped into seasons in order; the rest kept apart', () => {
  const f = (file) => ({ file, name: file.split('/').pop() });
  const g = V.groupShows([f('/t/Show.S01E10.mkv'), f('/t/Show.S01E02.mkv'), f('/t/Show.S02E01.mkv'), f('/m/Movie (2010).mkv'), f('/t/Other.S01E01.mkv')]);
  assert.strictEqual(g.shows.length, 1);
  assert.deepStrictEqual(g.shows[0].seasons.map((s) => [s.n, s.eps.map((x) => x.ep)]), [[1, [2, 10]], [2, [1]]]);
  assert.deepStrictEqual(g.rest.map((x) => x.name).sort(), ['Movie (2010).mkv', 'Other.S01E01.mkv']);
  assert.deepStrictEqual(V.watchOrder(['/a/ep 10.mkv', '/a/ep 2.mkv', '/a/S01E03.mkv']).map((x) => x.split('/').pop()), ['ep 2.mkv', 'S01E03.mkv', 'ep 10.mkv']);
});
test('watch order: plain names by their numbers', () => {
  assert.deepStrictEqual(V.watchOrder(['/a/part 10.mp4', '/a/part 2.mp4', '/a/part 1.mp4']).map((x) => x.split('/').pop()), ['part 1.mp4', 'part 2.mp4', 'part 10.mp4']);
});
test('a song in a lossless format is passed on as FLAC; one channel stays one', () => {
  const V = require('../lib/video/video-player');
  const info = (codec, ch, rate, pic) => V.probeInfo({ format: { format_name: 'mov,mp4,m4a' }, streams: [...(pic ? [{ codec_type: 'video', codec_name: 'h264', pix_fmt: 'yuv420p', width: 10, height: 10 }] : []), { codec_type: 'audio', codec_name: codec, channels: ch, sample_rate: rate }] }, 'x.m4a');
  const alac = info('alac', 2, '192000'), p = V.plan(alac, 0);
  assert.deepStrictEqual(p, { mode: 'remux', audio: 'flac' });
  assert.strictEqual(V.trackMimes(alac, p, 0).a, 'audio/mp4; codecs="flac"');
  const args = V.trackArgs('x.m4a', p, 'a', 0, 0, alac).join(' ');
  assert.match(args, /-c:a flac .*-ac 2 -ar 96000/);
  assert.strictEqual(V.plan(info('wmav2', 2, '44100'), 0).audio, 'aac');
  assert.strictEqual(V.plan(info('pcm_s16le', 2, '48000', true), 0).audio, 'aac'); // (a video's sound: as before)
  assert.match(V.trackArgs('x', { mode: 'remux', audio: 'aac' }, 'a', 0, 0, info('wmav2', 1, '44100')).join(' '), /-c:a aac .*-ac 1 /);
});
