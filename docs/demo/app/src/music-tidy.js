// Settings → Downloads → Tidy up the music folder: every song in it read, the moves listed (grouped by
// the Artist\Album folder each goes to), and made only when you say so (main.js: music-tidy-*).
(() => {
  const api = window.api;
  const $ = (id) => document.getElementById(id);
  if (!api || !api.musicTidyPlan || !$('st-tidy')) return;
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const clean = (e) => String((e && e.message) || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  let box = null, busy = false;

  function close() {
    if (busy || !box) return;
    box.remove(); box = null;
    document.removeEventListener('keydown', onKey, true);
  }
  const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };

  function body(html) { box.querySelector('.mt-body').innerHTML = html; }
  function foot(buttons) {
    const f = box.querySelector('.wn-foot');
    f.innerHTML = '';
    for (const [label, cls, fn] of buttons) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = cls; b.textContent = label; b.onclick = fn;
      f.append(b);
    }
  }
  const working = (text) => body(`<p class="mt-wait"><span class="spinner"></span> <span class="mt-wait-t">${esc(text)}</span></p>`);

  api.onMusicTidyProgress(({ done, total, moving }) => {
    const t = box && box.querySelector('.mt-wait-t');
    if (t) t.textContent = `${moving ? 'Moving' : 'Reading tags'}… ${done} of ${total}`;
  });

  function showPlan(plan) {
    const { moves, left, inPlace, total } = plan;
    if (!total) { body('<p>There are no songs in the music folder yet.</p>'); foot([['Close', 'primary', close]]); return; }
    // Grouped by where they go: Artist\Album\ → its songs (and where each was).
    const groups = new Map();
    for (const m of moves) {
      const dir = m.to.split(/[\\/]/).slice(0, -1).join('\\');
      if (!groups.has(dir)) groups.set(dir, []);
      groups.get(dir).push(m);
    }
    const SHOW = 400;
    let shown = 0;
    const rows = [];
    for (const [dir, list] of groups) {
      if (shown >= SHOW) break;
      rows.push(`<li class="mt-dir">${esc(dir)}\\</li>`);
      for (const m of list) {
        if (shown++ >= SHOW) break;
        const was = m.from.split(/[\\/]/).slice(0, -1).join('\\');
        rows.push(`<li class="mt-song"><span class="mt-name">${esc(m.to.split(/[\\/]/).pop())}</span><span class="mt-was">${was ? `from ${esc(was)}\\` : 'from the top of the folder'}</span></li>`);
      }
    }
    const more = moves.length - Math.min(moves.length, SHOW);
    body(`
      <p class="mt-sum"><b>${moves.length}</b> song${moves.length === 1 ? '' : 's'} to move into <b>${groups.size}</b> folder${groups.size === 1 ? '' : 's'}
        · ${inPlace} already in place${left.length ? ` · ${left.length} without an artist tag (left where they are)` : ''}</p>
      <p class="hint small">Their lyrics files and covers go with them; folders left empty are removed. Your loves, ratings, play counts and playlists follow the songs.</p>
      ${moves.length ? `<ul class="mt-list">${rows.join('')}${more ? `<li class="mt-more">…and ${more} more</li>` : ''}</ul>` : '<p>Everything is already where it belongs.</p>'}
      ${left.length ? `<details class="mt-left"><summary>Songs without an artist tag (${left.length})</summary><ul>${left.slice(0, 200).map((f) => `<li>${esc(f)}</li>`).join('')}</ul><p class="hint small">Tag them (right-click a song in your library → Edit details), then tidy up again.</p></details>` : ''}`);
    foot(moves.length ? [['Cancel', 'ghost', close], [`Move ${moves.length} song${moves.length === 1 ? '' : 's'}`, 'primary', run]] : [['Close', 'primary', close]]);
  }

  async function run() {
    busy = true;
    working('Moving…');
    foot([]);
    try {
      const r = await api.musicTidyRun();
      busy = false;
      body(`<p class="mt-sum">Moved <b>${r.moved}</b> song${r.moved === 1 ? '' : 's'} into Artist\\Album folders.${r.left ? ` ${r.left} couldn't be moved (in use, or no artist tag).` : ''}</p>`);
      foot([['Open the folder', 'ghost', () => api.musicTidyOpen()], ['Done', 'primary', close]]);
    } catch (e) {
      busy = false;
      body(`<p class="mt-err">${esc(clean(e))}</p>`);
      foot([['Close', 'primary', close]]);
    }
  }

  async function open() {
    if (box) return;
    box = document.createElement('div');
    box.className = 'wn-back';
    box.innerHTML = `<div class="wn mt" role="dialog" aria-modal="true" aria-labelledby="mt-title">
      <div class="wn-head"><div><div class="wn-kick">Your music folder</div><h2 id="mt-title">Tidy up</h2></div>
        <button type="button" class="wn-x" aria-label="Close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>
      <div class="mt-body"></div>
      <div class="wn-foot"></div></div>`;
    box.querySelector('.wn-x').onclick = close;
    box.addEventListener('mousedown', (e) => { if (e.target === box) close(); });
    document.body.append(box);
    document.addEventListener('keydown', onKey, true);
    working('Reading tags…');
    foot([['Cancel', 'ghost', close]]);
    busy = true;
    try {
      const plan = await api.musicTidyPlan();
      busy = false;
      if (box) showPlan(plan);
    } catch (e) {
      busy = false;
      if (box) { body(`<p class="mt-err">${esc(clean(e))}</p>`); foot([['Close', 'primary', close]]); }
    }
  }
  $('st-tidy').onclick = open;
})();
