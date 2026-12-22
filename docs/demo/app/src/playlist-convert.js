// Playlist Converter (Converter → Playlists): read a playlist (a link to Spotify, Apple Music, YouTube
// Music, SoundCloud, Deezer, TIDAL…, one of your Nabbit playlists, or a pasted list of songs), find each
// song where you want it, and make the playlist there: in your YouTube Music or SoundCloud account, as
// a Nabbit playlist of your own files (or of songs streamed from YouTube Music / SoundCloud), or as a file (M3U8, CSV, text). main.js (plc-*) does the work.
(() => {
  const $ = (id) => document.getElementById(id);
  const h = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter((k) => k != null && k !== '')); return n; };
  const clock = (s) => { s = Math.round(Number(s) || 0); return s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : ''; };
  const NAMES = { ytmusic: 'YouTube Music', soundcloud: 'SoundCloud', nabbit: 'YouTube Music and SoundCloud', stream: 'YouTube Music and SoundCloud', library: 'your library', file: 'a file' };
  const FILES_HINT = 'Convert video, audio, images, PDFs and Office documents. Add files to see the presets that fit them.';
  const PL_HINT = 'Move a playlist from one place to another: paste its link (or a list of songs), pick where it goes, and Nabbit finds each song there.';

  let list = null;        // { title, from, thumbnail, tracks }
  let found = [];         // per track: undefined (not looked for), null (not found), { row, loose, skip }
  let target = 'ytmusic';
  let foundFor = '';      // the target the matches are for
  let byTarget = {};      // target → the matches made for it (going back to one keeps them)
  let run = 0;            // the search running (a new one or Stop ends it)
  let accounts = null;
  let view = null;        // Check these: the rows being checked (their numbers), else all of them

  // ---------- Files / Playlists ----------
  function setMode(m) {
    for (const b of document.querySelectorAll('.cv-mode')) { const on = b.dataset.cvmode === m; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); }
    $('cv-files').classList.toggle('hidden', m !== 'files');
    $('pc').classList.toggle('hidden', m !== 'playlists');
    $('cv-hint').textContent = m === 'files' ? FILES_HINT : PL_HINT;
    const t = document.querySelector('#convert .hud-title h1');
    if (t) t.textContent = m === 'files' ? 'Converter' : 'Playlist Converter';
    try { localStorage.setItem('cvMode', m); } catch { /* not kept */ }
    if (m === 'playlists') { fillMine(); refreshAccounts(); }
  }
  for (const b of document.querySelectorAll('.cv-mode')) b.addEventListener('click', () => setMode(b.dataset.cvmode));
  try { if (localStorage.getItem('cvMode') === 'playlists') setMode('playlists'); } catch { /* files */ }
  // From elsewhere (e.g. a playlist's menu): open the Playlist Converter with something in it.
  window.PlaylistConverter = {
    open(input = {}) {
      const tab = document.querySelector('.tab[data-tool="convert"]');
      if (window.Player && window.Player.toToolbox) window.Player.toToolbox();
      if (tab && !tab.classList.contains('active')) tab.click();
      setMode('playlists');
      if (input.text) $('pc-src').value = input.text;
      if (input.playlistId) { fillMine().then(() => { $('pc-mine').value = input.playlistId; read(); }); return; }
      if (input.text) read();
    },
  };

  async function fillMine() {
    const sel = $('pc-mine');
    let pls = [];
    try { pls = (await window.api.plGet()) || []; } catch { pls = []; }
    const keep = sel.value;
    sel.textContent = '';
    sel.append(new Option(pls.length ? 'One of my playlists…' : 'No Nabbit playlists yet', ''));
    for (const p of pls) sel.append(new Option(`${p.name} (${p.items.length})`, p.id));
    sel.value = pls.some((p) => p.id === keep) ? keep : '';
    sel.disabled = !pls.length;
  }
  $('pc-mine').addEventListener('change', () => { if ($('pc-mine').value) { $('pc-src').value = ''; read(); } });

  async function refreshAccounts() {
    try { accounts = await window.api.plcAccounts(); } catch { accounts = null; }
    paintTarget();
  }

  // ---------- Reading ----------
  async function read() {
    const mine = $('pc-mine').value;
    const text = $('pc-src').value.trim();
    if (!mine && !text) { $('pc-read-note').textContent = 'Paste a link or a list first.'; return; }
    stop();
    $('pc-read').disabled = true;
    $('pc-read-note').textContent = 'Reading…';
    try {
      list = await window.api.plcRead(mine ? { playlistId: mine } : { text });
      { const rb = $('pc-resume'); if (rb) rb.remove(); }
      found = new Array(list.tracks.length);
      foundFor = ''; byTarget = {};
      view = null;
      $('pc-read-note').textContent = '';
      // Where it came from isn't where it goes: pick another place.
      if ((list.from === 'YouTube Music' || list.from === 'YouTube') && target === 'ytmusic') target = 'soundcloud';
      else if (list.from === 'SoundCloud' && target === 'soundcloud') target = 'ytmusic';
      else if (list.from === 'Nabbit' && (target === 'library' || target === 'nabbit')) target = 'ytmusic';
      useOwn();
      paintHead();
      paintTarget();
      paintList();
      keep();
    } catch (e) {
      $('pc-read-note').textContent = clean(e);
    } finally {
      $('pc-read').disabled = false;
    }
  }
  // Songs that came with a link of their own (read from YouTube Music or SoundCloud) are found already:
  // only the others are looked for. Going back to a place keeps what was found for it.
  const ownFor = (t) => (t.own && (target === 'stream' || target === (/soundcloud\.com/i.test(t.own.url) ? (t.own.id ? 'soundcloud' : '') : 'ytmusic')) ? { row: t.own, loose: false, own: true } : undefined);
  function useOwn() {
    if (!list || foundFor === target) return;
    const was = byTarget[target], own = was ? null : list.tracks.map(ownFor);
    if (!was && !own.some(Boolean)) return;
    if (foundFor) byTarget[foundFor] = found;
    found = was || own;
    foundFor = target;
  }
  const clean = (e) => String((e && e.message) || e || '').replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  $('pc-read').addEventListener('click', read);
  $('pc-src').addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || !/\n/.test($('pc-src').value))) { e.preventDefault(); $('pc-mine').value = ''; read(); } });
  $('pc-src').addEventListener('input', () => { if ($('pc-src').value.trim()) $('pc-mine').value = ''; });
  $('pc-clear').addEventListener('click', () => { stop(); closePick(); $('pc-src').value = ''; $('pc-mine').value = ''; list = null; found = []; view = null; $('pc-box').classList.add('hidden'); $('pc-read-note').textContent = ''; forget(); });

  function paintHead() {
    $('pc-box').classList.toggle('hidden', !list);
    if (!list) return;
    const art = $('pc-art');
    art.textContent = '';
    art.style.backgroundImage = list.thumbnail ? `url("${String(list.thumbnail).replace(/"/g, '%22')}")` : '';
    art.classList.toggle('empty', !list.thumbnail);
    $('pc-from').textContent = `From ${list.from}`;
    $('pc-name').value = list.title || 'Playlist';
    const total = list.tracks.reduce((n, t) => n + (Number(t.duration) || 0), 0);
    $('pc-count').textContent = `${list.tracks.length} song${list.tracks.length === 1 ? '' : 's'}${total ? ` · ${Math.round(total / 60)} min` : ''}`;
  }

  // ---------- Where it goes ----------
  function paintTarget() {
    for (const b of document.querySelectorAll('#pc-targets .seg')) { const on = b.dataset.t === target; b.classList.toggle('active', on); b.setAttribute('aria-checked', String(on)); }
    $('pc-file').classList.toggle('hidden', target !== 'file');
    $('pc-privacy').classList.toggle('hidden', target !== 'ytmusic' && target !== 'soundcloud');
    // SoundCloud has no "unlisted".
    const un = $('pc-privacy').querySelector('option[value="UNLISTED"]');
    if (un) un.disabled = target === 'soundcloud';
    if (target === 'soundcloud' && $('pc-privacy').value === 'UNLISTED') $('pc-privacy').value = 'PRIVATE';
    const acct = target === 'ytmusic' || target === 'soundcloud' ? accounts && accounts[target] : null;
    const note = $('pc-acct');
    note.textContent = '';
    if (target === 'ytmusic' || target === 'soundcloud') {
      if (acct && acct.signedIn) note.append(`Makes it in your ${NAMES[target]} account${acct.name ? ` (${acct.name})` : ''}.`);
      else {
        note.append(`To make it on ${NAMES[target]}, sign in first. You can still find the songs. `);
        const b = h('button', { type: 'button', className: 'link-btn', textContent: `Sign in to ${NAMES[target]}` });
        b.onclick = async () => { try { await (target === 'ytmusic' ? window.api.ytmSignIn() : window.api.scSignIn()); } catch { /* closed */ } refreshAccounts(); };
        note.append(b);
      }
    } else if (target === 'library') note.append('Finds the songs among your own files and makes a Nabbit playlist of them.');
    else if (target === 'stream') note.append('Songs from YouTube Music and SoundCloud keep their own links; any others are looked for there. It makes a Nabbit playlist that streams them: nothing is downloaded, and your own files aren\'t used.');
    else if (target === 'nabbit') note.append('Uses the songs you already have, downloads the rest (from YouTube Music, else SoundCloud) into Music\\Nabbit\\Music\\Playlist\\<name>, and makes a Nabbit playlist of them all.');
    else note.append($('pc-file').value === 'm3u8' ? 'Saves the songs as an M3U8 playlist (their links), for other players.'
      : $('pc-file').value === 'csv' ? 'Saves a spreadsheet of the songs: title, artist, album, length and link. Many playlist sites can import it.'
        : 'Saves the songs as text, one “Artist - Title” per line. Paste it into another site’s playlist import.');
    paintFoot();
  }
  for (const b of document.querySelectorAll('#pc-targets .seg')) b.addEventListener('click', () => {
    if (target === b.dataset.t) return;
    stop();
    closePick();
    target = b.dataset.t;
    view = null;
    useOwn();
    paintTarget();
    paintList();
    keep();
  });
  $('pc-file').addEventListener('change', paintTarget);

  // ---------- The songs ----------
  // A file needs no search (the songs as they are); the others are looked for where they go.
  const needsSearch = () => target !== 'file';
  const matchesFor = () => (foundFor === target ? found : []);
  // Only the rows on screen are in the page (lazy-list.js); while finding, only the rows that changed are redrawn.
  let rowsJob = null;
  function paintList() {
    const ol = $('pc-list');
    ol.textContent = '';
    ol.style.height = '';
    rowsJob = null;
    if (!list) { paintFoot(); return; }
    if (view && (!needsSearch() || foundFor !== target)) view = null;
    rowsJob = window.LazyList.virtual(ol, view ? view.length : list.tracks.length, (k) => rowFor(view ? view[k] : k));
    paintFoot();
  }
  function paintRows(idx) {
    if (rowsJob) for (const i of idx) { const k = view ? view.indexOf(i) : i; if (k >= 0) rowsJob.refresh(k); }
    paintFoot();
  }
  function rowFor(i) {
      const m = matchesFor();
      const t = list.tracks[i];
      const f = needsSearch() ? m[i] : { row: t };
      const state = !needsSearch() ? 'ok' : f === undefined ? 'wait' : f === null ? 'miss' : f.skip ? 'skip' : f.loose ? 'loose' : 'ok';
      const li = h('li', { className: `pc-row ${state}` });
      li.append(h('span', { className: 'pc-n', textContent: String(i + 1).padStart(2, '0') }));
      li.append(h('span', { className: 'pc-orig' }, h('b', { textContent: t.title }), h('i', { textContent: [t.artist, clock(t.duration)].filter(Boolean).join(' · ') })));
      const res = h('span', { className: 'pc-match' });
      if (needsSearch()) {
        if (f === undefined) res.append(h('i', { textContent: '—' }));
        else if (f === null) res.append(h('i', { textContent: target === 'nabbit' || target === 'stream' ? 'Not found anywhere' : `Not found on ${NAMES[target]}` }));
        else {
          const r = f.row;
          const a = h('b', { textContent: r.title });
          if (r.url) { a.className = 'pc-link'; a.title = 'Open'; a.onclick = () => window.api.openExternal(r.url); }
          const where = target !== 'nabbit' && target !== 'stream' ? '' : f.have ? 'have it' : /soundcloud\.com/i.test(r.url || '') ? 'SoundCloud' : 'YouTube Music';
          res.append(a, h('i', { textContent: [r.artist, clock(r.duration), where, f.loose ? 'different length: check it' : ''].filter(Boolean).join(' · ') }));
        }
      }
      li.append(res);
      // Pick the right one by hand: a match to check, a song not found, or (on hover) any match.
      if (needsSearch() && f !== undefined) {
        const p = h('button', { type: 'button', className: `pc-pick${state === 'ok' ? ' quiet' : ''}`, textContent: state === 'miss' ? 'Find…' : state === 'loose' ? 'Check…' : 'Change…', title: 'Pick the right song yourself' });
        p.onclick = (e) => { e.stopPropagation(); openPick(i, li); };
        li.append(p);
      } else li.append(h('span', { className: 'pc-pick-sp' }));
      // A match can be left out (a wrong one).
      if (needsSearch() && f) {
        const x = h('button', { type: 'button', className: 'pc-x', textContent: f.skip ? '+' : '✕', title: f.skip ? 'Put it back' : 'Leave this one out' });
        x.onclick = () => { f.skip = !f.skip; paintRows([i]); keep(); };
        li.append(x);
      } else li.append(h('span', { className: 'pc-x-sp' }));
      return li;
  }
  function rowsToMake() {
    if (!list) return [];
    if (!needsSearch()) {
      // A file: the matches made for another place when there are some (they carry links), else the songs as read.
      const other = found.length && foundFor && foundFor !== 'library' ? found : null;
      return list.tracks.map((t, i) => (other && other[i] && !other[i].skip ? { ...t, ...other[i].row, album: other[i].row.album || t.album } : t));
    }
    return matchesFor().filter((f) => f && !f.skip).map((f) => (target === 'nabbit' ? { ...f.row, have: !!f.have } : f.row));
  }
  function paintFoot() {
    if (!list) return;
    const m = matchesFor();
    const looked = needsSearch() ? m.filter((f) => f !== undefined).length : list.tracks.length;
    const ok = needsSearch() ? m.filter((f) => f && !f.skip).length : list.tracks.length;
    const loose = m.filter((f) => f && f.loose && !f.skip).length;
    const status = $('pc-status');
    if (run) status.textContent = `Looking on ${NAMES[target]}… ${looked} of ${list.tracks.length} (${ok} found)`;
    else if (!needsSearch()) status.textContent = `${list.tracks.length} songs`;
    else if (!looked) status.textContent = `Find the songs on ${NAMES[target]}, then make the playlist.`;
    else status.textContent = `${ok} of ${list.tracks.length} found${loose ? ` · ${loose} to check` : ''}${looked < list.tracks.length ? ` · ${list.tracks.length - looked} not looked for yet` : ''}`;
    const toCheck = needsSearch() ? m.filter((f) => f === null || (f && f.loose && !f.skip)).length : 0;
    const chk = $('pc-check');
    chk.classList.toggle('hidden', !!run || !(view || toCheck));
    chk.textContent = view ? 'Show all songs' : `Check these (${toCheck})`;
    chk.title = view ? '' : 'Only the songs not found and the matches that may be wrong, to pick the right ones yourself';
    $('pc-find').classList.toggle('hidden', !needsSearch() || (looked > 0 && m.length === list.tracks.length && m.every((f) => f && f.own)));
    $('pc-find').textContent = looked && looked < list.tracks.length ? 'Find the rest' : looked ? 'Find again' : 'Find songs';
    $('pc-find').disabled = !!run;
    $('pc-stop').classList.toggle('hidden', !run);
    const signedOut = (target === 'ytmusic' || target === 'soundcloud') && !(accounts && accounts[target] && accounts[target].signedIn);
    $('pc-make').disabled = !!run || !ok || signedOut;
    const get = target === 'nabbit' ? m.filter((f) => f && !f.skip && !f.have).length : 0;
    $('pc-make').textContent = target === 'file' ? 'Save file…' : target === 'library' ? 'Make Nabbit playlist' : target === 'stream' ? 'Make streamed playlist' : target === 'nabbit' ? (get ? `Download ${get} and make playlist` : 'Make Nabbit playlist') : `Make it on ${NAMES[target]}`;
  }

  // ---------- Finding ----------
  function stop() { run = 0; paintFoot(); }
  $('pc-stop').addEventListener('click', stop);
  $('pc-find').addEventListener('click', async () => {
    if (!list || run) return;
    const me = Date.now();
    run = me;
    if (foundFor && foundFor !== target) byTarget[foundFor] = found;
    if (foundFor !== target) { found = new Array(list.tracks.length); foundFor = target; }
    view = null;
    closePick();
    const again = found.every((f) => f !== undefined);
    if (again) found = new Array(list.tracks.length);
    const todo = list.tracks.map((_, i) => i).filter((i) => found[i] === undefined);
    paintList();
    let next = 0, painted = 0;
    const dirty = new Set();
    const tick = (i) => { dirty.add(i); keepSoon(); if (Date.now() - painted > 250) { painted = Date.now(); paintRows([...dirty]); dirty.clear(); } };
    await Promise.all(Array.from({ length: target === 'library' ? 8 : 4 }, async () => {
      while (run === me && next < todo.length) {
        const i = todo[next++];
        let r = null;
        try { r = await window.api.plcFind(target, list.tracks[i]); } catch { r = null; }
        if (run !== me) return;
        found[i] = r || null;
        tick(i);
      }
    }));
    if (run === me) run = 0;
    paintRows([...dirty]);
  });

  // ---------- Making it ----------
  $('pc-make').addEventListener('click', async () => {
    if (!list) return;
    const rows = rowsToMake();
    if (!rows.length) return;
    const name = $('pc-name').value.trim() || list.title || 'Playlist';
    const status = $('pc-status');
    $('pc-make').disabled = true;
    try {
      if (target === 'nabbit') { await makeNabbit(name); return; }
      if (target === 'stream') {
        const pl = window.Player && window.Player.createStreamPlaylist ? window.Player.createStreamPlaylist(name, rows) : null;
        if (!pl) throw new Error("Couldn't make the playlist.");
        done(`Made “${name}” with ${pl.count} streamed songs.`, 'Open it', () => window.Player.openPlaylist(pl.id));
        fillMine();
        return;
      }
      if (target === 'library') {
        const paths = rows.map((r) => r.path).filter(Boolean);
        const pl = window.Player && window.Player.createPlaylist ? await window.Player.createPlaylist(name, paths) : null;
        if (!pl) throw new Error("Couldn't make the playlist.");
        done(`Made “${name}” with ${paths.length} songs.`, 'Open it', () => window.Player.openPlaylist(pl.id));
        fillMine();
        return;
      }
      status.textContent = target === 'file' ? 'Saving…' : `Making it on ${NAMES[target]}…`;
      // One of your playlists, made on YouTube Music / SoundCloud: which song went there as what, so the
      // playlist's Sync button can keep it in step later.
      const mine = $('pc-mine').value;
      const m = matchesFor();
      const source = mine && (target === 'ytmusic' || target === 'soundcloud')
        ? { playlistId: mine, links: list.tracks.map((t, i) => ({ t, f: m[i] })).filter((x) => x.f && !x.f.skip && x.f.row).map((x) => ({ key: x.t.path || x.t.url, url: x.f.row.url || null, id: x.f.row.id || null })).filter((x) => x.key) }
        : null;
      const res = await window.api.plcCreate(target === 'file' ? $('pc-file').value : target, { name, rows, privacy: $('pc-privacy').value, source });
      if (!res) { paintFoot(); return; } // save cancelled
      if (res.file) done(`Saved ${res.count} songs.`, 'Show file', () => window.api.showItem(res.file));
      else done(`Made “${name}” on ${NAMES[target]} with ${res.count} songs.`, res.url ? 'Open ↗' : '', res.url ? () => window.api.openExternal(res.url) : null);
    } catch (e) {
      status.textContent = clean(e);
      refreshAccounts();
    } finally {
      $('pc-make').disabled = false;
    }
  });
  // Nabbit playlist: the songs you have, plus the rest downloaded (one job, in Jobs); the playlist is
  // made when the downloads finish, in the list's order.
  const pending = new Map(); // job id → { name, order: [{ path } | { url }] }
  async function makeNabbit(name) {
    const order = rowsToMake().map((r) => (r.have && r.path ? { path: r.path } : { url: r.url, title: r.title, artist: r.artist }));
    const get = order.filter((x) => x.url);
    if (!get.length) {
      const pl = await window.Player.createPlaylist(name, order.map((x) => x.path));
      done(`Made “${name}” with ${order.length} songs.`, 'Open it', () => window.Player.openPlaylist(pl.id));
      return;
    }
    const opts = { name, rows: get, cover: $('mu-cover-on') ? $('mu-cover-on').checked : true, lyrics: $('mu-lyrics-on') ? $('mu-lyrics-on').checked : true };
    const title = `Playlist · ${name} (${get.length} song${get.length === 1 ? '' : 's'})`;
    if (!listening) { listening = true; window.api.onDone(onJobDone); }
    const { id } = await window.api.runJob('playlist', opts, title);
    if (typeof addJob === 'function') addJob(id, title);
    pending.set(id, { name, order });
    done(`Downloading ${get.length} song${get.length === 1 ? '' : 's'} into Playlist\\${name}. The playlist is made when they're done (see Jobs).`);
  }
  let listening = false;
  async function onJobDone(d) {
    const p = d && pending.get(d.id);
    if (!p) return;
    pending.delete(d.id);
    if (!d.ok && !(d.outputs && d.outputs.length)) { if (window.Player) window.Player.toast(`“${p.name}” wasn't made: ${d.error || 'the downloads failed'}`); return; }
    // Downloads come back in order, one file per song that worked.
    const files = (d.outputs || []).slice();
    const paths = [];
    let k = 0;
    const want = p.order.filter((x) => x.url).length;
    for (const x of p.order) {
      if (x.path) paths.push(x.path);
      else if (files.length === want) paths.push(files[k++]);
    }
    // Some failed: their place can't be told, so the downloaded ones go after the ones you had.
    if (files.length !== want) paths.push(...files);
    const pl = await window.Player.createPlaylist(p.name, paths.filter(Boolean));
    const miss = want - files.length;
    if (window.Player) window.Player.toast(`Made “${p.name}” with ${paths.filter(Boolean).length} songs${miss > 0 ? ` (${miss} didn't download)` : ''}`);
    if (list && $('pc-name').value.trim() === p.name) done(`Made “${p.name}”${miss > 0 ? ` (${miss} didn't download: see Jobs)` : ''}.`, 'Open it', () => window.Player.openPlaylist(pl.id));
    fillMine();
  }
  function done(text, label, fn) {
    forget();
    const status = $('pc-status');
    status.textContent = text;
    if (label && fn) { status.append(' '); const b = h('button', { type: 'button', className: 'link-btn', textContent: label }); b.onclick = fn; status.append(b); }
  }
  // ---------- Check these: picking the right song by hand ----------
  $('pc-check').addEventListener('click', () => {
    closePick();
    if (view) view = null;
    else {
      const m = matchesFor();
      view = list.tracks.map((_, i) => i).filter((i) => m[i] === null || (m[i] && m[i].loose && !m[i].skip));
      if (!view.length) view = null;
    }
    paintList();
    if (view) { const ol = $('pc-list'); ol.scrollTop = 0; const first = ol.querySelector('.pc-row'); if (first) openPick(view[0], first); }
  });
  const pick = h('div', { className: 'pc-pickbox hidden' });
  pick.setAttribute('role', 'dialog');
  pick.setAttribute('aria-label', 'Pick the right song');
  document.body.append(pick);
  let pickAt = -1, pickSeq = 0;
  function closePick() { pickAt = -1; pickSeq++; pick.classList.add('hidden'); }
  document.addEventListener('mousedown', (e) => { if (pickAt >= 0 && !pick.contains(e.target) && !e.target.closest('.pc-pick')) closePick(); });
  document.addEventListener('keydown', (e) => { if (pickAt >= 0 && e.key === 'Escape') closePick(); });
  const sources = () => (target === 'library' ? ['files'] : target === 'nabbit' ? ['files', 'ytmusic', 'soundcloud'] : target === 'stream' ? ['ytmusic', 'soundcloud'] : [target]);
  const SRC = { files: 'Your files', ytmusic: 'YouTube Music', soundcloud: 'SoundCloud' };
  let pickSrc = '';
  function placePick(anchor) {
    const r = anchor.getBoundingClientRect();
    const w = Math.min(520, window.innerWidth - 16);
    pick.style.width = `${w}px`;
    pick.style.left = `${Math.round(Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w)))}px`;
    const below = r.bottom + 4, hgt = pick.offsetHeight || 360;
    pick.style.top = `${Math.round(below + hgt > window.innerHeight - 8 ? Math.max(8, r.top - hgt - 4) : below)}px`;
  }
  // The next song to check (Check these), after picking one.
  function nextPick(i) {
    if (!view) { closePick(); return; }
    const k = view.indexOf(i);
    const n = view[k + 1];
    if (n == null) { closePick(); $('pc-status').textContent = 'All checked.'; return; }
    rowsJob && rowsJob.scrollTo(k + 1);
    setTimeout(() => { const row = [...$('pc-list').querySelectorAll('.pc-row')].find((r) => r.querySelector('.pc-n') && Number(r.querySelector('.pc-n').textContent) === n + 1); openPick(n, row || $('pc-list')); }, 60);
  }
  function setPick(i, row, have) {
    found[i] = { row, loose: false, picked: true, ...(have ? { have: true } : {}) };
    paintRows([i]);
    keep();
    nextPick(i);
  }
  async function openPick(i, anchor) {
    if (!list) return;
    const t = list.tracks[i], f = matchesFor()[i];
    pickAt = i;
    const my = ++pickSeq;
    if (!sources().includes(pickSrc)) pickSrc = sources()[target === 'nabbit' && !(f && f.have) ? 1 : 0];
    pick.textContent = '';
    pick.classList.remove('hidden');
    const head = h('div', { className: 'pc-pk-head' }, h('span', { className: 'pc-pk-n', textContent: `${String(i + 1).padStart(2, '0')}${view ? ` · ${view.indexOf(i) + 1} of ${view.length}` : ''}` }),
      h('span', { className: 'pc-pk-want' }, h('b', { textContent: t.title }), h('i', { textContent: [t.artist, t.album, clock(t.duration)].filter(Boolean).join(' · ') })));
    const x = h('button', { type: 'button', className: 'pc-pk-x', textContent: '✕', title: 'Close (Esc)' });
    x.onclick = closePick;
    head.append(x);
    pick.append(head);
    if (sources().length > 1) {
      const seg = h('div', { className: 'pc-pk-src' });
      for (const s of sources()) { const b = h('button', { type: 'button', className: s === pickSrc ? 'on' : '', textContent: SRC[s] }); b.onclick = () => { pickSrc = s; openPick(i, anchor); }; seg.append(b); }
      pick.append(seg);
    }
    const qIn = h('input', { type: 'text', className: 'pc-pk-q', spellcheck: false, value: [t.artist, t.title].filter(Boolean).join(' '), placeholder: 'Search with other words' });
    qIn.setAttribute('aria-label', 'Search');
    const list2 = h('div', { className: 'pc-pk-list' });
    const acts = h('div', { className: 'pc-pk-acts' });
    if (f && f.loose && !f.skip) { const ok = h('button', { type: 'button', className: 'ghost', textContent: 'The match is right' }); ok.onclick = () => { f.loose = false; paintRows([i]); keep(); nextPick(i); }; acts.append(ok); }
    if (f !== null && !(f && f.skip)) { const out = h('button', { type: 'button', className: 'ghost', textContent: 'Leave it out' }); out.onclick = () => { if (f) f.skip = true; paintRows([i]); keep(); nextPick(i); }; acts.append(out); }
    if (view) { const sk = h('button', { type: 'button', className: 'ghost', textContent: 'Skip for now' }); sk.onclick = () => nextPick(i); acts.append(sk); }
    pick.append(qIn, list2, acts);
    placePick(anchor);
    const search = async () => {
      const q = qIn.value.trim();
      const me = ++pickSeq;
      list2.textContent = '';
      list2.append(h('p', { className: 'hint small', textContent: 'Looking…' }));
      let rows = [];
      try {
        if (pickSrc === 'files') rows = (await window.api.plcLocalNear(t, q === [t.artist, t.title].filter(Boolean).join(' ') ? '' : q)) || [];
        else if (q) rows = ((await window.api.musicSearch(q, 'songs', pickSrc)) || []).slice(0, 8);
      } catch { rows = []; }
      if (me !== pickSeq) return;
      list2.textContent = '';
      if (!rows.length) { list2.append(h('p', { className: 'hint small', textContent: 'Nothing found. Try other words.' })); placePick(anchor); return; }
      for (const r of rows) {
        const d = t.duration && r.duration ? Math.round(r.duration - t.duration) : null;
        const off = d != null && Math.abs(d) > 10;
        const same = f && f.row && ((r.url && f.row.url === r.url) || (r.path && f.row.path === r.path));
        const item = h('div', { className: `pc-pk-row${same ? ' cur' : ''}` });
        if (r.thumbnail) item.append(h('span', { className: 'pc-pk-art', style: `background-image:url("${String(r.thumbnail).replace(/"/g, '%22')}")` }));
        else item.append(h('span', { className: 'pc-pk-art empty' }));
        item.append(h('span', { className: 'pc-pk-tt' }, h('b', { textContent: r.title || '' }), h('i', { textContent: [r.artist, r.album].filter(Boolean).join(' · ') })));
        item.append(h('span', { className: `pc-pk-len${off ? ' off' : ''}`, textContent: `${clock(r.duration)}${off ? ` (${d > 0 ? '+' : ''}${d}s)` : ''}`, title: off ? 'A different length from the original' : '' }));
        if (r.url && pickSrc !== 'files' && window.Player) {
          const pv = h('button', { type: 'button', className: 'pc-pk-pv', textContent: '▶', title: 'Listen' });
          pv.onclick = () => window.Player.play({ url: r.url, title: r.title, artist: r.artist, thumbnail: r.thumbnail || null, duration: r.duration || 0 });
          item.append(pv);
        }
        const use = h('button', { type: 'button', className: 'primary pc-pk-use', textContent: same ? 'Chosen' : 'Use this' });
        use.onclick = () => setPick(i, { title: r.title || '', artist: r.artist || '', album: r.album || '', duration: Number(r.duration) || null, url: r.url || null, path: r.path || null, id: r.id || null, thumbnail: r.thumbnail || null }, pickSrc === 'files');
        item.append(use);
        list2.append(item);
      }
      placePick(anchor);
    };
    qIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); search(); } });
    if (my === pickSeq) { search(); setTimeout(() => qIn.focus(), 0); }
  }

  // ---------- Picking up where you left off ----------
  // The playlist read, where it goes and what was found so far are kept on this PC until it's made
  // (or Clear), so closing Nabbit halfway through finding (or checking) loses nothing.
  const KEY = 'nabbit.plcSession';
  let keepTimer = 0;
  function keep() {
    clearTimeout(keepTimer); keepTimer = 0;
    if (!list) return;
    try {
      localStorage.setItem(KEY, JSON.stringify({ v: 1, at: Date.now(), list, target, foundFor, name: $('pc-name').value, mine: $('pc-mine').value, src: $('pc-src').value.slice(0, 20000),
        found: Array.from({ length: list.tracks.length }, (_, i) => (found[i] === undefined ? 0 : found[i])) }));
    } catch { /* too big to keep */ }
  }
  function keepSoon() { if (!keepTimer) keepTimer = setTimeout(keep, 1500); }
  function forget() { clearTimeout(keepTimer); keepTimer = 0; try { localStorage.removeItem(KEY); } catch { /* fine */ } const b = $('pc-resume'); if (b) b.remove(); }
  $('pc-name').addEventListener('change', keepSoon);
  window.addEventListener('beforeunload', () => { if (keepTimer) keep(); });
  function offerResume() {
    if (list || $('pc-resume')) return;
    let s = null;
    try { s = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { s = null; }
    if (!s || !s.list || !Array.isArray(s.list.tracks) || !s.list.tracks.length) return;
    const n = s.list.tracks.length, looked = (s.found || []).filter((f) => f !== 0).length, ok = (s.found || []).filter((f) => f && !f.skip).length;
    const when = new Date(s.at || Date.now()).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    const box = h('div', { className: 'pc-resume', id: 'pc-resume' },
      h('span', {}, h('b', { textContent: `“${s.name || s.list.title || 'Playlist'}” isn't finished` }),
        h('i', { textContent: `${n} songs from ${s.list.from}${s.foundFor && looked ? ` · ${ok} of ${n} found on ${NAMES[s.foundFor] || s.foundFor}${looked < n ? ` (${n - looked} not looked for yet)` : ''}` : ''} · ${when}` })));
    const go = h('button', { type: 'button', className: 'primary', textContent: 'Pick up where I left off' });
    go.onclick = () => {
      box.remove();
      list = s.list;
      target = s.target || target;
      foundFor = s.foundFor || '';
      found = Array.from({ length: n }, (_, i) => { const f = (s.found || [])[i]; return f === 0 || f === undefined ? undefined : f; });
      view = null;
      $('pc-src').value = s.src || '';
      if (s.mine && [...$('pc-mine').options].some((o) => o.value === s.mine)) $('pc-mine').value = s.mine;
      paintHead();
      if (s.name) $('pc-name').value = s.name;
      paintTarget();
      paintList();
    };
    const no = h('button', { type: 'button', className: 'ghost', textContent: 'Forget it' });
    no.onclick = forget;
    box.append(no, go);
    $('pc').prepend(box);
  }
  document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('.cv-mode[data-cvmode="playlists"]')) setTimeout(offerResume, 0); });
  if (!$('pc').classList.contains('hidden')) fillMine().then(offerResume);
  window.PlaylistConverter.offerResume = offerResume;
})();
