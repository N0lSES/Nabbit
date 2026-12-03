// Find a new cover (Player → right-click a song's cover, or the song → Find a new cover…).
// Covers from iTunes, Deezer, the Cover Art Archive and YouTube Music (main.js 'cover-search';
// cover-find.js), or a picture of your own. Pick one: it goes into the song's file, or into every song
// of its album and the album's folder (main.js 'cover-apply').
(() => {
  'use strict';
  const h = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter((k) => k != null)); return e; };
  const errText = (e) => String((e && e.message) || e || '').replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  const toast = (t) => { if (window.Player && window.Player.toast) window.Player.toast(t); };

  async function open(t) {
    if (!t || !t.path || t.stream || !window.api.coverSearch) return;
    let lib = [];
    try { lib = (await window.Player.library()).tracks || []; } catch { /* blank */ }
    const me = lib.find((x) => x.path === t.path) || t;
    const dir = (p) => String(p).replace(/[\\/][^\\/]*$/, '');
    const n = (s) => String(s || '').trim().toLowerCase();
    const albumCount = me.album ? lib.filter((x) => dir(x.path) === dir(me.path) && n(x.album) === n(me.album)
      && n(x.albumArtist || x.artist) === n(me.albumArtist || me.artist)).length : 0;

    const shade = h('div', { className: 'te-shade' });
    const dlg = h('div', { className: 'te-dlg cf-dlg', role: 'dialog' });
    dlg.setAttribute('aria-modal', 'true');
    dlg.append(h('div', { className: 'te-h' }, h('b', { textContent: 'Find a new cover' }),
      h('span', { className: 'te-sub', textContent: [me.artist, me.album || me.title].filter(Boolean).join(' — ') })));
    const q = h('input', { type: 'search', className: 'cf-q', spellcheck: false, placeholder: 'Artist and album' });
    const go = h('button', { type: 'button', className: 'ghost', textContent: 'Search' });
    const mine = h('button', { type: 'button', className: 'ghost', textContent: 'Choose a file…' });
    const goog = h('button', { type: 'button', className: 'ghost', textContent: 'Google Images ↗', title: 'Open Google Images in your browser. Copy a picture (or its address) there, then paste it here with Ctrl+V, or drag it in.' });
    dlg.append(h('div', { className: 'cf-bar' }, q, go, mine, goog));
    const grid = h('div', { className: 'cf-grid' });
    const big = h('div', { className: 'cf-big', hidden: true });
    dlg.append(grid, big);
    const note = h('p', { className: 'hm-note small te-note cf-note', textContent: 'Or paste (Ctrl+V) or drag in a picture or its link.' });
    const useSong = h('button', { type: 'button', className: 'ghost', textContent: 'Use for this song', disabled: true });
    const useAlbum = h('button', { type: 'button', className: 'primary', textContent: albumCount > 1 ? `Use for the whole album (${albumCount} songs)` : 'Use for the album', disabled: true });
    const cancel = h('button', { type: 'button', className: 'ghost', textContent: 'Cancel' });
    dlg.append(note, h('div', { className: 'te-acts' }, cancel, useSong, me.album ? useAlbum : null));

    let chosen = null; // { url } | { file }
    let busy = false;
    const pick = (src, label, preview) => {
      chosen = src;
      for (const x of grid.querySelectorAll('.cf-tile.on')) x.classList.remove('on');
      big.hidden = false;
      const img = preview ? h('img', { src: preview, alt: '', referrerPolicy: 'no-referrer' }) : null;
      big.replaceChildren(...[img, h('span', { textContent: label })].filter(Boolean));
      if (img && src.url) img.onload = () => { if (chosen === src) big.querySelector('span').textContent = `${label} · ${img.naturalWidth} × ${img.naturalHeight}`; };
      useSong.disabled = useAlbum.disabled = false;
    };
    let gen = 0;
    async function search(custom) {
      const my = ++gen;
      grid.replaceChildren(h('p', { className: 'hm-note small', textContent: 'Looking…' }));
      let r;
      try { r = await window.api.coverSearch({ artist: me.artist, album: me.album, title: me.title, q: custom || '' }); } catch (e) { if (my === gen) grid.replaceChildren(h('p', { className: 'hm-note small', textContent: errText(e) })); return; }
      if (my !== gen) return;
      if (!custom && r.q) q.value = r.q;
      grid.replaceChildren();
      if (!r.covers.length) { grid.append(h('p', { className: 'hm-note small', textContent: 'No covers found. Try other words, or choose a file.' })); return; }
      for (const c of r.covers) {
        const img = h('img', { src: c.thumb, alt: '', loading: 'lazy', referrerPolicy: 'no-referrer' });
        const tile = h('button', { type: 'button', className: 'cf-tile', title: `${c.title}${c.artist ? ` — ${c.artist}` : ''}${c.year ? ` (${c.year})` : ''}\n${c.source}` },
          img, h('span', { className: 'cf-t', textContent: c.title || '—' }), h('span', { className: 'cf-s', textContent: [c.source, c.year].filter(Boolean).join(' · ') }));
        // No picture there (the Cover Art Archive hasn't one for every album): the tile goes.
        img.onerror = () => tile.remove();
        tile.onclick = () => { pick(c.alt ? { url: c.full, alt: c.alt } : { url: c.full }, c.source, c.full); tile.classList.add('on'); };
        grid.append(tile);
      }
    }
    go.onclick = () => search(q.value.trim());
    goog.onclick = () => window.api.openExternal(`https://www.google.com/search?udm=2&q=${encodeURIComponent(`${q.value.trim()} album cover`)}`);
    // A picture (or a picture's address) pasted or dragged in, from a browser or a folder.
    const readData = (blob) => new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => ok(''); r.readAsDataURL(blob); });
    const takeData = (data, label) => { if (/^data:image\//.test(data)) pick({ data }, label, data); };
    const takeUrl = (u) => { u = String(u || '').trim().split(/\r?\n/).find((x) => /^https?:\/\//i.test(x)); if (u) { pick({ url: u }, 'Your link', u); return true; } return false; };
    const onPaste = async (e) => {
      if (e.target === q && !e.clipboardData.files.length) return; // typing a search
      const file = [...e.clipboardData.files].find((f) => /^image\//.test(f.type));
      if (file) { e.preventDefault(); takeData(await readData(file), 'Pasted picture'); return; }
      if (takeUrl(e.clipboardData.getData('text/plain'))) e.preventDefault();
    };
    document.addEventListener('paste', onPaste, true);
    dlg.addEventListener('dragover', (e) => { e.preventDefault(); dlg.classList.add('cf-drop'); });
    dlg.addEventListener('dragleave', (e) => { if (!dlg.contains(e.relatedTarget)) dlg.classList.remove('cf-drop'); });
    dlg.addEventListener('drop', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      dlg.classList.remove('cf-drop');
      const file = [...e.dataTransfer.files].find((f) => /^image\//.test(f.type));
      if (file) { takeData(await readData(file), file.name || 'Dropped picture'); return; }
      const html = e.dataTransfer.getData('text/html');
      const img = /<img[^>]+src="(https?:[^"]+)"/i.exec(html || '');
      if (!takeUrl(e.dataTransfer.getData('text/uri-list')) && img) takeUrl(img[1].replace(/&amp;/g, '&'));
    });
    q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); search(q.value.trim()); } });
    mine.onclick = async () => {
      const f = await window.api.coverPickFile().catch(() => null);
      if (!f) return;
      const name = f.file.split(/[\\/]/).pop();
      pick({ file: f.file }, f.w ? `${name} · ${f.w} × ${f.h}` : name, f.preview || '');
    };
    const close = () => { if (busy) return; shade.remove(); dlg.remove(); removeEventListener('keydown', key, true); document.removeEventListener('paste', onPaste, true); };
    const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    addEventListener('keydown', key, true);
    cancel.onclick = close;
    shade.onclick = close;
    const apply = async (scope) => {
      if (!chosen || busy) return;
      busy = true;
      useSong.disabled = useAlbum.disabled = cancel.disabled = true;
      note.textContent = scope === 'album' ? 'Saving the cover into the album…' : 'Saving the cover…';
      try {
        const r = await window.api.coverApply(me.path, chosen, scope);
        busy = false;
        const bits = [];
        if (r.done) bits.push(r.done === 1 ? 'Cover saved' : `Cover saved into ${r.done} songs`);
        if (r.folder) bits.push(`${r.done ? 'and' : 'Cover saved as'} ${r.folder} in the folder`);
        toast(bits.join(' ') || 'Cover saved');
        if (r.failed && r.failed.length) toast(`${r.failed.length} song${r.failed.length === 1 ? '' : 's'} couldn’t be changed: ${r.failed[0].error}`);
        if (r.shadowed) toast(`${r.shadowedBy} in the song’s folder still shows first. Use it for the album to replace that too.`);
        close();
      } catch (e) {
        busy = false;
        note.textContent = errText(e);
        useSong.disabled = useAlbum.disabled = cancel.disabled = false;
      }
    };
    useSong.onclick = () => apply('song');
    useAlbum.onclick = () => apply('album');
    document.body.append(shade, dlg);
    search('');
    setTimeout(() => q.focus(), 0);
  }

  window.CoverFinder = { open };
})();
