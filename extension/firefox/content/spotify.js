// Nabbit's Spotify tab, from the Spotify web player (only when "Sync from the Spotify web player" is on
// in Nabbit): the names of your playlists, mixes and saved albums, and their songs, as the page loads
// them (spotify-page.js passes them here). They go to the Nabbit app on this computer and nowhere else.
// Spotify's audio and your sign-in are never touched. When Nabbit opened this tab itself (to sync), the
// tab reports when it's done and the extension closes it.
(() => {
  if (window.top !== window) return;
  const W = window.NabbitSpotifyWalk;
  const lists = new Map();
  const tracks = {}; // container → { items: [], total, complete }
  let job = null; // what Nabbit opened this tab for: { want: 'library' | 'liked' | 'spotify:playlist:<id>' }
  let timer = null, sent = 0;

  function take(msg) {
    if (msg.done) { if (job && job.want === msg.done) { if (msg.done === 'library') setTimeout(() => { scanPage(); finish(!!msg.ok && lists.size > 0); }, 6000); else finish(!!msg.ok); } return; }
    const r = W.walk(msg.json, msg.op || '', msg.vars || {});
    for (const l of r.lists) {
      const old = lists.get(l.uri);
      lists.set(l.uri, old ? { ...old, ...Object.fromEntries(Object.entries(l).filter(([, v]) => v)), library: old.library || l.library } : l);
    }
    const at = Number(msg.vars && msg.vars.offset) || 0;
    for (const [uri, v] of Object.entries(r.tracks)) {
      const t = tracks[uri] || (tracks[uri] = { items: [], total: null, complete: false });
      if (v.total != null) t.total = v.total;
      v.items.forEach((x, i) => { t.items[at + i] = x; });
      const n = t.items.filter(Boolean).length;
      if (t.total != null && n >= t.total) t.complete = true;
    }
    clearTimeout(timer);
    timer = setTimeout(send, job ? 1500 : 4000);
  }
  async function send(extra = {}) {
    const payload = {
      // Only a sync Nabbit asked for reads your whole library: what's missing from it then has gone.
      library: !!(job && job.want === 'library' && extra.ok) && [...lists.values()].some((l) => l.library),
      lists: [...lists.values()],
      tracks: Object.fromEntries(Object.entries(tracks).map(([k, v]) => [k, { items: v.items.filter(Boolean), total: v.total, complete: v.complete }]).filter(([, v]) => v.items.length)),
      ...extra,
    };
    if (!payload.lists.length && !Object.keys(payload.tracks).length && !extra.want) return;
    sent++;
    await browser.runtime.sendMessage({ type: 'sp-report', payload }).catch(() => {});
  }
  let finished = false;
  async function finish(ok) {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    await send({ want: job.want, ok });
    browser.runtime.sendMessage({ type: 'sp-job-done', want: job.want, ok }).catch(() => {});
  }
  document.addEventListener('nabbit-sp-data', (e) => { try { take(JSON.parse(e.detail || '{}')); } catch { /* not ours */ } });
  const cmd = (o) => document.dispatchEvent(new CustomEvent('nabbit-sp-cmd', { detail: JSON.stringify(o) }));

  // The names on the page too (in case the page's answers couldn't be read): the playlists and albums
  // in your library (the sidebar) and on the home page's shelves.
  function scanPage() {
    for (const a of document.querySelectorAll('a[href^="/playlist/"], a[href^="/album/"]')) {
      const m = /^\/(playlist|album)\/([A-Za-z0-9]{10,40})/.exec(a.getAttribute('href') || '');
      if (!m) continue;
      const uri = `spotify:${m[1]}:${m[2]}`;
      const side = !!a.closest('nav, aside, [data-testid*="sidebar" i], [data-testid*="library" i]');
      const card = a.closest('[data-testid*="card" i], li, [role="row"], [role="listitem"]') || a;
      const title = (a.getAttribute('title') || a.getAttribute('aria-label') || a.textContent || '').trim().split('\n')[0];
      if (!title) continue;
      const img = card.querySelector('img');
      const sec = a.closest('section');
      const h = sec && sec.querySelector('h2, h3');
      const old = lists.get(uri);
      if (old && old.title) { if (side) old.library = true; continue; }
      lists.set(uri, { uri, type: m[1], title, thumbnail: img ? img.src : null, owner: '', artist: '', shelf: side ? '' : (h ? h.textContent.trim() : ''), library: side });
    }
  }

  (async () => {
    let st;
    try { st = await browser.runtime.sendMessage({ type: 'sp-hello' }); } catch { return; }
    if (!st || !st.on) return; // sync off in Nabbit (or Nabbit not running): nothing is read
    job = st.job || null;
    cmd({ op: 'on' });
    // A while after the page has settled: what's on it (the home page's shelves need a moment).
    setTimeout(() => { scanPage(); clearTimeout(timer); timer = setTimeout(send, 800); }, job ? 5000 : 8000);
    if (!job) return;
    // Your library (the sidebar's list, all of it) and the home page's shelves; or one list's songs.
    cmd({ op: 'page-all', target: job.want });
    if (job.want === 'library') setTimeout(() => finish(false), 30000); // only what it got
    else setTimeout(() => finish(false), 60000); // gave up
  })();
})();
