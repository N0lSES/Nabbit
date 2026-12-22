// SoundCloud and Nabbit, both ways (when you're signed in to SoundCloud in the Player):
// · ♥ on a SoundCloud song likes it on SoundCloud (and un-♥ takes the like back); songs you like on
//   SoundCloud come into Loved, and ones you unlike there leave it. (Checked at start, every 15
//   minutes and on coming back.) Sending goes through the browser extension (main.js: scAct).
// · Repost and comment: the buttons under a song in the SoundCloud feed, and the box at the top of
//   Comments beside the song (main.js: sc-like, sc-repost, sc-comment, sc-likes-all, sc-reposted).
// ScSync.loved(t, on) (from loves.js), ScSync.actions(t), ScSync.composer(song, opts), ScSync.sync().
(() => {
  const api = window.api;
  if (!api || !api.scLike) return;
  const h = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter((k) => k != null && k !== '' && k !== false)); return n; };
  const errText = (e) => String((e && e.message) || e || '').replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  const clock = (s) => { s = Math.max(0, Math.round(Number(s) || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const toast = (m) => { if (window.Player && window.Player.toast) window.Player.toast(m); };
  const isSc = (t) => !!(t && /^https:\/\/(?:m\.)?soundcloud\.com\//i.test(String(t.url || '')));
  const songOf = (t) => ({ id: Number(t.id) > 0 ? Number(t.id) : undefined, url: String(t.url || '').split('?')[0] });
  const SEEN = 'nabbit.scLikesSeen';
  let seen = new Set();
  try { seen = new Set(JSON.parse(localStorage.getItem(SEEN) || '[]')); } catch { seen = new Set(); }
  const keepSeen = () => { try { localStorage.setItem(SEEN, JSON.stringify([...seen])); } catch { /* not kept */ } };
  // Sending to SoundCloud goes through the Nabbit browser extension, on soundcloud.com in your browser
  // (SoundCloud's bot check turns away anything else). One action per press: liking every song you
  // loved here in one go (as a sync) isn't done.
  const WRITE = true;
  let toldExt = false;
  const fail = (e) => { const m = errText(e); if (/browser extension/i.test(m)) { if (toldExt) return; toldExt = true; } toast(`SoundCloud: ${m}`); };
  let signedIn = false;
  // Songs you ♥ or un-♥ here lately: SoundCloud's list can lag a little, so they're left as they are.
  const recent = new Map();
  const fresh = (u) => Date.now() - (recent.get(u) || 0) < 10 * 60 * 1000;
  const account = () => (api.scAccount ? api.scAccount().then((a) => { signedIn = !!(a && a.signedIn); return signedIn; }).catch(() => false) : Promise.resolve(false));

  // ---------- ♥ here → SoundCloud ----------
  const log = (m) => { try { if (api.scLog) api.scLog(m); } catch { /* not written */ } };
  async function loved(t, on) {
    if (!WRITE) return;
    if (!isSc(t)) { log(`♥ ${on ? 'on' : 'off'} skipped (not a SoundCloud song): ${t && t.url}`); return; }
    if (!signedIn && !(await account())) { log(`♥ skipped (not signed in): ${t.url}`); toast('Not sent to SoundCloud: sign in to SoundCloud first (Player → SoundCloud)'); return; }
    const url = songOf(t).url;
    recent.set(url, Date.now());
    api.scLike(songOf(t), on).then(() => { if (on) seen.add(url); else seen.delete(url); keepSeen(); toast(on ? `Liked on SoundCloud: ${t.title}` : `Unliked on SoundCloud: ${t.title}`); })
      .catch(fail);
  }

  // ---------- SoundCloud → Loved ----------
  let syncing = null, lastSync = 0;
  function sync() {
    if (syncing) return syncing;
    syncing = (async () => {
      if (!(await account()) || !api.scLikesAll || !window.Loves) return;
      const got = await api.scLikesAll();
      const rows = got && Array.isArray(got.rows) ? got.rows : null;
      if (!rows) return;
      const now = new Set(rows.map((r) => songOf(r).url));
      const first = !localStorage.getItem(SEEN);
      const L = window.Loves;
      L.batch(() => {
        // Liked there since: loved here (oldest first, each at the time you liked it).
        for (const r of [...rows].reverse()) if (!L.has(r) && !fresh(songOf(r).url)) L.set(r, true, { quiet: true });
        // Unliked there since: not loved here any more (only songs that came from there).
        if (got.complete) for (const u of seen) if (!now.has(u) && !fresh(u)) { const e = L.list().find((x) => songOf(x).url === u); if (e) L.set(e, false, { quiet: true }); }
      });
      // (Songs loved here before aren't all liked there in one go: only what you press from now on.)
      seen = got.complete ? new Set([...now, ...[...seen].filter(fresh)]) : new Set([...seen, ...now]);
      keepSeen();
      if (first && rows.length) toast(`SoundCloud: ${rows.length} liked song${rows.length === 1 ? '' : 's'} in Loved`);
      lastSync = Date.now();
    })().catch((e) => console.warn('SoundCloud likes:', errText(e))).finally(() => { syncing = null; });
    return syncing;
  }
  setTimeout(sync, 6000);
  setInterval(sync, 15 * 60 * 1000);
  window.addEventListener('focus', () => { if (Date.now() - lastSync > 5 * 60 * 1000) sync(); });

  // ---------- Reposts ----------
  let reposted = null; // Set of ids
  const repostedP = () => (reposted ? Promise.resolve(reposted) : account().then((ok) => (ok && api.scReposted ? api.scReposted() : [])).then((ids) => (reposted = new Set((ids || []).map(Number)))).catch(() => (reposted = new Set())));
  async function repost(t, on) {
    const r = await api.scRepost(songOf(t), on);
    (reposted || (reposted = new Set()))[on ? 'add' : 'delete'](Number(r.id));
    document.dispatchEvent(new CustomEvent('nabbit-sc-repost', { detail: { id: Number(r.id), on } }));
    return r;
  }

  // ---------- A comment box ----------
  // opts.at(): seconds into the song for a timed comment (null: none to offer); opts.done(): after posting.
  function composer(song, opts = {}) {
    const box = h('form', { className: 'sc-say' });
    const input = h('input', { type: 'text', className: 'sc-say-in', placeholder: 'Write a comment', maxLength: 1000 });
    const timed = h('input', { type: 'checkbox', checked: true });
    const atLab = h('label', { className: 'sc-say-at check' }, timed, h('span', {}));
    const send = h('button', { type: 'submit', className: 'ghost sc-say-go', textContent: 'Post' });
    const msg = h('span', { className: 'sc-say-msg' });
    box.append(input, atLab, send, msg);
    let frozen = null; // the moment, fixed once you start typing
    const at = () => (opts.at ? opts.at() : null);
    const paintAt = () => { const a = frozen != null ? frozen : at(); atLab.hidden = a == null; atLab.lastChild.textContent = a == null ? '' : `at ${clock(a)}`; };
    paintAt();
    const tick = setInterval(() => { if (!box.isConnected) { clearInterval(tick); return; } if (frozen == null) paintAt(); }, 500);
    input.addEventListener('input', () => { if (frozen == null && input.value) { frozen = at(); paintAt(); } if (!input.value) { frozen = null; paintAt(); } });
    input.addEventListener('keydown', (e) => e.stopPropagation()); // (the player's keys stay out of it)
    box.addEventListener('click', (e) => e.stopPropagation());
    box.addEventListener('dblclick', (e) => e.stopPropagation());
    box.onsubmit = async (e) => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text) { input.focus(); return; }
      if (!(await account())) { msg.textContent = 'Sign in to SoundCloud first (Player → SoundCloud).'; return; }
      const a = !atLab.hidden && timed.checked ? (frozen != null ? frozen : at()) : null;
      send.disabled = input.disabled = true; msg.textContent = 'Posting…';
      try {
        await api.scComment(songOf(song), text, a);
        input.value = ''; frozen = null; paintAt();
        msg.textContent = a != null ? `Posted at ${clock(a)}` : 'Posted';
        if (opts.done) opts.done();
      } catch (err) { msg.textContent = errText(err); }
      send.disabled = input.disabled = false;
    };
    return box;
  }

  // ---------- Like · Repost · Comment, under a song (the SoundCloud feed) ----------
  const ICONS = {
    like: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
    repost: '<path d="M4 9V7h13l-3-3M20 15v2H7l3 3"/>',
    comment: '<path d="M4 5h16v11H9l-5 4z"/>',
  };
  function actions(t, opts = {}) {
    const row = h('div', { className: 'sc-acts' });
    const btn = (k, label) => { const b = h('button', { type: 'button', className: `sc-act sc-act-${k}` }); b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[k]}</svg>`; b.append(h('span', { textContent: label })); b.addEventListener('dblclick', (e) => e.stopPropagation()); return b; };
    const like = btn('like', 'Like'), rep = btn('repost', 'Repost'), com = btn('comment', 'Comment');
    row.append(like);
    if (WRITE) row.append(rep, com);
    const paintLike = () => { const on = !!(window.Loves && window.Loves.has(t)); like.classList.toggle('on', on); like.lastChild.textContent = on ? 'Liked' : 'Like'; like.title = on ? (WRITE ? 'Unlike (here and on SoundCloud)' : 'Take it out of Loved') : (WRITE ? 'Like (here and on SoundCloud)' : 'Add it to Loved'); };
    paintLike();
    if (window.Loves) { const off = window.Loves.on(() => { if (!row.isConnected) { off(); return; } paintLike(); }); }
    like.onclick = (e) => { e.stopPropagation(); if (window.Loves) window.Loves.toggle(t); paintLike(); };
    const id = Number(t.id) || 0;
    const paintRep = (on) => { rep.classList.toggle('on', on); rep.lastChild.textContent = on ? 'Reposted' : 'Repost'; rep.title = on ? 'Take the repost back' : 'Repost to your SoundCloud profile'; };
    paintRep(false);
    if (WRITE) repostedP().then((s) => { if (id) paintRep(s.has(id)); });
    const onRep = (e) => { if (!row.isConnected) { document.removeEventListener('nabbit-sc-repost', onRep); return; } if (e.detail.id === id) paintRep(e.detail.on); };
    document.addEventListener('nabbit-sc-repost', onRep);
    rep.onclick = async (e) => {
      e.stopPropagation();
      const on = !rep.classList.contains('on');
      rep.disabled = true;
      try { await repost(t, on); paintRep(on); toast(on ? `Reposted ${t.title}` : `Repost of ${t.title} taken back`); } catch (err) { fail(err); }
      rep.disabled = false;
    };
    let say = null;
    com.onclick = (e) => {
      e.stopPropagation();
      if (say) { say.remove(); say = null; com.classList.remove('on'); return; }
      say = composer(t, opts);
      com.classList.add('on');
      row.after(say);
      say.querySelector('input[type=text]').focus();
    };
    return row;
  }

  account();
  window.ScSync = { loved, sync, actions, composer, isSc, canWrite: WRITE, get signedIn() { return signedIn; } };
})();
