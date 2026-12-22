'use strict';
const test = require('node:test');
const assert = require('node:assert');
const T = require('../lib/player/takeout');

test('Takeout CSV: quotes, commas and line breaks inside fields', () => {
  assert.deepStrictEqual(T.csv('a,"b,c","d ""e"""\r\n1,"two\nlines",3'), [['a', 'b,c', 'd "e"'], ['1', 'two\nlines', '3']]);
});

test('Takeout playlists: the new layout (named by its file) and the old one (named inside)', () => {
  const now = T.playlistCsv('Video ID,Playlist Video Creation Timestamp\naaaaaaaaaaa,2024-01-01T00:00:00+00:00\nbbbbbbbbbbb,2024-01-02T00:00:00+00:00\naaaaaaaaaaa,x\n', 'C:/T/playlists/Road trip-videos.csv');
  assert.deepStrictEqual(now, { name: 'Road trip', ids: ['aaaaaaaaaaa', 'bbbbbbbbbbb'] });
  const old = T.playlistCsv('Playlist ID,Channel ID,Time Created,Time Updated,Title,Description,Visibility\nPL1,UC1,t,t,Gym Mix,,Private\n\nVideo ID,Time Added\nccccccccccc,2020-01-01 00:00:00 UTC\n', 'x.csv');
  assert.deepStrictEqual(old, { name: 'Gym Mix', ids: ['ccccccccccc'] });
  assert.strictEqual(T.playlistCsv('Playlist ID,Title\nPL1,x\n', 'playlists.csv'), null);
});

test('Takeout library songs and YouTube Music history become plays', () => {
  const lib = T.librarySongs('Video ID,Song Title,Album Title,Artist Name 1,Artist Name 2\naaaaaaaaaaa,Song A,Album A,Artist A,Guest\n');
  assert.deepStrictEqual(lib, [{ id: 'aaaaaaaaaaa', title: 'Song A', album: 'Album A', artist: 'Artist A, Guest' }]);
  const hist = T.musicHistory([
    { header: 'YouTube Music', title: 'Watched Song A', titleUrl: 'https://music.youtube.com/watch?v=aaaaaaaaaaa', subtitles: [{ name: 'Artist A - Topic' }], time: '2024-03-02T10:00:00Z' },
    { header: 'YouTube', title: 'Watched a video', titleUrl: 'https://www.youtube.com/watch?v=zzzzzzzzzzz', time: '2024-03-02T11:00:00Z' },
    { header: 'YouTube Music', title: 'Watched Song A', titleUrl: 'https://music.youtube.com/watch?v=aaaaaaaaaaa', subtitles: [{ name: 'Artist A - Topic' }], time: '2024-03-01T10:00:00Z' },
  ]);
  assert.deepStrictEqual(hist.map((h) => [h.id, h.title, h.artist]), [['aaaaaaaaaaa', 'Song A', 'Artist A'], ['aaaaaaaaaaa', 'Song A', 'Artist A']]);
  const plays = T.playsFrom(hist);
  const p = plays['u:https://music.youtube.com/watch?v=aaaaaaaaaaa'];
  assert.strictEqual(p.n, 2);
  assert.strictEqual(p.hits.length, 2);
  assert.strictEqual(p.item.title, 'Song A');
});

test('Takeout: the files worth reading are picked out', () => {
  const f = T.pickFiles(['Takeout/YouTube and YouTube Music/playlists/Road trip-videos.csv', 'Takeout/YouTube and YouTube Music/playlists/playlists.csv',
    'Takeout/YouTube and YouTube Music/history/watch-history.json', 'Takeout/YouTube and YouTube Music/music (library and uploads)/music library songs.csv',
    'Takeout/YouTube and YouTube Music/subscriptions/subscriptions.csv']);
  assert.strictEqual(f.playlists.length, 1);
  assert.ok(f.meta && f.history && f.library);
});

test('YouTube Music queue answers name the songs Takeout lists by id', () => {
  const Y = require('../downloader/ytmusic');
  const req = Y.queueRequest(['aaaaaaaaaaa', 'bad', 'bbbbbbbbbbb']);
  assert.deepStrictEqual(JSON.parse(req.init.body).videoIds, ['aaaaaaaaaaa', 'bbbbbbbbbbb']);
  const art = (name, id, type) => ({ text: name, navigationEndpoint: { browseEndpoint: { browseId: id, browseEndpointContextSupportedConfigs: { browseEndpointContextMusicConfig: { pageType: type } } } } });
  const m = Y.parseQueue({ queueDatas: [{ content: { playlistPanelVideoRenderer: { videoId: 'aaaaaaaaaaa', title: { runs: [{ text: 'Song A' }] }, lengthText: { runs: [{ text: '3:05' }] },
    longBylineText: { runs: [art('Artist A', 'UC1', 'MUSIC_PAGE_TYPE_ARTIST'), { text: ' • ' }, art('Album A', 'MPREb_1', 'MUSIC_PAGE_TYPE_ALBUM'), { text: ' • ' }, { text: '2020' }] },
    badges: [{ musicInlineBadgeRenderer: { icon: { iconType: 'MUSIC_EXPLICIT_BADGE' } } }] } } }] });
  const a = m.get('aaaaaaaaaaa');
  assert.strictEqual(a.title, 'Song A'); assert.strictEqual(a.artist, 'Artist A'); assert.strictEqual(a.album, 'Album A');
  assert.strictEqual(a.duration, 185); assert.strictEqual(a.explicit, true);
});
