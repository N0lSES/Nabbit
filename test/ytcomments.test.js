const test = require('node:test');
const assert = require('node:assert');
const C = require('../downloader/ytcomments');

const cont = (token) => ({ continuationItemRenderer: { continuationEndpoint: { continuationCommand: { token } } } });

test('comments: where they start, or why there are none', () => {
  const page = { contents: { twoColumnWatchNextResults: { results: { results: { contents: [{ itemSectionRenderer: { sectionIdentifier: 'comment-item-section', contents: [cont('TOK1')] } }] } } } } };
  assert.deepEqual(C.firstToken(page), { token: 'TOK1', disabled: false });
  const off = { contents: [{ itemSectionRenderer: { sectionIdentifier: 'comment-item-section', contents: [{ messageRenderer: { text: { runs: [{ text: 'Comments are turned off. ' }, { text: 'Learn more' }] } } }] } }] };
  assert.equal(C.firstToken(off).disabled, true);
  assert.match(C.firstToken(off).message, /turned off/);
  assert.equal(C.firstToken({}).token, null);
  const r = JSON.parse(C.nextRequest({ continuation: 'X' }).init.body);
  assert.equal(r.continuation, 'X'); assert.equal(r.videoId, undefined);
  assert.equal(JSON.parse(C.nextRequest({ videoId: 'abcdefghijk' }).init.body).videoId, 'abcdefghijk');
});

test('comments: the newer view-model shape, with header, sorts, replies and the next page', () => {
  const json = {
    onResponseReceivedEndpoints: [
      { reloadContinuationItemsCommand: { continuationItems: [{ commentsHeaderRenderer: { countText: { runs: [{ text: '1,234' }, { text: ' Comments' }] },
        sortMenu: { sortFilterSubMenuRenderer: { subMenuItems: [{ title: 'Top', selected: true, serviceEndpoint: { continuationCommand: { token: 'TOP' } } }, { title: 'Newest', selected: false, serviceEndpoint: { continuationCommand: { token: 'NEW' } } }] } } } }] } },
      { reloadContinuationItemsCommand: { continuationItems: [
        { commentThreadRenderer: { commentViewModel: { commentViewModel: { commentKey: 'k1', toolbarStateKey: 't1', pinnedText: 'Pinned by X' } },
          replies: { commentRepliesRenderer: { contents: [cont('REP1')] } } } },
        { commentThreadRenderer: { comment: { commentRenderer: { commentId: 'old', authorText: { simpleText: '@old' }, contentText: { runs: [{ text: 'Old ' }, { text: 'shape' }] }, publishedTimeText: { runs: [{ text: '2 years ago' }] }, voteCount: { simpleText: '12' }, replyCount: 0 } } } },
        cont('NEXT')] } }],
    frameworkUpdates: { entityBatchUpdate: { mutations: [
      { entityKey: 'k1', payload: { commentEntityPayload: { properties: { commentId: 'c1', content: { content: 'This song!\nSo good' }, publishedTime: '3 days ago' }, author: { displayName: '@fan', avatarThumbnailUrl: 'https://yt3.ggpht.com/a', channelId: 'UC1', isCreator: false }, toolbar: { likeCountNotliked: '1.2K', replyCount: '14' } } } },
      { entityKey: 't1', payload: { engagementToolbarStateEntityPayload: { heartState: 'TOOLBAR_HEART_STATE_HEARTED' } } }] } },
  };
  const p = C.parsePage(json);
  assert.equal(p.total, '1,234 Comments');
  assert.deepEqual(p.sorts.map((s) => [s.label, s.token, s.selected]), [['Top', 'TOP', true], ['Newest', 'NEW', false]]);
  assert.equal(p.next, 'NEXT');
  assert.equal(p.comments.length, 2);
  const [a, b] = p.comments;
  assert.equal(a.author, '@fan'); assert.equal(a.text, 'This song!\nSo good'); assert.equal(a.likes, '1.2K');
  assert.equal(a.replies, 14); assert.equal(a.repliesToken, 'REP1'); assert.equal(a.pinned, true); assert.equal(a.hearted, true);
  assert.equal(b.author, '@old'); assert.equal(b.text, 'Old shape'); assert.equal(b.time, '2 years ago'); assert.equal(b.likes, '12');
  // Replies come as bare view models.
  const rep = C.parsePage({ onResponseReceivedEndpoints: [{ appendContinuationItemsAction: { continuationItems: [{ commentViewModel: { commentKey: 'k2' } }] } }],
    frameworkUpdates: { entityBatchUpdate: { mutations: [{ entityKey: 'k2', payload: { commentEntityPayload: { properties: { content: { content: 'agreed' } }, author: { displayName: '@b' }, toolbar: {} } } }] } } });
  assert.equal(rep.comments[0].text, 'agreed');
  assert.equal(C.count('1.5K'), 1500);
});

