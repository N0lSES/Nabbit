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
