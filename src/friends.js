// Friends (the button beside the NABBIT logo): your friends' Nabbits, each with a profile (what they
// play, level, stats, top artists this week, the playlists they share), Join and Request a song.
// Friends are Nabbits that said yes to + Add a friend; main.js asks them (Discord, #nabbit-sync) and
// sends the answers here ('friends'). What yours shows: Settings → Discord bot → Friends can see.
(() => {
  const api = window.api;
  if (!api || !api.friendsGet) return;
  const $ = (id) => document.getElementById(id);
  const h = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const btn = (label, cls = 'ghost small', title = '') => { const b = h('button', cls, label); b.type = 'button'; if (title) b.title = title; return b; };
  const fmtLong = (s) => (window.PlayerCore && window.PlayerCore.fmtLong ? window.PlayerCore.fmtLong(s) : `${Math.round(s / 60)} min`);
  const mmss = (s) => `${Math.floor((s || 0) / 60)}:${String(Math.round((s || 0) % 60)).padStart(2, '0')}`;
  const ago = (t) => { if (!t) return 'a while ago'; const m = Math.round((Date.now() - t) / 60000); return m < 2 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
  let view = { friends: [], incoming: [], outgoing: [], on: false }, sel = '', modal = null, win = null, listEl = null, profEl = null, me = null;
  const ME = '@me'; // (the You row: your own profile, as friends see it)

  // ---------- The button (beside the logo): how many are on ----------
  const brand = document.querySelector('.sidebar .brand');
  const fb = btn('', 'fr-btn');
  fb.id = 'friends-btn';
  fb.setAttribute('aria-label', 'Friends');
  fb.title = 'Friends';
  fb.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3.2"/><path d="M3 19c.6-3.4 3-5.2 6-5.2s5.4 1.8 6 5.2"/><circle cx="17" cy="9" r="2.5"/><path d="M15.5 13.9c2.6-.4 4.8 1.2 5.5 4.6"/></svg><span class="fr-n" id="fr-n"></span>';
  if (brand) brand.append(fb);
  function paintButton() {
    const on = view.friends.filter((f) => f.online).length, wait = view.incoming.length, unread = view.friends.reduce((n, f) => n + (f.unread || 0), 0);
    $('fr-n').textContent = wait ? `${wait}!` : unread ? `💬${unread}` : on ? String(on) : '';
    fb.classList.toggle('has', !!(on || wait || unread));
    fb.classList.toggle('msgs', !!unread && !wait);
    fb.title = wait ? `Friends · ${wait} asking to be friends` : unread ? `Friends · ${unread} new message${unread === 1 ? '' : 's'}` : `Friends · ${on} online`;
    fb.setAttribute('aria-label', fb.title);
  }

  // A friend's Nabbit, as a picture: their sheet (4 frames, 64 × 48) cropped to the head or whole.
  function pic(f, head) {
    const d = h('span', head ? 'fr-head' : 'fr-body');
    if (f.sheet) d.style.backgroundImage = `url("${String(f.sheet).replace(/"/g, '%22')}")`;
    else d.classList.add('none');
    return d;
  }
  const dotOf = (f) => (!f.online ? 'off' : f.lite && f.lite.s === 'playing' ? 'on' : f.lite && f.lite.s === 'paused' ? 'idle' : 'on');
  const lineOf = (f) => {
    if (!f.online) return f.seen ? `Last on ${ago(f.seen)}` : 'Offline';
    const l = f.lite || {};
    if (l.along && l.along.startsWith('with ')) return `🎧 ${l.along}${l.t ? ` · ${l.t}` : ''}`;
    if (l.t) return `${l.s === 'paused' ? '⏸' : '▶'} ${l.t}${l.a ? ` · ${l.a}` : ''}`;
    return 'Online · nothing playing';
  };

  // ---------- The window ----------
  function build() {
    modal = h('div', 'set-modal fr-modal hidden');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-label', 'Friends');
    const back = h('div', 'set-backdrop');
    back.onclick = close;
    win = h('div', 'set-win fr-win');
    const head = h('div', 'set-head');
    const t = h('h2', 'set-h1', 'Friends');
    const x = btn('✕', 'ghost small fr-x', 'Close (Esc)');
    x.setAttribute('aria-label', 'Close');
    x.onclick = close;
    head.append(t, h('span', 'set-saved fr-code'), x);
    const body = h('div', 'fr-body-wrap');
    listEl = h('aside', 'fr-list');
    profEl = h('section', 'fr-prof');
    body.append(listEl, profEl);
    win.append(head, body);
    modal.append(back, win);
    document.body.append(modal);
    modal.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } });
  }
  let from = null; // (what opened it gets the focus back)
  function open(id, wantTab) {
    if (!modal) build();
    if (modal.classList.contains('hidden')) from = document.activeElement;
    if (id) sel = id;
    if (wantTab) tab = wantTab;
    document.documentElement.classList.add('set-open');
    modal.classList.remove('hidden');
    requestAnimationFrame(() => modal.classList.add('in'));
    api.friendsGet().then((v) => { view = v; paint(); });
    loadMe();
    win.querySelector('.fr-x').focus({ preventScroll: true });
  }
  function close() {
    if (!modal) return;
    modal.classList.remove('in');
    modal.classList.add('hidden');
    if (!document.querySelector('.set-modal:not(.hidden)')) document.documentElement.classList.remove('set-open');
    (from && from.isConnected && from !== document.body ? from : fb).focus({ preventScroll: true });
  }
  fb.addEventListener('click', () => open());

  function paint() {
    paintButton();
    if (!modal || modal.classList.contains('hidden')) return;
    win.querySelector('.fr-code').textContent = view.me ? `Your friend code: ${view.me.code}` : '';
    paintList();
    paintProfile();
  }
  function paintList() {
    listEl.textContent = '';
    const top = h('div', 'fr-list-h');
    top.append(h('b', null, 'Friends'), h('span', null, `${view.friends.filter((f) => f.online).length} online`));
    listEl.append(top);
    // Asking you.
    for (const r of view.incoming) {
      const row = h('div', 'fr-ask');
      row.append(h('span', null, `🤝 ${r.name} wants to be friends`));
      const yes = btn('Accept', 'primary small'), no = btn('No');
      yes.onclick = async () => { view = await api.friendsAnswer(r.id, true); paint(); };
      no.onclick = async () => { view = await api.friendsAnswer(r.id, false); paint(); };
      const acts = h('span', 'fr-ask-acts');
      acts.append(yes, no);
      row.append(acts);
      listEl.append(row);
    }
    // You: your own profile, as friends see it.
    {
      const b = h('button', `fr-row fr-me${sel === ME ? ' sel' : ''}`);
      b.type = 'button';
      const av = h('span', 'fr-av');
      av.append(pic({ sheet: me && me.sheet }, true));
      const tx = h('span', 'fr-tx');
      tx.append(h('b', null, 'You'), h('small', null, 'Your profile, as friends see it'));
      b.append(av, tx, h('span', 'fr-lv', me && me.lv ? `Lv ${me.lv}` : ''));
      b.onclick = () => { sel = ME; paint(); loadMe(); };
      listEl.append(b);
    }
    if (!view.friends.length) listEl.append(h('p', 'fr-empty', view.on ? 'No friends yet: + Add a friend below.' : 'Your Discord bot is off: friends need it (Settings → Discord bot).'));
    for (const f of view.friends) {
      const b = h('button', `fr-row${f.id === sel ? ' sel' : ''}`);
      b.type = 'button';
      const av = h('span', 'fr-av');
      av.append(pic(f, true), h('i', `fr-dot ${dotOf(f)}`));
      if (!f.online) av.classList.add('off');
      const tx = h('span', 'fr-tx');
      tx.append(h('b', null, f.name), h('small', null, lineOf(f)));
      b.append(av, tx, f.unread ? h('span', 'fr-unread', String(f.unread)) : h('span', 'fr-lv', f.lite && f.lite.lv ? `Lv ${f.lite.lv}` : ''));
      if (f.unread) b.title = `${f.unread} new message${f.unread === 1 ? '' : 's'}`;
      b.onclick = () => { const was = sel; sel = f.id; if (f.unread) tab = 'chat'; else if (was !== f.id) tab = 'profile'; paint(); load(f.id); };
      listEl.append(b);
    }
    for (const o of view.outgoing) listEl.append(h('p', 'fr-out', `⏳ Asked ${o.name}`));
    const foot = h('div', 'fr-foot');
    const add = btn('+ Add a friend');
    add.onclick = addDialog;
    add.disabled = !view.on;
    foot.append(add);
    listEl.append(foot);
  }

  // ---------- A profile ----------
  const loading = new Set();
  async function load(id) {
    if (loading.has(id)) return;
    loading.add(id);
    paintProfile();
    try { await api.friendsProfile(id); } finally { loading.delete(id); }
    view = await api.friendsGet();
    paint();
  }
  async function loadMe() { me = await api.friendsMe().catch(() => null); if (sel === ME) paint(); else paintList(); }
  function paintProfile() {
    // (the chat open on the same friend: only its top line changes, so what you're typing stays)
    const f0 = sel !== ME && view.friends.find((x) => x.id === sel);
    if (tab === 'chat' && f0 && chat && chat.fid === f0.id && chat.root.isConnected) { paintChatHead(f0); paintTabs(f0); return; }
    profEl.textContent = '';
    if (sel === ME || (!sel && !view.friends.length)) { sel = ME; paintMe(); return; }
    const f = view.friends.find((x) => x.id === sel) || view.friends[0];
    if (!f) { profEl.append(h('p', 'fr-empty', 'Your friends\' Nabbits show up here: what they play, their playlists, and Join and Request a song.')); return; }
    if (f.id !== sel) { sel = f.id; if (!f.full) load(f.id); }
    // Profile | Chat
    const tabs = h('div', 'fr-tabs');
    tabs.setAttribute('role', 'tablist');
    profEl.append(tabs);
    paintTabs(f);
    if (tab === 'chat') renderChat(f); else { chat = null; renderProfile(f, false); }
  }
  function paintTabs(f) {
    const tabs = profEl.querySelector('.fr-tabs');
    if (!tabs) return;
    tabs.textContent = '';
    for (const [k, label] of [['profile', 'Profile'], ['chat', `💬 Chat${f.unread && tab !== 'chat' ? ` (${f.unread})` : ''}`]]) {
      const b = btn(label, `fr-tab${tab === k ? ' sel' : ''}`);
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', String(tab === k));
      b.onclick = () => { if (tab === k) return; tab = k; chat = null; paintProfile(); };
      tabs.append(b);
    }
  }

  // ---------- Chat: your messages with a friend (main.js sends them through your Nabbits) ----------
  let tab = 'profile', chat = null; // chat: { fid, root, list, input, msgs, emotes }
  const drafts = new Map(); // friend → what you'd typed
  const tm = (t) => { const d = new Date(t), td = new Date(); const hm = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }); return d.toDateString() === td.toDateString() ? hm : `${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} ${hm}`; };
  async function renderChat(f) {
    const root = h('div', 'fr-chat');
    const head = h('div', 'fr-chat-head');
    const list = h('div', 'fr-chat-list');
    list.setAttribute('role', 'log');
    list.setAttribute('aria-live', 'polite');
    for (const ev of ['wheel', 'pointerdown', 'keydown']) list.addEventListener(ev, () => { if (chat) chat.stick = false; }, { passive: true });
    list.setAttribute('aria-label', `Messages with ${f.name}`);
    // The composer: text, Enter sends (Shift+Enter: a new line); the song you're on; an emote.
    const form = h('form', 'fr-chat-form');
    const input = h('textarea', 'fr-chat-in');
    input.rows = 1;
    input.placeholder = `Message ${f.name}`;
    input.value = drafts.get(f.id) || '';
    input.setAttribute('aria-label', `Message ${f.name}`);
    // (as tall as what's typed, up to 120 px: then it scrolls; its border counted, so no scroll bar before)
    const grow = () => { input.style.height = 'auto'; const want = input.scrollHeight + (input.offsetHeight - input.clientHeight); input.style.height = `${Math.min(120, want)}px`; input.style.overflowY = want > 120 ? 'auto' : 'hidden'; };
    input.oninput = () => { drafts.set(f.id, input.value); grow(); };
    input.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); } };
    const send = btn('Send', 'primary small');
    send.type = 'submit';
    const song = btn('🎵', 'ghost small fr-chat-song', 'Share the song you\'re on');
    song.setAttribute('aria-label', 'Share the song you\'re on');
    song.onclick = () => {
      const P = window.Player, n = P && P.songNow ? P.songNow() : null;
      if (!n || !n.title) { toast('Nothing playing to share'); return; }
      sendMsg(f, { song: { t: n.title, a: n.artist || '', al: n.album || '' }, text: input.value });
    };
    const emo = btn('😀', 'ghost small fr-chat-emo', 'Send an emote');
    emo.setAttribute('aria-label', 'Send an emote');
    emo.onclick = (e) => emotePick(e.currentTarget, (x) => sendMsg(f, { emote: x }));
    const clip = btn('📎', 'ghost small fr-chat-file', 'Send a picture or clip');
    clip.setAttribute('aria-label', 'Send a picture or clip');
    clip.onclick = async () => { const o = api.friendsFilePick && await api.friendsFilePick(); if (o) fileDialog(o, f.id); };
    form.append(emo, song, ...(api.friendsFilePick ? [clip] : []), input, send);
    form.onsubmit = (e) => { e.preventDefault(); const t = input.value.trim(); if (t) sendMsg(f, { text: t }); };
    root.append(head, list, form);
    profEl.append(root);
    chat = { fid: f.id, root, list, input, head, msgs: [], emotes: [] };
    paintChatHead(f);
    const r = await api.friendsChatGet(f.id, true).catch(() => ({ msgs: [] }));
    if (!chat || chat.fid !== f.id) return;
    chat.msgs = r.msgs || []; chat.emotes = r.emotes || [];
    input.maxLength = r.max || 500;
    paintMsgs(true);
    grow();
    input.focus({ preventScroll: true });
  }
  function paintChatHead(f) {
    if (!chat) return;
    chat.head.textContent = '';
    const av = h('span', 'fr-av');
    av.append(pic(f, true), h('i', `fr-dot ${dotOf(f)}`));
    const tx = h('span', 'fr-tx');
    tx.append(h('b', null, f.name), h('small', null, f.online ? lineOf(f) : `${lineOf(f)} · messages go when their Nabbit's on`));
    const more = btn('⋯', 'ghost small', 'More');
    more.setAttribute('aria-label', 'More: Clear chat');
    more.onclick = (e) => {
      const m = h('div', 'fr-menu');
      const c = btn('Clear chat (on this computer)', 'ghost small');
      c.onclick = async () => { m.remove(); await api.friendsChatClear(f.id); chat.msgs = []; paintMsgs(true); };
      m.append(c);
      Object.assign(m.style, { left: `${Math.min(e.clientX, innerWidth - 240)}px`, top: `${e.clientY + 6}px` });
      document.body.append(m);
      setTimeout(() => addEventListener('pointerdown', function off(ev) { if (!m.contains(ev.target)) { m.remove(); removeEventListener('pointerdown', off, true); } }, true));
      c.focus();
    };
    chat.head.append(av, tx, more);
  }
  async function sendMsg(f, d) {
    const r = await api.friendsChatSend(f.id, d).catch((e) => ({ error: e.message }));
    if (r.error) { toast(r.error); return; }
    if (d.text != null) { drafts.delete(f.id); if (chat && chat.fid === f.id) { chat.input.value = ''; chat.input.dispatchEvent(new Event('input')); } }
    if (chat && chat.fid === f.id) { chat.msgs.push(r.msg); paintMsgs(true); chat.input.focus({ preventScroll: true }); }
    if (r.queued) toast(`${f.name}'s Nabbit is off: it'll go when it's back on`);
  }
  // The messages: theirs on the left, yours on the right; a song as a card (▶ play your own copy, or
  // YouTube Music's); an emote big; reactions under; the day between days.
  function paintMsgs(toEnd) {
    const L = chat.list, atEnd = L.scrollHeight - L.scrollTop - L.clientHeight < 40;
    L.textContent = '';
    if (!chat.msgs.length) L.append(h('p', 'fr-empty', 'No messages yet. Say hi, share the song you\'re on (🎵), send a picture or clip (📎), or an emote (😀).'));
    let day = '';
    for (const m of chat.msgs) {
      const d = new Date(m.at).toDateString();
      if (d !== day) { day = d; L.append(h('div', 'fr-chat-day', d === new Date().toDateString() ? 'Today' : new Date(m.at).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }))); }
      const row = h('div', `fr-msg${m.me ? ' me' : ''}${m.emote ? ' emote' : ''}`);
      const bub = h('div', 'fr-bub');
      if (m.emote) bub.append(h('span', 'fr-emote', m.emote));
      if (m.song) {
        const c = h('div', 'fr-msg-song');
        c.append(h('b', null, `🎵 ${m.song.t}`), h('small', null, [m.song.a, m.song.al].filter(Boolean).join(' · ')));
        const acts = h('span', 'fr-msg-song-acts');
        const q = [m.song.a, m.song.t].filter(Boolean).join(' ');
        const play = btn('▶ Play', 'ghost small'), add = btn('+ Queue', 'ghost small');
        const go = async (how, b) => {
          const P = window.Player;
          if (!P || !P.findSong) return;
          b.disabled = true;
          const t = await P.findSong(q).catch(() => null);
          b.disabled = false;
          if (!t) { toast(`Couldn't find ${m.song.t}`); return; }
          P.playSong(t, how);
          if (how !== 'play') toast(`Added to the queue: ${m.song.t}`);
        };
        play.onclick = () => go('play', play);
        add.onclick = () => go('end', add);
        acts.append(play, add);
        c.append(acts);
        bub.append(c);
      }
      if (m.file) bub.append(fileCard(m));
      if (m.text) bub.append(h('div', 'fr-msg-text', m.text));
      row.append(bub);
      // Under it: when (yours: sending / not sent), reactions, and a button to react.
      const meta = h('div', 'fr-msg-meta');
      meta.append(h('span', null, tm(m.at)));
      if (m.me && m.st === 'pending') meta.append(h('span', 'fr-msg-st', m.file && !(view.friends.find((x) => x.id === chat.fid) || {}).online ? '· goes when their Nabbit\'s on' : '· sending…'));
      if (m.me && m.st === 'failed') {
        meta.append(h('span', 'fr-msg-st bad', `· ${m.why || 'not delivered'}`));
        if (m.file) { const again = btn('Send again', 'ghost small fr-again'); again.onclick = async () => { await api.friendsFileAgain(chat.fid, m.id); m.st = 'pending'; paintMsgs(false); }; meta.append(again); }
      }
      const re = m.re || {};
      for (const [who, e] of Object.entries(re)) { const r = h('span', `fr-re${who === 'me' ? ' mine' : ''}`, e); r.title = who === 'me' ? 'You reacted (click to take it back)' : 'They reacted'; if (who === 'me') { r.tabIndex = 0; r.onclick = () => reactTo(m, ''); } meta.append(r); }
      const rb = btn('☺+', 'ghost small fr-re-add', 'React');
      rb.setAttribute('aria-label', 'React');
      rb.onclick = (e) => emotePick(e.currentTarget, (x) => reactTo(m, re.me === x ? '' : x));
      meta.append(rb);
      row.append(meta);
      L.append(row);
    }
    chat.stick = !!(toEnd || atEnd); // (until you scroll up)
    if (chat.stick) L.scrollTop = L.scrollHeight;
  }
  // A picture or clip in the chat: shown right there; a click opens it, 💾 keeps it somewhere.
  const fileUrls = new Map();
  const mb = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);
  function fileCard(m) {
    const fid = chat.fid, c = h('div', 'fr-file'), v = h(m.file.k === 'video' ? 'video' : 'img');
    if (m.file.k === 'video') { v.controls = true; v.preload = 'metadata'; } else { v.alt = m.file.n; v.title = 'Open it'; v.onclick = () => act('open'); }
    const act = async (how) => { const r = await api.friendsFile(fid, m.id, how).catch((e) => ({ error: e.message })); if (r.error) toast(r.error); else if (how === 'save' && r.ok) toast('Saved'); };
    const show = (r) => { if (r && r.url) v.src = r.url; else { v.remove(); c.prepend(h('small', null, (r && r.error) || 'It isn\'t there any more.')); } };
    const had = fileUrls.get(m.id);
    if (had) show(had); else api.friendsFile(fid, m.id).then((r) => { if (r.url) { fileUrls.set(m.id, r); if (fileUrls.size > 40) fileUrls.delete(fileUrls.keys().next().value); } show(r); }, () => show(null));
    // (its size is known only once it's loaded: the chat stays at its end)
    const L = chat.list, end = () => { if (chat && chat.list === L && chat.stick) L.scrollTop = L.scrollHeight; };
    v.addEventListener('load', end); v.addEventListener('loadedmetadata', end);
    const row = h('div', 'fr-file-row'), name = h('span', null, m.file.n), save = btn('💾', 'ghost small', 'Save it somewhere'), op = btn('Open', 'ghost small');
    name.title = m.file.n; save.setAttribute('aria-label', 'Save it somewhere');
    save.onclick = () => act('save'); op.onclick = () => act('open');
    row.append(name, h('small', null, mb(m.file.s)), op, save);
    c.append(v, row);
    return c;
  }
  // Send a picture or clip: who it's for (already known from a chat's 📎), and a few words with it.
  async function fileDialog(o, to = '') {
    if (o.error) { toast(o.error); return; }
    view = await api.friendsGet();
    const { d, done } = sheetDialog(to ? 'Send it' : 'Send to a friend');
    d.classList.add('fr-send');
    const pre = h(o.kind === 'video' ? 'video' : 'img', 'fr-send-pic');
    if (o.url) { pre.src = o.url; if (o.kind === 'video') { pre.controls = true; pre.muted = true; } else pre.alt = ''; d.append(pre); }
    d.append(h('div', 'fr-send-name', `${o.name} · ${mb(o.size)}`));
    if (o.size > o.max) {
      d.append(h('p', 'fr-empty', `Friends can get files up to 10 MB, and this is ${mb(o.size)}.${o.kind === 'video' ? ' Compress it to 10 MB first, then send the smaller one.' : ' Convert it to JPG first, then send that one.'}`));
      const go = btn(o.kind === 'video' ? 'Open in Compressor' : 'Open in Converter', 'primary');
      go.onclick = () => { done(); close(); if (window.openToolFile) window.openToolFile({ tool: o.kind === 'video' ? 'compress' : 'convert', file: o.file }); };
      d.append(go); go.focus();
      return;
    }
    const friends = [...view.friends].sort((a, b) => Number(b.online) - Number(a.online));
    if (!view.on || !friends.length) { d.append(h('p', 'fr-empty', view.on ? 'No friends yet: + Add a friend, on the left.' : 'Your Discord bot is off: friends need it (Settings → Discord bot).')); return; }
    let who = to || (friends.length === 1 ? friends[0].id : '');
    const list = h('div', 'fr-send-list'), words = h('input'), send = btn('Send', 'primary'), note = h('div', 'fr-note-line');
    list.setAttribute('role', 'radiogroup'); list.setAttribute('aria-label', 'Friend');
    const mark = () => { for (const b of list.children) { const on = b.dataset.id === who; b.classList.toggle('sel', on); b.setAttribute('aria-checked', String(on)); } send.disabled = !who; };
    for (const f of friends) {
      const b = h('button', 'fr-row'), av = h('span', 'fr-av'), tx = h('span', 'fr-tx');
      b.type = 'button'; b.dataset.id = f.id; b.setAttribute('role', 'radio');
      av.append(pic(f, true), h('i', `fr-dot ${dotOf(f)}`)); if (!f.online) av.classList.add('off');
      tx.append(h('b', null, f.name), h('small', null, f.online ? 'Online' : 'Off: it goes when their Nabbit\'s on'));
      b.append(av, tx);
      b.onclick = () => { who = f.id; mark(); words.focus(); };
      list.append(b);
    }
    if (!to) d.append(list);
    words.type = 'text'; words.maxLength = 500; words.placeholder = 'Say something with it (or don\'t)'; words.setAttribute('aria-label', 'Message');
    note.setAttribute('role', 'status');
    const row = h('div', 'fr-in-row'); row.append(words, send);
    send.onclick = async () => {
      if (!who) return;
      send.disabled = true; note.textContent = 'Sending…';
      const r = await api.friendsFileSend(who, o.offer, words.value).catch((e) => ({ error: e.message }));
      if (r.error) { note.textContent = r.error; send.disabled = false; return; }
      done(); chat = null; open(who, 'chat');
      if (r.queued) toast('Their Nabbit is off: it\'ll go when it\'s back on');
    };
    words.addEventListener('keydown', (e) => { if (e.key === 'Enter') send.onclick(); });
    d.append(row, h('p', 'fr-send-hint', 'Only they can open it. It goes through your Nabbits, like the chat.'), note);
    mark();
    ((!to && !who && list.querySelector('button')) || words).focus();
  }
  if (api.onFriendFile) api.onFriendFile((o) => { if (o.error) { toast(o.error); return; } open(); document.querySelectorAll('.fr-dlg-wrap').forEach((x) => x.remove()); fileDialog(o); });
  async function reactTo(m, e) {
    const r = await api.friendsChatReact(chat.fid, m.id, e).catch(() => ({ error: 'Couldn\'t react' }));
    if (r.error) { toast(r.error); return; }
    m.re = { ...(m.re || {}) };
    if (e) m.re.me = e; else delete m.re.me;
    paintMsgs(false);
  }
  // The emote picker, by a button.
  function emotePick(by, pick) {
    document.querySelectorAll('.fr-emo-pick').forEach((x) => x.remove());
    const m = h('div', 'fr-emo-pick');
    m.setAttribute('role', 'menu');
    for (const e of (chat && chat.emotes.length ? chat.emotes : ['👋', '❤️', '😂', '🔥', '👍', '🎵', '😮', '😢'])) {
      const b = btn(e, 'ghost small');
      b.setAttribute('role', 'menuitem');
      b.onclick = () => { m.remove(); pick(e); };
      m.append(b);
    }
    const r = by.getBoundingClientRect();
    Object.assign(m.style, { left: `${Math.max(6, Math.min(r.left, innerWidth - 300))}px`, top: `${Math.max(6, r.top - 46)}px` });
    document.body.append(m);
    m.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); m.remove(); by.focus(); } });
    setTimeout(() => addEventListener('pointerdown', function off(ev) { if (!m.contains(ev.target)) { m.remove(); removeEventListener('pointerdown', off, true); } }, true));
    m.querySelector('button').focus();
  }
  // A message came (or yours got there, or a reaction): into the chat if it's open on them, else a
  // note at the bottom right (click: open the chat).
  api.onFriendsChat && api.onFriendsChat(async (ev) => {
    const showing = modal && !modal.classList.contains('hidden') && tab === 'chat' && chat && chat.fid === ev.id;
    if (showing) {
      const r = await api.friendsChatGet(ev.id, true).catch(() => null);
      if (r && chat && chat.fid === ev.id) { chat.msgs = r.msgs || []; paintMsgs(false); }
      return;
    }
    if (ev.update || !ev.msg) return;
    msgNote(ev);
  });
  function msgNote(ev) {
    let box = document.querySelector('.fr-notes');
    if (!box) { box = h('div', 'fr-notes'); box.setAttribute('aria-live', 'polite'); document.body.append(box); }
    const f = view.friends.find((x) => x.id === ev.id) || { id: ev.id, name: ev.name };
    const m = ev.msg;
    const n = h('button', 'fr-note');
    n.type = 'button';
    const av = h('span', 'fr-av');
    av.append(pic(f, true));
    const tx = h('span', 'fr-tx');
    tx.append(h('b', null, f.name || ev.name), h('small', null, m.emote ? m.emote : m.song ? `🎵 ${m.song.t}${m.song.a ? ` · ${m.song.a}` : ''}` : m.file ? `${m.file.k === 'video' ? '🎬 A clip' : '🖼️ A picture'}${m.text ? `: ${m.text}` : ''}` : m.text));
    n.append(av, tx);
    n.title = 'Open the chat';
    n.onclick = () => { n.remove(); open(ev.id, 'chat'); };
    box.append(n);
    while (box.children.length > 3) box.firstChild.remove();
    setTimeout(() => { n.classList.add('out'); setTimeout(() => n.remove(), 300); }, 7000);
  }
  function renderProfile(f, mine) {
    const P = f.full || {}, l = f.lite || P;
    // Their Nabbit on the floor, and who they are.
    const top = h('div', 'fr-top');
    const stage = h('div', 'fr-stage');
    stage.append(pic(f, false));
    const who = h('div', 'fr-who');
    const name = h('div', 'fr-name');
    name.append(h('h3', null, f.name), h('span', `fr-pill ${dotOf(f)}`, !f.online ? 'Offline' : l.s === 'playing' ? 'Playing' : l.s === 'paused' ? 'Paused' : 'Online'));
    if (mine) name.append(h('span', 'fr-pill you', 'You'));
    who.append(name);
    const meta = [l.lv ? `Level ${l.lv}` : '', P.since ? `Listening with Nabbit since ${new Date(P.since).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}` : '', mine ? `${view.friends.length} friend${view.friends.length === 1 ? '' : 's'}` : `Friends since ${new Date(f.since || Date.now()).toLocaleDateString()}`].filter(Boolean).join(' · ');
    who.append(h('div', 'fr-meta', meta));
    // What's on.
    const now = h('div', 'fr-now');
    if (f.online && l.t) {
      now.append(h('div', 'fr-k', l.along && l.along.startsWith('with ') ? `Listening along ${l.along}` : l.s === 'paused' ? 'Paused' : 'Now playing'), h('div', 'fr-song', l.t), h('div', 'fr-art', [l.a, l.al].filter(Boolean).join(' · ')));
      if (l.len) {
        const bar = h('div', 'fr-bar'), fill = h('i');
        fill.style.width = `${Math.min(100, Math.round(((l.pos || 0) / l.len) * 100))}%`;
        bar.append(fill);
        const row = h('div', 'fr-time');
        row.append(h('span', null, mmss(l.pos)), bar, h('span', null, mmss(l.len)));
        now.append(row);
      }
    } else now.append(h('div', 'fr-k', f.online ? 'Online' : 'Offline'), h('div', 'fr-art', f.online ? 'Nothing playing (or they keep it to themselves)' : `Last on ${ago(f.seen)}: Join and requests open when their Nabbit is on`));
    who.append(now);
    // Yours: edit what friends see, and your friend code. A friend's: Join, Request, ⋯
    const acts = h('div', 'fr-acts');
    if (mine) {
      const ed = btn('Edit what friends see', 'primary');
      ed.onclick = () => { close(); const g = $('st-dbot-friends'); if (g) g.scrollIntoView({ block: 'start' }); };
      const cp = btn(me && me.code ? 'Copy friend code' : 'Friend code: bot off', 'ghost');
      cp.disabled = !(me && me.code);
      cp.onclick = async () => { try { await navigator.clipboard.writeText(me.code); toast('Friend code copied: send it to a friend'); } catch { toast(me.code); } };
      acts.append(ed, cp);
      if (window.NabbitRoom) { const rm = btn('🏠 My room', 'ghost'); rm.onclick = () => { close(); window.NabbitRoom.open(); }; acts.append(rm); }
      who.append(acts);
      who.append(h('div', 'fr-meta', [l.join === false ? 'Joining is off' : 'Friends can join', l.req === false ? 'requests are off' : 'they can request songs'].join(' · ')));
      top.append(stage, who);
      profEl.append(top);
      renderRest(f, P, mine);
      return;
    }
    const join = btn('Join', 'primary');
    join.disabled = !f.online || l.join === false;
    join.title = l.join === false ? 'They don\'t take listeners right now' : 'Listen along: their songs, from your own files or YouTube Music';
    join.onclick = async () => { join.disabled = true; const r = await api.friendsJoin(f.id); toast(r.error || `🎧 Asked ${f.name} to listen along`); join.disabled = false; };
    const req = btn('🙋 Request a song', 'ghost');
    req.disabled = !f.online || l.req === false;
    req.onclick = () => requestDialog(f);
    // Their room (when they show it): to look around.
    let vr = null;
    if (P.room && window.NabbitRoom) {
      vr = btn('🏠 Visit room', 'ghost');
      vr.onclick = () => { close(); window.NabbitRoom.visit({ name: f.name, room: P.room, sheet: f.sheet }); };
    }
    const more = btn('⋯', 'ghost', 'More');
    more.setAttribute('aria-label', `More for ${f.name}: Remove friend, Block`);
    more.onclick = (e) => moreMenu(f, e.clientX, e.clientY);
    const msg = btn('💬 Message', 'ghost');
    msg.onclick = () => { tab = 'chat'; paintProfile(); };
    acts.append(join, req, msg, ...(vr ? [vr] : []), more);
    who.append(acts);
    top.append(stage, who);
    profEl.append(top);
    if (loading.has(f.id) && !f.full) profEl.append(h('p', 'fr-empty', 'Asking their Nabbit…'));
    renderRest(f, P, mine);
  }
  // Stats, top artists, playlists (the same for yours and a friend's; yours without the buttons).
  function renderRest(f, P, mine) {
    // Stats.
    if (P.stats) {
      const g = h('div', 'fr-stats');
      for (const [k, v] of [['Albums', P.stats.albums.toLocaleString()], ['Songs', P.stats.songs.toLocaleString()], ['Library', P.stats.bytes >= 1e12 ? `${(P.stats.bytes / 1e12).toFixed(2)} TB` : `${(P.stats.bytes / 1e9).toFixed(1)} GB`], ['Listened', fmtLong(P.stats.secs)]]) {
        const c = h('div', 'fr-stat');
        c.append(h('span', null, k), h('b', null, v));
        g.append(c);
      }
      profEl.append(g);
    }
    const cols = h('div', 'fr-cols');
    if (P.top && P.top.length) {
      const sec = h('div', 'fr-box');
      sec.append(h('h4', null, 'Top artists this week'));
      const max = P.top[0].plays || 1;
      for (const a of P.top) {
        const r = h('div', 'fr-ta');
        const ln = h('div', 'fr-ta-l');
        ln.append(h('span', null, a.n), h('span', 'dim', `${a.plays} plays`));
        const bar = h('div', 'fr-ta-bar'), fill = h('i');
        fill.style.width = `${Math.round((a.plays / max) * 100)}%`;
        bar.append(fill);
        r.append(ln, bar);
        sec.append(r);
      }
      cols.append(sec);
    }
    if (P.playlists) {
      const sec = h('div', 'fr-box wide');
      sec.append(h('h4', null, 'Playlists'));
      if (!P.playlists.length) sec.append(h('p', 'fr-empty', 'None shared.'));
      for (const pl of P.playlists) {
        const r = h('div', 'fr-pl');
        const tx = h('span', 'fr-tx');
        tx.append(h('b', null, pl.name), h('small', null, `${pl.count} songs${pl.collab ? ' · anyone can add' : ''}`));
        r.append(h('span', 'fr-pl-c'), tx);
        if (mine) { sec.append(r); continue; }
        if (pl.collab) { const a = btn('➕ Add a song'); a.disabled = !f.online; a.onclick = () => requestDialog(f, pl); r.append(a); }
        const sh = btn('🔀', 'ghost small', `Shuffle ${pl.name}`);
        sh.setAttribute('aria-label', `Shuffle ${pl.name}`);
        const pb = btn('▶', 'ghost small', `Play ${pl.name} (your files first, else YouTube Music)`);
        pb.setAttribute('aria-label', `Play ${pl.name}`);
        for (const [b, shuf] of [[pb, false], [sh, true]]) {
          b.disabled = !f.online;
          b.onclick = async () => { b.disabled = true; const r2 = await api.friendsPlPlay(f.id, pl.id, shuf); if (r2.error) toast(r2.error); b.disabled = false; };
        }
        r.append(sh, pb);
        sec.append(r);
      }
      cols.append(sec);
    }
    if (cols.childNodes.length) profEl.append(cols);
    if (f.full && !P.stats && !P.top && !P.playlists) profEl.append(h('p', 'fr-empty', mine ? 'You keep your stats and playlists to yourself (Edit what friends see).' : 'They keep their stats and playlists to themselves.'));
  }
  // Your profile: the same as a friend's, from what your Nabbit would send (your privacy toggles
  // applied), with Edit what friends see and your friend code in place of Join and Request.
  function paintMe() {
    if (!me) { profEl.append(h('p', 'fr-empty', 'Getting your profile…')); loadMe(); return; }
    const f = { id: ME, name: me.name || 'Your Nabbit', sheet: me.sheet, online: true, lite: me, full: me, since: 0 };
    renderProfile(f, true);
  }
  const toast = (t) => { if (window.Player && window.Player.toast) window.Player.toast(t); };

  // ⋯: Remove friend, Block.
  let menu = null;
  const closeMenu = () => { if (menu) { menu.remove(); menu = null; } };
  addEventListener('pointerdown', (e) => { if (menu && !menu.contains(e.target)) closeMenu(); }, true);
  function moreMenu(f, x, y) {
    closeMenu();
    menu = h('div', 'lp-ctx fr-menu');
    menu.setAttribute('role', 'menu');
    const item = (label, fn) => { const b = btn(label, 'lp-ctx-i'); b.setAttribute('role', 'menuitem'); b.onclick = () => { closeMenu(); fn(); }; menu.append(b); return b; };
    const first = item('Remove friend', async () => { view = await api.friendsRemove(f.id, false); sel = ''; paint(); toast(`Removed ${f.name}`); });
    item('Block', async () => { view = await api.friendsRemove(f.id, true); sel = ''; paint(); toast(`Blocked ${f.name}`); });
    document.body.append(menu);
    const r = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(4, Math.min(x, innerWidth - r.width - 4))}px`;
    menu.style.top = `${Math.max(4, Math.min(y, innerHeight - r.height - 4))}px`;
    first.focus({ preventScroll: true });
  }

  // ---------- Small dialogs inside the window ----------
  function sheetDialog(title) {
    const wrap = h('div', 'fr-dlg-wrap');
    const d = h('div', 'fr-dlg');
    d.setAttribute('role', 'dialog');
    d.setAttribute('aria-label', title);
    const head = h('div', 'fr-dlg-h');
    const x = btn('✕', 'ghost small');
    x.setAttribute('aria-label', 'Close');
    const done = () => wrap.remove();
    x.onclick = done;
    head.append(h('b', null, title), x);
    d.append(head);
    wrap.append(d);
    wrap.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); done(); } });
    win.append(wrap);
    return { d, done };
  }
  // + Add a friend: the Nabbits in the Nabbit server, or a friend code.
  async function addDialog() {
    const { d, done } = sheetDialog('Add a friend');
    const lab = h('label', 'fr-lab', 'Their friend code');
    const row = h('div', 'fr-in-row');
    const inp = h('input');
    inp.type = 'text';
    inp.placeholder = 'The long number under their Friends window';
    inp.id = 'fr-code-in';
    lab.htmlFor = 'fr-code-in';
    const go = btn('Ask', 'primary small');
    const note = h('div', 'fr-note');
    note.setAttribute('role', 'status');
    const ask = async (code) => {
      note.textContent = 'Asking…';
      const r = await api.friendsAdd(code);
      note.textContent = r.error || (r.friends ? `🤝 You and ${r.name} are friends` : `⏳ Asked ${r.name}: they'll see Accept / No in their Nabbit`);
      view = await api.friendsGet();
      paint();
    };
    go.onclick = () => ask(inp.value);
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') ask(inp.value); });
    row.append(inp, go);
    d.append(lab, row, note, h('div', 'fr-k', 'Nabbits in the Nabbit server'));
    const list = h('div', 'fr-cands');
    list.append(h('p', 'fr-empty', 'Looking…'));
    d.append(list);
    inp.focus();
    const r = await api.friendsCandidates();
    list.textContent = '';
    if (!r.list.length) list.append(h('p', 'fr-empty', r.why || 'Nobody new there yet.'));
    const asked = new Set(view.outgoing.map((o) => o.id));
    for (const c of r.list) {
      const rw = h('div', 'fr-cand');
      const b = btn(asked.has(c.id) ? 'Asked' : 'Add', 'ghost small');
      b.disabled = asked.has(c.id);
      b.onclick = async () => { b.disabled = true; await ask(c.id); b.textContent = 'Asked'; };
      rw.append(h('span', null, c.name), b);
      list.append(rw);
    }
    void done;
  }
  // Request a song (or, with pl, a song for their shared playlist).
  function requestDialog(f, pl) {
    const { d, done } = sheetDialog(pl ? `Add a song to ${pl.name}` : `Request a song from ${f.name}`);
    const lab = h('label', 'fr-lab', 'Song and artist');
    const inp = h('input');
    inp.type = 'text';
    inp.id = 'fr-req-in';
    inp.placeholder = 'Watercolour Pendulum';
    lab.htmlFor = 'fr-req-in';
    const go = btn(pl ? 'Add' : 'Send', 'primary small');
    const note = h('div', 'fr-note');
    note.setAttribute('role', 'status');
    const send = async () => {
      const q = inp.value.trim();
      if (q.length < 2) return;
      go.disabled = true;
      note.textContent = 'Sending…';
      const r = pl ? await api.friendsPlAdd(f.id, pl.id, q) : await api.friendsRequest(f.id, q);
      note.textContent = r.error || r.text;
      go.disabled = false;
    };
    go.onclick = send;
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') send(); });
    const row = h('div', 'fr-in-row');
    row.append(inp, go);
    d.append(lab, row, note, h('div', 'fr-hint', pl ? 'Found in their files first, then YouTube Music.' : `${f.name} says yes or no (or it goes straight into their queue if they let requests in). Their answer shows here.`));
    inp.focus();
    void done;
  }

  api.onFriends((v) => { view = v; paint(); });
  api.friendsGet().then((v) => { view = v; paint(); }).catch(() => {});
  window.Friends = { open, me: () => open(ME), chat: (id) => open(id, 'chat') };
})();