test('comments: an audio track → its music video', () => {
  const pv = (videoId, type) => ({ playlistPanelVideoRenderer: { videoId, navigationEndpoint: { watchEndpoint: { videoId, watchEndpointMusicSupportedConfigs: { watchEndpointMusicConfig: { musicVideoType: type } } } } } });
  const next = { contents: [{ playlistPanelVideoWrapperRenderer: { primaryRenderer: pv('atvATVatvAT', 'MUSIC_VIDEO_TYPE_ATV'), counterpart: [{ counterpartRenderer: pv('omvOMVomvOM', 'MUSIC_VIDEO_TYPE_OMV') }] } }] };
  assert.deepEqual(C.musicVideoFor(next, 'atvATVatvAT'), { videoId: 'omvOMVomvOM', isAudioTrack: true });
  assert.deepEqual(C.musicVideoFor(next, 'zzzzzzzzzzz'), { videoId: null, isAudioTrack: false });
});

test('official music video: the song itself, or the music video it is paired with', () => {
  const pv = (videoId, type, title = 'Odo', len = '3:30') => ({ playlistPanelVideoRenderer: { videoId, title: { runs: [{ text: title }] }, shortBylineText: { runs: [{ text: 'Ado' }] }, lengthText: { runs: [{ text: len }] }, navigationEndpoint: { watchEndpoint: { videoId, watchEndpointMusicSupportedConfigs: { watchEndpointMusicConfig: { musicVideoType: type } } } } } });
  const wrap = (a, b) => ({ contents: [{ playlistPanelVideoWrapperRenderer: { primaryRenderer: a, counterpart: b ? [{ counterpartRenderer: b }] : [] } }] });
  assert.deepEqual(C.officialVideoFor(wrap(pv('atvATVatvAT', 'MUSIC_VIDEO_TYPE_ATV'), pv('omvOMVomvOM', 'MUSIC_VIDEO_TYPE_OMV', 'Odo (MV)', '3:42')), 'atvATVatvAT'),
    { id: 'omvOMVomvOM', title: 'Odo (MV)', channel: 'Ado', duration: 222 });
  assert.equal(C.officialVideoFor(wrap(pv('omvOMVomvOM', 'MUSIC_VIDEO_TYPE_OMV'), pv('atvATVatvAT', 'MUSIC_VIDEO_TYPE_ATV')), 'omvOMVomvOM').id, 'omvOMVomvOM');
  // only an audio track, or a fan upload: none
  assert.equal(C.officialVideoFor(wrap(pv('atvATVatvAT', 'MUSIC_VIDEO_TYPE_ATV')), 'atvATVatvAT'), null);
  assert.equal(C.officialVideoFor(wrap(pv('atvATVatvAT', 'MUSIC_VIDEO_TYPE_ATV'), pv('ugcUGCugcUG', 'MUSIC_VIDEO_TYPE_UGC')), 'atvATVatvAT'), null);
  // not in a wrapper
  assert.equal(C.officialVideoFor({ contents: [pv('omvOMVomvOM', 'MUSIC_VIDEO_TYPE_OMV')] }, 'omvOMVomvOM').id, 'omvOMVomvOM');
});
