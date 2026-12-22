// The interface demo's tag reader (demo/demo-tags.js), on small files made here.
const test = require('node:test');
const assert = require('node:assert');
const { read } = require('../demo/demo-tags.js');

const u32 = (n) => Buffer.from([n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255]);
const le32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const pic = Buffer.from([0x89, 0x50, 0x4E, 0x47, 1, 2, 3]);

test('demo tags: MP3 with ID3v2.3 (accents, cover, genre number) and a steady bitrate', async () => {
  const frame = (id, body) => Buffer.concat([Buffer.from(id), u32(body.length), Buffer.from([0, 0]), body]);
  const utf16 = (s) => Buffer.concat([Buffer.from([1, 0xFF, 0xFE]), Buffer.from(s, 'utf16le')]);
  const frames = Buffer.concat([frame('TIT2', utf16('Tïtle')), frame('TPE1', Buffer.from('\0Someone', 'latin1')), frame('TRCK', Buffer.from('\0003/9', 'latin1')), frame('TYER', Buffer.from('\0002019', 'latin1')), frame('TCON', Buffer.from('\0(26)', 'latin1')),
    frame('APIC', Buffer.concat([Buffer.from('\0image/png\0\x03\0', 'latin1'), pic]))]);
  const n = frames.length, tag = Buffer.concat([Buffer.from([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, n >> 7, n & 127]), frames]);
  const mp3 = Buffer.alloc(417 * 100); // 100 frames of 128 kbps, 44.1 kHz (417 bytes each)
  for (let i = 0; i < 100; i++) Buffer.from([0xFF, 0xFB, 0x90, 0x00]).copy(mp3, i * 417);
  const t = await read(new Blob([tag, mp3]));
  assert.deepStrictEqual([t.title, t.artist, t.track, t.year, t.genre, t.codec, t.rate, t.kbps], ['Tïtle', 'Someone', 3, 2019, 'Ambient', 'MP3', 44100, 128]);
  assert.ok(Math.abs(t.duration - 2.606) < 0.01, String(t.duration));
  assert.deepStrictEqual([t.cover.type, Buffer.from(await t.cover.arrayBuffer())], ['image/png', pic]);
});

test('demo tags: FLAC: its length, its comments and its cover', async () => {
  const info = Buffer.alloc(34), rate = 48000, samples = 96000;
  info[10] = rate >> 12; info[11] = (rate >> 4) & 255; info[12] = ((rate & 15) << 4) | (1 << 1); info[13] = 15 << 4; info.writeUInt32BE(samples, 14);
  const c = ['TITLE=Song', 'ARTIST=Band', 'ALBUM=Record', 'TRACKNUMBER=07', 'DATE=2020-05-01'].map((s) => Buffer.concat([le32(Buffer.byteLength(s)), Buffer.from(s)]));
  const tags = Buffer.concat([le32(0), le32(c.length), ...c]);
  const p = Buffer.concat([u32(3), u32(9), Buffer.from('image/png'), u32(0), Buffer.alloc(16), u32(pic.length), pic]);
  const block = (k, b, last) => Buffer.concat([Buffer.from([k | (last ? 128 : 0), b.length >> 16, (b.length >> 8) & 255, b.length & 255]), b]);
  const t = await read(new Blob([Buffer.from('fLaC'), block(0, info), block(4, tags), block(6, p, true)]));
  assert.deepStrictEqual([t.title, t.artist, t.album, t.track, t.year, t.duration, t.rate, t.bits, t.channels, t.cover.size], ['Song', 'Band', 'Record', 7, 2020, 2, 48000, 16, 2, pic.length]);
});

test('demo tags: files that are cut off, empty or something else give nothing, without stopping', async () => {
  for (const b of [[], [1, 2, 3], Buffer.from('ID3\x03\0\0\x7f\x7f\x7f\x7f', 'latin1'), Buffer.from('fLaC\0\0'), Buffer.from('OggS'), Buffer.from('\0\0\0\x08ftypM4A '), Buffer.from('RIFF\0\0\0\0WAVE'), Buffer.alloc(9000, 255)]) {
    const t = await read(new Blob([Uint8Array.from(b)]));
    assert.deepStrictEqual([t.title, t.cover], ['', null]);
  }
});
