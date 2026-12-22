'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const S = require('../lib/services/songid');

test('AudD answers', () => {
  assert.deepStrictEqual(S.parseAudd({ status: 'success', result: null }), { none: true });
  const r = S.parseAudd({ status: 'success', result: { artist: 'Imagine Dragons', title: 'Warriors', album: 'Warriors', release_date: '2014-09-18', song_link: 'https://lis.tn/x', spotify: { id: 'abc', external_ids: { isrc: 'USUM71414186' } } } });
  assert.strictEqual(r.song.title, 'Warriors');
  assert.strictEqual(r.song.year, '2014');
  assert.strictEqual(r.song.spotify, 'abc');
  assert.strictEqual(r.song.isrc, 'USUM71414186');
  assert.ok(S.parseAudd({ status: 'error', error: { error_code: 900, error_message: 'x' } }).badKey);
  assert.ok(S.parseAudd({ status: 'error', error: { error_code: 902 } }).limit);
});

test('ACRCloud answers and signature', () => {
  assert.deepStrictEqual(S.parseAcr({ status: { code: 1001, msg: 'No result' } }), { none: true });
  const r = S.parseAcr({ status: { code: 0 }, metadata: { music: [{ title: 'Song', artists: [{ name: 'A' }, { name: 'B' }], album: { name: 'Al' }, release_date: '2020-01-01', external_ids: { isrc: 'X' }, external_metadata: { youtube: { vid: 'dQw4w9WgXcQ' }, spotify: { track: { id: 'sp' } } } }] } });
  assert.strictEqual(r.song.artist, 'A, B');
  assert.strictEqual(r.song.youtube, 'dQw4w9WgXcQ');
  assert.strictEqual(r.song.spotify, 'sp');
  assert.ok(S.parseAcr({ status: { code: 3001 } }).badKey);
  assert.ok(S.parseAcr({ status: { code: 3003 } }).limit);
  const want = crypto.createHmac('sha1', 's').update('POST\n/v1/identify\nk\naudio\n1\n100').digest('base64');
  assert.strictEqual(S.acrSignature('k', 's', 100), want);
});

test('AudioTag answers', () => {
  assert.deepStrictEqual(S.parseAudioTag({ success: true, result: 'wait' }), { wait: true });
  assert.deepStrictEqual(S.parseAudioTag({ success: true, result: 'not found' }), { none: true });
  const r = S.parseAudioTag({ success: true, result: 'found', data: [{ tracks: [['Low', 'Art', 'Alb', 1999]], confidence: 10 }, { tracks: [['Hi', 'Art2', 'Alb2', 2001]], confidence: 321 }] });
  assert.strictEqual(r.song.title, 'Hi');
  assert.strictEqual(r.song.year, '2001');
  assert.ok(S.parseAudioTag({ success: false, error: 'api key expired' }).badKey);
  assert.ok(S.parseAudioTag({ success: false, error: 'credit balance exhausted' }).limit);
});

test('identify sends the clip and polls AudioTag', async () => {
  const calls = [];
  let n = 0;
  const fetch = async (url, o) => {
    calls.push({ url, body: o.body.toString('latin1') });
    const j = calls.length === 1 ? { success: true, token: 't1', job_status: 'wait' } : (++n < 2 ? { success: true, result: 'wait' } : { success: true, result: 'found', data: [{ tracks: [['T', 'A', 'B', 2000]], confidence: 99 }] });
    return { json: async () => j };
  };
  const r = await S.identify({ svc: 'audiotag', key: 'k', wav: Buffer.from('RIFFxxxx'), fetch });
  assert.strictEqual(r.song.title, 'T');
  assert.match(calls[0].body, /name="action"\r\n\r\nidentify/);
  assert.match(calls[0].body, /filename="clip.wav"/);
  assert.match(calls[1].body, /name="token"\r\n\r\nt1/);
  assert.ok((await S.identify({ svc: 'audd', key: '', wav: Buffer.alloc(4), fetch })).badKey);
});
