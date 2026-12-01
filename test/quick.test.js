const test = require('node:test');
const assert = require('node:assert');
const Q = require('../downloader/quick');

test('quick download options and choices', () => {
  const o = Q.options();
  assert.equal(o.music.formats[0].value, 'best:flac'); // Highest quality possible first (and the default)
  assert.deepEqual(o.music.rates.mp3, [48000, 44100, 32000, 22050]);
  assert.equal(o.video.containers[0].value, 'mp4');

  assert.deepEqual(Q.normalize('video', { quality: '1080', container: 'webm' }), { quality: '1080', container: 'webm' });
  assert.deepEqual(Q.normalize('video', { quality: '999', container: 'exe' }), { quality: 'best', container: 'mp4' });
  assert.deepEqual(Q.normalize('music', { format: 'convert:mp3', kbps: 320, sampleRate: 96000, package: 'zip' }),
    { format: 'convert:mp3', audioKbps: 320, sampleBits: null, sampleRate: null, package: 'zip' }); // MP3 tops out at 48 kHz
  assert.deepEqual(Q.normalize('music', { format: 'convert:flac', bits: 24, sampleRate: 96000 }),
    { format: 'convert:flac', audioKbps: null, sampleBits: 24, sampleRate: 96000, package: 'folder' });
  assert.equal(Q.normalize('music', { format: 'evil' }).format, 'best:flac');
});

test('quick download → yt-dlp choices', () => {
  assert.deepEqual(Q.videoArgs({ quality: '720', container: 'mp4' }), { selector: 'bv*+ba/b', sort: 'res:720,vcodec:h264,ext:mp4:m4a', container: 'mp4' });
  assert.deepEqual(Q.videoArgs({ quality: 'best', container: 'mkv' }), { selector: 'bv*+ba/b', sort: null, container: 'mkv' });
  const t = Q.trackJob('https://soundcloud.com/a/b', Q.normalize('music', { format: 'convert:wav', bits: 24 }));
  assert.equal(t.selector, 'download/ba/b');
  assert.deepEqual(t.post, { type: 'convert', preset: 'To Wav', ext: 'wav', audioKbps: null, sampleBits: 24, sampleRate: null });
  // SoundCloud: "Highest quality possible" falls back to the best original.
  assert.equal(Q.trackJob('https://soundcloud.com/a/b', Q.normalize('music', {})).post, null);
  const best = Q.trackJob('https://music.youtube.com/watch?v=x', Q.normalize('music', {}));
  assert.equal(best.selector, 'ba[acodec=opus]/ba[acodec=vorbis]/ba');
  assert.deepEqual([best.post.type, best.post.ext], ['best', 'flac']);
  const bm = Q.trackJob('https://youtu.be/x', Q.normalize('music', { format: 'best:mp3' })).post;
  assert.deepEqual([bm.type, bm.ext], ['best', 'mp3']);
  assert.equal(Q.trackJob('https://soundcloud.com/a/b', Q.normalize('music', { format: 'best:mp3' })).post.ext, 'mp3'); // elsewhere: plain MP3 convert
  assert.equal(Q.trackJob('u', Q.normalize('music', { format: 'orig:best' })).post, null);
});
