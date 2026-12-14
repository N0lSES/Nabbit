// What the Discord bot asks of the player (main.js dbotAsk → 'dbot-ask' here → api.dbotAnswer):
//   find-play { q, how: play | next | end } → the song found and played / queued ({ title, artist, album,
//             local }) or null; find { q }; upnext { n } → { list, more }; song (the one playing, in detail);
//   lyrics → { lines, at }; have { list } → { have: [bool] }; songid → { song } or { error } (Song ID listens).
// And song requests from Discord ('dbot-request'): a card at the bottom right, Play next / Add to the
// queue / No, answered back to main.js (api.dbotRequestAnswer), which tells whoever asked.
(() => {
  const api = window.api;
  if (!api || !api.onDbotAsk) return;
  const P = () => window.Player;
  const brief = (t) => (t ? { title: t.title || (t.path && !t.stream ? t.path.split(/[\\/]/).pop() : 'Untitled'), artist: t.artist || '', album: t.album || '', local: !!t.path && !t.stream } : null);

  // Listening along: the host's song (title, artist, album) at pos seconds, playing or not, at its speed
  // (rate). age: how long ago (s) that was when it reached this PC (main.js works it out from Discord's
  // own times, so the two PCs' clocks don't matter); recvAt: when it arrived here.
  // Kept as the reference: every 2 s this Nabbit checks itself against it. A small drift is caught up
  // by playing a touch faster or slower for a few seconds (you don't hear it); 1.5 s or more is a jump.
  // → { ok, title, artist, local } or { missing }.
  const norm = (x) => String(x || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  let syncKey = '', syncGot = null, ref = null, loop = 0, jumpedAt = 0;
  // The host's song → the one playing here for it (its own title can differ: "Lovers & Friends" for
  // "Lovers and Friends (feat. Usher & Ludacris)", another version): { key, mine (its title) }.
  let playingFor = null;
  // The host's next songs, found ahead (so its next song starts here at once): search → song.
  const found = new Map();
  const qOf = (o) => {
    const bare = (x) => String(x || '').replace(/\s*[([][^)\]]*[)\]]/g, '').replace(/\s+-\s+.*$/, '').replace(/\s+(feat\.?|ft\.?)\s.*$/i, '').trim();
    return [String(o.artist || '').split(/\s*(?:,|;|&| feat\.? | ft\.? | x )\s*/i)[0], bare(o.title) || o.title].filter(Boolean).join(' ');
  };
  async function hostQueue(list) {
    const p = P();
    if (!p || !p.setAlongQueue) return;
    p.setAlongQueue(list);
    for (const x of (list || []).slice(0, 2)) {
      const q = qOf(x);
      if (found.has(q)) continue;
      const t = await p.findSong(q).catch(() => null);
      found.set(q, t);
      if (found.size > 20) found.delete(found.keys().next().value);
    }
  }
  const target = (r = ref) => (r ? r.pos + (r.playing ? (r.age + (Date.now() - r.recvAt) / 1000) * (r.rate || 1) : 0) : 0);
  function correct() {
    const p = P();
    if (!p || !ref || !p.alongWith) { stopLoop(); return; }
    const cur = p.songNow();
    if (!cur || norm(cur.title) !== ref.key) return;
    p.setPlaying(!!ref.playing);
    const st = p.hostPos();
    if (!st.ready) return; // (still loading: wait)
    if (!ref.playing) { if (Math.abs(target() - st.t) >= 1.5) p.seekSec(target()); return; } // (paused: just the same spot)
    if (!p.isPlaying) return;
    const drift = target() - st.t; // + = behind the host
    if (Math.abs(drift) >= 1.5) {
      if (Date.now() - jumpedAt < 3000) return; // (just jumped: let it settle)
      jumpedAt = Date.now();
      p.nudge(0);
      p.seekSec(target() + 0.08); // (a jump takes a moment itself)
    } else if (Math.abs(drift) > 0.06) {
      // Catch up (or wait up) over ~4 s: at most 5 % faster or slower (the pitch kept: hardly noticeable).
      const k = Math.max(-0.05, Math.min(0.05, drift / 4));
      const on = p.nudging; // (the speed it's at now: changed when that's the wrong way, or well off)
      if (!on || Math.sign(on) !== Math.sign(k) || Math.abs(on - k) > 0.02) p.nudge(k, (Math.abs(drift) / Math.abs(k)) * 1000);
    } else if (p.nudging) p.nudge(0);
  }
  function stopLoop() { clearInterval(loop); loop = 0; ref = null; playingFor = null; syncKey = ''; syncGot = null; found.clear(); }
  async function syncTo(o) {
    const p = P();
    if (!p) return null;
    const key = `${norm(o.title)}|${norm(o.artist)}`;
    if (o.slider && p.setSlider) p.setSlider(o.slider); // (the host's Speed / Stretch)
    ref = { key: norm(o.title), pos: Number(o.pos) || 0, playing: !!o.playing, rate: Number(o.rate) || 1, age: Math.max(0, Number(o.age) || 0), recvAt: Number(o.recvAt) || Date.now() };
    if (!loop) loop = setInterval(correct, 2000);
    const cur = p.songNow();
    // The same song still on: the one started for this host song, or the very same title.
    const mine = cur && norm(cur.title);
    const same = cur && ((playingFor && playingFor.key === key && playingFor.mine === mine)
      || (mine === norm(o.title) && (!o.artist || norm(cur.artist).includes(norm(o.artist).slice(0, 12)) || norm(o.artist).includes(norm(cur.artist).slice(0, 12)))));
    if (same) ref.key = mine;
    if (!same) {
      if (key === syncKey && !syncGot) return { missing: true }; // (looked for already: not found)
      syncKey = key;
      // (searched without the extras: "(feat. …)", "[Remastered]", " - Live", and the first artist only)
      const bare = (x) => String(x || '').replace(/\s*[([][^)\]]*[)\]]/g, '').replace(/\s+-\s+.*$/, '').replace(/\s+(feat\.?|ft\.?)\s.*$/i, '').trim();
      const firstArtist = String(o.artist || '').split(/\s*(?:,|;|&| feat\.? | ft\.? | x )\s*/i)[0];
      // The old song stops at once (not playing on while it looks: a YouTube search takes a moment);
      // a note if it takes longer than a blink.
      p.setPlaying(false);
      const slow = setTimeout(() => { if (p.toast) p.toast(`Listening along: finding ${o.title}…`); }, 700);
      const q = [firstArtist, bare(o.title) || o.title].filter(Boolean).join(' ');
      let t = found.has(q) ? found.get(q) : await p.findSong(q).finally(() => clearTimeout(slow));
      clearTimeout(slow);
      // (only the same song: a search can come back with something else)
      const core = (x) => norm(bare(x));
      if (t && !(core(t.title) && (core(t.title).includes(core(o.title)) || core(o.title).includes(core(t.title))))) t = null;
      syncGot = t;
      if (!t) { if (p.toast) p.toast(`Listening along: couldn't find ${o.title}${o.artist ? ` by ${o.artist}` : ''}`); return { missing: true, changed: true }; }
      ref.key = norm(t.title);
      playingFor = { key, mine: norm(t.title) };
      p.playSong(t, 'play', true);
      // Ready to play (loaded enough), then straight to where the host is by now.
      for (let k = 0; k < 60 && !(p.hostPos().ready && p.songNow() && norm(p.songNow().title) === norm(t.title)); k++) await new Promise((r) => setTimeout(r, 100));
      const at = target();
      if (at > 0.5) { p.seekSec(at + 0.08); jumpedAt = Date.now(); }
      p.setPlaying(!!o.playing);
      return { ok: true, changed: true, ...brief(t) }; // (changed: the host hears it's ready)
    }
    correct();
    return { ok: true, title: cur.title, artist: cur.artist, album: cur.album, local: cur.local };
  }
  // A jump here (yours, as the host): main.js tells your listeners at once.
  if (api.dbotSeeked) {
    let tm = 0;
    const tell = () => { clearTimeout(tm); tm = setTimeout(() => api.dbotSeeked(), 250); };
    const hook = () => { if (P() && P().onSeeked) P().onSeeked(tell); else setTimeout(hook, 1000); };
    hook();
  }
  // A friend's playlist, played here: each song found (your files first, then YouTube Music), the first
  // played at once and the rest queued as they're found (a few at a time).
  let playRun = 0;
  async function playFound(list, shuffle, name) {
    const p = P();
    if (!p || !list.length) return;
    const run = ++playRun;
    const items = list.slice(0, 200);
    if (shuffle) for (let k = items.length - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); [items[k], items[j]] = [items[j], items[k]]; }
    if (p.toast) p.toast(`Finding the songs of ${name || 'their playlist'}…`);
    let first = true, got = 0;
    for (const x of items) {
      if (run !== playRun) return; // (another one started)
      const t = await p.findSong([String(x.artist || '').split(/\s*(?:,|;|&| feat\.? | ft\.? )\s*/i)[0], x.title].filter(Boolean).join(' ')).catch(() => null);
      if (!t) continue;
      got++;
      if (first) { p.playSong(t, 'play'); first = false; } else p.playSong(t, 'end');
    }
    if (p.toast && run === playRun) p.toast(`${name || 'Their playlist'}: found ${got} of ${items.length}`);
  }
  api.onDbotAsk(async ({ id, what, arg } = {}) => {
    let out = null;
    try {
      if (what === 'find-play') {
        const t = P() && (await P().findSong(String((arg && arg.q) || '')));
        if (t) P().playSong(t, (arg && arg.how) || 'play');
        out = brief(t);
      } else if (what === 'find') {
        out = brief(P() && (await P().findSong(String((arg && arg.q) || ''))));
      } else if (what === 'song') {
        out = P() ? P().songNow() : null;
      } else if (what === 'lyrics') {
        out = P() ? await P().lyricsNow() : null;
      } else if (what === 'have') {
        out = { have: P() ? await P().haveSongs((arg && arg.list) || []) : [] };
      } else if (what === 'songid') {
        out = window.SongId && window.SongId.identify ? await window.SongId.identify() : { error: 'Song ID isn\'t available.' };
        if (out && out.song) out = { song: { title: out.song.title || '', artist: out.song.artist || '', album: out.song.album || '', year: out.song.year || '' } };
        else out = { error: String((out && out.error) || 'No answer') };
      } else if (what === 'pl-names') {
        out = { list: P() ? await P().playlistNames((arg && arg.q) || '') : [] };
      } else if (what === 'pl-info') {
        out = P() ? await P().playlistInfo(String((arg && arg.id) || '')) : null;
      } else if (what === 'pl-play') {
        out = { ok: P() ? await P().playPlaylist(String((arg && arg.id) || ''), !!(arg && arg.shuffle)) : false };
      } else if (what === 'pl-add') {
        const t = P() && (await P().findSong(String((arg && arg.q) || '')));
        out = t && P().addSongTo(String(arg.id || ''), t) ? brief(t) : null;
        if (out && arg.who && P().toast) P().toast(`${arg.who} added ${out.title} to a playlist (Discord)`);
      } else if (what === 'album') {
        out = P() ? await P().albumNow() : null;
      } else if (what === 'pos') {
        out = P() ? P().hostPos() : null;
      } else if (what === 'pl-tracks') {
        // A playlist's songs, for a friend (its name and up to 500 songs: no file paths).
        const id = String((arg && arg.id) || '');
        const info = P() ? await P().playlistInfo(id, 0) : null;
        const list = P() && info ? (P().playlistTracks(id) || []) : [];
        out = info ? { id, name: info.name, tracks: list.slice(0, 500).map((t) => ({ title: t.title || 'Untitled', artist: t.artist || '', album: t.album || '', duration: Math.round(t.duration || 0) })) } : null;
      } else if (what === 'play-found') {
        playFound((arg && arg.list) || [], !!(arg && arg.shuffle), String((arg && arg.name) || ''));
        out = { ok: true };
      } else if (what === 'host-queue') {
        hostQueue((arg && arg.list) || []);
      } else if (what === 'hold') {
        // The host waiting for its listeners to load the new song: paused, then on again.
        if (P() && P().hold) P().hold(!!(arg && arg.on), (arg && arg.n) || 0);
        out = { ok: true };
      } else if (what === 'sync-stop') {
        stopLoop(); if (P() && P().nudge) P().nudge(0);
      } else if (what === 'sync-to') {
        out = await syncTo(arg || {});
      } else if (what === 'upnext') {
        out = P() ? { list: P().upNext(Math.min(25, (arg && arg.n) || 10)), more: P().upNextCount } : { list: [], more: 0 };
      }
    } catch (e) { console.warn('Bot ask:', e); out = null; }
    api.dbotAnswer(id, out);
  });

  // ---------- Requests ----------
  const h = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  let box = null;
  const cards = new Map(); // rid → card
  function ensureBox() {
    if (box && box.isConnected) return box;
    box = h('div', 'dbr-box');
    box.setAttribute('role', 'region');
    box.setAttribute('aria-label', 'Song requests from Discord');
    document.body.append(box);
    return box;
  }
  function done(rid) {
    const c = cards.get(rid);
    if (c) { c.classList.add('out'); setTimeout(() => c.remove(), 250); cards.delete(rid); }
  }
  api.onDbotRequest(({ rid, user, q, found, gone, kind } = {}) => {
    if (gone) { done(rid); return; }
    if (cards.has(rid)) return;
    const c = h('div', 'dbr-card');
    c.setAttribute('role', 'alert');
    const head = h('div', 'dbr-h');
    if (kind === 'friend') {
      // A Nabbit asking to be friends.
      head.append(h('span', 'dbr-ico', '🤝'), h('b', null, user || 'A Nabbit'), h('span', null, ' wants to be friends'));
      const row = h('div', 'dbr-acts');
      const act = (label, how, cls) => { const b = h('button', cls || 'ghost small', label); b.type = 'button'; b.onclick = () => { done(rid); api.dbotRequestAnswer(rid, how); }; row.append(b); return b; };
      const first = act('Accept', 'yes', 'primary small');
      act('No', 'no');
      c.append(head, h('div', 'dbr-sub', 'Friends see each other\'s profiles, and can join and request songs (Settings → Discord bot).'), row);
      ensureBox().append(c);
      cards.set(rid, c);
      if (document.hasFocus()) first.focus({ preventScroll: true });
      return;
    }
    if (kind === 'join') {
      // A friend's Nabbit asking to listen along (Together).
      head.append(h('span', 'dbr-ico', '🎧'), h('b', null, user || 'A Nabbit'), h('span', null, ' wants to listen along'));
      const row = h('div', 'dbr-acts');
      const act = (label, how, cls) => { const b = h('button', cls || 'ghost small', label); b.type = 'button'; b.onclick = () => { done(rid); api.dbotRequestAnswer(rid, how); }; row.append(b); return b; };
      const first = act('Let in', 'yes', 'primary small');
      act('Always', 'always');
      act('No', 'no');
      c.append(head, h('div', 'dbr-sub', 'It plays what you play, from its own files or services.'), row);
      ensureBox().append(c);
      cards.set(rid, c);
      if (document.hasFocus()) first.focus({ preventScroll: true });
      return;
    }
    head.append(h('span', 'dbr-ico', '🙋'), h('b', null, user || 'Someone'), h('span', null, ' asked for'));
    const what = h('div', 'dbr-q', found ? `${found.title}${found.artist ? ` — ${found.artist}` : ''}` : `“${q}”`);
    const sub = h('div', 'dbr-sub', found ? (found.local ? 'From your files' : 'From YouTube Music') : 'Not found: it\'ll be searched again if you say yes');
    const row = h('div', 'dbr-acts');
    const act = (label, how, cls) => { const b = h('button', cls || 'ghost small', label); b.type = 'button'; b.onclick = () => { done(rid); api.dbotRequestAnswer(rid, how); }; row.append(b); return b; };
    const first = act('Play next', 'next', 'primary small');
    act('Add to the queue', 'end');
    act('No', 'no');
    c.append(head, what, sub, row);
    ensureBox().append(c);
    cards.set(rid, c);
    if (document.hasFocus()) first.focus({ preventScroll: true });
  });
})();
