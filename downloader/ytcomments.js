// YouTube comments, read only (Player → beside the song → Comments). The public web client's "next"
// endpoint: the video page gives the comments' first continuation, each continuation gives a page
// of comments (and the next continuation). Both of YouTube's shapes are read: the older
// commentRenderer, and the newer commentViewModel whose text, author and counts sit in
// frameworkUpdates' commentEntityPayload. Nothing is posted, liked or signed in.

const WEB = { clientName: 'WEB', clientVersion: '2.20261120.01.00', clientNameId: '1' };

function nextRequest(arg) {
  const body = { context: { client: { clientName: WEB.clientName, clientVersion: WEB.clientVersion, hl: 'en', gl: 'US' } } };
  if (arg.continuation) body.continuation = String(arg.continuation);
  else body.videoId = String(arg.videoId);
  return {
    url: 'https://www.youtube.com/youtubei/v1/next?prettyPrint=false',
    init: {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-YouTube-Client-Name': WEB.clientNameId,
        'X-YouTube-Client-Version': WEB.clientVersion,
        Origin: 'https://www.youtube.com',
        Referer: `https://www.youtube.com/watch?v=${arg.videoId || ''}`,
      },
      body: JSON.stringify(body),
    },
  };
}

function findAll(node, key, out = [], depth = 0) {
  if (!node || typeof node !== 'object' || depth > 24) return out;
  if (Array.isArray(node)) { for (const x of node) findAll(x, key, out, depth + 1); return out; }
  if (node[key]) out.push(node[key]);
  for (const [k, v] of Object.entries(node)) if (k !== key) findAll(v, key, out, depth + 1);
  return out;
}
const textOf = (t) => (t && (t.simpleText || t.content || (t.runs || []).map((r) => r.text).join(''))) || '';
const tokenOf = (o) => {
  const c = o && (findAll(o, 'continuationCommand')[0] || findAll(o, 'nextContinuationData')[0]);
  return (c && (c.token || c.continuation)) || null;
};
const lastUrl = (list) => { const l = list || []; const u = l.length ? l[l.length - 1].url : null; return u ? (u.startsWith('//') ? `https:${u}` : u) : null; };

/** The watch page → { token, disabled, message }: where its comments start, or why there are none. */
function firstToken(json) {
  for (const sec of findAll(json, 'itemSectionRenderer')) {
    if (sec.sectionIdentifier !== 'comment-item-section' && sec.targetId !== 'comments-section') continue;
    const msg = findAll(sec, 'messageRenderer')[0];
    if (msg) return { token: null, disabled: true, message: textOf(msg.text) || 'Comments are turned off.' };
    const t = tokenOf(sec);
    if (t) return { token: t, disabled: false };
  }
  // The comments engagement panel (some layouts have it there instead).
  for (const p of findAll(json, 'engagementPanelSectionListRenderer')) {
    if (!/comment/i.test(p.panelIdentifier || p.targetId || '')) continue;
    const t = tokenOf(p.content);
    if (t) return { token: t, disabled: false };
  }
  return { token: null, disabled: true, message: 'This video has no comments to show.' };
}

const count = (s) => { const m = String(s || '').replace(/,/g, '').match(/([\d.]+)\s*([KMB])?/i); if (!m) return 0; return Math.round(Number(m[1]) * ({ k: 1e3, m: 1e6, b: 1e9 }[String(m[2] || '').toLowerCase()] || 1)); };

function fromRenderer(c, thread) {
  const replies = thread && thread.replies && thread.replies.commentRepliesRenderer;
  return {
    id: c.commentId || '',
    author: textOf(c.authorText) || '',
    avatar: lastUrl(c.authorThumbnail && c.authorThumbnail.thumbnails),
    channelUrl: c.authorEndpoint && c.authorEndpoint.browseEndpoint && c.authorEndpoint.browseEndpoint.browseId ? `https://www.youtube.com/channel/${c.authorEndpoint.browseEndpoint.browseId}` : null,
    text: textOf(c.contentText),
    time: textOf(c.publishedTimeText),
    likes: textOf(c.voteCount) || '',
    replies: Number(c.replyCount) || (replies ? count(textOf(replies.moreText || (replies.viewReplies && replies.viewReplies.buttonRenderer && replies.viewReplies.buttonRenderer.text))) : 0),
    repliesToken: replies ? tokenOf(replies) : null,
    pinned: !!c.pinnedCommentBadge,
    creator: !!c.authorIsChannelOwner,
    hearted: !!(c.actionButtons && findAll(c.actionButtons, 'creatorHeart').length),
  };
}

function fromEntity(vm, ents, thread) {
  const e = ents.get(vm.commentKey);
  if (!e) return null;
  const p = e.properties || {}, a = e.author || {}, tb = e.toolbar || {};
  const replies = thread && thread.replies && thread.replies.commentRepliesRenderer;
  return {
    id: p.commentId || vm.commentId || '',
    author: a.displayName || '',
    avatar: a.avatarThumbnailUrl || null,
    channelUrl: a.channelId ? `https://www.youtube.com/channel/${a.channelId}` : null,
    text: textOf(p.content),
    time: p.publishedTime || '',
    likes: tb.likeCountNotliked || tb.likeCountLiked || '',
    replies: count(tb.replyCount),
    repliesToken: replies ? tokenOf(replies) : null,
    pinned: !!vm.pinnedText,
    creator: !!a.isCreator,
    hearted: !!(tb.creatorThumbnailUrl || (ents.get(vm.toolbarStateKey) || {}).heartState === 'TOOLBAR_HEART_STATE_HEARTED'),
  };
}

