// Start page (Settings → Startup → Start page): where Nabbit opens. "Where I left off" (the default) is
// how it always was (Player mode's last tab, or the Toolbox), plus the Toolbox's last tool; or always
// one place. Runs first, before the scripts that read where to open (player-mode.js: nabbit.mode,
// home-ui.js: nabbit.source).
(() => {
  const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const set = (k, v) => { try { localStorage.setItem(k, v); } catch { /* this time */ } };
  const PLACES = [
    ['last', 'Where I left off'],
    ['p:home', 'Player · Nabbit Home'], ['p:local', 'Player · Local Files'], ['p:youtube', 'Player · YouTube Music'], ['p:soundcloud', 'Player · SoundCloud'],
    ['p:spotify', 'Player · Spotify'], ['p:server', 'Player · My server'], ['p:discover', 'Player · Nabbit Holes'],
    ['t:download:video', 'Toolbox · Video Downloader'], ['t:download:music', 'Toolbox · Music Downloader'], ['t:convert:', 'Toolbox · Converter'],
    ['t:trim:', 'Toolbox · Trimmer'], ['t:compress:', 'Toolbox · Compressor'], ['t:editor:', 'Toolbox · Audio Tools'],
  ];
  let pick = get('nabbit.startPage') || 'last';
  if (!PLACES.some((p) => p[0] === pick)) pick = 'last';
  // The Toolbox tool to open: the one picked, or (where you left off) the last one used.
  let tool = null;
  if (pick.startsWith('p:')) { set('nabbit.mode', 'player'); set('nabbit.source', pick.slice(2)); }
  else if (pick.startsWith('t:')) { set('nabbit.mode', 'toolbox'); tool = pick.slice(2); }
  else if (get('nabbit.mode') !== 'player') tool = get('nabbit.lastTool');
  const tabOf = (t) => { const [k, m] = String(t || '').split(':'); return k ? document.querySelector(`.tab[data-tool="${k}"]${m ? `[data-mode="${m}"]` : ''}`) : null; };
  document.addEventListener('DOMContentLoaded', () => {
    if (tool && tool !== 'download:video') { const b = tabOf(tool); if (b && !b.classList.contains('active')) setTimeout(() => b.click(), 0); }
    // The last tool used (for "Where I left off").
    for (const b of document.querySelectorAll('.tab[data-tool]')) {
      if (b.dataset.tool === 'settings') continue;
      b.addEventListener('click', () => set('nabbit.lastTool', `${b.dataset.tool}:${b.dataset.mode || ''}`));
    }
    const sel = document.getElementById('st-start');
    if (sel) {
      for (const [v, label] of PLACES) sel.append(new Option(label, v));
      sel.value = pick;
      sel.addEventListener('change', () => set('nabbit.startPage', sel.value));
    }
  });
})();
