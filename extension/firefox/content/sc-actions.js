// Your SoundCloud like / unlike / repost / take back / comment, pressed in the Nabbit app: done here, on
// soundcloud.com, where you're signed in (the background hands each one over and tells the app how it
// went). Only these actions, on one track each; never anything you didn't press in Nabbit.
(function () {
  if (window.top !== window) return;
  const API = 'https://api-v2.soundcloud.com/';
  const cookie = (n) => { const x = document.cookie.split('; ').find((c) => c.startsWith(`${n}=`)); return x ? decodeURIComponent(x.slice(n.length + 1)) : ''; };
  // (Firefox: the page's own fetch, so the request is the site's; Chrome's content scripts already are.)
  const doFetch = typeof content !== 'undefined' && content && typeof content.fetch === 'function' ? content.fetch.bind(content) : fetch.bind(window);
  let me = null, meOf = ''; // (whose sign-in it was read with: you may have switched accounts since)
  async function call(method, path, cid, body) {
    const token = cookie('oauth_token');
    if (!token) return { status: 401, text: '', error: 'Sign in to SoundCloud in this browser first.' };
    const u = new URL(API + path);
    u.searchParams.set('client_id', cid);
    u.searchParams.set('app_locale', 'en');
    const r = await doFetch(u.toString(), {
      method,
      credentials: 'include',
      headers: { Authorization: `OAuth ${token}`, Accept: 'application/json, text/javascript, */*; q=0.01', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: r.status, text: (await r.text()).slice(0, 4000) };
  }
  async function run(j) {
    const id = Number(j.trackId), cid = String(j.clientId || '');
    if (!(id > 0) || !/^[A-Za-z0-9]{10,64}$/.test(cid)) return { status: 0, error: 'Bad request.' };
    if (j.action === 'like' || j.action === 'unlike') {
      if (!me || meOf !== cookie('oauth_token')) {
        const r = await call('GET', 'me', cid);
        if (r.status !== 200) return r;
        try { me = JSON.parse(r.text).id; meOf = cookie('oauth_token'); } catch { return { status: 0, error: 'Couldn’t read your SoundCloud account.' }; }
      }
      return call(j.action === 'like' ? 'PUT' : 'DELETE', `users/${me}/track_likes/${id}`, cid);
    }
    if (j.action === 'repost' || j.action === 'unrepost') return call(j.action === 'repost' ? 'PUT' : 'DELETE', `me/track_reposts/${id}`, cid);
    if (j.action === 'comment') {
      const c = { body: String(j.text || '').slice(0, 1000) };
      if (!c.body.trim()) return { status: 0, error: 'Empty comment.' };
      if (j.at != null && Number.isFinite(Number(j.at)) && Number(j.at) >= 0) c.timestamp = Math.round(Number(j.at));
      return call('POST', `tracks/${id}/comments`, cid, { comment: c });
    }
    return { status: 0, error: 'Unknown action.' };
  }
  browser.runtime.onMessage.addListener((msg) => {
    if (!msg || msg.type !== 'nabbit-sc-act' || !msg.job) return undefined;
    return run(msg.job).catch((e) => ({ status: 0, error: String((e && e.message) || e) }));
  });
})();
