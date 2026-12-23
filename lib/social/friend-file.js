// Pictures and clips sent to a friend (main.js, friends' chat). They go through your Nabbits' channel in Discord,
// which other Nabbits can read too, so each file is locked for the one friend it's for:
//   you → fileask { mid, n, s, pub }   what it is, and a key made for this file only
//   them → filego { mid, pub }         their own one-off key (or fileno { mid, why })
//   you → file { mid, at, text } + file.bin, which only the two keys together open
// Nothing is kept of the keys afterwards. What arrives is looked at itself: only pictures and videos are taken,
// whatever its name says, and it's saved under a name of Nabbit's own.
'use strict';
const crypto = require('crypto');

const LIMIT = 10 * 1000 * 1000; // (Discord takes 10 MB from a bot)
const EXTRA = 28; // iv + tag

function newKey() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('x25519');
  return { pub: publicKey.export({ format: 'jwk' }).x, key: privateKey };
}
const isPub = (x) => typeof x === 'string' && /^[\w-]{43}$/.test(x);
function secret(mine, theirs, mid) {
  if (!isPub(theirs)) throw new Error('Not a key');
  const s = crypto.diffieHellman({ privateKey: mine.key, publicKey: crypto.createPublicKey({ format: 'jwk', key: { kty: 'OKP', crv: 'X25519', x: theirs } }) });
  // (both public keys are part of it, in the same order on both sides)
  return Buffer.from(crypto.hkdfSync('sha256', s, Buffer.from([mine.pub, theirs].sort().join('.')), `nabbit file ${mid}`, 32));
}
function lock(data, mine, theirs, mid) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', secret(mine, theirs, mid), iv);
  const body = Buffer.concat([c.update(data), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]);
}
function unlock(buf, mine, theirs, mid) { // throws if it was changed on the way, or isn't for you
  if (buf.length <= EXTRA) throw new Error('Too short');
  const d = crypto.createDecipheriv('aes-256-gcm', secret(mine, theirs, mid), buf.subarray(0, 12));
  d.setAuthTag(buf.subarray(12, 28));
  return Buffer.concat([d.update(buf.subarray(28)), d.final()]);
}

/** What a file really is, from its first bytes → { ext, kind: 'image' | 'video' } or null. */
function sniff(b) {
  if (!b || b.length < 16) return null;
  const at = (i, n) => b.toString('latin1', i, i + n);
  if (b.readUInt32BE(0) === 0x89504e47) return { ext: 'png', kind: 'image' };
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: 'jpg', kind: 'image' };
  if (at(0, 4) === 'RIFF' && at(8, 4) === 'WEBP') return { ext: 'webp', kind: 'image' };
  if (/^GIF8[79]a$/.test(at(0, 6))) return { ext: 'gif', kind: 'image' };
  if (at(4, 4) === 'ftyp') return /^(avif|avis|heic|heix|mif1)$/.test(at(8, 4)) ? null : { ext: 'mp4', kind: 'video' };
  if (b.readUInt32BE(0) === 0x1a45dfa3 && b.subarray(0, 64).includes('webm')) return { ext: 'webm', kind: 'video' };
  return null;
}
/** A name to show and to save as: no folders, nothing Windows minds, with the ending it really has. */
function nameOf(n, ext) {
  const stem = String(n || '').split(/[\\/]/).pop().replace(/[\x00-\x1f<>:"|?*\u200e\u200f\u202a-\u202e\u2066-\u2069]+/g, ' ').replace(/\.[a-z0-9]{1,5}$/i, '').replace(/\s+/g, ' ').replace(/[. ]+$/, '').trim().slice(0, 80);
  return `${!stem || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(stem) ? 'From a friend' : stem}.${ext}`;
}

module.exports = { LIMIT, EXTRA, newKey, isPub, lock, unlock, sniff, nameOf };
