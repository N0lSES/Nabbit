// Library cleanup (Player → Local Files → Clean up) and the details editor (right-click a song →
// Edit details…). Copies of the same song (the best one kept, the rest to the Recycle Bin, your playlists
// and ratings moved to it), songs missing their details, and your playlists as M3U8 files.
// main.js does the work (lib-cleanup, lib-recycle-copies, lib-tags, pl-export-m3u; cleanup.js).
(() => {
  const h = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter((k) => k != null && k !== '' && k !== false)); return n; };
  const errText = (e) => String((e && e.message) || e || '').replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  const mb = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.round((n || 0) / 1e3)} KB`);
  const clock = (s) => { s = Math.round(Number(s) || 0); return s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : ''; };
  const dirOf = (p) => String(p).replace(/[\\/][^\\/]*$/, '');
  const nameOf = (p) => String(p).split(/[\\/]/).pop();
  const toast = (t) => { if (window.Player && window.Player.toast) window.Player.toast(t); };
  let seq = 0;

  async function show(box) {
    const my = ++seq;
    box.textContent = '';
    box.append(h('p', { className: 'hm-note', textContent: 'Looking through your library…' }));
    let r;
    try { r = await window.api.libCleanup(); } catch (e) { box.textContent = ''; box.append(h('div', { className: 'hm-card' }, h('p', { textContent: errText(e) }))); return; }
    if (my !== seq) return;
    let lib = new Map();
    try { lib = new Map(((await window.Player.library()).tracks || []).map((t) => [t.path, t])); } catch { /* names from paths */ }
    let pls = [];
    try { pls = (await window.api.plGet()) || []; } catch { pls = []; }
    if (my !== seq) return;
    box.textContent = '';
    const again = h('button', { type: 'button', className: 'lp-txt dim', textContent: 'Look again' });
    again.onclick = () => show(box);
    const extra = r.dupes.reduce((n, g) => n + g.files.length - 1, 0);
    const m = r.missing;
    box.append(h('div', { className: 'hm-top' },
      h('span', { className: 'hm-who', textContent: `${r.total.toLocaleString()} songs${r.scanning ? ' (still scanning)' : ''}` }), h('span', { className: 'lp-sp' }), again));

    // ----- Copies -----
    const sec = h('section', { className: 'ap-sec cu-sec' });
    sec.append(h('h3', { className: 'ap-title' }, h('span', { textContent: 'Copies of the same song' }), h('span', { className: 'ap-count', textContent: String(r.dupes.length).padStart(2, '0') })));
    if (!r.dupes.length) sec.append(h('p', { className: 'hm-note small', textContent: 'No copies: every song is in your library once.' }));
    else {
      const chosen = new Map(); // group index → the path kept
      const all = h('button', { type: 'button', className: 'primary', textContent: `Keep the best of each, recycle ${extra} cop${extra === 1 ? 'y' : 'ies'}` });
      all.onclick = () => recycle(r.dupes.map((g, i) => ({ keep: chosen.get(i) || g.files[0].path, remove: g.files.map((f) => f.path).filter((p) => p !== (chosen.get(i) || g.files[0].path)) })));
      sec.append(h('p', { className: 'hm-note small', textContent: 'The same title and artist at about the same length. The best copy (lossless first, then the highest quality, with a cover) is picked; choose another if you like. The others go to the Recycle Bin, and your playlists, ratings and loves move to the one kept.' }),
        h('div', { className: 'hm-acts' }, all));
      r.dupes.slice(0, 200).forEach((g, i) => {
        const card = h('div', { className: 'cu-group' });
        card.append(h('div', { className: 'cu-gh' }, h('b', { textContent: g.title }), h('span', { textContent: g.artist })));
        const name = `cu-keep-${i}`;
        for (const f of g.files) {
          const radio = h('input', { type: 'radio', name, checked: f.best });
          radio.onchange = () => chosen.set(i, f.path);
          const row = h('label', { className: `cu-file${f.best ? ' best' : ''}` }, radio,
            h('span', { className: 'cu-q', textContent: f.qualityText || f.ext }),
            h('span', { className: 'cu-meta', textContent: [clock(f.duration), mb(f.size), f.album || null, f.loved ? '♥' : null, f.rating ? '★'.repeat(f.rating) : null].filter(Boolean).join(' · ') }),
            h('span', { className: 'cu-path', textContent: dirOf(f.path), title: f.path }),
            f.best ? h('span', { className: 'cu-badge', textContent: 'Best' }) : null);
          card.append(row);
        }
        const go = h('button', { type: 'button', className: 'ghost small', textContent: 'Keep the one picked, recycle the rest' });
        go.onclick = () => { const keep = chosen.get(i) || g.files[0].path; recycle([{ keep, remove: g.files.map((f) => f.path).filter((p) => p !== keep) }]); };
        card.append(h('div', { className: 'cu-acts' }, go));
        sec.append(card);
      });
    }
    box.append(sec);
    async function recycle(groups) {
      let res;
      try { res = await window.api.libRecycleCopies(groups); } catch (e) { toast(errText(e)); return; }
      if (!res) return; // cancelled
      toast(`${res.done} cop${res.done === 1 ? 'y' : 'ies'} moved to the Recycle Bin${res.failed.length ? ` · ${res.failed.length} couldn't be (in use?)` : ''}`);
      if (window.Player && window.Player.reloadPlaylists) await window.Player.reloadPlaylists();
      setTimeout(() => show(box), 400);
    }

    // ----- Missing details -----
    const ms = h('section', { className: 'ap-sec cu-sec' });
    ms.append(h('h3', { className: 'ap-title' }, h('span', { textContent: 'Songs missing details' })));
    const part = (title, paths, note) => {
      if (!paths.length) return null;
      const d = h('details', { className: 'cu-miss' });
      d.append(h('summary', {}, h('b', { textContent: title }), h('span', { className: 'ap-count', textContent: String(paths.length) })));
      if (note) d.append(h('p', { className: 'hm-note small', textContent: note }));
      const ol = h('ol', { className: 'cu-list' });
      for (const p of paths.slice(0, 300)) {
        const t = lib.get(p) || {};
        const edit = h('button', { type: 'button', className: 'link-btn', textContent: 'Edit details…' });
        edit.onclick = () => window.TagEditor.open([p], () => show(box));
        const where = h('button', { type: 'button', className: 'link-btn dim', textContent: 'Show in folder' });
        where.onclick = () => window.api.showItem(p);
        ol.append(h('li', { className: 'cu-li' }, h('span', { className: 'cu-li-t' }, h('b', { textContent: t.title || nameOf(p) }), h('i', { textContent: [t.artist, t.album].filter(Boolean).join(' · ') || nameOf(p) })), edit, where));
      }
      const fixAll = h('button', { type: 'button', className: 'ghost small', textContent: `Edit all ${paths.length} together…` });
      fixAll.onclick = () => window.TagEditor.open(paths.slice(0, 300), () => show(box));
      if (paths.length > 1) d.append(h('div', { className: 'cu-acts' }, fixAll));
      d.append(ol);
      return d;
    };
    const parts = [part('No artist', m.noArtist), part('No album', m.noAlbum), part('No cover', m.noCover, 'Songs without a cover picture of their own (Nabbit shows a plain tile). Downloading them again with the Music Downloader adds covers.')].filter(Boolean);
    if (!parts.length) ms.append(h('p', { className: 'hm-note small', textContent: 'Every song has an artist, an album and a cover.' }));
    else ms.append(...parts);
    box.append(ms);

    // ----- Playlists -----
    const ps = h('section', { className: 'ap-sec cu-sec' });
    ps.append(h('h3', { className: 'ap-title' }, h('span', { textContent: 'Export playlists' }), h('span', { className: 'ap-count', textContent: String(pls.length).padStart(2, '0') })));
    if (!pls.length) ps.append(h('p', { className: 'hm-note small', textContent: 'No playlists yet.' }));
    else {
      ps.append(h('p', { className: 'hm-note small', textContent: 'Save a playlist as an M3U8 file for other music players (foobar2000, VLC, MusicBee, phones…). Songs that are gone are listed too.' }));
      const ol = h('ol', { className: 'cu-list' });
      for (const pl of pls) {
        const missingN = pl.items.filter((p) => !lib.has(p)).length;
        const b = h('button', { type: 'button', className: 'link-btn', textContent: 'Export M3U8…' });
        b.onclick = async () => { try { const x = await window.api.plExportM3u(pl.id); if (x) toast(`Saved ${x.count} songs`); } catch (e) { toast(errText(e)); } };
        ol.append(h('li', { className: 'cu-li' }, h('span', { className: 'cu-li-t' }, h('b', { textContent: pl.name }), h('i', { textContent: `${pl.items.length} songs${missingN ? ` · ${missingN} no longer in your library` : ''}` })), b));
      }
      ps.append(ol);
    }
    box.append(ps);
  }

  // ---------- Edit details (one song, or several: only what you change is written) ----------
  const FIELDS = [['title', 'Title'], ['artist', 'Artist'], ['albumArtist', 'Album artist'], ['album', 'Album'], ['year', 'Year'], ['genre', 'Genre'], ['track', 'Track'], ['disc', 'Disc']];
  async function open(paths, done) {
    paths = (paths || []).filter(Boolean);
    if (!paths.length) return;
    let lib = new Map();
    try { lib = new Map(((await window.Player.library()).tracks || []).map((t) => [t.path, t])); } catch { /* blank */ }
    const ts = paths.map((p) => lib.get(p) || { path: p });
    const one = ts.length === 1;
    const valueOf = (k) => {
      const vals = [...new Set(ts.map((t) => (t[k] == null || t[k] === 0 ? '' : String(t[k]))))];
      return vals.length === 1 ? vals[0] : null; // null: they differ
    };
    const shade = h('div', { className: 'te-shade' });
    const dlg = h('div', { className: 'te-dlg', role: 'dialog' });
    dlg.setAttribute('aria-modal', 'true');
    dlg.append(h('div', { className: 'te-h' }, h('b', { textContent: one ? 'Edit details' : `Edit ${ts.length} songs` }),
      h('span', { className: 'te-sub', textContent: one ? nameOf(paths[0]) : 'Only the fields you change are written; the others stay as each song has them.' })));
    const inputs = {};
    const grid = h('div', { className: 'te-grid' });
    for (const [k, label] of FIELDS) {
      if (!one && (k === 'title' || k === 'track')) continue;
      const v = valueOf(k);
      const i = h('input', { type: 'text', value: v == null ? '' : v, placeholder: v == null ? '(different on each)' : '', spellcheck: false });
      if (k === 'year' || k === 'track' || k === 'disc') i.inputMode = 'numeric';
      i.dataset.was = v == null ? '\u0000' : v;
      inputs[k] = i;
      grid.append(h('label', { className: `te-f te-${k}` }, h('span', { textContent: label }), i));
    }
    dlg.append(grid);
    const note = h('p', { className: 'hm-note small te-note' });
    const save = h('button', { type: 'button', className: 'primary', textContent: 'Save' });
    const cancel = h('button', { type: 'button', className: 'ghost', textContent: 'Cancel' });
    // Track number(s) from the album on YouTube Music: filled in for one song; for several, each looked
    // up and saved.
    const find = h('button', { type: 'button', className: 'ghost te-find', textContent: one ? 'Find track number' : 'Find track numbers',
      title: "Where the song is on its album, from YouTube Music (a song with no album gets its album, year, title and cover from there too)" });
    find.onclick = async () => {
      if (!window.api.libTrackFind) return;
      find.disabled = save.disabled = true;
      if (one) {
        note.textContent = 'Looking on YouTube Music…';
        try {
          const r = await window.api.libTrackFind(paths[0]);
          if (r.saved) {
            // (No album before: its details from YouTube Music, already written.)
            for (const [k, v] of [['title', r.title], ['artist', r.artist], ['albumArtist', r.albumArtist], ['album', r.album], ['year', r.year], ['track', r.track]]) if (inputs[k] && v) { inputs[k].value = v; inputs[k].dataset.was = v; }
            note.textContent = `Found on YouTube Music: ${r.album}, track ${r.track}. Saved, with its cover.`;
            if (typeof done === 'function') done();
          } else {
            inputs.track.value = r.track;
            // (The album's own album artist, "Various Artists" for a compilation: every song of an album
            // has the same one, so they stay one album.)
            const fixAa = r.albumArtist && inputs.albumArtist && inputs.albumArtist.value.trim() !== r.albumArtist;
            if (fixAa) inputs.albumArtist.value = r.albumArtist;
            note.textContent = `Track ${r.track}${fixAa ? `, album artist ${r.albumArtist}` : ''}. Save to keep it.`;
          }
        } catch (e) { note.textContent = errText(e); }
        find.disabled = save.disabled = false;
        return;
      }
      let ok = 0;
      const bad = [];
      for (const p of paths) {
        note.textContent = `Looking up ${ok + bad.length + 1} of ${paths.length}…`;
        try {
          const r = await window.api.libTrackFind(p);
          if (!r.saved) {
            const t = lib.get(p) || {};
            await window.api.libTags(p, { track: r.track, ...(r.albumArtist && String(t.albumArtist || '').trim() !== r.albumArtist ? { albumArtist: r.albumArtist } : {}) });
          }
          ok++;
        } catch (e) { bad.push(nameOf(p)); }
      }
      note.textContent = `${ok} track number${ok === 1 ? '' : 's'} saved${bad.length ? ` · not found: ${bad.slice(0, 3).join(', ')}${bad.length > 3 ? '…' : ''}` : ''}.`;
      find.disabled = save.disabled = false;
      if (ok && typeof done === 'function') done();
    };
    dlg.append(note, h('div', { className: 'te-acts' }, find, cancel, save));
    const close = () => { shade.remove(); dlg.remove(); removeEventListener('keydown', key, true); };
    const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } else if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); save.click(); } };
    addEventListener('keydown', key, true);
    cancel.onclick = close;
    shade.onclick = close;
    save.onclick = async () => {
      const tags = {};
      for (const [k, i] of Object.entries(inputs)) if (i.value !== i.dataset.was && !(i.dataset.was === '\u0000' && i.value === '')) tags[k] = i.value.trim();
      if (!Object.keys(tags).length) { close(); return; }
      save.disabled = cancel.disabled = true;
      let ok = 0;
      const bad = [];
      for (const p of paths) {
        note.textContent = paths.length > 1 ? `Saving ${ok + bad.length + 1} of ${paths.length}…` : 'Saving…';
        try { await window.api.libTags(p, tags); ok++; } catch (e) { bad.push(`${nameOf(p)}: ${errText(e)}`); }
      }
      if (bad.length) { note.textContent = bad.slice(0, 3).join(' · '); save.disabled = cancel.disabled = false; cancel.textContent = 'Close'; if (ok) toast(`Saved ${ok} song${ok === 1 ? '' : 's'}`); return; }
      toast(`Saved ${ok === 1 ? 'the details' : `${ok} songs`}`);
      close();
      if (typeof done === 'function') done();
    };
    document.body.append(shade, dlg);
    const first = Object.values(inputs)[0];
    if (first) setTimeout(() => first.focus(), 0);
  }

  window.Cleanup = { show };
  window.TagEditor = { open };
})();
