const test = require('node:test');
const assert = require('node:assert');
const Y = require('../downloader/ytmusic');

test('related: the tab, then its sections in order', () => {
  const next = { contents: { singleColumnMusicWatchNextResultsRenderer: { tabbedRenderer: { watchNextTabbedResultsRenderer: { tabs: [
    { tabRenderer: { title: 'Up next' } }, { tabRenderer: { title: 'Lyrics', endpoint: { browseEndpoint: { browseId: 'MPLYt_x' } } } }, { tabRenderer: { title: 'Related', endpoint: { browseEndpoint: { browseId: 'MPTRt_abc' } } } }] } } } } };
  assert.equal(Y.relatedBrowseId(next), 'MPTRt_abc');
  assert.equal(Y.relatedBrowseId({}), null);
  const r = JSON.parse(Y.nextRequest('abcdefghijk').init.body);
  assert.equal(r.videoId, 'abcdefghijk');
  const tile = (title, browseId, pageType) => ({ musicTwoRowItemRenderer: { title: { runs: [{ text: title }] }, navigationEndpoint: { browseEndpoint: { browseId, browseEndpointContextSupportedConfigs: { browseEndpointContextMusicConfig: { pageType } } } }, subtitle: { runs: [] } } });
  const page = { contents: { sectionListRenderer: { contents: [
    { musicCarouselShelfRenderer: { header: { musicCarouselShelfBasicHeaderRenderer: { title: { runs: [{ text: 'Recommended playlists' }] } } }, contents: [tile('Night Mix', 'VLPLx', 'MUSIC_PAGE_TYPE_PLAYLIST')] } },
    { musicCarouselShelfRenderer: { header: { musicCarouselShelfBasicHeaderRenderer: { title: { runs: [{ text: 'Similar artists' }] } } }, contents: [tile('Glass Harbor', 'UCabc', 'MUSIC_PAGE_TYPE_ARTIST')] } },
    { musicDescriptionShelfRenderer: { header: { runs: [{ text: 'About the artist' }] }, description: { runs: [{ text: 'A duo from Leeds.' }] } } },
  ] } } };
  const s = Y.parseRelated(page);
  assert.deepStrictEqual(s.map((x) => [x.title, x.kind]), [['Recommended playlists', 'tiles'], ['Similar artists', 'tiles'], ['About the artist', 'about']]);
  assert.equal(s[0].items[0].type, 'playlists');
  assert.equal(s[1].items[0].type, 'artists');
  assert.equal(s[2].text, 'A duo from Leeds.');
});

test('song radio: the up-next list in order, the song it started from left out', () => {
  const Y = require('../downloader/ytmusic');
  const pv = (videoId, title, artist) => ({ playlistPanelVideoRenderer: { videoId, title: { runs: [{ text: title }] }, shortBylineText: { runs: [{ text: artist }] }, lengthText: { runs: [{ text: '3:05' }] } } });
  const json = { contents: { x: { playlistPanelRenderer: { contents: [pv('aaaaaaaaaaa', 'Seed', 'A'), pv('bbbbbbbbbbb', 'Two', 'B'), { playlistPanelVideoWrapperRenderer: { primaryRenderer: pv('ccccccccccc', 'Three', 'C') } }] } } } };
  const r = Y.parseRadio(json, 'aaaaaaaaaaa');
  assert.deepStrictEqual(r.map((x) => [x.url, x.title, x.artist, x.duration]), [['https://music.youtube.com/watch?v=bbbbbbbbbbb', 'Two', 'B', 185], ['https://music.youtube.com/watch?v=ccccccccccc', 'Three', 'C', 185]]);
  const rq = Y.radioRequest('aaaaaaaaaaa');
  const body = JSON.parse(rq.init.body);
  assert.equal(body.playlistId, 'RDAMVMaaaaaaaaaaa');
  assert.equal(body.videoId, 'aaaaaaaaaaa');
});
