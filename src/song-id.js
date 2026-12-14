// "What's this song?": listens to this PC's sound or the microphone for a few seconds and asks your
// own recognition service (AudD, ACRCloud or AudioTag; Settings → Song identification) what it is.
// The button sits in the search bar; there's also a global shortcut (Settings → Keyboard shortcuts).
(() => {
  const api = window.api;
  const $ = (id) => document.getElementById(id);
  const gs = document.querySelector('.titlebar .gs');
  if (!api || !api.songIdIdentify || !gs) return;
  const h = (tag, cls, ...kids) => { const n = document.createElement(tag); if (cls) n.className = cls; n.append(...kids.filter((k) => k != null && k !== '')); return n; };
  const RATE = 16000;
  const NAMES = { audd: 'AudD', acr: 'ACRCloud', audiotag: 'AudioTag' };

  let st = { service: 'audiotag', hasKey: false, hasSecret: false, host: '', secs: 12 };
  const ready = () => st.hasKey && (st.service !== 'acr' || (st.hasSecret && st.host));
  let src = 'pc';
  try { if (localStorage.getItem('nabbit.sidSrc') === 'mic') src = 'mic'; } catch { /* this PC */ }
  let hist = [];
  try { hist = JSON.parse(localStorage.getItem('nabbit.sidHistory') || '[]').filter((x) => x && x.title).slice(0, 30); } catch { hist = []; }
  const keepHist = () => { try { localStorage.setItem('nabbit.sidHistory', JSON.stringify(hist.slice(0, 30))); } catch { /* full */ } };

  // ---------- The button and its panel ----------
  const btn = h('button', 'gs-sid');
  btn.type = 'button';
  btn.title = 'What\'s this song? Listen and find out';
  btn.setAttribute('aria-label', 'What\'s this song?');
  btn.setAttribute('aria-haspopup', 'dialog');
  btn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12h2M7 8v8M11 5v14M15 9v6M19 7v10M21 12h0"/></svg>';
  gs.append(btn);
  // (a click on the button isn't a click on the search box)
  btn.addEventListener('mousedown', (e) => e.preventDefault());

  const pane = h('div', 'sid-pane hidden');
  pane.setAttribute('role', 'dialog');
  pane.setAttribute('aria-label', 'What\'s this song?');
  document.body.append(pane);
  let open = false;
  function place() {
    const r = btn.getBoundingClientRect();
    pane.style.top = `${Math.round(r.bottom + 6)}px`;
    pane.style.left = `${Math.round(Math.max(8, Math.min(window.innerWidth - pane.offsetWidth - 8, r.right - pane.offsetWidth)))}px`;
  }
  function show() { open = true; pane.classList.remove('hidden'); btn.setAttribute('aria-expanded', 'true'); paint(); place(); }
  function hide() { open = false; pane.classList.add('hidden'); btn.setAttribute('aria-expanded', 'false'); }
  btn.addEventListener('click', (e) => { e.stopPropagation(); if (open && !busy) hide(); else { show(); if (!busy && ready() && !last) listen(); } });
  document.addEventListener('mousedown', (e) => { if (open && !pane.contains(e.target) && e.target !== btn && !btn.contains(e.target)) hide(); });
  document.addEventListener('keydown', (e) => { if (open && e.key === 'Escape') hide(); });
  window.addEventListener('resize', () => { if (open) place(); });

  // state: idle | listening | asking ; last: the latest answer
  let busy = '', last = null, level = 0, progress = 0, stopNow = null;

  function toSettings() {
    hide();
    const tab = document.querySelector('.tab[data-tool="settings"]');
    if (tab) tab.click();
    setTimeout(() => { const g = $('st-sid'); if (g) { g.scrollIntoView({ block: 'start' }); g.classList.add('flash'); setTimeout(() => g.classList.remove('flash'), 1400); } }, 250);
  }
  const q = (s) => [s.artist, s.title].filter(Boolean).join(' ');
  async function playIt(s, b) {
    b.disabled = true;
    try {
      const l = await api.musicSearch(q(s), 'songs', 'ytmusic');
      const r = (l || [])[0];
      if (!r) { b.textContent = 'Not found'; return; }
      const it = typeof playItem === 'function' ? playItem(r) : r;
      hide();
      if (window.Player) { window.Player.toPlayer(); window.Player.play(it, [it]); }
    } catch { b.textContent = 'Couldn\'t play'; } finally { b.disabled = false; }
  }
  function searchIt(s) { hide(); if (window.GlobalSearch) window.GlobalSearch.search(q(s)); }

  function songCard(s, big) {
    const play = h('button', 'sid-b sid-play', 'Play');
    play.type = 'button';
    play.onclick = () => playIt(s, play);
    const find = h('button', 'sid-b', 'Search');
    find.type = 'button';
    find.onclick = () => searchIt(s);
    const copy = h('button', 'sid-b', 'Copy');
    copy.type = 'button';
    copy.title = 'Copy "Artist - Title"';
    copy.onclick = () => { navigator.clipboard.writeText([s.artist, s.title].filter(Boolean).join(' - ')).then(() => { copy.textContent = 'Copied'; }).catch(() => {}); };
    const sub = [s.artist, [s.album, s.year].filter(Boolean).join(' · ')].filter(Boolean);
    const card = h('div', big ? 'sid-song big' : 'sid-song',
      h('div', 'sid-tt', h('div', 'sid-t', s.title || 'Unknown'), ...sub.map((x) => h('div', 'sid-s', x))),
      h('div', 'sid-acts', play, find, big ? copy : null));
    if (!big || !window.Player || !window.Player.addSongsToPlaylist) return card;
    // Add to playlist: one of yours (found by name) or a new one; the song as YouTube Music has it.
    const add = h('button', 'sid-b sid-addpl', '+ Add to playlist');
    add.type = 'button';
    const pick = h('div', 'sid-pick hidden');
    add.onclick = () => {
      if (!pick.classList.contains('hidden')) { pick.classList.add('hidden'); return; }
      pick.textContent = '';
      const q = h('input', 'sid-pick-q');
      q.type = 'text'; q.placeholder = 'Find a playlist'; q.spellcheck = false;
      q.setAttribute('aria-label', 'Find a playlist');
      const box = h('div', 'sid-pick-l');
      const row = (label, id, cls = '') => {
        const b = h('button', `sid-pick-i ${cls}`, label);
        b.type = 'button';
        b.onclick = async () => {
          pick.classList.add('hidden');
          add.disabled = true; add.textContent = 'Adding…';
          try {
            if (!s.ytm) { const r = ((await api.musicSearch(q2(s), 'songs', 'ytmusic')) || [])[0]; s.ytm = r ? (typeof playItem === 'function' ? playItem(r) : r) : null; }
            if (!s.ytm) { add.textContent = 'Not found on YouTube Music'; return; }
            window.Player.addSongsToPlaylist(id, [s.ytm]);
            add.textContent = id ? `Added to ${label}` : 'Added to a new playlist';
          } catch { add.textContent = 'Couldn\'t add it'; } finally { add.disabled = false; }
        };
        box.append(b);
      };
      const fill = () => {
        box.textContent = '';
        const w = q.value.trim().toLowerCase();
        row('+ New playlist', null, 'sid-new');
        const pls = (window.Player.playlistList || []).filter((p) => !w || String(p.name).toLowerCase().includes(w));
        for (const p of pls.slice(0, 40)) row(p.name, p.id);
        if (!pls.length && w) box.append(h('div', 'sid-msg', 'No playlist by that name'));
      };
      q.addEventListener('input', fill);
      q.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { const b = box.querySelectorAll('.sid-pick-i')[1] || box.querySelector('.sid-pick-i'); if (b) b.click(); } if (e.key === 'Escape') pick.classList.add('hidden'); });
      pick.append(q, box);
      fill();
      pick.classList.remove('hidden');
      q.focus();
      if (open) place();
    };
    const wrap = h('div', 'sid-cardwrap', card, h('div', 'sid-acts sid-acts2', add), pick);
    return wrap;
  }
  const q2 = (s) => [s.artist, s.title].filter(Boolean).join(' ');

  function paint() {
    pane.textContent = '';
    const seg = h('div', 'sid-src');
    seg.setAttribute('role', 'radiogroup');
    seg.setAttribute('aria-label', 'Listen to');
    for (const [v, label, tip] of [['pc', 'This PC', 'What\'s playing on this computer (any app)'], ['mic', 'Microphone', 'What your microphone hears (a speaker, the radio, a room)']]) {
      const b = h('button', src === v ? 'on' : '', label);
      b.type = 'button'; b.title = tip;
      b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(src === v));
      b.disabled = !!busy;
      b.onclick = () => { src = v; try { localStorage.setItem('nabbit.sidSrc', v); } catch { /* fine */ } paint(); };
      seg.append(b);
    }
    pane.append(h('div', 'sid-head', h('b', '', 'What\'s this song?'), seg));

    if (!ready()) {
      const go = h('button', 'sid-b sid-play', 'Set it up');
      go.type = 'button'; go.onclick = toSettings;
      pane.append(h('p', 'sid-msg', 'Song identification uses your own key from a recognition service (AudioTag has a free monthly allowance; AudD and ACRCloud give free trials). Add one in Settings → Song identification.'), h('div', 'sid-acts', go));
    } else {
      const ring = h('button', `sid-go${busy ? ` ${busy}` : ''}`);
      ring.type = 'button';
      ring.style.setProperty('--p', String(progress));
      ring.style.setProperty('--lv', String(level));
      ring.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12h2M7 8v8M11 5v14M15 9v6M19 7v10M21 12h0"/></svg>';
      ring.setAttribute('aria-label', busy === 'listening' ? 'Stop listening and look it up' : busy ? 'Looking it up' : 'Listen');
      ring.disabled = busy === 'asking';
      ring.onclick = () => { if (busy === 'listening' && stopNow) stopNow(); else if (!busy) listen(); };
      const words = busy === 'listening' ? (src === 'pc' ? 'Listening to this PC…' : 'Listening…') : busy === 'asking' ? `Asking ${NAMES[st.service]}…` : last ? 'Listen again' : 'Click to listen';
      pane.append(h('div', 'sid-live', ring, h('div', 'sid-status', words, busy === 'listening' ? h('span', 'sid-hint', 'Click again to stop early') : null)));
      if (last && !busy) {
        if (last.song) pane.append(songCard(last.song, true));
        else pane.append(h('p', `sid-msg${last.error ? ' err' : ''}`, last.error || 'No match. Try again with the music louder or clearer, or a different part of the song.'));
        if (last.error && last.badKey) { const go = h('button', 'sid-b', 'Settings'); go.type = 'button'; go.onclick = toSettings; pane.append(h('div', 'sid-acts', go)); }
      }
    }
    paintKeep();
    const older = hist.filter((x) => !(last && last.song && x.at === last.song.at));
    if (older.length && !set.list.length) {
      const list = h('div', 'sid-hist');
      for (const s of older.slice(0, 8)) list.append(songCard(s, false));
      const clr = h('button', 'sid-clear', 'Clear');
      clr.type = 'button'; clr.title = 'Forget the songs found before';
      clr.onclick = () => { hist = last && last.song ? [last.song] : []; keepHist(); paint(); };
      pane.append(h('div', 'sid-hh', h('span', '', 'Found before'), clr), list);
    }
    pane.append(h('div', 'sid-by', `By ${NAMES[st.service]} · ${st.secs} seconds of sound, sent only to them`));
    if (open) place();
  }
  // (light repaint while listening: just the ring)
  function paintRing() {
    const r = pane.querySelector('.sid-go');
    if (!r) return;
    r.style.setProperty('--p', String(progress));
    r.style.setProperty('--lv', String(level));
  }

  // ---------- Listening ----------
  async function capture() {
    if (src === 'mic') return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 } });
    await api.songIdArm();
    const s = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
    for (const t of s.getVideoTracks()) { t.stop(); s.removeTrack(t); }
    if (!s.getAudioTracks().length) throw new Error('nopc');
    return s;
  }
  function record(stream, secs) {
    return new Promise((resolve) => {
      const ctx = new AudioContext({ sampleRate: RATE });
      const node = ctx.createMediaStreamSource(stream);
      const proc = ctx.createScriptProcessor(4096, 2, 1);
      const mute = ctx.createGain();
      mute.gain.value = 0;
      const want = secs * RATE, out = new Float32Array(want);
      let n = 0, done = false, sum = 0;
      const finish = () => {
        if (done) return;
        done = true;
        try { proc.disconnect(); node.disconnect(); } catch { /* gone */ }
        for (const t of stream.getTracks()) t.stop();
        ctx.close().catch(() => {});
        resolve({ pcm: out.subarray(0, n), rms: Math.sqrt(sum / Math.max(1, n)) });
      };
      stopNow = () => { if (n > RATE * 5) finish(); };
      proc.onaudioprocess = (e) => {
        if (done) return;
        const ib = e.inputBuffer, ch = ib.numberOfChannels;
        const a = ib.getChannelData(0), b = ch > 1 ? ib.getChannelData(1) : a;
        let pk = 0;
        for (let i = 0; i < a.length && n < want; i++) { const v = (a[i] + b[i]) / 2; out[n++] = v; sum += v * v; const m = Math.abs(v); if (m > pk) pk = m; }
        level = Math.min(1, pk * 1.6);
        progress = n / want;
        paintRing();
        if (n >= want) finish();
      };
      node.connect(proc); proc.connect(mute); mute.connect(ctx.destination);
      setTimeout(finish, secs * 1000 + 4000); // (never stuck)
    });
  }
  function wav(pcm) {
    // a little louder when quiet (not past full scale), as 16-bit mono
    let pk = 0;
    for (let i = 0; i < pcm.length; i++) { const m = Math.abs(pcm[i]); if (m > pk) pk = m; }
    const g = pk > 0 && pk < 0.5 ? Math.min(8, 0.9 / pk) : 1;
    const b = new ArrayBuffer(44 + pcm.length * 2), v = new DataView(b);
    const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    str(0, 'RIFF'); v.setUint32(4, 36 + pcm.length * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, RATE, true);
    v.setUint32(28, RATE * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, pcm.length * 2, true);
    for (let i = 0; i < pcm.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i] * g)) * 0x7fff, true);
    return b;
  }
  function tell(r) {
    if (document.hasFocus()) return;
    const body = r.song ? [r.song.title, r.song.artist].filter(Boolean).join(' — ') : (r.error || 'No match');
    try { new Notification(r.song ? 'That song is' : 'What\'s this song?', { body, silent: true }); } catch { /* none */ }
  }
  async function listen(auto = false) {
    if (busy) return;
    if (!ready()) { if (!auto) show(); return; }
    busy = 'listening'; last = null; level = 0; progress = 0;
    paint();
    let r;
    try {
      const stream = await capture();
      const got = await record(stream, st.secs);
      stopNow = null;
      if (got.pcm.length < RATE * 5) r = { error: 'Not enough sound was recorded' };
      else if (got.rms < 0.0015) r = { error: src === 'pc' ? 'Nothing was playing on this PC (it was silent).' : 'The microphone heard nothing. Check it\'s on and close enough.' };
      else {
        busy = 'asking'; paint();
        r = await api.songIdIdentify(wav(got.pcm));
      }
    } catch (e) {
      r = { error: e && e.message === 'nopc' ? 'Couldn\'t hear this PC\'s sound. Try the microphone instead.' : e && /Permission|NotAllowed/i.test(e.name + e.message) ? (src === 'mic' ? 'Nabbit isn\'t allowed to use the microphone (Windows Settings → Privacy → Microphone).' : 'Couldn\'t listen to this PC.') : `Couldn't listen (${(e && e.message) || 'error'})` };
    }
    stopNow = null;
    busy = ''; progress = 0; level = 0;
    r = r || { error: 'No answer' };
    if (r.song) { r.song.at = Date.now(); r.song.src = src; hist = [r.song, ...hist.filter((x) => !(x.title === r.song.title && x.artist === r.song.artist))].slice(0, 30); keepHist(); }
    last = r;
    if (keepOn) { setAdd(r); schedule(); }
    if (!auto) tell(r);
    if (!auto && !open && document.hasFocus()) show(); else paint();
  }

  // ---------- Keep listening: a tracklist of a radio stream or a long mix ----------
  // Listens every few minutes (one clip each time) while it's on, and lists each new song with when it
  // came on. Saved as a Nabbit playlist (each song found on YouTube Music) or copied as text.
  let keepOn = false, every = 2, nextAt = 0, keepTimer = 0, tickTimer = 0;
  try { const v = Number(localStorage.getItem('nabbit.sidEvery')); if ([1, 2, 3, 5].includes(v)) every = v; } catch { /* 2 */ }
  let set = { started: 0, list: [] }; // list: [{ title, artist, album, year, at }]
  try { const x = JSON.parse(localStorage.getItem('nabbit.sidSet') || 'null'); if (x && Array.isArray(x.list)) set = { started: Number(x.started) || 0, list: x.list.filter((s) => s && s.title).slice(0, 500) }; } catch { /* empty */ }
  const keepSet = () => { try { localStorage.setItem('nabbit.sidSet', JSON.stringify(set)); } catch { /* full */ } };
  const sameSong = (a, b) => a && b && String(a.title).toLowerCase() === String(b.title).toLowerCase() && String(a.artist).toLowerCase() === String(b.artist).toLowerCase();
  function setAdd(r) {
    if (!r || !r.song) return;
    const lastOne = set.list[set.list.length - 1];
    if (sameSong(lastOne, r.song)) return; // still the same song
    if (!set.started) set.started = r.song.at;
    set.list.push({ title: r.song.title, artist: r.song.artist, album: r.song.album, year: r.song.year, at: r.song.at });
    keepSet();
  }
  function schedule() {
    clearTimeout(keepTimer);
    if (!keepOn) return;
    nextAt = Date.now() + every * 60000;
    keepTimer = setTimeout(() => { if (keepOn) listen(true); }, every * 60000);
  }
  function setKeep(on) {
    keepOn = !!on;
    clearTimeout(keepTimer); clearInterval(tickTimer);
    btn.classList.toggle('keep', keepOn);
    if (keepOn) {
      if (!set.list.length) set.started = Date.now();
      if (!busy) listen(true); else schedule();
      tickTimer = setInterval(() => { const c = pane.querySelector('.sid-next'); if (c) c.textContent = nextIn(); }, 1000);
    }
    paint();
  }
  const clockOf = (ms) => { const s = Math.max(0, Math.round(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`; };
  const nextIn = () => (busy ? 'listening now…' : `next in ${clockOf(Math.max(0, nextAt - Date.now()))}`);
  const setText = () => set.list.map((x) => `${clockOf(x.at - set.started)} ${[x.artist, x.title].filter(Boolean).join(' - ')}`).join('\n');
  async function saveSet(b) {
    if (!set.list.length || !window.Player || !window.Player.createStreamPlaylist) return;
    b.disabled = true;
    const items = [];
    let k = 0;
    for (const x of set.list) {
      b.textContent = `Finding ${++k} of ${set.list.length}…`;
      try { const r = ((await api.musicSearch([x.artist, x.title].filter(Boolean).join(' '), 'songs', 'ytmusic')) || [])[0]; if (r && r.url) items.push(typeof playItem === 'function' ? playItem(r) : r); } catch { /* left out */ }
    }
    const d = new Date(set.started || Date.now());
    const pl = items.length ? window.Player.createStreamPlaylist(`Tracklist ${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} ${d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`, items) : null;
    b.disabled = false;
    b.textContent = pl ? `Saved (${pl.count})` : 'Nothing found';
    if (pl && window.Player.toast) window.Player.toast(`Made “${pl.name}” with ${pl.count} song${pl.count === 1 ? '' : 's'}${items.length < set.list.length ? ` (${set.list.length - items.length} not found)` : ''}`);
  }
  function paintKeep() {
    if (!ready()) return;
    const row = h('div', 'sid-keep');
    const k = h('button', `sid-b${keepOn ? ' sid-play' : ''}`, keepOn ? 'Stop listening' : 'Keep listening');
    k.type = 'button';
    k.title = 'For a radio stream or a long mix: listens every few minutes and lists each song as it comes on';
    k.onclick = () => setKeep(!keepOn);
    const ev = h('select', 'sid-every');
    ev.setAttribute('aria-label', 'How often');
    for (const m of [1, 2, 3, 5]) ev.append(new Option(`every ${m} min`, String(m)));
    ev.value = String(every);
    ev.onchange = () => { every = Number(ev.value) || 2; try { localStorage.setItem('nabbit.sidEvery', String(every)); } catch { /* this time */ } if (keepOn && !busy) schedule(); };
    row.append(k, ev);
    if (keepOn) row.append(h('span', 'sid-next', nextIn()));
    pane.append(row);
    if (!set.list.length) return;
    const list = h('ol', 'sid-set');
    for (const x of set.list.slice(-50)) list.append(h('li', '', h('span', 'sid-at', clockOf(x.at - set.started)), h('span', 'sid-st', [x.artist, x.title].filter(Boolean).join(' — '))));
    const save = h('button', 'sid-b', 'Save as playlist');
    save.type = 'button'; save.title = 'Each song found on YouTube Music, as a Nabbit playlist that streams them';
    save.onclick = () => saveSet(save);
    const copy = h('button', 'sid-b', 'Copy');
    copy.type = 'button'; copy.title = 'Copy the tracklist (time, artist - title)';
    copy.onclick = () => navigator.clipboard.writeText(setText()).then(() => { copy.textContent = 'Copied'; }).catch(() => {});
    const clr = h('button', 'sid-clear', 'Clear');
    clr.type = 'button'; clr.title = 'Start a new tracklist';
    clr.onclick = () => { set = { started: keepOn ? Date.now() : 0, list: [] }; keepSet(); paint(); };
    pane.append(h('div', 'sid-hh', h('span', '', `Tracklist · ${set.list.length} song${set.list.length === 1 ? '' : 's'}`), clr), list, h('div', 'sid-acts', save, copy));
    list.scrollTop = list.scrollHeight;
  }

  // The global shortcut (main.js: GLOBAL_ACTIONS 'songid'): listens even with Nabbit in the background.
  if (api.onMediaKey) api.onMediaKey((k) => { if (k === 'songid') { if (busy === 'listening' && stopNow) stopNow(); else listen(); } });
  // For the Discord bot (/whatsthis): listens (no window) → { song } or { error }.
  async function identify() {
    if (busy) return { error: 'Song ID is busy listening already.' };
    if (!ready()) return { error: 'Song ID isn\'t set up yet (Settings → Lyrics & song ID).' };
    await listen(true);
    return last || { error: 'No answer' };
  }
  window.SongId = { listen, open: show, identify };

  // ---------- Settings → Song identification ----------
  const svc = $('st-sid-svc');
  if (!svc) { api.songIdGet().then((x) => { if (x) st = x; }).catch(() => {}); return; }
  const keyIn = $('st-sid-key'), secIn = $('st-sid-secret'), hostIn = $('st-sid-host'), secsSel = $('st-sid-secs'), note = $('st-sid-note');
  const LINKS = {
    audiotag: 'Free: sign up at audiotag.info, open your account → API keys, and make a key. The free plan covers 3 hours of sound a month (about 900 lookups of 12 seconds); non-commercial use.',
    audd: 'Sign up at dashboard.audd.io and copy your API token. New accounts get 300 free lookups; after that it\'s about $5 per 1,000.',
    acr: 'Sign up at console.acrcloud.com, make an Audio & Video Recognition project (Line-in audio), and copy its host, access key and secret. 14-day free trial, then pay-as-you-go.',
  };
  function paintSet() {
    svc.value = st.service;
    secsSel.value = String(st.secs);
    $('st-sid-acr').classList.toggle('hidden', st.service !== 'acr');
    keyIn.placeholder = st.hasKey ? 'Saved (paste a new one to change it)' : st.service === 'audd' ? 'Paste your AudD API token' : st.service === 'acr' ? 'Paste your access key' : 'Paste your AudioTag API key';
    secIn.placeholder = st.hasSecret ? 'Saved (paste a new one to change it)' : 'Paste your access secret';
    if (document.activeElement !== hostIn) hostIn.value = st.host;
    note.textContent = `${ready() ? 'Ready. ' : ''}${LINKS[st.service]}`;
    if (open) paint();
  }
  const save = async (o) => { try { st = await api.songIdSet(o); } catch { /* as it was */ } paintSet(); };
  svc.addEventListener('change', () => save({ service: svc.value }));
  secsSel.addEventListener('change', () => save({ secs: Number(secsSel.value) }));
  keyIn.addEventListener('change', () => { const v = keyIn.value; keyIn.value = ''; save({ key: v }); });
  secIn.addEventListener('change', () => { const v = secIn.value; secIn.value = ''; save({ secret: v }); });
  hostIn.addEventListener('change', () => save({ host: hostIn.value }));
  $('st-sid-try').addEventListener('click', () => { show(); listen(); });
  api.songIdGet().then((x) => { if (x && x.service) st = x; paintSet(); }).catch(() => paintSet());
})();
