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
  let run = 0;            // the search running (a new one or Stop ends it)
  let accounts = null;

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
      found = new Array(list.tracks.length);
      foundFor = '';
      $('pc-read-note').textContent = '';
      // Where it came from isn't where it goes: pick another place.
      if ((list.from === 'YouTube Music' || list.from === 'YouTube') && target === 'ytmusic') target = 'soundcloud';
      else if (list.from === 'SoundCloud' && target === 'soundcloud') target = 'ytmusic';
      else if (list.from === 'Nabbit' && (target === 'library' || target === 'nabbit')) target = 'ytmusic';
      paintHead();
      paintTarget();
      paintList();
    } catch (e) {
      $('pc-read-note').textContent = clean(e);
    } finally {
      $('pc-read').disabled = false;
    }
  }
  const clean = (e) => String((e && e.message) || e || '').replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  $('pc-read').addEventListener('click', read);
  $('pc-src').addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || !/\n/.test($('pc-src').value))) { e.preventDefault(); $('pc-mine').value = ''; read(); } });
  $('pc-src').addEventListener('input', () => { if ($('pc-src').value.trim()) $('pc-mine').value = ''; });
  $('pc-clear').addEventListener('click', () => { stop(); $('pc-src').value = ''; $('pc-mine').value = ''; list = null; found = []; $('pc-box').classList.add('hidden'); $('pc-read-note').textContent = ''; });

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
    else if (target === 'stream') note.append('Finds each song on YouTube Music (else SoundCloud) and makes a Nabbit playlist that streams them: nothing is downloaded, and your own files aren\'t used.');
    else if (target === 'nabbit') note.append('Uses the songs you already have, downloads the rest (from YouTube Music, else SoundCloud) into Music\\Nabbit\\Music\\Playlist\\<name>, and makes a Nabbit playlist of them all.');
    else note.append($('pc-file').value === 'm3u8' ? 'Saves the songs as an M3U8 playlist (their links), for other players.'
      : $('pc-file').value === 'csv' ? 'Saves a spreadsheet of the songs: title, artist, album, length and link. Many playlist sites can import it.'
        : 'Saves the songs as text, one “Artist - Title” per line. Paste it into another site’s playlist import.');
    paintFoot();
  }
  for (const b of document.querySelectorAll('#pc-targets .seg')) b.addEventListener('click', () => {
    if (target === b.dataset.t) return;
    stop();
    target = b.dataset.t;
    paintTarget();
    paintList();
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
    rowsJob = window.LazyList.virtual(ol, list.tracks.length, rowFor);
    paintFoot();
  }
  function paintRows(idx) {
    if (rowsJob) for (const i of idx) rowsJob.refresh(i);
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
      // A match can be left out (a wrong one).
      if (needsSearch() && f) {
        const x = h('button', { type: 'button', className: 'pc-x', textContent: f.skip ? '+' : '✕', title: f.skip ? 'Put it back' : 'Leave this one out' });
        x.onclick = () => { f.skip = !f.skip; paintRows([i]); };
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
    $('pc-find').classList.toggle('hidden', !needsSearch());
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
    if (foundFor !== target) { found = new Array(list.tracks.length); foundFor = target; }
    const again = found.every((f) => f !== undefined);
    if (again) found = new Array(list.tracks.length);
    const todo = list.tracks.map((_, i) => i).filter((i) => found[i] === undefined);
    paintList();
    let next = 0, painted = 0;
    const dirty = new Set();
    const tick = (i) => { dirty.add(i); if (Date.now() - painted > 250) { painted = Date.now(); paintRows([...dirty]); dirty.clear(); } };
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
    const status = $('pc-status');
    status.textContent = text;
    if (label && fn) { status.append(' '); const b = h('button', { type: 'button', className: 'link-btn', textContent: label }); b.onclick = fn; status.append(b); }
  }
})();
