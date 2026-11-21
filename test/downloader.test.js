// Unit tests for the Downloader card metadata (run: npm test)
const test = require('node:test');
const assert = require('node:assert');
const { buildInfo, thumbnailOptions, youtubeId, compactNumber, formatDuration, formatDate, formatBitrate } = require('../downloader/info');

// Shape of `yt-dlp -J` for a YouTube video with separate video + audio streams
const sample = {
  id: 'dQw4w9WgXcQ', extractor_key: 'Youtube', title: 'Example video', uploader: 'Example Channel',
  uploader_url: 'https://www.youtube.com/@example', duration: 213, view_count: 1650000000, like_count: 18400000,
  upload_date: '20091025', width: 1920, height: 1080, fps: 25,
  requested_formats: [{ vcodec: 'avc1', width: 1920, height: 1080, fps: 25, tbr: 2150.5 }, { vcodec: 'none', tbr: 129.5 }],
  thumbnail: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/maxresdefault.jpg',
  webpage_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', webpage_url_domain: 'youtube.com',
};

test('formatters', () => {
  assert.strictEqual(compactNumber(1650000000), '1.6B');
  assert.strictEqual(compactNumber(18400000), '18M');
  assert.strictEqual(compactNumber(1234), '1.2K');
  assert.strictEqual(compactNumber(999), '999');
  assert.strictEqual(formatDuration(213), '3:33');
  assert.strictEqual(formatDuration(3725), '1:02:05');
  assert.strictEqual(formatDate({ upload_date: '20261117' }), 'Nov 17, 2026');
  assert.strictEqual(formatDate({ timestamp: Date.UTC(2024, 0, 5) / 1000 }), 'Jan 05, 2024');
  assert.strictEqual(formatBitrate(2280), '2.3 Mbps');
  assert.strictEqual(formatBitrate(320), '320 kbps');
});

test('YouTube card with Return YouTube Dislike votes', () => {
  assert.strictEqual(youtubeId(sample), 'dQw4w9WgXcQ');
  const info = buildInfo(sample, { likes: 18000000, dislikes: 412000, viewCount: 1600000000 });
  assert.strictEqual(info.title, 'Example video');
  assert.strictEqual(info.uploader, 'Example Channel');
  assert.strictEqual(info.duration, '3:33');
  assert.strictEqual(info.views, '1.6B'); // yt-dlp's count wins over RYD's
  assert.strictEqual(info.likes, '18M');
  assert.strictEqual(info.dislikes, '412K');
  assert.ok(info.dislikesFromRyd);
  assert.strictEqual(info.date, 'Oct 25, 2009');
  assert.strictEqual(info.resolution, '1920x1080');
  assert.strictEqual(info.fps, '25 fps');
  assert.strictEqual(info.bitrate, '2.3 Mbps'); // video + audio parts
  assert.strictEqual(info.domain, 'youtube.com');
});

test('Non-YouTube site without votes leaves dislikes empty', () => {
  const vimeo = { id: '123', extractor_key: 'Vimeo', title: 'Clip', duration: 65, webpage_url: 'https://vimeo.com/123', tbr: 800 };
  assert.strictEqual(youtubeId(vimeo), null);
  const info = buildInfo(vimeo);
  assert.strictEqual(info.dislikes, null);
  assert.strictEqual(info.domain, 'vimeo.com');
  assert.strictEqual(info.bitrate, '800 kbps');
  assert.strictEqual(info.resolution, null);
});

test('Thumbnail download options: unique sizes, largest first, JPG before WebP', () => {
  const opts = thumbnailOptions({
    thumbnails: [
      { url: 'https://i.ytimg.com/vi/x/default.jpg', width: 120, height: 90 },
      { url: 'https://i.ytimg.com/vi_webp/x/maxresdefault.webp', width: 1280, height: 720, preference: 1 },
      { url: 'https://i.ytimg.com/vi/x/maxresdefault.jpg', width: 1280, height: 720 },
      { url: 'https://i.ytimg.com/vi/x/maxresdefault.jpg?dup=1', width: 1280, height: 720 },
      { url: 'https://i.ytimg.com/vi/x/hqdefault.jpg', resolution: '480x360' },
      { url: 'http://insecure.example/x.jpg', width: 4000, height: 3000 },
      { url: 'https://i.ytimg.com/vi/x/nosize.jpg' },
    ],
  });
  assert.deepStrictEqual(opts.map((o) => `${o.label} ${o.ext}`), ['1280x720 jpg', '1280x720 webp', '480x360 jpg', '120x90 jpg']);
  assert.deepStrictEqual(thumbnailOptions({ thumbnail: 'https://cdn.example/t.jpg' }).map((o) => o.label), ['Original']);
});