/** A continuation page → { comments, next, total, sorts: [{ label, token, selected }] }. */
function parsePage(json) {
  const ents = new Map();
  for (const m of (json && json.frameworkUpdates && json.frameworkUpdates.entityBatchUpdate && json.frameworkUpdates.entityBatchUpdate.mutations) || []) {
    const p = m.payload || {};
    const v = p.commentEntityPayload || p.engagementToolbarStateEntityPayload;
    if (v) ents.set(m.entityKey || v.key, v);
  }
  const items = [];
  for (const k of ['onResponseReceivedEndpoints', 'onResponseReceivedActions']) {
    for (const ep of (json && json[k]) || []) {
      const c = ep.reloadContinuationItemsCommand || ep.appendContinuationItemsAction;
      if (c && c.continuationItems) items.push(...c.continuationItems);
    }
  }
  const out = { comments: [], next: null, total: null, sorts: [] };
  for (const it of items) {
    if (it.commentsHeaderRenderer) {
      const h = it.commentsHeaderRenderer;
      out.total = textOf(h.countText) || textOf(h.commentsCount) || null;
      for (const s of findAll(h.sortMenu, 'subMenuItems')[0] || []) {
        const t = tokenOf(s.serviceEndpoint || s.continuation || s);
        if (t) out.sorts.push({ label: s.title || textOf(s.text), token: t, selected: !!s.selected });
      }
      continue;
    }
    if (it.continuationItemRenderer) { out.next = tokenOf(it.continuationItemRenderer); continue; }
    const th = it.commentThreadRenderer;
    let c = null;
    if (th) {
      if (th.commentViewModel && th.commentViewModel.commentViewModel) c = fromEntity(th.commentViewModel.commentViewModel, ents, th);
      else if (th.comment && th.comment.commentRenderer) c = fromRenderer(th.comment.commentRenderer, th);
    } else if (it.commentViewModel) c = fromEntity(it.commentViewModel, ents, null);
    else if (it.commentRenderer) c = fromRenderer(it.commentRenderer, null);
    if (c && (c.text || c.author)) out.comments.push(c);
  }
  return out;
}

/** YouTube Music's watch page → the song's music video when it's an audio track (whose comments are
 *  usually off): { videoId, isAudioTrack }. */
function musicVideoFor(ytmNext, videoId) {
  for (const w of findAll(ytmNext, 'playlistPanelVideoWrapperRenderer')) {
    const prim = w.primaryRenderer && w.primaryRenderer.playlistPanelVideoRenderer;
    if (!prim || prim.videoId !== videoId) continue;
    const cp = findAll(w.counterpart, 'playlistPanelVideoRenderer')[0];
    return { videoId: cp && cp.videoId ? cp.videoId : null, isAudioTrack: /ATV/.test(JSON.stringify(prim.navigationEndpoint || {}).match(/MUSIC_VIDEO_TYPE_\w+/) || '') };
  }
  return { videoId: null, isAudioTrack: false };
}

// YouTube Music's own official music video for a song (its "Video" side), from a next answer:
// the song itself when it is one, else its counterpart when that is. → { id, title, channel, duration } | null
function officialVideoFor(ytmNext, videoId) {
  const type = (r) => (JSON.stringify((r && r.navigationEndpoint) || {}).match(/MUSIC_VIDEO_TYPE_(\w+)/) || [])[1] || '';
  const text = (t) => ((t && t.runs) || []).map((r) => r.text).join('') || (t && t.simpleText) || '';
  const secs = (s) => String(s || '').split(':').reduce((a, n) => a * 60 + (Number(n) || 0), 0);
  const row = (r) => ({ id: r.videoId, title: text(r.title), channel: text(r.shortBylineText || r.longBylineText).split(' • ')[0], duration: secs(text(r.lengthText)) });
  for (const w of findAll(ytmNext, 'playlistPanelVideoWrapperRenderer')) {
    const prim = w.primaryRenderer && w.primaryRenderer.playlistPanelVideoRenderer;
    if (!prim || prim.videoId !== videoId) continue;
    if (type(prim) === 'OMV') return row(prim);
    const cp = findAll(w.counterpart, 'playlistPanelVideoRenderer')[0];
    return cp && cp.videoId && type(cp) === 'OMV' ? row(cp) : null;
  }
  // Not in a wrapper (no audio-only twin): the song alone.
  const one = findAll(ytmNext, 'playlistPanelVideoRenderer').find((r) => r.videoId === videoId);
  return one && type(one) === 'OMV' ? row(one) : null;
}

module.exports = { WEB, nextRequest, firstToken, parsePage, musicVideoFor, officialVideoFor, count };
