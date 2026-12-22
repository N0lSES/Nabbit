// Folding Player mode's side panels away for more room (the buttons at the ends of the status bar, or
// Ctrl+[ and Ctrl+]): the sidebar (library, playlists, folders) on the left, Now playing on the right.
// Kept on this PC.
(() => {
  const $ = (id) => document.getElementById(id);
  const get = (k) => { try { return localStorage.getItem(k) === '1'; } catch { return false; } };
  const set = (k, v) => { try { localStorage.setItem(k, v ? '1' : '0'); } catch { /* not kept */ } };
  let left = get('nabbit.sideOff'), right = get('nabbit.nowOff');
  function apply() {
    document.body.classList.toggle('side-off', left);
    const lp = $('lp');
    if (lp) lp.classList.toggle('now-off', right);
    document.body.classList.toggle('now-off', right);
    const l = $('lp-fold-l'), r = $('lp-fold-r');
    if (l) { l.title = left ? 'Show the sidebar (Ctrl+[)' : 'Hide the sidebar (Ctrl+[)'; l.setAttribute('aria-label', left ? 'Show the sidebar' : 'Hide the sidebar'); l.setAttribute('aria-expanded', String(!left)); }
    if (r) { r.title = right ? 'Show Now playing (Ctrl+])' : 'Hide Now playing (Ctrl+])'; r.setAttribute('aria-label', right ? 'Show Now playing' : 'Hide Now playing'); r.setAttribute('aria-expanded', String(!right)); }
    // (the visualizers and the cover size themselves to what's left)
    dispatchEvent(new Event('resize'));
  }
  const flipL = () => { left = !left; set('nabbit.sideOff', left); apply(); };
  const flipR = () => { right = !right; set('nabbit.nowOff', right); apply(); };
  if ($('lp-fold-l')) $('lp-fold-l').addEventListener('click', flipL);
  if ($('lp-fold-r')) $('lp-fold-r').addEventListener('click', flipR);
  addEventListener('keydown', (e) => {
    if (!e.ctrlKey || e.altKey || e.shiftKey || !document.body.classList.contains('mode-player')) return;
    if (e.target instanceof Element && e.target.closest('input, textarea, [contenteditable=true]')) return;
    if (e.key === '[') { e.preventDefault(); flipL(); } else if (e.key === ']') { e.preventDefault(); flipR(); }
  });
  apply();
  window.NabbitPanels = { get left() { return !left; }, get right() { return !right; }, flipL, flipR };
})();
